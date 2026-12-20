# Barre d'outils des notes dans la fiche d'un projet (commun/outils.js, BIB-07) : avec un clavier simulé dans la page de
# l'Établi, la barre est posée dans la page de l'Établi, juste au-dessus du clavier, aux couleurs de l'Établi, et ses boutons
# agissent sur la ligne de notes sans lui faire perdre le focus.
import sys, os, json
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
exec(open(os.path.join(ICI, 't_etape3.py')).read().split("err = []")[0])
err = []
KB = """if(window===window.top){ const et=new EventTarget(); let kb=0; const vv={get offsetTop(){return 0},get offsetLeft(){return 0},get height(){return innerHeight-kb},get width(){return innerWidth},get scale(){return 1},
 addEventListener:(t,f)=>et.addEventListener(t,f),removeEventListener:(t,f)=>et.removeEventListener(t,f)};
 Object.defineProperty(window,'visualViewport',{value:vv,configurable:true}); window.__kb=h=>{ kb=h; et.dispatchEvent(new Event('resize')); }; }"""
KBH = 320
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    prof = {'style': 'village', 'le': '2026-11-27T00:00:00Z'}
    b.put('biblio_rows', 's:profil', prof)
    for i in range(1, 31): b.put('biblio_rows', 'n:l%d' % i, {'id': 'l%d' % i, 'p': 'p:p1', 'o': i, 't': 'Ligne %d' % i})
    br, ctx = contexte(pw, b, profil=prof, touch=True)
    ctx.add_init_script(KB)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
    pg.goto('http://localhost:8765/etabli/#p:p1'); pg.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000)
    f = None
    for _ in range(80):
        fs = [x for x in pg.frames if 'seul=p' in x.url]
        if fs and fs[0].locator('textarea.ti').count() >= 30: f = fs[0]; break
        pg.wait_for_timeout(250)
    assert f, 'cadre des notes'
    pg.wait_for_timeout(800)
    f.evaluate("()=>{ const t=[...document.querySelectorAll('textarea.ti')][29]; t.focus(); }"); pg.evaluate("__kb(%d)" % KBH); pg.wait_for_timeout(1200)
    r = pg.evaluate("""()=>{ const bar=document.querySelector('#outils'); if(!bar||bar.hidden) return null; const br=bar.getBoundingClientRect();
      return { bas: Math.round(br.bottom), haut: Math.round(br.top), clavier: innerHeight-%d, fond: getComputedStyle(bar).backgroundColor,
               surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() }; }""" % KBH)
    print(r); assert r, 'barre absente de la page de l’Établi'
    assert abs(r['bas'] - r['clavier']) <= 1, r
    t = f.evaluate("(()=>{ const t=document.activeElement; let y=t.getBoundingClientRect().bottom, w=window; while(w!==w.top){ y+=w.frameElement.getBoundingClientRect().top; w=w.parent; } return [t.tagName, Math.round(y)]; })()")
    assert t[0] == 'TEXTAREA' and t[1] <= r['haut'] + 1, (t, r)
    pg.screenshot(path=OUT + '/40-outils-fiche.png')
    # ✓ (fait) agit sur la ligne, le focus reste
    box = pg.evaluate("(()=>{ const e=document.querySelector('#outils [data-tool=done]'); if(!e) return null; const q=e.getBoundingClientRect(); return [q.x+q.width/2,q.y+q.height/2]; })()")
    assert box, 'bouton fait'
    assert '#outils' in pg.evaluate("(([x,y])=>{ const e=document.elementFromPoint(x,y); return e&&e.closest('#outils')?'#outils':(e&&e.outerHTML||'').slice(0,80); })", box), 'barre sous la fiche'
    print('au point :', pg.evaluate("(([x,y])=>{ const e=document.elementFromPoint(x,y); return e&&(e.outerHTML||'').slice(0,120); })", box), box)
    pg.touchscreen.tap(box[0], box[1]); pg.wait_for_timeout(400)
    fait = f.evaluate("(()=>{ const t=document.activeElement; return [t&&t.tagName, !!(t&&t.dataset.id&&N[t.dataset.id].x)]; })()")
    assert fait == ['TEXTAREA', True], fait
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
