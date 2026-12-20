"""Tests de l'album à deux (album/, commun/album.js, accueil, Réglages), avec un faux Supabase et un faux stockage S3 local
qui répond comme Infomaniak (PUT, GET avec « Range » → 206, CORS).

Lancer depuis la racine du dépôt :  python3 tests/album/t_album.py      Captures dans tests/captures/album-*.png
Scénarios : la personne qui prépare l'album (avant la date) ; l'autre personne avant la date (compte Neutre : rien nulle
part, le reste de Locus comme avant) ; l'autre personne après la date ; la copie sur l'ordinateur (dossier OPFS)."""
import json, os, sys, re, threading, http.server, socketserver, subprocess, time
from urllib.parse import urlparse, parse_qsl, unquote
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'etabli'))
import mock
from playwright.sync_api import sync_playwright

ROOT = mock.ROOT
CAPT = os.path.join(ROOT, 'tests', 'captures'); os.makedirs(CAPT, exist_ok=True)
S3PORT = 8766
UID = mock.UID
AUTRE = '99999999-8888-7777-6666-555555555555'
OK = True


def verif(nom, cond, detail=''):
    global OK
    print(('OK    ' if cond else 'ÉCHEC ') + nom + ('' if cond else '  ' + str(detail)))
    OK = OK and bool(cond)


# ---------- médias d'essai ----------
def medias():
    from PIL import Image, ImageDraw
    os.makedirs('/tmp/album-t', exist_ok=True)
    im = Image.new('RGB', (3000, 2000), (230, 140, 90)); ImageDraw.Draw(im).ellipse((900, 500, 2100, 1500), fill=(250, 220, 120))
    im.save('/tmp/album-t/plage.jpg', quality=90)
    if not os.path.exists('/tmp/album-t/clip.mp4'):
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-t', '8',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '/tmp/album-t/clip.mp4'], check=True)


# ---------- faux S3 ----------
S3 = {'obj': {}, 'log': []}


class S3H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def cors(self):
        o = self.headers.get('Origin')
        if o: self.send_header('Access-Control-Allow-Origin', o); self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Expose-Headers', 'ETag, Content-Length, Content-Range, Accept-Ranges, Content-Type')

    def cle(self):
        return unquote(urlparse(self.path).path).split('/souvenirs/', 1)[-1]

    def do_OPTIONS(self):
        S3['log'].append(('OPTIONS', self.cle(), None, None))
        self.send_response(200); self.cors()
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, PUT')
        self.send_header('Access-Control-Allow-Headers', self.headers.get('Access-Control-Request-Headers', '*'))
        self.send_header('Content-Length', '0'); self.end_headers()

    def do_PUT(self):
        n = int(self.headers.get('Content-Length', '0')); b = self.rfile.read(n)
        S3['obj'][self.cle()] = (b, self.headers.get('Content-Type', 'application/octet-stream'))
        S3['log'].append(('PUT', self.cle(), len(b), None))
        self.send_response(200); self.cors(); self.send_header('ETag', '"x"'); self.send_header('Content-Length', '0'); self.end_headers()

    def do_GET(self, tete=False):
        o = S3['obj'].get(self.cle())
        if not o:
            S3['log'].append(('GET', self.cle(), 404, None)); self.send_response(404); self.cors(); self.send_header('Content-Length', '0'); self.end_headers(); return
        b, t = o; rg = self.headers.get('Range'); m = re.match(r'bytes=(\d+)-(\d*)', rg or '')
        if m:
            a = int(m.group(1)); z = int(m.group(2)) if m.group(2) else len(b) - 1; z = min(z, len(b) - 1); part = b[a:z + 1]
            S3['log'].append(('GET', self.cle(), 206, rg))
            self.send_response(206); self.cors(); self.send_header('Content-Type', t); self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, z, len(b))); self.send_header('Content-Length', str(len(part))); self.end_headers()
            if not tete: self.wfile.write(part)
        else:
            S3['log'].append(('GET', self.cle(), 200, None))
            self.send_response(200); self.cors(); self.send_header('Content-Type', t); self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Length', str(len(b))); self.end_headers()
            if not tete: self.wfile.write(b)

    def do_HEAD(self): self.do_GET(True)


