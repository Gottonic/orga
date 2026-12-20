# Barre d'outils au-dessus du clavier (commun/outils.js) : clavier simulé dans la page la plus haute, quatre cas.
# Lancer « python3 -m http.server 8765 » à la racine du dépôt, puis ce fichier.
import sys, os; D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','partage','bibliotheque'); sys.path.insert(0,D)
from base import Base
from playwright.sync_api import sync_playwright
FAKE=open(os.path.join(D,'fake.js')).read()
# clavier simulé : seulement dans la page la plus haute, comme un vrai téléphone (visualViewport rétrécit, la page non)
KB="""if(window===window.top){ const et=new EventTarget(); let kb=0; const vv={get offsetTop(){return 0},get offsetLeft(){return 0},get height(){return innerHeight-kb},get width(){return innerWidth},get scale(){return 1},get pageTop(){return scrollY},addEventListener:(...a)=>et.addEventListener(...a),removeEventListener:(...a)=>et.removeEventListener(...a)};
 Object.defineProperty(window,'visualViewport',{value:vv,configurable:true}); window.__kb=h=>{ kb=h; et.dispatchEvent(new Event('resize')); }; }"""
B=Base(); KBH=300
CAS=[('téléphone, Bibliothèque seule','bibliotheque/?seul=p:P1',None),
     ('téléphone, Bibliothèque ouverte sur l’accueil','tests/outils/accueil.html?u=../../bibliotheque/%3Fseul%3Dp:P1',None),
     ('téléphone, fiche de l’Établi ouverte sur l’accueil','tests/outils/accueil.html?u=fiche.html','mid'),
     ('téléphone, fiche de l’Établi seule','tests/outils/fiche.html','mid')]
with sync_playwright() as p:
    b=p.chromium.launch()
    for nom,url,mid in CAS:
        c=b.new_context(viewport={'width':390,'height':800},has_touch=True,is_mobile=True); c.expose_function('srv',B); c.add_init_script("window.__UID='chloe';"+FAKE+KB); c.route('**/commun/supabase.js',lambda r:r.fulfill(body='',content_type='text/javascript'))
        pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:150])); pg.goto('http://localhost:8765/'+url); pg.wait_for_timeout(2200)
        f=[x for x in pg.frames if '/bibliotheque/' in x.url.split('?')[0]][0]
        f.evaluate("()=>{ HIST.rejeu=true; if(!Object.values(N).some(n=>n.p==='p:P1')) for(let i=1;i<=40;i++) nouvelle('p:P1',i,'Ligne '+i); HIST.rejeu=false; render(); }"); pg.wait_for_timeout(400)
        f.evaluate("()=>{ const t=[...document.querySelectorAll('textarea.ti')].pop(); t.focus(); }"); pg.evaluate("__kb(%d)"%KBH); pg.wait_for_timeout(1100)
        r=pg.evaluate("""()=>{ const fr=x=>{ let y=0,w=x.ownerDocument.defaultView; while(w!==window){ y+=w.frameElement.getBoundingClientRect().top; w=w.parent; } return y; };
          let d=document, bar=null; const find=doc=>{ const e=doc.querySelector('#outils'); if(e&&!e.hidden) bar=e; doc.querySelectorAll('iframe').forEach(i=>{ try{ find(i.contentDocument); }catch(e){} }); }; find(document);
          const fb=[...document.querySelectorAll('iframe')].map(i=>i.contentDocument); let ta=null; const ft=doc=>{ if(doc.activeElement&&doc.activeElement.tagName==='TEXTAREA') ta=doc.activeElement; else doc.querySelectorAll('iframe').forEach(i=>{ try{ ft(i.contentDocument); }catch(e){} }); }; ft(document);
          const br=bar.getBoundingClientRect(), tr=ta.getBoundingClientRect(); return {barDansHaut:bar.ownerDocument===document, barBas:Math.round(br.bottom), clavierHaut:innerHeight-%d, barHaut:Math.round(br.top), ligneBas:Math.round(fr(ta)+tr.bottom)}; }"""%KBH)
        ok=r['barDansHaut'] and abs(r['barBas']-r['clavierHaut'])<=1 and r['ligneBas']<=r['barHaut']
        # un bouton de la barre (✓ fait) agit sur la ligne et le focus reste
        pg.evaluate("""()=>{ const find=doc=>doc.querySelector('#outils')||[...doc.querySelectorAll('iframe')].map(i=>{try{return find(i.contentDocument)}catch(e){return null}}).find(Boolean); window.__bar=find(document); }""")
        box=pg.evaluate("(()=>{const r=__bar.querySelector('[data-tool=done]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
        pg.touchscreen.tap(box[0],box[1]); pg.wait_for_timeout(300)
        fait=f.evaluate("(()=>{ const t=document.activeElement; return [t&&t.tagName, !!(t&&t.dataset.id&&N[t.dataset.id].x)]; })()")
        print(('OK ' if ok and fait==['TEXTAREA',True] else 'ÉCHEC ')+nom, r, '✓ fait:',fait, errs or '')
        pg.screenshot(path='/tmp/outils-'+str(CAS.index((nom,url,mid)))+'.png'); c.close()
