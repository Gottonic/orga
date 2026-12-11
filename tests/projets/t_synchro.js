// Tests de Projets.base (commun/projets.js) : changements restés sur l'appareil renvoyés, recul de lecture. node tests/projets/t_synchro.js
const L = {}; const ev = {};
global.window = global; Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
global.localStorage = { getItem: (k) => (k in L ? L[k] : null), setItem: (k, v) => { L[k] = String(v); } };
global.document = { visibilityState: 'visible', addEventListener: (t, f) => { (ev[t] = ev[t] || []).push(f); } };
global.addEventListener = (t, f) => { (ev[t] = ev[t] || []).push(f); };
require('../../commun/projets.js');
let horloge = 0; const U = 'u1', serveur = {}; let envois = 0, depuis = [];
function sb() {
  return {
    rpc: async () => ({ data: { moi: U, proprio: true, ouvert: false }, error: null }),
    from: () => {
      const q = { _gte: null, select() { return q; }, like(c, m) { q._m = m.slice(0, 2); return q; }, order() { return q; }, range() { return q; },
        gte(c, v) { q._gte = v; depuis.push(v); return q; },
        then(res) { const d = Object.values(serveur).filter((r) => r.key.startsWith(q._m) && (!q._gte || r.updated_at >= q._gte)); res({ data: d, error: null }); },
        upsert: (rows) => { envois++; const t = new Date(Date.now() + (horloge += 1000)).toISOString(); rows.forEach((r) => { serveur[r.key] = Object.assign({}, r, { updated_at: t }); });
          const res = { error: null, data: rows.map((r) => ({ key: r.key, updated_at: t })) }; return { select: async () => res, then: (f) => f(res) }; } };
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
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  // conflit : une vieille copie restée sur l'appareil ne doit pas écraser une version plus récente faite ailleurs
  const U2 = 'u2'; const t0 = '2026-12-10T08:00:00.000Z';
  serveur['p:x'] = { key: 'p:x', data: { id: 'x', name: 'Projet', tasks: [{ t: 'ajoutée sur Linux' }] }, deleted: false, updated_at: '2026-12-11T09:00:00.000Z', user_id: U2, commun: false };
  L['locus-projets-' + U2] = JSON.stringify({ prev: { 'p:x': JSON.stringify({ id: 'x', name: 'Projet', tasks: [] }), 'p:n': JSON.stringify({ id: 'n', name: 'Nouveau' }) }, dirty: ['p:x', 'p:n'], last: t0, own: {} });
  const sb2 = sb(); sb2.rpc = async () => ({ data: null, error: null });
  const B2 = Projets.base(sb2, U2); await B2.tirer(); await new Promise((r) => setTimeout(r, 50));
  ok('S5 la version plus récente de la base gagne sur la vieille copie', serveur['p:x'].data.tasks.length === 1 && B2.get('x').tasks.length === 1);
  ok('S6 le nouveau projet resté en attente part quand même', !!serveur['p:n'] && B2.enAttente() === 0);
  ok('S7 la vieille copie est gardée à part', JSON.parse(L['locus-projets-conflits'] || '[]').some((c) => c.cle === 'p:x'));
  // un changement normal (fait après la dernière lecture) part bien
  B2.ecrire({ id: 'x', name: 'Projet', tasks: [{ t: 'ajoutée sur Linux' }, { t: 'ajoutée ici' }] }); await B2.pousser();
  ok('S8 un changement récent part normalement', serveur['p:x'].data.tasks.length === 2);
})();
(async () => {
  await new Promise((r) => setTimeout(r, 600));
  // deux changements de suite sur le même projet, avec une lecture entre deux : le second n'est pas pris pour un conflit
  const U3 = 'u3'; L['locus-projets-' + U3] = JSON.stringify({ prev: {}, dirty: [], last: '2026-12-11T00:00:00.000Z', own: {} });
  const sb3 = sb(); sb3.rpc = async () => ({ data: null, error: null });
  const B3 = Projets.base(sb3, U3);
  B3.ecrire({ id: 'y', name: 'v1' }); await B3.pousser();
  B3.ecrire({ id: 'y', name: 'v2' }); await B3.tirer(); await B3.pousser();
  ok('S9 mon propre envoi précédent n\'est pas un conflit', serveur['p:y'].data.name === 'v2' && B3.get('y').name === 'v2');
})();
