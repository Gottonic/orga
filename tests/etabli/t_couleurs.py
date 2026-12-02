import sys
import os
ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
src = open(os.path.join(ICI, 't_etape3.py')).read()
exec(src.split("err = []")[0])
err = []
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    P = lambda k: b.get('rows', k)
    pg.goto('http://localhost:8765/etabli/#p:p2'); pg.wait_for_selector('.shead:has-text("Module en bois")', timeout=15000); pg.wait_for_timeout(1500)
    pg.click('[data-act="pedit"]'); pg.wait_for_selector('.namerow')
    pg.click('.cbase [data-act="color"] >> nth=2'); c2 = pg.get_attribute('.cbase [data-act="color"] >> nth=2', 'data-c')
    assert attendre(lambda: P('p:p2').get('coulPropre') and P('p:p2')['color'] == c2), P('p:p2')
    assert 'Reprendre' in pg.inner_text('#sheet')
    pg.screenshot(path=OUT + '/19-coul-projet.png')
    pg.click('[data-act="peditOk"]'); pg.click('.shead .xbtn:last-child'); pg.wait_for_timeout(300)
    # le domaine change de couleur : p1 suit, p2 garde la sienne ; renommer par le champ
    pg.goto('http://localhost:8765/etabli/#d:dpk'); pg.reload(); pg.wait_for_selector('.pcards', timeout=15000); pg.wait_for_timeout(800)
    pg.click('[data-act="domEdit"]'); pg.wait_for_selector('#f-dname')
    pg.fill('#f-dname', 'Parkour & co'); c5 = pg.get_attribute('.cbase [data-act="domColor"] >> nth=5', 'data-c'); pg.click('.cbase [data-act="domColor"] >> nth=5')
    assert attendre(lambda: P('d:dpk')['name'] == 'Parkour & co' and P('d:dpk')['color'] == c5 and P('p:p1')['color'] == c5), (P('d:dpk'), P('p:p1')['color'])
    assert P('p:p2')['color'] == c2
    pg.screenshot(path=OUT + '/20-coul-domaine.png')
    pg.click('[data-act="domEditOk"]'); pg.wait_for_selector('.pcards')
    # reprendre la couleur du domaine
    pg.click('.pcard:has-text("Module en bois")'); pg.click('[data-act="pedit"]'); pg.click('[data-act="colorDom"]')
    assert attendre(lambda: not P('p:p2').get('coulPropre') and P('p:p2')['color'] == c5), P('p:p2')
    pg.click('[data-act="peditOk"]'); pg.click('.shead .xbtn:last-child'); pg.wait_for_selector('.pcards')
    # nouveau projet avec sa couleur
    pg.click('[data-act="newInDom"]'); pg.fill('#n-name', 'Nouveau test'); pg.click('details.more summary'); pg.click('.cbase [data-act="ncolor"] >> nth=1')
    c1 = pg.get_attribute('.cbase [data-act="ncolor"] >> nth=1', 'data-c'); pg.click('[data-act="create"]')
    assert attendre(lambda: any(r['data'].get('name') == 'Nouveau test' and r['data'].get('coulPropre') and r['data']['color'] == c1 for k, r in b.t['rows'].items() if k.startswith('p:')))
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
