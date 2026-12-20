// L'accueil : la file d'attente des envois (attente / envoyer / vider de index.html). node tests/accueil/t_attente.js
const fs = require('fs'), src = fs.readFileSync(__dirname + '/../../index.html', 'utf8');
const part = (deb, fin) => { const i = src.indexOf(deb), j = src.indexOf(fin, i); if (i < 0 || j < 0) throw new Error('introuvable : ' + deb); return src.slice(i, j); };
const code = part('function attente()', 'function ecrireB(');
const L = {}; const serveur = {}; let appels = 0;
global.localStorage = { getItem: (k) => (k in L ? L[k] : null), setItem: (k, v) => { L[k] = String(v); } };
Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
const sb = { from: () => ({ upsert: async (r) => { appels++; await new Promise((ok) => setTimeout(ok, 30)); serveur[r.key] = r.data; return { error: null }; } }) };
const f = new Function('sb', 'UID', 'setTimeout', 'let sync="";' + code + '; return { envoyer, vider, attente };');
const A = f(sb, 'u', setTimeout);
let sync = '';
(async () => {
  // trois objectifs enregistrés d'un coup (trois ecrireB à la suite, sans attendre)
  A.envoyer('biblio_rows', 'n:a', { t: 'Objectif principal : A' });
  A.envoyer('biblio_rows', 'n:b', { t: 'Objectif secondaire : B' });
  A.envoyer('biblio_rows', 'n:c', { t: 'Conseil : C' });
  await new Promise((ok) => setTimeout(ok, 400));
  const okk = serveur['n:a'] && serveur['n:b'] && serveur['n:c'] && A.attente().length === 0;
  console.log((okk ? 'ok  ' : 'ÉCHEC ') + 'les trois partent, file vide (' + Object.keys(serveur).join(',') + ')'); if (!okk) process.exitCode = 1;
})();
