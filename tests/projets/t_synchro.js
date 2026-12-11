// Tests de Projets.base (commun/projets.js) : changements restés sur l'appareil renvoyés, recul de lecture. node tests/projets/t_synchro.js
const L = {}; const ev = {};
global.window = global; Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
global.localStorage = { getItem: (k) => (k in L ? L[k] : null), setItem: (k, v) => { L[k] = String(v); } };
global.document = { visibilityState: 'visible', addEventListener: (t, f) => { (ev[t] = ev[t] || []).push(f); } };
global.addEventListener = (t, f) => { (ev[t] = ev[t] || []).push(f); };
require('../../commun/projets.js');
const U = 'u1', serveur = {}; let envois = 0, depuis = [];
function sb() {
  return {
    rpc: async () => ({ data: { moi: U, proprio: true, ouvert: false }, error: null }),
    from: () => {
      const q = { _gte: null, select() { return q; }, like(c, m) { q._m = m.slice(0, 2); return q; }, order() { return q; }, range() { return q; },
        gte(c, v) { q._gte = v; depuis.push(v); return q; },
        then(res) { const d = Object.values(serveur).filter((r) => r.key.startsWith(q._m) && (!q._gte || r.updated_at >= q._gte)); res({ data: d, error: null }); },
        upsert: async (rows) => { envois++; rows.forEach((r) => { serveur[r.key] = Object.assign({}, r, { updated_at: new Date().toISOString() }); }); return { error: null }; } };
      return q;
    },
  };
}
const ok = (n, c) => { console.log((c ? 'ok  ' : 'ÉCHEC ') + n); if (!c) process.exitCode = 1; };
(async () => {
  // un changement resté en attente (app fermée avant l'envoi)
  L['locus-projets-' + U] = JSON.stringify({ prev: { 'p:a': JSON.stringify({ id: 'a', name: 'Créé sur le téléphone' }) }, dirty: ['p:a'], last: null, own: {} });
  const B = Projets.base(sb(), U);
  await B.tirer(); await new Promise((r) => setTimeout(r, 50));
  ok('S1 au démarrage, le changement resté en attente part', serveur['p:a'] && serveur['p:a'].data.name === 'Créé sur le téléphone' && B.enAttente() === 0);
  // passer en arrière-plan envoie tout de suite (sans attendre la minuterie)
  B.ecrire({ id: 'b', name: 'Tâche cochée puis app fermée' }); const n0 = envois;
  document.visibilityState = 'hidden'; (ev.visibilitychange || []).forEach((f) => f()); await new Promise((r) => setTimeout(r, 50));
  ok('S2 arrière-plan : envoyé avant la minuterie', envois > n0 && serveur['p:b'] && B.enAttente() === 0);
  // lecture « depuis » avec une minute de recul, format de la base (microsecondes, +00:00)
  ok('S3 recul d\'une minute (format Supabase)', Projets.recul('2026-12-11T10:00:00.123456+00:00') === '2026-12-11T09:59:00.123Z');
  await B.tirer(); const dernier = JSON.parse(L['locus-projets-' + U]).last;
  serveur['p:c'] = { key: 'p:c', data: { id: 'c', name: 'Écrit au même moment ailleurs' }, deleted: false, updated_at: new Date(Date.parse(dernier) - 5000).toISOString(), user_id: U, commun: false };
  depuis = []; await B.tirer();
  ok('S4 une ligne datée juste avant la dernière lecture arrive quand même', !!B.get('c') && depuis.length > 0);
})();