def s3():
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', S3PORT), S3H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# ---------- faux Supabase (album) ----------
class Album:
    def __init__(self, droit):
        self.part = None; self.communs = {'locus_evenements': [], 'rows': [], 'biblio_rows': []}
        self.auto = False; self.rate_vu = 0; self.req_communes = []; self.part_chloe = None
        self.droit = droit; self.rows = {}; self.vus = []; self.conf_installe = droit is not None and not (droit or {}).get('libre')

    def peut(self):
        d = self.droit
        return bool(d and d.get('moi') and (d.get('proprio') or d.get('ouvert')))

    def handle(self, base):
        def h(route):
            req = route.request; u = urlparse(req.url); p = u.path
            if p.startswith('/rest/v1/album_') or p.startswith('/functions/v1/album') or p.startswith('/rest/v1/rpc/album_'):
                self.vus.append((req.method, p))
            if p == '/rest/v1/rpc/album_droit':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.droit if (self.droit is None or self.droit.get('libre') or self.peut()) else None))
            if p == '/rest/v1/rpc/partage_avec_album':
                self.part = dict(self.part or {}, moi=UID, proprio=True, partage=None, ouvert=False, auto=True)
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.part))
            # écritures : la ligne s:album-vu (ouvre le partage « avec l'album » de l'autre personne) et les lignes communes
            if req.method == 'POST' and p[len('/rest/v1/'):] in self.communs:
                corps = req.post_data_json; L = corps if isinstance(corps, list) else [corps]; t = p[len('/rest/v1/'):]
                if t == 'biblio_rows' and any(r.get('key') == 's:album-vu' for r in L):
                    if self.rate_vu:
                        self.rate_vu -= 1; return route.fulfill(status=503, content_type='application/json', body='{"message":"hors ligne"}')
                    if self.auto and self.part_chloe: self.part = self.part_chloe
                comm = [r for r in L if r.get('commun')]
                if comm:
                    for r in comm:
                        self.communs[t] = [x for x in self.communs[t] if not (x.get('key', x.get('id')) == r.get('key', r.get('id')) and x.get('user_id') == r.get('user_id'))] + [dict(r, user_id=r.get('user_id') or UID, deleted=bool(r.get('deleted')))]
                    return route.fulfill(status=201, content_type='application/json', body=json.dumps(comm))
            if req.method == 'GET' and ('commun', 'eq.true') in parse_qsl(u.query):
                self.req_communes.append(p)
            if p == '/rest/v1/rpc/partage_droit':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.part))
            if p == '/rest/v1/rpc/partage_ouvrir':
                q = req.post_data_json['p_quand']; ouvert = bool(q) and q < time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime())
                self.part = dict(self.part or {}, moi=UID, proprio=True, partage=q, ouvert=ouvert)
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.part))
            # le calendrier lit locus_evenements sans filtre « commun » : la RLS lui rend aussi les lignes communes
            if req.method == 'GET' and p == '/rest/v1/locus_evenements' and ('commun', 'eq.true') not in parse_qsl(u.query) and self.part:
                L = [dict(r, commun=True, type=r.get('type', 'rdv')) for r in self.communs['locus_evenements'] if not r.get('deleted')]
                if 'vnd.pgrst.object' in req.headers.get('accept', ''): L = L[0] if L else None
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(L))
            if req.method == 'GET' and p[len('/rest/v1/'):] in self.communs and ('commun', 'eq.true') in parse_qsl(u.query):
                ok = self.part and (self.part.get('ouvert') or self.part.get('proprio'))
                L = [r for r in self.communs[p[len('/rest/v1/'):]] if not r.get('deleted')] if ok else []
                f = dict(parse_qsl(u.query)).get('key', '')
                if f.startswith('like.'): L = [r for r in L if r.get('key', '').startswith(f[5:].rstrip('%'))]
                elif f.startswith('eq.'): L = [r for r in L if r.get('key') == f[3:]]
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(L))
            if p == '/rest/v1/rpc/orga_espace':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'base': 9000000, 'tables': {'rows': 100000, 'album_rows': 50000, 'album_conf': 8000}, 'fichiers': {}, 'nb_fichiers': 0, 'le': '2026-12-10T10:00:00Z'}))
            if p == '/rest/v1/rpc/album_installer':
                self.droit = {'moi': UID, 'proprio': True, 'ouvert': False, 'ouverture': '2026-12-14T23:00:00+00:00', 'noms': {UID: 'Nicolas', AUTRE: 'Chloé'}, 'autre': AUTRE, 'membre': True}
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(dict(self.droit, adresses=['ni•••@exemple.ch', 'ch•••@exemple.ch'])))
            if p == '/rest/v1/rpc/album_ouverture':
                q = req.post_data_json; self.droit = dict(self.droit, ouverture=q['p_quand'])
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.droit))
            if p == '/rest/v1/album_rows':
                if not self.peut():  # comme la RLS : rien
                    return route.fulfill(status=200 if req.method == 'GET' else 403, content_type='application/json', body='[]' if req.method == 'GET' else '{"message":"new row violates row-level security policy"}')
                if req.method == 'GET':
                    L = sorted(self.rows.values(), key=lambda r: r.get('jour') or '', reverse=True)
                    if ('deleted', 'eq.false') in parse_qsl(u.query): L = [r for r in L if not r['deleted']]
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps(L))
                if req.method == 'POST':
                    r = req.post_data_json; old = self.rows.get(r['id'], {})
                    n = dict({'auteur': UID, 'cree': '2026-12-10T10:00:00Z'}, **old); n.update(r); n['updated_at'] = time.strftime('%Y-%m-%dT%H:%M:%S.') + str(time.time()).split('.')[1][:6] + 'Z'
                    self.rows[r['id']] = n
                    return route.fulfill(status=201, content_type='application/json', body=json.dumps(n if 'vnd.pgrst.object' in req.headers.get('accept', '') else [n]))
                if req.method == 'PATCH':
                    i = dict(parse_qsl(u.query)).get('id', '')[3:]; self.rows[i].update(req.post_data_json)
                    return route.fulfill(status=204, body='')
            if p == '/functions/v1/album':
                if req.method == 'OPTIONS': return route.fulfill(status=200, body='ok')
                if not self.peut(): return route.fulfill(status=403, content_type='application/json', body='{"erreur":"pas permis"}')
                b = req.post_data_json
                if b['action'] in ('liens', 'envoi'):
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps({'liens': {k: 'http://localhost:%d/souvenirs/%s?X-Amz-Signature=faux' % (S3PORT, k) for k in b['cles']}, 'expire': int(time.time() * 1000) + 3600000}))
                if b['action'] == 'place':
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps({'octets': sum(len(v[0]) for v in S3['obj'].values()), 'fichiers': len(S3['obj'])}))
                if b['action'] in ('cors', 'cors-voir'):
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'statut': 200, 'regle': '<AllowedOrigin>https://gottonic.github.io</AllowedOrigin>'}))
            return base.handle(route)
        return h


def base_locus():
    b = mock.Base()
    b.put('rows', 'p:p1', {'id': 'p1', 'name': 'Grenier', 'emoji': '🏠', 'color': '#C2452D', 'tasks': []})
    b.put('biblio_rows', 'n:v1', {'id': 'v1', 'p': 'vide', 'o': 1, 't': 'Une idée'})
    return b


def page(ctx, url, erreurs):
    pg = ctx.new_page(); pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.goto(url); return pg


def ouvrir_ctx(pw, al, profil, local=None, mobile=True):
    global al_base
    b = base_locus(); al_base = b
    br, ctx = mock.contexte(pw, b, profil=profil, mobile=mobile, local=local)
    ctx.unroute(mock.SB + '/**'); ctx.route(mock.SB + '/**', al.handle(b))
    return br, ctx


