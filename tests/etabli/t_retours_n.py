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
    p1 = b.get('rows', 'p:p1'); p1['dossier'] = 'Projets/Parkour/Compétition SPL'; b.put('rows', 'p:p1', p1)
    ch = 'Projets/Parkour/Compétition SPL'
    b.put('fichiers', 'f:f1', {'id': 'f1', 'nom': 'plan.pdf', 'chemin': ch, 'etat': 'ici', 'taille': 120000, 'modif': '2026-12-01'})
    b.put('fichiers', 'f:f2', {'id': 'f2', 'nom': 'video.mp4', 'chemin': ch, 'etat': 'ici', 'taille': 300 * 1024 * 1024, 'modif': '2026-12-01'})
    b.put('fichiers', 'f:f3', {'id': 'f3', 'nom': 'photo.jpg', 'chemin': ch, 'etat': 'ici', 'taille': 900000, 'modif': '2026-12-01', 'garder': True, 'garde': 'uid/garde/f3'})
    b.put('marche_rows', 'a:x1', {'id': 'x1', 'nom': 'Vis 5x50', 'projet': 'p1', 'projetNom': 'Compétition SPL', 'liste': True, 'cree': '2026-12-01'}, kind='article')
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    F = lambda k: b.get('fichiers', k)
    P1 = lambda: b.get('rows', 'p:p1')
    pg.goto('http://localhost:8765/etabli/#p:p1'); pg.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); pg.wait_for_timeout(2000)
    # plein écran
    h = pg.evaluate("[document.querySelector('#sheet').getBoundingClientRect().height, innerHeight]"); assert h[0] > h[1] * 0.8, h  # plein écran, sous la barre Locus (10.12)
    pg.screenshot(path=OUT + '/21-plein-ecran.png')
    # fichiers gardés d'office (sauf > 25 Mo)
    assert attendre(lambda: F('f:f1').get('garder') is True), F('f:f1')
    assert not F('f:f2').get('garder')
    # achat : modifier d'un clic
    assert attendre(lambda: pg.locator('.ta[data-act="aedit"]').count() == 1)
    pg.click('.ta[data-act="aedit"]'); pg.fill('input.aedit', 'Vis 5x60'); pg.press('input.aedit', 'Enter')
    assert attendre(lambda: (b.get('marche_rows', 'a:x1') or {}).get('nom') == 'Vis 5x60'), b.get('marche_rows', 'a:x1')
    assert 'Vis 5x60' in pg.inner_text('#sheet')
    # archiver : copies retirées
    pg.evaluate("()=>{ const p=S.projects.find(x=>x.id==='p1'); p.closed='2026-12-02'; save(); }") if False else None
    pg.click('[data-act="pedit"]'); pg.click('[data-act="closeStart"]'); pg.wait_for_timeout(500)
    pg.click('#sheet button:has-text("Archiver") >> nth=-1')
    assert attendre(lambda: P1() and P1().get('closed')), P1()
    assert attendre(lambda: not F('f:f3').get('garde') and F('f:f3').get('garder') is False), F('f:f3')
    assert attendre(lambda: F('f:f1').get('garder') is False), F('f:f1')
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
