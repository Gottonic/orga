"""Partage TMNOÜS côté Établi (plan du 10.12) : deux comptes sur un faux Supabase qui imite les règles de supabase/partage.sql.
Avant l'ouverture, rien ne change chez l'autre membre ; après, les lignes communes se lisent et s'écrivent avec leur propriétaire.
Lancer depuis la racine : python3 tests/etabli/t_partage.py"""
import sys, os, json, time
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
from mock import serve, SB, sync_playwright
from urllib.parse import urlparse, parse_qsl

N = '11111111-2222-3333-4444-555555555555'  # Nicolas, propriétaire du partage
C = '99999999-8888-7777-6666-555555555555'  # Chloé, membre
OUT = os.path.join(ICI, 'captures'); os.makedirs(OUT, exist_ok=True)


class Partage:
    """Tables (user_id, key) ; règles : ses lignes, plus les lignes communes de l'autre si le partage est ouvert."""
    def __init__(self):
        self.t = {}; self.n = 0; self.ouvert = False; self.ecritures = {N: [], C: []}; self.refus = []; self.champs = {N: [], C: []}

    def put(self, table, uid, key, data, commun=False, deleted=False):
        self.n += 1
        self.t.setdefault(table, {})[(uid, key)] = dict(user_id=uid, key=key, data=data, commun=commun, deleted=deleted,
                                                       updated_at='2026-12-10T08:%02d:%02d.%06dZ' % (self.n // 3600 % 60, self.n // 60 % 60, self.n))

    def get(self, table, uid, key):
        r = self.t.get(table, {}).get((uid, key)); return r and not r['deleted'] and r['data']

    def row(self, table, uid, key):
        return self.t.get(table, {}).get((uid, key))

    def peut(self, moi, proprio):
        return self.ouvert and {moi, proprio} == {N, C}

    def droit(self, moi):
        if moi == N: return {'moi': N, 'proprio': True, 'autre': C, 'noms': {N: 'Nicolas', C: 'Chloé'}, 'partage': '2026-12-10T00:00:00Z' if self.ouvert else None, 'ouvert': self.ouvert}
        if moi == C and self.ouvert: return {'moi': C, 'proprio': False, 'autre': N, 'noms': {N: 'Nicolas', C: 'Chloé'}, 'partage': '2026-12-10T00:00:00Z', 'ouvert': True}
        return None

    def handle(self, route):
        req = route.request; u = urlparse(req.url); path = u.path
        auth = req.headers.get('authorization', ''); moi = C if C in auth else N
        J = lambda b, st=200, h=None: route.fulfill(status=st, content_type='application/json', body=json.dumps(b), headers=h or {})
        if path.startswith('/rest/v1/rpc/'):
            fn = path.split('/')[-1]
            return J(self.droit(moi)) if fn == 'partage_droit' else J(None)
        if path.startswith('/rest/v1/'):
            table = path.split('/')[3]
            if req.method in ('GET', 'HEAD'):
                rows = [r for (uid, k), r in self.t.get(table, {}).items() if uid == moi or (r.get('commun') and self.peut(moi, uid))]
                for k, v in parse_qsl(u.query, keep_blank_values=True):
                    if k in ('select', 'offset', 'limit', 'order'): continue
                    op, _, val = v.partition('.')
                    if op == 'like': rows = [r for r in rows if str(r.get(k, '')).startswith(val.rstrip('%'))]
                    elif op == 'gte': rows = [r for r in rows if str(r.get(k, '')) >= val]
                    elif op == 'eq' and k in ('deleted',): rows = [r for r in rows if str(r.get(k)).lower() == val.lower()]
                rows.sort(key=lambda r: r['updated_at'])
                return J(rows, h={'content-range': '0-%d/%d' % (max(len(rows) - 1, 0), len(rows)), 'access-control-expose-headers': 'content-range'})
            if req.method == 'POST':
                body = req.post_data_json; items = body if isinstance(body, list) else [body]
                for it in items:
                    uid = it.get('user_id', moi); key = it.get('key', it.get('id'))
                    old = self.t.get(table, {}).get((uid, key))
                    nouveau_commun = it.get('commun', old['commun'] if old else False)
                    ok = uid == moi or (self.peut(moi, uid) and (old is None or old.get('commun')) and nouveau_commun)
                    if ok and old and old.get('commun') and not nouveau_commun and uid != moi: ok = False  # partage_garde
                    if not ok:
                        self.refus.append((moi, table, key)); return J({'message': 'new row violates row-level security policy'}, 403)
                for it in items:
                    uid = it.get('user_id', moi); key = it.get('key', it.get('id'))
                    old = self.t.get(table, {}).get((uid, key)) or {}
                    self.put(table, uid, key, it.get('data', it), commun=it.get('commun', old.get('commun', False)), deleted=it.get('deleted', False))
                    self.ecritures[moi].append((table, uid, key))
                    self.champs[moi].append(sorted(it.keys()))
                return route.fulfill(status=201, content_type='application/json', body='[]')
            return route.fulfill(status=204, body='')
        if path.startswith('/functions/v1/'): return J({'ev': [], 'cals': [], 'erreurs': []})
        if path.startswith('/auth/v1/'): return J({'id': moi, 'email': moi + '@exemple.ch'})
        if path.startswith('/storage/v1/'): return J([])
        return route.fulfill(status=404, body='')


def contexte(pw, base, uid, profil):
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']) if os.path.exists('/usr/bin/google-chrome') else pw.chromium.launch()
    ctx = br.new_context(service_workers='block', viewport={'width': 400, 'height': 860}, locale='fr-CH', timezone_id='Europe/Zurich')
    exp = int(time.time()) + 86400 * 30
    sess = json.dumps({'access_token': 'x.' + uid + '.z', 'refresh_token': 'r', 'expires_at': exp, 'expires_in': 86400 * 30, 'token_type': 'bearer',
                       'user': {'id': uid, 'email': uid + '@exemple.ch', 'aud': 'authenticated', 'role': 'authenticated'}})
    init = {'orga-auth': sess, 'locus-profil-' + uid: json.dumps(profil)}
    ctx.add_init_script('(() => { const o = %s; if (!sessionStorage.getItem("__init")) { for (const k in o) localStorage.setItem(k, o[k]); sessionStorage.setItem("__init", "1"); } })();' % json.dumps(init))
    ctx.route(SB + '/**', base.handle)
    return br, ctx


def attendre(pg, f, n=40):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    return False


err = []
PN = {'style': 'village', 'le': '2026-12-01T00:00:00Z'}
PC = {'style': 'neutre', 'domaines0': True, 'le': '2026-12-01T00:00:00Z', 'modules': {'etabli': 1, 'bibliotheque': 1, 'banque': 1, 'semaine': 1, 'priorites': 1}}
proj = lambda i, nom, par, taches: {'id': i, 'name': nom, 'emoji': '🎈', 'color': '#888888', 'parent': par, 'size': 'proj', 'dur': 2, 'imp': 2, 'weeks': [], 'days': [], 'tags': [], 'why': '', 'tasks': taches, 'nature': 'perso'}
with sync_playwright() as pw:
    serve(); b = Partage()
    for uid in (N, C):
        b.put('rows', uid, 'm:domaines', {'le': '2026-12-01'}); b.put('rows', uid, 'm:reprise', {'le': '2026-12-01'})
        b.put('biblio_rows', uid, 's:profil', PN if uid == N else PC)
    b.put('rows', N, 'd:dpk', {'id': 'dpk', 'kind': 'domaine', 'name': 'Parkour', 'emoji': '🤸', 'color': '#D9583B', 'tasks': []})
    b.put('rows', N, 'p:pv', proj('pv', 'Voyage à Lisbonne', 'dpk', [{'t': 'Réserver le train', 'd': False}, {'t': 'Choisir un logement', 'd': False}]))
    b.put('rows', C, 'd:dpro', {'id': 'dpro', 'kind': 'domaine', 'name': 'Pro', 'emoji': '💼', 'color': '#2F7F86', 'tasks': [], 'epingle': True, 'epO': 1, 'nature': 'pro'})
    b.put('rows', C, 'p:pc', proj('pc', "That's Life", 'dpro', [{'t': 'Écrire au théâtre', 'd': False}]))

    # 1. Nicolas, partage fermé : le domaine commun est créé, il y range un projet
    brN, cN = contexte(pw, b, N, PN); A = cN.new_page(); A.on('pageerror', lambda e: err.append('N ' + str(e)))
    A.goto('http://localhost:8765/etabli/'); A.wait_for_timeout(3000)
    assert attendre(A, lambda: b.row('rows', N, 'd:tmnous') and b.row('rows', N, 'd:tmnous')['commun']), b.t['rows'].keys()
    A.goto('http://localhost:8765/etabli/#p:pv'); A.reload(); A.wait_for_selector('.shead:has-text("Voyage")', timeout=15000)
    A.click('[data-act="pedit"]'); A.select_option('#f-parent', 'tmnous'); A.wait_for_timeout(300); A.click('[data-act="peditOk"]')
    assert attendre(A, lambda: b.row('rows', N, 'p:pv')['commun'] is True and b.get('rows', N, 'p:pv')['parent'] == 'tmnous')
    assert A.locator('.shead .coeur').count() == 1
    A.screenshot(path=OUT + '/p1-nicolas-projet-commun.png')

    # 2. Chloé, partage fermé : rien ne change (ni domaine commun, ni cœur, ni écriture)
    brC, cC = contexte(pw, b, C, PC); B = cC.new_page(); B.on('pageerror', lambda e: err.append('C ' + str(e)))
    B.goto('http://localhost:8765/'); B.wait_for_timeout(3500)
    tuiles_avant = B.locator('.carre.dom .nom').all_inner_texts()
    assert 'TMNOÜS' not in B.inner_text('body') and tuiles_avant == ['Pro'], tuiles_avant
    B.screenshot(path=OUT + '/p2-chloe-avant.png', full_page=True)
    B.goto('http://localhost:8765/etabli/'); B.wait_for_timeout(3000)
    B.click('.tab[data-view="domaines"]'); B.wait_for_timeout(500)
    assert 'TMNOÜS' not in B.inner_text('body') and B.locator('.coeur').count() == 0
    assert not [e for e in b.ecritures[C] if e[0] == 'rows'], b.ecritures[C]
    assert not b.refus, b.refus
    # une modification de Chloé avant l'ouverture : requête d'avant (ni user_id d'un autre, ni champ commun)
    B.goto('http://localhost:8765/etabli/#p:pc'); B.reload(); B.wait_for_selector('.shead:has-text("That")', timeout=15000)
    B.fill('input[aria-label="Nouvelle tâche"]', 'Essai'); B.press('input[aria-label="Nouvelle tâche"]', 'Enter'); B.wait_for_timeout(2500)
    B.goto('http://localhost:8765/etabli/'); B.wait_for_timeout(1500)
    assert [e for e in b.ecritures[C] if e[0] == 'rows'], 'rien envoyé'
    assert not [c for c in b.champs[C] if 'commun' in c], b.champs[C]

    # 3. Ouverture : Chloé voit le domaine commun et le projet de Nicolas, avec le cœur
    b.ouvert = True
    B.goto('http://localhost:8765/etabli/'); B.reload(); B.wait_for_timeout(3500)
    B.click('.tab[data-view="domaines"]'); B.wait_for_timeout(500)
    assert 'TMNOÜS' in B.inner_text('body') and B.locator('.dcard .coeur').count() >= 1
    B.screenshot(path=OUT + '/p3-chloe-apres-domaines.png')
    # « pour qui » sur une tâche de Nicolas : écrit avec Nicolas pour propriétaire
    B.goto('http://localhost:8765/etabli/#p:pv'); B.reload(); B.wait_for_selector('.shead:has-text("Voyage")', timeout=15000); B.wait_for_timeout(800)
    B.click('.tasks li:has-text("Réserver le train") .ech0'); B.wait_for_selector('#echm .echm-qui')
    B.screenshot(path=OUT + '/p4-pour-qui.png')
    B.click('#echm [data-act="echQui"]:has-text("Chloé")')
    assert attendre(B, lambda: [x for x in b.get('rows', N, 'p:pv')['tasks'] if x['t'] == 'Réserver le train'][0].get('qui') == C)
    assert b.row('rows', N, 'p:pv')['commun'] is True and not b.get('rows', C, 'p:pv'), 'copie chez Chloé'
    assert B.locator('.tasks li:has-text("Réserver le train") .tqui').inner_text() == 'C'
    # Chloé ne peut pas sortir le projet de Nicolas de TMNOÜS
    B.click('[data-act="pedit"]'); B.select_option('#f-parent', 'dpro'); B.wait_for_timeout(500)
    assert b.get('rows', N, 'p:pv')['parent'] == 'tmnous' and 'Seul Nicolas' in B.inner_text('#toast')
    B.click('[data-act="peditOk"]'); B.wait_for_timeout(300)
    # Chloé range son propre projet dans TMNOÜS : commun, propriétaire Chloé
    B.goto('http://localhost:8765/etabli/#p:pc'); B.reload(); B.wait_for_selector('.shead:has-text("That")', timeout=15000)
    B.click('[data-act="pedit"]'); B.select_option('#f-parent', 'tmnous'); B.wait_for_timeout(300); B.click('[data-act="peditOk"]')
    assert attendre(B, lambda: b.row('rows', C, 'p:pc')['commun'] is True)
    assert not b.refus, b.refus

    # 4. Nicolas voit le projet de Chloé et l'initiale « C »
    A.goto('http://localhost:8765/etabli/#d:tmnous'); A.reload(); A.wait_for_selector('.pcards', timeout=15000); A.wait_for_timeout(800)
    assert A.locator('.pcard:has-text("That")').count() == 1
    A.click('.pcard:has-text("Voyage")'); A.wait_for_selector('.shead:has-text("Voyage")')
    assert A.locator('.tasks li:has-text("Réserver le train") .tqui').inner_text() == 'C'
    A.screenshot(path=OUT + '/p5-nicolas-apres.png')
    # Nicolas sort le projet de Chloé ? impossible aussi ; il sort le sien : redevient privé
    A.click('[data-act="pedit"]'); A.select_option('#f-parent', 'dpk'); A.wait_for_timeout(300); A.click('[data-act="peditOk"]')
    assert attendre(A, lambda: b.row('rows', N, 'p:pv')['commun'] is False)

    # 5. Partage refermé : chez Chloé, plus rien de commun
    b.ouvert = False
    B.goto('http://localhost:8765/etabli/'); B.reload(); B.wait_for_timeout(3500)
    B.click('.tab[data-view="domaines"]'); B.wait_for_timeout(500)
    assert 'TMNOÜS' not in B.inner_text('body'), B.inner_text('body')[:400]
    assert b.row('rows', C, 'p:pc')['commun'] is True  # son projet reste commun (rangé dans TMNOÜS), seul l'affichage du domaine de Nicolas disparaît
    brN.close(); brC.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
