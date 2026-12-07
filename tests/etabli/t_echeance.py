import sys, os
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
exec(open(os.path.join(ICI, 't_etape3.py')).read().split("err = []")[0])
import datetime
err = []
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    d = b.get('rows', 'd:dpk'); d['tasks'][1]['jour'] = plus(1); b.put('rows', 'd:dpk', d)
    p1 = b.get('rows', 'p:p1'); p1['tasks'][3]['due'] = plus(-1); b.put('rows', 'p:p1', p1)  # Filmer : dépassée
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    T = lambda k: b.get('rows', k)['tasks']
    pg.goto('http://localhost:8765/etabli/#d:dpk'); pg.wait_for_selector('.pcards', timeout=15000); pg.wait_for_timeout(1500)
    # 1. pastille « échéance … » ; 4. jour discret
    li = pg.locator('.tasks li:has-text("Racheter de la craie")'); assert 'ÉCHÉANCE' in li.locator('.ech').inner_text().upper(), li.inner_text()
    assert 'demain' in pg.locator('.tasks li:has-text("Laver les chaussures") .tjour').inner_text()
    # 3. tâche sans échéance : bouton discret → menu → Demain
    pg.click('.tasks li:has-text("Laver les chaussures") .ech0'); pg.wait_for_selector('#echm')
    pg.screenshot(path=OUT + '/23-menu-echeance.png')
    pg.click('#echm [data-act="echSet"] >> text=Demain')
    assert attendre(lambda: any(x['t'] == 'Laver les chaussures' and x.get('due') == plus(1) for x in T('d:dpk'))), T('d:dpk')
    assert pg.locator('#echm').count() == 0
    # 2. pastille → +1 semaine, puis Retirer
    pg.click('.tasks li:has-text("Racheter de la craie") .ech'); pg.click('#echm >> text=+1 semaine')
    assert attendre(lambda: any(x['t'].startswith('Racheter') and x.get('due') == plus(9) for x in T('d:dpk'))), T('d:dpk')
    pg.click('.tasks li:has-text("Racheter de la craie") .ech'); pg.click('#echm >> text=Retirer')
    assert attendre(lambda: any(x['t'].startswith('Racheter') and not x.get('due') for x in T('d:dpk')))
    # Date… (champ date)
    pg.click('.tasks li:has-text("Racheter de la craie") .ech0'); pg.evaluate("v=>{ const i=document.querySelector('#echm input[type=date]'); i.value=v; i.dispatchEvent(new Event('change',{bubbles:true})); }", plus(20))
    assert attendre(lambda: any(x['t'].startswith('Racheter') and x.get('due') == plus(20) for x in T('d:dpk')))
    # 5. Admin
    pg.click('.tasks li:has-text("Racheter de la craie") .ech'); pg.click('#echm [data-act="echAdmin"]')
    assert attendre(lambda: any(x['t'].startswith('Racheter') and x.get('admin') is True for x in T('d:dpk')))
    assert pg.locator('.tasks li:has-text("Racheter de la craie") .tadmin').count() == 1
    # Échap ferme ; clic ailleurs ferme
    pg.click('.tasks li:has-text("Racheter de la craie") .ech'); pg.keyboard.press('Escape'); assert pg.locator('#echm').count() == 0 and pg.locator('.pcards').count() == 1
    pg.screenshot(path=OUT + '/24-domaine-echeances.png')
    # dépassée en rouge (fiche projet)
    pg.click('.pcard:has-text("Compétition SPL")'); pg.wait_for_selector('.shead:has-text("Compétition SPL")'); pg.wait_for_timeout(400)
    assert pg.locator('.tasks li:has-text("Filmer") .ech.passe').count() == 1
    pg.screenshot(path=OUT + '/25-fiche-depassee.png')
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