def main():
    medias(); srv = mock.serve(); s3srv = s3(); URL = 'http://localhost:%d/' % mock.PORT
    NIC_DROIT = {'moi': UID, 'proprio': True, 'ouvert': False, 'ouverture': '2026-12-14T23:00:00+00:00', 'noms': {UID: 'Nicolas', AUTRE: 'Chloé'}, 'autre': AUTRE, 'membre': True}
    with sync_playwright() as pw:
        # ===== 0. Avant la préparation : la page propose de préparer, l'accueil ne montre rien =====
        al = Album({'libre': True}); err = []
        br, ctx = ouvrir_ctx(pw, al, {'style': 'village'})
        pg = page(ctx, URL, err); pg.wait_for_selector('.apps'); pg.wait_for_timeout(600)
        verif('0. accueil sans album préparé : pas de tuile', 'album/' not in pg.inner_html('#main'))
        pg.goto(URL + 'album/'); pg.wait_for_selector('[data-act="preparer"]')
        pg.click('[data-act="preparer"]'); pg.wait_for_selector('.bandeau')
        verif('0. préparer : bandeau « s’ouvre pour Chloé le 15.12 »', 'Chloé' in pg.inner_text('.bandeau') and '15.12' in pg.inner_text('.bandeau'), pg.inner_text('.bandeau'))
        verif('0. pas d’erreur JS', not err, err); br.close()

        # ===== 1. Nicolas, avant la date =====
        al = Album(dict(NIC_DROIT)); err = []
        br, ctx = ouvrir_ctx(pw, al, {'style': 'village'})
        pg = page(ctx, URL, err); pg.wait_for_selector('.apps'); pg.wait_for_timeout(800)
        pg.goto(URL); pg.wait_for_selector('.apps'); pg.wait_for_timeout(500)
        tuile = pg.query_selector('.carre[data-lieu="album"]')
        verif('1. accueil de Nicolas : tuile TMNOÜS', tuile is not None)
        verif('1. tuile : « s’ouvre pour Chloé le 15.12 »', tuile and 's’ouvre pour Chloé le 15.12' in tuile.inner_text(), tuile and tuile.inner_text())
        pg.screenshot(path=os.path.join(CAPT, 'album-1-accueil-nicolas.png'))
        pg.click('.carre[data-lieu="album"] a'); pg.wait_for_url('**/album/'); pg.wait_for_selector('.vide')
        verif('1. vitrine vide : bouton d’ajout', pg.is_visible('.vide [data-act="ajouter"]') and pg.is_visible('#fab'))
        pg.screenshot(path=os.path.join(CAPT, 'album-2-vide.png'))
        with pg.expect_file_chooser() as fc: pg.click('#fab')
        fc.value.set_files(['/tmp/album-t/plage.jpg', '/tmp/album-t/clip.mp4'])
        pg.wait_for_function("document.querySelectorAll('#f-prevs .prev img').length===2", timeout=20000)
        # brouillon : une sélection de texte qui finit hors de la feuille ne la ferme pas ; fermer puis rouvrir garde tout
        pg.fill('#f-titre', 'Lac de'); b = pg.query_selector('#f-titre').bounding_box()
        pg.mouse.move(b['x'] + 5, b['y'] + 10); pg.mouse.down(); pg.mouse.move(b['x'] + 5, 5, steps=5); pg.mouse.up(); pg.wait_for_timeout(200)
        verif('1. sélection glissée hors de la feuille : elle reste ouverte', pg.query_selector('.feuille') is not None)
        pg.click('.feuille .actions [data-act="fermer"]'); pg.wait_for_timeout(200); pg.click('#fab'); pg.wait_for_selector('#f-titre')
        verif('1. brouillon : titre et fichiers gardés après fermeture', pg.input_value('#f-titre') == 'Lac de' and pg.evaluate("document.querySelectorAll('#f-prevs .prev').length") == 2)
        pg.reload(); pg.wait_for_selector('#fab'); pg.click('#fab'); pg.wait_for_selector('#f-titre'); pg.wait_for_timeout(300)
        verif('1. brouillon : titre gardé après rechargement', pg.input_value('#f-titre') == 'Lac de', pg.input_value('#f-titre'))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        with pg.expect_file_chooser() as fc: pg.click('#fab'); pg.click('[data-act="choisir"]')
        fc.value.set_files(['/tmp/album-t/plage.jpg', '/tmp/album-t/clip.mp4'])
        pg.wait_for_function("document.querySelectorAll('#f-prevs .prev img').length===2", timeout=20000)
        pg.fill('#f-titre', 'Lac de Joux'); pg.fill('#f-lieu', 'Le Pont'); pg.fill('#f-jour', '2026-08-02'); pg.fill('#f-mot', 'Le premier bain de l’été.')
        pg.screenshot(path=os.path.join(CAPT, 'album-3-ajout.png'))
        pg.click('#f-ok'); pg.wait_for_selector('.vg', timeout=20000)
        puts = [x for x in S3['log'] if x[0] == 'PUT']
        verif('1. envoi : 4 fichiers chez « Infomaniak » (2 + 2 vignettes)', len(puts) == 4, puts)
        r = list(al.rows.values())[0]
        photo = next(f for f in r['fichiers'] if f['type'] == 'photo'); vid = next(f for f in r['fichiers'] if f['type'] == 'video')
        verif('1. photo réduite à 2000 px', photo['w'] == 2000 and photo['h'] == 1333, (photo['w'], photo['h']))
        verif('1. photo envoyée en JPEG plus léger', S3['obj'][photo['cle']][1] == 'image/jpeg' and len(S3['obj'][photo['cle']][0]) < 400000)
        verif('1. vidéo envoyée telle quelle', S3['obj'][vid['cle']][0] == open('/tmp/album-t/clip.mp4', 'rb').read() and vid['duree'] == 8, vid)
        verif('1. vignette de la vidéo', vid['vignette'] and vid['vignette'] in S3['obj'])
        verif('1. brouillon effacé une fois enregistré', pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('album-brouillon')).length") == 0)
        verif('1. fiche : titre, lieu, date, mot, vignette', r['titre'] == 'Lac de Joux' and r['lieu'] == 'Le Pont' and r['jour'] == '2026-08-02' and r['mot'] and r['vignette'])
        pg.wait_for_function("document.querySelector('.vg img') && document.querySelector('.vg img').naturalWidth>0", timeout=10000)
        verif('1. grille : vignette affichée, pastille « août 2026 »', pg.inner_text('.vg .quand') == 'août 2026', pg.inner_text('.vg .quand'))
        pg.wait_for_function("[...document.querySelectorAll('.vg.grand img')].every(i=>i.naturalWidth>0)")
        verif('1. grand carré : la photo en pleine taille (2000 px), pas la vignette', pg.evaluate("Math.max(...[...document.querySelectorAll('.vg.grand img')].map(i=>i.naturalWidth))") == 2000)
        verif('1. aperçu de 2 fichiers : deux images côte à côte', pg.evaluate("document.querySelectorAll('.vg .cadre.m2 img').length") == 2)
        pg.wait_for_timeout(500); pg.screenshot(path=os.path.join(CAPT, 'album-4-grille.png'))
        # visionneuse
        pg.click('.vg'); pg.wait_for_function("document.querySelector('.diapo img') && document.querySelector('.diapo img').naturalWidth>0", timeout=10000)
        verif('1. visionneuse : photo en grand, « Ajouté par Nicolas »', 'Ajouté par Nicolas' in pg.text_content('.visio'))
        pg.screenshot(path=os.path.join(CAPT, 'album-5-visio-photo.png'))
        pg.evaluate("document.getElementById('piste').scrollLeft=document.getElementById('piste').clientWidth")
        pg.wait_for_timeout(400)
        pg.wait_for_function("(()=>{ const v=document.querySelector('.diapo video'); return v && !v.paused && v.currentTime>0.3; })()", timeout=10000)
        verif('1. vidéo : lecture automatique en arrivant dessus', True)
        pg.wait_for_function("(()=>{ const v=document.querySelector('.diapo video'); return v && v.currentTime>1.2; })()", timeout=15000)
        pg.evaluate("(()=>{ const v=document.querySelector('.diapo video'); v.currentTime=6; })()")
        pg.wait_for_function("(()=>{ const v=document.querySelector('.diapo video'); return v && v.currentTime>=6 && !v.seeking; })()", timeout=10000)
        gets = [x for x in S3['log'] if x[0] == 'GET' and x[1] == vid['cle']]
        verif('1. vidéo lue en continu (requêtes Range → 206)', gets and all(x[2] == 206 and x[3] for x in gets), gets)
        verif('1. compteur « 2 / 2 »', pg.inner_text('#v-n') == '2 / 2', pg.inner_text('#v-n'))
        for w, h in ((1400, 820), (400, 860)):
            pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(300)
            dans = pg.evaluate("""(()=>{ const p=document.getElementById('piste').getBoundingClientRect(); return [...document.querySelectorAll('.diapo img,.diapo video')].every(e=>{ const r=e.getBoundingClientRect(), d=e.closest('.diapo').getBoundingClientRect();
              return r.height<=p.height+1 && r.width<=d.width+1 && r.top>=p.top-1 && r.bottom<=p.bottom+1; }); })()""")
            verif('1. visionneuse %dx%d : la photo et la vidéo tiennent dans la fenêtre' % (w, h), dans)
            if w > 1000:
                pg.evaluate("document.getElementById('piste').scrollLeft=0"); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(CAPT, 'album-6b-visio-ordi.png'))
                pg.evaluate("document.getElementById('piste').scrollLeft=document.getElementById('piste').clientWidth"); pg.wait_for_timeout(200)
        pg.screenshot(path=os.path.join(CAPT, 'album-6-visio-video.png'))
        # modifier
        avant = next(f for f in list(al.rows.values())[0]['fichiers'] if f['type'] == 'video')['vignette']
        pg.click('[data-act="modifier"]'); pg.wait_for_selector('#f-titre'); pg.fill('#f-titre', 'Lac de Joux, été')
        pg.click('[data-couv]'); pg.wait_for_function("document.querySelectorAll('#f-couv [data-couv-j] img').length===5", timeout=20000)
        pg.screenshot(path=os.path.join(CAPT, 'album-14-couverture.png'))
        pg.click('[data-couv-j="4"]')
        # changer l'ordre : la vidéo (2e) glissée avant la photo (1re)
        p0 = pg.query_selector('#f-prevs .prev[data-pos="0"]').bounding_box(); p1 = pg.query_selector('#f-prevs .prev[data-pos="1"]').bounding_box()
        pg.mouse.move(p1['x'] + 30, p1['y'] + 50); pg.mouse.down(); pg.mouse.move(p1['x'] + 10, p1['y'] + 50, steps=3)
        pg.mouse.move(p0['x'] + 40, p0['y'] + 45, steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
        verif('1. ordre : la vidéo passe en premier dans la fenêtre', pg.query_selector('#f-prevs .prev[data-pos="0"] [data-couv]') is not None)
        pg.click('#f-ok')
        pg.wait_for_function("document.querySelector('.vg .t') && document.querySelector('.vg .t').textContent==='Lac de Joux, été'")
        apres = next(f for f in list(al.rows.values())[0]['fichiers'] if f['type'] == 'video')['vignette']
        verif('1. couverture de la vidéo choisie : nouvelle vignette envoyée', apres != avant and apres in S3['obj'] and list(al.rows.values())[0]['vignette'] in S3['obj'], (avant, apres))
        verif('1. ordre enregistré : vidéo puis photo', [f['type'] for f in list(al.rows.values())[0]['fichiers']] == ['video', 'photo'], [f['type'] for f in list(al.rows.values())[0]['fichiers']])
        verif('1. modifier : titre changé, fichiers gardés', list(al.rows.values())[0]['titre'] == 'Lac de Joux, été' and len(list(al.rows.values())[0]['fichiers']) == 2)
        # réglages : CORS, test vidéo
        pg.click('#b-regl'); pg.wait_for_selector('[data-act="r-cors"]'); pg.click('[data-act="r-cors"]'); pg.wait_for_selector('#r-cors-m.ok')
        verif('1. réglages : règle CORS posée', 'Règle en place' in pg.inner_text('#r-cors-m'))
        pg.wait_for_function("!document.getElementById('r-place').textContent.startsWith('…')")
        verif('1. réglages de l’album : place utilisée', re.search(r'Mo · 5 fichier\(s\) · moins d’un centime', pg.inner_text('#r-place')), pg.inner_text('#r-place'))
        with pg.expect_file_chooser() as fc: pg.click('[data-act="r-essai"]')
        fc.value.set_files('/tmp/album-t/clip.mp4')
        pg.wait_for_function("document.getElementById('r-essai-m').innerText.includes('Saut au milieu')", timeout=20000)
        t = pg.inner_text('#r-essai-m')
        verif('1. test vidéo : 206 et saut au milieu', 'réponse 206' in t and 'Saut au milieu de la vidéo : oui' in t, t)
        pg.screenshot(path=os.path.join(CAPT, 'album-7-reglages.png'), full_page=True)
        pg.click('.feuille [data-act="fermer"]')
        # le partage (agenda, notes, projets) : onglets seulement une fois ouvert
        al.part = {'moi': UID, 'proprio': True, 'autre': AUTRE, 'noms': {UID: 'Nicolas', AUTRE: 'Chloé'}, 'partage': None, 'ouvert': False}
        import datetime as _dt
        _j = lambda n: (_dt.date.today() + _dt.timedelta(days=n)).isoformat()
        al.communs['locus_evenements'] = [{'user_id': AUTRE, 'id': 'e1', 'jour': _j(0), 'debut': '19:30:00', 'duree_min': 150, 'titre': 'Souper chez Lou', 'lieu': 'Fribourg', 'deleted': False},
            {'user_id': UID, 'id': 'e2', 'jour': _j(-1), 'jusqu_au': _j(2), 'titre': 'Weekend ensemble', 'deleted': False},
            {'user_id': UID, 'id': 'e3', 'jour': _j(8), 'moment': 'aprem', 'titre': 'Fête Eaux-Vives 27', 'deleted': False},
            {'user_id': UID, 'id': 'e4', 'jour': _j(9), 'titre': 'Brunch avec Sarah', 'deleted': False}]
        al.communs['biblio_rows'] = [{'user_id': UID, 'key': 'n:tmnous', 'data': {'id': 'tmnous', 'p': 'arbre', 'o': 0, 't': 'TMNOÜS', 'dos': 1}, 'deleted': False}, {'user_id': UID, 'key': 'n:a1', 'data': {'id': 'a1', 'p': 'tmnous', 'o': 1, 't': 'Idées de week-ends'}, 'deleted': False},
                                     {'user_id': AUTRE, 'key': 'n:a2', 'data': {'id': 'a2', 'p': 'a1', 'o': 1, 't': 'Gruyère en raquettes'}, 'deleted': False}]
        al.communs['rows'] = [{'user_id': UID, 'key': 'p:c1', 'data': {'id': 'c1', 'name': 'Potager du balcon', 'emoji': '🌱', 'color': '#E59A5C', 'size': 'proj', 'dur': 5, 'imp': 2, 'due': None, 'tags': [], 'weeks': [], 'days': [], 'why': '', 'next': '', 'folder': None, 'nature': 'perso', 'touche': '2026-12-10', 'parent': 'tmnous', 'tasks': [{'t': 'Acheter le bois', 'qui': AUTRE}]}, 'deleted': False}]
        # une note commune masquée avec la clé commune (comme la Bibliothèque : z = iv + texte chiffré de {t, d}, zk 'c')
        import base64
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        k = os.urandom(32); iv = os.urandom(12)
        z = base64.b64encode(iv + AESGCM(k).encrypt(iv, json.dumps({'t': 'Notre liste de films'}).encode(), None)).decode()
        al.communs['biblio_rows'] += [{'user_id': UID, 'key': 'n:a3', 'data': {'id': 'a3', 'p': 'tmnous', 'o': 2, 'z': z, 'zk': 'c'}, 'deleted': False},
                                      {'user_id': UID, 'key': 's:chiffre-commun', 'data': {'v': 2, 'k': base64.b64encode(k).decode()}, 'deleted': False}]
        for x in al.communs['biblio_rows']: al_base.put('biblio_rows', x['key'], x['data'], commun=True)
        for x in al.communs['rows']: al_base.put('rows', x['key'], x['data'], commun=True)  # l'Établi lit rows sans filtre : la RLS lui rend les projets communs
        al_base.put('biblio_rows', 's:chiffre', {'v': 2, 'k': base64.b64encode(os.urandom(32)).decode()})  # la clé personnelle de Nicolas
        pg.reload(); pg.wait_for_selector('.vg'); pg.wait_for_timeout(300)
        verif('1. partage pas encore ouvert : Nicolas voit les onglets pour tester', pg.is_visible('#onglets'))
        VU = []
        pg.expose_function('noterVu', lambda v: VU.append(v))
        # à chaque fois que la fenêtre des notes devient visible : ce qu'elle montre à cet instant
        pg.evaluate("""(()=>{ let avant=false; setInterval(()=>{ const f=document.getElementById('biblio'), c=document.getElementById('notes-cadre');
          const vis=!!(f&&c&&!c.classList.contains('cache')&&!f.classList.contains('attend'));
          if(vis&&!avant){ const d=f.contentDocument; window.noterVu(!!(d&&d.documentElement.classList.contains('seul')&&d.body.innerText.length+[...d.querySelectorAll('textarea')].map(t=>t.value).join('').length>0&&!d.querySelector('.z-attente, .verrou')&&([...d.querySelectorAll('textarea')].map(t=>t.value).join(' ')+d.body.innerText).includes('Notre liste de films'))); }
          avant=vis; },5); })()""")
        pg.click('[data-tab="notes"]'); pg.wait_for_selector('#notes-cadre:not(.cache)')
        TXT = "(()=>{ const f=document.getElementById('biblio'), d=f&&f.contentDocument; return d&&d.body?d.body.innerText+' '+[...d.querySelectorAll('textarea')].map(t=>t.value).join(' | '):''; })()"
        fr = pg.frame_locator('#biblio')
        pg.wait_for_function("!document.getElementById('biblio').classList.contains('attend')", timeout=15000)
        fr.locator('[data-act="vue"][data-v="arbre"]').click()
        pg.wait_for_function(TXT + ".includes('Notre liste de films')", timeout=15000)
        verif('1. … avec « Pas encore ouvert pour Chloé »', 'Pas encore ouvert pour Chloé' in pg.inner_text('#vue'), pg.inner_text('#vue')[:200])
        verif('1. Notes (arbre) : l’éditeur de la Bibliothèque sur le dossier TMNOÜS, note masquée lisible', all(t in pg.evaluate(TXT) for t in ('Notre liste de films', 'Idées de week-ends', 'Gruyère en raquettes')), pg.evaluate(TXT))
        verif('1. Notes : pas de + (l’éditeur a le sien)', not pg.is_visible('#fab'))
        verif('1. Notes : la fenêtre ne se montre qu’une fois tout relu et déchiffré', VU == [True], VU)
        # les trois vues (11.12)
        fr.locator('[data-act="vue"][data-v="postits"]').click(); fr.locator('.pi').first.wait_for()
        PI = fr.locator('.pi b').all_inner_texts()
        verif('1. Notes : vue Post-its, seulement les notes de TMNOÜS', sorted(PI) == ['Idées de week-ends', 'Notre liste de films'], PI)
        pg.screenshot(path=os.path.join(CAPT, 'album-18-notes-postits.png'))
        fr.locator('.pi:has-text("Idées de week-ends")').click(); fr.locator('textarea.titreN').wait_for()
        verif('1. Notes : un post-it s’ouvre comme une note (titre, contenu)', fr.locator('textarea.titreN').input_value() == 'Idées de week-ends' and 'Gruyère en raquettes' in pg.evaluate(TXT))
        fr.locator('[data-act="noteFermer"]').click()
        fr.locator('[data-act="vue"][data-v="liste"]').click(); fr.locator('.nliste li').first.wait_for()
        verif('1. Notes : vue Liste', fr.locator('.nliste li').count() == 2)
        fr.locator('[data-act="noteNew"]').click(); fr.locator('textarea.titreN').wait_for(); fr.locator('textarea.titreN').fill('Restos à tester')
        fr.locator('[data-act="noteFermer"]').click(); fr.locator('.nliste li').nth(2).wait_for()
        verif('1. Notes : + Note dans TMNOÜS', 'Restos à tester' in pg.evaluate(TXT))
        fr.locator('[data-act="vue"][data-v="arbre"]').click(); fr.locator('textarea.ti').first.wait_for()
        pg.evaluate("document.getElementById('biblio').contentWindow.__garde=1")
        pg.click('[data-tab="souvenirs"]'); pg.wait_for_selector('.vg'); pg.click('[data-tab="notes"]'); pg.wait_for_selector('#notes-cadre:not(.cache)')
        verif('1. Notes : revenir sur l’onglet ne recharge pas les notes', pg.evaluate("document.getElementById('biblio').contentWindow.__garde===1"))
        pg.screenshot(path=os.path.join(CAPT, 'album-18-notes-test.png'))
        pg.click('[data-tab="souvenirs"]'); pg.wait_for_selector('.vg')
        pg.click('#b-regl'); pg.wait_for_function("document.getElementById('r-part-m').textContent.startsWith('Pas encore')")
        pg.fill('#r-part', '2026-12-01T09:00'); pg.click('[data-act="r-part"]'); pg.wait_for_function("document.getElementById('r-part-m').textContent.startsWith('Ouvert')")
        pg.click('.feuille .tete [data-act="fermer"]'); pg.wait_for_selector('#onglets:not([hidden])')
        verif('1. partage ouvert : onglets Souvenirs · Agenda · Notes · Projets', pg.inner_text('#onglets').split() == ['Souvenirs', 'Agenda', 'Notes', 'Projets'], pg.inner_text('#onglets'))
        pg.click('[data-tab="notes"]'); pg.wait_for_selector('#notes-cadre:not(.cache)')
        verif('1. ouvert : plus de mention « pas encore »', 'Pas encore ouvert' not in pg.inner_text('#vue'))
        pg.click('[data-tab="agenda"]'); pg.wait_for_selector('.jour .ev2')
        verif('1. Agenda commun : l’événement de Chloé, et + pour en ajouter', 'Souper chez Lou' in pg.inner_text('#vue') and '19:30–22:00' in pg.inner_text('#vue') and pg.is_visible('#fab'), pg.inner_text('#vue'))
        PL = pg.eval_on_selector_all('.plage', "L=>L.map(x=>({t:x.innerText, j:x.querySelectorAll('.jour').length, c:x.querySelectorAll('.jour.creux').length}))")
        verif('1. Agenda : un événement sur plusieurs jours, une seule fois, dans un cadre (sans les jours vides)',
              len(PL) == 1 and PL[0]['t'].count('Weekend ensemble') == 1 and PL[0]['j'] == 1 and PL[0]['c'] == 0 and 'Souper chez Lou' in PL[0]['t'], PL)
        G = pg.eval_on_selector('.plage .pl-d .jj', "e=>e.innerText")
        _d = lambda n: str((_dt.date.today() + _dt.timedelta(days=n)).day)
        verif('1. Agenda : les dates de l’événement long en grand dans son titre', G.replace(' ', '') == _d(-1) + '→' + _d(2), G)
        JM = pg.eval_on_selector_all('.jour .jd .jm', "L=>L.map(x=>x.textContent)"); JQ = pg.eval_on_selector_all('.jour .jq', "L=>L.map(x=>x.textContent)")
        verif('1. Agenda : le mois sous le chiffre, le jour de la semaine au-dessus des titres', all(x in ('janv.', 'nov.', 'déc.') for x in JM) and all(any(q.rstrip().endswith(j) or (j + ' →') in q for j in ('lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.')) for q in JQ) and 'Aujourd’hui ·' in JQ[0] and '→' not in pg.inner_text('.pl-d .jm') and '→' in pg.inner_text('.pl-x .jq'), (JM, JQ))
        verif('1. Agenda : les autres jours hors du cadre', 'Brunch avec Sarah' not in PL[0]['t'] and 'Brunch avec Sarah' in pg.inner_text('#vue'))
        pg.screenshot(path=os.path.join(CAPT, 'album-17-agenda.png'))
        # modifier et supprimer depuis TMNOÜS (11.12) : la fiche du calendrier elle-même
        pg.click('.ev2:has-text("Brunch avec Sarah")'); pg.wait_for_selector('.cal-scrim:not([hidden]) #e-titre', timeout=10000)
        verif('1. Agenda : toucher un événement ouvre sa fiche du calendrier (Modifier)', 'Modifier' in pg.inner_text('.cal-scrim') and pg.input_value('#e-titre') == 'Brunch avec Sarah')
        pg.fill('#e-titre', 'Brunch chez Sarah'); pg.click('[data-r="evOk"]')
        pg.wait_for_function("document.getElementById('vue').innerText.includes('Brunch chez Sarah')", timeout=10000)
        verif('1. Agenda : modifié, la liste suit', 'Brunch avec Sarah' not in pg.inner_text('#vue'))
        pg.click('.ev2:has-text("Brunch chez Sarah")'); pg.wait_for_selector('.cal-scrim:not([hidden]) [data-r="evSuppr"]', timeout=10000)
        pg.click('[data-r="evSuppr"]'); pg.click('[data-r="evSuppr"]')
        pg.wait_for_function("!document.getElementById('vue').innerText.includes('Brunch chez Sarah')", timeout=10000)
        verif('1. Agenda : supprimé depuis la fiche, il disparaît', all(r.get('deleted') for r in al.communs['locus_evenements'] if r.get('titre') == 'Brunch chez Sarah'))
        pg.click('.pl-t'); pg.wait_for_selector('.cal-scrim:not([hidden]) #e-titre', timeout=10000)
        verif('1. Agenda : le titre du cadre ouvre l’événement long', pg.input_value('#e-titre') == 'Weekend ensemble')
        pg.click('.cal-scrim [data-r="fermer"]')
        pg.click('[data-tab="notes"]'); pg.wait_for_function(TXT + ".includes('Gruyère en raquettes')", timeout=15000)
        verif('1. Notes communes : l’arbre du dossier TMNOÜS', 'Idées de week-ends' in pg.evaluate(TXT))
        pg.click('[data-tab="projets"]'); pg.wait_for_selector('.carte h3')
        verif('1. Projets communs : projet et tâche « pour qui »', 'Potager du balcon' in pg.inner_text('#vue') and 'Acheter le bois' in pg.inner_text('#vue'))
        pg.click('.carte[data-p="c1"]'); pg.wait_for_selector('iframe.dans.vu', timeout=15000)
        fr = pg.frame_locator('iframe.dans')
        verif('1. Projets : toucher un projet ouvre sa fiche de l’Établi par-dessus', 'Potager du balcon' in fr.locator('#scrim').inner_text(timeout=10000))
        pg.screenshot(path=os.path.join(CAPT, 'album-20-projet-fiche.png'))
        fr.locator('#scrim [data-act="close"]').first.click(); pg.wait_for_selector('iframe.dans', state='detached', timeout=10000)
        verif('1. Projets : fermer la fiche revient dans TMNOÜS', pg.is_visible('.carte[data-p="c1"]'))
        pg.click('[data-tab="souvenirs"]'); pg.wait_for_selector('.vg')
        pg.click('#b-regl'); pg.wait_for_selector('[data-act="r-part-non"]'); pg.click('[data-act="r-part-non"]'); pg.click('[data-act="r-part-non"]')
        pg.wait_for_function("document.getElementById('r-part-m').textContent.startsWith('Pas encore')"); pg.click('.feuille .tete [data-act="fermer"]'); pg.wait_for_timeout(200)
        verif('1. « Pas encore » : Nicolas garde les onglets (test), avec la mention', pg.is_visible('#onglets'))
        # « avec l'album » (11.12)
        pg.click('#b-regl'); pg.wait_for_selector('[data-act="r-part-album"]'); pg.click('[data-act="r-part-album"]')
        pg.wait_for_function("document.getElementById('r-part-m').textContent.startsWith('Avec l’album')")
        verif('1. ⚙ « Avec l’album » : s’ouvre pour Chloé juste après le dévoilement', 'juste après le dévoilement' in pg.inner_text('#r-part-m') and not pg.is_visible('#r-part-album'))
        pg.screenshot(path=os.path.join(CAPT, 'album-19-avec-album.png'), full_page=True)
        pg.click('.feuille .tete [data-act="fermer"]'); pg.click('[data-tab="agenda"]'); pg.wait_for_selector('.liste .bandeau')
        verif('1. bandeau : « s’ouvrira avec l’album »', 's’ouvrira avec l’album' in pg.inner_text('.liste .bandeau'), pg.inner_text('.liste .bandeau'))
        # créer depuis TMNOÜS : un événement (éditeur du calendrier), une note, un projet
        pg.click('#fab'); pg.wait_for_selector('#e-titre', timeout=10000); pg.fill('#e-titre', 'Marché de Noël'); pg.click('[data-r="evOk"]')
        pg.wait_for_function("document.getElementById('vue').innerText.includes('Marché de Noël')", timeout=10000)
        ev = [e for e in al.communs['locus_evenements'] if e.get('titre') == 'Marché de Noël']
        verif('1. + événement depuis l’Agenda : commun, dans la liste', ev and ev[0].get('commun') is True, ev)
        # écrire une note dans l'éditeur (comme dans la Bibliothèque) : elle part commune, masquée avec la clé commune
        pg.click('[data-tab="notes"]'); pg.wait_for_function(TXT + ".includes('Idées de week-ends')", timeout=15000)
        fr = pg.frame_locator('#biblio'); fr.locator('textarea.ti').first.click(); pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.keyboard.type('Cadeaux de Noël')
        pg.wait_for_timeout(300); pg.mouse.click(5, 300); pg.wait_for_timeout(4000)
        nn = [x for x in al.communs['biblio_rows'] if x['key'].startswith('n:') and x['key'] not in ('n:a1', 'n:a2', 'n:a3', 'n:tmnous') and x.get('commun')]
        verif('1. Notes : une ligne écrite dans l’éditeur part commune, masquée avec la clé commune', nn and nn[-1]['data'].get('zk') == 'c' and 't' not in nn[-1]['data'], [x['key'] for x in al.communs['biblio_rows']])
        pg.screenshot(path=os.path.join(CAPT, 'album-22-notes-editeur.png'))
        pg.click('[data-tab="projets"]'); pg.wait_for_selector('.carte h3'); pg.click('#fab'); pg.wait_for_selector('#p-n')
        pg.fill('#p-e', '🎄'); pg.fill('#p-n', 'Sapin'); pg.click('[data-act="p-ok"]')
        pg.wait_for_function("document.getElementById('vue').innerText.includes('Sapin')", timeout=10000)
        pp = [r for r in al.communs['rows'] if r['data'].get('name') == 'Sapin']
        verif('1. + projet : dans le domaine TMNOÜS, commun', pp and pp[0]['data']['parent'] == 'tmnous' and pp[0]['commun'] is True, pp)
        pg.screenshot(path=os.path.join(CAPT, 'album-20-projet-ajoute.png'))
        pg.click('[data-tab="souvenirs"]'); pg.wait_for_selector('.vg')
        # copie sur l'ordinateur : un dossier OPFS tient lieu de /srv/partage/Locus
        res = pg.evaluate("""async()=>{ const r=await navigator.storage.getDirectory(); Dossier.utiliser(r);
            const B=await Album.copier(sb,UID,{nom:'TMNOÜS'}); const L=await Dossier.lister('TMNOÜS');
            const md=await (await Dossier.lire(L.find(x=>x.nom==='souvenir.md').chemin,'souvenir.md')).text();
            const B2=await Album.copier(sb,UID,{nom:'TMNOÜS'});
            return {B,B2,L:L.map(x=>x.chemin+'/'+x.nom+' '+x.taille),md}; }""")
        verif('1. copie : dossier TMNOÜS/2026/2026-08-02 Lac de Joux, été/', all(x.startswith('TMNOÜS/2026/2026-08-02 Lac de Joux, été/') for x in res['L']) and len(res['L']) == 3, res['L'])
        verif('1. copie : photo, vidéo (taille exacte), souvenir.md', any('/02 plage.jpg ' in x for x in res['L']) and any(x.endswith('01 clip.mp4 %d' % vid['taille']) for x in res['L']), res['L'])
        verif('1. souvenir.md : titre, date, lieu, qui, mot', '# Lac de Joux, été' in res['md'] and '02.08.2026' in res['md'] and 'Le Pont' in res['md'] and 'Ajouté par : Nicolas' in res['md'] and 'premier bain' in res['md'], res['md'])
        verif('1. copie relancée : rien de recopié', res['B2']['fichiers'] == 0 and res['B2']['souvenirs'] == 0 and not res['B']['erreurs'], res)
        # supprimer dans l'app : la copie reste (un seul sens)
        pg.click('.vg'); pg.wait_for_selector('.visio'); pg.click('[data-act="modifier"]'); pg.wait_for_selector('[data-act="supprimer"]')
        pg.click('[data-act="supprimer"]'); pg.click('[data-act="supprimer"]'); pg.wait_for_selector('.vide')
        n = pg.evaluate("async()=>{ return (await Dossier.lister('TMNOÜS')).length; }")
        verif('1. supprimé dans l’app, la copie reste sur l’ordinateur', n == 3 and list(al.rows.values())[0]['deleted'] is True, n)
        rg = page(ctx, URL + 'reglages/', err); rg.wait_for_function("document.getElementById('pa-n') && document.getElementById('pa-n').textContent.length>0", timeout=10000)
        verif('1. Réglages de Locus : place de TMNOÜS', 'Mo' in rg.text_content('#pa-t') and 'fichier' in rg.text_content('#pa-n'), rg.text_content('#place-album'))
        rg.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)"); rg.screenshot(path=os.path.join(CAPT, 'album-13-reglages-place.png'), full_page=True)
        verif('1. pas d’erreur JS', not err, err)
        GARDE = dict(list(al.rows.values())[0], deleted=False); GARDE_S3 = dict(S3['obj'])
        br.close()

        # ===== 2. Chloé (compte Neutre), avant la date : rien, nulle part =====
        al = Album(None); al.rows = {GARDE['id']: GARDE}; err = []
        br, ctx = ouvrir_ctx(pw, al, {'style': 'neutre'})
        pg = page(ctx, URL, err); pg.wait_for_selector('.apps'); pg.wait_for_timeout(1200)
        pg.goto(URL); pg.wait_for_selector('.apps'); pg.wait_for_timeout(800)
        html = pg.content()
        verif('2. accueil de Chloé : ni tuile ni nom', 'album/' not in pg.inner_html('#main') and 'TMNOÜS' not in pg.inner_text('body') and 's’ouvre' not in pg.inner_text('body'))
        verif('2. accueil de Chloé : Banque et Notes comme avant', pg.query_selector('.carre[data-lieu="banque"]') is not None and pg.query_selector('.carre[data-lieu="bibliotheque"]') is not None)
        verif('2. rien gardé sur son téléphone', pg.evaluate("localStorage.getItem('locus-album-'+%s)" % json.dumps(UID)) is None)
        pg.screenshot(path=os.path.join(CAPT, 'album-8-accueil-chloe-avant.png'))
        # recherche : rien sur l'album
        pg.click('#b-chercher'); pg.wait_for_timeout(300); pg.keyboard.type('Joux'); pg.wait_for_timeout(800)
        verif('2. recherche « Joux » : rien', 'Joux' not in pg.inner_text('body').replace('Joux', '', 1), pg.inner_text('body')[-300:])
        pg.keyboard.press('Escape')
        # Réglages : Mon Locus, palettes, place
        rg = page(ctx, URL + 'reglages/', err); rg.wait_for_selector('#mon-locus .mod', state='attached'); rg.wait_for_timeout(600)
        verif('2. Réglages › Mon Locus : pas de TMNOÜS', 'TMNOÜS' not in rg.inner_text('body') and rg.query_selector('[data-mod="album"]') is None)
        nu = rg.evaluate("[...document.querySelectorAll('.nuancier')].map(n=>n.children.length)")
        verif('2. Réglages › palettes : 6 couleurs (pas celle de l’album)', nu and all(x == 6 for x in nu), nu)
        rg.wait_for_function("document.getElementById('place') && /Système/.test(document.getElementById('place').innerText)", timeout=10000)
        verif('2. Réglages › place : tables de l’album cachées', 'album' not in rg.inner_text('#place').lower() and 'TMNOÜS' not in rg.inner_text('#place'), rg.inner_text('#place'))
        rg.screenshot(path=os.path.join(CAPT, 'album-9-reglages-chloe.png'), full_page=True)
        # l'adresse tapée à la main
        ap = page(ctx, URL + 'album/', err); ap.wait_for_selector('.vide'); ap.wait_for_timeout(600)
        verif('2. adresse de l’album tapée : « Cette page est vide. »', 'Cette page est vide.' in ap.inner_text('#vue') and not ap.is_visible('#fab') and 'Joux' not in ap.content())
        verif('2. aucune fiche ni lien demandé', not [v for v in al.vus if v[1] in ('/rest/v1/album_rows', '/functions/v1/album')], al.vus)
        ap.screenshot(path=os.path.join(CAPT, 'album-10-adresse-chloe-avant.png'))
        verif('2. pas d’erreur JS (accueil, Réglages, page)', not err, err)
        br.close()

        # ===== 3. Chloé après la date =====
        S3['obj'].update(GARDE_S3)
        al = Album({'moi': UID, 'proprio': False, 'ouvert': True, 'ouverture': '2026-12-14T23:00:00+00:00', 'noms': {AUTRE: 'Nicolas', UID: 'Chloé'}, 'autre': AUTRE, 'membre': True})
        al.rows = {GARDE['id']: dict(GARDE, auteur=AUTRE)}; err = []
        br, ctx = ouvrir_ctx(pw, al, {'style': 'neutre'})
        pg = page(ctx, URL, err)
        pg.wait_for_url('**/album/**', timeout=10000); pg.wait_for_selector('.dv-scotch', timeout=10000)
        verif('3. première ouverture : l’accueil mène au papier kraft (numéro du jour, scotch)', pg.text_content('.dv-num').strip() == str(time.localtime().tm_mday), pg.text_content('.dv-num'))
        pg.wait_for_timeout(400); pg.screenshot(path=os.path.join(CAPT, 'album-15-kraft.png'))
        x, y = pg.evaluate(r"""(()=>{ const G_ANG=+(/rotate\(([-0-9.]+)deg/.exec(document.querySelector('.dv-scotch').style.transform)[1])+90, s=document.querySelector('.dv-scotch'), r=(G_ANG-90)*Math.PI/180, cx=s.offsetWidth/2, L=s.offsetHeight-20;
            return [parseFloat(s.style.left)+Math.cos(r)*cx-Math.sin(r)*L, parseFloat(s.style.top)+Math.sin(r)*cx+Math.cos(r)*L]; })()""")
        verif('3. le scotch se prend en bas à droite (flèche à côté)', pg.evaluate("document.elementFromPoint(%f,%f).classList.contains('dv-scotch')" % (x, y)) and pg.query_selector('.dv-fleche') is not None)
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 30, y + 24, steps=4); pg.mouse.up(); pg.wait_for_timeout(600)
        verif('3. tirer un peu : le papier se referme', pg.query_selector('.dv') is not None)
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 150, y + 118, steps=10); pg.wait_for_timeout(100)
        pg.screenshot(path=os.path.join(CAPT, 'album-16-dechirure.png'))
        pg.mouse.move(x + 260, y + 205, steps=6); pg.wait_for_timeout(100); pg.screenshot(path=os.path.join(CAPT, 'album-16b-dechirure.png'))
        pg.mouse.up(); pg.wait_for_timeout(1800)
        verif('3. tirer le scotch : le papier se déchire et l’album apparaît', pg.query_selector('.dv') is None and pg.query_selector('.vg') is not None)
        verif('3. dévoilement noté (une seule fois)', ('biblio_rows' in al_base.t and 's:album-vu' in al_base.t['biblio_rows']), list(al_base.t.get('biblio_rows', {}).keys()))
        pg.goto(URL); pg.wait_for_selector('.carre[data-lieu="album"]', timeout=5000)
        verif('3. ensuite : l’accueil reste l’accueil', '/album/' not in pg.url)
        t = pg.inner_text('.carre[data-lieu="album"]')
        verif('3. le 15.12 : tuile TMNOÜS chez Chloé, sans « s’ouvre »', 'TMNOÜS' in t and 's’ouvre' not in t, t)
        pg.screenshot(path=os.path.join(CAPT, 'album-11-accueil-chloe-apres.png'))
        pg.click('.carre[data-lieu="album"] a'); pg.wait_for_selector('.vg')
        verif('3. album ouvert mais partage fermé : pas d’onglets', not pg.is_visible('#onglets') and not [v for v in al.vus if 'locus_evenements' in v[1]])
        verif('3. Chloé voit le souvenir, peut ajouter, pas de réglages', pg.is_visible('#fab') and not pg.is_visible('#b-regl') and not pg.query_selector('.bandeau'))
        pg.click('.vg'); pg.wait_for_selector('.visio .qui')
        verif('3. « Ajouté par Nicolas »', 'Ajouté par Nicolas' in pg.text_content('.visio'))
        pg.wait_for_timeout(600); pg.screenshot(path=os.path.join(CAPT, 'album-12-chloe-visio.png'))
        rg = page(ctx, URL + 'reglages/', err); rg.wait_for_selector('#mon-locus .mod', state='attached')
        verif('3. Réglages › Mon Locus : TMNOÜS apparaît', rg.query_selector('[data-mod="album"]') is not None)
        verif('3. pas d’erreur JS', not err, err)
        br.close()

        # ===== 4. Le 14 avec le partage « avec l'album » : photos d'abord, onglets ensuite, sans recharger =====
        for rate in (0, 1):
            al = Album({'moi': UID, 'proprio': False, 'ouvert': True, 'ouverture': '2026-12-14T23:00:00+00:00', 'noms': {AUTRE: 'Nicolas', UID: 'Chloé'}, 'autre': AUTRE, 'membre': True})
            al.rows = {GARDE['id']: dict(GARDE, auteur=AUTRE)}; al.auto = True; al.rate_vu = rate; err = []
            al.part_chloe = {'moi': UID, 'proprio': False, 'autre': AUTRE, 'noms': {AUTRE: 'Nicolas', UID: 'Chloé'}, 'partage': '2026-12-14T07:00:00+00:00', 'ouvert': True}
            al.communs['locus_evenements'] = [{'user_id': AUTRE, 'id': 'e1', 'jour': time.strftime('%Y-%m-%d'), 'debut': '19:30:00', 'titre': 'Souper chez Lou', 'commun': True, 'deleted': False}]
            br, ctx = ouvrir_ctx(pw, al, {'style': 'neutre'})
            pg = page(ctx, URL, err); pg.wait_for_url('**/album/**', timeout=10000); pg.wait_for_selector('.dv-scotch', timeout=10000); pg.wait_for_timeout(500)
            verif('4%s. avant le dévoilement : ni onglets ni requête commune' % 'ab'[rate], not pg.is_visible('#onglets') and not al.req_communes, al.req_communes)
            pg.evaluate("window.__sansRecharger=1")
            x, y = pg.evaluate(r"""(()=>{ const s=document.querySelector('.dv-scotch'), G=+(/rotate\(([-0-9.]+)deg/.exec(s.style.transform)[1])+90, r=(G-90)*Math.PI/180, cx=s.offsetWidth/2, L=s.offsetHeight-20;
                return [parseFloat(s.style.left)+Math.cos(r)*cx-Math.sin(r)*L, parseFloat(s.style.top)+Math.sin(r)*cx+Math.cos(r)*L]; })()""")
            pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 150, y + 118, steps=8); pg.mouse.move(x + 260, y + 205, steps=6); pg.mouse.up(); pg.wait_for_timeout(2000)
            if rate == 0:
                verif('4a. après le dévoilement : les photos d’abord (onglet Souvenirs)', pg.query_selector('.dv') is None and pg.is_visible('.vg') and pg.get_attribute('#onglets [data-tab="souvenirs"]', 'aria-current') == 'page')
                verif('4a. … et les onglets apparus sans recharger, avec un point « nouveau »', pg.is_visible('#onglets') and pg.evaluate("window.__sansRecharger===1") and pg.evaluate("document.querySelectorAll('#onglets .pt').length") == 3)
                verif('4a. rien ne couvre les photos', pg.evaluate("(()=>{ const r=document.querySelector('.vg').getBoundingClientRect(); const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); return !!e.closest('.vg'); })()"))
                pg.screenshot(path=os.path.join(CAPT, 'album-21-chloe-apres-devoilement.png'))
                pg.click('[data-tab="agenda"]'); pg.wait_for_selector('.jour .ev2')
                verif('4a. premier toucher : le point de l’onglet disparaît, l’agenda commun est là', pg.evaluate("document.querySelectorAll('#onglets .pt').length") == 2 and 'Souper chez Lou' in pg.inner_text('#vue'))
                pg.reload(); pg.wait_for_selector('#onglets:not([hidden])')
                verif('4a. rechargé : le point d’Agenda reste parti', pg.evaluate("[...document.querySelectorAll('#onglets .pt')].map(p=>p.parentNode.dataset.tab).sort().join()") == 'notes,projets')
            else:
                verif('4b. écriture ratée (hors ligne) : pas d’onglets', not pg.is_visible('#onglets'))
                pg.reload(); pg.wait_for_selector('.vg'); pg.wait_for_selector('#onglets:not([hidden])', timeout=10000)
                verif('4b. au chargement suivant : la ligne est réécrite, le partage s’ouvre', al.part is al.part_chloe and 's:album-vu' in al_base.t.get('biblio_rows', {}))
                verif('4b. … et pas de nouveau dévoilement', pg.query_selector('.dv') is None)
            verif('4%s. pas d’erreur JS' % 'ab'[rate], not err, err)
            br.close()
    print('\n' + ('TOUT EST BON' if OK else 'DES TESTS ÉCHOUENT'))
    sys.exit(0 if OK else 1)


if __name__ == '__main__':
    main()
