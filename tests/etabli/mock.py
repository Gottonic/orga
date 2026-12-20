"""Tests de l'Établi (Playwright, faux Supabase). Lancer depuis la racine : python3 tests/etabli/t_etape3.py (etc.)
Faux Supabase pour tester Locus avec Playwright (Chrome du système).
Sert le dépôt sur http://localhost:8765/ et répond aux appels REST (tables en mémoire)."""
import json, threading, time, os, re, functools, http.server, socketserver
from urllib.parse import urlparse, parse_qsl, unquote
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = 8765
SB = 'https://rzcpjsffpvuvbdtqymms.supabase.co'
UID = '11111111-2222-3333-4444-555555555555'


def serve():
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Q, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class Base:
    def __init__(self):
        self.t = {}  # table -> {key: row}
        self.n = 0

    def put(self, table, key, data, deleted=False, **extra):
        self.n += 1
        ts = '2026-11-27T08:%02d:%02d.%06dZ' % (self.n // 3600 % 60, self.n // 60 % 60, self.n)
        row = dict(user_id=UID, key=key, data=data, deleted=deleted, updated_at=ts)
        row.update(extra)
        self.t.setdefault(table, {})[key if key is not None else str(self.n)] = row

    def get(self, table, key):
        r = self.t.get(table, {}).get(key)
        return r and r['data']

    def handle(self, route):
        req = route.request
        u = urlparse(req.url)
        path = u.path
        if path.startswith('/rest/v1/'):
            table = path.split('/')[3]
            if req.method in ('GET', 'HEAD'):
                rows = list(self.t.get(table, {}).values())
                order = None
                for k, v in parse_qsl(u.query, keep_blank_values=True):
                    if k in ('select', 'offset', 'limit'):
                        continue
                    if k == 'order':
                        order = v
                        continue
                    op, _, val = v.partition('.')
                    get = (lambda r, k=k: (r.get(k.split('->>')[0]) or {}).get(k.split('->>')[1])) if '->>' in k else (lambda r, k=k: r.get(k))
                    if op == 'eq':
                        rows = [r for r in rows if str(get(r)).lower() == val.lower() or str(get(r)) == val]
                    elif op == 'like':
                        rx = '^' + re.escape(val).replace('%', '.*').replace('\\%', '.*') + '$'
                        rows = [r for r in rows if re.match(rx, str(r.get(k, '')))]
                    elif op == 'gte':
                        rows = [r for r in rows if str(r.get(k, '')) >= val]
                    elif op == 'lte':
                        rows = [r for r in rows if str(r.get(k, '')) <= val]
                    elif op == 'in':
                        vals = val.strip('()').split(',')
                        rows = [r for r in rows if str(r.get(k)) in vals]
                if order:
                    col = order.split('.')[0]
                    rows.sort(key=lambda r: str(r.get(col, '')), reverse='.desc' in order)
                acc = req.headers.get('accept', '')
                if 'vnd.pgrst.object' in acc:
                    if not rows:
                        return route.fulfill(status=406, content_type='application/json', body=json.dumps({'code': 'PGRST116', 'message': 'no rows', 'details': '', 'hint': ''}))
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps(rows[0]))
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(rows), headers={'content-range': '0-%d/%d' % (max(len(rows) - 1, 0), len(rows)), 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*'})
            if req.method == 'POST':
                body = req.post_data_json
                items = body if isinstance(body, list) else [body]
                for it in items:
                    self.put(table, it.get('key', it.get('id')), it.get('data', it), it.get('deleted', False), **{k: v for k, v in it.items() if k not in ('key', 'data', 'deleted', 'user_id')})
                return route.fulfill(status=201, content_type='application/json', body='[]')
            if req.method in ('PATCH', 'DELETE'):
                return route.fulfill(status=204, body='')
        if path.startswith('/functions/v1/'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ev': [], 'cals': [], 'erreurs': []}))
        if path.startswith('/auth/v1/'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': UID, 'email': 'test@example.ch'}))
        if path.startswith('/storage/v1/'):
            return route.fulfill(status=200, content_type='application/json', body='[]')
        return route.fulfill(status=404, body='')


def session():
    exp = int(time.time()) + 86400 * 30
    return json.dumps({'access_token': 'x.y.z', 'refresh_token': 'r', 'expires_at': exp, 'expires_in': 86400 * 30, 'token_type': 'bearer',
                       'user': {'id': UID, 'email': 'test@example.ch', 'aud': 'authenticated', 'role': 'authenticated'}})


def contexte(pw, base, profil=None, mobile=True, local=None, touch=False):
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']) if os.path.exists('/usr/bin/google-chrome') else pw.chromium.launch()
    ctx = br.new_context(service_workers='block', viewport={'width': 400, 'height': 860} if mobile else {'width': 1200, 'height': 900}, device_scale_factor=2 if mobile else 1, locale='fr-CH', timezone_id='Europe/Zurich', **({'has_touch': True, 'is_mobile': True} if touch else {}))
    init = {'orga-auth': session()}
    if profil is not None:
        init['locus-profil-' + UID] = json.dumps(profil)
    init.update(local or {})
    ctx.add_init_script('(() => { const o = %s; if (!sessionStorage.getItem("__init")) { for (const k in o) localStorage.setItem(k, o[k]); sessionStorage.setItem("__init", "1"); } })();' % json.dumps(init))
    ctx.route(SB + '/**', base.handle)
    return br, ctx
