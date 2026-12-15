"""Le baromètre à l'écran : la page, l'accueil et les Réglages, branchés sur le vrai SQL (Postgres local, mêmes droits que Supabase).
Depuis la racine du dépôt, base locale démarrée (port 5433, socket /tmp/pg) :  sh tests/barometre/t_sql.sh base && python3 tests/barometre/t_ecran.py
Deux faux comptes, aucune donnée réelle. Captures dans tests/captures/."""
import csv, functools, io, json, os, re, sys, threading, time, urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import psycopg2, psycopg2.extras
from playwright.sync_api import sync_playwright
RACINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); CAPT = os.path.join(RACINE, 'tests', 'captures'); os.makedirs(CAPT, exist_ok=True)
N, C = '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'
PORT = 8767; verrou = threading.Lock()
db = psycopg2.connect(host='/tmp/pg', port=5433, user='postgres', dbname='t_baro'); db.autocommit = True
def sql(q, a=(), uid=None):
    with verrou, db.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as c:
        if uid: c.execute("select set_config('request.jwt.claim.sub',%s,false)", (uid,)); c.execute('set role authenticated')
        try: c.execute(q, a); return [dict(r) for r in c.fetchall()] if c.description else []
        finally:
            if uid: c.execute('reset role')
js = lambda o: json.dumps(o, default=lambda v: v.isoformat() if hasattr(v, 'isoformat') else str(v))
ident = lambda s: '"' + re.sub(r'[^\w]', '', s) + '"'
OPS = {'eq': '=', 'gte': '>=', 'lte': '<=', 'neq': '<>', 'gt': '>', 'lt': '<'}
EN_LIGNE = {'ok': True}
def api(uid):
    """un mini PostgREST : select / upsert / rpc avec le compte uid, donc avec les vraies règles RLS"""
    def h(route):
        r = route.request; u = urllib.parse.urlparse(r.url); q = urllib.parse.parse_qs(u.query, keep_blank_values=True)
        if not EN_LIGNE['ok']: return route.abort()
        if u.path.startswith('/auth/'): return route.fulfill(status=200, json={'id': uid, 'email': 'x@x.ch'})
        m = re.match(r'/rest/v1/(rpc/)?(\w+)$', u.path)
        if not m: return route.fulfill(status=404, body='')
        try:
            if m[1]:
                if m[2] not in ('barometre_droit', 'partage_droit', 'album_droit'): return route.fulfill(status=200, json=None)
                return route.fulfill(status=200, content_type='application/json', body=js(sql(f'select public.{ident(m[2])}() as x', (), uid)[0]['x']))
            t = 'public.' + ident(m[2])
            if r.method == 'GET':
                w, a = [], []
                for k, vs in q.items():
                    if k in ('select', 'order', 'limit', 'offset', 'or', 'and'): continue
                    for v in vs:
                        op, _, x = v.partition('.')
                        if '->' in k: w.append('false'); continue
                        if op in OPS: w.append(f'{ident(k)}::text {OPS[op]} %s' if op in ('eq', 'neq') else f'{ident(k)} {OPS[op]} %s'); a.append(x)
                        elif op == 'like': w.append(f'{ident(k)} like %s'); a.append(x)
                        elif op == 'in': w.append(f'{ident(k)}::text = any(%s)'); a.append([y.strip('"') for y in x.strip('()').split(',')])
                s = f'select * from {t}' + (' where ' + ' and '.join(w) if w else '')
                if 'order' in q: c, _, d = q['order'][0].partition('.'); s += f' order by {ident(c)} ' + ('desc' if d.startswith('desc') else 'asc')
                if 'limit' in q: s += ' limit %d' % int(q['limit'][0])
                if 'offset' in q: s += ' offset %d' % int(q['offset'][0])
                return route.fulfill(status=200, content_type='application/json', body=js(sql(s, a, uid)))
            if r.method == 'POST':
                L = json.loads(r.post_data or '[]'); L = L if isinstance(L, list) else [L]; cf = (q.get('on_conflict') or [''])[0].split(',')
                for x in L:
                    ks = list(x); s = f"insert into {t} ({','.join(map(ident, ks))}) select {','.join('r.' + ident(k) for k in ks)} from jsonb_populate_record(null::{t}, %s::jsonb) r"
                    if cf != ['']: s += f" on conflict ({','.join(map(ident, cf))}) do update set " + ','.join(f'{ident(k)}=excluded.{ident(k)}' for k in ks)
                    sql(s, (json.dumps(x),), uid)
                return route.fulfill(status=201, json=[])
            return route.fulfill(status=204, body='')
        except psycopg2.Error as e:
            return route.fulfill(status=400, json={'code': e.pgcode, 'message': str(e).split('\n')[0]})
    return h
