/* Locus — le baromètre (15.12.2026) : check-in d'humeur, pour Nicolas seul. Données et règles, partagées par la page
   barometre/, l'accueil (tuile) et les Réglages.
   Tables (supabase/barometre.sql) : barometre_demandes (écrite par le serveur : trois heures au hasard par jour ; on ne les
   voit qu'une fois sonnées), barometre_reponses, barometre_reglages (les choix de « Tu fais quoi ? » et « Avec qui ? »).

   L'accès est décidé par la base (barometre_droit) ; la dernière réponse est gardée sur l'appareil. Sans droit : rien nulle part.
   Deux heures par réponse : demande_le (quand ça a sonné) et repondu_le (quand on a répondu, heure de l'appareil).

   Rattrapage (pile) : aujourd'hui, une par une. Un jour passé sans aucune réponse à une demande = une seule « journée » ;
   un jour passé avec une réponse = les autres une par une. Abandonné après LIMITE jours. Celle qui vient de sonner passe
   devant, puis de la plus ancienne à la plus récente. Un check-in spontané ne compte pas comme une réponse à une demande.
   Hors ligne d'abord : copie locale « locus-barometre-<uid> » ; ce qui n'est pas parti repart au démarrage, à la mise en
   arrière-plan et au retour du réseau (règle de synchro de Locus).
   Usage : await Barometre.tirerDroit(sb, uid) ; Barometre.visible(uid) ; const B = Barometre.creer(sb, uid) ; await B.tirer() ;
           B.pile({ devant: '2026-12-16|2' }) ; B.repondre({...}) ; B.lignesExport() */
