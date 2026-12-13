# Photos dans les notes (13.12) : deux comptes, base et dossier « biblio-photos » simulés (règles de supabase/photos.sql).
# Lancer « python3 -m http.server 8765 » à la racine du dépôt, puis ce fichier avec le chemin d'une image : t_photos.py /tmp/photo.jpg
import sys, json, os, base64; D=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,D)
from base import Base
from playwright.sync_api import sync_playwright
IMG=sys.argv[1] if len(sys.argv)>1 else '/tmp/photo.jpg'
B=Base(); FAKE=open(os.path.join(D,'fake.js')).read()
B.t['biblio_rows']={('chloe','s:profil'):{'user_id':'chloe','key':'s:profil','data':{'style':'neutre'},'deleted':False,'commun':False,'updated_at':'2026-12-01T00:00:00Z'}}
URL='http://localhost:8765/bibliotheque/'
def ctx(br,uid,w=1100):
    c=br.new_context(viewport={'width':w,'height':800}); c.expose_function('srv',B)
    c.add_init_script("window.__UID='%s';"%uid+FAKE); c.route('**/commun/supabase.js',lambda r:r.fulfill(body='',content_type='text/javascript')); return c
ERR=[]
def ouvrir(c,nom,q=''):
    pg=c.new_page(); pg.on('pageerror',lambda e: ERR.append(nom+' '+str(e)[:200])); pg.goto(URL+q); pg.wait_for_timeout(1800); return pg
def fichiers(): return {p:base64.b64decode(b)[:4] for p,b in B.st.items()}
def photoDe(pg,cond): return pg.evaluate("c=>{ const n=Object.values(N).find(x=>x.ph&&eval(c)); return n?n.ph:null; }",cond)
def visible(pg,cond):
    return pg.evaluate("""async c=>{ const n=Object.values(N).find(x=>x.ph&&eval(c)); if(!n) return 'pas de ligne'; PH.mem.clear(); PH.urls.clear(); try{ await caches.delete(phCache()); }catch(e){}
      const b=await phBlob(n.ph); if(!b) return 'illisible'; const bm=await createImageBitmap(b); return bm.width+'x'+bm.height; }""",cond)
def ajouter(pg,parent,texte):
    pg.evaluate("([p,t])=>{ const n=nouvelle(p,ordreFin(p),t); render(); }",[parent,texte]); pg.wait_for_timeout(200)
    pg.locator('textarea.ti').filter(has_text=texte).first.click() if False else pg.evaluate("t=>{ const n=Object.values(N).find(x=>x.t===t); document.querySelector(`textarea[data-id=\"${n.id}\"]`).focus(); }",texte)
    pg.wait_for_timeout(200)
    with pg.expect_file_chooser() as fc: pg.locator('#outils [data-tool=photo]').click()
    fc.value.set_files(IMG); pg.wait_for_timeout(1500)
    pg.evaluate("async()=>{ await push(); await envoyerPhotos(); }"); pg.wait_for_timeout(500)
