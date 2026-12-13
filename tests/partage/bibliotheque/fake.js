// Faux client Supabase pour les tests : toutes les requêtes passent par window.srv (exposé par Playwright, base partagée entre contextes).
(function(){
  const sess={access_token:'t',user:{id:window.__UID||'u',email:'n@x'}};
  function builder(table){
    const q={table,op:'select',filters:[],order:null,range:null,single:false,rows:null,opts:null};
    const b={
      select(){ return b; }, order(c,o){ q.order=[c,o&&o.ascending!==false]; return b; }, range(a,z){ q.range=[a,z]; return b; },
      gte(c,v){ q.filters.push(['gte',c,v]); return b; }, eq(c,v){ q.filters.push(['eq',c,v]); return b; }, like(c,v){ q.filters.push(['like',c,v]); return b; },
      in(c,v){ q.filters.push(['in',c,v]); return b; }, or(){ return b; }, ilike(){ return b; }, limit(){ return b; },
      maybeSingle(){ q.single=true; return b; }, single(){ q.single=true; return b; },
      upsert(rows,opts){ q.op='upsert'; q.rows=Array.isArray(rows)?rows:[rows]; q.opts=opts||{}; return b; },
      update(){ q.op='noop'; return b; }, delete(){ q.op='noop'; return b; }, insert(rows){ q.op='upsert'; q.rows=Array.isArray(rows)?rows:[rows]; q.opts={}; return b; },
      then(ok,ko){ q.me=sess.user.id; return window.srv(JSON.stringify(q)).then(r=>JSON.parse(r)).then(ok,ko); }
    }; return b; }
  window.supabase={createClient(){ return {
    auth:{ getSession:async()=>({data:{session:sess}}), getUser:async()=>({data:{user:sess.user}}), onAuthStateChange(){ return {data:{subscription:{unsubscribe(){}}}}; },
      signInWithPassword:async()=>({data:{user:sess.user,session:sess}}), signOut:async()=>({}) },
    from:builder, rpc:async(n,a)=>JSON.parse(await window.srv(JSON.stringify({op:'rpc',name:n,args:a||{},me:sess.user.id}))),
    storage:{from:(bk)=>{ const S=async o=>JSON.parse(await window.srv(JSON.stringify(Object.assign({op:'storage',bucket:bk,me:sess.user.id},o))));
      const b64=async bl=>{ const a=new Uint8Array(await bl.arrayBuffer()); let s=''; for(const x of a) s+=String.fromCharCode(x); return btoa(s); };
      return { upload:async(path,bl,o)=>S({act:'up',path,body:await b64(bl),upsert:!!(o&&o.upsert)}),
        download:async(path)=>{ const r=await S({act:'down',path}); if(r.error) return r; return {data:new Blob([Uint8Array.from(atob(r.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}),error:null}; },
        remove:async(paths)=>S({act:'rm',paths}), createSignedUrl:async()=>({data:null}) }; }},
    channel(){ const c={on(){ return c; },subscribe(){ return c; }}; return c; }, removeChannel(){}
  }; }};
})();