(function () {
  'use strict';
  const LIMITE = 3, TOUT_JUSTE = 60 * 60000; /* « vient de sonner » : moins d'une heure */
  const TZ = 'Europe/Zurich';
  const CHOIX = {
    activites: [['travail', 'Travail'], ['creation', 'Création'], ['sport', 'Sport'], ['dehors', 'Dehors'], ['social', 'Social'], ['ecrans', 'Écrans'], ['lecture', 'Lecture'], ['repas', 'Repas'], ['taches', 'Tâches'], ['transport', 'Transport'], ['repos', 'Repos'], ['apprendre', 'Apprendre']],
    avec: [['seul', 'Seul'], ['partenaire', 'Partenaire'], ['amis', 'Amis'], ['famille', 'Famille'], ['collegues', 'Collègues'], ['inconnu', 'Inconnu']],
  };
  const defaut = () => ({ activites: CHOIX.activites.map(([id, nom]) => ({ id, nom })), avec: CHOIX.avec.map(([id, nom]) => ({ id, nom })) });
  const lireLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const ecrireLS = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  /* ---------- les dates, toujours à l'heure de Zurich ---------- */
  const F = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  function zurich(t) { const o = {}; F.formatToParts(new Date(t)).forEach((x) => { o[x.type] = x.value; }); return { jour: o.year + '-' + o.month + '-' + o.day, heure: o.hour + ':' + o.minute, sec: o.second }; }
  const plus = (j, n) => new Date(Date.parse(j + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

  /* ---------- l'accès ---------- */
  const KD = (uid) => 'locus-barometre-droit-' + (uid || '');
  const droit = (uid) => !!uid && lireLS(KD(uid)) === true;
  async function tirerDroit(sb, uid) {
    if (!sb || !uid || !navigator.onLine) return droit(uid);
    try {
      const { data, error } = await sb.rpc('barometre_droit');
      if (error) { if (error.code) { ecrireLS(KD(uid), null); return false; } return droit(uid); } /* SQL pas lancé, ou refus : rien à montrer */
      ecrireLS(KD(uid), data === true ? true : null); return data === true;
    } catch (e) { return droit(uid); }
  }
  /* droit ET module allumé dans Mon Locus (coupé par défaut) */
  const visible = (uid, p) => droit(uid) && !!window.LocusProfil && LocusProfil.actif(p || LocusProfil.lire(uid), 'barometre');

  function nid() { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20); }
  const COLS = ['id', 'type', 'jour', 'rang', 'demande_le', 'repondu_le', 'passee', 'humeur', 'energie', 'activites', 'avec', 'note', 'deleted'];

  function creer(sb, uid) {
    const K = 'locus-barometre-' + uid, suivre = [];
    let S = Object.assign({ dem: {}, rep: {}, attente: [], last: null, choix: null, choixLe: null, choixAttente: false }, lireLS(K) || {});
    /* une autre page de Locus (l'accueil, un autre onglet) a pu écrire : on repart de la copie de l'appareil avant chaque changement */
    let plein = false; /* l'appareil n'a plus de place : on garde tout en mémoire, sans relire une copie périmée */
    function relire() { if (plein) return; const x = lireLS(K); if (x) S = Object.assign(S, x); }
    const garder = () => { const ok = ecrireLS(K, S); plein = !ok; return ok; };
    const prevenir = () => suivre.forEach((f) => { try { f(); } catch (e) {} });
    const reponses = () => Object.values(S.rep).filter((r) => r && !r.deleted);

    /* ---------- la pile ---------- */
    function pile(o) {
      const now = (o && o.now) || Date.now(), auj = zurich(now).jour, min = plus(auj, -LIMITE), jours = {};
      Object.values(S.dem).forEach((d) => { if (d.jour >= min && d.jour <= auj && Date.parse(d.heure) <= now) (jours[d.jour] = jours[d.jour] || []).push(d); });
      const faites = {}, vraies = new Set(), journees = new Set();
      reponses().forEach((r) => { if (r.type === 'demande') { faites[r.jour + '|' + r.rang] = true; if (!r.passee) vraies.add(r.jour); } else if (r.type === 'journee') journees.add(r.jour); });
      const L = [];
      Object.keys(jours).sort().forEach((j) => {
        if (journees.has(j)) return;
        const reste = jours[j].filter((d) => !faites[j + '|' + d.rang]).sort((a, b) => a.rang - b.rang); if (!reste.length) return;
        if (j === auj || vraies.has(j)) reste.forEach((d) => L.push({ type: 'demande', cle: j + '|' + d.rang, jour: j, rang: d.rang, demande_le: d.heure }));
        else L.push({ type: 'journee', cle: j, jour: j });
      });
      /* celle qu'on vient de toucher, sinon celle qui vient de sonner, passe devant */
      const dv = o && o.devant; let i = dv ? L.findIndex((x) => x.cle === dv || (x.type === 'journee' && x.jour === String(dv).split('|')[0])) : -1;
      if (i < 0) for (let k = L.length - 1; k >= 0; k--) if (L[k].type === 'demande' && now - Date.parse(L[k].demande_le) < TOUT_JUSTE) { i = k; break; }
      if (i > 0) L.unshift(L.splice(i, 1)[0]);
      return L;
    }

    /* ---------- répondre, corriger, effacer ---------- */
    function poser(r) { relire(); S.rep[r.id] = r; if (!S.attente.includes(r.id)) S.attente.push(r.id); const ok = garder(); prevenir(); const p = envoyer(); return { ok, p }; }
    function repondre(x) {
      const t = new Date(x.now || Date.now()).toISOString(), dem = x.type === 'demande', v = !x.passee;
      return poser({ id: nid(), type: x.type, jour: x.jour || zurich(t).jour, rang: dem ? x.rang : null, demande_le: dem ? x.demande_le : null, repondu_le: t, passee: !!x.passee,
        humeur: v ? x.humeur : null, energie: v ? x.energie : null, activites: v ? (x.activites || []) : [], avec: v ? (x.avec || []) : [], note: v && String(x.note || '').trim() ? String(x.note).trim() : null, deleted: false });
    }
    /* corriger garde les deux heures d'origine */
    function corriger(id, x) { const r = S.rep[id]; if (!r) return null; return poser(Object.assign({}, r, { humeur: x.humeur, energie: x.energie, activites: x.activites || [], avec: x.avec || [], note: String(x.note || '').trim() || null })); }
    function effacer(id) { const r = S.rep[id]; if (!r) return null; return poser(Object.assign({}, r, { deleted: true })); }

    /* ---------- les choix ---------- */
    function choix() { const d = defaut(), c = S.choix || {}; return { activites: Array.isArray(c.activites) ? c.activites : d.activites, avec: Array.isArray(c.avec) ? c.avec : d.avec }; }
    function garderChoix(c) { relire(); S.choix = { activites: c.activites, avec: c.avec }; S.choixLe = new Date().toISOString(); S.choixAttente = true; garder(); prevenir(); return envoyer(); }
    const nomChoix = (g, id) => { const x = choix()[g].find((y) => y.id === id) || defaut()[g].find((y) => y.id === id); return x ? x.nom : id; };

    /* ---------- la synchro ---------- */
    let enCours = null, encore = false;
    function envoyer() { if (enCours) { encore = true; return enCours; } enCours = (async () => { let ok; do { encore = false; ok = await unEnvoi(); } while (encore && ok); return ok; })().finally(() => { enCours = null; }); return enCours; }
    async function unEnvoi() {
      if (!sb || !navigator.onLine) return false;
      relire();
      for (const id of S.attente.slice()) {
        const r = S.rep[id]; if (!r) { S.attente = S.attente.filter((x) => x !== id); continue; }
        const env = { user_id: uid }, txt = JSON.stringify(r); COLS.forEach((c) => { env[c] = r[c] === undefined ? null : r[c]; });
        let error; try { ({ error } = await sb.from('barometre_reponses').upsert(env, { onConflict: 'user_id,id' })); } catch (e) { return false; }
        relire();
        if (error && error.code === '23505') { /* déjà répondu depuis un autre appareil : la base gagne, la copie est gardée de côté */
          ecrireLS('locus-barometre-conflits', (lireLS('locus-barometre-conflits') || []).concat([S.rep[id]]).slice(-50)); delete S.rep[id]; S.attente = S.attente.filter((x) => x !== id); garder(); setTimeout(() => tirer(), 0); /* lire celle de l'autre appareil */ continue; }
        if (error) return false;
        if (JSON.stringify(S.rep[id]) === txt) S.attente = S.attente.filter((x) => x !== id); else encore = true; garder();
      }
      if (S.choixAttente) { const le = S.choixLe; let error; try { ({ error } = await sb.from('barometre_reglages').upsert({ user_id: uid, data: Object.assign({}, S.choix, { le }) }, { onConflict: 'user_id' })); } catch (e) { return false; } if (error) return false; relire(); if (S.choixLe === le) { S.choixAttente = false; garder(); } }
      prevenir(); return true;
    }
    async function pages(faire) { const out = []; for (let de = 0; ; de += 1000) { const { data, error } = await faire(de, de + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) return out; } }
    /* tout : toutes les demandes (export) ; sinon seulement les derniers jours, ce qui suffit à la pile */
    async function tirer(tout) {
      if (!sb || !navigator.onLine) return false;
      try {
        await envoyer();
        const min = plus(zurich(Date.now()).jour, -(LIMITE + 4)), depuis = S.last ? new Date(Date.parse(S.last) - 60000).toISOString() : null;
        const [dem, rep, reg] = await Promise.all([
          pages((a, z) => { let q = sb.from('barometre_demandes').select('jour,rang,heure').order('heure', { ascending: true }).range(a, z); if (!tout) q = q.gte('jour', min); return q; }),
          pages((a, z) => { let q = sb.from('barometre_reponses').select('*').order('updated_at', { ascending: true }).range(a, z); if (depuis) q = q.gte('updated_at', depuis); return q; }),
          sb.from('barometre_reglages').select('data').eq('user_id', uid).maybeSingle(),
        ]);
        relire();
        dem.forEach((d) => { S.dem[d.jour + '|' + d.rang] = { jour: d.jour, rang: d.rang, heure: d.heure }; });
        rep.forEach((r) => { if (!S.attente.includes(r.id)) { const x = {}; COLS.forEach((c) => { x[c] = r[c]; }); S.rep[r.id] = x; } if (!S.last || Date.parse(r.updated_at) > Date.parse(S.last)) S.last = r.updated_at; });
        const c = reg && !reg.error && reg.data && reg.data.data; if (c && !S.choixAttente && (c.activites || c.avec)) { S.choix = { activites: c.activites, avec: c.avec }; S.choixLe = c.le || null; }
        garder(); prevenir(); return true;
      } catch (e) { return false; }
    }
    addEventListener('online', () => tirer());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') envoyer(); else tirer(); });

    /* ---------- l'export : une ligne par réponse, plus les demandes restées sans réponse ---------- */
    function lignesExport(now) {
      const attend = new Set(), P = pile({ now }), out = []; const jourAttend = new Set(P.filter((x) => x.type === 'journee').map((x) => x.jour)); P.forEach((x) => attend.add(x.cle));
      const R = reponses(), fait = new Set(R.filter((r) => r.type === 'demande').map((r) => r.jour + '|' + r.rang)), journees = new Set(R.filter((r) => r.type === 'journee').map((r) => r.jour));
      R.forEach((r) => out.push({ type: r.type, statut: r.passee ? 'passée' : 'répondu', jour: r.jour, demande_le: r.demande_le || null, repondu_le: r.repondu_le,
        retard_min: r.demande_le ? Math.max(0, Math.round((Date.parse(r.repondu_le) - Date.parse(r.demande_le)) / 60000)) : null, humeur: r.humeur, energie: r.energie,
        activites: (r.activites || []).map((x) => nomChoix('activites', x)), avec: (r.avec || []).map((x) => nomChoix('avec', x)), note: r.note || null }));
      Object.entries(S.dem).forEach(([k, d]) => { if (fait.has(k)) return; out.push({ type: 'demande', statut: journees.has(d.jour) ? 'remplacée par la journée' : attend.has(k) || jourAttend.has(d.jour) ? 'en attente' : 'sans réponse',
        jour: d.jour, demande_le: d.heure, repondu_le: null, retard_min: null, humeur: null, energie: null, activites: [], avec: [], note: null }); });
      const t = (x) => x.demande_le ? Date.parse(x.demande_le) : x.type === 'journee' ? Date.parse(x.jour + 'T23:00:00Z') : Date.parse(x.repondu_le);
      return out.sort((a, b) => t(a) - t(b));
    }
    const local = (t) => { if (!t) return ''; const z = zurich(t); return z.jour + ' ' + z.heure + ':' + z.sec; };
    function csv(now) {
      const C = ['type', 'statut', 'jour', 'demande_le', 'repondu_le', 'retard_min', 'humeur', 'energie', 'activites', 'avec', 'note'];
      const c = (v) => { const s = v == null ? '' : String(v); return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      return '﻿' + [C.join(';')].concat(lignesExport(now).map((x) => C.map((k) => c(/_le$/.test(k) ? local(x[k]) : Array.isArray(x[k]) ? x[k].join(', ') : x[k])).join(';'))).join('\r\n') + '\r\n';
    }
    const json = (now) => JSON.stringify({ app: 'Locus, Le baromètre', exporte_le: new Date(now || Date.now()).toISOString(), heures: 'UTC (ISO 8601)', lignes: lignesExport(now) }, null, 2);

    return { pile, repondre, corriger, effacer, choix, garderChoix, nomChoix, envoyer, tirer, reponses, csv, json, lignesExport, get: (id) => S.rep[id], enAttente: () => S.attente.length + (S.choixAttente ? 1 : 0), surChangement: (f) => suivre.push(f) };
  }
  window.Barometre = { LIMITE, TOUT_JUSTE, droit, tirerDroit, visible, creer, zurich, plus, nid };
})();
