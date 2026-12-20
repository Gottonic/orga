# « Toutes mes tâches » (inventaire lot 2, décision 4) : l'onglet Tâches réunit domaines, projets en cours et tâches libres.
import sys, os, json
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
exec(open(os.path.join(ICI, 't_etape3.py')).read().split("err = []")[0])
err = []
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    p1 = b.get('rows', 'p:p1'); p1['tasks'].append({'t': 'Échauffement', 'd': False, 'jour': AUJ}); p1['tasks'].append({'t': 'Vidéo du run', 'd': False, 'jour': plus(-2)}); b.put('rows', 'p:p1', p1)
    b.put('biblio_rows', 'n:l1', {'id': 'l1', 'p': 'taches', 'o': 1, 't': 'Appeler le garage'})
    b.put('biblio_rows', 'n:l2', {'id': 'l2', 'p': 'taches', 'o': 2, 't': 'Sortir les poubelles', 'm2': True})
    b.put('biblio_rows', 'n:l3', {'id': 'l3', 'p': 'taches', 'o': 3, 't': 'Rendre le livre', 'jour': plus(40)})
    b.put('biblio_rows', 'n:x', {'id': 'x', 'p': 'vide', 'o': 1, 't': 'Une note pas une tâche'})
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    pg.goto('http://localhost:8765/etabli/'); pg.wait_for_timeout(2500)
    pg.click('.tab[data-view="taches"]'); pg.wait_for_timeout(2500)
    sec = lambda t: pg.locator('.tsec:has(h3:has-text("%s"))' % t)
    assert 'Toutes mes tâches' in pg.inner_text('.ttitre')
    assert 'Vidéo du run' in sec('En retard').inner_text()
    assert 'Échauffement' in sec('Aujourd').inner_text() and 'Compétition SPL' in sec('Aujourd').inner_text()
    assert 'Rendre le livre' in sec('Plus tard').inner_text()
    sj = sec('Sans jour').inner_text(); assert 'Racheter de la craie' in sj and 'Acheter la peinture' in pg.locator('details.tautres').text_content(), sj
    assert 'Appeler le garage' in sec('À ranger').inner_text() and 'Sortir les poubelles' in sec('2 minutes').inner_text()
    assert 'Une note pas une tâche' not in pg.inner_text('#view')
    assert 'Idée de film' not in pg.inner_text('#view') and 'Vieux truc' not in pg.inner_text('#view')
    pg.screenshot(path=OUT + '/30-toutes-taches.png', full_page=True)
    # cocher une tâche de projet : cochée partout (ligne du projet) et reste visible, barrée, aujourd'hui
    pg.check('.tsec li:has-text("Échauffement") input.vchk'); pg.wait_for_timeout(800)
    assert attendre(lambda: [x for x in b.get('rows', 'p:p1')['tasks'] if x['t'] == 'Échauffement'][0].get('d') is True)
    assert pg.locator('.tsec li.done:has-text("Échauffement")').count() == 1
    # cocher une tâche libre
    pg.check('.tsec li:has-text("Sortir les poubelles") input.vchk')
    assert attendre(lambda: b.get('biblio_rows', 'n:l2').get('x') is True)
    # nouvelle tâche : par défaut dans les tâches libres
    pg.fill('#f-petite', 'Acheter des timbres'); pg.press('#f-petite', 'Enter'); pg.wait_for_timeout(1500)
    nv = [r for r in b.t.get('biblio_rows', {}).values() if (r.get('data') or {}).get('t') == 'Acheter des timbres']
    assert nv and nv[0]['data']['p'] == 'taches', nv
    assert 'Acheter des timbres' in sec('À ranger').inner_text()
    # nouvelle tâche dans un projet choisi
    pg.select_option('#f-pdom', 'p2'); pg.fill('#f-petite', 'Couper les planches'); pg.press('#f-petite', 'Enter'); pg.wait_for_timeout(800)
    assert attendre(lambda: any(x['t'] == 'Couper les planches' for x in b.get('rows', 'p:p2')['tasks']))
    # ranger une tâche libre dans un domaine
    pg.select_option('.tsec li:has-text("Appeler le garage") select.trang', 'dmai'); pg.wait_for_timeout(1500)
    assert attendre(lambda: any(x['t'] == 'Appeler le garage' for x in b.get('rows', 'd:dmai')['tasks']))
    assert b.t['biblio_rows']['n:l1']['deleted'] is True
    assert 'Appeler le garage' in sec('Sans jour').inner_text() and (sec('À ranger').count() == 0 or 'Appeler le garage' not in sec('À ranger').inner_text())
    pg.screenshot(path=OUT + '/31-toutes-taches-apres.png', full_page=True)
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
