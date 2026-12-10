# Lignes à deux dans la Bibliothèque : deux comptes (nico, chloe) sur une base simulée qui suit supabase/partage.sql.
# Lancer « python3 -m http.server 8765 » à la racine du dépôt, puis ce fichier.
import sys, json; import os; D=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,D)
from base import Base
from playwright.sync_api import sync_playwright
B=Base(); FAKE=open(os.path.join(D,'fake.js')).read(); LOG=[]
def srv(qj):
    q=json.loads(qj); LOG.append(q); return B(qj)
B.t['biblio_rows']={('chloe','s:profil'):{'user_id':'chloe','key':'s:profil','data':{'style':'neutre'},'deleted':False,'commun':False,'updated_at':'2026-12-01T00:00:00Z'}}
URL='http://localhost:8765/bibliotheque/'
def ctx(br,uid):
    c=br.new_context(viewport={'width':420,'height':800}); c.expose_function('srv',srv)
    c.add_init_script("window.__UID='%s';"%uid+FAKE); c.route('**/commun/supabase.js',lambda r:r.fulfill(body='',content_type='text/javascript')); return c
def ouvrir(c,nom):
    pg=c.new_page(); pg.on('pageerror',lambda e: print(nom,'ERREUR',str(e)[:160])); pg.goto(URL); pg.wait_for_timeout(1800); return pg
def ecrire(pg,js): pg.evaluate("async ()=>{ "+js+"; await push(); }"); pg.wait_for_timeout(500)
def vu(pg): return pg.evaluate("()=>({dossiers:dossiers().map(d=>d.nom), notes:Object.values(N).filter(n=>n.t).map(n=>n.t).sort(), texte:document.body.innerText.includes('TMNOÜS')})")
def qs(uid): return [q for q in LOG if q.get('me')==uid]
with sync_playwright() as p:
    br=p.chromium.launch(); C=ctx(br,'chloe'); Nc=ctx(br,'nico')
    # Chloé avant : une note privée
    c=ouvrir(C,'chloe'); ecrire(c,"nouvelle('arbre',ordreFin('arbre'),'Secret de Chloé')")
    print('1 Chloé avant :', vu(c))
    # Nicolas prépare
    n=ouvrir(Nc,'nico'); n.wait_for_timeout(800)
    ecrire(n,"nouvelle(TMN,ordreFin(TMN),'Idées week-end'); nouvelle('arbre',ordreFin('arbre'),'Privé de Nicolas')")
    print('2 Nicolas :', vu(n))
    for (u,k),r in sorted(B.lignes().items()): print('   serveur',u,k,'commun' if r.get('commun') else '-', 'zk=c' if (r['data'] or {}).get('zk')=='c' else ('z' if (r['data'] or {}).get('z') else 'clair'))
    # Chloé toujours avant l'ouverture
    c.close(); LOG.clear(); c=ouvrir(C,'chloe'); ecrire(c,"nouvelle('arbre',ordreFin('arbre'),'Encore à moi')")
    cq=qs('chloe'); print('3 Chloé avant (rechargée) :', vu(c))
    print('   requêtes de Chloé : selects=',sorted({json.dumps([f for f in q.get('filters',[])]) for q in cq if q['op']=='select'})[:3], '| upserts avec "commun" :', any('commun' in r for q in cq if q['op']=='upsert' for r in q['rows']), '| user_id≠chloe :', any(r['user_id']!='chloe' for q in cq if q['op']=='upsert' for r in q['rows']))
    # Ouverture
    B.ouvert=True; c.close(); c=ouvrir(C,'chloe'); c.wait_for_timeout(800)
    print('4 Chloé après :', vu(c))
    ecrire(c,"const t=Object.values(N).find(x=>x.t==='Idées week-end'); t.t='Idées week-end (Chloé a modifié)'; ecrireN(t); nouvelle(TMN,ordreFin(TMN),'Note de Chloé pour nous')")
    for (u,k),r in sorted(B.lignes().items()):
        if r.get('commun'): print('   commun',u,k,'zk=c' if (r['data'] or {}).get('zk')=='c' else 'AUTRE')
    # sortir la note de Nicolas du dossier : refusé
    c.evaluate("()=>{ const t=Object.values(N).find(x=>x.t&&x.t.startsWith('Idées week-end')); t.p='arbre'; ecrireN(t); }"); c.wait_for_timeout(300)
    print('5 sortie refusée :', c.evaluate("Object.values(N).find(x=>x.t&&x.t.startsWith('Idées week-end')).p"))
    n.close(); n=ouvrir(Nc,'nico'); n.wait_for_timeout(800)
    print('6 Nicolas après :', vu(n))
    priv=B.lignes('chloe'); print('   notes privées de Chloé sur le serveur, lisibles ?', [ (k, (r['data'] or {}).get('t')) for (u,k),r in priv.items() if k.startswith('n:') and not r.get('commun')])
    br.close()
