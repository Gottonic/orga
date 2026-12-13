import json, itertools
N_,C_='nico','chloe'
class Base:
    """biblio_rows avec les règles de supabase/partage.sql : ses lignes + lignes communes de l'autre si le partage est ouvert"""
    def __init__(s): s.t={}; s.n=itertools.count(1); s.ouvert=False; s.sql=True; s.st={}; s.photos=True
    def ts(s): return '2026-12-10T12:00:00.%06dZ'%next(s.n)
    def peut(s,me,owner): return s.ouvert and {me,owner}<= {N_,C_}
    def voit(s,me,r): return r['user_id']==me or (r.get('commun') and s.peut(me,r['user_id']))
    def ok(s,r,f):
        op,c,v=f; x=r.get(c)
        if op=='eq': return x==v
        if op=='gte': return x is not None and x>=v
        if op=='like': return isinstance(x,str) and x.startswith(v.rstrip('%'))
        return True
    def __call__(s,qj):
        q=json.loads(qj); me=q['me']
        if q['op']=='rpc':
            if q['name']!='partage_droit' or not s.sql: return json.dumps({'data':None,'error':{'message':'fn absente'}})
            noms={N_:'Nicolas',C_:'Chloé'}
            if me==N_: return json.dumps({'data':{'moi':N_,'proprio':True,'autre':C_,'noms':noms,'ouvert':s.ouvert},'error':None})
            if me==C_ and s.ouvert: return json.dumps({'data':{'moi':C_,'proprio':False,'autre':N_,'noms':noms,'ouvert':True},'error':None})
            return json.dumps({'data':None,'error':None})
        if q['op']=='storage': return json.dumps(s.storage(me,q))
        T=s.t.setdefault(q['table'],{})
        if q['op']=='upsert':
            for r in q['rows']:
                if 'commun' in r and not s.sql: return json.dumps({'data':None,'error':{'message':'column commun does not exist'}})
                k=(r['user_id'],r['key']); old=T.get(k)
                com=r.get('commun', old.get('commun',False) if old else False)
                if not (r['user_id']==me or (com and s.peut(me,r['user_id']))): return json.dumps({'data':None,'error':{'message':'RLS refusé %s'%r['key']}})
                if old and old.get('commun') and not com and me!=old['user_id']: return json.dumps({'data':None,'error':{'message':'partage_garde'}})
                if q['opts'].get('ignoreDuplicates') and old: continue
                T[k]=dict(r, commun=com, updated_at=s.ts())
            return json.dumps({'data':None,'error':None})
        if q['op']=='noop': return json.dumps({'data':None,'error':None})
        L=[dict(r) for r in T.values() if s.voit(me,r) and all(s.ok(r,f) for f in q['filters'])]
        if q['order']: L.sort(key=lambda r:r.get(q['order'][0]) or '')
        if q['range']: L=L[q['range'][0]:q['range'][1]+1]
        if q['single']: return json.dumps({'data':L[0] if L else None,'error':None})
        return json.dumps({'data':L,'error':None})
    def lignes(s,owner=None):
        return {(r['user_id'],r['key']):r for r in s.t.get('biblio_rows',{}).values() if owner in (None,r['user_id'])}

    # dossier biblio-photos avec les règles de supabase/photos.sql
    def storage(s,me,q):
        if not s.photos: return {'data':None,'error':{'message':'Bucket not found'}}
        a=q['act']; seg=lambda p:p.split('/')
        lit=lambda p: seg(p)[0]==me or (len(seg(p))>2 and seg(p)[1]=='c' and s.peut(me,seg(p)[0]))
        if a=='up':
            if seg(q['path'])[0]!=me: return {'data':None,'error':{'message':'RLS refusé '+q['path']}}
            if q['path'] in s.st and not q['upsert']: return {'data':None,'error':{'message':'existe'}}
            s.st[q['path']]=q['body']; return {'data':{'path':q['path']},'error':None}
        if a=='down':
            p=q['path']
            if p not in s.st or not lit(p): return {'data':None,'error':{'message':'Object not found'}}
            return {'data':s.st[p],'error':None}
        if a=='rm':
            for p in q['paths']:
                if p in s.st and lit(p): del s.st[p]
            return {'data':[],'error':None}
