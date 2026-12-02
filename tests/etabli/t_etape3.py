import sys, json, time
import os
ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from mock import *

OUT = os.path.join(ICI, 'captures')
os.makedirs(OUT, exist_ok=True)
AUJ = time.strftime('%Y-%m-%d')
def plus(n):
    return time.strftime('%Y-%m-%d', time.localtime(time.time() + n * 86400))

def donnees(b, neutre=False):
    b.put('rows', 'd:dpk', {'id': 'dpk', 'kind': 'domaine', 'name': 'Parkour', 'emoji': '🤸', 'color': '#D9583B',
                            'tasks': [{'t': 'Racheter de la craie', 'd': False, 'due': plus(2)}, {'t': 'Laver les chaussures', 'd': False}, {'t': 'Vieux truc', 'd': True}]})
    b.put('rows', 'd:dmai', {'id': 'dmai', 'kind': 'domaine', 'name': 'Maison', 'emoji': '🏠', 'color': '#3E7D4F', 'tasks': [], 'epingle': True})
    b.put('rows', 'p:p1', {'id': 'p1', 'name': 'Compétition SPL', 'emoji': '🏆', 'color': '#D9583B', 'parent': 'dpk', 'size': 'proj', 'dur': 10, 'imp': 3, 'due': plus(12),
                           'weeks': [], 'days': [], 'tags': [], 'nature': 'perso', 'why': '',
                           'tasks': [{'t': 'Inscription', 'd': True}, {'t': 'Préparer le run'}, {'t': 'Choisir les spots', 'n': 1, 'd': False}, {'t': 'Filmer', 'n': 1, 'd': False, 'due': plus(-1)}, {'t': 'Voyage', 'd': False}]})
    b.put('rows', 'p:p2', {'id': 'p2', 'name': 'Module en bois', 'emoji': '🪵', 'color': '#D9583B', 'parent': 'dpk', 'size': 'proj', 'dur': 3, 'imp': 2,
                           'weeks': [], 'days': [], 'tags': [], 'nature': 'pro', 'tasks': [{'t': 'Plans (2h)', 'd': False}], 'why': ''})
    b.put('rows', 'p:p3', {'id': 'p3', 'name': 'Idée de film', 'emoji': '🎬', 'color': '#D9583B', 'parent': 'dpk', 'size': 'proj', 'later': True, 'imp': 2,
                           'weeks': [], 'days': [], 'tags': [], 'tasks': [], 'why': ''})
    b.put('rows', 'p:p4', {'id': 'p4', 'name': 'Peindre la cuisine', 'emoji': '🎨', 'color': '#3E7D4F', 'parent': 'dmai', 'size': 'proj', 'imp': 1, 'dur': 2,
                           'weeks': [], 'days': [], 'tags': [], 'tasks': [{'t': 'Acheter la peinture', 'd': False}], 'why': ''})
    b.put('rows', 'm:domaines', {'le': AUJ})
    b.put('rows', 'm:reprise', {'le': AUJ})

def attendre(f, n=40):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    return False

err = []
def suivre(page, nom):
    page.on('pageerror', lambda e: err.append(nom + ': ' + str(e)))