class Muet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Muet, directory=RACINE)); threading.Thread(target=srv.serve_forever, daemon=True).start()
KO = []
def v(nom, cond, d=''):
    if not cond: KO.append(nom)
    print(('  ✓ ' if cond else '  ✗ ') + nom + ('' if cond else f'  → {d}'))
MAINT = datetime(2026, 12, 16, 14, 31, tzinfo=timezone(timedelta(hours=1)))  # mercredi
z = lambda j, h: datetime.fromisoformat(f'2026-12-{j:02d}T{h}:00+01:00')
def remise():
    sql('truncate barometre_reponses, barometre_reglages, barometre_demandes cascade; truncate biblio_rows; update album_conf set proprio=%s, membre=%s, partage=null where id=1', (N, C))
    for u, st in ((N, 'village'), (C, 'neutre')): sql("insert into biblio_rows(user_id,key,data) values (%s,'s:profil',%s)", (u, json.dumps({'style': st, 'modules': {'barometre': 1}, 'le': '2026-12-15T10:00:00Z'})))
    sql("insert into biblio_rows(user_id,key,data) values (%s,'s:album-vu','{\"le\":\"2026-12-14\"}')", (C,)); sql('update album_conf set partage=null')
def dem(j, *hs, sonnee=True):
    for i, h in enumerate(hs): sql('insert into barometre_demandes values (%s,%s,%s,%s,%s)', (N, f'2026-12-{j:02d}', i + 1, z(j, h), z(j, h) if sonnee else None))
ERR = []
def contexte(p, uid, l=390, h=844):
    x = p.new_context(viewport={'width': l, 'height': h}, service_workers='block', locale='fr-CH', timezone_id='Europe/Zurich', device_scale_factor=2, accept_downloads=True, has_touch=True)
    s = json.dumps({'access_token': 'j', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(MAINT.timestamp()) + 86400 * 30, 'refresh_token': 'r', 'user': {'id': uid, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'x@x.ch'}})
    x.add_init_script(f"if(!localStorage.getItem('orga-auth')) localStorage.setItem('orga-auth',{json.dumps(s)})"); x.route('https://rzcpjsffpvuvbdtqymms.supabase.co/**', api(uid)); return x
def page(x, url, t=MAINT):
    g = x.new_page(); g.on('pageerror', lambda e: ERR.append(str(e))); g.clock.set_system_time(t); g.goto(f'http://127.0.0.1:{PORT}/{url}'); g.wait_for_timeout(1300); return g
