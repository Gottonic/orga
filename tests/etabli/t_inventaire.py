import sys, os
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
exec(open(os.path.join(ICI, 't_etape3.py')).read().split("err = []")[0])
err = []
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    pg.goto('http://localhost:8765/etabli/'); pg.wait_for_timeout(2500)
    assert pg.locator('.oh-recap, [data-act="summary"]').count() == 0
    pg.click('.tab[data-view="projets"]'); pg.wait_for_timeout(400)
    assert pg.locator('[data-act="sort"][data-s="etat"]').count() == 0 and pg.locator('[data-act="sort"]').count() == 2
    assert pg.evaluate("document.documentElement.dataset.aides") == '0'
    a = pg.locator('p.aide').first; assert a.count() == 1 and not a.is_visible()
    pg.goto('http://localhost:8765/etabli/#p:p1'); pg.reload(); pg.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); pg.wait_for_timeout(1500)
    et = pg.locator('.tasks li.etape:has-text("Préparer le run")')
    assert et.locator('input[type=checkbox]').count() == 0 and et.locator('.tetat').count() == 1
    pg.check('.tasks li:has-text("Choisir les spots") input[data-act="task"]'); pg.wait_for_timeout(400)
    pg.check('.tasks li:has-text("Filmer") input[data-act="task"]'); pg.wait_for_timeout(800)
    assert attendre(lambda: [x for x in b.get('rows', 'p:p1')['tasks'] if x['t'] == 'Préparer le run'][0].get('d') is True)
    pg.click('text=Afficher les tâches terminées'); pg.wait_for_timeout(300); assert '✓' in pg.locator('.tasks li.etape:has-text("Préparer le run") .tetat').inner_text()
    assert pg.locator('[data-act="ouvrirSec"][data-s="achats"]').count() == 1
    pg.screenshot(path=OUT + '/26-etape-sans-case.png')
    br.close()
    # Neutre : Courses coupées → pas de « + Achats » ; textes d'aide visibles
    b = Base(); donnees(b)
    br, ctx = contexte(pw, b, profil={'style': 'neutre', 'aides': True, 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append('N ' + str(e)))
    pg.goto('http://localhost:8765/etabli/#p:p4'); pg.wait_for_selector('.shead:has-text("Peindre")', timeout=15000); pg.wait_for_timeout(1200)
    assert pg.locator('[data-act="ouvrirSec"][data-s="achats"]').count() == 0, 'achats'
    assert pg.evaluate("document.documentElement.dataset.aides") == '1'
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
