import sys
import os
ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
src = open(os.path.join(ICI, 't_etape3.py')).read()
exec(src.split("err = []")[0])
err = []
def frame_de(pg, part, sel=None):
    for _ in range(80):
        f = [x for x in pg.frames if part in x.url]
        if f and (not sel or f[0].locator(sel).count()): return f[0]
        pg.wait_for_timeout(250)
NOTE = 'Spot sous le pont'
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    prof = {'style': 'village', 'le': '2026-11-27T00:00:00Z'}
    b.put('biblio_rows', 's:profil', prof)
    brB, ctxB = contexte(pw, b, profil=prof)
    B = ctxB.new_page(); B.on('pageerror', lambda e: err.append('B ' + str(e)))
    # B a déjà ouvert la Bibliothèque une fois (copie locale existante, sans la note)
    B.goto('http://localhost:8765/bibliotheque/'); B.wait_for_timeout(3500)
    # A écrit une note dans la fiche du projet
    brA, ctxA = contexte(pw, b, profil=prof)
    A = ctxA.new_page(); A.on('pageerror', lambda e: err.append('A ' + str(e)))
    A.goto('http://localhost:8765/etabli/#p:p1'); A.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); A.wait_for_timeout(1500)
    if A.locator('[data-act="ouvrirSec"][data-s="notes"]').count(): A.click('[data-act="ouvrirSec"][data-s="notes"]')
    fr = frame_de(A, 'seul=p', 'text=Vide. Touche ici pour écrire.')
    A.wait_for_timeout(1500); A.screenshot(path=OUT + '/n1-A.png')
    fr.click('text=Vide. Touche ici pour écrire.'); A.wait_for_timeout(500); A.keyboard.type(NOTE); A.wait_for_timeout(2500)
    print('A champ :', fr.evaluate("[...document.querySelectorAll('textarea.ti')].map(t=>t.value)"))
    A.keyboard.press('Enter'); A.wait_for_timeout(2500)
    A.goto('http://localhost:8765/bibliotheque/'); A.evaluate("localStorage.setItem('biblio-vue','arbre')"); A.reload(); A.wait_for_timeout(3000)
    print('A Bibliothèque arbre :', NOTE in A.inner_text('body') or NOTE in str(A.evaluate("[...document.querySelectorAll('textarea')].map(t=>t.value)")))
    A.screenshot(path=OUT + '/n1b-A-arbre.png')
    rows = [r['data'] for k, r in b.t.get('biblio_rows', {}).items() if k.startswith('n:')]
    print('lignes en base :', [(r.get('p'), r.get('t'), 'z' in r) for r in rows])
    brA.close()
    # B ouvre la fiche du projet
    B.goto('http://localhost:8765/etabli/#p:p1'); B.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); B.wait_for_timeout(3000)
    attendre = lambda f, n=40: any((f() or B.wait_for_timeout(250)) for _ in range(n))
    attendre(lambda: B.locator('.nbslot').count() > 0)
    print('B fiche, bloc notes :', B.locator('.nbslot').count(), '| bouton + Notes :', B.locator('[data-act="ouvrirSec"][data-s="notes"]').count())
    assert B.locator('.nbslot').count() == 1
    fB = frame_de(B, 'seul=p', 'textarea.ti'); B.wait_for_timeout(1500)
    vals = fB.evaluate("[...document.querySelectorAll('textarea.ti')].map(t=>t.value)"); print('B cadre :', vals); assert NOTE in vals
    f = [x for x in B.frames if 'seul=p' in x.url]
    print('B cadre notes :', (f[0].inner_text('body')[:200] if f else None))
    B.screenshot(path=OUT + '/n2-B-fiche.png')
    if B.locator('[data-act="ouvrirSec"][data-s="notes"]').count():
        B.click('[data-act="ouvrirSec"][data-s="notes"]'); fB = frame_de(B, 'seul=p', 'textarea.ti, .vide'); B.wait_for_timeout(3000)
        print('B après + Notes :', fB.evaluate("[...document.querySelectorAll('textarea.ti')].map(t=>t.value)"), fB.inner_text('body')[-200:].replace('\n',' | '))
    B.goto('http://localhost:8765/bibliotheque/'); B.wait_for_timeout(3500)
    copie = B.evaluate("(()=>{ const c=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('biblio-cache-')))); return Object.entries(c.prev).filter(([k])=>k.startsWith('n:')).map(([k,v])=>JSON.parse(v).t); })()")
    assert copie.count(NOTE) == 1, copie
    print('B copie locale :', B.evaluate("(()=>{ const c=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('biblio-cache-')))); return Object.entries(c.prev).filter(([k])=>k.startsWith('n:')).map(([k,v])=>v); })()"))
    brB.close()
print('ERREURS JS :', err or 'aucune')