with sync_playwright() as p:
    br=p.chromium.launch(); C=ctx(br,'chloe'); Nc=ctx(br,'nico')
    # 1. Nicolas : une photo dans une note privée (sous la ligne « Vacances »), partage pas encore ouvert
    n=ouvrir(Nc,'nico'); n.wait_for_timeout(600); ajouter(n,'arbre','Vacances')
    ph=photoDe(n,"true"); print('1 ligne photo :', {k:ph[k] for k in ('w','h','type','k','path')}, '| taille', ph['taille'])
    print('  fichiers :', fichiers(), '(RIFF = webp en clair : ne doit pas apparaître)')
    print('  affichée dans l’éditeur :', n.evaluate("(()=>{ const i=document.querySelector('.phv img'); return !!(i&&i.src&&i.naturalWidth); })()"))
    print('  relue sans cache (autre appareil) :', visible(n,"true"))
    n.screenshot(path='/tmp/ph1.png')
    # 2. Chloé (Neutre, avant l'ouverture) : sa photo privée
    c=ouvrir(C,'chloe'); c.wait_for_timeout(600); ajouter(c,'arbre','Mon chat')
    print('2 Chloé avant :', photoDe(c,"true")['path'], '| fichiers', sorted(B.st))
    # 3. ouverture du partage ; Nicolas met sa note dans TMNOÜS → photo re-masquée avec la clé commune
    B.ouvert=True; n.close(); n=ouvrir(Nc,'nico'); n.wait_for_timeout(800)
    n.evaluate("async()=>{ const v=Object.values(N).find(x=>x.ph&&x.ph.o==='nico'); v.p=TMN; v.o=ordreFin(TMN); ecrireN(v); await push(); }"); n.wait_for_timeout(400)
    n.evaluate("async()=>{ aCommun(); await push(); await envoyerPhotos(); await push(); }"); n.wait_for_timeout(500)
    print('3 après entrée dans TMNOÜS :', {k:photoDe(n,"true")[k] for k in ('k','path')}, '| fichiers', sorted(B.st))
    c.close(); c=ouvrir(C,'chloe'); c.wait_for_timeout(1500); c.evaluate("async()=>{ await pull(true); }"); c.wait_for_timeout(500)
    print('  Chloé voit la photo de Nicolas :', visible(c,"x.ph.o==='nico'"))
    # 4. Chloé : photo dans TMNOÜS → chloe/c/ ; Nicolas la voit. Sa photo privée reste illisible pour lui.
    ajouter(c,'tmnous','Pour nous deux')
    print('4 photo commune de Chloé :', {k:photoDe(c,"x.ph.o==='chloe'&&x.p==='tmnous'")[k] for k in ('k','path')})
    n.evaluate("async()=>{ await pull(true); }"); n.wait_for_timeout(600)
    print('  Nicolas voit la photo commune de Chloé :', visible(n,"x.ph.o==='chloe'"))
    priv=[p_ for p_ in B.st if p_.startswith('chloe/') and '/c/' not in p_][0]
    print('  Nicolas télécharge la photo privée de Chloé :', B.storage('nico',{'act':'down','path':priv})['error'])
    print('  Nicolas voit la ligne privée de Chloé :', n.evaluate("Object.values(N).some(x=>x.t==='Mon chat')"))
    # 5. Nicolas ressort sa note de TMNOÜS → photo re-masquée avec sa clé, dans son dossier privé
    n.evaluate("async()=>{ const v=Object.values(N).find(x=>x.ph&&x.ph.o==='nico'); v.p='arbre'; v.o=ordreFin('arbre'); ecrireN(v); await push(); aCommun(); await push(); await envoyerPhotos(); await push(); }"); n.wait_for_timeout(500)
    print('5 après sortie :', {k:photoDe(n,"x.ph.o==='nico'")[k] for k in ('k','path')})
    # 6. effacer : fichier gardé 10 min (↶), puis effacé
    n.evaluate("async()=>{ const l=Object.values(N).find(x=>x.ph&&x.ph.o==='nico'); couper(); supprimer(l); couper(); render(); await push(); await envoyerPhotos(); }"); n.wait_for_timeout(300)
    av=sorted(B.st); n.evaluate("async()=>{ phListe(phListe().map(x=>Object.assign(x,{le:0}))); await envoyerPhotos(); }"); n.wait_for_timeout(300)
    print('6 fichiers de Nicolas avant / après 10 min :', [x for x in av if x.startswith('nico')], [x for x in B.st if x.startswith('nico')])
    print('  place affichée chez Chloé :', c.evaluate("phPlace()"))
    # 7. dossier pas encore créé (photos.sql pas lancé)
    B.photos=False; ajouter(n,'arbre','Sans dossier'); print('7 sans photos.sql :', n.evaluate("PH.err"), '| ligne gardée :', n.evaluate("Object.values(N).some(x=>x.ph&&!x.ph.path)"))
    print('erreurs :', ERR or 'aucune'); br.close()