T = lambda g: g.inner_text('#titre'); EB = lambda g: g.inner_text('main .eyebrow').lower()
def note(g, k, n): g.evaluate("([k,n])=>{const e=document.getElementById('e-'+k); e.value=n; e.dispatchEvent(new Event('input',{bubbles:true}))}", [k, n])
def ok(g): g.click('[data-a=ok]'); g.wait_for_timeout(500)
R = lambda: sql('select * from barometre_reponses where not deleted order by updated_at')
with sync_playwright() as pw:
    nav = pw.chromium.launch()
    print('— la notification, puis la pile'); remise(); dem(16, '09:10', '14:23'); sql("insert into barometre_demandes values (%s,'2026-12-16',3,%s,null)", (N, z(16, '19:00')))
    dem(15, '08:00', '12:00', '20:00'); dem(14, '10:00', '15:00', '21:00'); sql("insert into barometre_reponses(user_id,type,jour,rang,demande_le,repondu_le,humeur,energie) values (%s,'demande','2026-12-14',1,%s,%s,5,5)", (N, z(14, '10:00'), z(14, '10:05')))
    dem(12, '10:00', '15:00', '21:00')
    x = contexte(nav, N); g = page(x, 'barometre/?demande=2026-12-16-2')
    v('la demande touchée est devant, son heure en grand', T(g) == 'Demande de 14:23' and '1 sur 5' in EB(g), (T(g), EB(g)))
    v('la barre Locus reste au-dessus', g.evaluate("(()=>{const h=document.querySelector('header.oh').getBoundingClientRect(), m=document.getElementById('titre').getBoundingClientRect(); return h.top===0&&m.top>=h.bottom})()"))
    v('aucune note posée d’avance', g.locator('.ech.vide').count() == 2 and g.inner_text('.ech output') == '–')
    v('les choix de la capture', g.locator('[data-g=activites]').all_inner_texts() == ['Travail', 'Création', 'Sport', 'Dehors', 'Social', 'Écrans', 'Lecture', 'Repas', 'Tâches', 'Transport', 'Repos', 'Apprendre'] and g.locator('[data-g=avec]').all_inner_texts() == ['Seul', 'Partenaire', 'Amis', 'Famille', 'Collègues', 'Inconnu'])
    v('rien ne déborde sur le côté', g.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    g.screenshot(path=f'{CAPT}/baro-vide.png', full_page=True)
    ok(g); v('sans note : refus expliqué, rien d’écrit', 'Il manque ton humeur et ton énergie' in g.inner_text('#err') and len(R()) == 1)
    b = g.locator('#e-humeur').bounding_box(); g.mouse.click(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); v('toucher pile au milieu pose bien 5', g.inner_text('.ech output') == '5')
    note(g, 'humeur', 7); note(g, 'energie', 0); g.click('[data-id=travail]'); g.click('[data-id=dehors]'); g.click('[data-id=seul]'); g.click('[data-id=amis]')
    v('« Seul » et « Amis » s’excluent', g.locator('[data-g=avec][aria-pressed=true]').all_inner_texts() == ['Amis'])
    g.fill('#i-note', 'Taille des haies ; "froid"\net soleil'); g.screenshot(path=f'{CAPT}/baro-rempli.png', full_page=True)
    g2 = page(x, 'barometre/?demande=2026-12-16-2'); v('page rouverte : le brouillon est revenu', g2.locator('.ech output').all_inner_texts() == ['7', '0'] and 'haies' in g2.input_value('#i-note')); g2.close()
    ok(g); r = R()[-1]
    v('enregistré avec les deux heures', r['type'] == 'demande' and r['demande_le'] == z(16, '14:23') and abs((r['repondu_le'] - MAINT).total_seconds()) < 120, r)
    v('valeurs justes (0 compris)', (r['humeur'], r['energie'], r['activites'], r['avec']) == (7, 0, ['travail', 'dehors'], ['amis']), r)
    ordre = []
    for i in range(4):
        ordre.append((EB(g).split(' · ')[0], T(g))); v(f'  {ordre[-1][1]} : formulaire vierge', g.locator('.ech.vide').count() == 2 and g.input_value('#i-note') == '' and g.locator('[aria-pressed=true]').count() == 0)
        if i == 2: g.screenshot(path=f'{CAPT}/baro-journee.png', full_page=True)
        if i == 1: g.click('[data-a=passer]'); g.wait_for_timeout(500)
        else: note(g, 'humeur', i + 3); note(g, 'energie', 4); ok(g)
    v('puis de la plus ancienne à la plus récente ; jour sans réponse = une journée ; plus de 3 jours = abandonné', ordre == [('2 sur 5', 'Demande de 15:00'), ('3 sur 5', 'Demande de 21:00'), ('4 sur 5', 'Ta journée du mardi 15 décembre'), ('5 sur 5', 'Demande de 09:10')], ordre)
    v('la pile finie ramène à la liste', g.locator('text=Rien à rattraper').count() == 1)
    v('la demande de 19:00 n’est révélée nulle part', '19:00' not in g.inner_text('body') and g.evaluate("k=>{const d=JSON.parse(localStorage.getItem(k)).dem; return !!d['2026-12-16|2']&&!d['2026-12-16|3']}", 'locus-barometre-' + N))
    p_ = [x_ for x_ in R() if x_['passee']]; v('« Passer » gardé sans note', len(p_) == 1 and p_[0]['humeur'] is None)
    print('— spontané, correction, choix'); g.click('[data-a=spontane]'); v('question du moment', T(g) == 'Comment ça va, là, maintenant ?'); note(g, 'humeur', 8); note(g, 'energie', 9); ok(g)
    s_ = [x_ for x_ in R() if x_['type'] == 'spontane']; v('marqué spontané, sans heure de demande', len(s_) == 1 and s_[0]['demande_le'] is None)
    g.screenshot(path=f'{CAPT}/baro-liste.png', full_page=True)
    g.locator('[data-cor]', has_text='Travail').click(); v('corriger montre la réponse', T(g) == 'Demande de 14:23' and g.locator('.ech output').all_inner_texts() == ['7', '0']); note(g, 'humeur', 6); ok(g)
    r2 = next(q for q in R() if q['id'] == r['id']); v('corrigé, heures d’origine gardées', r2['humeur'] == 6 and r2['repondu_le'] == r['repondu_le'])
    g.click('[data-a=choix]'); g.fill('[data-nomc=activites][data-i="0"]', 'Boulot'); g.click('[data-oter=activites][data-i="2"]'); g.click('[data-aj=avec]'); g.locator('[data-nomc=avec]').last.fill('Noé'); g.screenshot(path=f'{CAPT}/baro-choix.png', full_page=True); g.click('[data-a=choixOk]'); g.wait_for_timeout(500)
    g.click('[data-a=spontane]'); t = g.locator('.puce').all_inner_texts(); v('choix renommé, retiré, ajouté', 'Boulot' in t and 'Sport' not in t and 'Noé' in t, t); g.click('[data-a=fermer]')
    v('l’ancienne réponse suit le nouveau nom', g.locator('[data-cor]', has_text='Boulot').count() == 1)
    print('— export')
    with g.expect_download() as d: g.click('[data-a=csv]')
    brut = open(d.value.path(), encoding='utf-8-sig', newline='').read(); L = list(csv.DictReader(io.StringIO(brut), delimiter=';')); k = next(q for q in L if q['note'])
    v('CSV : nom daté', d.value.suggested_filename == 'barometre-2026-12-16.csv', d.value.suggested_filename)
    v('CSV : les deux heures (Zurich), retard, note intacte', k['demande_le'] == '2026-12-16 14:23:00' and k['repondu_le'].startswith('2026-12-16 14:3') and 8 <= int(k['retard_min']) <= 10 and k['note'] == 'Taille des haies ; "froid"\net soleil' and k['activites'] == 'Boulot, Dehors', k)
    st = {}; [st.__setitem__(q['statut'], st.get(q['statut'], 0) + 1) for q in L]; v('CSV : statuts', st == {'répondu': 6, 'passée': 1, 'sans réponse': 3, 'remplacée par la journée': 3}, st)
    with g.expect_download() as d: g.click('[data-a=json]')
    J = json.load(open(d.value.path())); v('JSON lisible, même nombre de lignes', len(J['lignes']) == len(L) and any(q['type'] == 'journee' for q in J['lignes']))
    print('— hors ligne, deux appareils'); sql("update barometre_demandes set sonnee=heure where jour='2026-12-16' and rang=3"); soir = z(16, '19:05')
    y = contexte(nav, N); h = page(y, 'barometre/', soir); g.close(); g = page(x, 'barometre/', soir); v('la même demande sur les deux appareils', T(h) == T(g) == 'Demande de 19:00', (T(h), T(g)))
    EN_LIGNE['ok'] = False; x.set_offline(True); note(g, 'humeur', 2); note(g, 'energie', 2); ok(g); v('hors ligne : gardé, pas perdu', g.locator('[data-cor]', has_text='–').count() >= 1 and not [q for q in R() if q['rang'] == 3 and q['jour'].day == 16])
    EN_LIGNE['ok'] = True; x.set_offline(False); g.wait_for_timeout(1500); w = [q for q in R() if q['rang'] == 3 and q['jour'].day == 16]; v('parti au retour du réseau', len(w) == 1 and w[0]['humeur'] == 2, w)
    note(h, 'humeur', 9); note(h, 'energie', 9); ok(h); h.wait_for_timeout(900); w = [q for q in R() if q['rang'] == 3 and q['jour'].day == 16]; v('répondu deux fois : la première reste, pas de doublon', len(w) == 1 and w[0]['humeur'] == 2 and h.evaluate("JSON.parse(localStorage.getItem('locus-barometre-conflits')).length") == 1, w)
    v('rien en attente', h.inner_text('#sync') == '' and h.locator('text=Rien à rattraper').count() == 1)
    print('— l’accueil et Mon Locus de Nicolas'); sql("delete from barometre_reponses where jour='2026-12-16' and rang=3"); z_ = contexte(nav, N, h=1500); a = page(z_, '', soir); a.wait_for_timeout(1500)
    c = a.locator('.carre[data-lieu=barometre]'); v('la tuile et son compte', c.count() == 1 and '1 à remplir' in c.inner_text(), c.count() and c.inner_text()); a.screenshot(path=f'{CAPT}/baro-accueil.png', full_page=True)
    a.click('#b-baro'); a.wait_for_timeout(1300); v('« + » ouvre un spontané', '/barometre/' in a.url and T(a) == 'Comment ça va, là, maintenant ?', a.url)
    a.goto(f'http://127.0.0.1:{PORT}/reglages/'); a.wait_for_timeout(1500); v('interrupteur dans Mon Locus, allumé', a.is_checked('#m-barometre')); a.evaluate("document.getElementById('m-barometre').click()"); a.wait_for_timeout(1200)
    v('le couper se voit dans la base (le serveur ne sonne plus)', sql("select data->'modules'->>'barometre' x from biblio_rows where user_id=%s and key='s:profil'", (N,))[0]['x'] == '0' and sql('select barometre_dus((select cle from locus_rappels_conf)) x')[0]['x'] == [])
    a.goto(f'http://127.0.0.1:{PORT}/'); a.wait_for_timeout(1800); v('coupé : plus de tuile', a.locator('[data-lieu=barometre]').count() == 0)
    a.goto(f'http://127.0.0.1:{PORT}/barometre/'); a.wait_for_timeout(1500); v('coupé : la page renvoie à l’accueil', '/barometre/' not in a.url, a.url)
    sql("update biblio_rows set data=data||'{\"modules\":{}}' where user_id=%s", (N,)); k_ = contexte(nav, N); q_ = page(k_, '', soir); q_.wait_for_timeout(1200); v('profil jamais réglé : coupé par défaut', q_.locator('[data-lieu=barometre]').count() == 0 and q_.locator('.carre').count() > 2)
    print('— chez Chloé (module allumé de force dans son profil)'); e = contexte(nav, C); f = page(e, '', soir); f.wait_for_timeout(1500); v('accueil : rien', f.locator('#main .carre, main .carre').count() > 0 and not re.search('barom', f.inner_text('body'), re.I), (f.url, f.inner_text('body')[:300]))
    f.goto(f'http://127.0.0.1:{PORT}/reglages/'); f.wait_for_timeout(1500); v('Réglages : rien', f.locator('[data-mod]').count() > 5 and not re.search('barom', f.inner_text('body'), re.I))
    f.evaluate("localStorage.setItem('orga-espace',JSON.stringify({base:1e7,tables:{rows:1000,barometre_reponses:9000},fichiers:{},le:'2026-12-16T10:00:00Z'}))"); e.set_offline(False)
    f.route('**/rpc/orga_espace', lambda r: r.fulfill(status=200, json={'base': 1e7, 'tables': {'rows': 1000, 'barometre_reponses': 9000, 'barometre_demandes': 9000}, 'fichiers': {}, 'le': '2026-12-16T10:00:00Z'})); f.reload(); f.wait_for_timeout(1500); v('« Place sur Supabase » : rien', 'Établi' in f.inner_text('#place') and not re.search('barom', f.inner_text('body'), re.I))
    f.goto(f'http://127.0.0.1:{PORT}/barometre/'); f.wait_for_timeout(1800); v('la page elle-même la renvoie à l’accueil', '/barometre/' not in f.url, f.url)
    v('recherche : rien', f.evaluate("LocusChercher.trouver('barom',null).then(l=>l.length)") == 0)
    v('aucune erreur JavaScript', not ERR, ERR[:3]); nav.close()
print(f'\n{len(KO)} échec(s)' + (' : ' + ', '.join(KO) if KO else '')); sys.exit(1 if KO else 0)
