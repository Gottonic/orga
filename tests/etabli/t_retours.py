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
    pg.goto('http://localhost:8765/etabli/#p:p1'); pg.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); pg.wait_for_timeout(1500)
    assert attendre(lambda: 'Aucun événement' in pg.inner_text('#sheet')), pg.inner_text('#sheet')[:1500]
    # 5. arbre : espace entre les branches de premier niveau ; 4. ↵
    assert pg.locator('.tasks.arbre').count() == 1 and pg.inner_text('.addrow button[type=submit]') == '↵'
    gap = pg.evaluate("getComputedStyle(document.querySelectorAll('.tasks.arbre li[data-n=\"0\"]')[1]).marginTop")
    assert gap == '8px', gap
    pg.screenshot(path=OUT + '/12-fiche-arbre.png')
    # 7. ajouter un événement lié au projet
    pg.click('[data-act="evAdd"]'); pg.wait_for_selector('.cal-sheet #e-titre', timeout=5000)
    assert 'Compétition SPL' in pg.inner_text('.cal-sheet'), pg.inner_text('.cal-sheet')[:300]
    pg.screenshot(path=OUT + '/13-ev-nouveau.png')
    pg.fill('#e-titre', 'Repérage à Lausanne'); pg.fill('#e-jour', plus(3)); pg.click('[data-r="evOk"]')
    assert attendre(lambda: any((r.get('lien') or {}).get('projet') == 'p1' for r in b.t.get('locus_evenements', {}).values())), b.t.get('locus_evenements')
    assert attendre(lambda: 'Repérage à Lausanne' in pg.inner_text('#evproj')), pg.inner_text('#evproj')
    assert 'J-3' in pg.inner_text('#evproj')
    pg.click('[data-act="evOuv"]'); pg.wait_for_selector('.cal-sheet [data-r="lienProjet"]', timeout=5000)
    pg.screenshot(path=OUT + '/14-ev-fiche.png')
    pg.click('.cal-sheet [data-r="fermer"]'); pg.wait_for_timeout(300)
    # 3. corbeille : deux touchers
    pg.click('.tasks li:has-text("Voyage") [data-act="tdel"]'); pg.wait_for_selector('.tsupconf')
    pg.click('[data-act="tsupOk"]'); assert attendre(lambda: not any(x['t'] == 'Voyage' for x in b.get('rows', 'p:p1')['tasks']))
    # 1. émoji, nom et couleur ensemble
    pg.click('[data-act="pedit"]'); pg.wait_for_selector('.namerow .emobtn')
    assert 'IMPORTANCE' in pg.inner_text('#sheet').upper()
    pg.screenshot(path=OUT + '/15-modifier.png')
    pg.click('[data-act="peditOk"]')
    # 6. Priorités : trois classements, cartes séparées
    pg.goto('http://localhost:8765/etabli/#priorites'); pg.reload(); pg.wait_for_selector('.prcs', timeout=15000); pg.wait_for_timeout(500)
    assert pg.locator('.prc').count() >= 3
    pg.click('[data-act="prioMode"][data-v="nature"]'); pg.wait_for_timeout(300); t = pg.inner_text('#sheet')
    assert 'PRO · 1' in t.upper() and 'PERSO · 2' in t.upper(), t
    pg.screenshot(path=OUT + '/16-prio-nature.png')
    pg.click('[data-act="prioMode"][data-v="echeances"]'); pg.wait_for_timeout(300); pg.screenshot(path=OUT + '/17-prio-ech.png')
    br.close()

    # Neutre : pas d'importance ; événement depuis l'accueil (premier plan)
    b = Base(); donnees(b)
    prof = {'style': 'neutre', 'le': '2026-11-27T00:00:00Z', 'domaines0': True}
    b.put('biblio_rows', 's:profil', prof)
    br, ctx = contexte(pw, b, profil=prof)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append('acc ' + str(e)))
    pg.goto('http://localhost:8765/'); pg.wait_for_selector('.carre.dom', timeout=15000); pg.wait_for_timeout(1000)
    pg.click('.carre.dom:has-text("Maison")')
    fr = None
    for _ in range(60):
        pg.wait_for_timeout(250)
        f = [x for x in pg.frames if '/etabli/' in x.url]
        if f and f[0].locator('.pcards').count():
            fr = f[0]; break
    assert fr
    fr.click('.pcard:has-text("Peindre")'); fr.wait_for_selector('.shead:has-text("Peindre")')
    assert 'important' not in fr.inner_text('.shead small')
    fr.click('[data-act="pedit"]'); fr.wait_for_timeout(300); assert 'IMPORTANCE' not in fr.inner_text('#sheet').upper()
    fr.click('[data-act="peditOk"]'); fr.wait_for_timeout(300)
    fr.click('[data-act="evAdd"]'); fr.wait_for_selector('.cal-sheet #e-titre', timeout=5000)
    assert fr.locator('.cal-scrim').is_visible()
    pg.screenshot(path=OUT + '/18-ev-premier-plan.png')
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
