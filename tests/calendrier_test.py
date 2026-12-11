"""Tests du Calendrier (calendrier/ + commun/calendrier.js), avec un faux Supabase en mémoire.

Lancer depuis la racine du dépôt :  python3 tests/calendrier_test.py   (Playwright pour Python, Chromium)
Captures dans tests/captures/. Aucune donnée réelle n'est touchée : toutes les requêtes vers Supabase sont interceptées.
"""
import json, os, re, sys, threading, time, urllib.parse, functools
from datetime import datetime
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPT = os.path.join(RACINE, 'tests', 'captures')
SB = 'https://rzcpjsffpvuvbdtqymms.supabase.co'
U = '11111111-1111-1111-1111-111111111111'
PORT = 8765
os.makedirs(CAPT, exist_ok=True)


def donnees(avec_table=True):
    lignes = lambda d: [{'user_id': U, 'key': k, 'data': v, 'deleted': False, 'updated_at': '2026-11-25T00:00:00Z'} for k, v in d.items()]
    db = {
        'rows': lignes({
            'p:p1': {'id': 'p1', 'name': 'Grenier', 'emoji': '🏠', 'color': '#C2452D', 'days': ['2026-11-24'], 'weeks': [], 'nature': 'pro', 'tasks': [{'t': 'Commander la ouate'}, {'t': 'Isoler le pignon'}]},
            'p:p2': {'id': 'p2', 'name': 'Site GDT', 'emoji': '🥕', 'color': '#3F7A4A', 'days': [], 'weeks': ['2026-W48'], 'tasks': []},
            'p:p3': {'id': 'p3', 'name': 'Cachao', 'emoji': '🍫', 'color': '#8B5A2B', 'days': [], 'weeks': [], 'tasks': [], 'due': '2026-11-29'},
            'd:d1': {'id': 'd1', 'kind': 'domaine', 'name': 'Admin', 'emoji': '🗂', 'color': '#3768A8', 'tasks': [{'t': 'Payer la facture', 'due': '2026-11-26'}, {'t': 'Fait déjà', 'due': '2026-11-26', 'd': True}]},
        }),
        'biblio_rows': lignes({
            'h:2026-W48': {'p': {'p1|2026-11-24': [{'h': '13:30', 'min': 240}]}, 't': {'t1': '10:00'}, 'org': 'fait'},
            'n:t1': {'id': 't1', 'p': 'taches', 'o': 1, 't': 'Appeler le garage', 'jour': '2026-11-26'},
            'n:t2': {'id': 't2', 'p': 'taches', 'o': 2, 't': 'Trier les factures'},
            'n:v1': {'id': 'v1', 'p': 'vide', 'o': 1, 't': 'Une idée'},
        }),
        'carnet': lignes({
            'locus/semaines': {'le': '2026-11-25T00:00:00Z', 'semaines': {'2026-W48': [{'id': 's1', 't': 'Bas · force', 'day': 1, 'min': 75}, {'id': 's2', 't': 'Haut · technique', 'min': 60}]}},
            'logs/2026-W48': {'sessions': {'s1': {'day': 1}}},
        }),
        'locus_calendriers': [{'user_id': U, 'id': 'c1', 'nom': 'PERSO', 'couleur': '#8EC9EE', 'cree': '2026-11-20T00:00:00Z'}],
    }
    if avec_table:
        db['locus_evenements'] = []
    else:
        db['_absentes'] = ['locus_evenements']
    return db


PROTON = {'ev': [
    {'cal': 'c1', 'titre': 'Dentiste', 'lieu': 'Marly', 'debut': '2026-11-23T09:00', 'fin': '2026-11-23T10:00', 'journee': False},
    {'cal': 'c1', 'titre': 'Vacances Lucie', 'debut': '2026-11-28', 'fin': '2026-11-30', 'journee': True},
], 'cals': [{'id': 'c1', 'nom': 'PERSO'}], 'erreurs': []}


def val(row, col):
    if '->>' in col:
        a, b = col.split('->>'); v = (row.get(a) or {}).get(b)
        return None if v is None else str(v)
    return row.get(col)


def comparer(v, op, arg):
    sv = '' if v is None else (str(v).lower() if isinstance(v, bool) else str(v))
    if op == 'eq': return sv == arg
    if op == 'neq': return sv != arg
    if op == 'gte': return v is not None and sv >= arg
    if op == 'lte': return v is not None and sv <= arg
    if op == 'gt': return v is not None and sv > arg
    if op == 'lt': return v is not None and sv < arg
    if op == 'like': return re.fullmatch(re.escape(arg).replace('%', '.*').replace('\\%', '.*'), sv) is not None
    if op == 'in': return sv in [x.strip('"') for x in arg.strip('()').split(',')]
    if op == 'is': return (v is None) if arg == 'null' else sv == arg
    return True


class FauxSupabase:
    def __init__(self, db):
        self.db = db; self.log = []; self.proton = None; self.rpc = {}; self.envois = []

    def filtres(self, q):
        out = []
        for k, vs in q.items():
            if k in ('select', 'order', 'on_conflict', 'columns', 'limit', 'offset'): continue
            for v in vs:
                op, _, arg = v.partition('.'); out.append((k, op, arg))
        return out

    def handle(self, route):
        req = route.request; u = urllib.parse.urlparse(req.url); path = u.path
        q = urllib.parse.parse_qs(u.query, keep_blank_values=True)
        if path.startswith('/auth/'):
            return route.fulfill(status=200, json={'id': U, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'n@x.ch'})
        if path.startswith('/functions/v1/calendriers'):
            return route.fulfill(status=200, json=self.proton if self.proton is not None else PROTON)
        if path.startswith('/functions/'):
            return route.fulfill(status=404, body='')
        m = re.match(r'/rest/v1/(rpc/)?([\w]+)', path)
        if not m: return route.fulfill(status=404, body='')
        if m.group(1): return route.fulfill(status=200, json=self.rpc.get(m.group(2)))
        t = m.group(2)
        if t not in self.db and t not in self.db.get('_absentes', []):
            self.db[t] = []
        if t not in self.db:
            return route.fulfill(status=404, json={'code': '42P01', 'message': f'relation "public.{t}" does not exist'})
        rows = self.db[t]; meth = req.method
        if meth in ('GET', 'HEAD'):
            res = [r for r in rows if all(comparer(val(r, c), op, a) for c, op, a in self.filtres(q))]
            return route.fulfill(status=200, json=res)
        if meth == 'POST':
            self.envois.append(req.post_data)
            body = json.loads(req.post_data or '[]'); body = body if isinstance(body, list) else [body]
            keys = (q.get('on_conflict') or ['user_id,key'])[0].split(','); out = []
            for b in body:
                b = dict(b); b.setdefault('user_id', U)
                if t == 'locus_evenements':
                    b.setdefault('options', {}); b.setdefault('deleted', False)
                    if b.get('debut') and len(b['debut']) == 5: b['debut'] += ':00'
                if t == 'locus_calendriers' and not q.get('on_conflict'): b.setdefault('id', 'c' + str(len(rows) + 1)); keys = ['id']
                ex = next((r for r in rows if all(r.get(k) == b.get(k) for k in keys)), None)
                if ex: ex.update(b); out.append(ex)
                else: rows.append(b); out.append(b)
                self.log.append((t, b))
            return route.fulfill(status=201, json=out)
        if meth == 'PATCH':
            body = json.loads(req.post_data or '{}')
            for r in rows:
                if all(comparer(val(r, c), op, a) for c, op, a in self.filtres(q)): r.update(body)
            return route.fulfill(status=204, body='')
        if meth == 'DELETE':
            self.db[t] = [r for r in rows if not all(comparer(val(r, c), op, a) for c, op, a in self.filtres(q))]
            return route.fulfill(status=204, body='')
        return route.fulfill(status=405, body='')

    def ligne(self, t, key):
        r = next((r for r in self.db[t] if r.get('key') == key), None)
        return r and r['data']


