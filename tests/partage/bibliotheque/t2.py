import sys, json; import os; D=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,D)
from base import Base
from playwright.sync_api import sync_playwright
FAKE=open(os.path.join(D,'fake.js')).read(); URL='http://localhost:8765/bibliotheque/'
def run(B, steps):
    with sync_playwright() as p:
        br=p.chromium.launch(); cs={}
        def ctx(uid):
            if uid in cs: return cs[uid]
            c=br.new_context(); c.expose_function('srv',B); c.add_init_script("window.__UID='%s';"%uid+FAKE); c.route('**/commun/supabase.js',lambda r:r.fulfill(body='',content_type='text/javascript')); cs[uid]=c; return c
        def ouvrir(uid):
            pg=ctx(uid).new_page(); pg.on('pageerror',lambda e: print(uid,'ERREUR',str(e)[:160])); pg.goto(URL); pg.wait_for_timeout(2000); return pg
        steps(ouvrir, B); br.close()
# a) SQL pas lancé : Nicolas marche comme avant
B=Base(); B.sql=False
def a(o,B):
    n=o('nico'); n.evaluate("async()=>{ nouvelle('arbre',1,'Note'); await push(); }"); n.wait_for_timeout(400)
    print('a) PART', n.evaluate("PART"), '| erreur synchro :', n.evaluate("syncErr")or'aucune', '| dossiers', n.evaluate("dossiers().map(d=>d.nom)"), '| serveur', [k for (u,k) in B.lignes()])
run(B,a)
# b) refermer : Chloé ne voit plus rien de commun
B=Base(); B.ouvert=True
def b(o,B):
    n=o('nico'); n.evaluate("async()=>{ nouvelle(TMN,1,'Commun'); await push(); }"); n.wait_for_timeout(500)
    c=o('chloe'); print('b) ouvert, Chloé voit', c.evaluate("Object.values(N).map(n=>n.t)")); c.close()
    B.ouvert=False; c=o('chloe'); print('   refermé, Chloé voit', c.evaluate("Object.values(N).map(n=>n.t)"), '| PART', c.evaluate("PART"), '| dossiers', c.evaluate("dossiers().map(d=>d.nom)"))
run(B,b)