with sync_playwright() as pw:
    serve()
    # ---------- 1. Établi : vue d'un domaine ----------
    b = Base(); donnees(b)
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); suivre(pg, 'etabli')
    pg.goto('http://localhost:8765/etabli/#d:dpk'); pg.wait_for_selector('.pcards', timeout=15000)
    pg.wait_for_timeout(800); pg.screenshot(path=OUT + '/1-domaine.png', full_page=False)
    t = pg.inner_text('#sheet')
    assert 'Racheter de la craie' in t and 'J-2' in t, t[:400]
    assert 'Compétition SPL' in t and 'J-12' in t and 'Préparer le run' in t and 'Choisir les spots' in t, t[:800]
    assert 'Idée' in t and 'Épingler' in t
    # épingler
    pg.check('input[data-act="domPin"]'); attendre(lambda: b.get('rows', 'd:dpk').get('epingle'))
    assert b.get('rows', 'd:dpk').get('epingle') is True, b.get('rows', 'd:dpk')
    # ajouter une tâche datée
    pg.fill('#f-task', 'Appeler le club'); pg.evaluate("v=>{ const i=document.getElementById('f-tdue'); i.hidden=false; i.value=v; }", plus(5)); pg.click('.addrow button[type=submit]'); attendre(lambda: len(b.get('rows', 'd:dpk')['tasks']) == 4)
    ts = b.get('rows', 'd:dpk')['tasks']; assert any(x['t'] == 'Appeler le club' and x.get('due') == plus(5) for x in ts), ts
    assert 'J-5' in pg.inner_text('#sheet')
    # échéance sur une tâche existante
    pg.dispatch_event('.tasks li:has-text("Laver les chaussures") .tt', 'click'); pg.fill('.tdue-ed', plus(1)); pg.dispatch_event('.tdue-ed', 'change'); pg.wait_for_timeout(300)
    pg.click('.shead h2'); attendre(lambda: any(x.get('due') == plus(1) for x in b.get('rows', 'd:dpk')['tasks']))
    ts = b.get('rows', 'd:dpk')['tasks']; assert any(x['t'] == 'Laver les chaussures' and x.get('due') == plus(1) for x in ts), ts
    # ouvrir un projet, le fermer : retour au domaine
    pg.click('.pcard:has-text("Compétition SPL")'); pg.wait_for_selector('.shead:has-text("Compétition SPL")')
    assert pg.inner_text('.shead .xbtn:last-child') == 'Fermer'
    pg.screenshot(path=OUT + '/2-projet-village.png')
    pg.click('.shead .xbtn:last-child'); pg.wait_for_selector('.pcards'); assert 'Parkour' in pg.inner_text('.shead')
    # Modifier : couleur, puis OK
    pg.click('[data-act="domEdit"]'); pg.wait_for_selector('[data-act="domEditOk"]'); pg.screenshot(path=OUT + '/3-domaine-modifier.png')
    pg.click('[data-act="domEditOk"]'); pg.wait_for_selector('.pcards')
    # Priorités
    pg.goto('http://localhost:8765/etabli/#priorites'); pg.reload(); pg.wait_for_selector('.prio', timeout=15000); pg.wait_for_timeout(500)
    t = pg.inner_text('#sheet'); assert 'Choisir les spots' in t and 'Plans' in t and 'Acheter la peinture' in t and 'Idée de film' not in t, t
    pg.screenshot(path=OUT + '/4-prio-etapes.png')
    pg.click('[data-act="prioMode"][data-v="echeances"]'); pg.wait_for_timeout(300); t = pg.inner_text('#sheet')
    pg.screenshot(path=OUT + '/5-prio-echeances.png')
    i_f, i_c, i_p = t.index('Filmer'), t.index('Racheter'), t.index('Échéance du projet')
    assert i_f < i_c < i_p, t
    # cocher depuis Priorités
    pg.click('[data-act="prioMode"][data-v="etapes"]'); pg.check('.prc-t:has-text("Choisir les spots") input[data-act="prioChk"]'); attendre(lambda: any(x['t'] == 'Choisir les spots' and x.get('d') for x in b.get('rows', 'p:p1')['tasks']))
    assert any(x['t'] == 'Choisir les spots' and x.get('d') for x in b.get('rows', 'p:p1')['tasks'])
    assert 'Filmer' in pg.inner_text('#sheet')
    br.close()

    # ---------- 2. Accueil Village : tuile épinglée, carte Priorités ----------
    b = Base(); donnees(b)
    prof = {'style': 'village', 'menu': 'detail', 'modules': {'priorites': 1}, 'le': '2026-11-27T00:00:00Z'}
    b.put('biblio_rows', 's:profil', prof)
    br, ctx = contexte(pw, b, profil=prof)
    pg = ctx.new_page(); suivre(pg, 'accueil')
    pg.goto('http://localhost:8765/'); pg.wait_for_selector('.carre.dom', timeout=15000); pg.wait_for_timeout(1000)
    pg.screenshot(path=OUT + '/6-accueil-village.png', full_page=True)
    assert pg.locator('.carre.dom:has-text("Maison")').count() == 1
    t = pg.inner_text('#main') if pg.locator('#main').count() else pg.inner_text('body')
    assert 'Priorités' in t and 'Choisir les spots' in t, t[:600]
    pg.click('.prio-seg [data-prio="echeances"]'); pg.wait_for_timeout(400); t = pg.inner_text('body'); assert 'Filmer' in t and 'J+1' in t, t[:800]
    pg.click('.carre.dom:has-text("Maison")')
    fr = None
    for _ in range(60):
        pg.wait_for_timeout(250)
        f = [x for x in pg.frames if '/etabli/' in x.url]
        if f and f[0].locator('.pcards').count():
            fr = f[0]; break
    assert fr, 'vue domaine pas ouverte au premier plan'
    assert 'Peindre la cuisine' in fr.inner_text('#sheet')
    pg.wait_for_timeout(600); pg.screenshot(path=OUT + '/7-accueil-domaine-dessus.png')
    fr.click('.shead .xbtn:last-child'); pg.wait_for_timeout(1000)
    assert not pg.locator('iframe.dans.actif').count(), 'cadre encore ouvert'
    br.close()

    # ---------- 3. Compte Neutre neuf : Pro et Perso créés, épinglés ; fiche allégée ----------
    b = Base()
    prof = {'style': 'neutre', 'le': '2026-11-27T00:00:00Z'}
    b.put('biblio_rows', 's:profil', prof)
    br, ctx = contexte(pw, b, profil=prof)
    pg = ctx.new_page(); suivre(pg, 'neutre')
    pg.goto('http://localhost:8765/'); pg.wait_for_selector('.carre.dom', timeout=15000); pg.wait_for_timeout(2000)
    doms = [r['data'] for k, r in b.t.get('rows', {}).items() if k.startswith('d:')]
    assert sorted(d['name'] for d in doms) == ['Perso', 'Pro'] and all(d.get('epingle') for d in doms), doms
    assert b.get('biblio_rows', 's:profil').get('domaines0') is True
    pg.screenshot(path=OUT + '/8-accueil-neutre.png', full_page=True)
    assert pg.locator('.carre.dom').count() == 2 and pg.locator('.carre:has-text("Priorités")').count() == 1
    # second passage : pas de doublon
    pg.reload(); pg.wait_for_selector('.carre.dom'); pg.wait_for_timeout(2000)
    assert len([k for k in b.t['rows'] if k.startswith('d:')]) == 2
    pro = [d for d in doms if d['name'] == 'Pro'][0]
    b.put('rows', 'p:pc', {'id': 'pc', 'name': "That's Life", 'emoji': '🎭', 'color': pro['color'], 'parent': pro['id'], 'size': 'proj', 'dur': 5, 'imp': 2, 'nature': 'pro',
                           'weeks': [], 'days': [], 'tags': [], 'tasks': [{'t': 'Écrire au théâtre', 'd': False}], 'why': '', 'due': plus(20)})
    p2 = ctx.new_page(); suivre(p2, 'etabli-neutre')
    p2.goto('http://localhost:8765/etabli/#d:' + pro['id'])
    try: p2.wait_for_selector('.pcards', timeout=15000)
    except Exception:
        p2.screenshot(path=OUT + '/err-neutre.png'); print(b.t['rows'].keys()); raise
    p2.click('.pcard'); p2.wait_for_selector('.shead:has-text("That")'); pg.wait_for_timeout(500)
    t = p2.inner_text('#sheet'); p2.screenshot(path=OUT + '/9-projet-neutre.png')
    assert 'Ajouter une dépense' not in t and 'planning' not in t.lower() and ' j' not in p2.inner_text('.shead small'), t
    p2.click('[data-act="pedit"]'); pg.wait_for_timeout(300); t = p2.inner_text('#sheet')
    assert 'Durée' not in t and 'Au planning' not in t and 'Dossier' not in t, t
    p2.click('[data-act="peditOk"]'); p2.click('.shead .xbtn:last-child'); p2.wait_for_selector('.pcards')
    p2.click('[data-act="newInDom"]'); pg.wait_for_timeout(300); t = p2.inner_text('#sheet')
    assert 'Durée' not in t and p2.locator('[data-act="nnat"][data-v="pro"][aria-pressed="true"]').count() == 1, t
    br.close()

print('ERREURS JS :', err if err else 'aucune')
print('OK')
