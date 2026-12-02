import sys, json, time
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
    pg.goto('http://localhost:8765/etabli/#d:dpk'); pg.wait_for_selector('.pcards', timeout=15000); pg.wait_for_timeout(1500)
    tasks = lambda: b.get('rows', 'd:dpk')['tasks']
    # tâches datées en tête : « Racheter de la craie » (daté) est déjà en tête ; dater « Laver » plus tôt le fait monter
    assert pg.locator('#sheet .annulb').is_hidden()
    pg.dispatch_event('.tasks li:has-text("Laver les chaussures") .tt', 'click'); pg.fill('.tdue-ed', plus(1)); pg.dispatch_event('.tdue-ed', 'change'); pg.wait_for_timeout(200)
    pg.click('.shead h2'); assert attendre(lambda: tasks()[0]['t'] == 'Laver les chaussures'), tasks()
    pg.wait_for_timeout(1500); T = tasks(); assert [x['t'] for x in T] == ['Laver les chaussures', 'Racheter de la craie', 'Vieux truc'] and T[0]['due'] == plus(1) and T[1]['due'] == plus(2), T
    assert pg.inner_text('.tasks li >> nth=0').startswith('Laver')
    # cocher puis annuler (bouton ↶)
    pg.check('.tasks li:has-text("Racheter de la craie") input[data-act="task"]'); assert attendre(lambda: any(x['t'].startswith('Racheter') and x['d'] for x in tasks()))
    assert pg.locator('#sheet .annulb').is_visible()
    pg.click('#sheet .annulb'); assert attendre(lambda: not any(x['t'].startswith('Racheter') and x['d'] for x in tasks())), tasks()
    assert 'Annulé' in pg.inner_text('#toast')
    assert pg.locator('.tasks li:has-text("Racheter de la craie") input[data-act="task"]').is_checked() is False
    # supprimer (glisser à gauche) puis Ctrl+Z
    li = pg.locator('.tasks li:has-text("Racheter de la craie")'); bx = li.bounding_box()
    pg.mouse.move(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2); pg.mouse.down(); pg.mouse.move(bx['x'] + bx['width'] / 2 - 120, bx['y'] + bx['height'] / 2, steps=8); pg.mouse.up()
    pg.click('[data-act="tsupOk"]'); assert attendre(lambda: not any(x['t'].startswith('Racheter') for x in tasks())), tasks()
    pg.click('.shead h2'); pg.keyboard.press('Control+z'); assert attendre(lambda: any(x['t'].startswith('Racheter') for x in tasks())), tasks()
    # refaire : Ctrl+Y
    pg.keyboard.press('Control+y'); assert attendre(lambda: not any(x['t'].startswith('Racheter') for x in tasks()))
    pg.keyboard.press('Control+z'); assert attendre(lambda: any(x['t'].startswith('Racheter') for x in tasks()))
    # supprimer un projet entier puis annuler
    pg.click('.pcard:has-text("Module en bois")'); pg.wait_for_selector('.shead:has-text("Module en bois")')
    pg.click('[data-act="pedit"]'); pg.click('[data-act="delAsk"]'); pg.click('[data-act="delOk"]')
    assert attendre(lambda: b.t['rows']['p:p2']['deleted'] or b.get('rows', 'p:p2') is None)
    pg.click('#sheet .annulb'); assert attendre(lambda: b.get('rows', 'p:p2') and not b.t['rows']['p:p2']['deleted'])
    pg.wait_for_timeout(400); pg.screenshot(path=OUT + '/10-annule-projet.png')
    # ordre des domaines épinglés
    pg.goto('http://localhost:8765/etabli/'); pg.wait_for_timeout(300)
    b.put('rows', 'd:dpk', dict(b.get('rows', 'd:dpk'), epingle=True))
    pg.reload(); pg.click('.tab[data-view="domaines"]'); pg.wait_for_selector('.epl', timeout=15000); pg.wait_for_timeout(500)
    assert pg.inner_text('.epl .mlist li >> nth=0').find('Maison') >= 0
    pg.click('.epl li:has-text("Parkour") [data-act="epHaut"]')
    assert attendre(lambda: (b.get('rows', 'd:dpk').get('epO'), b.get('rows', 'd:dmai').get('epO')) == (1, 2)), (b.get('rows', 'd:dpk'), b.get('rows', 'd:dmai'))
    pg.screenshot(path=OUT + '/11-domaines-ordre.png')
    acc = ctx.new_page(); acc.on('pageerror', lambda e: err.append('acc ' + str(e)))
    acc.goto('http://localhost:8765/'); acc.wait_for_selector('.carre.dom', timeout=15000); acc.wait_for_timeout(1000)
    noms = acc.locator('.carre.dom .nom').all_inner_texts(); assert noms == ['Parkour', 'Maison'], noms
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