def serveur():
    class Muet(SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    h = functools.partial(Muet, directory=RACINE)
    s = ThreadingHTTPServer(('127.0.0.1', PORT), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


SESSION = json.dumps({'access_token': 'jeton', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 86400 * 30,
                      'refresh_token': 'r', 'user': {'id': U, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'n@x.ch'}})

OK = []; KO = []


def verifier(nom, cond, detail=''):
    (OK if cond else KO).append(nom); print(('  ✓ ' if cond else '  ✗ ') + nom + ('' if cond else '  → ' + str(detail)))


def ouvrir(p, fs, url='calendrier/?lundi=1&sem=2026-W48', largeur=420):
    ctx = p.new_context(viewport={'width': largeur, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
    ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)});")
    page = ctx.new_page()
    page.clock.set_system_time(datetime(2026, 11, 25, 10, 0))
    erreurs = []
    page.on('pageerror', lambda e: erreurs.append(str(e)))
    page.on('console', lambda m: erreurs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.route(SB + '/**', fs.handle)
    page.goto(f'http://127.0.0.1:{PORT}/{url}')
    page.wait_for_selector('.cal-s, .cal-h, .cal-m')
    page.wait_for_timeout(600)
    return ctx, page, erreurs


def glisser(page, src, dst, dx=0, dy=0):
    page.wait_for_timeout(300); page.locator(src).first.wait_for(state='visible', timeout=8000)
    a = page.locator(src).first.bounding_box(); b = page.locator(dst).first.bounding_box() if isinstance(dst, str) else dst
    x0, y0 = a['x'] + min(12, a['width'] / 2), a['y'] + a['height'] / 2
    x1, y1 = (b['x'] + b['width'] / 2 + dx, b['y'] + b['height'] / 2 + dy) if isinstance(dst, str) else (b[0], b[1])
    page.mouse.move(x0, y0); page.mouse.down()
    for i in range(1, 13): page.mouse.move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); page.wait_for_timeout(15)
    page.mouse.up(); page.wait_for_timeout(1300)


def puce(texte):
    return f'.cal-el:has-text("{texte}")'


def main():
    srv = serveur()
    with sync_playwright() as p:
        nav = p.chromium.launch()

        print('Vue simple : lecture')
        fs = FauxSupabase(donnees())
        ctx, page, err = ouvrir(p.chromium if False else nav, fs)
        jour = lambda d, m: f'[data-jour="{d}"][data-moment="{m}"]'
        verifier('titre « Semaine 48 »', page.inner_text('#titre') == 'Semaine 48', page.inner_text('#titre'))
        verifier('Grenier (13:30, 4 h) = mardi après-midi', page.locator(jour('2026-11-24', 'aprem') + ' ' + puce('Grenier')).count() == 1)
        verifier('Site GDT sur toute la semaine', page.locator('.cal-sem ' + puce('Site GDT')).count() == 1)
        verifier('séance s1 mardi, sans heure → journée', page.locator(jour('2026-11-24', '') + ' ' + puce('Bas · force')).count() == 1)
        verifier('tâche t1 jeudi 10:00 → matin, avec l’heure', page.locator(jour('2026-11-26', 'matin') + ' ' + puce('Appeler le garage')).inner_text().startswith('10:00'))
        verifier('Proton : Dentiste lundi matin 9:00', page.locator(jour('2026-11-23', 'matin') + ' ' + puce('Dentiste')).count() == 1)
        verifier('Proton : vacances samedi et dimanche, journée', page.locator('[data-moment=""] ' + puce('Vacances Lucie')).count() == 2)
        verifier('échéances : tâche datée d’un domaine (jeudi) et projet (dimanche), en lecture', page.locator(jour('2026-11-26', '') + ' ' + puce('Payer la facture')).count() == 1 and page.locator(jour('2026-11-29', '') + ' ' + puce('Cachao')).count() == 1 and page.locator(puce('Fait déjà')).count() == 0)
        page.click('.cal-boite summary')
        verifier('À placer : la tâche t2 et la séance s2', page.locator('.cal-boite ' + puce('Trier les factures')).count() == 1 and page.locator('.cal-boite ' + puce('Haut · technique')).count() == 1)
        page.screenshot(path=os.path.join(CAPT, 'simple-telephone.png'), full_page=True)

        print('Glisser dans la vue simple')
        glisser(page, jour('2026-11-24', 'aprem') + ' ' + puce('Grenier'), jour('2026-11-25', 'matin'))
        P1 = fs.ligne('rows', 'p:p1'); H = fs.ligne('biblio_rows', 'h:2026-W48')
        verifier('projet déplacé : jours', P1['days'] == ['2026-11-25'], P1['days'])
        verifier('projet déplacé : créneau « matin » (m)', H['p'].get('p1|2026-11-25') == [{'h': '08:00', 'min': 240, 'm': 'matin'}] and 'p1|2026-11-24' not in H['p'], H['p'])
        glisser(page, '.cal-boite ' + puce('Trier les factures'), jour('2026-11-27', 'aprem'))
        H = fs.ligne('biblio_rows', 'h:2026-W48')
        verifier('tâche placée : n.jour', fs.ligne('biblio_rows', 'n:t2').get('jour') == '2026-11-27')
        verifier('tâche placée : moment dans h.m', H.get('m', {}).get('t:t2') == 'aprem', H)
        page.click('.cal-boite summary') if not page.locator('.cal-boite[open]').count() else None
        glisser(page, '.cal-boite ' + puce('Haut · technique'), jour('2026-11-26', 'matin'))
        verifier('séance placée : logs sessions.day = 3', fs.ligne('carnet', 'logs/2026-W48')['sessions'].get('s2', {}).get('day') == 3, fs.ligne('carnet', 'logs/2026-W48'))
        verifier('séance placée : moment', fs.ligne('biblio_rows', 'h:2026-W48').get('m', {}).get('f:s2') == 'matin')
        verifier('séance : l’autre séance garde son jour', fs.ligne('carnet', 'logs/2026-W48')['sessions']['s1'].get('day') == 1)
        glisser(page, jour('2026-11-26', 'matin') + ' ' + puce('Appeler le garage'), jour('2026-11-27', 'matin'))
        verifier('même demi-journée, autre jour : l’heure reste', fs.ligne('biblio_rows', 'h:2026-W48')['t'].get('t1') == '10:00' and fs.ligne('biblio_rows', 'n:t1')['jour'] == '2026-11-27')
        n_av = len(fs.log)
        glisser(page, jour('2026-11-23', 'matin') + ' ' + puce('Dentiste'), jour('2026-11-24', 'matin'))
        verifier('Proton reste fixe', len(fs.log) == n_av and page.locator(jour('2026-11-23', 'matin') + ' ' + puce('Dentiste')).count() == 1)
        page.click('.cal-boite summary') if not page.locator('.cal-boite[open]').count() else None
        page.click('details[data-cal-det="autres"] summary')
        glisser(page, '.cal-boite ' + puce('Cachao'), '.cal-sem')
        verifier('projet posé sur « Semaine »', fs.ligne('rows', 'p:p3')['weeks'] == ['2026-W48'])
        glisser(page, '.cal-sem ' + puce('Site GDT'), jour('2026-11-23', 'aprem'))
        P2 = fs.ligne('rows', 'p:p2')
        verifier('la dernière décision gagne : semaine → jour', P2['weeks'] == [] and P2['days'] == ['2026-11-23'], P2)
        glisser(page, jour('2026-11-25', 'matin') + ' ' + puce('Grenier'), (200, 30))
        verifier('sorti du calendrier : enlevé de son jour', fs.ligne('rows', 'p:p1')['days'] == [] and 'p1|2026-11-25' not in fs.ligne('biblio_rows', 'h:2026-W48').get('p', {}))

        print('Événements')
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Cours parkour'); page.click('[data-pag="activite"]')
        page.fill('#e-jour', '2026-11-25'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '18:00'); page.fill('#e-fin', '19:30')
        page.click('#e-opt summary'); page.fill('#e-trajet', '20')
        page.click('[data-r="evOk"]'); page.wait_for_timeout(1300)
        EV = fs.db['locus_evenements']
        verifier('événement enregistré', len(EV) == 1 and EV[0]['titre'] == 'Cours parkour' and EV[0]['debut'].startswith('18:00') and EV[0]['duree_min'] == 90 and EV[0]['type'] == 'activite' and EV[0]['options'] == {'trajet_min': 20, 'agenda': 'activite'}, EV)
        verifier('événement affiché mercredi après-midi', page.locator(jour('2026-11-25', 'aprem') + ' ' + puce('Cours parkour')).count() == 1)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('[data-pag="job"]'); page.fill('#e-titre', 'Remplacement'); page.fill('#e-jour', '2026-11-27'); page.click('#q-mom [data-q="matin"]')
        page.click('#e-opt summary'); page.check('#e-decl'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1300)
        J = next(r for r in EV if r['titre'] == 'Remplacement')
        verifier('job du matin, déclaré', J['moment'] == 'matin' and J['debut'] is None and J['options'].get('declare') is True, J)
        verifier('job affiché « déclaré »', 'déclaré' in page.locator(jour('2026-11-27', 'matin') + ' ' + puce('Remplacement')).inner_text())
        glisser(page, jour('2026-11-25', 'aprem') + ' ' + puce('Cours parkour'), jour('2026-11-26', 'aprem'))
        C1 = next(r for r in EV if r['titre'] == 'Cours parkour')
        verifier('événement glissé : jour changé, heure gardée', C1['jour'] == '2026-11-26' and C1['debut'].startswith('18:00'), C1)
        page.click(jour('2026-11-26', 'aprem') + ' ' + puce('Cours parkour')); page.wait_for_timeout(200)
        verifier('toucher un événement ouvre sa fiche', page.input_value('#e-titre') == 'Cours parkour')
        page.click('[data-r="evSuppr"]'); page.click('[data-r="evSuppr"]'); page.wait_for_timeout(400)
        verifier('événement supprimé (deleted)', C1['deleted'] is True and page.locator(puce('Cours parkour')).count() == 0)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('[data-type="projet"]'); page.select_option('#e-projet', 'p3'); page.fill('#e-jour', '2026-11-24'); page.click('#q-mom [data-q="aprem"]'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1300)
        P3 = fs.ligne('rows', 'p:p3')
        verifier('type « projet » : place le vrai projet', '2026-11-24' in P3['days'] and P3['weeks'] == [] and fs.ligne('biblio_rows', 'h:2026-W48')['p'].get('p3|2026-11-24') == [{'h': '13:30', 'min': 240, 'm': 'aprem'}], (P3, fs.ligne('biblio_rows', 'h:2026-W48')))
        page.click('#fab'); page.wait_for_timeout(200)
        verifier('« Ajouter » : deux grands choix, Tâche et Événement', 'Se fait et se coche' in page.inner_text('.cal-sheet') and 'Ne se coche pas' in page.inner_text('.cal-sheet'))
        page.click('.cal-sheet [data-r="choixTache"]'); page.fill('#tq-t', 'Rappeler Noé'); page.select_option('#tq-ou', 'p:p1'); page.fill('#tq-jour', '2026-11-28'); page.click('[data-r="tqOk"]'); page.wait_for_timeout(1300)
        T = [x for x in fs.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Rappeler Noé']
        verifier('tâche : vit dans les tasks du projet, avec son jour et un id', len(T) == 1 and T[0].get('jour') == '2026-11-28' and T[0].get('id') and not T[0].get('d'), fs.ligne('rows', 'p:p1')['tasks'])
        verifier('tâche : à cocher ce jour-là dans le calendrier', page.locator('[data-jour-l="2026-11-28"] ' + puce('☐ Rappeler Noé')).count() == 1)
        page.click('[data-jour-l="2026-11-28"] ' + puce('Rappeler Noé')); page.wait_for_timeout(200)
        verifier('fiche d’une tâche : dit où elle vit', 'Vit dans' in page.inner_text('.cal-sheet') and 'Grenier' in page.inner_text('.cal-sheet'), page.inner_text('.cal-sheet'))
        page.fill('#q-jour', '2026-11-27'); page.click('[data-r="qtOk"]'); page.wait_for_timeout(1300)
        T = [x for x in fs.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Rappeler Noé']
        verifier('fiche d’une tâche : changer son jour', T[0].get('jour') == '2026-11-27' and page.locator('[data-jour-l="2026-11-27"] ' + puce('Rappeler Noé')).count() == 1)
        page.click('[data-jour-l="2026-11-27"] ' + puce('Rappeler Noé')); page.locator('#q-fait').check(); page.wait_for_timeout(1300)
        T = [x for x in fs.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Rappeler Noé']
        verifier('cocher dans le calendrier coche la tâche du projet (fLe)', T[0].get('d') is True and T[0].get('fLe') == '2026-11-25', T)
        page.locator('.cal-sheet [data-r="fermer"]').first.click()
        page.wait_for_timeout(300)
        page.click(jour('2026-11-24', '') + ' ' + puce('Bas · force')); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '18:30'); page.click('[data-r="qOk"]'); page.wait_for_timeout(1300)
        verifier('fiche d’une séance : heure précise', fs.ligne('biblio_rows', 'h:2026-W48').get('f', {}).get('s1') == '18:30')
        page.screenshot(path=os.path.join(CAPT, 'simple-apres.png'), full_page=True)
        verifier('pas d’erreur JS (vue simple)', not err, err)

        print('Vue en heures')
        page.click('[data-vue="heures"]'); page.wait_for_selector('.cal-h')
        verifier('vue gardée sur l’appareil', page.evaluate(f"localStorage.getItem('locus-cal-vue-{U}')") == 'heures')
        page.wait_for_timeout(500); page.screenshot(path=os.path.join(CAPT, 'heures-avant.png'), full_page=True)
        piste = page.locator('.cal-p[data-jour="2026-11-27"]').bounding_box()
        x15 = piste['x'] + piste['width'] * (15 - 7) / 15 + 3
        glisser(page, '.cal-p[data-jour="2026-11-27"] ' + puce('Appeler le garage'), (x15 + 0, piste['y'] + 10))
        verifier('vue en heures : heure arrondie à la demi-heure', fs.ligne('biblio_rows', 'h:2026-W48')['t'].get('t1') in ('15:00', '15:30', '14:30'), fs.ligne('biblio_rows', 'h:2026-W48')['t'])
        verifier('vue en heures : la tâche perd son moment', 't:t1' not in fs.ligne('biblio_rows', 'h:2026-W48').get('m', {}))
        b = page.locator('.cal-p[data-jour="2026-11-24"] ' + puce('Cachao') + ' .poignee.d').bounding_box()
        page.mouse.move(b['x'] + 5, b['y'] + 8); page.mouse.down()
        pw = page.locator('.cal-p[data-jour="2026-11-24"]').bounding_box()['width'] / (15 * 60)
        for i in range(1, 8): page.mouse.move(b['x'] + 5 + 60 * pw * i / 7, b['y'] + 8); page.wait_for_timeout(15)
        page.mouse.up(); page.wait_for_timeout(1300)
        verifier('étirer un projet : durée 5 h, heure précise', fs.ligne('biblio_rows', 'h:2026-W48')['p'].get('p3|2026-11-24') == [{'h': '13:30', 'min': 300}], fs.ligne('biblio_rows', 'h:2026-W48')['p'])
        page.screenshot(path=os.path.join(CAPT, 'heures-telephone.png'), full_page=True)

        print('Vue mois')
        page.click('[data-vue="mois"]'); page.wait_for_selector('.cal-m')
        verifier('titre du mois', page.inner_text('#titre') == 'Novembre 2026', page.inner_text('#titre'))
        verifier('le job est dans la case du 27', page.locator('.cal-m-j[data-jour="2026-11-27"] ' + puce('Remplacement')).count() == 1)
        glisser(page, '.cal-m-j[data-jour="2026-11-27"] ' + puce('Remplacement'), '.cal-m-j[data-jour="2026-11-20"]')
        J = next(r for r in EV if r['titre'] == 'Remplacement')
        verifier('mois : jour changé, moment gardé', J['jour'] == '2026-11-20' and J['moment'] == 'matin', J)
        page.screenshot(path=os.path.join(CAPT, 'mois-telephone.png'), full_page=True)
        page.click('.cal-m-s:has-text("S49")'); page.wait_for_selector('.cal-h')
        verifier('mois → semaine choisie, dernière vue de semaine', page.inner_text('#titre') == 'Semaine 49')
        verifier('pas d’erreur JS', not err, err)
        page.goto(f'http://127.0.0.1:{PORT}/calendrier/'); page.wait_for_selector('.cal-s, .cal-h, .cal-m')
        verifier('rechargé sans adresse : la dernière vue choisie revient (mois)', page.locator('.cal-m').count() == 1)
        ctx.close()

        print('Largeur ordinateur')
        ctx, page, err = ouvrir(nav, fs, url='calendrier/?lundi=1&sem=2026-W48&vue=simple', largeur=1200)
        page.wait_for_timeout(1500)
        verifier('autre appareil : la séance placée se lit dans le carnet (logs), même sans rouvrir la Forge', page.locator('[data-jour="2026-11-26"][data-moment="matin"] ' + puce('Haut · technique')).count() == 1)
        page.screenshot(path=os.path.join(CAPT, 'simple-ordi.png'), full_page=True)
        verifier('pas d’erreur JS', not err, err)
        ctx.close()

        print('Sans la table locus_evenements')
        fs2 = FauxSupabase(donnees(avec_table=False))
        ctx, page, err = ouvrir(nav, fs2)
        verifier('message : lancer calendrier.sql', 'calendrier.sql' in page.inner_text('#etat'), page.inner_text('#etat'))
        try: page.wait_for_selector('.cal-s ' + puce('Grenier'), timeout=8000)
        except Exception: pass
        verifier('le reste s’affiche', page.locator('.cal-s ' + puce('Grenier')).count() == 1, page.locator('.cal-el').all_inner_texts())
        verifier('pas d’erreur JS', not err, err)
        ctx.close()

        print('Accueil : le numéro de semaine ouvre le calendrier')
        fs4 = FauxSupabase(donnees())
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs4.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/'); page.wait_for_selector('#b-semaine'); page.wait_for_timeout(800)
        page.click('#b-semaine'); page.wait_for_selector('iframe.dans.actif.vu', timeout=8000)
        fr = page.frame_locator('iframe.dans.actif')
        fr.locator('.cal-s').wait_for(timeout=8000)
        verifier('le calendrier s’ouvre par-dessus l’accueil, sur la semaine en cours', fr.locator('#titre').inner_text() == 'Semaine 48')
        page.screenshot(path=os.path.join(CAPT, 'accueil-calendrier.png'))
        fr.locator('.oh-orga').click(); page.wait_for_timeout(800)
        verifier('le retour referme le calendrier', page.locator('iframe.dans.actif').count() == 0 and page.locator('#b-semaine').is_visible())
        verifier('pas d’erreur JS (accueil)', not err, err)
        ctx.close()

        print('Routine du lundi : les étapes 8 à 11 sur le calendrier')
        fs5 = FauxSupabase(donnees())
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-cal-vuesem-{U}', 'simple');")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs5.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.on('console', lambda m: err.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        page.goto(f'http://127.0.0.1:{PORT}/'); page.wait_for_selector('#b-semaine'); page.wait_for_timeout(1200)
        def etape(k):
            page.evaluate(f"(()=>{{ if($plein.hidden) ouvrirRoutine(); R.etape=etapesActives().indexOf('{k}')+1; $plein.dataset.e=''; vRoutine(); }})()")
            page.wait_for_selector('#r-cal .cal-s', timeout=8000); page.wait_for_timeout(1200)
        etape('agenda')
        verifier('agenda : Proton dans le calendrier', page.locator('#r-cal ' + puce('Dentiste')).count() == 1)
        verifier('agenda : seulement Proton et rendez-vous (pas les projets)', page.locator('#r-cal ' + puce('Grenier')).count() == 0)
        verifier('agenda : calendriers lus', 'calendriers lus' in page.inner_text('#r-cals').lower())
        page.click('#r-cal [data-jour="2026-11-26"][data-moment="aprem"]'); page.fill('.cal-sheet #e-titre', 'Coiffeur'); page.click('.cal-sheet #q-mom [data-q="heure"]'); page.fill('.cal-sheet #q-heure', '16:00'); page.click('.cal-sheet [data-r="evOk"]'); page.wait_for_timeout(1200)
        verifier('agenda : toucher une case ajoute un rendez-vous', any(r['titre'] == 'Coiffeur' and r['jour'] == '2026-11-26' for r in fs5.db['locus_evenements']) and page.locator('#r-cal ' + puce('Coiffeur')).count() == 1)
        page.screenshot(path=os.path.join(CAPT, 'routine-agenda.png'), full_page=True)
        etape('projets')
        verifier('projets : Grenier à sa place', page.locator('#r-cal [data-jour="2026-11-24"][data-moment="aprem"] ' + puce('Grenier')).count() == 1)
        page.click('#r-cal details[data-cal-det="autres"] summary')
        glisser(page, '#r-cal .cal-boite ' + puce('Cachao'), '#r-cal [data-jour="2026-11-25"][data-moment="matin"]')
        verifier('projets : glisser depuis « À placer »', '2026-11-25' in fs5.ligne('rows', 'p:p3')['days'])
        verifier('projets : le compte des projets', 'cette semaine' in page.inner_text('#corps'))
        page.screenshot(path=os.path.join(CAPT, 'routine-projets.png'), full_page=True)
        etape('forge')
        glisser(page, '#r-cal .cal-boite ' + puce('Haut · technique'), '#r-cal [data-jour="2026-11-26"][data-moment="matin"]')
        verifier('entraînements : séance placée', fs5.ligne('carnet', 'logs/2026-W48')['sessions'].get('s2', {}).get('day') == 3)
        verifier('entraînements : les projets sont là, immobiles', page.locator('#r-cal ' + puce('Grenier') + '.pale').count() == 1 and page.locator('#r-cal ' + puce('Grenier') + '[data-cal-drag]').count() == 0)
        etape('taches')
        glisser(page, '#r-cal .cal-boite ' + puce('Trier les factures'), '#r-cal [data-jour="2026-11-27"][data-moment="aprem"]')
        verifier('tâches : tâche placée', fs5.ligne('biblio_rows', 'n:t2').get('jour') == '2026-11-27')
        verifier('tâches : le jour revient dans la routine (B)', page.evaluate("B['n:t2'].jour") == '2026-11-27')
        page.click('#r-cal [data-cal-vue="heures"]'); page.wait_for_selector('#r-cal .cal-h')
        verifier('choix de la vue dans la routine, gardé', page.evaluate(f"localStorage.getItem('locus-cal-vuesem-{U}')") == 'heures')
        page.evaluate("(()=>{ R.etape=etapesActives().indexOf('claude')+1; $plein.dataset.e=''; vRoutine(); })()"); page.wait_for_timeout(500)
        t = page.inner_text('#t-claude')
        verifier('texte pour Claude : planning lu dans le calendrier', all(x in t for x in ['PLANNING S48', 'lun 23 : 09:00–10:00 Dentiste (Proton)', '- toute la semaine : Site GDT', 'après-midi : Grenier', 'matin : Forge : Haut · technique', '16:00–17:00 Rendez-vous : Coiffeur', 'après-midi : Tâche : Trier les factures', 'échéance : Payer la facture']), t)
        verifier('pas d’erreur JS (routine)', not err, err)
        ctx.close()

        print('Vue simple (02.12) : matin au-dessus, 3 rangées, journée à gauche ; lien événement ↔ projet')
        fs9 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs9)
        m = page.locator('[data-jour="2026-11-24"][data-moment="matin"]').bounding_box(); a = page.locator('[data-jour="2026-11-24"][data-moment="aprem"]').bounding_box()
        verifier('le matin au-dessus de l’après-midi', m['y'] + m['height'] <= a['y'] + 1 and abs(m['x'] - a['x']) < 2, (m, a))
        verifier('une demi-journée haute comme 3 bulles', m['height'] >= 80, m)
        verifier('ce qui prend toute la journée : colonne à gauche, sur toute la hauteur', page.locator('.cal-s-jour[data-jour="2026-11-28"] ' + puce('Vacances Lucie')).count() == 1 and page.locator('.cal-s-jour[data-jour="2026-11-28"]').bounding_box()['height'] >= m['height'] * 2)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Repas chez Lou'); page.fill('#e-jour', '2026-11-24'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '12:00'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        def posi(sel, d, mo):
            pv = page.locator(f'[data-jour="{d}"][data-moment="{mo}"] .piste').bounding_box(); b = page.locator(f'[data-jour="{d}"][data-moment="{mo}"] .piste ' + sel).bounding_box()
            return (round(b['y'] - pv['y']), round(b['height'])) if b and pv else None
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Atelier'); page.fill('#e-jour', '2026-11-24'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '13:30'); page.fill('#e-fin', '17:30'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        r1 = posi(puce('Repas chez Lou'), '2026-11-24', 'matin'); r2 = posi(puce('Atelier'), '2026-11-24', 'aprem')
        verifier('échelle de temps : 12:00 en bas du matin', r1 and abs(r1[0] - 135) < 4, r1)
        verifier('échelle de temps : 13:30–17:30, haut comme 4 h (presque tout l’après-midi)', r2 and abs(r2[0] - 27) < 4 and r2[1] > 100, r2)
        verifier('sans heure : en tête de la demi-journée (Grenier posé sur l’après-midi)', page.locator('[data-jour="2026-11-24"][data-moment="aprem"] .tete ' + puce('Grenier')).count() == 1)
        verifier('échelle de temps : les heures à gauche', '13' in page.locator('[data-jour="2026-11-24"][data-moment="aprem"] .regle').inner_text())
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Visite chantier'); page.fill('#e-jour', '2026-11-26'); page.click('#q-mom [data-q="aprem"]')
        page.select_option('#e-lien', 'p1'); page.wait_for_timeout(200)
        verifier('lien projet : les tâches du projet dans la fiche', page.locator('.cal-sheet [data-tp]').count() == 2)
        page.locator('.cal-sheet [data-tp="0"]').check(); page.wait_for_timeout(1400)
        verifier('lien projet : cocher une tâche coche celle du projet', fs9.ligne('rows', 'p:p1')['tasks'][-1].get('t') == 'Commander la ouate' and fs9.ligne('rows', 'p:p1')['tasks'][-1].get('d') is True, fs9.ligne('rows', 'p:p1')['tasks'])
        page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        Vc = next(r for r in fs9.db['locus_evenements'] if r['titre'] == 'Visite chantier')
        verifier('lien projet : enregistré (lien.projet), émoji du projet sur l’élément', Vc.get('lien') == {'projet': 'p1'} and page.locator(puce('🏠 Visite chantier')).count() == 1, Vc)
        n = page.evaluate("C.evenementsDuProjet('p1').then(L=>L.map(r=>r.titre))")
        verifier('pour L’établi 2 : C.evenementsDuProjet', n == ['Visite chantier'], n)
        page.evaluate("C.nouveau({jour:'2026-11-27',projet:'p1'})"); page.wait_for_timeout(200)
        verifier('pour L’établi 2 : C.nouveau({projet}) ouvre un événement déjà lié', page.input_value('.cal-sheet #e-lien') == 'p1')
        page.click('.cal-sheet [data-r="fermer"]')
        page.screenshot(path=os.path.join(CAPT, 'simple-02-12.png'), full_page=True)
        verifier('pas d’erreur JS (vue simple 02.12)', not err, err)
        ctx.close()

        print('Règles en bulles, modèles, vue journée (compte Neutre)')
        fs7 = FauxSupabase(donnees())
        fs7.ligne('carnet', 'locus/semaines')['semaines']['2026-W48'][1]['opt'] = True  # s2 facultative : le sport a une bulle à lui
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs7.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.on('console', lambda m: err.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W48&vue=simple'); page.wait_for_selector('.cal-s', timeout=8000); page.wait_for_timeout(1500)
        verifier('plus de scores : pas de pastilles de règles', page.locator('.cal-regles').count() == 0)
        page.click('details[data-cal-det="tray"] summary'); page.wait_for_timeout(200)
        bul = lambda t: page.locator(f'.cal-boite .cal-el:has-text("{t}")').count()
        verifier('bulles : Congé ×3 (2,5 arrondi), Sport ×1 (la séance placée compte), Temps libre ×1, Admin ×1 (nov.)', bul('Congé') == 3 and bul('Sport') == 1 and bul('Temps libre') == 1 and page.locator('.cal-boite .cal-el:has-text("Admin · nov.")').count() == 1, page.locator('.cal-boite .cal-el').all_inner_texts())
        page.screenshot(path=os.path.join(CAPT, 'bulles.png'), full_page=True)
        glisser(page, '.cal-boite ' + puce('Congé'), '.cal-s-l[data-jour="2026-11-27"]')
        Cg = [r for r in fs7.db['locus_evenements'] if r['type'] == 'conge']
        verifier('bulle posée sur le jour : un congé d’une journée (compte 2)', len(Cg) == 1 and Cg[0]['jour'] == '2026-11-27' and not Cg[0]['moment'] and not Cg[0]['debut'], Cg)
        page.click('details[data-cal-det="tray"] summary') if not page.locator('details[data-cal-det="tray"][open]').count() else None
        verifier('il reste 1 bulle Congé', bul('Congé') == 1, page.locator('.cal-boite .cal-el').all_inner_texts())
        glisser(page, '.cal-boite ' + puce('Temps libre'), '[data-jour="2026-11-28"][data-moment="aprem"]')
        Tl = [r for r in fs7.db['locus_evenements'] if r['titre'] == 'Temps libre']
        verifier('bulle Temps libre : un événement avec l’étiquette, sur l’après-midi', len(Tl) == 1 and Tl[0]['options'].get('etiquettes') == ['temps libre'] and Tl[0]['moment'] == 'aprem', Tl)
        page.click('details[data-cal-det="tray"] summary') if not page.locator('details[data-cal-det="tray"][open]').count() else None
        verifier('la bulle Temps libre a disparu', bul('Temps libre') == 0)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-modele="uma-matin"]'); page.fill('.cal-sheet #e-jour', '2026-11-26'); page.fill('.cal-sheet #q-heure', '08:30'); page.click('.cal-sheet [data-r="evOk"]'); page.wait_for_timeout(2500)
        U_ = [r for r in fs7.db['locus_evenements'] if r.get('modele') and not r.get('deleted')]
        T = {r.get('modele_role'): r for r in U_}
        verifier('UMA : l’ancre et ses 4 éléments ; tupp la veille 20:00, réveil 6:45', len(U_) == 5 and T['tupp']['jour'] == '2026-11-25' and T['tupp']['debut'].startswith('20:00') and T['reveil']['debut'].startswith('06:45'), T)
        page.click('details[data-cal-det="tray"] summary') if not page.locator('details[data-cal-det="tray"][open]').count() else None
        verifier('poser une UMA fait disparaître la bulle Sport', bul('Sport') == 0, page.locator('.cal-boite .cal-el').all_inner_texts())
        glisser(page, '[data-jour="2026-11-26"][data-moment="matin"] ' + puce('UMA matin'), '[data-jour="2026-11-27"][data-moment="matin"]')
        page.wait_for_timeout(1500)
        T = {r.get('modele_role'): r for r in fs7.db['locus_evenements'] if r.get('modele') and not r.get('deleted')}
        verifier('UMA déplacée : la chaîne suit', T['ancre']['jour'] == '2026-11-27' and T['tupp']['jour'] == '2026-11-26', T)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-r="modeles"]'); page.wait_for_timeout(200)
        verifier('modèles : d’abord la liste, on choisit lequel régler', page.locator('.cal-sheet [data-r="mdChoix"]').count() == 2 and page.locator('.cal-sheet [data-m]').count() == 0)
        page.click('.cal-sheet [data-r="mdChoix"][data-i="0"]'); page.wait_for_timeout(200)
        verifier('modèles : un seul à la fois, début et fin', page.locator('.cal-sheet [data-m]').count() == 1 and page.input_value('.cal-sheet [data-k="fin"]') == '12:30')
        page.fill('.cal-sheet [data-k="fin"]', '12:00'); page.locator('.cal-sheet [data-e="2"] [data-k="heure"]').fill('07:50'); page.click('.cal-sheet [data-r="mdOk"]'); page.wait_for_timeout(800)
        M0 = page.evaluate(f"LocusProfil.lire('{U}').modeles")[0]
        verifier('modèles : heure de fin → durée 3 h 30 ; train à 7:50', M0['fin'] == '12:00' and M0['duree'] == 210 and next(e for e in M0['elements'] if e['role'] == 'train')['heure'] == '07:50', M0)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-modele="uma-aprem"]'); page.click('.cal-sheet [data-r="modeles"]'); page.wait_for_timeout(200)
        verifier('modèles : « Régler » depuis un modèle choisi ouvre celui-là', page.input_value('.cal-sheet [data-m] [data-k="nom"]') == 'UMA après-midi')
        page.click('.cal-sheet [data-r="fermer"]')
        print('Vue journée')
        verifier('Neutre : le zoom est « Journée »', page.locator('[data-vue="journee"]').count() == 1 and page.locator('[data-vue="heures"]').count() == 0)
        page.click('.cal-s-l[data-jour="2026-11-24"]'); page.wait_for_selector('.cal-pv', timeout=5000); page.wait_for_timeout(500)
        verifier('toucher un jour (vue simple) ouvre sa journée', page.inner_text('#titre') == 'Mardi 24 nov.', page.inner_text('#titre'))
        g = page.locator('.cal-pv ' + puce('Grenier')).bounding_box(); pv = page.locator('.cal-pv').bounding_box()
        verifier('journée : Grenier à 13:30, de haut en bas', abs((g['y'] - pv['y']) - (13.5 - 7) * 48) < 3 and g['height'] > 150, (g, pv))
        glisser(page, '.cal-pv ' + puce('Grenier'), (pv['x'] + pv['width'] / 2, pv['y'] + (9 - 7) * 48 + g['height'] / 2 + 4))  # on garde l'endroit où on l'a pris
        Hh = fs7.ligne('biblio_rows', 'h:2026-W48')['p'].get('p1|2026-11-24')
        verifier('journée : glisser vers 9:00', Hh and Hh[0]['h'] in ('09:00', '08:30', '09:30'), Hh)
        b = page.locator('.cal-pv ' + puce('Grenier') + ' .poignee.d').bounding_box()
        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + 5); page.mouse.down()
        for i in range(1, 8): page.mouse.move(b['x'] + b['width'] / 2, b['y'] + 5 + 48 * i / 7); page.wait_for_timeout(15)
        page.mouse.up(); page.wait_for_timeout(1300)
        Hh = fs7.ligne('biblio_rows', 'h:2026-W48')['p'].get('p1|2026-11-24')
        verifier('journée : tirer le bas allonge (5 h)', Hh and Hh[0]['min'] == 300, Hh)
        page.click('.cal-js [data-cal-jour="2026-11-26"]'); page.wait_for_timeout(400)
        verifier('journée : les jours de la semaine en haut, on change de jour', page.inner_text('#titre') == 'Jeudi 26 nov.' and page.locator('.cal-pv ' + puce('Appeler le garage')).count() == 1, (page.inner_text('#titre'), page.locator('.cal-pv .cal-el').all_inner_texts()))
        page.click('#n-suiv'); page.wait_for_timeout(400)
        verifier('journée : › = le jour suivant', page.inner_text('#titre') == 'Vendredi 27 nov.')
        page.screenshot(path=os.path.join(CAPT, 'journee.png'), full_page=True)
        print('Organiser une semaine pas encore remplie')
        page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W49&vue=simple'); page.wait_for_selector('.cal-org', timeout=8000); page.wait_for_timeout(800)
        verifier('logo de calendrier : les dates plutôt que les numéros', page.inner_text('#titre') == '30 nov. – 6 déc.' and 'S' not in page.inner_text('#n-suiv'), (page.inner_text('#titre'), page.inner_text('#n-suiv')))
        verifier('bande : 1. les rendez-vous', page.locator('.cal-org[data-org="rdv"]').count() == 1 and 'Place tes rendez-vous' in page.inner_text('.cal-org'))
        page.screenshot(path=os.path.join(CAPT, 'organiser-1.png'), full_page=True)
        page.click('[data-cal-org="fait"]'); page.wait_for_timeout(900)
        verifier('bande : 2. les bulles (Congé, Sport, Temps libre)', page.locator('.cal-org[data-org="bulles"]').count() == 1 and page.locator('.cal-org .cal-el:has-text("Congé")').count() == 3 and page.locator('.cal-org .cal-el:has-text("Sport")').count() >= 1, page.inner_text('.cal-org'))
        verifier('organiser : l’étape est gardée (h:2026-W49.org)', (fs7.ligne('biblio_rows', 'h:2026-W49') or {}).get('org') == 'bulles')
        glisser(page, '.cal-org ' + puce('Sport'), '[data-jour="2026-12-01"][data-moment="aprem"]')
        verifier('organiser : une bulle Sport posée → un événement « Sport »', any(r['titre'] == 'Sport' and r['jour'] == '2026-12-01' and r['options'].get('etiquettes') == ['sport'] for r in fs7.db['locus_evenements']))
        page.screenshot(path=os.path.join(CAPT, 'organiser-2.png'), full_page=True)
        page.click('[data-cal-org="fait"]'); page.wait_for_timeout(900)
        verifier('bande : 3. le reste (projets, tâches)', page.locator('.cal-org[data-org="reste"]').count() == 1 and 'TÂCHES' in page.inner_text('.cal-org').upper(), page.inner_text('.cal-org'))
        page.click('[data-cal-org="fait"]'); page.wait_for_timeout(900)
        verifier('terminé : la semaine est organisée, « À placer » revient', fs7.ligne('biblio_rows', 'h:2026-W49').get('org') == 'fait' and page.locator('.cal-org').count() == 0 and page.locator('details[data-cal-det="tray"]').count() == 1)
        page.click('details[data-cal-det="tray"] summary'); page.click('[data-cal-org="ouvrir"]'); page.wait_for_timeout(900)
        verifier('« Organiser la semaine » la rouvre', page.locator('.cal-org[data-org="rdv"]').count() == 1)
        page.click('[data-cal-org="tard"]'); page.wait_for_timeout(500)
        verifier('« Plus tard » la cache', page.locator('.cal-org').count() == 0)
        verifier('pas d’erreur JS (bulles, journée, organiser)', not err, err)
        ctx.close()

        print('Routine : la bande « Organiser » à chaque étape de placement')
        fs10 = FauxSupabase(donnees()); fs10.ligne('biblio_rows', 'h:2026-W48').pop('org')
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-cal-vuesem-{U}', 'simple');")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs10.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/'); page.wait_for_selector('#b-semaine'); page.wait_for_timeout(1200)
        verifier('accueil Village : le numéro de semaine reste (avec « SEM » au-dessus)', page.inner_text('#b-semaine').split() == ['SEM', '48'])
        def etape2(k):
            page.evaluate(f"(()=>{{ if($plein.hidden) ouvrirRoutine(); R.etape=etapesActives().indexOf('{k}')+1; $plein.dataset.e=''; vRoutine(); }})()")
            page.wait_for_selector('#r-cal .cal-s', timeout=8000); page.wait_for_timeout(1000)
        etape2('agenda'); a1 = page.locator('#r-cal .cal-org[data-org="rdv"]').count()
        etape2('forge'); a2 = page.locator('#r-cal .cal-org[data-org="bulles"] ' + puce('Haut · technique')).count()
        etape2('taches'); a3 = page.locator('#r-cal .cal-org[data-org="reste"] ' + puce('Trier les factures')).count() and page.locator('#r-cal .cal-org [data-cal-org="fait"]').count() == 0
        verifier('routine : agenda = 1, entraînements = 2, tâches = 3, sans « Fait »', a1 == 1 and a2 == 1 and a3, (a1, a2, a3))
        page.evaluate("(()=>{ R.etape=etapesActives().length; $plein.dataset.e=''; vRoutine(); })()"); page.wait_for_timeout(400)
        page.click('[data-r="suiv"]'); page.wait_for_timeout(1500)
        verifier('routine terminée : la semaine est organisée', fs10.ligne('biblio_rows', 'h:2026-W48').get('org') == 'fait', fs10.ligne('biblio_rows', 'h:2026-W48'))
        verifier('pas d’erreur JS (routine organiser)', not err, err)
        ctx.close()

        print('Admin : lancement, vue de travail, temps par chose')
        fs8 = FauxSupabase(donnees())
        fs8.db['locus_evenements'].append({'user_id': U, 'id': 'adm1', 'jour': '2026-11-25', 'moment': 'aprem', 'debut': None, 'type': 'admin', 'titre': 'Admin', 'options': {}, 'deleted': False})
        fs8.db['biblio_rows'].append({'user_id': U, 'key': 'ad:liste', 'deleted': False, 'data': {'choses': [], 'hist': {'fam:factures': [{'j': '2026-11-11', 'min': 10}, {'j': '2026-11-18', 'min': 20}], 'fam:ipa': [{'j': '2026-10-01', 'min': None}]}, 'sauf': {}}})
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 13, 0)); page.route(SB + '/**', fs8.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/'); page.wait_for_selector('#b-semaine')
        verifier('accueil Neutre : logo de calendrier avec le jour', page.locator('#b-semaine.logo').count() == 1 and '25' in page.inner_text('#b-semaine'), page.inner_text('#b-semaine'))
        try: page.wait_for_selector('#b-admin', timeout=8000)
        except Exception: pass
        verifier('accueil : bouton Admin le jour d’une demi-journée Admin', page.locator('#b-admin').count() == 1 and 'cet après-midi' in page.inner_text('#b-admin'))
        page.click('#b-admin'); page.wait_for_selector('iframe.dans.actif.vu', timeout=8000)
        fr = page.frame_locator('iframe.dans.actif'); fr.locator('.fam').first.wait_for(timeout=8000); page.wait_for_timeout(600)
        verifier('lancement : « Voici ce qui est prévu aujourd’hui », les 5 familles', 'Voici ce qui est prévu' in fr.locator('#vue-l h1').inner_text() and fr.locator('.fam:not([data-fam="_ail"])').count() == 5)
        verifier('lancement : temps moyen (≈ 15 min), min et max au toucher', '≈ 15 min' in fr.locator('[data-fam="factures"]').inner_text() and '10 min' in (fr.locator('[data-fam="factures"] .moy').get_attribute('title') or ''))
        verifier('lancement : pas fait depuis un mois = mis en évidence', fr.locator('[data-fam="ipa"] .chose.vieille').count() == 1 and 'pas fait depuis' in fr.locator('[data-fam="ipa"]').inner_text())
        fr.locator('[data-ajout="mails"]').fill('Répondre à la caisse'); fr.locator('[data-ajout="mails"]').press('Enter'); page.wait_for_timeout(600)
        fr.locator('[data-sauf="fam:candidatures"]').click(); page.wait_for_timeout(500)
        L_ = fs8.ligne('biblio_rows', 'ad:liste')
        verifier('lancement : ajouter une chose (elle reviendra), enlever une famille pour cette semaine', any(c['t'] == 'Répondre à la caisse' and c['fam'] == 'mails' for c in L_['choses']) and L_['sauf'].get('2026-W48') == ['fam:candidatures'], L_)
        page.screenshot(path=os.path.join(CAPT, 'admin-lancement.png'), full_page=True)
        fr.locator('[data-r="demarrer"]').click(); page.wait_for_timeout(700)
        verifier('Démarrer : la vue de travail, 4 cases, le minuteur tourne', fr.locator('#vue-t:not([hidden])').count() == 1 and fr.locator('#travail [data-x]').count() == 4 and fr.locator('#vue-t [data-ajout]').count() == 0 and 'Travail' in fr.locator('.minu .phase').inner_text())
        page.clock.set_system_time(datetime(2026, 11, 25, 13, 10, 0)); page.wait_for_timeout(800)
        fr.locator('#travail [data-x="fam:factures"]').check(); page.wait_for_timeout(700)
        D_ = fs8.ligne('biblio_rows', 'ad:2026-11-25')
        verifier('temps mesuré depuis « Démarrer » (10 min)', abs(D_['x']['fam:factures']['ms'] - 600000) < 5000, D_)
        verifier('cochée : descend en bas, d’une autre couleur', 'Factures' in fr.locator('#travail .chose').last.inner_text() and fr.locator('#travail .chose.x').count() == 1)
        page.clock.set_system_time(datetime(2026, 11, 25, 14, 10, 0)); page.wait_for_timeout(1500)
        fr.locator('#travail [data-x="fam:ipa"]').check(); page.wait_for_timeout(700)
        D_ = fs8.ligne('biblio_rows', 'ad:2026-11-25'); H_ = fs8.ligne('biblio_rows', 'ad:liste')['hist']
        verifier('temps depuis le coche précédent, pause déduite (70 min − 10 de pause = 50 min)', abs(D_['x']['fam:ipa']['ms'] - 50 * 60000) < 5000, D_['x'])
        verifier('gardé par chose (historique : 3 fois pour les factures, 10 min aujourd’hui)', len(H_['fam:factures']) == 3 and H_['fam:factures'][-1] == {'j': '2026-11-25', 'min': 10.0}, H_)
        page.screenshot(path=os.path.join(CAPT, 'admin-travail.png'), full_page=True)
        fr.locator('[data-r="liste"]').click(); page.wait_for_timeout(300)
        verifier('retour à la liste : « Reprendre »', 'Reprendre' in fr.locator('[data-r="demarrer"]').inner_text())
        fr.locator('.oh-orga').click(); page.wait_for_timeout(800)
        verifier('Admin : le retour referme', page.locator('iframe.dans.actif').count() == 0)
        verifier('pas d’erreur JS (Admin)', not err, err)
        ctx.close()

        print('Modèle commun d’une tâche (07.12) : creerTache, duJour, cocherEl')
        fs13 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs13)
        page.evaluate("C.creerTache({t:'Envoyer le devis', ou:'d:d1', jour:'2026-11-24', admin:true})"); page.wait_for_timeout(1500)
        page.evaluate("C.creerTache({t:'Commander les vis', ou:'p:p1', jour:'2026-11-23', due:'2026-11-30'})"); page.wait_for_timeout(1500)
        D1 = fs13.ligne('rows', 'd:d1')['tasks']; E1 = next((x for x in D1 if x.get('t') == 'Envoyer le devis'), {})
        verifier('creerTache : dans les tasks du domaine, jour et admin', E1.get('jour') == '2026-11-24' and E1.get('admin') is True and E1.get('id'), D1)
        dj = page.evaluate("C.duJour('2026-11-25').then(r=>({retard:r.retard.map(x=>[x.src,x.titre,x.de]), jour:r.jour.map(x=>[x.src,x.titre]), ech:r.echeances.map(x=>[x.titre,x.due,x.de])}))")
        verifier('duJour : en retard (jour passé, pas faites), avec où elles vivent', ['q', 'Commander les vis', '🏠 Grenier'] in dj['retard'] and ['q', 'Envoyer le devis', '🗂 Admin'] in dj['retard'], dj)
        verifier('duJour : échéances proches (pas les faites)', ['Payer la facture', '2026-11-26', '🗂 Admin'] in dj['ech'] and ['Commander les vis', '2026-11-30', '🏠 Grenier'] in dj['ech'] and not any(e[0] == 'Fait déjà' for e in dj['ech']), dj)
        dj26 = page.evaluate("C.duJour('2026-11-26').then(r=>r.jour.map(x=>[x.src,x.titre]))")
        verifier('duJour : le jour même (tâche libre de la routine)', ['t', 'Appeler le garage'] in dj26, dj26)
        verifier('calendrier : une tâche en retard reste visible, marquée', page.locator('[data-jour-l="2026-11-23"] .cal-el.retard').count() == 1)
        verifier('calendrier : échéance = drapeau', page.locator('[data-jour-l="2026-11-26"] ' + puce('⚑ Payer la facture')).count() == 1)
        page.evaluate("C.duJour('2026-11-25').then(r=>C.cocherEl(r.retard.find(x=>x.titre==='Commander les vis'),true))"); page.wait_for_timeout(1500)
        page.evaluate("C.duJour('2026-11-26').then(r=>C.cocherEl(r.jour.find(x=>x.titre==='Appeler le garage'),true))"); page.wait_for_timeout(800)
        page.evaluate("C.duJour('2026-11-24').then(r=>C.cocherEl(r.jour.find(x=>x.src==='f'),true))"); page.wait_for_timeout(800)
        P1 = next(x for x in fs13.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Commander les vis')
        verifier('cocherEl : tâche de projet (d, fLe)', P1.get('d') is True and P1.get('fLe') == '2026-11-25', P1)
        verifier('cocherEl : tâche libre de la Bibliothèque', fs13.ligne('biblio_rows', 'n:t1').get('x') is True)
        verifier('cocherEl : séance de la Forge (logs, done)', fs13.ligne('carnet', 'logs/2026-W48')['sessions']['s1'].get('done') is True and fs13.ligne('carnet', 'logs/2026-W48')['sessions']['s1'].get('day') == 1)
        dj2 = page.evaluate("C.duJour('2026-11-25').then(r=>r.retard.map(x=>x.titre))")
        verifier('cocher à un endroit coche partout : plus en retard', 'Commander les vis' not in dj2, dj2)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixTache"]'); page.wait_for_timeout(200)
        verifier('nouvelle tâche : sans Pro / Perso, les domaines épinglés en puces ; tout dans la liste', page.locator('#tq-ou option[value="d:d1"]').count() == 1 and page.locator('#tq-ou option[value="p:p1"]').count() == 1)
        page.fill('#tq-t', 'Sans lieu'); page.click('[data-r="tqOk"]'); page.wait_for_timeout(300)
        verifier('nouvelle tâche : il faut dire où elle vit', page.locator('#tq-t').count() == 1)
        page.select_option('#tq-ou', 'd:d1'); page.locator('#tq-admin').check(); page.click('[data-jr="tq-jour"][data-v="0"]'); page.click('[data-r="tqOk"]'); page.wait_for_timeout(1500)
        S_ = next((x for x in fs13.ligne('rows', 'd:d1')['tasks'] if x.get('t') == 'Sans lieu'), {})
        verifier('nouvelle tâche : Aujourd’hui, Admin, dans le domaine', S_.get('jour') == '2026-11-25' and S_.get('admin') is True, S_)
        verifier('pas d’erreur JS (modèle commun)', not err, err)
        ctx.close()

        print('Admin (07.12) : familles réglables, chaque mois, tâches marquées admin, reprise')
        fs14 = FauxSupabase(donnees())
        fs14.ligne('rows', 'd:d1')['tasks'].append({'id': 'ta', 't': 'Remplir l’attestation', 'admin': True, 'jour': '2026-11-24'})
        fs14.db['biblio_rows'].append({'user_id': U, 'key': 'ad:2026-11-18', 'deleted': False, 'data': {'liste': ['fam:mails', 'fam:ipa'], 'x': {'fam:mails': {'le': '2026-11-18T10:00:00Z', 'ms': 60000}}}})
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 13, 0)); page.route(SB + '/**', fs14.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/admin/?jour=2026-11-25'); page.wait_for_selector('.fam'); page.wait_for_timeout(2000)
        verifier('reprise : bandeau « 1 tâche reprise » et mention sur la chose', '1 tâche reprise' in page.inner_text('#vue-l') and page.locator('[data-fam="ipa"] .rep').count() == 1, page.inner_text('#vue-l')[:300])
        verifier('tâches marquées admin, d’ailleurs : avec où elles vivent, en retard', 'Remplir l’attestation' in page.inner_text('[data-fam="_ail"]') and '🗂 Admin' in page.inner_text('[data-fam="_ail"]') and 'en retard' in page.inner_text('[data-fam="_ail"]'))
        page.click('[data-r="regl"]'); page.click('[data-r="famPlus"]'); page.locator('[data-famnom]').last.fill('Site comedien.ch'); page.locator('[data-famnom="0"]').fill('Mails et messages'); page.click('[data-r="reglOk"]'); page.wait_for_timeout(1200)
        F_ = page.evaluate(f"LocusProfil.lire('{U}').familles")
        verifier('familles réglables : ajouter, renommer (dans le profil)', F_[0]['nom'] == 'Mails et messages' and F_[-1]['nom'] == 'Site comedien.ch' and page.locator('.fam h2:has-text("Site comedien.ch")').count() == 1, F_)
        fid = F_[-1]['id']
        page.locator(f'[data-ajout="{fid}"]').fill('Mettre la photo à jour'); page.locator(f'[data-ajout="{fid}"]').press('Enter'); page.wait_for_timeout(500)
        page.locator('[data-ajout="candidatures"]').fill('Candidatures'); page.locator('[data-ajout="candidatures"]').press('Enter'); page.wait_for_timeout(500)
        cid = next(c['id'] for c in fs14.ligne('biblio_rows', 'ad:liste')['choses'] if c['t'] == 'Candidatures')
        page.click(f'[data-mois="{cid}"]'); page.wait_for_timeout(500)
        verifier('élément par mois : « Candidatures · novembre »', 'Candidatures · novembre' in page.inner_text('[data-fam="candidatures"]') and next(c for c in fs14.ligne('biblio_rows', 'ad:liste')['choses'] if c['id'] == cid).get('mois') is True)
        page.screenshot(path=os.path.join(CAPT, 'admin-0712.png'), full_page=True)
        page.click('[data-r="demarrer"]'); page.wait_for_timeout(700)
        verifier('vue de travail : la tâche admin d’ailleurs y est, la reprise en tête', page.locator('#travail [data-x^="q|d:d1|ta"]').count() == 1 and 'reprise' in page.locator('#travail .chose').first.inner_text().lower(), (page.locator('#travail [data-x]').count(), page.locator('#travail .chose').all_inner_texts()))
        page.locator('#travail [data-x^="q|d:d1|ta"]').check(); page.wait_for_timeout(1800)
        TA = next(x for x in fs14.ligne('rows', 'd:d1')['tasks'] if x.get('id') == 'ta')
        verifier('cocher dans l’Admin coche la tâche dans son domaine (C.cocherEl)', TA.get('d') is True and TA.get('fLe') == '2026-11-25', TA)
        page.locator(f'#travail [data-x="{cid}"]').check(); page.wait_for_timeout(700)
        page.goto(f'http://127.0.0.1:{PORT}/admin/?jour=2026-11-26'); page.wait_for_selector('.fam'); page.wait_for_timeout(1500)
        verifier('chaque mois : faite ce mois-ci, elle attend le mois suivant', '✓ fait ce mois' in page.inner_text('[data-fam="candidatures"]'))
        verifier('pas d’erreur JS (Admin 07.12)', not err, err)
        ctx.close()

        print('Inventaire, lot 1 (08.12) : aides, corrections')
        fs15 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs15)
        page.click('#fab')
        verifier('aides : explications de « Ajouter » marquées aide', page.locator('.cal-sheet .grand-choix .aide').count() == 4)
        page.click('.cal-sheet [data-r="fermer"]') if page.locator('.cal-sheet [data-r="fermer"]').count() else page.keyboard.press('Escape')
        page.evaluate("C.creerTache({t:'Rappeler Paul', ou:'d:d1', jour:'2026-11-25', due:'2026-11-28'})"); page.wait_for_timeout(1200)
        page.click(puce('Rappeler Paul')); page.wait_for_timeout(300)
        w = page.locator('#q-due').bounding_box()
        verifier('CAL-10 : champ échéance de taille normale', w and w['height'] < 70 and w['width'] < 260, w)
        page.click('.cal-sheet [data-r="fermer"]')
        verifier('« Proton lu » quand un calendrier est relié', 'Proton' in page.inner_text('#etat'))
        ctx.close()
        fs15b = FauxSupabase(donnees()); fs15b.db['locus_calendriers'] = []; fs15b.proton = {'ev': [], 'cals': [], 'erreurs': []}
        ctx, page, err = ouvrir(nav, fs15b)
        verifier('« Proton lu » caché sans calendrier Proton', 'Proton' not in page.inner_text('#etat'), page.inner_text('#etat'))
        ctx.close()

        print('P-11 : sur un téléphone, la semaine en cours commence aujourd’hui')
        ctx, page, err = ouvrir(nav, FauxSupabase(donnees()), url='calendrier/?sem=2026-W48&vue=simple')
        J = page.locator('.cal-s-j').evaluate_all("L=>L.map(x=>x.dataset.jourL)")
        verifier('P-11 : du mercredi 25 au mardi 1er', J[0] == '2026-11-25' and J[-1] == '2026-12-01' and len(J) == 7, J)
        ctx.close()

        print('Agendas, congés, rappels par défaut, échéance sur place, répétitions, annuler')
        fs16 = FauxSupabase(donnees())
        fs16.db['rows'].append({'user_id': U, 'key': 'p:p4', 'deleted': False, 'updated_at': '2026-11-25T00:00:00Z', 'data': {'id': 'p4', 'name': 'Étapes', 'tasks': [{'t': 'Étape A'}, {'t': 'a1', 'n': 1}]}})
        ctx, page, err = ouvrir(nav, fs16)
        page.click('.outils [data-r="conges"]'); page.fill('#cg-s', '2026-11-27'); page.fill('#cg-l', 'Pont'); page.click('[data-cg-plus]'); page.wait_for_timeout(800)
        O = [r for r in fs16.db['rows'] if r['key'].startswith('o:')]
        verifier('Congés : ligne o: (comme l’Établi)', len(O) == 1 and O[0]['data']['s'] == '2026-11-27' and O[0]['data']['e'] == '2026-11-27' and O[0]['data']['l'] == 'Pont', O)
        page.click('.cal-sheet [data-r="fermer"]'); page.wait_for_timeout(300)
        verifier('Congés : jour hachuré', 'off' in (page.locator('[data-jour-l="2026-11-27"]').get_attribute('class') or ''))
        page.click('.outils [data-r="agendas"]'); page.wait_for_timeout(200)
        verifier('Agendas : le calendrier relié avec son nom', page.locator('[data-ag-nom="c1"]').input_value() == 'PERSO')
        page.fill('#ag-nom', 'Travail'); page.fill('#ag-url', 'https://calendar.proton.me/api/calendar/v1/url/x/calendar.ics'); page.click('[data-ag-plus]'); page.wait_for_timeout(800)
        verifier('Agendas : ajouter (locus_calendriers)', any(r.get('nom') == 'Travail' for r in fs16.db['locus_calendriers']), fs16.db['locus_calendriers'])
        page.locator('[data-ag="c1"] [data-ag-coul]').nth(2).click(); page.wait_for_timeout(600)
        verifier('Agendas : changer la couleur', fs16.db['locus_calendriers'][0].get('couleur') not in (None, '#8EC9EE'), fs16.db['locus_calendriers'][0])
        page.click('.cal-sheet [data-r="fermer"]')
        page.click('.outils [data-r="rappels"]'); page.wait_for_timeout(200)
        page.locator('[data-rt="rdv"] [data-rt-n]').fill('30'); page.click('[data-rt-plus="rdv"]'); page.locator('#rt-on').check(); page.fill('#rt-h', '07:30'); page.click('[data-rt-ok]'); page.wait_for_timeout(800)
        pr = page.evaluate(f"LocusProfil.lire('{U}')")
        verifier('P-25 / P-01 : rappels par défaut (par agenda) et tâches du jour dans le profil', next((a for a in pr.get('agendas', []) if a['id'] == 'rdv'), {}).get('rap') == [30] and pr.get('rappelTaches', {}).get('h') == '07:30', (pr.get('agendas'), pr.get('rappelTaches')))
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-pag="rdv"]'); page.wait_for_timeout(200)
        verifier('P-25 : un nouveau rendez-vous reçoit son rappel par défaut', page.locator('.cal-sheet [data-rap]').count() == 1)
        page.fill('#e-titre', 'Cours'); page.fill('#e-jour', '2026-11-23'); page.select_option('#e-rep', 'jour'); page.fill('#e-rep-f', '2026-11-25'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        verifier('P-09 : « chaque jour » jusqu’au 25 = 3 fois', page.locator(puce('Cours')).count() == 3, page.locator(puce('Cours')).count())
        evc = next(r for r in fs16.db['locus_evenements'] if r['titre'] == 'Cours')
        page.locator('[data-jour-l="2026-11-24"] ' + puce('Cours')).click(); page.wait_for_timeout(200)
        page.click('[data-r="occSuppr"]'); page.wait_for_timeout(900)
        verifier('P-09 : supprimer ce jour-là seulement', page.locator(puce('Cours')).count() == 2 and evc['options']['repete'].get('sauf') == ['2026-11-24'], evc['options'])
        page.locator(puce('⚑ Payer la facture')).click(); page.wait_for_timeout(200)
        page.click('.cal-sheet [data-ech="2026-11-26"]'); page.wait_for_timeout(900)
        verifier('échéance changée sur place (Demain)', next(x for x in fs16.ligne('rows', 'd:d1')['tasks'] if x.get('t') == 'Payer la facture').get('due') == '2026-11-26')
        page.locator(puce('⚑ Payer la facture')).click(); page.wait_for_timeout(200); page.locator('#d-fait').click(); page.wait_for_timeout(1200)
        verifier('échéance : marquer la tâche faite', next(x for x in fs16.ligne('rows', 'd:d1')['tasks'] if x.get('t') == 'Payer la facture').get('d') is True)
        page.evaluate("C.creerTache({t:'Poser à 14 h', ou:'p:p1'})"); page.wait_for_timeout(1000)
        page.evaluate("C.poser(C.tachesLignes(x=>x.t==='Poser à 14 h')[0], {jour:'2026-11-26', debut:'14:00'})"); page.wait_for_timeout(1200)
        T14 = next(x for x in fs16.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Poser à 14 h')
        verifier('P-02 : une tâche posée à une heure', T14.get('jour') == '2026-11-26' and T14.get('heure') == '14:00', T14)
        page.mouse.click(5, 5)
        page.evaluate("C.poser(C.elements('2026-11-23','2026-11-29').find(x=>x.src==='t'&&x.titre==='Appeler le garage'), {jour:'2026-11-28', moment:'matin'})"); page.wait_for_timeout(1200)
        verifier('P-08 : avant annuler, tâche déplacée', fs16.ligne('biblio_rows', 'n:t1').get('jour') == '2026-11-28')
        page.evaluate("document.dispatchEvent(new CustomEvent('locus:annuler',{detail:{}}))"); page.wait_for_timeout(1500)
        verifier('P-08 : ↶ remet la tâche à son jour', fs16.ligne('biblio_rows', 'n:t1').get('jour') == '2026-11-26', fs16.ligne('biblio_rows', 'n:t1'))
        page.evaluate("document.dispatchEvent(new CustomEvent('locus:annuler',{detail:{refaire:true}}))"); page.wait_for_timeout(1500)
        verifier('P-08 : refaire', fs16.ligne('biblio_rows', 'n:t1').get('jour') == '2026-11-28', fs16.ligne('biblio_rows', 'n:t1'))
        e0 = page.evaluate("C.cocherTacheProjet('p4', 0, true)"); page.evaluate("C.cocherTacheProjet('p4', 1, true)"); page.wait_for_timeout(1500)
        P4 = fs16.ligne('rows', 'p:p4')['tasks']
        verifier('ETA-08 : une étape ne se coche pas ; faite avec sa dernière tâche', e0 is False and P4[0].get('d') is True and P4[1].get('d') is True, P4)
        verifier('pas d’erreur JS (inventaire, calendrier)', not err, err)
        ctx.close()

        print('P-03 : tâches de Pro, Perso et des projets dans la routine')
        fs17 = FauxSupabase(donnees())
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-cal-vuesem-{U}', 'simple');")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs17.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/'); page.wait_for_selector('#b-semaine'); page.wait_for_timeout(1500)
        page.evaluate("(()=>{ if($plein.hidden) ouvrirRoutine(); R.etape=etapesActives().indexOf('deuxmin')+1; $plein.dataset.e=''; vRoutine(); })()"); page.wait_for_timeout(800)
        t = page.inner_text('#r-tq')
        verifier('« Tes tâches » : la tâche d’un domaine, et celles des projets (repliées)', 'Payer la facture' in t and 'Tâches des autres projets' in t and '🗂 admin' in t.lower(), t[:300])
        page.locator('#r-tq label:has-text("Payer la facture") input').check(); page.wait_for_timeout(1300)
        verifier('« Tes tâches » : cocher coche dans le domaine', next(x for x in fs17.ligne('rows', 'd:d1')['tasks'] if x.get('t') == 'Payer la facture').get('d') is True)
        page.evaluate("(()=>{ R.etape=etapesActives().indexOf('taches')+1; $plein.dataset.e=''; vRoutine(); })()"); page.wait_for_selector('#r-cal .cal-s', timeout=8000); page.wait_for_timeout(1000)
        page.click('#r-cal [data-cal-det="tq"] summary'); page.wait_for_timeout(300)
        verifier('« Placer les tâches » : les tâches des projets à glisser', page.locator('#r-cal .cal-org ' + puce('Commander la ouate')).count() >= 1, page.inner_text('#r-cal')[:400])
        glisser(page, '#r-cal .cal-org ' + puce('Commander la ouate'), '#r-cal [data-jour-l="2026-11-27"] .cal-s-l')
        CO = next(x for x in fs17.ligne('rows', 'p:p1')['tasks'] if x.get('t') == 'Commander la ouate')
        verifier('« Placer les tâches » : glissée, elle a son jour', CO.get('jour') == '2026-11-27', CO)
        verifier('pas d’erreur JS (P-03)', not err, err)
        ctx.close()

        print('Admin : largeur sur téléphone, boîtes et Banque (P-07)')
        fs18 = FauxSupabase(donnees())
        ctx = nav.new_context(viewport={'width': 390, 'height': 2400}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        profV = json.dumps({'style': 'village', 'etapes': ['humeur', 'boites', 'banque', 'vide'], 'le': '2026-11-26T00:00:00Z'})
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profV)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 13, 0)); page.route(SB + '/**', fs18.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/admin/?jour=2026-11-25'); page.wait_for_selector('.fam'); page.wait_for_timeout(1800)
        sw_ = page.evaluate("document.documentElement.scrollWidth")
        verifier('Admin : pas plus large que l’écran (390)', sw_ <= 390, sw_)
        verifier('P-07 : familles Boîtes et Banque', page.locator('[data-fam="_boites"] .chose').count() == 5 and 'Point de la semaine' in page.inner_text('[data-fam="_banque"]'))
        page.click('[data-r="demarrer"]'); page.wait_for_timeout(600)
        page.locator('#travail [data-x="rb|mails"]').check(); page.wait_for_timeout(1200)
        rt = fs18.ligne('biblio_rows', 's:routine') or {}
        verifier('P-07 : cocher Mails coche la boîte de la routine', 'mails' in ((rt.get('boites') or {}).get('2026-W48') or []), rt)
        verifier('pas d’erreur JS (Admin P-07)', not err, err)
        ctx.close()

        print('Agenda à deux (10.12) : rien avant l’ouverture (compte Neutre), propriétaire gardé après')
        U2 = '00000000-0000-0000-0000-0000000000b2'
        def ouvrirN(fs):
            ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
            profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
            ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
            page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs.handle)
            err = []; page.on('pageerror', lambda e: err.append(str(e)))
            page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W48&vue=simple'); page.wait_for_selector('.cal-s', timeout=8000); page.wait_for_timeout(1500)
            return ctx, page, err
        # avant : partage_droit() = null, la base ne renvoie rien de commun
        fs19 = FauxSupabase(donnees())
        ctx, page, err = ouvrirN(fs19)
        avant = page.inner_text('#cal')
        verifier('avant : aucun cœur, aucune bulle commune', '♥' not in avant and page.locator('.cal-el.commun').count() == 0)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.wait_for_timeout(200)
        verifier('avant : pas de choix d’agenda dans l’éditeur', page.locator('#e-ag-c').count() == 0 and 'TMNO' not in page.inner_text('.cal-sheet'))
        page.fill('#e-titre', 'Dentiste'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        ev = next(r for r in fs19.db['locus_evenements'] if r['titre'] == 'Dentiste')
        verifier('avant : un événement écrit comme avant (sans champ commun)', 'commun' not in ev and ev['user_id'] == U, ev)
        fs19.db['locus_evenements'] = [dict(r, commun=False) for r in fs19.db['locus_evenements']]  # partage.sql lancé : la colonne existe
        page.evaluate("C.charger('2026-11-23','2026-11-29')"); page.wait_for_timeout(800)
        page.evaluate("C.enregistrerEv(Object.assign({}, C.elements('2026-11-23','2026-11-29').find(x=>x.titre==='Dentiste').row, {titre:'Dentiste 2'}))"); page.wait_for_timeout(900)
        verifier('avant, colonne présente : l’événement relu porte commun=false', any(r['titre'] == 'Dentiste 2' for r in fs19.db['locus_evenements']))
        verifier('avant, colonne présente : pas de champ commun envoyé', not any('"commun"' in (x or '') for x in fs19.envois), fs19.envois[-2:])
        page.click('#fab'); page.click('.cal-sheet [data-r="choixTache"]'); page.wait_for_timeout(200)
        verifier('avant : formulaire de tâche sans « Pour qui » ni TMNOÜS', page.locator('#tq-qui-c:not([hidden])').count() == 0 and 'TMNO' not in page.inner_text('.cal-sheet'))
        verifier('pas d’erreur JS (avant)', not err, err)
        ctx.close()
        # après : ouvert pour Chloé ; une ligne de l'autre membre est commune
        fs20 = FauxSupabase(donnees())
        fs20.rpc['partage_droit'] = {'moi': U, 'proprio': False, 'autre': U2, 'noms': {U: 'Chloé', U2: 'Nicolas'}, 'ouvert': True}
        fs20.db['locus_evenements'].append({'user_id': U2, 'id': 'en1', 'jour': '2026-11-26', 'debut': '19:00', 'duree_min': 120, 'type': 'rdv', 'titre': 'Souper', 'options': {}, 'deleted': False, 'commun': True})
        fs20.db['rows'].append({'user_id': U2, 'key': 'd:tmnous', 'deleted': False, 'commun': True, 'updated_at': '2026-11-25T00:00:00Z',
            'data': {'id': 'tmnous', 'kind': 'domaine', 'name': 'TMNOÜS', 'emoji': '♥', 'color': '#D9794F', 'tasks': [
                {'id': 'ta', 't': 'Réserver le resto', 'jour': '2026-11-25', 'qui': U}, {'id': 'tb', 't': 'Acheter le vin', 'jour': '2026-11-25', 'qui': U2}, {'id': 'tc', 't': 'Choisir le film', 'jour': '2026-11-25'}]}})
        ctx, page, err = ouvrirN(fs20)
        verifier('après : l’événement commun avec cœur', page.locator('.cal-el.commun:has-text("Souper")').count() == 1 and '♥' in page.locator('.cal-el.commun:has-text("Souper")').inner_text())
        dj = page.evaluate("C.duJour('2026-11-25').then(r=>r.jour.map(x=>x.titre))")
        verifier('après : C.duJour sans la tâche de l’autre (qui)', 'Réserver le resto' in dj and 'Choisir le film' in dj and 'Acheter le vin' not in dj, dj)
        page.locator('.cal-el.commun:has-text("Souper")').click(); page.wait_for_timeout(200)
        verifier('après : « ajouté par Nicolas »', 'ajouté par Nicolas' in page.inner_text('#e-ag-c'))
        page.fill('#e-titre', 'Souper chez Léa'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        sl = [r for r in fs20.db['locus_evenements'] if r['id'] == 'en1']
        verifier('après : modifié par Chloé, propriétaire gardé (une seule ligne, user_id de Nicolas, commun)', len(sl) == 1 and sl[0]['user_id'] == U2 and sl[0]['titre'] == 'Souper chez Léa' and sl[0].get('commun') is True, sl)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.wait_for_timeout(200)
        verifier('après : choix « Agenda : Moi / TMNOÜS »', page.locator('#e-ag [data-agd]').count() == 2)
        page.fill('#e-titre', 'Expo'); page.click('#e-ag [data-agd="commun"]'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        ex = next(r for r in fs20.db['locus_evenements'] if r['titre'] == 'Expo')
        verifier('après : nouvel événement commun, à Chloé', ex['user_id'] == U and ex.get('commun') is True, ex)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixTache"]'); page.wait_for_timeout(200)
        page.click('#tq-puces [data-ou="d:tmnous"]'); page.wait_for_timeout(100)
        verifier('après : tâche dans TMNOÜS, « Pour qui » visible', page.locator('#tq-qui-c:not([hidden]) [data-qui]').count() == 3)
        page.click('.cal-sheet [data-r="fermer"]')
        verifier('pas d’erreur JS (après)', not err, err)
        ctx.close()

        print('Calendrier classique (11.12) : début et fin, plusieurs jours à une heure, agendas, chaque année')
        fs21 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs21)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.wait_for_timeout(200)
        verifier('pastilles = agendas (5 par défaut) + Projet', page.locator('#e-type [data-pag]').count() == 5 and page.locator('#e-type [data-type="projet"]').count() == 1)
        page.fill('#e-titre', 'Cours'); page.fill('#e-jour', '2026-11-25'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '18:00'); page.fill('#e-fin', '20:15'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        co = next(r for r in fs21.db['locus_evenements'] if r['titre'] == 'Cours')
        verifier('fin le même jour → durée', co['debut'][:5] == '18:00' and co['duree_min'] == 135 and not co.get('jusqu_au') and co['options'].get('agenda') == 'rdv', co)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Week-end ski'); page.fill('#e-jour', '2026-11-27'); page.click('#q-mom [data-q="heure"]')
        page.fill('#q-heure', '18:00'); page.locator('#e-plus').check(); page.fill('#e-jusqu', '2026-11-29'); page.fill('#e-fin', '16:00'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        sk = next(r for r in fs21.db['locus_evenements'] if r['titre'] == 'Week-end ski')
        verifier('plusieurs jours à une heure : début, jusqu’au, fin', sk['jour'] == '2026-11-27' and sk['jusqu_au'] == '2026-11-29' and sk['debut'][:5] == '18:00' and sk['options'].get('fin') == '16:00', sk)
        tx = page.locator('.cal-el:has-text("Week-end ski")').all_inner_texts()
        verifier('affiché sur 3 jours, « 18:00 » puis « → 16:00 »', len(tx) == 3 and any('18:00' in t for t in tx) and any('→ 16:00' in t for t in tx), tx)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Soirée'); page.fill('#e-jour', '2026-11-26'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '22:00'); page.fill('#e-fin', '02:00'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        so = next(r for r in fs21.db['locus_evenements'] if r['titre'] == 'Soirée')
        verifier('fin avant le début = après minuit (lendemain)', so['jusqu_au'] == '2026-11-27' and so['options'].get('fin') == '02:00', so)
        # agendas
        page.click('.outils [data-r="agendas"]'); page.wait_for_timeout(200)
        verifier('Mes agendas : 5 par défaut', page.locator('.cal-sheet [data-pa]').count() == 5)
        page.fill('#pa-nom', 'Admin du lundi'); page.click('[data-pa-plus]'); page.wait_for_timeout(500)
        pr = page.evaluate(f"LocusProfil.lire('{U}')"); A = pr.get('agendas') or []
        nid = A[-1]['id'] if A else None
        verifier('nouvel agenda enregistré dans le profil', len(A) == 6 and A[-1]['nom'] == 'Admin du lundi', A)
        page.select_option(f'[data-pa="{nid}"] [data-pa-type]', 'admin'); page.wait_for_timeout(500)
        page.locator(f'[data-pa="{nid}"] [data-pa-coul]').nth(3).click(); page.wait_for_timeout(500)
        page.locator('[data-pa="activite"] [data-pa-vu]').uncheck(); page.wait_for_timeout(500)
        pr = page.evaluate(f"LocusProfil.lire('{U}')"); a6 = next(a for a in pr['agendas'] if a['id'] == nid)
        verifier('rôle Admin et couleur', a6['type'] == 'admin' and a6['couleur'] == '#F2C230', a6)
        page.click('.cal-sheet [data-r="fermer"]'); page.wait_for_timeout(300)
        verifier('agenda masqué : « Cours parkour » (activité) n’est plus affiché', page.locator('.cal-el:has-text("Cours parkour")').count() == 0 if any(r['titre'] == 'Cours parkour' for r in fs21.db['locus_evenements']) else True)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click(f'#e-type [data-pag="{nid}"]'); page.fill('#e-titre', 'Admin'); page.fill('#e-jour', '2026-11-30'); page.click('#q-mom [data-q="matin"]')
        page.select_option('#e-rep', 'semaine'); page.click('[data-r="evOk"]'); page.wait_for_timeout(900)
        ad = next(r for r in fs21.db['locus_evenements'] if r['titre'] == 'Admin')
        verifier('événement dans l’agenda Admin : type admin (tuile de l’accueil), agenda gardé', ad['type'] == 'admin' and ad['options'].get('agenda') == nid and ad['options']['repete']['f'] == 'semaine', ad)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Anniv Léa'); page.fill('#e-jour', '2025-11-26'); page.click('#q-mom [data-q="jour"]'); page.select_option('#e-rep', 'an'); page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        page.evaluate("C.charger('2026-11-23','2026-11-29')"); page.wait_for_timeout(800)
        verifier('chaque année : l’anniversaire de 2025 revient le 26.11.2026', page.locator('[data-jour-l="2026-11-26"] .cal-el:has-text("Anniv Léa")').count() >= 1 or page.evaluate("C.elements('2026-11-26','2026-11-26').some(x=>x.titre==='Anniv Léa')"))
        verifier('pas d’erreur JS (calendrier classique)', not err, err)
        ctx.close()
        # Chloé (Neutre) avant le 15.12 : comme avant
        fs22 = FauxSupabase(donnees())
        ctx, page, err = ouvrirN(fs22)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('#q-mom [data-q="heure"]'); page.wait_for_timeout(200)
        verifier('Neutre avant le 15.12 : durée comme avant, pas de « Chaque année »', page.locator('select#e-duree').count() == 1 and page.locator('#e-fin').count() == 0 and page.locator('#e-rep option[value="an"]').count() == 0)
        page.click('.cal-sheet [data-r="fermer"]'); page.click('.outils [data-r="agendas"]'); page.wait_for_timeout(200)
        verifier('Neutre avant le 15.12 : pas de « Mes agendas »', page.locator('.cal-sheet [data-pa]').count() == 0)
        ctx.close()
        def ouvrirN15(fs):
            ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
            profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
            ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
            page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 12, 16, 10, 0)); page.route(SB + '/**', fs.handle)
            err = []; page.on('pageerror', lambda e: err.append(str(e)))
            page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W51&vue=simple'); page.wait_for_selector('.cal-s', timeout=8000); page.wait_for_timeout(1500)
            return ctx, page, err
        ctx, page, err = ouvrirN15(FauxSupabase(donnees()))
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('#q-mom [data-q="heure"]'); page.wait_for_timeout(200)
        verifier('Neutre après le 15.12 : heure de fin, mêmes pastilles qu’avant', page.locator('#e-fin').count() == 1 and page.locator('#e-type [data-pag]').all_inner_texts() == ['Activité', 'Job', 'Rendez-vous', 'Congé', 'Admin'], page.locator('#e-type [data-pag]').all_inner_texts())
        verifier('pas d’erreur JS (Neutre après)', not err, err)
        ctx.close()

        print('Au doigt (11.12) : rester appuyé avant de déplacer')
        fs23 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs23)
        tp = """(async ([sel, dx, dy, attente]) => { const el = document.querySelector(sel); const r = el.getBoundingClientRect(), x = r.left + 8, y = r.top + 6;
          const ev = (t, x, y, cible) => (cible || window).dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y, button: 0 }));
          ev('pointerdown', x, y, el); await new Promise(r => setTimeout(r, attente)); const tenu = el.classList.contains('cal-tenu');
          for (let i = 1; i <= 6; i++) { ev('pointermove', x + dx * i / 6, y + dy * i / 6); await new Promise(r => setTimeout(r, 20)); }
          const t = document.elementFromPoint(x + dx, y + dy); ev('pointerup', x + dx, y + dy, t); await new Promise(r => setTimeout(r, 900)); return tenu; })"""
        sel = '[data-jour-l="2026-11-26"] ' + puce('Appeler le garage')
        a = page.locator(sel).bounding_box(); b = page.locator('[data-jour-l="2026-11-28"] .cal-s-l').first.bounding_box()
        dx, dy = (b['x'] + 20) - (a['x'] + 8), (b['y'] + 20) - (a['y'] + 6)
        page.locator(sel).evaluate("e => e.setAttribute('data-t', '1')"); page.evaluate(tp, ['[data-t]', dx, dy, 60]); page.wait_for_timeout(600)
        verifier('glisser tout de suite au doigt = défiler, rien ne bouge', fs23.ligne('biblio_rows', 'n:t1').get('jour') == '2026-11-26', fs23.ligne('biblio_rows', 'n:t1'))
        page.locator(sel).evaluate("e => e.setAttribute('data-t', '1')"); tenu = page.evaluate(tp, ['[data-t]', dx, dy, 600]); page.wait_for_timeout(800)
        verifier('rester appuyé puis glisser = déplacé', tenu and fs23.ligne('biblio_rows', 'n:t1').get('jour') == '2026-11-28', (tenu, fs23.ligne('biblio_rows', 'n:t1')))
        verifier('pas d’erreur JS (doigt)', not err, err)
        ctx.close()

        print('Rappels (02.12)')
        fs11 = FauxSupabase(donnees())
        ctx, page, err = ouvrir(nav, fs11)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.fill('#e-titre', 'Dentiste Marly'); page.fill('#e-jour', '2026-11-27'); page.click('#q-mom [data-q="heure"]'); page.fill('#q-heure', '14:00')
        verifier('rappels : rien par défaut', page.locator('.cal-sheet [data-rap]').count() == 0)
        page.fill('#e-rap-n', '30'); page.select_option('#e-rap-u', '1'); page.click('[data-r="rapPlus"]')
        page.fill('#e-rap-n', '1'); page.select_option('#e-rap-u', '1440'); page.press('#e-rap-n', 'Enter')
        page.fill('#e-rap-n', '2'); page.select_option('#e-rap-u', '60'); page.click('[data-r="rapPlus"]')
        verifier('rappels : X minutes, heures, jours avant', page.locator('.cal-sheet [data-rap]').all_inner_texts() == ['🔔 1 jour avant ✕', '🔔 2 h avant ✕', '🔔 30 min avant ✕'], page.locator('.cal-sheet [data-rap]').all_inner_texts())
        page.click('.cal-sheet [data-rap="1"]')
        page.wait_for_timeout(300)
        verifier('rappels : état des notifications de l’appareil affiché', len(page.inner_text('#e-rap-etat')) > 10, page.inner_text('#e-rap-etat'))
        page.click('[data-r="evOk"]'); page.wait_for_timeout(1200)
        Ev = next(r for r in fs11.db['locus_evenements'] if r['titre'] == 'Dentiste Marly')
        verifier('rappels : enregistrés en minutes (colonne rappels)', Ev.get('rappels') == [1440, 30], Ev)
        verifier('rappels : 🔔 sur l’élément', '🔔' in page.locator(puce('Dentiste Marly')).inner_text())
        page.click(puce('Dentiste Marly')); page.wait_for_timeout(200)
        verifier('rappels : relus dans la fiche', page.locator('.cal-sheet [data-rap]').count() == 2)
        page.click('.cal-sheet [data-r="fermer"]')
        verifier('pas d’erreur JS (rappels)', not err, err)
        ctx.close()
        fs12 = FauxSupabase(donnees())
        ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich')
        profN = json.dumps({'style': 'neutre', 'le': '2026-11-26T00:00:00Z'})
        ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(profN)});")
        page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs12.handle)
        err = []; page.on('pageerror', lambda e: err.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W48&vue=simple'); page.wait_for_selector('.cal-s'); page.wait_for_timeout(1000)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-r="modeles"]'); page.click('.cal-sheet [data-r="mdChoix"][data-i="0"]'); page.wait_for_timeout(200)
        page.locator('.cal-sheet [data-e="1"] [data-k="rapn"]').fill('0')
        page.locator('.cal-sheet [data-m] > .rang .rap-in [data-k="rapn"]').first.fill('1'); page.locator('.cal-sheet [data-m] > .rang .rap-in [data-k="rapu"]').first.select_option('1440')
        page.click('.cal-sheet [data-r="mdOk"]'); page.wait_for_timeout(600)
        M0 = page.evaluate(f"LocusProfil.lire('{U}').modeles")[0]
        verifier('modèle : rappel de l’activité (1 jour) et du réveil (à l’heure)', M0.get('rappel') == 1440 and next(e for e in M0['elements'] if e['role'] == 'reveil').get('rappel') == 0 and next(e for e in M0['elements'] if e['role'] == 'train').get('rappel') is None, M0)
        page.click('#fab'); page.click('.cal-sheet [data-r="choixEv"]'); page.click('.cal-sheet [data-modele="uma-matin"]'); page.fill('.cal-sheet #e-jour', '2026-11-26'); page.click('.cal-sheet [data-r="evOk"]'); page.wait_for_timeout(2500)
        T = {r.get('modele_role'): r for r in fs12.db['locus_evenements'] if r.get('modele')}
        verifier('modèle posé : l’UMA et le réveil ont leur rappel, le train non', T['ancre'].get('rappels') == [1440] and T['reveil'].get('rappels') == [0] and not T['train'].get('rappels'), {k: v.get('rappels') for k, v in T.items()})
        verifier('pas d’erreur JS (rappels des modèles)', not err, err)
        ctx.close()

        print('Palettes (pas de couleur en dur)')
        fs3 = FauxSupabase(donnees())
        for pal in ('doux', 'nuit', 'contraste'):
            ctx = nav.new_context(viewport={'width': 420, 'height': 3600}, service_workers='block')
            prof = json.dumps({'style': 'village', 'palette': pal, 'fond': 'clair', 'le': '2026-11-26T00:00:00Z'})
            ctx.add_init_script(f"localStorage.setItem('orga-auth', {json.dumps(SESSION)}); localStorage.setItem('locus-profil-{U}', {json.dumps(prof)});")
            page = ctx.new_page(); page.clock.set_system_time(datetime(2026, 11, 25, 10, 0)); page.route(SB + '/**', fs3.handle)
            page.goto(f'http://127.0.0.1:{PORT}/calendrier/?lundi=1&sem=2026-W48&vue=simple'); page.wait_for_selector('.cal-s'); page.wait_for_timeout(1300)
            page.screenshot(path=os.path.join(CAPT, f'palette-{pal}.png'), full_page=True); ctx.close()
        verifier('captures des palettes', all(os.path.exists(os.path.join(CAPT, f'palette-{x}.png')) for x in ('doux', 'nuit', 'contraste')))
        nav.close()
    srv.shutdown()
    print(f'\n{len(OK)} réussis, {len(KO)} ratés')
    sys.exit(1 if KO else 0)


if __name__ == '__main__':
    main()
