/* Locus — le Calendrier (27.11.2026 ; cahier « Locus pour Chloé », ordre de construction point 4, logique commune point 6).
   Un seul calendrier, trois vues de la même chose : la semaine « simple » (matin / après-midi), la semaine en heures, le mois.
   Tout élément a un jour, et en option un moment (matin / après-midi) OU une heure précise (qui gagne).

   Ce module ne déménage rien : chaque chose reste où elle vit, il la lit et l'écrit là.
     Proton      fonction « calendriers » (lecture seule)                     src 'x'
     projets     p.days, p.weeks (table rows, par Projets.base) ; créneaux       src 'p'
                 h:<semaine>.p['<projet>|<date>'] = [{h:'HH:MM', min, m?}]
                 m = 'matin' | 'aprem' (27.11) : posé sur une demi-journée, sans heure précise. Un ancien créneau
                 08:00 ou 13:30 de 4 h (Établi, 25.11) compte aussi comme une demi-journée.
     séances     carnet logs/<semaine>.sessions[id].day (0…6), lues dans locus/semaines ; heure h.f[id] = 'HH:MM'   src 'f'
     tâches      biblio_rows n:<id> de la racine « taches » : n.jour ; heure h.t[id] = 'HH:MM'                     src 't'
     événements  table locus_evenements (supabase/calendrier.sql)                                                  src 'e'
     échéances   p.due des projets, due des tâches des projets et des domaines (27.11), en lecture : une échéance
                 n'est pas un placement (elle se change dans l'Établi)                                             src 'd'
   Le moment d'une séance ou d'une tâche (sans heure) : h:<semaine>.m = {'f:<id>':'matin', 't:<id>':'aprem'}
   (à part, pour que les anciens lecteurs de h.f / h.t, qui attendent 'HH:MM', ne cassent pas). Choisir un moment efface
   l'heure, et l'inverse.
   Les écritures dans h:<semaine> relisent la ligne avant d'écrire (comme l'Établi, hEdit) : un autre appareil n'est pas écrasé.

   Utilisation :
     const C = Calendrier.creer({ sb, uid, PB, url: SB_URL, cle: SB_KEY, toast });
     const V = C.monter(document.getElementById('cal'), { vue: 'simple', semaine: '2026-W48', placer: 'tout', ouvrir(el){…}, vide(q){…} });
     C.surChangement(() => V.dessiner()); await C.charger(de, a);
   Plus tard (garder la place) : modèles UMA (colonnes modele, modele_role, decalage_min) et rappels (colonne rappels). */
(function () {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const a = String(s).split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
  const plusJ = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const ecart = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  function wkKey(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const dn = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dn + 3); const y = t.getUTCFullYear(); const f = new Date(Date.UTC(y, 0, 4)); const w = 1 + Math.round(((t - f) / 864e5 - 3 + ((f.getUTCDay() + 6) % 7)) / 7); return y + '-W' + pad(w); }
  const wkDe = (s) => wkKey(parse(s));
  const lundi = (k) => window.Projets.lundi(k);
  const wkNum = (k) => Number(String(k).split('-W')[1]);
  const jIdx = (s) => (parse(s).getDay() + 6) % 7;
  const auj = () => iso(new Date());
  const JOURS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MOIS_L = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const H0 = 7, H1 = 22, PLAGE = H1 - H0, DEMI = 750; /* 12:30 : la limite matin / après-midi (comme le Planning de l'Établi) */
  const MOMENT_H = { matin: '08:00', aprem: '13:30' }, MOMENT_L = { matin: 'matin', aprem: 'après-midi' };
  const DUREE = { p: 240, f: 60, t: 60, e: 60, x: 60 }, DEFAUT = { p: '08:00', f: '18:00', t: '13:00', e: '09:00', x: '09:00' };
  /* les 5 types de Chloé (cahier des charges, 22.11) ; couleurs de données par type */
  const TYPES = [['activite', 'Activité', '#9BD08F'], ['job', 'Job', '#D6B15E'], ['rdv', 'Rendez-vous', '#8EC9EE'], ['projet', 'Projet', '#C3B6DF'], ['tache', 'Tâche', '#E7A6C8'],
    ['conge', 'Congé', '#B8B4AE'], ['admin', 'Admin', '#7EA6D8']]; /* congé et admin : 29.11 (règles, Admin) */
  const TYPE_N = Object.fromEntries(TYPES.map((t) => [t[0], t[1]])), TYPE_C = Object.fromEntries(TYPES.map((t) => [t[0], t[2]]));
  const COUL_CAL = ['#8EC9EE', '#E8826F', '#9BD08F', '#F2C230', '#C3B6DF', '#E7A6C8', '#D6B15E'];
  const COUL_FORGE = '#8DBA88';
  const enMin = (s) => { const m = /^(\d\d):(\d\d)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const hhmm = (x) => pad(Math.floor(x / 60)) + ':' + pad(x % 60);
  const hCourt = (s) => (s ? String(+s.slice(0, 2)) + ':' + s.slice(3, 5) : '');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const copie = (o) => JSON.parse(JSON.stringify(o || {}));
  const msg = (e) => (e && e.message) || String(e);
  const nouvelId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(16) + Math.random().toString(16).slice(2) + '0000-0000-0000-0000').replace(/-/g, '').slice(0, 32);
  const momentDe = (debut) => (enMin(debut) < DEMI ? 'matin' : 'aprem');
  const fmtMin = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + pad(m % 60) : '') : m + ' min');
  function semainesEntre(d0, d1) { const out = []; for (let d = iso(parse(lundi(wkDe(d0)))); d <= d1; d = plusJ(d, 7)) out.push(wkDe(d)); return out; }
  function normL(v) { if (Array.isArray(v)) return v.filter((x) => x && x.h).map((x) => Object.assign({}, x)); if (typeof v === 'string') return [{ h: v, min: 240 }]; return []; }
  /* un créneau de projet → { moment, debut, min } */
  function lireCreneau(c) {
    if (typeof c === 'string') c = { h: c, min: 240 }; if (!c || !c.h) return null; const min = c.min || 240;
    if (c.m === 'matin' || c.m === 'aprem') return { moment: c.m, debut: null, min };
    if (min === 240 && (c.h === '08:00' || c.h === '13:30')) return { moment: c.h === '08:00' ? 'matin' : 'aprem', debut: null, min };
    return { moment: null, debut: c.h, min };
  }
  function ecrireCreneau(q, min) { if (q.debut) return { h: q.debut, min: min || 240 }; if (q.moment) return { h: MOMENT_H[q.moment], min: 240, m: q.moment }; return null; }
  /* l'heure ou le moment d'une séance / tâche dans h:<semaine> */
  function setQ(h, g, id, q) {
    h[g] = h[g] || {}; h.m = h.m || {};
    if (q && q.debut) h[g][id] = q.debut; else delete h[g][id];
    if (q && !q.debut && q.moment) h.m[g + ':' + id] = q.moment; else delete h.m[g + ':' + id];
  }
  const clair = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };

  /* ================================ les données ================================ */
  function creer(o) {
    const sb = o.sb, uid = o.uid, PB = o.PB, toast = o.toast || (() => {});
    const LS = 'locus-cal-' + uid, ATT = 'locus-cal-attente-' + uid;
    let S = { H: {}, T: {}, F: null, L: {}, EV: {}, O: {}, PX: { ev: [], cals: [], de: '', a: '', le: '', err: '', erreurs: [] } };
    let evAbsent = false, erreur = '', pxEn = false;
    try { const c = JSON.parse(localStorage.getItem(LS) || 'null'); if (c) S = Object.assign(S, c); } catch (e) {}
    const ecoute = []; const prevenir = () => ecoute.forEach((f) => { try { f(); } catch (e) {} });
    function garder() {
      try { const ks = Object.keys(S.H).sort().slice(-16), H = {}; ks.forEach((k) => { H[k] = S.H[k]; }); localStorage.setItem(LS, JSON.stringify(Object.assign({}, S, { H }))); } catch (e) {}
    }
    const enLigne = () => !!sb && navigator.onLine !== false;
    const attente = () => { try { return JSON.parse(localStorage.getItem(ATT) || '[]'); } catch (e) { return []; } };
    const setAttente = (L) => { try { localStorage.setItem(ATT, JSON.stringify(L)); } catch (e) {} };
    const enAttente = (N) => attente().includes(N);

    function forge() { let loc = null; try { loc = JSON.parse(localStorage.getItem('locus-forge') || 'null'); } catch (e) {} if (loc && (!S.F || String(loc.le) > String(S.F.le))) return loc; return S.F; }
    /* les séances publiées par la Forge (locus/semaines), avec le jour lu dans le carnet de la semaine (logs/<semaine>) :
       c'est lui qui fait foi, et il est à jour même si la Forge n'a pas été rouverte depuis un placement */
    const seances = (N) => { const f = forge(), L = (f && f.semaines && f.semaines[N]) || [], lg = S.L && S.L[N];
      if (!lg) return L;
      return L.map((s) => { const c = lg[s.id]; if (!c) return s; const y = Object.assign({}, s); if (typeof c.day === 'number') y.day = c.day; else delete y.day; if (c.done) y.done = true; return y; }); };
    const H = (N) => S.H[N] || {};
    const creneaux = (N, pid, d) => { const v = (H(N).p || {})[pid + '|' + d]; return v == null ? null : normL(v); };

    /* ---------- lecture ---------- */
    async function charger(d0, d1, force) {
      if (!enLigne()) { prevenir(); return; }
      const ks = semainesEntre(d0, d1), t = [];
      t.push(sb.from('biblio_rows').select('key,data,deleted').in('key', ks.map((k) => 'h:' + k)).then(({ data, error }) => {
        if (error) throw error; ks.forEach((k) => { if (enAttente(k)) return; const r = (data || []).find((x) => x.key === 'h:' + k); S.H[k] = r && !r.deleted && r.data ? r.data : {}; }); }));
      t.push(sb.from('biblio_rows').select('key,data').like('key', 'n:%').eq('deleted', false).eq('data->>p', 'taches').then(({ data, error }) => {
        if (error) throw error; const T = {}; (data || []).forEach((r) => { if (r.data && r.data.id && !r.data.a) T[r.data.id] = r.data; }); S.T = T; }));
      t.push(sb.from('carnet').select('data,deleted').eq('key', 'locus/semaines').maybeSingle().then(({ data, error }) => { if (!error && data && !data.deleted && data.data) S.F = data.data; }));
      t.push(sb.from('carnet').select('key,data,deleted').in('key', ks.map((k) => 'logs/' + k)).then(({ data, error }) => {
        if (error) return; S.L = S.L || {}; ks.forEach((k) => { const r = (data || []).find((x) => x.key === 'logs/' + k); S.L[k] = r && !r.deleted && r.data ? r.data.sessions || {} : {}; }); }));
      t.push(chargerEv(d0, d1));
      t.push(lirePartage());
      t.push(sb.from('rows').select('key,data,deleted').like('key', 'o:%').then(({ data, error }) => { if (error) return; const O = {}; (data || []).forEach((r) => { if (!r.deleted && r.data && r.data.s) O[r.data.id || r.key.slice(2)] = Object.assign({ id: r.key.slice(2) }, r.data); }); S.O = O; }));
      if (PB && PB.tirer) t.push(PB.tirer());
      try { await Promise.all(t); erreur = ''; } catch (e) { erreur = msg(e); }
      garder(); prevenir(); vider();
      chargerProton(d0, d1, force);
    }
    const norm = (r) => Object.assign({}, r, { debut: r.debut ? String(r.debut).slice(0, 5) : null, options: r.options || {} });
    /* lignes à deux (10.12, supabase/partage.sql) : partage_droit() → { moi, proprio, autre, noms, partage, ouvert } ou null.
       Null (fonction absente, pas membre, ou pas encore ouvert pour l'autre membre) = rien ne change : pas de choix d'agenda,
       pas de cœur. Une ligne commune garde son propriétaire (user_id) quand on la réécrit. */
    let PD = null, pdLu = null;
    function lirePartage() {
      if (!pdLu) pdLu = (async () => { try { const { data, error } = await sb.rpc('partage_droit'); PD = !error && data && data.moi ? data : null; } catch (e) { PD = null; } })();
      return pdLu;
    }
    const nomDe = (u) => (PD && PD.noms && PD.noms[u]) || (u === uid ? 'Moi' : '');
    /* une ligne de projet / domaine commune : marquée commune, ou le domaine commun (d:tmnous), ou un projet de ce domaine */
    const ligneCommune = (l, ou) => !!(l && ((PB && PB.commun && PB.commun(ou)) || l.commun || ou === 'd:tmnous' || l.parent === 'tmnous' || l.domain === 'tmnous')); /* PB.commun : commun/projets.js (10.12) */
    async function chargerEv(d0, d1) {
      const de = plusJ(d0, -62);
      const { data, error } = await sb.from('locus_evenements').select('*').eq('deleted', false).gte('jour', de).lte('jour', d1);
      if (error) { if (/locus_evenements|schema cache|does not exist|relation/i.test(error.message || '')) { evAbsent = true; return; } throw error; }
      evAbsent = false;
      Object.keys(S.EV).forEach((id) => { const r = S.EV[id]; if (r.jour >= de && r.jour <= d1) delete S.EV[id]; });
      (data || []).forEach((r) => { S.EV[r.id] = norm(r); });
      /* les séries (P-09) commencées avant : relues à part */
      Object.keys(S.EV).forEach((id) => { const r = S.EV[id]; if (r.jour < de && repeteDe(r)) delete S.EV[id]; });
      const rs = await sb.from('locus_evenements').select('*').eq('deleted', false).lt('jour', de).not('options->>repete', 'is', null);
      if (!rs.error) (rs.data || []).forEach((r) => { if (repeteDe(r)) S.EV[r.id] = norm(r); });
    }
    async function chargerProton(d0, d1, force) {
      if (!enLigne() || pxEn) return;
      const P0 = S.PX || {};
      if (!force && P0.de && P0.de <= d0 && P0.a >= d1 && !P0.err && Date.now() - Date.parse(P0.le || 0) < 5 * 60000) return;
      if (ecart(d0, d1) > 119) d1 = plusJ(d0, 119);
      pxEn = true; prevenir();
      const P = { ev: P0.ev || [], cals: P0.cals || [], de: d0, a: d1, le: new Date().toISOString(), err: '', erreurs: [] };
      try {
        const { data, error } = await sb.from('locus_calendriers').select('id,nom,couleur').order('cree');
        if (error) throw new Error(/locus_calendriers|schema cache|does not exist/i.test(error.message || '') ? 'Lance d’abord supabase/calendriers.sql dans Supabase' : error.message);
        P.cals = data || [];
        if (P.cals.length) {
          const ses = (await sb.auth.getSession()).data.session; if (!ses) throw new Error('pas connecté');
          const r = await fetch(o.url + '/functions/v1/calendriers?de=' + d0 + '&a=' + d1, { headers: { Authorization: 'Bearer ' + ses.access_token, apikey: o.cle } });
          if (r.status === 404) throw new Error('Crée d’abord la fonction « calendriers » dans Supabase');
          const j = await r.json().catch(() => ({ erreur: 'réponse illisible (' + r.status + ')' }));
          if (!r.ok || j.erreur) throw new Error(j.erreur || 'erreur ' + r.status);
          P.ev = j.ev || []; P.erreurs = j.erreurs || [];
        } else P.ev = [];
      } catch (e) { P.err = msg(e); P.de = P0.de || ''; P.a = P0.a || ''; P.le = P0.le || ''; }
      S.PX = P; pxEn = false; garder(); prevenir();
    }
    /* ---------- annuler / refaire (P-08, inventaire du 08.12 ; commun/annuler.js) ----------
       Seulement quand la page le demande (o.annuler : la page du calendrier ; l'Établi et la routine ont le leur).
       Chaque écriture note l'état d'avant de ce qu'elle touche : créneaux (biblio_rows h:<semaine>), tâches libres (n:),
       projets et domaines (rows p: / d:), congés (rows o:), séances de la Forge (carnet logs/<semaine>, leurs sessions),
       événements (ev|<id>). Un geste (un glisser, un coche…) = un pas. */
    let rejeu = false;
    function lireU(k) {
      const i = k.indexOf('|'), t = k.slice(0, i), c = k.slice(i + 1);
      if (t === 'ev') return S.EV[c] ? copie(S.EV[c]) : null;
      if (t === 'biblio_rows') return c.startsWith('h:') ? copie(S.H[c.slice(2)] || {}) : S.T[c.slice(2)] ? copie(S.T[c.slice(2)]) : null;
      if (t === 'carnet') return { sessions: copie((S.L || {})[c.replace('logs/', '')] || {}) };
      if (t === 'rows') return c.startsWith('o:') ? (S.O && S.O[c.slice(2)] ? copie(S.O[c.slice(2)]) : null) : ((x) => (x ? copie(x) : null))(ligneDe(c));
      return null;
    }
    const UN = o.annuler && window.LocusAnnuler ? window.LocusAnnuler.creer({ lire: lireU, remettre: (M) => { remettreU(M); }, message: toast }) : null;
    function noterU(k, v) { if (!UN || rejeu) return; UN.noter(k, v === undefined ? lireU(k) : v); }
    function pbEcrire(l, ou) { noterU('rows|' + (ou || ((window.Projets && window.Projets.estDomaine(l) ? 'd:' : 'p:') + l.id))); PB.ecrire(l); }
    async function remettreU(M) {
      rejeu = true;
      try {
        for (const [k, v] of M) {
          const i = k.indexOf('|'), t = k.slice(0, i), c = k.slice(i + 1);
          if (t === 'ev') { if (v) await ecrireEv(v); else if (S.EV[c]) await ecrireEv(Object.assign({}, S.EV[c], { deleted: true })); }
          else if (t === 'biblio_rows' && c.startsWith('h:')) { S.H[c.slice(2)] = v || {}; garder(); await envoyerH(c.slice(2)); }
          else if (t === 'biblio_rows') { const { error } = await sb.from('biblio_rows').upsert({ user_id: uid, key: c, data: v, deleted: !v }, { onConflict: 'user_id,key' }); if (error) throw error; if (v) S.T[c.slice(2)] = v; else delete S.T[c.slice(2)]; }
          else if (t === 'carnet') { const N = c.replace('logs/', ''), ss = (v && v.sessions) || {}; await modifLigne('carnet', c, (log) => { log.sessions = copie(ss); });
            S.L = S.L || {}; S.L[N] = ss; (seances(N) || []).forEach((x) => forgeLocale(N, x.id, ss[x.id] && typeof ss[x.id].day === 'number' ? ss[x.id].day : null)); }
          else if (t === 'rows' && c.startsWith('o:')) { const { error } = await sb.from('rows').upsert({ user_id: uid, key: c, data: v, deleted: !v }, { onConflict: 'user_id,key' }); if (error) throw error;
            const O = Object.assign({}, S.O); if (v) O[c.slice(2)] = v; else delete O[c.slice(2)]; S.O = O; }
          else if (t === 'rows' && v) await ecrireLigne(c, v);
        }
      } catch (e) { toast('Pas remis : ' + msg(e)); }
      rejeu = false; garder(); prevenir();
    }
    /* ---------- congés et agendas (inventaire du 08.12 : repris du Planning de l'Établi, qui pourra retirer son onglet) ----------
       Congés : lignes o:<id> de rows, { id, s, e, l } (les mêmes que l'Établi : jours hachurés, jours ouvrables).
       Agendas : la table locus_calendriers (nom, couleur ; le lien de partage reste en base, on ne le relit pas). */
    const conges = () => Object.values(S.O || {}).filter((x) => x && x.s).sort((a, b) => String(a.s).localeCompare(String(b.s)));
    const congeLe = (d) => conges().filter((x) => d >= x.s && d <= (x.e || x.s)).map((x) => x.l || 'Congé').join(', ');
    async function ajouterConge(d0, d1, l) {
      if (!d0) return false; d1 = d1 || d0; if (d1 < d0) [d0, d1] = [d1, d0];
      const id = 'o' + Date.now(), x = { id, s: d0, e: d1, l: String(l || '').trim() || 'Congé' }; noterU('rows|o:' + id);
      try { if (!enLigne()) throw new Error('pas de réseau'); const { error } = await sb.from('rows').upsert({ user_id: uid, key: 'o:' + id, data: x, deleted: false }, { onConflict: 'user_id,key' }); if (error) throw error; }
      catch (e) { toast('Pas enregistré : ' + msg(e)); return false; }
      S.O = Object.assign({}, S.O, { [id]: x }); garder(); prevenir(); return true;
    }
    async function retirerConge(id) {
      noterU('rows|o:' + id);
      try { if (!enLigne()) throw new Error('pas de réseau'); const { error } = await sb.from('rows').upsert({ user_id: uid, key: 'o:' + id, data: null, deleted: true }, { onConflict: 'user_id,key' }); if (error) throw error; }
      catch (e) { toast('Pas retiré : ' + msg(e)); return false; }
      const O = Object.assign({}, S.O); delete O[id]; S.O = O; garder(); prevenir(); return true;
    }
    /* P-25 (inventaire du 08.12) : rappels par défaut par type d'événement (profil rappelsType = { rdv: [30], … } ; rien par défaut) */
    const rapDefaut = (ty) => { const L = (profil().rappelsType || {})[ty]; return Array.isArray(L) ? L.filter((m) => typeof m === 'number' && m >= 0).slice() : []; };
    const relireProton = () => { const P = S.PX || {}; const d0 = P.de || lundi(wkDe(auj())), d1 = P.a || plusJ(d0, 6); return chargerProton(d0, d1, true); };
    async function agenda(action, x) {
      try {
        if (!enLigne()) throw new Error('pas de réseau');
        let r;
        if (action === 'ajouter') { const n = (S.PX.cals || []).length; r = await sb.from('locus_calendriers').insert({ nom: x.nom, url: x.url, couleur: x.couleur || COUL_CAL[n % COUL_CAL.length] }); }
        else if (action === 'changer') r = await sb.from('locus_calendriers').update(x.champs).eq('id', x.id);
        else if (action === 'retirer') r = await sb.from('locus_calendriers').delete().eq('id', x.id);
        if (r && r.error) throw r.error;
      } catch (e) { toast(/locus_calendriers|schema cache|does not exist/i.test(msg(e)) ? 'Lance d’abord supabase/calendriers.sql dans Supabase' : 'Pas enregistré : ' + msg(e)); return false; }
      if (action === 'changer') { const c = (S.PX.cals || []).find((c2) => c2.id === x.id); if (c) Object.assign(c, x.champs); prevenir(); }
      await relireProton(); return true;
    }
    const coulCal = (id) => { const L = (S.PX && S.PX.cals) || [], i = L.findIndex((c) => c.id === id), c = i >= 0 ? L[i] : null; return (c && c.couleur) || COUL_CAL[Math.max(0, i) % COUL_CAL.length]; };

    /* ---------- les éléments ---------- */
    let nK = 0;
    function el(x) { x.k = 'k' + (++nK); x.mobile = x.src !== 'x' && x.src !== 'd' && !x.lie; return x; }
    /* P-09 (inventaire du 08.12) : répétitions. options.repete = { f: 'jour' | 'semaine' | '2semaines' | 'mois', fin?: 'AAAA-MM-JJ',
       sauf?: [jours] } ; la ligne garde son premier jour (jour) ; chaque occurrence est montrée ce jour-là. Glisser une occurrence
       la sort de la série (une copie à part, son jour ajouté à sauf). Modifier dans la fiche change toute la série. */
    const REP = ['jour', 'semaine', '2semaines', 'mois', 'an'];
    const repeteDe = (r) => { const x = r && r.options && r.options.repete; return x && REP.includes(x.f) && !r.modele ? x : null; };
    function tombe(r, rp, d) {
      if (d < r.jour || (rp.fin && d > rp.fin) || (rp.sauf || []).includes(d)) return false;
      const n = ecart(r.jour, d);
      return rp.f === 'jour' ? true : rp.f === 'semaine' ? n % 7 === 0 : rp.f === '2semaines' ? n % 14 === 0 : rp.f === 'an' ? d.slice(5) === r.jour.slice(5) : parse(d).getDate() === parse(r.jour).getDate();
    }
    /* tous les éléments entre deux dates (incluses) ; ceux « toute la semaine » ont sem = '<semaine>' et pas de jour */
    function elements(d0, d1, o2) {
      o2 = o2 || {}; const out = [], ks = semainesEntre(d0, d1), dans = (d) => d >= d0 && d <= d1;
      const P_ = PB ? PB.liste().filter((p) => !p.closed) : [];
      P_.forEach((p) => {
        const titre = ((p.emoji || '') + ' ' + (p.name || '')).trim(), coul = p.color || null;
        (p.days || []).filter(dans).forEach((d) => {
          const L = creneaux(wkDe(d), p.id, d);
          if (!L || !L.length) { out.push(el({ src: 'p', id: p.id, jour: d, idx: -1, titre, coul, moment: null, debut: null, min: DUREE.p })); return; }
          L.forEach((c, idx) => { const q = lireCreneau(c); if (q) out.push(el({ src: 'p', id: p.id, jour: d, idx, titre, coul, moment: q.moment, debut: q.debut, min: q.min })); });
        });
        (p.weeks || []).filter((k) => ks.includes(k)).forEach((k) => out.push(el({ src: 'p', id: p.id, sem: k, titre, coul, min: DUREE.p })));
      });
      /* échéances : projets et tâches datées (champ due), pas les projets en idée, pas les tâches faites */
      if (PB) {
        P_.filter((p) => p.due && !p.later && dans(String(p.due).slice(0, 10))).forEach((p) => out.push(el({ src: 'd', id: p.id, jour: String(p.due).slice(0, 10), titre: ((p.emoji || '') + ' ' + p.name).trim(), coul: p.color || null, ech: 'projet' })));
        const taches = (h, dom) => { const L = h.tasks || []; L.forEach((x, i) => { if (!x || !x.due || x.d || window.Projets.estSection(x) || window.Projets.estEtape(L, i)) return; const d = String(x.due).slice(0, 10); if (!dans(d)) return;
          out.push(el({ src: 'd', id: h.id, dom, jour: d, titre: x.t || '', coul: h.color || null, ech: 'tache', de: ((h.emoji || '') + ' ' + (h.name || '')).trim(), ou: (dom ? 'd:' : 'p:') + h.id, ti: x.id || null, i, t: x.t || '' })); }); };
        P_.filter((p) => !p.later).forEach((p) => taches(p, false));
        (PB.domaines ? PB.domaines() : []).filter((d) => d && !d.closed).forEach((d) => taches(d, true));
      }
      /* tâches de projets et de domaines avec un jour (07.12) : à cocher ce jour-là ; pas faites et passées = en retard */
      tachesLignes((x) => !!x.jour).forEach((x) => { if (dans(x.jour)) out.push(Object.assign(x, { retard: !x.fait && x.jour < auj() })); });
      ks.forEach((N) => {
        const m = lundi(N), Hm = H(N).m || {}, Hf = H(N).f || {};
        seances(N).forEach((s) => {
          if (typeof s.day !== 'number') return; const d = plusJ(m, s.day); if (!dans(d)) return;
          const debut = typeof Hf[s.id] === 'string' ? Hf[s.id] : null;
          out.push(el({ src: 'f', id: s.id, semaine: N, jour: d, titre: s.t || 'Séance', coul: COUL_FORGE, min: s.min || 60, debut, moment: debut ? null : Hm['f:' + s.id] || null, fait: !!s.done }));
        });
      });
      Object.values(S.T).forEach((n) => {
        if (!n.jour || n.m2 || !dans(n.jour)) return; const h = H(wkDe(n.jour)), debut = typeof (h.t || {})[n.id] === 'string' ? h.t[n.id] : null;
        out.push(el({ src: 't', id: n.id, jour: n.jour, titre: n.t || '', min: DUREE.t, debut, moment: debut ? null : (h.m || {})['t:' + n.id] || null, fait: !!n.x, imp: !!n.imp }));
      });
      Object.values(S.EV).forEach((r) => {
        if (r.deleted) return; const rp = repeteDe(r), f = rp ? (rp.fin && rp.fin < d1 ? rp.fin : d1) : r.jusqu_au || r.jour, multi = !rp && f > r.jour;
        const ag = r.commun ? null : agendaDe(r); if (ag && ag.cache && !o2.tout) return;
        for (let d = rp && r.jour < d0 ? d0 : r.jour; d <= f; d = plusJ(d, 1)) {
          if (!dans(d) || (rp && !tombe(r, rp, d))) continue;
          const lie = !!r.modele && r.modele_role !== 'ancre', pid = r.lien && r.lien.projet, pj = pid && PB ? PB.get(pid) : null;
          /* plusieurs jours à une heure (11.12) : « 18:00 » le premier jour, « → 16:00 » le dernier */
          const hm = multi && r.debut ? (d === r.jour ? hCourt(r.debut) + ' ' : d === f && r.options && r.options.fin ? '→ ' + hCourt(r.options.fin) + ' ' : '') : '';
          out.push(el({ src: 'e', id: r.id, jour: d, projet: pid || null, titre: hm + (pj && pj.emoji ? pj.emoji + ' ' : '') + (r.titre || (ag && ag.nom) || TYPE_N[r.type] || 'Événement'), type: r.type, agenda: ag ? ag.id : null, coul: r.couleur || (ag && ag.couleur) || TYPE_C[r.type] || null,
            moment: multi ? null : r.debut ? null : r.moment || null, debut: multi ? null : r.debut || null, min: r.duree_min || DUREE.e, row: r, multi, lieu: r.lieu, options: r.options || {},
            lie, ancre: r.modele && r.modele_role === 'ancre', etiquettes: (r.options && r.options.etiquettes) || [], repete: rp ? rp.f : null, commun: !!r.commun, de: r.commun && r.user_id && r.user_id !== uid ? nomDe(r.user_id) : undefined }));
        }
      });
      (S.PX.ev || []).forEach((e) => {
        const s0 = String(e.debut).slice(0, 10), f0 = String(e.fin || e.debut).slice(0, 10), coul = coulCal(e.cal);
        if (e.journee) { for (let d = s0; d < f0 || d === s0; d = plusJ(d, 1)) { if (dans(d)) out.push(el({ src: 'x', id: 'x', jour: d, titre: e.titre || '(sans titre)', coul, lieu: e.lieu, ev: e, min: 0 })); if (d >= f0) break; } return; }
        for (let d = s0; d <= f0; d = plusJ(d, 1)) {
          if (!dans(d)) continue;
          if (d !== s0 && d === f0 && String(e.fin).slice(11, 16) === '00:00') continue;
          if (d === s0) { const a = enMin(String(e.debut).slice(11, 16)) || 0, b = f0 === d ? enMin(String(e.fin).slice(11, 16)) : 1440;
            out.push(el({ src: 'x', id: 'x', jour: d, titre: e.titre || '(sans titre)', coul, lieu: e.lieu, ev: e, debut: hhmm(a), min: Math.max(15, (b == null ? a + 60 : b) - a) })); }
          else out.push(el({ src: 'x', id: 'x', jour: d, titre: e.titre || '(sans titre)', coul, lieu: e.lieu, ev: e, suite: true, min: 0 }));
        }
      });
      return out;
    }
    /* ce qui reste à placer une semaine (comme la routine du lundi) */
    function aPlacer(N) {
      const m = lundi(N), f = plusJ(m, 6);
      const P_ = PB ? PB.liste().filter((p) => !p.closed && !p.later && p.size !== 'perm') : [];
      const enSem = (p) => (p.weeks || []).includes(N) || (p.days || []).some((d) => d >= m && d <= f);
      const tri = (a, b) => (b.imp || 0) - (a.imp || 0) || String(a.name).localeCompare(String(b.name), 'fr');
      const pe = (p) => el({ src: 'p', id: p.id, tray: true, titre: ((p.emoji || '') + ' ' + (p.name || '')).trim(), coul: p.color || null, min: DUREE.p });
      const FS = seances(N).filter((s) => typeof s.day !== 'number' && !s.done);
      const fe = (s) => el({ src: 'f', id: s.id, tray: true, semaine: N, titre: s.t || 'Séance', coul: COUL_FORGE, min: s.min || 60 });
      const TT = Object.values(S.T).filter((n) => !n.m2 && !n.x && !(n.remis && n.remis < N) && (!n.jour || n.jour < m));
      return { projets: P_.filter(enSem).sort(tri).map(pe), autres: P_.filter((p) => !enSem(p)).sort(tri).map(pe),
        seances: FS.filter((s) => !s.opt).map(fe), facultatives: FS.filter((s) => s.opt).map(fe),
        taches: TT.map((n) => el({ src: 't', id: n.id, tray: true, titre: n.t || '', min: DUREE.t, imp: !!n.imp })), forge: !!forge(), ...tachesAPlacer(N) };
    }
    /* P-03 (inventaire du 08.12) : les tâches de Pro, Perso et des projets, pas faites, sans jour (ou d'un jour passé).
       tachesQ = d'abord celles des domaines, celles qui ont une échéance d'ici 2 semaines et celles en retard ;
       tachesQAutres = celles des autres projets (en cours, pas « plus tard »). */
    function tachesAPlacer(N) {
      const m = lundi(N), f14 = plusJ(m, 13);
      const actif = (ou) => { if (String(ou).startsWith('d:')) return true; const p = PB && PB.get(String(ou).slice(2)); return !!p && !p.later; };
      const L = tachesLignes((x) => !x.d && (!x.jour || x.jour < m)).filter((x) => actif(x.ou)).map((x) => Object.assign(x, { tray: true, retard: !!x.jour }));
      const prio = (x) => String(x.ou).startsWith('d:') || x.retard || (x.due && x.due <= f14);
      const tri = (a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : String(a.de).localeCompare(String(b.de), 'fr');
      return { tachesQ: L.filter(prio).sort(tri), tachesQAutres: L.filter((x) => !prio(x)).sort(tri) };
    }
    /* ---------- règles de la semaine (29.11) ----------
       Une règle compte des demi-journées (journée entière = 2, matin / après-midi / heure = 1) ou des fois, sur la semaine
       ou sur le mois (celui qui contient le jeudi de la semaine). Comptent : les événements d'un type, ou portant une
       étiquette, et les séances de la Forge (forge: true). Les éléments liés d'un modèle (train, repas…) ne comptent pas. */
    const profil = () => (window.LocusProfil ? LocusProfil.lire(uid) : {}) || {};
    /* agendas privés (11.12, décision de Nicolas : les types deviennent des agendas) : profil.agendas = [{ id, nom, couleur, type,
       rap?: [min avant], cache? }] ; `type` = le comportement gardé (admin : tuile de l'accueil ; job : « déclaré » ; conge : règles ;
       rdv / activite : aucun). Sans liste dans le profil : un agenda par type (mêmes noms et couleurs qu'avant).
       Un événement porte son agenda dans options.agenda ; sans lui (ou agenda retiré) : celui de son type. */
    const AG_TYPES = ['rdv', 'activite', 'job', 'conge', 'admin'];
    const agendasDefaut = () => TYPES.filter((t) => AG_TYPES.includes(t[0])).map(([k, l, c]) => ({ id: k, nom: l, couleur: c, type: k }));
    const agendasPriv = () => { const L = profil().agendas; return Array.isArray(L) && L.length ? L.filter((a) => a && a.id) : agendasDefaut(); };
    function agendaDe(r) {
      const L = agendasPriv(), a = r && r.options && r.options.agenda, ty = (r && r.type) || 'rdv';
      return L.find((x) => x.id === a) || L.find((x) => x.id === ty) || L.find((x) => x.type === ty) || L[0];
    }
    const rapAgenda = (ag) => (ag && Array.isArray(ag.rap) ? ag.rap.slice() : rapDefaut(ag ? ag.type : 'rdv'));
    /* ce qui change à l'écran pour un compte Neutre attend le 15.12 (rien de visible chez Chloé avant) */
    const neuf = () => profil().style !== 'neutre' || auj() >= '2026-12-15';
    async function enregistrerProfil(champs) {
      if (!window.LocusProfil) return false; const p = Object.assign({}, LocusProfil.lire(uid), champs);
      const ok = await LocusProfil.enregistrer(sb, uid, p); prevenir(); return ok;
    }
    function compter(N) {
      const R = profil().regles || [], m = lundi(N), jeudi = plusJ(m, 3), mo = jeudi.slice(0, 7);
      const debutMois = mo + '-01', finMois = iso(new Date(+mo.slice(0, 4), +mo.slice(5, 7), 0));
      return R.map((r) => {
        const [a, b] = r.periode === 'mois' ? [debutMois, finMois] : [m, plusJ(m, 6)];
        const L = elements(a, b).filter((x) => !x.sem && !x.lie && ((x.src === 'e' && ((r.types || []).includes(x.type) || (x.etiquettes || []).some((e) => (r.etiquettes || []).includes(e))))
          || (r.forge && x.src === 'f')));
        let v = 0; const vus = new Set();
        L.forEach((x) => { if (r.unite === 'fois') { const k = x.src + x.id; if (!vus.has(k)) { vus.add(k); v += 1; } } else v += x.debut || x.moment ? 1 : 2; });
        return Object.assign({}, r, { valeur: v, ok: v >= (+r.cible || 0), mois: r.periode === 'mois' ? MOIS[+mo.slice(5, 7) - 1] : null });
      });
    }
    /* les règles en bulles à placer (02.12, retours de Chloé) : ce qui manque à chaque règle, une bulle par fois ou par
       demi-journée (arrondi vers le haut). Une séance de la Forge pas encore placée compte déjà comme une bulle d'une règle
       « forge » (elle s'affiche à part, comme avant) : pas de bulle en double. Poser une bulle crée un événement du type et
       des étiquettes de la règle ; tout ce qui compte pour la règle (une UMA pour le sport) en fait disparaître une. */
    const COUL_R = '#9BD08F';
    function bulles(N) {
      const FS = seances(N).filter((x) => typeof x.day !== 'number' && !x.done && !x.opt).length, out = [];
      compter(N).forEach((r) => {
        let k = (+r.cible || 0) - r.valeur; if (r.forge) k -= FS; const n = Math.ceil(k - 1e-9); if (n <= 0) return;
        const coul = (r.types && r.types[0] && TYPE_C[r.types[0]]) || COUL_R;
        for (let i = 0; i < n; i++) out.push(el({ src: 'r', id: r.id + ':' + i, regle: r, tray: true, semaine: N, titre: r.nom + (r.mois ? ' · ' + r.mois : ''), coul, min: r.unite === 'demi' ? 240 : 60 }));
      });
      return out;
    }
    /* Organiser une semaine (02.12) : h:<semaine>.org = 'rdv' | 'bulles' | 'reste' | 'fait' (rien = pas commencée) */
    const ORG = ['rdv', 'bulles', 'reste', 'fait'];
    const org = (N) => { const v = (S.H[N] || {}).org; return ORG.includes(v) ? v : ''; };
    async function setOrg(N, v) { await hEdit(N, (h) => { if (v) h.org = v; else delete h.org; }); prevenir(); }
    const elProjet = (id) => { const p = PB && PB.get(id); return p ? el({ src: 'p', id, tray: true, titre: ((p.emoji || '') + ' ' + p.name).trim(), coul: p.color || null, min: DUREE.p }) : null; };

    /* ---------- écritures ---------- */
    const hFile = {};
    function hEdit(N, fn) { const p = (hFile[N] || Promise.resolve()).then(() => hEdit1(N, fn)); hFile[N] = p.catch(() => {}); return p; }
    async function hEdit1(N, fn) {
      let cur = S.H[N] || {};
      if (enLigne() && !enAttente(N)) { try { const { data, error } = await sb.from('biblio_rows').select('data,deleted').eq('key', 'h:' + N).maybeSingle(); if (!error) cur = data && !data.deleted && data.data ? data.data : {}; } catch (e) {} }
      noterU('biblio_rows|h:' + N); const nv = copie(cur); fn(nv); ['p', 'f', 't', 'm'].forEach((g) => { if (nv[g] && !Object.keys(nv[g]).length) delete nv[g]; });
      S.H[N] = nv; garder(); await envoyerH(N);
    }
    async function envoyerH(N) {
      try { if (!enLigne()) throw new Error('hors ligne'); const { error } = await sb.from('biblio_rows').upsert({ user_id: uid, key: 'h:' + N, data: S.H[N] || {}, deleted: false }, { onConflict: 'user_id,key' }); if (error) throw error; setAttente(attente().filter((x) => x !== N)); }
      catch (e) { if (!enAttente(N)) setAttente(attente().concat([N])); }
    }
    async function vider() { for (const N of attente()) await envoyerH(N); }
    /* lire la ligne fraîche, la modifier, la renvoyer (table au format key / data) */
    async function modifLigne(table, key, fn, o2) {
      if (!enLigne()) throw new Error('pas de réseau');
      const pr = (o2 && o2.proprio) || uid;
      const { data, error } = await sb.from(table).select('data,deleted').eq('key', key).eq('user_id', pr).maybeSingle(); if (error) throw error;
      if (table === 'biblio_rows' && !(data && !data.deleted && data.data)) throw new Error('introuvable');
      const av = data && !data.deleted && data.data ? data.data : null; noterU(table + '|' + key, table === 'carnet' ? { sessions: copie((av && av.sessions) || {}) } : av ? copie(av) : null);
      const nv = copie(av || {}); fn(nv);
      const r = await sb.from(table).upsert(Object.assign({ user_id: pr, key, data: nv, deleted: false }, o2 && o2.commun ? { commun: true } : {}), { onConflict: 'user_id,key' }); if (r.error) throw r.error;
      return nv;
    }
    const refus = (t) => { toast(t); return false; };
    /* poser un élément. c = { jour, moment?, debut? } ; { sem: '<semaine>' } (projets) ; { jour, garder: true } (garde son moment / heure) */
    async function poser(x, c) {
      const q = c.sem ? null : c.garder ? { moment: x.moment || null, debut: x.debut || null } : { moment: c.debut ? null : c.moment || null, debut: c.debut || null };
      try {
        if (x.src === 'p') await poserP(x, c, q);
        else if (c.sem) return refus(x.src === 'f' ? 'Une séance va sur un jour' : 'Va sur un jour, pas sur toute la semaine');
        else if (x.src === 'f') { if (!(await poserF(x, c, q))) return false; }
        else if (x.src === 't') await poserT(x, c, q);
        else if (x.src === 'e') await poserE(x, c, q);
        else if (x.src === 'r') await poserR(x, c, q);
        else if (x.src === 'q') { if (!(await modifierTache(x, { jour: c.jour, heure: q.debut || null, moment: q.debut ? null : q.moment || null }))) throw new Error('tâche introuvable'); }
        else return refus('Ce rendez-vous vient de Proton : il se change là-bas');
      } catch (e) { toast('Pas enregistré : ' + msg(e)); prevenir(); return false; }
      prevenir(); return true;
    }
    async function oterCreneau(p, d, idx) {
      let reste = 0;
      await hEdit(wkDe(d), (h) => { h.p = h.p || {}; const k = p.id + '|' + d; let L = normL(h.p[k]); if (idx >= 0 && L[idx]) L.splice(idx, 1); else L = []; reste = L.length; if (reste) h.p[k] = L; else delete h.p[k]; });
      if (!reste) p.days = (p.days || []).filter((x) => x !== d);
    }
    async function poserP(x, c, q) {
      const p = PB.get(x.id); if (!p) throw new Error('projet introuvable');
      p.days = (p.days || []).slice(); p.weeks = (p.weeks || []).slice();
      /* la dernière décision gagne (Nicolas, 23.11) : toute la semaine OU des jours de cette semaine */
      if (c.sem) {
        const N = c.sem, m = lundi(N), L = [0, 1, 2, 3, 4, 5, 6].map((j) => plusJ(m, j)).filter((d) => p.days.includes(d));
        if (x.jour && !x.tray && !x.sem && !L.includes(x.jour)) await oterCreneau(p, x.jour, x.idx);
        if (x.sem && x.sem !== N) p.weeks = p.weeks.filter((w) => w !== x.sem);
        p.days = p.days.filter((d) => !L.includes(d)); if (!p.weeks.includes(N)) p.weeks = p.weeks.concat([N]).sort();
        delete p.later; p.touche = auj(); pbEcrire(p);
        if (L.length) await hEdit(N, (h) => { if (h.p) L.forEach((d) => delete h.p[p.id + '|' + d]); });
        toast(L.length ? 'Toute la semaine : jours enlevés' : 'Toute la semaine'); return;
      }
      const d = c.jour, N = wkDe(d);
      if (x.sem) p.weeks = p.weeks.filter((w) => w !== x.sem);
      p.weeks = p.weeks.filter((w) => w !== N);
      if (x.jour && !x.tray && !x.sem) await oterCreneau(p, x.jour, x.idx);
      const cr = ecrireCreneau(q, x.min);
      if (!p.days.includes(d)) p.days = p.days.concat([d]).sort();
      delete p.later; p.touche = auj(); pbEcrire(p);
      if (cr) await hEdit(N, (h) => { h.p = h.p || {}; const k = p.id + '|' + d, L = normL(h.p[k]); L.push(cr); L.sort((a, b) => (a.h < b.h ? -1 : 1)); h.p[k] = L; });
    }
    function forgeLocale(N, id, j) {
      const f = forge(), s = f && f.semaines && (f.semaines[N] || []).find((y) => y.id === id); if (!s) return;
      if (j == null) delete s.day; else s.day = j; f.le = new Date().toISOString(); S.F = f;
      try { localStorage.setItem('locus-forge', JSON.stringify(f)); } catch (e) {}
    }
    async function poserF(x, c, q) {
      const N = x.semaine, d = c.jour; if (wkDe(d) !== N) return refus('Une séance reste dans sa semaine (S' + wkNum(N) + ')');
      const j = jIdx(d); forgeLocale(N, x.id, j);
      await hEdit(N, (h) => setQ(h, 'f', x.id, q));
      const lg = await modifLigne('carnet', 'logs/' + N, (log) => { log.sessions = log.sessions || {}; const cur = Object.assign({}, log.sessions[x.id] || {}); cur.day = j; log.sessions[x.id] = cur; });
      S.L = S.L || {}; S.L[N] = lg.sessions || {}; garder();
      return true;
    }
    async function poserT(x, c, q) {
      const d = c.jour, N = wkDe(d), No = x.jour ? wkDe(x.jour) : null;
      S.T[x.id] = Object.assign({}, S.T[x.id] || {}, { jour: d }); garder();
      if (No && No !== N) await hEdit(No, (h) => setQ(h, 't', x.id, null));
      await hEdit(N, (h) => setQ(h, 't', x.id, q));
      S.T[x.id] = await modifLigne('biblio_rows', 'n:' + x.id, (n) => { n.jour = d; });
    }
    async function poserE(x, c, q) {
      const r = Object.assign({}, S.EV[x.id]); if (!r.id) throw new Error('événement introuvable');
      const rp = repeteDe(r);
      if (rp) { /* une occurrence glissée sort de la série : une copie à part ce jour-là */
        const sauf = [...new Set((rp.sauf || []).concat([x.jour]))].sort(), op = Object.assign({}, r.options, { repete: Object.assign({}, rp, { sauf }) });
        await ecrireEv(Object.assign({}, r, { options: op }));
        const cp = Object.assign({}, r, { id: null, jour: c.jour, jusqu_au: null, options: Object.assign({}, r.options) }); delete cp.options.repete; delete cp.created_at; delete cp.updated_at;
        cp.debut = q.debut || (q.moment ? null : r.debut) || null; cp.moment = cp.debut ? null : q.moment || null;
        await ecrireEv(cp); toast('Sortie de la série : seulement ce jour-là'); return;
      }
      const sh = ecart(x.jour || r.jour, c.jour); r.jour = plusJ(r.jour, sh); if (r.jusqu_au) r.jusqu_au = plusJ(r.jusqu_au, sh);
      /* une ancre de modèle (UMA) garde toujours une heure : posée sur une demi-journée, elle garde la sienne */
      if (r.modele_role === 'ancre' && !q.debut) q = { debut: r.debut || DEFAUT.e, moment: null };
      if (!x.multi) { r.debut = q.debut || null; r.moment = q.debut ? null : q.moment || null; }
      await ecrireEv(r);
    }
    async function poserR(x, c, q) {
      const r = x.regle || {}, ty = (r.types && r.types[0]) || 'activite';
      await ecrireEv({ type: ty, titre: r.nom || TYPE_N[ty], jour: c.jour, moment: q.moment, debut: q.debut, duree_min: q.debut ? x.min : null, options: Object.assign((r.etiquettes || []).length ? { etiquettes: r.etiquettes.slice() } : {}, { agenda: agendaDe({ type: ty }).id }), rappels: rapAgenda(agendaDe({ type: ty })) });
    }
    /* enlever un élément de son jour (ou de sa semaine) ; les événements se suppriment depuis leur fiche */
    async function oter(x) {
      try {
        if (x.src === 'p') { const p = PB.get(x.id); if (!p) return false; if (x.sem) p.weeks = (p.weeks || []).filter((w) => w !== x.sem); else await oterCreneau(p, x.jour, x.idx); p.touche = auj(); pbEcrire(p); }
        else if (x.src === 'f') { const N = x.semaine; forgeLocale(N, x.id, null); await hEdit(N, (h) => setQ(h, 'f', x.id, null)); const lg = await modifLigne('carnet', 'logs/' + N, (log) => { log.sessions = log.sessions || {}; const cur = Object.assign({}, log.sessions[x.id] || {}); delete cur.day; log.sessions[x.id] = cur; }); S.L = S.L || {}; S.L[N] = lg.sessions || {}; garder(); }
        else if (x.src === 'q') { if (!(await modifierTache(x, { jour: null, heure: null, moment: null }))) return false; }
        else if (x.src === 't') { const n = Object.assign({}, S.T[x.id] || {}); delete n.jour; S.T[x.id] = n; if (x.jour) await hEdit(wkDe(x.jour), (h) => setQ(h, 't', x.id, null)); S.T[x.id] = await modifLigne('biblio_rows', 'n:' + x.id, (y) => { delete y.jour; }); }
        else return refus(x.src === 'e' ? 'Pour supprimer un événement, ouvre-le' : 'Ce rendez-vous vient de Proton : il se change là-bas');
      } catch (e) { toast('Pas enregistré : ' + msg(e)); prevenir(); return false; }
      prevenir(); return true;
    }
    /* changer l'heure et la durée (bords d'un bloc dans la vue en heures) : projets et événements */
    async function regler(x, debut, min) {
      try {
        if (x.src === 'p') await hEdit(wkDe(x.jour), (h) => { h.p = h.p || {}; const k = x.id + '|' + x.jour, L = normL(h.p[k]); const c = { h: debut, min }; if (x.idx >= 0 && L[x.idx]) L[x.idx] = c; else L.push(c); L.sort((a, b) => (a.h < b.h ? -1 : 1)); h.p[k] = L; });
        else if (x.src === 'e') { const r = Object.assign({}, S.EV[x.id]); r.debut = debut; r.moment = null; r.duree_min = min; await ecrireEv(r); }
        else return false;
      } catch (e) { toast('Pas enregistré : ' + msg(e)); }
      prevenir(); return true;
    }
    async function ecrireEv(r) {
      if (evAbsent) throw new Error('lance d’abord supabase/calendrier.sql dans Supabase');
      const row = { id: r.id || nouvelId(), jour: r.jour, jusqu_au: r.jusqu_au && r.jusqu_au > r.jour ? r.jusqu_au : null, moment: r.debut ? null : r.moment || null, debut: r.debut || null,
        duree_min: r.duree_min || null, type: r.type || 'rdv', titre: r.titre || '', lieu: r.lieu || null, note: r.note || null, couleur: r.couleur || null,
        options: r.options || {}, lien: r.lien || null, rappels: Array.isArray(r.rappels) && r.rappels.length ? r.rappels.slice() : null, deleted: !!r.deleted, user_id: r.user_id || uid };
      /* « commun » n'est envoyé que si partage_droit() répond (règle commune du 10.12) : avant, les requêtes restent celles d'avant */
      if (PD && 'commun' in r && r.commun != null) row.commun = !!r.commun;
      if (r.modele) Object.assign(row, { modele: r.modele, modele_role: r.modele_role || null, decalage_min: r.decalage_min == null ? null : r.decalage_min });
      noterU('ev|' + row.id);
      if (row.deleted) delete S.EV[row.id]; else S.EV[row.id] = norm(row); garder(); prevenir();
      if (!enLigne()) throw new Error('pas de réseau');
      const { data, error } = await sb.from('locus_evenements').upsert(row, { onConflict: 'user_id,id' }).select().maybeSingle();
      if (error) { if (/locus_evenements|schema cache|does not exist|relation/i.test(error.message || '')) { evAbsent = true; throw new Error('lance d’abord supabase/calendrier.sql dans Supabase'); } throw error; }
      if (data && !data.deleted) S.EV[data.id] = norm(data); garder();
      if (r.modele_role === 'ancre' && r.modele) await chaine(Object.assign({}, r, row));
      return row.id;
    }
    /* les éléments d'un modèle (UMA) suivent leur ancre : même décalage, ou supprimés avec elle */
    const dt = (jour, debut) => parse(jour).getTime() / 6e4 + (enMin(debut) || 0);
    function deDt(m) { /* minutes depuis 1970 (heure locale) → jour et heure */
      const x = new Date(m * 6e4); return { jour: iso(x), debut: hhmm(x.getHours() * 60 + x.getMinutes()) }; }
    async function chaine(a) {
      const L = Object.values(S.EV).filter((r) => r.modele === a.modele && r.modele_role !== 'ancre');
      for (const r of L) {
        if (a.deleted) { await ecrireEv(Object.assign({}, r, { deleted: true })); continue; }
        const t = deDt(dt(a.jour, a.debut) + (r.decalage_min || 0));
        if (t.jour !== r.jour || t.debut !== r.debut) await ecrireEv(Object.assign({}, r, t, { moment: null }));
      }
    }
    /* créer un modèle (UMA) un jour donné : l'ancre à l'heure de début, et ses éléments aux heures du modèle */
    async function creerModele(m, jour, debut) {
      if (evAbsent) { toast('Lance d’abord supabase/calendrier.sql dans Supabase'); return null; }
      const inst = nouvelId(), d0 = debut || m.debut || '08:30';
      try {
        const lignes = (m.elements || []).map((e) => { const dec = (enMin(e.heure) || 0) - (enMin(m.debut || d0) || 0) - (e.veille ? 1440 : 0);
          const t = deDt(dt(jour, d0) + dec); return { type: 'rdv', titre: e.titre || e.role || 'Élément', jour: t.jour, debut: t.debut, duree_min: Math.max(5, e.duree || 15), modele: inst, modele_role: e.role || 'element', decalage_min: dec, options: {}, rappels: e.rappel != null ? [e.rappel] : null }; });
        await ecrireEvBrut({ type: m.type || 'activite', titre: m.nom, jour, debut: d0, duree_min: m.duree || 240, modele: inst, modele_role: 'ancre', decalage_min: 0, options: (m.etiquettes || []).length ? { etiquettes: m.etiquettes.slice() } : {}, rappels: m.rappel != null ? [m.rappel] : null });
        for (const l of lignes) await ecrireEvBrut(l);
      } catch (e) { toast('Pas enregistré : ' + msg(e)); }
      prevenir(); return inst;
    }
    const ecrireEvBrut = (r) => ecrireEv(r);
    async function enregistrerEv(r) { try { const id = await ecrireEv(r); prevenir(); return id; } catch (e) { toast('Pas enregistré : ' + msg(e)); prevenir(); return null; } }
    /* les événements liés à un projet (lien.projet, fiche projet de l'Établi, 02.12) : tous, passés et à venir */
    async function evDuProjet(pid) {
      if (evAbsent || !enLigne()) return Object.values(S.EV).filter((r) => r.lien && r.lien.projet === pid && !r.deleted);
      const { data, error } = await sb.from('locus_evenements').select('*').eq('deleted', false).eq('lien->>projet', pid);
      if (error) { if (/locus_evenements|schema cache|does not exist|relation/i.test(error.message || '')) evAbsent = true; return Object.values(S.EV).filter((r) => r.lien && r.lien.projet === pid && !r.deleted); }
      (data || []).forEach((r) => { S.EV[r.id] = norm(r); }); return (data || []).map(norm);
    }
    /* 09.12 (capture de Chloé) : changer une échéance sur place, sans l'Établi ; null = la retirer */
    async function changerEcheance(x, d) {
      if (x.ech === 'tache') { const ok = await modifierTache(x, { due: d || null }); if (ok) prevenir(); return !!ok; }
      const p = PB && PB.get(x.id); if (!p) return false; if (d) p.due = d; else delete p.due; p.touche = auj(); pbEcrire(p); prevenir(); return true;
    }
    async function sauterOcc(id, d) { const r = S.EV[id], rp = repeteDe(r); if (!rp) return false;
      try { await ecrireEv(Object.assign({}, r, { options: Object.assign({}, r.options, { repete: Object.assign({}, rp, { sauf: [...new Set((rp.sauf || []).concat([d]))].sort() }) }) })); } catch (e) { toast('Pas enregistré : ' + msg(e)); return false; }
      prevenir(); return true; }
    async function supprimerEv(id) { const r = S.EV[id]; if (!r) return false; try { await ecrireEv(Object.assign({}, r, { deleted: true })); } catch (e) { toast('Pas supprimé : ' + msg(e)); return false; } prevenir(); return true; }
    /* ---------- le modèle commun d'une tâche (retours de Chloé du 07.12, décision LOCUS) ----------
       Toute nouvelle tâche vit dans les `tasks` d'un projet (p:) ou d'un domaine (d:) de `rows` :
         { id, t, d (faite), jour ('AAAA-MM-JJ' : le jour où on la fait), due ('AAAA-MM-JJ' : l'échéance), admin: true, fLe (cochée le) }
       jour et due sont indépendants. Les tâches libres de la Bibliothèque (racine « taches ») restent (2 minutes de la routine).
       ou = 'p:<id>' | 'd:<id>'. Une ancienne tâche sans id se retrouve par sa place (i) et son texte. */
    const domaineDe = (id) => { if (!PB || !id) return null; if (PB.domaine) return PB.domaine(id); const d = (PB.domaines ? PB.domaines() : []).find((x) => x && x.id === id); return d ? copie(d) : null; };
    const ligneDe = (ou) => { const s = String(ou || ''); return s.startsWith('d:') ? domaineDe(s.slice(2)) : s.startsWith('p:') && PB ? PB.get(s.slice(2)) : null; };
    /* écrire un projet ou un domaine : par PB (la synchro de l'app suit), sinon directement dans rows (l'Établi ne tient
       que ses projets dans son adaptateur) puis on relit */
    async function ecrireLigne(ou, ligne) {
      if (String(ou).startsWith('p:') || (PB && PB.domaine)) { pbEcrire(ligne, ou); return; }
      const { user_id: pr0, commun: cm0, ...d } = ligne || {}, pr = PD ? pr0 || (PB && PB.proprio ? PB.proprio(ou) : null) : null, cm = PD ? cm0 || (pr && pr !== uid) || false : false;
      await modifLigne('rows', ou, (y) => { Object.keys(y).forEach((k) => delete y[k]); Object.assign(y, d); }, { proprio: pr, commun: cm });
      if (PB && PB.tirer) await PB.tirer();
    }
    /* « Pro › Comédie » : le domaine, puis le projet */
    function deLigne(ou) {
      const l = ligneDe(ou); if (!l) return '';
      const nom = (x) => ((x.emoji || '') + ' ' + (x.name || '')).trim();
      if (String(ou).startsWith('d:')) return nom(l);
      const d = l.parent ? domaineDe(l.parent) : null; return d ? nom(d) + ' › ' + nom(l) : nom(l);
    }
    const idTache = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    function indexTache(L, ref) {
      if (ref.ti) { const k = L.findIndex((x) => x && x.id === ref.ti); if (k >= 0) return k; }
      if (ref.i != null && L[ref.i] && L[ref.i].t === ref.t) return ref.i;
      return L.findIndex((x) => x && x.t === ref.t);
    }
    async function creerTache(q) {
      const ou = q && q.ou, l = ligneDe(ou), t = String((q && q.t) || '').trim();
      if (!l) { toast('Choisis où vit la tâche (Pro, Perso ou un projet)'); return null; }
      if (!t) { toast('Écris la tâche'); return null; }
      const x = { id: idTache(), t, d: false };
      if (q.jour) x.jour = q.jour; if (q.due) x.due = q.due; if (q.admin) x.admin = true; if (q.qui && ligneCommune(l, ou)) x.qui = q.qui;
      const L = (l.tasks || []).map((y) => Object.assign({}, y)); L.push(x);
      l.tasks = window.Projets.trierTaches(L); if (String(ou).startsWith('p:')) l.touche = auj();
      try { await ecrireLigne(ou, l); } catch (e) { toast('Tâche pas enregistrée : ' + msg(e)); return null; }
      prevenir(); return Object.assign({ src: 'q', ou, ti: x.id, de: deLigne(ou), commun: ligneCommune(l, ou) }, x);
    }
    /* modifier une tâche de projet ou de domaine (jour, due, admin, t…) : champs à null = retirés */
    async function modifierTache(ref, champs) {
      const l = ligneDe(ref.ou); if (!l) return false; const L = (l.tasks || []).map((y) => Object.assign({}, y)), k = indexTache(L, ref); if (k < 0) return false;
      Object.keys(champs).forEach((c) => { if (champs[c] == null || champs[c] === false) delete L[k][c]; else L[k][c] = champs[c]; });
      if (!L[k].id) L[k].id = idTache();
      l.tasks = L; try { await ecrireLigne(ref.ou, l); } catch (e) { toast('Pas enregistré : ' + msg(e)); return false; }
      prevenir(); return true;
    }
    /* toutes les tâches (pas les étapes) des projets en cours et des domaines, avec où elles vivent */
    function tachesLignes(filtre) {
      if (!PB || !window.Projets) return [];
      const out = [], P = window.Projets;
      const voir = (l, ou) => { const L = l.tasks || []; L.forEach((x, i) => { if (!x || P.estSection(x) || P.estEtape(L, i)) return; if (filtre && !filtre(x)) return;
        out.push(el({ src: 'q', id: l.id, ou, ti: x.id || null, i, t: x.t || '', titre: x.t || '', jour: x.jour || null, debut: x.jour && x.heure ? x.heure : null, moment: x.jour && !x.heure && (x.moment === 'matin' || x.moment === 'aprem') ? x.moment : null, due: x.due ? String(x.due).slice(0, 10) : null, admin: !!x.admin, fait: !!x.d, fLe: x.fLe || null,
          coul: l.color || null, min: DUREE.t, de: deLigne(ou), commun: ligneCommune(l, ou), qui: x.qui || null })); }); };
      PB.liste().filter((p) => !p.closed).forEach((p) => voir(p, 'p:' + p.id));
      (PB.domaines ? PB.domaines() : []).filter((d) => d && !d.closed).forEach((d) => voir(d, 'd:' + d.id));
      return out;
    }
    /* une tâche commune pour l'autre personne seulement (qui = son id) n'est pas « à moi » ; sans qui = pour les deux */
    const pourMoi = (x) => !(x && x.qui && x.qui !== uid);
    /* ce qu'il y a à faire un jour : { retard, jour, echeances } (carte Aujourd'hui, Admin…). Chaque élément porte de quoi
       le cocher (C.cocherEl) et `de` (où il vit). echeances : pas faites, échéance passée ou dans les 7 jours. */
    async function duJour(date, opts) {
      date = date || auj(); const N = wkDe(date);
      if (!(opts && opts.sansCharger) && (!S.L || !S.L[N] || !S.H[N])) { try { await charger(lundi(N), plusJ(lundi(N), 6)); } catch (e) {} }
      const Q = tachesLignes(pourMoi), fin7 = plusJ(date, 7);
      const libres = Object.values(S.T).filter((n) => n.jour && !n.m2 && !(n.remis && n.remis < N)).map((n) => el({ src: 't', id: n.id, jour: n.jour, titre: n.t || '', t: n.t || '', fait: !!n.x, imp: !!n.imp, de: 'Tâches', min: DUREE.t }));
      const forgeJ = seances(N).filter((s) => typeof s.day === 'number' && plusJ(lundi(N), s.day) === date).map((s) => el({ src: 'f', id: s.id, semaine: N, jour: date, titre: s.t || 'Séance', fait: !!s.done, de: 'La Forge', coul: COUL_FORGE, min: s.min || 60 }));
      return {
        retard: Q.filter((x) => x.jour && x.jour < date && !x.fait).concat(libres.filter((x) => x.jour < date && !x.fait)).sort((a, b) => (a.jour < b.jour ? -1 : 1)),
        jour: Q.filter((x) => x.jour === date).concat(libres.filter((x) => x.jour === date), forgeJ),
        echeances: Q.filter((x) => x.due && !x.fait && x.due <= fin7).map((x) => Object.assign(x, { jx: window.Projets.jx(x.due, date) })).sort((a, b) => (a.due < b.due ? -1 : 1)),
      };
    }
    /* cocher n'importe quel élément : tâche de projet ou de domaine (q), tâche libre (t), séance de la Forge (f).
       Cocher à un endroit coche partout : tout le monde lit ces mêmes lignes. */
    async function cocherEl(x, v) {
      v = !!v;
      try {
        if (x.src === 'q') {
          const l = ligneDe(x.ou); if (!l) throw new Error('introuvable');
          const L = (l.tasks || []).map((y) => Object.assign({}, y)), k = indexTache(L, x); if (k < 0) throw new Error('tâche introuvable');
          window.Projets.cocher(L, k, v); const j = window.Projets.finBranche(L, k);
          for (let i = k; i < j; i++) { if (v) L[i].fLe = auj(); else delete L[i].fLe; }
          l.tasks = window.Projets.trierTaches(L); if (String(x.ou).startsWith('p:')) l.touche = auj();
          await ecrireLigne(x.ou, l);
        } else if (x.src === 't') { await cocherTache(x.id, v); }
        else if (x.src === 'f') {
          const N = x.semaine || wkDe(x.jour || auj());
          const lg = await modifLigne('carnet', 'logs/' + N, (log) => { log.sessions = log.sessions || {}; const cur = Object.assign({}, log.sessions[x.id] || {}); if (v) cur.done = cur.done || true; else delete cur.done; log.sessions[x.id] = cur; });
          S.L = S.L || {}; S.L[N] = lg.sessions || {}; garder();
        } else throw new Error('ne se coche pas');
      } catch (e) { toast('Pas enregistré : ' + msg(e)); prevenir(); return false; }
      x.fait = v; prevenir(); return true;
    }
    /* P-03 (inventaire du 08.12) : la liste à cocher des tâches de Pro, Perso et des projets (étape « Tes tâches » de la
       routine ; réutilisable pour P-05). C.listeTaches(el, {semaine}) : pas faites (ou faites aujourd'hui), des domaines et
       des projets en cours (pas « plus tard »), groupées par là où elles vivent. En tête : les domaines, celles qui ont un
       jour cette semaine ou avant, une échéance d'ici 2 semaines ; les autres projets sous « Tâches des autres projets ».
       Cocher passe par cocherEl (coché partout). */
    function listeTaches(root, opt) {
      if (!root) return; opt = opt || {};
      const N = opt.semaine || wkDe(auj()), m = lundi(N), f = plusJ(m, 6), f14 = plusJ(m, 13), a = auj();
      const actif = (ou) => { if (String(ou).startsWith('d:')) return true; const p = PB && PB.get(String(ou).slice(2)); return !!p && !p.later; };
      const L = tachesLignes((x) => (!x.d || x.fLe === a) && pourMoi(x)).filter((x) => actif(x.ou));
      const prio = (x) => String(x.ou).startsWith('d:') || (x.jour && x.jour <= f) || (x.due && x.due <= f14);
      const jl = (d) => { const x = parse(d); return x.getDate() + ' ' + MOIS[x.getMonth()]; };
      const li = (x, k) => `<label class="cal-lt-l${x.fait ? ' fait' : ''}"><input type="checkbox" data-cal-lt="${k}" ${x.fait ? 'checked' : ''}><span class="t">${esc(x.titre)}</span>`
        + (x.jour ? `<span class="cal-lt-j${!x.fait && x.jour < a ? ' retard' : ''}">${x.jour === a ? 'aujourd’hui' : jl(x.jour)}</span>` : '')
        + (x.due && !x.fait ? `<span class="cal-lt-j due">⚑ ${jl(x.due)}</span>` : '') + '</label>';
      const grp = (T, off) => { const G = new Map(); T.forEach((x, i) => { const k = x.de || ''; if (!G.has(k)) G.set(k, []); G.get(k).push([x, off + i]); });
        return [...G].map(([de, l]) => `<div class="cal-lt-g"><span class="cal-lt-de">${esc(de)}</span>${l.map(([x, k]) => li(x, k)).join('')}</div>`).join(''); };
      const P = L.filter(prio), Au = L.filter((x) => !prio(x)), tout = P.concat(Au), ouv = root.querySelector('details[open]');
      root.innerHTML = `<div class="cal-lt">${P.length ? grp(P, 0) : '<p class="cal-lt-vide">Aucune tâche cette semaine dans tes domaines et projets.</p>'}`
        + (Au.length ? `<details${ouv ? ' open' : ''}><summary>Tâches des autres projets (${Au.length})</summary>${grp(Au, P.length)}</details>` : '') + '</div>';
      root.onchange = async (e) => { const c = e.target.closest('[data-cal-lt]'); if (!c) return; const x = tout[+c.dataset.calLt]; if (!x) return;
        c.disabled = true; await cocherEl(x, c.checked); listeTaches(root, opt); };
    }
    /* une tâche nouvelle (racine « taches » de la Bibliothèque), placée sur un jour */
    async function nouvelleTache(t, jour, q) {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), n = { id, p: 'taches', o: Date.now() / 1e6, t, cree: auj(), jour };
      try {
        if (!enLigne()) throw new Error('pas de réseau');
        const r = await sb.from('biblio_rows').upsert({ user_id: uid, key: 'n:' + id, data: n, deleted: false }, { onConflict: 'user_id,key' }); if (r.error) throw r.error;
        S.T[id] = n; if (q && (q.debut || q.moment)) await hEdit(wkDe(jour), (h) => setQ(h, 't', id, q));
      } catch (e) { toast('Tâche pas enregistrée : ' + msg(e)); }
      garder(); prevenir(); return id;
    }
    /* événements ↔ projets (02.12) : un événement peut être lié à un projet (lien = {projet}) ; ses tâches sont celles du
       projet. Pour la fiche projet (L'établi 2) : C.evDuProjet(pid) (alias evenementsDuProjet) → les événements liés,
       et C.nouveau({ jour, projet: pid }) ouvre un nouvel événement déjà lié (le champ « Projet lié » est déjà choisi). */
    /* cocher une tâche du projet lié (même règle que l'Établi depuis le 08.12 : seulement les tâches ; une étape est faite quand toutes ses tâches le sont, Projets.ranger) */
    function cocherTacheProjet(pid, i, v) {
      const p = PB && PB.get(pid); if (!p) return false; const L = (p.tasks || []).map((x) => Object.assign({}, x));
      if (window.Projets.estEtape(L, i)) return false; /* ETA-08 : une étape ne se coche pas (elle suit ses tâches) */
      window.Projets.cocher(L, i, v); p.tasks = window.Projets.trierTaches(L); p.touche = auj(); pbEcrire(p); prevenir(); return true;
    }
    async function cocherTache(id, v) {
      try { S.T[id] = await modifLigne('biblio_rows', 'n:' + id, (n) => { if (v) { n.x = true; n.xLe = auj(); } else { delete n.x; delete n.xLe; } }); }
      catch (e) { toast('Pas enregistré : ' + msg(e)); } garder(); prevenir();
    }

    return {
      charger, chargerProton: (d0, d1) => chargerProton(d0, d1, true), elements, evDuProjet, aPlacer, elProjet, poser, oter, regler, enregistrerEv, supprimerEv, sauterOcc, repeteDe, changerEcheance, nouvelleTache, cocherTache, vider,
      surChangement: (f) => ecoute.push(f), prevenir, ev: (id) => S.EV[id] || null, tache: (id) => S.T[id] || null, coulCal,
      h: (N) => S.H[N] || {}, taches: () => S.T, partage: () => PD, nomDe, ligneCommune, agendasPriv, agendaDe, rapAgenda, neuf, lirePartage, pourMoi, conges, congeLe, rapDefaut, ajouterConge, retirerConge, agenda, agendas: () => (S.PX && S.PX.cals) || [], listeTaches: (el, q) => { styles(); listeTaches(el, q); }, creerTache, modifierTache, duJour, cocherEl, tachesLignes, deLigne, ligneDe, compter, bulles, org, setOrg, evenementsDuProjet: evDuProjet, cocherTacheProjet, projet: (id) => (PB ? PB.get(id) : null), profil, enregistrerProfil, creerModele, chaineDe: (m) => Object.values(S.EV).filter((r) => r.modele === m && !r.deleted), projets: () => (PB ? PB.liste().filter((p) => !p.closed) : []), opts: o,
      etat: () => ({ erreur, evAbsent, proton: S.PX, protonEnCours: pxEn, attente: attente().length, forge: !!forge() }),
    };
  }
  /* ================================ les fiches (communes à la page, à la routine et à l'Établi) ================================
     C.fiche(x, {semaine}) : un élément touché ; C.nouveau({jour, moment | debut}) : « + ». Options de creer :
     base ('../' depuis un dossier d'app, '' depuis l'accueil), ouvrirProjet(id) (sinon l'Établi), lienCible ('_top' au premier plan). */
  function fiches(C, o) {
    const base = o.base == null ? '../' : o.base, toast = o.toast || (() => {}), PB0 = () => o.PB || null;
    let $s = null, $f = null, X = null, R = null, pose = null;
    const dateL = (d) => { const x = parse(d); return JOURS[jIdx(d)] + ' ' + x.getDate() + ' ' + MOIS[x.getMonth()]; };
    function monterDom() {
      if ($s) return; styles();
      $s = document.createElement('div'); $s.className = 'cal-scrim'; $s.hidden = true;
      $f = document.createElement('div'); $f.className = 'cal-sheet'; $f.setAttribute('role', 'dialog'); $f.setAttribute('aria-modal', 'true');
      $s.appendChild($f); document.body.appendChild($s);
      $s.addEventListener('pointerdown', (e) => { pose = e.target; });
      $s.addEventListener('click', (e) => { if (e.target === $s && pose === $s) fermer(); });
      $f.addEventListener('click', clic); $f.addEventListener('change', change); $f.addEventListener('input', (e) => { if (e.target && e.target.id === 'q-heure') change(e); });
      $f.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.id === 'e-titre') { e.preventDefault(); evOk(); }
        if (e.key === 'Enter' && e.target.id === 'tq-t') { e.preventDefault(); tqOk(); }
        if (e.key === 'Enter' && e.target.id === 'e-rap-n') { e.preventDefault(); rapPlus(); }
        if (e.key === 'Enter' && e.target.id === 'e-etiq-n') { e.preventDefault(); const t = e.target.value.trim().toLowerCase(); if (!t) return; ETIQ.add(t); e.target.value = '';
          if (!$f.querySelector(`[data-etiq="${CSS.escape(t)}"]`)) $('e-etiq').insertAdjacentHTML('beforeend', `<button type="button" data-etiq="${esc(t)}" aria-pressed="true">${esc(t)}</button>`); else $f.querySelector(`[data-etiq="${CSS.escape(t)}"]`).setAttribute('aria-pressed', 'true'); }
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $s && !$s.hidden) fermer(); });
    }
    const $ = (id) => $f.querySelector('#' + id);
    function ouvrirF(h) { monterDom(); $f.innerHTML = h; $s.hidden = false; }
    function fermer() { if (!$s) return; $s.hidden = true; $f.innerHTML = ''; }
    const tete = (t, s) => `<div class="shead"><h2>${t}${s ? `<small>${s}</small>` : ''}</h2><button class="xb" type="button" data-r="fermer">Fermer</button></div>`;
    const lien = (href, t, cl) => `<a class="btn${cl ? ' ' + cl : ''}" href="${href}"${o.lienCible ? ` target="${o.lienCible}"` : ''}>${t}</a>`;
    function quandL(x) {
      const j = x.jour ? dateL(x.jour) : 'toute la semaine ' + (x.sem ? 'S' + wkNum(x.sem) : '');
      if (x.debut) return j + ' · ' + hCourt(x.debut) + (x.min ? '–' + hCourt(hhmm(Math.min(1440, enMin(x.debut) + x.min))) : '');
      return j + (x.moment ? ' · ' + MOMENT_L[x.moment] : x.jour ? ' · journée' : '');
    }
    const MOMS = [['jour', 'Journée'], ['matin', 'Matin'], ['aprem', 'Après-midi'], ['heure', 'À une heure']];
    function vQuand(x) {
      const m = x.debut ? 'heure' : x.moment || 'jour';
      return `<div class="champ"><span class="lbl">Quand</span><div class="rang"><input class="in" type="date" id="q-jour" value="${esc(x.jour)}" aria-label="Jour" style="flex:0 1 170px"></div>
        <div class="choix" id="q-mom">${MOMS.map(([k, l]) => `<button type="button" data-q="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>
        <div class="rang" id="q-h"${m === 'heure' ? '' : ' hidden'}><input class="in" type="time" id="q-heure" value="${esc(x.debut || '09:00')}" step="900" aria-label="Heure" style="flex:0 1 140px"></div></div>`;
    }
    function lireQuand() {
      const k = ($f.querySelector('#q-mom [aria-pressed="true"]') || {}).dataset || {}, q = { jour: $('q-jour').value };
      if (k.q === 'heure') q.debut = $('q-heure').value || '09:00'; else if (k.q === 'matin' || k.q === 'aprem') q.moment = k.q; else q.moment = null; return q;
    }
    function fiche(x, ctx) {
      ctx = ctx || {}; X = x;
      if (x.src === 'e') { const r = C.ev(x.id); if (x.lie && r) { const a = C.chaineDe(r.modele).find((y) => y.modele_role === 'ancre'); if (a) { nouveau(null, a); return; } } nouveau(x.repete ? { occ: x.jour } : null, r); return; }
      if (x.src === 'r') { const r = x.regle || {}, ty = (r.types && r.types[0]) || 'activite', N = x.semaine || ctx.semaine || wkKey(new Date()), m = lundi(N);
        nouveau({ jour: auj() >= m && auj() <= plusJ(m, 6) ? auj() : m, preset: { type: ty, titre: r.nom || '', options: (r.etiquettes || []).length ? { etiquettes: r.etiquettes.slice() } : {} } }, null); return; }
      if (x.src === 'x') {
        const e = x.ev || {}, cal = ((C.etat().proton || {}).cals || []).find((c) => c.id === e.cal);
        ouvrirF(tete(esc(x.titre), esc(cal ? cal.nom : 'Proton')) + `<div class="info"><b>${esc(quandL(x))}</b>${e.lieu ? `<span class="note">${esc(e.lieu)}</span>` : ''}</div>${e.note ? `<p class="note" style="white-space:pre-wrap">${esc(e.note)}</p>` : ''}<p class="note aide">Ce rendez-vous vient de Proton : il se change là-bas, puis « Actualiser ».</p><div class="pied"><a class="btn pri" href="https://calendar.proton.me/" target="_blank" rel="noopener">Ouvrir Proton Calendar</a></div>`);
        return;
      }
      if (x.src === 'q') { ficheTache(x); return; }
      if (x.src === 'd') { ficheEcheance(x); return; }
      const nom = { p: 'Projet', f: 'Séance de la Forge', t: 'Tâche' }[x.src];
      let h = tete(esc(x.titre), nom + (x.tray ? ' · pas encore placé' : ' · ' + esc(quandL(x))));
      if (x.src === 't') { const n = C.tache(x.id) || {}; h += `<label class="coche"><input type="checkbox" id="t-fait" ${n.x ? 'checked' : ''}> Faite</label>`; }
      if (x.sem) h += '<p class="note aide">Placé sur toute la semaine. Glisse-le sur un jour pour le mettre sur une demi-journée ou une heure.</p>';
      else h += vQuand(x.tray ? Object.assign({}, x, { jour: x.semaine ? lundi(x.semaine) : lundi(ctx.semaine || wkKey(new Date())) }) : x);
      if (x.src === 'f') h += `<p class="note aide">Une séance reste dans sa semaine (S${wkNum(x.semaine)}).</p>`;
      const l = x.src === 'p' ? (o.ouvrirProjet ? '<button class="btn" type="button" data-r="projet">Ouvrir la fiche</button>' : lien(base + 'etabli/#p:' + encodeURIComponent(x.id), 'Ouvrir la fiche')) : x.src === 'f' ? lien(base + 'forge/', 'Ouvrir la Forge') : '';
      h += `<div class="pied">${x.tray ? '' : `<button class="btn dang gauche" type="button" data-r="oter">${x.sem ? 'Enlever de la semaine' : 'Enlever de ce jour'}</button>`}${l}${x.sem ? '' : `<button class="btn pri" type="button" data-r="qOk">${x.tray ? 'Placer' : 'Enregistrer'}</button>`}</div>`;
      ouvrirF(h);
    }
    /* ---------- « + » (07.12, retours de Chloé) : d'abord le choix Tâche / Événement ----------
       ctx.projet, ctx.preset ou ctx.evenement → directement l'éditeur d'événement (fiche projet, bulles des règles…) ;
       ctx.tache → directement le formulaire de tâche ; ctx.ou = 'p:<id>' | 'd:<id>' le présélectionne. */
    let NCTX = null, TQ = null, APRES = null;
    /* ctx.apres(x) : appelé une fois la tâche ou l'événement enregistré (le Ranger commun archive alors l'idée, LOCUS 08.12) */
    const apres = (x) => { const f = APRES; APRES = null; if (f) { try { f(x); } catch (e) {} } };
    function nouveau(ctx, r) {
      ctx = ctx || {}; APRES = typeof ctx.apres === 'function' ? ctx.apres : null;
      if (r || ctx.preset || ctx.projet || ctx.evenement || ctx.debut) { nouvelEvenement(ctx, r); return; }
      if (ctx.tache) { nouvelleTacheF(ctx); return; }
      NCTX = ctx; X = null;
      ouvrirF(tete('Ajouter', ctx.jour ? esc(dateL(ctx.jour)) : 'dans le calendrier')
        + `<div class="grand-choix">
            <button type="button" data-r="choixTache"><b>☐ Tâche</b><span class="aide">Se fait et se coche. Un jour, pas forcément d’heure.</span><small class="aide">Elle vit dans Pro, Perso ou un projet.</small></button>
            <button type="button" data-r="choixEv"><b>◷ Événement</b><span class="aide">Un moment à une heure. Ne se coche pas.</span><small class="aide">Rendez-vous, activité, job, congé, admin, modèle (UMA)…</small></button>
          </div><div class="pied"><button class="btn" type="button" data-r="fermer">Annuler</button></div>`);
    }
    /* où peut vivre une tâche : Pro et Perso (ou les domaines épinglés) en puces, tout le reste dans la liste */
    function lieux() {
      const pb = PB0(), nom = (x) => ((x.emoji || '') + ' ' + (x.name || '')).trim();
      const D = (pb && pb.domaines ? pb.domaines() : []).filter((d) => d && !d.closed).sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr'));
      const P = C.projets().filter((p) => !p.closed).sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr'));
      let puces = D.filter((d) => /^(pro|perso)$/i.test(String(d.name || '').trim()));
      if (!puces.length) puces = D.filter((d) => d.epingle);
      const tm = C.partage() && D.find((d) => d.id === 'tmnous'); if (tm && !puces.includes(tm)) puces = puces.concat([tm]);
      return { puces: puces.map((d) => ['d:' + d.id, nom(d)]), domaines: D.map((d) => ['d:' + d.id, nom(d)]), projets: P.map((p) => ['p:' + p.id, nom(p)]) };
    }
    function nouvelleTacheF(ctx) {
      ctx = ctx || {}; X = null; const Lx = lieux(), ou = ctx.ou || (ctx.projetTache ? 'p:' + ctx.projetTache : '');
      TQ = { ou };
      ouvrirF(tete('Nouvelle tâche', '<span class="aide">se fait et se coche</span>')
        + `<div class="champ"><span class="lbl">Tâche</span><input class="in" id="tq-t" value="${esc(ctx.t || '')}" placeholder="Appeler la caisse, envoyer le devis…" autocomplete="off" enterkeyhint="done"></div>`
        + `<div class="champ"><span class="lbl">Elle vit dans</span><div class="choix" id="tq-puces">${Lx.puces.map(([k, l]) => `<button type="button" data-ou="${esc(k)}" aria-pressed="${ou === k}">${esc(l)}</button>`).join('')}</div>
            <select class="in" id="tq-ou" aria-label="ou un projet"><option value="">${Lx.puces.length ? '… ou un projet, un autre domaine' : '— choisir un projet ou un domaine'}</option>
            ${Lx.projets.length ? `<optgroup label="Projets">${Lx.projets.map(([k, l]) => `<option value="${esc(k)}"${ou === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>` : ''}
            ${Lx.domaines.length ? `<optgroup label="Domaines">${Lx.domaines.map(([k, l]) => `<option value="${esc(k)}"${ou === k && !Lx.puces.some((p) => p[0] === k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>` : ''}</select></div>`
        + `<div class="champ" id="tq-qui-c" hidden><span class="lbl">Pour qui</span><div class="choix" id="tq-qui">${quiBtns(null)}</div></div>`
        + `<div class="champ"><span class="lbl">Jour où la faire</span><div class="rang"><input class="in" type="date" id="tq-jour" value="${esc(ctx.jour || '')}" style="flex:0 1 170px">${jourBtns('tq-jour')}</div><span class="note aide">Pas obligatoire : sans jour, elle reste dans sa liste.</span></div>`
        + `<div class="champ"><span class="lbl">Échéance</span><div class="rang"><input class="in" type="date" id="tq-due" value="${esc(ctx.due || '')}" style="flex:0 1 170px"><span class="note aide">à rendre au plus tard (facultatif)</span></div></div>`
        + `<label class="coche"><input type="checkbox" id="tq-admin" ${ctx.admin ? 'checked' : ''}> Admin : à faire pendant une séance d’admin</label>`
        + `<div class="pied"><button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-r="tqOk">Ajouter la tâche</button></div>`);
      majQui(); setTimeout(() => { const t = $('tq-t'); if (t) t.focus(); }, 60);
    }
    /* « pour qui » (tâches d'une ligne commune) : moi, l'autre, les deux (= pas de champ qui) */
    function quiBtns(v) { const pd = C.partage(); if (!pd) return '';
      return [[pd.moi, C.nomDe(pd.moi) || 'Moi'], [pd.autre, C.nomDe(pd.autre) || 'L’autre'], ['', 'Les deux']].map(([k, l]) => `<button type="button" data-qui="${esc(k)}" aria-pressed="${(v || '') === k}">${esc(l)}</button>`).join(''); }
    function majQui() { const c = $('tq-qui-c'); if (!c) return; const ou = (TQ && TQ.ou) || ($('tq-ou') && $('tq-ou').value) || '';
      const l = ou && C.ligneDe(ou); c.hidden = !(C.partage() && l && C.ligneCommune(l, ou)); }
    const jourBtns = (id) => `<button type="button" class="xb" data-jr="${id}" data-v="0">Aujourd’hui</button><button type="button" class="xb" data-jr="${id}" data-v="1">Demain</button>`;
    async function tqOk() {
      const ou = (TQ && TQ.ou) || $('tq-ou').value, t = $('tq-t').value.trim();
      if (!t) { toast('Écris la tâche'); $('tq-t').focus(); return; }
      if (!ou) { toast('Choisis où elle vit : Pro, Perso ou un projet'); return; }
      const q = { t, ou, jour: $('tq-jour').value || null, due: $('tq-due').value || null, admin: $('tq-admin').checked };
      const qb = $('tq-qui-c') && !$('tq-qui-c').hidden && $f.querySelector('#tq-qui [aria-pressed="true"]'); if (qb && qb.dataset.qui) q.qui = qb.dataset.qui;
      fermer(); const x = await C.creerTache(q); if (x) { toast('Tâche ajoutée · ' + x.de + (q.jour ? ' · ' + dateL(q.jour) : '')); apres(x); }
    }
    /* la fiche d'une tâche de projet ou de domaine : où elle vit, la cocher, changer son jour */
    /* la fiche d'une échéance (09.12) : la changer sur place (comme la pastille de l'Établi), cocher la tâche */
    function ficheEcheance(x) {
      X = x; const pr = C.profil(), eta = !window.LocusProfil || window.LocusProfil.actif(pr, 'etabli'), A = auj();
      const ven = (() => { let d = plusJ(A, 1); while (parse(d).getDay() !== 5) d = plusJ(d, 1); return d; })();
      const retard = x.jour < A;
      ouvrirF(tete(esc(x.titre), x.ech === 'projet' ? 'Échéance du projet' : 'Échéance · ' + esc(x.de || ''))
        + `<div class="info"><b>⚑ ${esc(dateL(x.jour))}</b>${retard ? '<span class="note" style="color:var(--bad)">dépassée</span>' : ''}</div>`
        + (x.ech === 'tache' ? `<label class="coche"><input type="checkbox" id="d-fait"> Faite</label>` : '')
        + `<div class="champ"><span class="lbl">Changer l’échéance</span><div class="choix">${[['Demain', plusJ(A, 1)], ['Vendredi', ven], ['+1 semaine', plusJ(x.jour < A ? A : x.jour, 7)]].map(([l, d]) => `<button type="button" data-r="ech" data-ech="${d}">${l}</button>`).join('')}<button type="button" data-r="ech" data-ech="">Retirer</button></div>
            <div class="rang"><input class="in" type="date" id="d-date" value="${esc(x.jour)}" aria-label="Autre date" style="flex:0 1 170px"><button type="button" class="xb" data-r="echDate">Mettre cette date</button></div></div>`
        + `<div class="pied">${o.ouvrirProjet && !x.dom ? '<button class="btn" type="button" data-r="projet">Ouvrir le projet</button>' : eta ? lien(base + 'etabli/#' + (x.dom ? 'd' : 'p') + ':' + encodeURIComponent(x.id), 'Ouvrir dans l’Établi', '') : ''}<button class="btn pri" type="button" data-r="fermer">Fermer</button></div>`);
    }
    function ficheTache(x) {
      X = x;
      ouvrirF(tete(esc(x.titre), x.retard ? 'Tâche · en retard' : 'Tâche')
        + `<div class="info"><span class="note">Vit dans : <b>${esc(x.de || '')}</b></span></div>`
        + `<label class="coche"><input type="checkbox" id="q-fait" ${x.fait ? 'checked' : ''}> Faite</label>`
        + `<div class="champ"><span class="lbl">Jour où la faire</span><div class="rang"><input class="in" type="date" id="q-jour" value="${esc(x.jour || '')}" style="flex:0 1 170px">${jourBtns('q-jour')}<button type="button" class="xb" data-jr="q-jour" data-v="">Sans jour</button></div>${x.retard ? '<span class="note aide">Prévue un jour passé et pas faite : elle reste visible jusqu’à ce que tu la coches ou la déplaces.</span>' : ''}</div>`
        + `<div class="champ"><span class="lbl">Échéance</span><div class="rang"><input class="in" type="date" id="q-due" value="${esc(x.due || '')}" style="flex:0 1 170px"><button type="button" class="xb" data-jr="q-due" data-v="">Sans échéance</button></div></div>`
        + (x.commun && C.partage() ? `<div class="champ"><span class="lbl">♥ Pour qui</span><div class="choix" id="q-qui">${quiBtns(x.qui)}</div></div>` : '')
        + `<label class="coche"><input type="checkbox" id="q-admin" ${x.admin ? 'checked' : ''}> Admin</label>`
        + `<div class="pied">${o.ouvrirProjet && String(x.ou).startsWith('p:') ? '<button class="btn" type="button" data-r="qProjet">Ouvrir le projet</button>' : lien(base + 'etabli/#' + String(x.ou).replace(':', ':'), String(x.ou).startsWith('d:') ? 'Ouvrir le domaine' : 'Ouvrir le projet')}<button class="btn pri" type="button" data-r="qtOk">Enregistrer</button></div>`);
    }
    async function qtOk() {
      const x = X, jour = $('q-jour').value || null, due = $('q-due').value || null, admin = $('q-admin').checked, ch = { jour, due, admin };
      const qb = $f.querySelector('#q-qui [aria-pressed="true"]'); if (qb) ch.qui = qb.dataset.qui || null;
      fermer(); if (await C.modifierTache(x, ch)) toast(jour ? 'Le ' + dateL(jour) : 'Sans jour');
    }
    /* « Agenda : moi / TMNOÜS » (10.12) : seulement si partage_droit() répond ; un événement commun créé par l'autre le dit */
    function agendaChamp(r) {
      const pd = C.partage(); if (!pd) return '';
      if (r && r.commun && r.user_id && r.user_id !== pd.moi) return `<div class="champ" id="e-ag-c"><span class="lbl">Agenda</span><span class="note">♥ TMNOÜS · ajouté par ${esc(C.nomDe(r.user_id) || 'l’autre')}</span></div>`;
      return `<div class="champ" id="e-ag-c"><span class="lbl">Agenda</span><div class="choix" id="e-ag"><button type="button" data-agd="moi" aria-pressed="${!AGD}">Moi</button><button type="button" data-agd="commun" aria-pressed="${AGD}">♥ TMNOÜS</button></div></div>`;
    }
    /* un événement : nouveau (ctx = {jour, moment | debut}) ou à modifier (r) */
    function nouvelEvenement(ctx, r) {
      ctx = ctx || {}; X = null; OCC = (r && ctx.occ) || null;
      const jour = ctx.jour || auj();
      R = r ? Object.assign({}, r) : Object.assign({ type: 'rdv', titre: '', jour, moment: ctx.moment || null, debut: ctx.debut || null, duree_min: 60, options: {} }, ctx.preset || {}, ctx.projet ? { lien: { projet: ctx.projet } } : {});
      const pb = PB0(), pLie = R.lien && R.lien.projet && pb ? (pb.get ? pb.get(R.lien.projet) : (pb.liste() || []).find((p) => p.id === R.lien.projet)) : null; /* événement lié à un projet (02.12) */
      const rp0 = C.repeteDe(R);
      AGD = r ? !!r.commun : !!ctx.commun;
      AGS = R.type === 'projet' || R.type === 'tache' ? null : (C.agendaDe(R) || {}).id || null;
      const ags = C.agendasPriv(), NEUF = C.neuf();
      /* l'heure de fin (11.12) : celle de options.fin (plusieurs jours, ou après minuit), sinon début + durée */
      const fin0 = (R.options && R.options.fin) || (() => { const [hh, mm] = String(R.debut || ctx.debut || '09:00').split(':').map(Number), t = (hh * 60 + mm + (R.duree_min || 60)) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); })();
      const op = R.options || {}, m = R.debut ? 'heure' : R.moment || (r ? 'jour' : ctx.debut ? 'heure' : ctx.moment ? ctx.moment : ctx.jour ? 'jour' : 'heure');
      const projets = C.projets().filter((p) => p.size !== 'perm').sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr'));
      const durees = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480];
      const absent = C.etat().evAbsent, pr = C.profil(), modeles = pr.modeles || [];
      ETIQ = new Set(op.etiquettes || []);
      const sugg = [...new Set([...(pr.regles || []).flatMap((x) => x.etiquettes || []), 'sport', 'temps libre', ...ETIQ])];
      const chaine = r && r.modele ? C.chaineDe(r.modele).filter((y) => y.modele_role !== 'ancre').sort((a, b) => (a.jour + a.debut < b.jour + b.debut ? -1 : 1)) : [];
      ouvrirF(tete(r ? 'Modifier' : 'Nouveau', r ? esc((r.modele_role === 'ancre' ? 'Modèle · ' : '') + (r.type === 'projet' || r.type === 'tache' ? TYPE_N[r.type] : (C.agendaDe(r) || {}).nom || TYPE_N[r.type] || '')) : 'dans le calendrier')
        + (!r && modeles.length ? `<div class="champ" id="e-mod-c"><span class="lbl">Modèle</span><div class="choix">${modeles.map((m2) => `<button type="button" data-modele="${esc(m2.id)}" aria-pressed="false">${esc(m2.nom)}</button>`).join('')}<button type="button" data-r="modeles" style="border:0;text-decoration:underline">Régler les modèles</button></div></div>` : '')
        + (!r && !modeles.length ? '<div class="pied" style="justify-content:flex-start;margin:0"><button type="button" class="xb" data-r="modeles">Modèles (UMA…)</button></div>' : '')
        + agendaChamp(r)
        + (chaine.length ? `<p class="note" id="e-chaine">Avec : ${chaine.map((y) => esc(y.titre) + ' ' + (y.jour !== r.jour ? '(veille) ' : '') + hCourt(y.debut)).join(' · ')}. Déplacer ou supprimer l’ensemble se fait ici.</p>` : '')
        + (r && r.type === 'admin' ? `<div class="pied" style="justify-content:flex-start;margin:0">${lien(base + 'admin/?jour=' + encodeURIComponent(r.jour), 'Ouvrir l’Admin', 'pri')}</div>` : '')
        /* les pastilles = les agendas (11.12) ; « Projet » (placer un projet) et l'ancienne « Tâche » restent à part */
        + `<div class="choix" id="e-type" role="group" aria-label="Agenda">${ags.map((a) => `<button type="button" data-pag="${esc(a.id)}" aria-pressed="${AGS === a.id}" style="--c:${esc(a.couleur || TYPE_C[a.type] || 'var(--ink-3)')}"><i class="pt"></i>${esc(a.nom)}</button>`).join('')}`
          + TYPES.filter(([k]) => (k === 'tache' ? R.type === 'tache' : k === 'projet' && (r || pLie ? R.type === 'projet' : true))).map(([k, l, c]) => `<button type="button" data-type="${k}" aria-pressed="${R.type === k}" style="--c:${c}"><i class="pt"></i>${l}</button>`).join('') + `</div>`
        + (absent ? '<p class="note" id="e-absent">Pour les activités, jobs et rendez-vous : lance d’abord supabase/calendrier.sql dans Supabase. Projet et tâche marchent déjà.</p>' : '')
        + `<div class="champ" id="e-projet-c" hidden><span class="lbl">Projet</span><select class="in" id="e-projet"><option value="">— un bloc libre (titre ci-dessous)</option>${projets.map((p) => `<option value="${esc(p.id)}">${esc(((p.emoji || '') + ' ' + p.name).trim())}</option>`).join('')}</select><span class="note aide">Un projet de l’Établi se place comme dans la routine (son jour, sa demi-journée ou son heure).</span></div>`
        + `<div class="champ" id="e-titre-c"><span class="lbl">Titre</span><input class="in" id="e-titre" value="${esc(R.titre || '')}" placeholder="Dentiste, cours de parkour…" autocomplete="off" enterkeyhint="done"></div>`
        + `<div class="champ"><span class="lbl">Jour</span><div class="rang"><input class="in" type="date" id="e-jour" value="${esc(R.jour)}" style="flex:0 1 170px"><label class="coche" id="e-plus-c" style="font-size:13.5px"><input type="checkbox" id="e-plus" ${R.jusqu_au ? 'checked' : ''}> plusieurs jours</label></div>
          <div class="rang" id="e-jusqu-c"${R.jusqu_au ? '' : ' hidden'}><span class="note">jusqu’au</span><input class="in" type="date" id="e-jusqu" value="${esc(R.jusqu_au || R.jour)}" style="flex:0 1 170px"></div></div>`
        + `<div class="champ"><span class="lbl">Quand</span><div class="choix" id="q-mom">${MOMS.map(([k, l]) => `<button type="button" data-q="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>
          <div class="rang" id="q-h"${m === 'heure' ? '' : ' hidden'}><input class="in" type="time" id="q-heure" value="${esc(R.debut || ctx.debut || '09:00')}" step="900" aria-label="Début" style="flex:0 1 130px">${NEUF
            ? `<span class="rang" id="e-duree" style="flex:0 1 auto;gap:6px"><span class="note">à</span><input class="in" type="time" id="e-fin" value="${esc(fin0)}" step="900" aria-label="Fin" style="flex:0 1 130px"></span>`
            : `<select class="in" id="e-duree" aria-label="Durée" style="flex:0 1 130px">${durees.map((d) => `<option value="${d}"${(R.duree_min || 60) === d ? ' selected' : ''}>${fmtMin(d)}</option>`).join('')}</select>`}</div></div>`
        + `<div class="champ" id="e-rep-c"><span class="lbl">Répéter</span><div class="rang"><select class="in" id="e-rep" style="flex:0 1 220px">${[['', 'Non'], ['jour', 'Chaque jour'], ['semaine', 'Chaque semaine'], ['2semaines', 'Toutes les 2 semaines'], ['mois', 'Chaque mois']].concat(NEUF || (rp0 && rp0.f === 'an') ? [['an', 'Chaque année']] : []).map(([k, l]) => `<option value="${k}"${(rp0 ? rp0.f : '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
            <span class="note" id="e-rep-f-c"${rp0 ? '' : ' hidden'}>jusqu’au</span><input class="in" type="date" id="e-rep-f" value="${esc((rp0 && rp0.fin) || '')}" aria-label="Jusqu’au (facultatif)" style="flex:0 1 170px"${rp0 ? '' : ' hidden'}></div>
            ${OCC ? `<span class="note">Ce jour-là fait partie d’une série qui commence le ${esc(dateL(R.jour))} : ce que tu changes ici vaut pour toute la série.</span>` : ''}</div>`
        + `<div class="champ" id="e-etiq-c"><span class="lbl">Étiquettes</span><div class="choix" id="e-etiq">${sugg.map((t) => `<button type="button" data-etiq="${esc(t)}" aria-pressed="${ETIQ.has(t)}">${esc(t)}</button>`).join('')}</div><input class="in" id="e-etiq-n" placeholder="Une autre étiquette (Entrée)" autocomplete="off" style="height:36px;font-size:14px"><span class="note aide">Elles comptent dans les règles de la semaine (sport, temps libre…).</span></div>`
        + `<div class="champ" id="e-lien-c"><span class="lbl">Projet lié</span><select class="in" id="e-lien"><option value="">— aucun</option>${projets.map((p) => `<option value="${esc(p.id)}"${R.lien && R.lien.projet === p.id ? ' selected' : ''}>${esc(((p.emoji || '') + ' ' + p.name).trim())}</option>`).join('')}</select><div id="e-lien-t"></div></div>`
        + `<div class="champ" id="e-rap-c"><span class="lbl">Rappels</span><div class="choix" id="e-rap"></div>
            <div class="rang"><input class="in" type="number" min="0" step="1" id="e-rap-n" value="30" aria-label="Combien" style="flex:0 1 80px"><select class="in" id="e-rap-u" aria-label="Unité" style="flex:0 1 120px"><option value="1">minutes</option><option value="60">heures</option><option value="1440">jours</option></select><span class="note">avant</span><button type="button" class="xb" data-r="rapPlus">Ajouter</button></div>
            <p class="note" id="e-rap-etat"></p></div>`
        + `<div class="champ" id="e-lieu-c"><span class="lbl">Lieu</span><input class="in" id="e-lieu" value="${esc(R.lieu || '')}" autocomplete="off"></div>`
        + `<details id="e-opt"${op.declare || op.trajet_min || op.prepa_min ? ' open' : ''}><summary class="lbl" style="cursor:pointer">Options</summary><div class="champ" style="margin-top:8px">
            <label class="coche" id="e-decl-c"><input type="checkbox" id="e-decl" ${op.declare ? 'checked' : ''}> Déclaré (gain intermédiaire)</label>
            <div class="rang"><span class="note" style="width:92px">Trajet</span><input class="in" type="number" min="0" step="5" id="e-trajet" value="${op.trajet_min || ''}" placeholder="0" style="flex:0 1 90px"><span class="note">min (avant et après)</span></div>
            <div class="rang"><span class="note" style="width:92px">Préparation</span><input class="in" type="number" min="0" step="5" id="e-prepa" value="${op.prepa_min || ''}" placeholder="0" style="flex:0 1 90px"><span class="note">min (avant)</span></div></div></details>`
        + `<div class="champ" id="e-note-c"><span class="lbl">Note</span><textarea class="in" id="e-note" rows="2">${esc(R.note || '')}</textarea></div>`
        + `<div class="pied">${OCC ? '<button class="btn dang gauche" type="button" data-r="occSuppr">Supprimer ce jour-là</button>' : ''}${r ? `<button class="btn dang${OCC ? '' : ' gauche'}" type="button" data-r="evSuppr">${chaine.length ? 'Supprimer tout' : OCC ? 'Supprimer la série' : 'Supprimer'}</button>` : ''}<button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-r="evOk">Enregistrer</button></div>`);
      RAP = Array.isArray(R.rappels) ? R.rappels.slice() : r ? [] : C.rapAgenda(C.agendaDe(R)); RAPAUTO = !r && !Array.isArray(R.rappels); vRap(); notifEtat();
      MOD = null; majForm(); if (!r) setTimeout(() => { const t = $('e-titre'); if (t) t.focus(); }, 60);
    }
    let MOD = null, ETIQ = new Set(), RAP = [], RAPAUTO = false, OCC = null, AGD = false, AGS = null;
    /* les rappels (02.12) : une liste de minutes avant le début, envoyés par la fonction Supabase « rappels » (supabase/rappels.sql) */
    const rapL = (m) => (m <= 0 ? 'à l’heure' : m % 1440 === 0 ? (m / 1440) + (m === 1440 ? ' jour' : ' jours') + ' avant' : m % 60 === 0 ? (m / 60) + ' h avant' : m > 60 ? Math.floor(m / 60) + ' h ' + pad(m % 60) + ' avant' : m + ' min avant');
    function vRap() { const z = $('e-rap'); if (!z) return; RAP = [...new Set(RAP)].sort((a, b) => b - a); z.innerHTML = RAP.map((m, i) => `<button type="button" data-rap="${i}" aria-pressed="true" title="Enlever">🔔 ${esc(rapL(m))} ✕</button>`).join('') || '<span class="note">aucun</span>'; }
    function rapPlus() { const n = Math.round(+$('e-rap-n').value), u = +$('e-rap-u').value || 1; if (!(n >= 0)) { toast('Un nombre, 0 ou plus'); return; } const m = n * u; if (m > 60 * 24 * 365) { toast('Au plus un an avant'); return; } RAP.push(m); RAPAUTO = false; vRap(); notifEtat(); }
    async function notifEtat() {
      const z = $('e-rap-etat'); if (!z) return; if (!window.LocusNotif || !o.sb) { z.textContent = ''; return; }
      const e = await window.LocusNotif.etat(o.sb); if (!$f.contains(z)) return;
      z.innerHTML = e === 'on' ? 'Les rappels arrivent sur cet appareil (et les autres où les notifications sont activées).'
        : e === 'non' ? 'Ce navigateur ne reçoit pas de notifications (sur iPhone : installer Locus sur l’écran d’accueil, puis l’ouvrir depuis là). Les rappels arriveront sur tes autres appareils activés.'
        : 'Les notifications ne sont pas activées sur cet appareil. <button type="button" class="xb" data-r="notifOn">Activer ici</button>';
    }
    /* les tâches de l'événement = celles du projet lié (décision 11), à cocher ici */
    function vLienT() {
      const z = $('e-lien-t'), sel = $('e-lien'); if (!z || !sel) return; const p = sel.value && C.projet(sel.value);
      if (!p) { z.innerHTML = ''; return; }
      const L = p.tasks || [], ouv = L.map((x, i) => [x, i]).filter(([x]) => x && !window.Projets.estSection(x));
      /* ETA-08 (08.12) : une étape est un titre de groupe, sans case ; faite toute seule quand toutes ses tâches le sont */
      z.innerHTML = ouv.length ? `<div class="taches-p">${ouv.map(([x, i]) => window.Projets.estEtape(L, i)
        ? `<div class="etape-p" style="font-size:14px;padding:6px 0 2px ${(window.Projets.niveau(x) || 0) * 16}px${x.d ? ';opacity:.55' : ''}"><b>${esc(x.t || '')}</b>${x.d ? ' ✓' : ''}</div>`
        : `<label class="coche" style="font-size:14px;padding-left:${(window.Projets.niveau(x) || 0) * 16}px${x.d ? ';opacity:.55' : ''}"><input type="checkbox" data-tp="${i}" ${x.d ? 'checked' : ''}> ${esc(x.t || '')}</label>`).join('')}</div>`
        + (o.ouvrirProjet ? '<button class="xb" type="button" data-r="lienProjet">Ouvrir le projet</button>' : lien(base + 'etabli/#p:' + encodeURIComponent(p.id), 'Ouvrir le projet')) : `<span class="note">Pas de tâche dans ce projet. ${o.ouvrirProjet ? '' : lien(base + 'etabli/#p:' + encodeURIComponent(p.id), 'Ouvrir le projet')}</span>`;
    }
    function majForm() {
      const md = !!MOD; ['e-type', 'e-ag-c', 'e-rep-c', 'e-titre-c', 'e-rap-c', 'e-lien-c', 'e-lieu-c', 'e-opt', 'e-note-c', 'e-etiq-c', 'e-plus-c'].forEach((id) => { const n = $(id); if (n) n.hidden = md; });
      if (md) { $('e-projet-c').hidden = true; $('e-plus').checked = false; $('e-jusqu-c').hidden = true; $('e-duree').hidden = true; $f.querySelectorAll('#q-mom button').forEach((b) => { b.hidden = b.dataset.q !== 'heure'; }); $('q-h').hidden = false; return; }
      $f.querySelectorAll('#q-mom button').forEach((b) => { b.hidden = false; });
      const ty = R.type, pj = ty === 'projet' && $('e-projet').value, ta = ty === 'tache' && !R.id;
      $('e-etiq-c').hidden = !!pj || ta;
      $('e-projet-c').hidden = ty !== 'projet' || !!R.id; $('e-titre-c').hidden = !!pj; $('e-decl-c').hidden = ty !== 'job';
      $('e-rap-c').hidden = !!pj || ta; $('e-lieu-c').hidden = !!pj || ta; $('e-lien-c').hidden = ty === 'projet' || ta; vLienT(); $('e-opt').hidden = !!pj || ta; $('e-note-c').hidden = !!pj || ta; $('e-plus-c').hidden = !!pj || ta;
      if (pj || ta) { $('e-plus').checked = false; $('e-jusqu-c').hidden = true; }
      $('e-duree').hidden = !!pj || ta;
      $('e-rep-c').hidden = !!pj || ta || !!R.modele || $('e-plus').checked;
    }
    async function evOk() {
      const t = $('e-titre').value.trim(), jour = $('e-jour').value, k = ($f.querySelector('#q-mom [aria-pressed="true"]') || {}).dataset || {};
      if (!jour) { toast('Choisis un jour'); return; }
      const q = { moment: k.q === 'matin' || k.q === 'aprem' ? k.q : null, debut: k.q === 'heure' ? $('q-heure').value || '09:00' : null };
      if (MOD) { const m2 = MOD, h0 = $('q-heure').value || m2.debut; fermer(); const id = await C.creerModele(m2, jour, h0); if (id) toast(m2.nom + ' ajouté, avec ' + (m2.elements || []).length + ' éléments'); return; }
      const pj = R.type === 'projet' && !R.id && $('e-projet').value;
      if (pj) { const x = C.elProjet(pj); fermer(); if (x) await C.poser(x, Object.assign({ jour }, q)); return; }
      if (!t) { toast('Il faut un titre'); $('e-titre').focus(); return; }
      if (R.type === 'tache' && !R.id) { fermer(); await C.nouvelleTache(t, jour, q); toast('Tâche ajoutée'); return; }
      let plus = $('e-plus').checked ? $('e-jusqu').value : null;
      /* fin (11.12) : le même jour = une durée ; avant le début = après minuit (lendemain) ; plusieurs jours = options.fin */
      const fe = $('e-fin'), toM = (h) => { const [a, b] = String(h || '').split(':').map(Number); return a * 60 + (b || 0); };
      let duree = q.debut && !fe ? +$('e-duree').value : null, finH = null;
      if (q.debut && fe) { const f = fe.value || q.debut, dm = toM(f) - toM(q.debut);
        if (plus && plus > jour) finH = f; else if (dm > 0) duree = Math.max(5, dm); else if (!$('e-rep-c').hidden && $('e-rep').value) duree = Math.min(1440, dm + 1440); else { plus = plusJ(jour, 1); finH = f; } }
      const n = (v) => { const x = Math.max(0, Math.round(+v || 0)); return x || undefined; };
      const li = $('e-lien').value; R.lien = li ? Object.assign({}, R.lien || {}, { projet: li }) : null;
      const opt = Object.assign({}, R.options || {}, { declare: R.type === 'job' && $('e-decl').checked ? true : undefined, trajet_min: n($('e-trajet').value), prepa_min: n($('e-prepa').value), etiquettes: ETIQ.size ? [...ETIQ] : undefined });
      const rv = $('e-rep-c').hidden ? '' : $('e-rep').value, rpa = C.repeteDe(R);
      opt.repete = rv ? Object.assign({ f: rv }, $('e-rep-f').value && $('e-rep-f').value >= jour ? { fin: $('e-rep-f').value } : {}, rpa && rpa.sauf && rpa.sauf.length ? { sauf: rpa.sauf.filter((d) => d >= jour) } : {}) : undefined;
      opt.fin = finH || undefined; opt.agenda = AGS || undefined;
      Object.keys(opt).forEach((x) => { if (opt[x] === undefined) delete opt[x]; });
      const r = Object.assign({}, R, { rappels: RAP.length ? RAP.slice() : null, titre: t, jour, jusqu_au: plus && plus > jour ? plus : null, moment: q.moment, debut: q.debut, duree_min: q.debut ? duree : R.duree_min || null,
        lieu: $('e-lieu').value.trim() || null, note: $('e-note').value.trim() || null, options: opt });
      if ($('e-ag') && !$('e-ag-c').hidden) r.commun = AGD;
      fermer(); const id = await C.enregistrerEv(r); if (id) { toast(R.id ? 'Modifié' : 'Ajouté'); if (!R.id) apres({ id }); }
    }
    async function clic(e) {
      const b = e.target.closest('button'); if (!b) return;
      { const w = b.closest('[data-pa]'), id = w && w.dataset.pa;
        if (b.hasAttribute('data-pa-del')) { PADEL = id; ficheAgendas(); return; }
        if (b.hasAttribute('data-pa-non')) { PADEL = null; ficheAgendas(); return; }
        if (b.hasAttribute('data-pa-oui')) { PADEL = null; await changerAgendas((A) => { const i = A.findIndex((a) => a.id === id); if (i >= 0 && A.length > 1) A.splice(i, 1); }); return; }
        if (b.dataset.paCoul) { await changerAgendas((A) => { const a = A.find((x) => x.id === id); if (a) a.couleur = b.dataset.paCoul; }); return; }
        if (b.hasAttribute('data-pa-plus')) { const nom = ($('pa-nom').value || '').trim(); if (!nom) { toast('Donne-lui un nom'); return; }
          await changerAgendas((A) => A.push({ id: 'a' + Date.now().toString(36), nom, couleur: COUL_CAL[A.length % COUL_CAL.length], type: 'rdv' })); return; } }
      if (b.dataset.agDel) { AGDEL = b.dataset.agDel; ficheAgendas(); return; }
      if (b.hasAttribute('data-ag-non')) { AGDEL = null; ficheAgendas(); return; }
      if (b.dataset.agOui) { AGDEL = null; await C.agenda('retirer', { id: b.dataset.agOui }); toast('Agenda retiré'); ficheAgendas(); return; }
      if (b.dataset.agCoul) { const w = b.closest('[data-ag]'); if (w) { await C.agenda('changer', { id: w.dataset.ag, champs: { couleur: b.dataset.agCoul } }); ficheAgendas(); } return; }
      if (b.hasAttribute('data-ag-plus')) { const nom = $('ag-nom').value.trim(), url = $('ag-url').value.trim();
        if (!nom || !/^(https|webcal):\/\//i.test(url)) { toast('Il faut un nom et un lien qui commence par https:// (ou webcal://)'); return; }
        if (await C.agenda('ajouter', { nom, url })) { toast('Agenda ajouté'); ficheAgendas(); } return; }
      if (b.dataset.rtX) { const k = b.dataset.rtX; RT.types[k] = (RT.types[k] || []).filter((m) => m !== +b.dataset.m); if (!RT.types[k].length) delete RT.types[k]; ficheRappels(); return; }
      if (b.dataset.rtPlus) { const k = b.dataset.rtPlus, z = b.closest('[data-rt]'), n = Math.round(+z.querySelector('[data-rt-n]').value), u = +z.querySelector('[data-rt-u]').value || 1;
        if (!(n >= 0)) { toast('Un nombre, 0 ou plus'); return; } RT.types[k] = [...new Set((RT.types[k] || []).concat([n * u]))]; ficheRappels(); return; }
      if (b.hasAttribute('data-rt-ok')) { /* rappelTaches: undefined = retiré du profil (JSON) */
        const q = { agendas: C.agendasPriv().map((a) => Object.assign({}, a, { rap: (RT.types[a.id] || []).slice() })), rappelTaches: $('rt-on').checked ? { h: $('rt-h').value || '08:00' } : undefined };
        RT = null; fermer(); if (await C.enregistrerProfil(q)) toast('Rappels enregistrés'); return; }
      if (b.dataset.cgDel) { if (await C.retirerConge(b.dataset.cgDel)) ficheConges(); return; }
      if (b.hasAttribute('data-cg-plus')) { const d0 = $('cg-s').value, d1 = $('cg-e').value; if (!d0) { toast('Choisis au moins le premier jour'); return; }
        if (await C.ajouterConge(d0, d1, $('cg-l').value)) { toast('Ajouté'); ficheConges(); } return; }
      if (b.dataset.pag) { const a = C.agendasPriv().find((x) => x.id === b.dataset.pag); if (!a) return; AGS = a.id; R.type = a.type || 'rdv';
        b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (RAPAUTO) { RAP = C.rapAgenda(a); vRap(); } majForm(); return; }
      if (b.dataset.type) { R.type = b.dataset.type; AGS = null; b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (RAPAUTO) { RAP = C.rapDefaut(R.type); vRap(); } majForm(); return; }
      if (b.dataset.modele) { const on = b.getAttribute('aria-pressed') !== 'true'; b.parentElement.querySelectorAll('[data-modele]').forEach((x) => x.setAttribute('aria-pressed', String(on && x === b)));
        MOD = on ? (C.profil().modeles || []).find((x) => x.id === b.dataset.modele) : null;
        if (MOD) { $f.querySelectorAll('#q-mom button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.q === 'heure'))); $('q-heure').value = MOD.debut || '08:30'; }
        majForm(); return; }
      if (b.dataset.rap != null) { RAP.splice(+b.dataset.rap, 1); RAPAUTO = false; vRap(); return; }
      if (b.dataset.etiq != null) { const t = b.dataset.etiq; if (ETIQ.has(t)) ETIQ.delete(t); else ETIQ.add(t); b.setAttribute('aria-pressed', String(ETIQ.has(t))); return; }
      if (b.dataset.qui != null && b.closest('#tq-qui, #q-qui')) { b.parentElement.querySelectorAll('button').forEach((y) => y.setAttribute('aria-pressed', String(y === b))); return; }
      if (b.dataset.agd) { AGD = b.dataset.agd === 'commun'; b.parentElement.querySelectorAll('button').forEach((y) => y.setAttribute('aria-pressed', String(y === b))); return; }
      if (b.dataset.ou) { TQ.ou = b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.ou; b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.ou === TQ.ou))); if (TQ.ou) $('tq-ou').value = ''; majQui(); return; }
      if (b.dataset.jr) { const i = $(b.dataset.jr); if (i) i.value = b.dataset.v === '' ? '' : plusJ(auj(), +b.dataset.v); return; }
      if (b.dataset.q) { b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); $('q-h').hidden = b.dataset.q !== 'heure'; return; }
      const r = b.dataset.r; if (!r) return;
      if (r === 'fermer') { fermer(); return; }
      if (r === 'evOk') { evOk(); return; }
      if (r === 'choixTache') { nouvelleTacheF(NCTX || {}); return; }
      if (r === 'choixEv') { nouvelEvenement(Object.assign({}, NCTX || {}, { evenement: true }), null); return; }
      if (r === 'tqOk') { tqOk(); return; }
      if (r === 'qtOk') { qtOk(); return; }
      if (r === 'qProjet') { const x = X; fermer(); if (x && o.ouvrirProjet) o.ouvrirProjet(String(x.ou).slice(2)); return; }
      if (r === 'rapPlus') { rapPlus(); return; }
      if (r === 'notifOn') { try { await window.LocusNotif.activer(o.sb, o.uid); toast('Notifications activées sur cet appareil'); window.LocusNotif.essai().catch(() => {}); } catch (e) { toast(msg(e)); } notifEtat(); return; }
      if (r === 'modeles') { ficheModeles(MOD && MOD.id); return; }
      if (r.startsWith('rg') || r.startsWith('md')) { regl(r, b); return; }
      if (r === 'projet') { const x = X; fermer(); if (x && o.ouvrirProjet) o.ouvrirProjet(x.id); return; }
      if (r === 'projetLie') { const pid = R && R.lien && R.lien.projet; fermer(); if (pid && o.ouvrirProjet) o.ouvrirProjet(pid); return; }
      if (r === 'lienProjet') { const id = $('e-lien').value; fermer(); if (id && o.ouvrirProjet) o.ouvrirProjet(id); return; }
      if (r === 'evSuppr') {
        if (!b.dataset.sur) { b.dataset.sur = '1'; b.textContent = 'Supprimer ?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sur; b.textContent = 'Supprimer'; } }, 4000); return; }
        fermer(); if (await C.supprimerEv(R.id)) toast('Supprimé'); return;
      }
      if (r === 'ech' && X && X.src === 'd') { const x = X, d = b.dataset.ech; fermer(); if (await C.changerEcheance(x, d || null)) toast(d ? 'Échéance : ' + dateL(d) : 'Échéance retirée'); return; }
      if (r === 'echDate') { const x = X, d = $('d-date').value; if (!d) { toast('Choisis une date'); return; } fermer(); if (await C.changerEcheance(x, d)) toast('Échéance : ' + dateL(d)); return; }
      if (r === 'occSuppr') { const id = R.id, d = OCC; fermer(); if (await C.sauterOcc(id, d)) toast('Supprimé ce jour-là'); return; }
      if (r === 'oter') { const x = X; fermer(); if (await C.oter(x)) toast('Enlevé'); return; }
      if (r === 'qOk') { const x = X, q = lireQuand(); if (!q.jour) { toast('Choisis un jour'); return; } fermer(); await C.poser(x, q); }
    }
    function change(e) {
      if (e.target.id === 'rt-on') { RT.taches = e.target.checked ? { h: ($('rt-h') && $('rt-h').value) || '08:00' } : null; const c = $('rt-h-c'); if (c) c.hidden = !e.target.checked; return; }
      { const w = e.target.closest && e.target.closest('[data-pa]'), id = w && w.dataset.pa;
        if (w && e.target.hasAttribute('data-pa-nom')) { const v = e.target.value.trim(); if (v) changerAgendas((A) => { const a = A.find((x) => x.id === id); if (a) a.nom = v; }); return; }
        if (w && e.target.hasAttribute('data-pa-vu')) { const v = e.target.checked; changerAgendas((A) => { const a = A.find((x) => x.id === id); if (a) { if (v) delete a.cache; else a.cache = true; } }); return; }
        if (w && e.target.hasAttribute('data-pa-type')) { const v = e.target.value; changerAgendas((A) => { const a = A.find((x) => x.id === id); if (a) a.type = v; }); return; } }
      if (e.target.dataset && e.target.dataset.agNom) { const v = e.target.value.trim(); if (v) C.agenda('changer', { id: e.target.dataset.agNom, champs: { nom: v } }); return; }
      const el = e.target;
      /* comme Google : changer le début déplace la fin d'autant (la durée reste) */
      if (el.id === 'q-heure' && $('e-fin')) { const toM = (h) => { const [x, y] = String(h || '').split(':').map(Number); return x * 60 + (y || 0); }, fe = $('e-fin');
        const avant = el.dataset.avant || el.defaultValue || el.value, du = (toM(fe.value) - toM(avant) + 1440) % 1440 || 60, t = (toM(el.value) + du) % 1440;
        fe.value = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); el.dataset.avant = el.value; return; }
      if (el.id === 'e-rep') { const on = !!el.value; $('e-rep-f').hidden = !on; $('e-rep-f-c').hidden = !on; return; }
      if (el.id === 'e-plus') { const rc = $('e-rep-c'); if (rc && el.checked) { rc.hidden = true; $('e-rep').value = ''; } else if (rc) majForm(); }
      if (el.id === 't-fait' && X) { C.cocherTache(X.id, el.checked); return; }
      if (el.id === 'q-fait' && X) { C.cocherEl(X, el.checked); return; }
      if (el.id === 'd-fait' && X) { const x = Object.assign({}, X, { src: 'q' }); C.cocherEl(x, el.checked).then((ok) => { if (ok && el.checked) { fermer(); toast('Faite'); } }); return; }
      if (el.id === 'tq-ou') { TQ.ou = el.value; $f.querySelectorAll('#tq-puces button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.ou === TQ.ou))); majQui(); return; }
      if (el.id === 'e-plus') { $('e-jusqu-c').hidden = !el.checked; if (el.checked && $('e-jusqu').value < $('e-jour').value) $('e-jusqu').value = $('e-jour').value; return; }
      if (el.id === 'e-projet') majForm();
      if (el.id === 'e-lien') vLienT();
      if (el.dataset.tp != null) { C.cocherTacheProjet($('e-lien').value, +el.dataset.tp, el.checked); setTimeout(vLienT, 0); }
    }
    /* ---------- régler les règles et les modèles (en attendant Mon Locus) : rangés dans le profil ---------- */
    const TYPES_R = [['conge', 'Congé'], ['admin', 'Admin'], ['activite', 'Activité'], ['job', 'Job'], ['rdv', 'Rendez-vous']];
    const liste = (t) => String(t || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    let RG = null, MD = null;
    /* Agendas et congés (inventaire du 08.12, repris du Planning de l'Établi) */
    let AGDEL = null;
    /* mes agendas (11.12) : nom, couleur, rôle (type), affiché ou non ; enregistrés tout de suite dans le profil */
    const ROLES = [['rdv', 'Sans rôle'], ['admin', 'Admin (tuile de l’accueil)'], ['job', 'Job (« déclaré »)'], ['conge', 'Congé']];
    let PADEL = null;
    function mesAgendas() {
      const A = C.agendasPriv();
      return `<span class="lbl">Mes agendas</span>` + A.map((a) => `<div class="ag" data-pa="${esc(a.id)}" style="--c:${esc(a.couleur || TYPE_C[a.type] || 'var(--ink-3)')}">
          <div class="rang"><i class="ag-p"></i><input class="in" data-pa-nom value="${esc(a.nom)}" aria-label="Nom de l’agenda" autocomplete="off" style="flex:1">
            <label class="coche" style="font-size:13px"><input type="checkbox" data-pa-vu ${a.cache ? '' : 'checked'}> affiché</label>${A.length > 1 ? `<button type="button" class="xb" data-pa-del aria-label="Retirer ${esc(a.nom)}">✕</button>` : ''}</div>`
        + (PADEL === a.id ? `<div class="rang"><span class="note">Retirer <b>${esc(a.nom)}</b> ? Ses événements restent, dans l’agenda de leur type.</span><button type="button" class="xb" data-pa-non>Annuler</button><button type="button" class="btn dang" data-pa-oui>Retirer</button></div>` : '')
        + `<div class="rang"><select class="in" data-pa-type aria-label="Rôle" style="flex:0 1 240px">${ROLES.concat(a.type === 'activite' ? [['activite', 'Sans rôle (activité)']] : []).map(([k, l]) => `<option value="${k}"${(a.type || 'rdv') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div class="choix ag-c">${COUL_CAL.concat(['#7EA6D8', '#B8B4AE']).map((k) => `<button type="button" data-pa-coul="${k}" aria-label="Couleur ${k}" aria-pressed="${String(a.couleur || '').toUpperCase() === k}" style="--k:${k}"></button>`).join('')}</div></div>`).join('')
        + `<div class="rang"><input class="in" id="pa-nom" placeholder="Nouvel agenda (Perso, Travail…)" autocomplete="off" style="flex:1"><button type="button" class="xb" data-pa-plus>Ajouter</button></div>`;
    }
    async function changerAgendas(fn) { const A = C.agendasPriv().map((a) => Object.assign({}, a)); fn(A); await C.enregistrerProfil({ agendas: A }); ficheAgendas(); }
    function ficheAgendas() {
      const L = C.agendas(), P = C.etat().proton || {};
      ouvrirF(tete('Agendas', C.neuf() ? '<span class="aide">tes agendas, et les calendriers Proton lus en attendant l’import</span>' : '<span class="aide">les calendriers Proton lus par Locus</span>')
        + (C.neuf() ? mesAgendas() + '<span class="lbl" style="margin-top:12px">Calendriers Proton</span>' : '')
        + (P.err ? `<p class="note" style="color:var(--bad)">${esc(P.err)}</p>` : '')
        + (L.length ? L.map((c) => `<div class="ag" data-ag="${esc(c.id)}" style="--c:${esc(C.coulCal(c.id))}"><div class="rang"><i class="ag-p"></i><input class="in" data-ag-nom="${esc(c.id)}" value="${esc(c.nom)}" aria-label="Nom de l’agenda" autocomplete="off" style="flex:1"><button type="button" class="xb" data-ag-del="${esc(c.id)}" aria-label="Retirer ${esc(c.nom)}">✕</button></div>`
          + (AGDEL === c.id ? `<div class="rang"><span class="note">Ne plus lire <b>${esc(c.nom)}</b> ? Il reste dans Proton.</span><button type="button" class="xb" data-ag-non>Annuler</button><button type="button" class="btn dang" data-ag-oui="${esc(c.id)}">Retirer</button></div>` : '')
          + `<div class="choix ag-c">${COUL_CAL.map((k) => `<button type="button" data-ag-coul="${k}" aria-label="Couleur ${k}" aria-pressed="${String(C.coulCal(c.id)).toUpperCase() === k}" style="--k:${k}"></button>`).join('')}</div></div>`).join('') : '<p class="note">Aucun agenda pour l’instant.</p>')
        + `<div class="champ"><span class="lbl">Ajouter un agenda</span><input class="in" id="ag-nom" placeholder="Nom (Perso, Travail…)" autocomplete="off"><input class="in" id="ag-url" placeholder="Lien de partage Proton (https://…)" autocomplete="off" inputmode="url">
            <span class="note aide">Dans Proton Calendar : réglages de l’agenda › Partager › « Partager avec tout le monde » (vue complète), puis copier le lien. Le lien reste dans ta base ; Locus ne montre que le nom et la couleur.</span></div>`
        + `<div class="pied"><button class="btn" type="button" data-r="fermer">Fermer</button><button class="btn pri" type="button" data-ag-plus>Ajouter</button></div>`);
    }
    /* Rappels (P-01, P-25) : par défaut pour chaque type d'événement, et les tâches du jour le matin */
    let RT = null;
    const TYPES_RAP = TYPES.filter((t) => t[0] !== 'projet' && t[0] !== 'tache');
    function ficheRappels() {
      const pr = C.profil(), AGR = C.agendasPriv(); if (!RT) RT = { types: Object.fromEntries(AGR.map((a) => [a.id, C.rapAgenda(a)])), taches: pr.rappelTaches ? Object.assign({}, pr.rappelTaches) : null };
      ouvrirF(tete('Rappels', '<span class="aide">ce que Locus propose d’office</span>')
        + `<div class="champ"><span class="lbl">Tâches du jour</span><div class="rang"><label class="coche"><input type="checkbox" id="rt-on" ${RT.taches ? 'checked' : ''}> Un rappel le matin, avec les tâches prévues ce jour-là</label></div>
            <div class="rang"${RT.taches ? '' : ' hidden'} id="rt-h-c"><span class="note">à</span><input class="in" type="time" id="rt-h" value="${esc((RT.taches && RT.taches.h) || '08:00')}" step="300" style="flex:0 1 130px"></div>
            <span class="note aide">Une seule notification, pas une par tâche. Rien quand aucune tâche n’a ce jour.</span></div>`
        + (C.neuf() ? `<span class="lbl">Par agenda</span><span class="note aide">Un nouvel événement de cet agenda reçoit ces rappels ; on peut toujours les changer dans sa fiche.</span>` : `<span class="lbl">Par type d’événement</span><span class="note aide">Un nouvel événement de ce type reçoit ces rappels ; on peut toujours les changer dans sa fiche.</span>`)
        + AGR.map((a) => [a.id, a.nom]).map(([k, l]) => { const L = (RT.types[k] || []).slice().sort((a, b) => b - a);
          return `<div class="champ rt-t" data-rt="${k}"><span class="note"><b>${esc(l)}</b></span><div class="choix">${L.map((m) => `<button type="button" data-rt-x="${k}" data-m="${m}" aria-pressed="true" title="Enlever">🔔 ${esc(rapL(m))} ✕</button>`).join('') || '<span class="note">aucun</span>'}</div>
            <div class="rang"><input class="in" type="number" min="0" step="1" data-rt-n value="30" aria-label="Combien" style="flex:0 1 80px"><select class="in" data-rt-u aria-label="Unité" style="flex:0 1 120px"><option value="1">minutes</option><option value="60">heures</option><option value="1440">jours</option></select><span class="note">avant</span><button type="button" class="xb" data-rt-plus="${k}">Ajouter</button></div></div>`; }).join('')
        + `<p class="note" id="e-rap-etat"></p>`
        + `<div class="pied"><button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-rt-ok>Enregistrer</button></div>`);
      notifEtat();
    }
    function ficheConges() {
      const L = C.conges(), fm = (d) => { const x = parse(d); return x.getDate() + ' ' + MOIS[x.getMonth()] + ' ' + x.getFullYear(); };
      ouvrirF(tete('Vacances et congés', '<span class="aide">hachurés dans le calendrier</span>')
        + (L.length ? `<div class="cg-l">${L.map((x) => `<div class="rang"><span style="flex:1"><b>${esc(x.l || 'Congé')}</b> <span class="note">${x.s === x.e || !x.e ? fm(x.s) : fm(x.s) + ' → ' + fm(x.e)}</span></span><button type="button" class="xb" data-cg-del="${esc(x.id)}" aria-label="Supprimer">✕</button></div>`).join('')}</div>` : '<p class="note">Rien de prévu.</p>')
        + `<div class="champ"><span class="lbl">Ajouter</span><div class="rang"><input class="in" type="date" id="cg-s" aria-label="Du" style="flex:1 1 140px"><input class="in" type="date" id="cg-e" aria-label="Au (facultatif)" style="flex:1 1 140px"></div><input class="in" id="cg-l" placeholder="Vacances, férié, congé…" aria-label="Libellé" autocomplete="off"><span class="note aide">Pour un seul jour, laisse la deuxième date vide.</span></div>`
        + `<div class="pied"><button class="btn" type="button" data-r="fermer">Fermer</button><button class="btn pri" type="button" data-cg-plus>Ajouter</button></div>`);
    }
    function ficheRegles() { RG = JSON.parse(JSON.stringify(C.profil().regles || [])); vRg(); }
    function vRg() {
      ouvrirF(tete('Règles de la semaine', 'Des compteurs, rien n’est bloqué') + RG.map((r, i) => `<div class="regle" data-i="${i}">
        <div class="rang"><input class="in" data-k="nom" value="${esc(r.nom || '')}" placeholder="Nom (Sport…)" aria-label="Nom"><button class="xb" type="button" data-r="rgSuppr" data-i="${i}" aria-label="Supprimer la règle">✕</button></div>
        <div class="rang"><input class="in" data-k="cible" type="number" min="0" step="0.5" value="${esc(r.cible)}" aria-label="Objectif" style="flex:0 1 80px">
          <select class="in" data-k="unite" aria-label="Unité" style="flex:1 1 130px"><option value="demi"${r.unite === 'demi' ? ' selected' : ''}>demi-journées</option><option value="fois"${r.unite !== 'demi' ? ' selected' : ''}>fois</option></select>
          <select class="in" data-k="periode" aria-label="Période" style="flex:1 1 130px"><option value="semaine"${r.periode !== 'mois' ? ' selected' : ''}>par semaine</option><option value="mois"${r.periode === 'mois' ? ' selected' : ''}>par mois</option></select></div>
        <span class="lbl">Ce qui compte</span>
        <div class="choix">${TYPES_R.map(([k, l]) => `<label class="coche" style="font-size:13.5px"><input type="checkbox" data-type-r="${k}" ${(r.types || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}<label class="coche" style="font-size:13.5px"><input type="checkbox" data-k="forge" ${r.forge ? 'checked' : ''}> Séances de la Forge</label></div>
        <input class="in" data-k="etiquettes" value="${esc((r.etiquettes || []).join(', '))}" placeholder="Étiquettes (sport, temps libre…)" aria-label="Étiquettes"></div>`).join('')
        + `<div class="pied" style="justify-content:flex-start"><button class="btn" type="button" data-r="rgPlus">+ Une règle</button></div>
        <p class="note aide">Demi-journées : une journée entière compte 2, un matin, un après-midi ou un élément à une heure compte 1. « Par mois » : le mois du jeudi de la semaine.</p>
        <div class="pied"><button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-r="rgOk">Enregistrer</button></div>`);
    }
    function lireRg() { $f.querySelectorAll('.regle').forEach((d) => { const r = RG[+d.dataset.i]; if (!r) return; const v = (k) => d.querySelector(`[data-k="${k}"]`);
      r.nom = v('nom').value.trim(); r.cible = Math.max(0, +v('cible').value || 0); r.unite = v('unite').value; r.periode = v('periode').value; r.forge = v('forge').checked || undefined;
      r.types = [...d.querySelectorAll('[data-type-r]')].filter((x) => x.checked).map((x) => x.dataset.typeR); r.etiquettes = liste(v('etiquettes').value); }); }
    /* les modèles (02.12, retours de Chloé) : on choisit d'abord lequel régler (un seul à la fois), et on saisit l'heure de fin
       plutôt que la durée (la durée se calcule ; elle sert à créer l'ancre) */
    let MDI = null;
    /* un rappel de modèle : un nombre et une unité (minutes, heures, jours), en minutes ; vide = aucun */
    function rapIn(m) { const u = m == null ? 1 : m && m % 1440 === 0 ? 1440 : m && m % 60 === 0 ? 60 : 1;
      return `<span class="rap-in" style="display:inline-flex;gap:4px"><input class="in" data-k="rapn" type="number" min="0" value="${m == null ? '' : m / u}" placeholder="—" aria-label="Rappel" style="flex:0 0 64px;width:64px"><select class="in" data-k="rapu" aria-label="Unité du rappel" style="flex:0 0 74px;width:74px;padding:0 6px">${[[1, 'min'], [60, 'h'], [1440, 'j']].map(([v, l]) => `<option value="${v}"${u === v ? ' selected' : ''}>${l}</option>`).join('')}</select></span>`; }
    function rapLu(z) { if (!z) return null; const n = z.querySelector('[data-k="rapn"]').value; if (n === '' || !(+n >= 0)) return null; return Math.round(+n) * (+z.querySelector('[data-k="rapu"]').value || 1); }
    function ficheModeles(id) { MD = JSON.parse(JSON.stringify(C.profil().modeles || [])); const k = MD.findIndex((m) => m.id === id); MDI = k >= 0 ? k : MD.length === 1 ? 0 : null; vMd(); }
    const finDe = (m) => m.fin || hhmm(((enMin(m.debut || '08:30') || 0) + (m.duree || 240)) % 1440);
    function vMd() {
      const pied = `<div class="pied"><button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-r="mdOk">Enregistrer</button></div>`;
      if (MDI == null || !MD[MDI]) {
        ouvrirF(tete('Modèles', 'Choisis celui à régler') + `<div class="choix">${MD.map((m, i) => `<button type="button" data-r="mdChoix" data-i="${i}">${esc(m.nom || '(sans nom)')}</button>`).join('')}<button type="button" data-r="mdPlus">+ Un modèle</button></div>`
          + '<p class="note aide">Un modèle (UMA…) crée l’activité et ses éléments liés (réveil, train, repas…) en une fois.</p>' + pied);
        return;
      }
      const m = MD[MDI], i = MDI;
      ouvrirF(tete(esc(m.nom || 'Nouveau modèle'), MD.length > 1 ? `<button type="button" class="xb" data-r="mdListe" style="margin-top:4px">‹ Les autres modèles</button>` : 'Un début, une fin, des éléments à leurs heures') + `<div class="regle" data-m="${i}">
        <input class="in" data-k="nom" value="${esc(m.nom || '')}" placeholder="Nom (UMA matin…)" aria-label="Nom du modèle">
        <div class="rang"><span class="note">de</span><input class="in" data-k="debut" type="time" step="300" value="${esc(m.debut || '08:30')}" aria-label="Heure de début" style="flex:0 1 120px"><span class="note">à</span><input class="in" data-k="fin" type="time" step="300" value="${esc(finDe(m))}" aria-label="Heure de fin" style="flex:0 1 120px"></div>
        <input class="in" data-k="etiquettes" value="${esc((m.etiquettes || []).join(', '))}" placeholder="Étiquettes (sport…)" aria-label="Étiquettes">
        <div class="rang"><span class="note">rappel</span>${rapIn(m.rappel)}<span class="note">avant le début (vide = aucun)</span></div>
        <span class="lbl">Éléments (heure saisie à la main ; rappel en option)</span>
        ${(m.elements || []).map((e, j) => `<div class="rang" data-e="${j}"><input class="in" data-k="titre" value="${esc(e.titre || '')}" placeholder="Réveil, train…" aria-label="Élément" style="flex:2 1 120px"><input class="in" data-k="heure" type="time" step="300" value="${esc(e.heure || '')}" aria-label="Heure" style="flex:0 1 110px"><label class="coche" style="font-size:13px"><input type="checkbox" data-k="veille" ${e.veille ? 'checked' : ''}> la veille</label>${rapIn(e.rappel)}<button class="xb" type="button" data-r="mdESuppr" data-i="${i}" data-j="${j}" aria-label="Enlever">✕</button></div>`).join('')}
        <div class="pied" style="justify-content:flex-start;margin:0"><button class="xb" type="button" data-r="mdEPlus" data-i="${i}">+ Un élément</button></div></div>
        <p class="note aide">Les heures des éléments sont celles d’un jour où le modèle commence à son heure de début ; si tu le poses plus tôt ou plus tard, tout se décale d’autant.</p>
        <div class="pied"><button class="btn dang gauche" type="button" data-r="mdSuppr">Supprimer ce modèle</button><button class="btn" type="button" data-r="fermer">Annuler</button><button class="btn pri" type="button" data-r="mdOk">Enregistrer</button></div>`);
    }
    function lireMd() { $f.querySelectorAll('[data-m]').forEach((d) => { const m = MD[+d.dataset.m]; if (!m) return; const v = (k) => d.querySelector(`:scope > .rang [data-k="${k}"], :scope > [data-k="${k}"]`);
      m.nom = v('nom').value.trim(); m.debut = v('debut').value || '08:30'; m.fin = v('fin').value || finDe(m);
      let du = (enMin(m.fin) || 0) - (enMin(m.debut) || 0); if (du <= 0) du += 1440; m.duree = Math.max(15, du);
      m.etiquettes = liste(v('etiquettes').value); m.type = m.type || 'activite'; m.rappel = rapLu(d.querySelector(':scope > .rang .rap-in'));
      m.elements = [...d.querySelectorAll('[data-e]')].map((r) => { const e = m.elements[+r.dataset.e] || {}; return Object.assign(e, { titre: r.querySelector('[data-k="titre"]').value.trim(), heure: r.querySelector('[data-k="heure"]').value, veille: r.querySelector('[data-k="veille"]').checked || undefined, rappel: rapLu(r.querySelector('.rap-in')), role: e.role || 'el' + Math.random().toString(36).slice(2, 6), duree: e.duree || 15 }); }); }); }
    async function regl(r, b) {
      if (r === 'rgPlus') { lireRg(); RG.push({ id: 'r' + Date.now().toString(36), nom: '', cible: 1, unite: 'fois', periode: 'semaine', types: [], etiquettes: [] }); vRg(); return; }
      if (r === 'rgSuppr') { lireRg(); RG.splice(+b.dataset.i, 1); vRg(); return; }
      if (r === 'rgOk') { lireRg(); const L = RG.filter((x) => x.nom); fermer(); if (await C.enregistrerProfil({ regles: L })) toast('Règles enregistrées'); else toast('Enregistrées sur cet appareil (réseau ?)'); return; }
      if (r === 'mdPlus') { lireMd(); MD.push({ id: 'm' + Date.now().toString(36), nom: '', type: 'activite', etiquettes: [], debut: '08:30', fin: '12:30', duree: 240, elements: [] }); MDI = MD.length - 1; vMd(); return; }
      if (r === 'mdChoix') { lireMd(); MDI = +b.dataset.i; vMd(); return; }
      if (r === 'mdListe') { lireMd(); MDI = null; vMd(); return; }
      if (r === 'mdSuppr') { if (!b.dataset.sur) { b.dataset.sur = '1'; b.textContent = 'Supprimer ?'; return; } MD.splice(MDI, 1); MDI = null; vMd(); return; }
      if (r === 'mdEPlus') { lireMd(); const m = MD[+b.dataset.i]; m.elements = (m.elements || []).concat([{ role: 'el' + Date.now().toString(36), titre: '', heure: '', duree: 15 }]); vMd(); return; }
      if (r === 'mdESuppr') { lireMd(); const m = MD[+b.dataset.i]; m.elements.splice(+b.dataset.j, 1); vMd(); return; }
      if (r === 'mdOk') { lireMd(); const L = MD.filter((x) => x.nom).map((m) => Object.assign(m, { elements: (m.elements || []).filter((e) => e.titre && e.heure) })); fermer(); if (await C.enregistrerProfil({ modeles: L })) toast('Modèles enregistrés'); else toast('Enregistrés sur cet appareil (réseau ?)'); }
    }
    return { fiche, nouveau: (ctx) => nouveau(ctx, null), fermer, ficheRegles, ficheModeles, ficheAgendas, ficheConges, ficheRappels: () => { RT = null; ficheRappels(); } };
  }

  /* l'objet de données, plus monter(root, opts) qui affiche le calendrier dans un élément de la page */
  function creerAvecApi(o) { const c = creer(o); c.monter = (root, opts) => monter(c, root, opts); const F = fiches(c, o); c.fiche = F.fiche; c.nouveau = F.nouveau; c.fermerFiche = F.fermer; c.ficheRegles = F.ficheRegles; c.ficheModeles = F.ficheModeles; c.ficheAgendas = F.ficheAgendas; c.ficheConges = F.ficheConges; c.ficheRappels = F.ficheRappels; return c; }

  /* ================================ l'affichage ================================ */
  let STYLE = false;
  function styles() {
    if (STYLE) return; STYLE = true; const s = document.createElement('style'); s.id = 'cal-styles';
    /* pas de couleur d'interface en dur : les jetons de commun/lieux.css (Règles › Couleurs) ; --c = couleur de données */
    s.textContent = `
.cal{display:flex;flex-direction:column;gap:12px;color:var(--on-page)}
.cal-boite{background:var(--surface);color:var(--ink);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:8px}
.cal-ey{font:600 10.5px/1.2 var(--f-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
.cal-note{font-size:12.5px;color:var(--ink-3);margin:0}
.cal-chips{display:flex;flex-wrap:wrap;gap:6px}
.cal summary{cursor:pointer}
.cal-el{--c:var(--ink-3);display:flex;align-items:baseline;gap:5px;max-width:100%;min-width:0;border:0;border-radius:7px;padding:3px 7px;font:500 12.5px/1.3 var(--f-body);color:var(--ink);background:color-mix(in srgb,var(--c) 24%,var(--surface));box-shadow:inset 3px 0 0 var(--c);text-align:left;cursor:pointer;overflow:hidden}
.cal-chips .cal-el{display:inline-flex}
.cal-el .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.cal-el .h{font:600 10.5px/1.3 var(--f-mono);flex:none}
.cal-el .m{font-size:10.5px;color:var(--ink-3);flex:none}
.cal-el.x{background:var(--surface-2)}
.cal-el.d{background:transparent;box-shadow:none;color:var(--ink);font-weight:600;padding-left:2px}
.cal-el.d .t{color:color-mix(in srgb,var(--c) 55%,var(--ink))}
.cal-el.q{background:var(--surface);box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--c) 70%,var(--line))}
.cal-el.retard{box-shadow:inset 0 0 0 1.5px var(--bad);background:var(--bad-soft)}
.cal-el.pale{opacity:.5}
.cal-el.fait .t{text-decoration:line-through;opacity:.6}
.cal-el.imp{--c:var(--bad);font-weight:700}
.cal-el.flou{outline:1.5px dashed color-mix(in srgb,var(--c) 60%,var(--ink));outline-offset:-2px}
.cal [data-cal-drag]{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;cursor:grab}
.cal-tenir [data-cal-drag]{touch-action:pan-x pan-y}
.cal [data-cal-drag].cal-tenu{transform:scale(1.04);box-shadow:0 6px 18px color-mix(in srgb,var(--ink) 25%,transparent);transition:transform .12s,box-shadow .12s}
.cal-sem{display:flex;gap:8px;align-items:center;background:var(--surface);color:var(--ink);border-radius:12px;padding:6px 8px;min-height:38px}
.cal-sem .lab{font:600 10.5px var(--f-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);flex:none;width:70px}
.cal-sem .cal-chips{flex:1}
.cal-sem .vide,.cal-s-c .vide{font-size:12px;color:var(--ink-3)}
.cal-cible{outline:2px solid var(--accent);outline-offset:-2px;background:color-mix(in srgb,var(--accent) 16%,var(--surface))!important}
/* vue simple (02.12, retours de Chloé) : par jour, le matin au-dessus de l'après-midi, chacun haut comme 3 bulles ;
   3 rangées selon l'heure ; ce qui prend toute la journée, dans une colonne à gauche, sur toute la hauteur */
.cal-s{display:flex;flex-direction:column;gap:8px}
.cal-s-j{display:grid;grid-template-columns:42px minmax(0,1fr);gap:4px}
.cal-s-l{font:600 11px/1.1 var(--f-mono);text-transform:uppercase;color:var(--on-page);opacity:.8;display:flex;flex-direction:column;align-items:center;padding-top:6px;border-radius:10px}
.cal-s-l b{font:700 17px/1.1 var(--f-display);letter-spacing:-.03em;opacity:1}
.cal-s-j.auj .cal-s-l{opacity:1}
.cal-s-j.auj .cal-s-l b{background:var(--accent);color:var(--on-acc);border-radius:8px;padding:2px 5px}
.cal-s-b{display:flex;gap:4px;min-width:0}
.cal-s-jour{flex:0 0 30%;max-width:130px;display:flex;flex-direction:column;gap:3px;border-radius:10px;padding:3px;background:color-mix(in srgb,var(--surface) 55%,transparent)}
.cal-s-jour.vide{display:none}
.cal-s-jour .cal-el{flex:1;align-items:flex-start;flex-direction:column;gap:1px}
.cal-s-jour .cal-el .t{white-space:normal;overflow-wrap:anywhere}
.cal-s-hs{flex:1;display:flex;flex-direction:column;gap:3px;min-width:0}
.cal.glisse .cal-s-l{outline:1.5px dashed color-mix(in srgb,var(--on-page) 45%,transparent);outline-offset:-2px}
.cal-s-c{position:relative;background:var(--surface);border-radius:10px;padding:4px;display:flex;flex-direction:column;gap:3px;min-width:0}
.cal-s-c .tete{display:flex;flex-wrap:wrap;gap:3px;min-height:4px;padding-right:44px}
.cal-s-c .tete:empty{display:none}
.cal-s-c .ech{position:relative;display:flex;gap:4px}
.cal-s-c .regle{position:relative;width:20px;flex:none;border-right:1px solid var(--line)}
.cal-s-c .regle span{position:absolute;right:3px;transform:translateY(-1px);font:10px/1 var(--f-mono);color:var(--ink-3)}
.cal-s-c .piste{position:relative;flex:1;min-width:0;background-image:linear-gradient(to bottom,var(--line) 1px,transparent 1px);background-size:100% 27px}
.cal-s-c .piste .cal-el{position:absolute;align-items:flex-start;flex-direction:column;gap:0;padding:2px 6px;font-size:12px;overflow:hidden}
.cal-s-c .piste .cal-el.court{flex-direction:row;align-items:center;gap:5px;padding-top:0;padding-bottom:0}
.cal-s-c::after{content:attr(data-lab);position:absolute;right:7px;top:4px;font:600 9.5px var(--f-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);opacity:.7;pointer-events:none}
.cal-s-j.we .cal-s-c{background:color-mix(in srgb,var(--surface) 70%,var(--page))}
/* vue en heures */
.cal-h{background:var(--surface);color:var(--ink);border-radius:16px;padding:8px 10px}
.cal-h-r{display:flex;align-items:stretch;gap:6px;padding:5px 0;border-top:1px solid var(--line)}
.cal-h-r:first-child{border-top:0}
.cal-h-l{width:40px;flex:none;font:600 11px/1.1 var(--f-mono);text-transform:uppercase;color:var(--ink-3);padding-top:3px}
.cal-h-l b{display:block;font:700 14px/1.1 var(--f-display);color:var(--ink)}
.cal-h-r.auj .cal-h-l{color:var(--ink)}
.cal-h-r.auj .cal-h-l b{color:var(--accent-ink)}
.cal-p{position:relative;flex:1;min-width:0;border-radius:6px;background-image:linear-gradient(to right,var(--line) 1px,transparent 1px);background-size:calc(100% / ${PLAGE / 2}) 100%}
.cal-p .cal-el{position:absolute;height:20px;padding:0 4px;font-size:10.5px;line-height:20px;border-radius:5px;align-items:center}
.cal-p .cal-el.etroit{overflow:visible}
.cal-p .cal-el.etroit .t{overflow:visible;color:var(--ink);text-shadow:0 0 3px var(--surface),0 0 3px var(--surface)}
.cal-p .jl{position:absolute;left:0;right:0;top:0;height:15px;display:flex;gap:3px;overflow:hidden}
.cal-p .jl .cal-el{position:static;height:15px;line-height:15px;font-size:10px;flex:0 1 auto}
.cal-p .maint{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--bad);border-radius:1px;z-index:2;pointer-events:none}
.cal-p .marge{position:absolute;height:20px;border-radius:4px;pointer-events:none;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--c) 40%,transparent) 0 3px,transparent 3px 6px)}
.cal-p .poignee{position:absolute;top:0;bottom:0;width:11px;touch-action:none;cursor:ew-resize;z-index:1}
.cal-p .poignee.g{left:-3px}.cal-p .poignee.d{right:-3px}
.cal-p .poignee::after{content:"";position:absolute;top:5px;bottom:5px;width:2px;border-radius:1px;background:currentColor;opacity:.5;left:4px}
.cal-h-t{display:flex;gap:6px}
.cal-h-t .cal-p{background:none;height:14px}
.cal-h-t span{position:absolute;transform:translateX(-50%);font:10px var(--f-mono);color:var(--ink-3)}
/* vue journée (02.12) : un jour, les heures de haut en bas */
.cal-js{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.cal-js button{border:0;border-radius:10px;padding:5px 0;background:var(--surface);color:var(--ink);font:600 10.5px/1.15 var(--f-mono);text-transform:uppercase;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:1px}
.cal-js button b{font:700 16px/1.1 var(--f-display);letter-spacing:-.03em;text-transform:none}
.cal-js button.we{background:color-mix(in srgb,var(--surface) 70%,var(--page))}
.cal-js button.auj b{color:var(--accent-ink)}
.cal-js button[aria-pressed="true"]{background:var(--accent);color:var(--on-acc)}
.cal-js button[aria-pressed="true"] b{color:var(--on-acc)}
.cal-js button i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.55}
.cal-js button i.non{opacity:0}
.cal-j{background:var(--surface);color:var(--ink);border-radius:16px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}
.cal-j-band{display:flex;flex-wrap:wrap;gap:4px;min-height:26px;border-radius:8px;padding:2px}
.cal-j-band .vide{font-size:12px;color:var(--ink-3);align-self:center}
.cal-j-g{display:flex;gap:6px}
.cal-j-h{width:34px;flex:none;position:relative}
.cal-j-h span{position:absolute;right:0;transform:translateY(-50%);font:10.5px var(--f-mono);color:var(--ink-3)}
.cal-pv{position:relative;flex:1;min-width:0;border-radius:6px;background-image:linear-gradient(to bottom,var(--line) 1px,transparent 1px);background-size:100% ${100 / PLAGE}%}
.cal-pv .cal-el{position:absolute;padding:2px 6px;font-size:12px;border-radius:6px;align-items:flex-start;flex-direction:column;gap:0}
.cal-pv .cal-el .h{font-size:10px}
.cal-pv .cal-el.court{flex-direction:row;align-items:center;gap:6px;padding-top:0;padding-bottom:0}
.cal-pv .maint{position:absolute;left:-2px;right:-2px;height:2px;background:var(--bad);border-radius:1px;z-index:2;pointer-events:none}
.cal-pv .marge{position:absolute;border-radius:4px;pointer-events:none;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--c) 40%,transparent) 0 3px,transparent 3px 6px)}
.cal-pv .poignee{position:absolute;left:0;right:0;height:11px;touch-action:none;cursor:ns-resize;z-index:1}
.cal-pv .poignee.g{top:-3px}.cal-pv .poignee.d{bottom:-3px}
.cal-pv .poignee::after{content:"";position:absolute;left:40%;right:40%;height:2px;border-radius:1px;background:currentColor;opacity:.5;top:4px}
/* vue mois */
.cal-m{display:grid;grid-template-columns:30px repeat(7,minmax(0,1fr));gap:3px}
.cal-m-t{font:600 10.5px var(--f-mono);letter-spacing:.05em;text-transform:uppercase;color:var(--on-page);opacity:.75;text-align:center}
.cal-m-s{border:0;background:none;color:var(--on-page);font:600 10.5px var(--f-mono);opacity:.8;cursor:pointer;padding:4px 0;align-self:start}
.cal-m-j{background:var(--surface);color:var(--ink);border-radius:8px;min-height:74px;padding:3px;display:flex;flex-direction:column;gap:2px;min-width:0;cursor:pointer}
.cal-m-j.hors{opacity:.45}
.cal-m-j.we{background:color-mix(in srgb,var(--surface) 70%,var(--page))}
.cal-m-j .n{font:600 11px var(--f-mono);color:var(--ink-3);padding:0 2px}
.cal-m-j.auj .n{color:var(--on-acc);background:var(--accent);border-radius:5px;align-self:flex-start;padding:0 4px}
.cal-m-j .cal-el{font-size:10.5px;padding:1px 4px;border-radius:4px}
.cal-m-j .plus{font-size:10.5px;color:var(--ink-3);padding:0 3px}
#cal-fantome{position:fixed;left:0;top:0;z-index:90;pointer-events:none;min-height:22px;border-radius:6px;font:600 11.5px/22px var(--f-body);padding:0 8px;white-space:nowrap;background:var(--surface);color:var(--ink);box-shadow:0 4px 14px color-mix(in srgb,var(--ink) 35%,transparent),inset 3px 0 0 var(--c,var(--accent));opacity:.95}
#cal-fantome small{position:absolute;left:0;top:-18px;font:600 10.5px/15px var(--f-mono);background:var(--ink);color:var(--on-ink);padding:0 5px;border-radius:4px}
/* fiches (préfixées : elles s'affichent aussi dans l'Établi et sur l'accueil, qui ont leurs propres .btn, .note…) */
.cal-scrim{position:fixed;inset:0;z-index:75;background:color-mix(in srgb,var(--creux) 72%,transparent);display:flex;align-items:flex-end;justify-content:center}
.cal-scrim[hidden]{display:none!important}
.cal-sheet{background:var(--surface);color:var(--ink);width:100%;max-width:560px;max-height:92vh;overflow:auto;border-radius:22px 22px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;font:15px/1.45 var(--f-body);text-align:left}
@media (min-width:700px){.cal-scrim{align-items:center}.cal-sheet{border-radius:22px}}
.cal-sheet [hidden]{display:none!important}
.cal-sheet .shead{display:flex;align-items:flex-start;gap:10px}
.cal-sheet .shead h2{flex:1;margin:0;font:700 17px/1.25 var(--f-display);letter-spacing:-.02em;color:var(--ink)}
.cal-sheet .shead h2 small{display:block;font:500 12.5px/1.3 var(--f-body);color:var(--ink-3);letter-spacing:0;margin-top:3px}
.cal-sheet .xb{border:0;background:var(--surface-2);color:var(--ink);border-radius:99px;padding:6px 12px;font-size:13px;cursor:pointer}
.cal-sheet .champ{display:flex;flex-direction:column;gap:5px}
.cal-sheet .lbl{font:600 10.5px/1.2 var(--f-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
.cal-sheet .in{height:42px;border-radius:12px;border:1px solid var(--line-2);background:var(--surface-2);color:var(--ink);padding:0 12px;font:15px var(--f-body);width:100%;min-width:0;margin:0;box-shadow:none}
.cal-sheet textarea.in{height:auto;min-height:64px;padding:10px 12px;resize:vertical}
.cal-sheet .rang{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cal-sheet .rang .in{flex:1}
.cal-sheet .choix{display:flex;flex-wrap:wrap;gap:6px}
.cal-sheet .choix button{border:1px solid var(--line-2);background:var(--surface);color:var(--ink);border-radius:99px;padding:6px 12px;font:13.5px var(--f-body);cursor:pointer;display:inline-flex;align-items:center;gap:6px;margin:0}
.cal-sheet .choix button[aria-pressed="true"]{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}
.cal-sheet .choix .pt{width:10px;height:10px;border-radius:4px;background:var(--c)}
.cal-sheet .coche{display:flex;gap:10px;align-items:center;font-size:15px;cursor:pointer;color:var(--ink)}
.cal-sheet .coche input{width:20px;height:20px;accent-color:var(--accent);margin:0}
.cal-sheet .pied{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:4px}
.cal-sheet .btn{border:0;border-radius:99px;padding:10px 18px;font:600 14.5px var(--f-body);cursor:pointer;background:var(--surface-2);color:var(--ink);text-decoration:none;text-align:center;margin:0;width:auto;height:auto}
.cal-sheet .btn.pri{background:var(--accent);color:var(--on-acc)}
.cal-sheet .btn.dang{background:var(--bad-soft);color:var(--bad)}
.cal-sheet .btn.gauche{margin-right:auto}
.cal-sheet .note{font-size:12.5px;color:var(--ink-3);margin:0}
.cal-sheet .info{display:flex;flex-direction:column;gap:2px}
.cal-sheet .info b{font-size:15px}
.cal-sheet summary{color:var(--ink-3)}
.cal-regles{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.cal-r{display:inline-flex;align-items:baseline;gap:4px;border-radius:99px;padding:4px 10px;font:500 12.5px var(--f-body);background:var(--surface);color:var(--ink);border:1.5px solid transparent}
.cal-r b{font:600 12px var(--f-mono)}
.cal-r small{font-size:10.5px;color:var(--ink-3)}
.cal-r.ok{background:var(--good-soft)}
.cal-r.manque{border-color:var(--warn);background:var(--warn-soft)}
.cal-r.regl{border:0;background:none;color:var(--on-page);text-decoration:underline;cursor:pointer;padding:4px 4px}
.cal-manque{margin:0;font-size:12.5px;color:var(--on-page);opacity:.85}
.cal-el.lie{opacity:.8;font-style:italic}
.cal-org{border:2px solid var(--accent)}
.cal-org-t{display:flex;align-items:center;gap:10px}
.cal-org-t b{font:700 15px/1.2 var(--f-display);letter-spacing:-.01em}
.cal-org-pas{display:inline-flex;gap:4px}
.cal-org-pas span{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font:600 11px var(--f-mono);background:var(--surface-2);color:var(--ink-3)}
.cal-org-pas span.ici{background:var(--accent);color:var(--on-acc)}
.cal-org-pas span.fait{background:var(--good-soft);color:var(--ink)}
.cal-org-pied{display:flex;gap:8px;justify-content:flex-end}
.cal-org-b{border:0;border-radius:99px;padding:8px 16px;font:600 14px var(--f-body);cursor:pointer;background:var(--surface-2);color:var(--ink)}
.cal-org-b.pri{background:var(--accent);color:var(--on-acc)}
.cal-boite .cal-r.regl{color:var(--ink-3)}

.cal-sheet .regle{border:1px solid var(--line);border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:8px}
.cal-sheet .regle .rang .in{flex:1 1 90px}
.cal-grp{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.cal-el.commun.q{box-shadow:inset 0 0 0 1.5px var(--commun)}
.cal-sheet .ag{display:flex;flex-direction:column;gap:6px;padding:8px 0;border-bottom:1px solid var(--line)}
.cal-sheet .ag-p{width:14px;height:14px;border-radius:50%;background:var(--c);flex:none}
.cal-sheet .ag-c button{width:28px;height:28px;padding:0;border-radius:50%;background:var(--k);border:2px solid transparent}
.cal-sheet .ag-c button[aria-pressed="true"]{border-color:var(--ink)}
.cal-sheet .cg-l{display:flex;flex-direction:column;gap:6px}
.cal-lt{display:flex;flex-direction:column;gap:10px}
.cal-lt-g{display:flex;flex-direction:column;gap:2px}
.cal-lt-de{font:600 10.5px/1.3 var(--f-mono);letter-spacing:.06em;text-transform:uppercase;opacity:.7}
.cal-lt-l{display:flex;align-items:center;gap:10px;padding:6px 0;cursor:pointer;min-width:0}
.cal-lt-l input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--accent)}
.cal-lt-l .t{flex:1;min-width:0;font-size:15px;overflow-wrap:anywhere}
.cal-lt-l.fait .t{text-decoration:line-through;opacity:.6}
.cal-lt-j{flex:none;font:600 11px var(--f-mono);opacity:.75}
.cal-lt-j.retard{color:var(--bad);opacity:1}
.cal-lt-j.due{color:var(--warn);opacity:1}
.cal-lt details summary{cursor:pointer;font-size:13px;opacity:.8;padding:4px 0}
.cal-lt-vide{margin:0;font-size:13px;opacity:.75}
.cal-sheet .grand-choix{display:grid;gap:10px}
.cal-sheet .grand-choix button{display:flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;border:0;border-radius:16px;padding:14px 16px;background:var(--surface-2);color:var(--ink);cursor:pointer;box-shadow:inset 0 0 0 1.5px var(--line)}
.cal-sheet .grand-choix button:hover{box-shadow:inset 0 0 0 2px var(--accent)}
.cal-sheet .grand-choix b{font:700 18px/1.2 var(--f-display)}
.cal-sheet .grand-choix span{font-size:14.5px}
.cal-sheet .grand-choix small{font-size:12.5px;color:var(--ink-3)}
.cal-sheet .taches-p{display:flex;flex-direction:column;gap:4px;margin:4px 0;max-height:220px;overflow:auto}
.cal-sheet a.xb{text-decoration:none;align-self:flex-start}
.cal-seg{display:inline-flex;background:var(--creux);border-radius:99px;padding:3px;gap:2px;align-self:flex-start}
.cal-seg button{border:0;background:none;color:var(--on-page);border-radius:99px;padding:6px 12px;font:600 13.5px var(--f-body);cursor:pointer}
.cal-seg button[aria-pressed="true"]{background:var(--accent);color:var(--on-acc)}
.cal-m-j.off,.cal-s-j.off .cal-s-c,.cal-h-r.off,.cal-js button.off{background-image:repeating-linear-gradient(135deg,color-mix(in srgb,var(--ink) 9%,transparent) 0 4px,transparent 4px 9px)}
@media (max-width:420px){.cal-s-j{grid-template-columns:34px minmax(0,1fr)}.cal-el{font-size:12px}.cal-m{grid-template-columns:22px repeat(7,minmax(0,1fr))}.cal-m-j{min-height:62px}}`;
    document.head.appendChild(s);
  }

  /* un élément affiché ; zone = 's' (vue simple), 'h' (vue en heures, positionné), 'm' (mois), 'c' (puce) */
  function puce(V, x, zone, style) {
    V.map.set(x.k, x);
    const cl = ['cal-el', x.src === 'x' ? 'x' : x.src === 'd' ? 'd' : x.src === 'q' ? 'q' : '', x.commun ? 'commun' : '', x.retard ? 'retard' : '', x.lie ? 'lie' : '', x.fait ? 'fait' : '', x.imp ? 'imp' : '', x.pale ? 'pale' : '', (zone === 'h' || zone === 'v') && x.flou ? 'flou' : '', style && style.etroit ? 'etroit' : '', style && style.court ? 'court' : ''].filter(Boolean).join(' ');
    const h = x.debut && zone !== 'h' ? `<span class="h">${hCourt(x.debut)}${zone === 'v' && x.min ? '–' + hCourt(hhmm(Math.min(1440, enMin(x.debut) + x.min))) : ''}</span>` : '';
    const mo = !x.debut && x.moment && zone === 'm' ? `<span class="m">${x.moment === 'matin' ? 'mat.' : 'ap.-m.'}</span>` : '';
    /* tâche = case à cocher ; échéance = drapeau (07.12 : un repère, pas une bulle) */
    const pre = (x.src === 't' || x.src === 'q' ? (x.fait ? '☑ ' : x.imp ? '★ ' : '☐ ') : x.src === 'd' ? '⚑ ' : '') + (x.commun ? '♥ ' : '');
    const dec = (x.src === 'e' && x.options && x.options.declare ? ' · déclaré' : '') + (x.src === 'e' && x.row && Array.isArray(x.row.rappels) && x.row.rappels.length ? ' 🔔' : '');
    const tip = [x.titre, x.src === 'd' ? 'échéance' : '', x.retard ? 'en retard (prévue le ' + x.jour + ')' : '', x.de || '', x.debut ? hCourt(x.debut) + (x.min ? '–' + hCourt(hhmm(Math.min(1440, enMin(x.debut) + x.min))) : '') : x.moment ? MOMENT_L[x.moment] : '', x.lieu || ''].filter(Boolean).join(' · ');
    const cc = x.commun && x.src === 'e' ? 'var(--commun)' : x.coul || 'var(--ink-3)';
    const pos = style && style.pos ? ` style="--c:${esc(cc)};${style.pos}"` : ` style="--c:${esc(cc)}"`;
    const bords = style && style.bords ? '<i class="poignee g" data-cal-bord="g"></i><i class="poignee d" data-cal-bord="d"></i>' : '';
    return `<button type="button" class="${cl}" data-cal-k="${x.k}"${x.mobile ? ' data-cal-drag' : ''}${style && style.ab ? ` data-a="${style.ab[0]}" data-b="${style.ab[1]}"` : ''} title="${esc(tip)}"${pos}>${bords}${h}${mo}<span class="t">${esc(pre + x.titre + dec)}</span></button>`;
  }
  const ordre = (x) => (x.debut ? enMin(x.debut) : x.moment ? enMin(MOMENT_H[x.moment]) - 1 : -1);
  const NOMS_VUE = { simple: 'Simple', heures: 'Heures', journee: 'Journée', mois: 'Mois' };
  const parOrdre = (a, b) => ordre(a) - ordre(b) || String(a.titre).localeCompare(String(b.titre), 'fr');

  function monter(C, root, opts) {
    styles();
    const V = { o: Object.assign({ vue: 'simple' }, opts || {}), map: new Map(), ouvert: {} };
    root.classList.add('cal');
    function regler(o) { Object.assign(V.o, o || {}); dessiner(); }
    function semaine() { return V.o.semaine || wkKey(new Date()); }
    function dessiner() {
      if (GL && GL.on) return; /* pas pendant un glisser */
      V.map.clear(); const o = V.o; let h = '';
      if (o.choixVue) h += `<div class="cal-seg" role="group" aria-label="Vue">${o.choixVue.map((v) => `<button type="button" data-cal-vue="${v}" aria-pressed="${o.vue === v}">${NOMS_VUE[v]}</button>`).join('')}</div>`;
      const et = o.vue !== 'mois' ? etapeOrg() : null;
      if (o.vue === 'mois') h += vMois();
      else { if (et) h += vOrganiser(et); else if (o.placer) h += vTray(); if (!o.sansSemaine) h += vSem(); h += o.vue === 'heures' ? vHeures() : o.vue === 'journee' ? vJournee() : vSimple(); }
      const y = V.o.defile ? V.o.defile.scrollTop : null;
      root.innerHTML = h;
      if (y != null) V.o.defile.scrollTop = y;
    }
    /* opts.filtre(x) : ne montrer que certains éléments (étape « agenda » de la routine : Proton et événements) ;
       opts.jourClasse(d) : une classe de plus sur un jour ('off' = congé, hachuré) */
    const els = (a, b) => { const L = C.elements(a, b); return V.o.filtre ? L.filter(V.o.filtre) : L; };
    const jc = (d) => (V.o.jourClasse ? ' ' + (V.o.jourClasse(d) || '') : V.o.conges !== false && C.congeLe(d) ? ' off' : '');
    const pa = (x) => !V.o.placer || V.o.placer === 'tout' || V.o.placer === x.src || x.src === 'x' || x.src === 'e' || x.src === 'd';
    /* ce que la routine ne place pas à cette étape reste visible, un peu pâle, mais immobile */
    const vu = (x) => { if (!pa(x)) { x.mobile = false; x.pale = true; } return x; };
    /* les règles ne sont plus des scores (02.12) : ce qui leur manque devient des bulles à placer, dans « À placer »
       ou dans l'étape 2 d'« Organiser » ; le mécanisme est celui des séances de la Forge (elles sont dans la même rangée). */
    const avecBulles = () => V.o.regles && V.o.placer && V.o.placer !== 't' && V.o.placer !== 'p';
    const bRegles = () => (V.o.reglerRegles !== false && V.o.regles ? '<button type="button" class="cal-r regl" data-cal-regles>Règles</button>' : '');
    function vBulles(N, pl) {
      const ok = (s2) => pl === 'tout' || pl === s2, A = C.aPlacer(N), ch = (L) => L.map((x) => puce(V, x, 'c')).join('');
      const L = (V.o.regles ? C.bulles(N) : []).concat(ok('f') ? A.seances : []);
      const regl = V.o.regles && (C.profil().regles || []).length;
      const vide = regl ? '<span class="cal-note">tout est placé ✓</span>' : `<span class="cal-note">${ok('f') && !A.forge ? 'les séances apparaîtront après la prochaine ouverture de la Forge' : 'toutes placées'}</span>`;
      return `<div class="cal-chips">${ch(L) || vide}${bRegles()}</div>` + (ok('f') && A.facultatives.length ? `<details data-cal-det="fac"${V.ouvert.fac ? ' open' : ''}><summary class="cal-note">Séances facultatives (${A.facultatives.length})</summary><div class="cal-chips" style="margin-top:6px">${ch(A.facultatives)}</div></details>` : '');
    }
    /* ---------- Organiser la semaine (02.12, brique commune ; la routine du lundi l'appelle) ----------
       Une bande en haut, une étape à la fois : 1. les rendez-vous → « Fait » → 2. les bulles (règles, séances) → 3. le reste.
       opts.organiser = true (la page : quand la semaine, l'actuelle ou une suivante, n'est pas encore organisée) ou
       { etape, routine: true } (la routine : l'étape vient de la routine, pas de « Fait », c'est son « Suivant » qui avance).
       « Plus tard » la cache pour cette semaine sur cet appareil ; « Organiser la semaine » (dans « À placer ») la rouvre. */
    const ETAPES_ORG = [['rdv', 'Place tes rendez-vous'], ['bulles', 'Place tes bulles'], ['reste', 'Place le reste']];
    const ORG_K = ['rdv', 'bulles', 'reste', 'fait'];
    const PT = 'locus-cal-orgtard-' + (C.opts.uid || '');
    const plusTard = () => { try { return JSON.parse(localStorage.getItem(PT) || '[]'); } catch (e) { return []; } };
    function etapeOrg() {
      const o = V.o.organiser; if (!o) return null; if (o.etape) return o.etape;
      const N = semaine(); if (lundi(N) < lundi(wkKey(new Date())) || plusTard().includes(N)) return null;
      const v = C.org(N); return v === 'fait' ? null : v || 'rdv';
    }
    function vOrganiser(et) {
      const N = semaine(), i = ETAPES_ORG.findIndex((e) => e[0] === et), rt = V.o.organiser && V.o.organiser.routine, pl = rt ? V.o.placer || 'tout' : 'tout';
      const ok = (s2) => pl === 'tout' || pl === s2, ch = (L) => L.map((x) => puce(V, x, 'c')).join('');
      let c = '';
      if (et === 'rdv') { const px = (C.etat().proton || {}).cals || []; c = `<p class="cal-note aide">Les rendez-vous de la semaine${px.length ? ' (ceux de Proton sont déjà là)' : ''} : touche une case vide ou « + Un rendez-vous ».</p><div class="cal-chips"><button type="button" class="cal-r regl" data-cal-org-plus>+ Un rendez-vous</button></div>`; }
      else if (et === 'bulles') c = vBulles(N, pl);
      else { const A = C.aPlacer(N); let h2 = '';
        if (ok('p')) h2 += `<span class="cal-ey">Projets</span><div class="cal-chips">${ch(A.projets) || '<span class="cal-note">aucun prévu cette semaine</span>'}</div>` + (A.autres.length ? `<details data-cal-det="autres"${V.ouvert.autres ? ' open' : ''}><summary class="cal-note">Autres projets (${A.autres.length})</summary><div class="cal-chips" style="margin-top:6px">${ch(A.autres)}</div></details>` : '');
        if (ok('t')) h2 += `<span class="cal-ey">Tâches</span><div class="cal-chips">${ch(A.taches) || (pl === 't' && A.tachesQ.length ? '' : '<span class="cal-note">toutes placées</span>')}</div>` + (pl === 't' ? vTachesQ(A) : '');
        c = h2 || '<p class="cal-note">Rien d’autre à placer.</p>'; }
      const pas = ETAPES_ORG.map((e, k) => `<span class="${k < i ? 'fait' : k === i ? 'ici' : ''}">${k + 1}</span>`).join('');
      return `<div class="cal-boite cal-org" data-org="${et}"><div class="cal-org-t"><span class="cal-org-pas">${pas}</span><b>${ETAPES_ORG[i][1]}</b></div>${c}`
        + (rt ? '' : `<div class="cal-org-pied"><button type="button" class="cal-org-b" data-cal-org="tard">Plus tard</button><button type="button" class="cal-org-b pri" data-cal-org="fait">${i < 2 ? 'Fait' : 'Terminé'}</button></div>`) + '</div>';
    }
    async function orgAction(a) {
      const N = semaine();
      if (a === 'tard') { const L = plusTard().filter((x) => x >= wkKey(new Date())); if (!L.includes(N)) L.push(N); try { localStorage.setItem(PT, JSON.stringify(L)); } catch (e) {} dessiner(); return; }
      if (a === 'ouvrir') { try { localStorage.setItem(PT, JSON.stringify(plusTard().filter((x) => x !== N))); } catch (e) {} await C.setOrg(N, 'rdv'); dessiner(); return; }
      const k = ORG_K.indexOf(etapeOrg()); await C.setOrg(N, ORG_K[k + 1] || 'fait'); if (V.o.surOrganise && ORG_K[k + 1] === 'fait') V.o.surOrganise(N); dessiner();
    }
    /* P-03 : dans la routine (placer: 't'), les tâches de Pro, Perso et des projets, groupées par là où elles vivent */
    function vTachesQ(A) {
      const grp = (L) => { const G = new Map(); L.forEach((x) => { const k = x.de || ''; if (!G.has(k)) G.set(k, []); G.get(k).push(x); });
        return [...G].map(([de, l]) => `<div class="cal-grp"><span class="cal-note">${esc(de)}</span><div class="cal-chips">${l.map((x) => puce(V, x, 'c')).join('')}</div></div>`).join(''); };
      return grp(A.tachesQ) + (A.tachesQAutres.length ? `<details data-cal-det="tq"${V.ouvert.tq ? ' open' : ''}><summary class="cal-note">Tâches des autres projets (${A.tachesQAutres.length})</summary>${grp(A.tachesQAutres)}</details>` : '');
    }
    function vTray() {
      const N = semaine(), A = C.aPlacer(N), pl = V.o.placer, ok = (s2) => pl === 'tout' || pl === s2;
      const ch = (L) => L.map((x) => puce(V, x, 'c')).join('');
      const det = (id, t, L) => (L.length ? `<details data-cal-det="${id}"${V.ouvert[id] ? ' open' : ''}><summary class="cal-note">${t} (${L.length})</summary><div class="cal-chips" style="margin-top:6px">${ch(L)}</div></details>` : '');
      let h = '', nb = 0;
      if (avecBulles() || ok('f')) { const B = V.o.regles ? C.bulles(N) : []; nb += B.length + (ok('f') ? A.seances.length : 0); h += `<span class="cal-ey">${V.o.regles && (C.profil().regles || []).length ? 'Bulles' : 'Séances'}</span>` + vBulles(N, pl); }
      if (ok('p')) { nb += A.projets.length; h += `<span class="cal-ey">Projets</span><div class="cal-chips">${ch(A.projets) || '<span class="cal-note">aucun prévu cette semaine</span>'}</div>` + det('autres', 'Autres projets', A.autres); }
      if (ok('t')) { const tq = pl === 't'; nb += A.taches.length + (tq ? A.tachesQ.length : 0); h += `<span class="cal-ey">Tâches</span><div class="cal-chips">${ch(A.taches) || (tq && A.tachesQ.length ? '' : '<span class="cal-note">toutes placées</span>')}</div>` + (tq ? vTachesQ(A) : ''); }
      const orgB = V.o.organiser && !V.o.organiser.etape && lundi(N) >= lundi(wkKey(new Date())) ? '<button type="button" class="cal-r regl" data-cal-org="ouvrir">Organiser la semaine</button>' : '';
      return V.o.trayReplie ? `<details class="cal-boite" data-cal-det="tray"${V.ouvert.tray ? ' open' : ''}><summary class="cal-ey">À placer${nb ? ' · ' + nb : ''}</summary>${orgB ? `<div class="cal-chips">${orgB}</div>` : ''}${h}</details>` : `<div class="cal-boite"><div class="cal-chips" style="align-items:center;justify-content:space-between"><span class="cal-ey">À placer</span>${orgB}</div>${h}</div>`;
    }
    function vSem() {
      const N = semaine(), m = lundi(N), L = els(m, plusJ(m, 6)).filter((x) => x.sem === N).map(vu);
      return `<div class="cal-sem" data-cal-depot data-sem="${N}"><span class="lab">Semaine</span><div class="cal-chips">${L.map((x) => puce(V, x, 'c')).join('') || '<span class="vide">glisse ici un projet pour toute la semaine</span>'}</div></div>`;
    }
    /* la rangée d'un élément dans sa demi-journée : 0 en haut, 2 en bas (12 h en bas du matin, le soir en bas de l'après-midi) */
    const rangee = (x) => { if (!x.debut) return 0; const m = enMin(x.debut); return m < DEMI ? (m < 540 ? 0 : m < 660 ? 1 : 2) : (m < 930 ? 0 : m < 1110 ? 1 : 2); };
    /* vue simple (07.12, retours de Chloé) : une échelle de temps à gauche de chaque demi-journée ; un élément à une heure
       est placé à son heure, sa hauteur suit sa durée (4 h remplit presque l'après-midi). Ce qui n'a qu'un moment
       (matin / après-midi, sans heure) reste en tête de la demi-journée. Matin 7:00–12:30, après-midi 12:30–18:00,
       allongé jusqu'à 22:00 au plus quand un élément finit plus tard. */
    const PXM = 0.45, ECH = { matin: [420, 750], aprem: [750, 1080] };
    function demi(d, mo, L) {
      const tete = L.filter((x) => !x.debut), heur = L.filter((x) => x.debut);
      let [a, b] = ECH[mo];
      heur.forEach((x) => { const s0 = enMin(x.debut), f0 = s0 + Math.max(x.min || 60, 15); if (mo === 'matin') a = Math.min(a, Math.max(0, Math.floor(s0 / 60) * 60)); else b = Math.max(b, Math.min(1320, Math.ceil(f0 / 60) * 60)); });
      const blocs = heur.map((x) => { const s0 = Math.max(a, enMin(x.debut)), f0 = Math.min(b, enMin(x.debut) + Math.max(x.min || 60, 15)); return { x, s0, f0: Math.max(f0, s0 + 15) }; }).sort((p, q) => p.s0 - q.s0 || q.f0 - p.f0);
      const fins = []; blocs.forEach((k) => { let l = fins.findIndex((f) => f <= k.s0); if (l < 0) { l = fins.length; fins.push(0); } fins[l] = k.f0; k.l = l; });
      const nl = Math.max(1, fins.length), haut = Math.round((b - a) * PXM);
      let regle = ''; for (let t = Math.ceil(a / 60) * 60; t < b; t += 60) regle += `<span style="top:${Math.round((t - a) * PXM)}px">${t / 60}</span>`;
      const piste = blocs.map((k) => { const lw = 100 / nl, top = Math.round((k.s0 - a) * PXM), ht = Math.max(20, Math.round((k.f0 - k.s0) * PXM) - 2);
        return puce(V, k.x, 'e', { pos: `top:${top}px;height:${ht}px;left:calc(${k.l * lw}% + 1px);width:calc(${lw}% - 2px)`, court: ht < 36 }); }).join('');
      return `<div class="cal-s-c" data-cal-depot data-jour="${d}" data-moment="${mo}" data-lab="${mo === 'matin' ? 'matin' : 'ap.-midi'}">`
        + `<div class="tete">${tete.map((x) => puce(V, x, 's')).join('')}</div>`
        + `<div class="ech" style="height:${haut}px"><div class="regle">${regle}</div><div class="piste" style="background-position:0 ${Math.round(((60 - (a % 60)) % 60) * PXM)}px">${piste}</div></div></div>`;
    }
    function vSimple() {
      /* P-11 (inventaire du 08.12) : sur un téléphone, la semaine en cours commence aujourd'hui (7 jours à partir d'aujourd'hui) */
      const N0 = semaine(), A = auj(), gl = !!V.o.glissant && N0 === wkDe(A) && A !== lundi(N0) && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
      const m = gl ? A : lundi(N0), E = els(m, plusJ(m, 6)).filter((x) => !x.sem).map(vu);
      let h = '<div class="cal-s' + (gl ? ' gl' : '') + '">';
      for (let k = 0; k < 7; k++) {
        const d = plusJ(m, k), i = (parse(d).getDay() + 6) % 7, L = E.filter((x) => x.jour === d).sort(parOrdre);
        const jour = L.filter((x) => !x.debut && !x.moment), mat = L.filter((x) => (x.debut ? momentDe(x.debut) : x.moment) === 'matin'), apm = L.filter((x) => (x.debut ? momentDe(x.debut) : x.moment) === 'aprem');
        /* le jour lui-même (à gauche) reçoit ce qui va sur toute la journée : rien ne bouge dans la page pendant un glisser */
        h += `<div class="cal-s-j${d === A ? ' auj' : ''}${i > 4 ? ' we' : ''}${jc(d)}" data-jour-l="${d}"><div class="cal-s-l" data-cal-depot data-jour="${d}" data-moment="" title="Toute la journée"${V.o.jourChoisi ? ' data-cal-jour="' + d + '"' : ''}>${JOURS[i]}<b>${parse(d).getDate()}</b></div>`
          + `<div class="cal-s-b"><div class="cal-s-jour${jour.length ? '' : ' vide'}" data-cal-depot data-jour="${d}" data-moment="">${jour.map((x) => puce(V, x, 's')).join('')}</div>`
          + `<div class="cal-s-hs">${demi(d, 'matin', mat)}${demi(d, 'aprem', apm)}</div></div></div>`;
      }
      return h + '</div>';
    }
    const pc = (x) => ((Math.min(Math.max(x / 60, H0), H1) - H0) / PLAGE * 100).toFixed(2);
    function vHeures() {
      const N = semaine(), m = lundi(N), E = els(m, plusJ(m, 6)).filter((x) => !x.sem).map(vu), A = auj();
      let h = '<div class="cal-h"><div class="cal-h-t"><span class="cal-h-l"></span><div class="cal-p">';
      for (let t = H0; t <= H1; t += 2) h += `<span style="left:${pc(t * 60)}%">${t}</span>`;
      h += '</div></div>';
      const larg = Math.max(200, (root.clientWidth || 360) - 70);
      for (let i = 0; i < 7; i++) {
        const d = plusJ(m, i), L = E.filter((x) => x.jour === d);
        const band = L.filter((x) => (x.src === 'x' || x.src === 'e' || x.src === 'd') && !x.debut && !x.moment);
        const blocs = L.filter((x) => !band.includes(x)).map((x) => { const a = x.debut ? enMin(x.debut) : enMin(x.moment ? MOMENT_H[x.moment] : DEFAUT[x.src]); x.flou = !x.debut; return { x, a, b: a + (x.min || 60) }; });
        blocs.sort((p, q) => p.a - q.a || q.b - p.b); const fins = []; blocs.forEach((b) => { let l = fins.findIndex((f) => f <= b.a); if (l < 0) { l = fins.length; fins.push(0); } fins[l] = b.b; b.l = l; });
        const top0 = band.length ? 17 : 0, haut = top0 + Math.max(band.length ? 0 : 1, fins.length) * 22 + 4;
        let p = `<div class="cal-p" data-cal-depot data-piste data-jour="${d}" style="height:${haut}px">`;
        if (d === A) { const n = new Date(), mn = n.getHours() * 60 + n.getMinutes(); if (mn >= H0 * 60 && mn <= H1 * 60) p += `<i class="maint" style="left:${pc(mn)}%"></i>`; }
        if (band.length) p += `<div class="jl">${band.map((x) => puce(V, x, 's')).join('')}</div>`;
        blocs.forEach((b, j) => {
          const x = b.x, g = +pc(b.a), w = Math.max(2.5, +pc(b.b) - g), top = top0 + 2 + b.l * 22;
          const suiv = blocs.slice(j + 1).find((y) => y.l === b.l), place = ((suiv ? +pc(suiv.a) : 100) - g) / 100 * larg;
          const etroit = w / 100 * larg < x.titre.length * 5.6 + 10 && place > w / 100 * larg;
          const o2 = x.options || {}, av = (o2.prepa_min || 0) + (o2.trajet_min || 0), ap = o2.trajet_min || 0;
          if (x.debut && av) p += `<i class="marge" style="--c:${esc(x.coul || 'var(--ink-3)')};left:${pc(b.a - av)}%;width:${(+pc(b.a) - +pc(b.a - av)).toFixed(2)}%;top:${top}px" title="préparation et trajet"></i>`;
          if (x.debut && ap) p += `<i class="marge" style="--c:${esc(x.coul || 'var(--ink-3)')};left:${pc(b.b)}%;width:${(+pc(b.b + ap) - +pc(b.b)).toFixed(2)}%;top:${top}px" title="trajet"></i>`;
          /* étirer : un créneau de projet ou un événement (à une heure ou une demi-journée ; il prend alors une heure précise) */
          const bords = x.mobile && (x.debut || x.moment) && ((x.src === 'p' && x.idx >= 0) || (x.src === 'e' && !x.multi));
          p += puce(V, x, 'h', { pos: `left:${g}%;width:${w}%;top:${top}px`, etroit, ab: [b.a, b.b], bords });
        });
        p += '</div>';
        h += `<div class="cal-h-r${d === A ? ' auj' : ''}${jc(d)}"><div class="cal-h-l">${JOURS[i]}<b>${parse(d).getDate()}</b></div>${p}</div>`;
      }
      return h + '</div>';
    }
    function vMois() {
      const mo = V.o.mois || auj().slice(0, 7), [y, mm] = mo.split('-').map(Number), d1 = iso(new Date(y, mm - 1, 1)), dn = iso(new Date(y, mm, 0));
      const g0 = lundi(wkDe(d1)), g1 = plusJ(lundi(wkDe(dn)), 6), E = els(g0, g1).filter((x) => !x.sem), A = auj();
      let h = '<div class="cal-m"><span></span>' + JOURS.map((j) => `<span class="cal-m-t">${j}</span>`).join('');
      for (let d = g0; d <= g1; d = plusJ(d, 1)) {
        const i = jIdx(d); if (i === 0) h += `<button type="button" class="cal-m-s" data-cal-semaine="${wkDe(d)}" title="Ouvrir la semaine">${V.o.dates ? '›' : 'S' + wkNum(wkDe(d))}</button>`;
        const L = E.filter((x) => x.jour === d).sort(parOrdre), max = 4;
        h += `<div class="cal-m-j${d.slice(0, 7) !== mo ? ' hors' : ''}${d === A ? ' auj' : ''}${i > 4 ? ' we' : ''}${jc(d)}" data-cal-depot data-mois data-jour="${d}"><span class="n">${parse(d).getDate()}</span>${L.slice(0, L.length > max ? max - 1 : max).map((x) => puce(V, x, 'm')).join('')}${L.length > max ? `<span class="plus">+${L.length - max + 1}</span>` : ''}</div>`;
      }
      return h + '</div>';
    }

    /* vue journée (02.12, Chloé) : un jour, les heures de haut en bas (7 h → 22 h, 48 px l'heure) ; en haut, les jours de la semaine */
    const HPX = 48;
    const pv = (mn) => ((Math.min(Math.max(mn / 60, H0), H1) - H0) * HPX);
    function jourVu() { const N = semaine(), m = lundi(N), j = V.o.jour; return j && wkDe(j) === N ? j : auj() >= m && auj() <= plusJ(m, 6) ? auj() : m; }
    function vJournee() {
      const N = semaine(), m = lundi(N), d = jourVu(), A = auj(), Ew = els(m, plusJ(m, 6)).filter((x) => !x.sem);
      let h = '<div class="cal-js" role="group" aria-label="Jours">';
      for (let i = 0; i < 7; i++) { const j = plusJ(m, i), n = Ew.filter((x) => x.jour === j).length;
        h += `<button type="button" class="${i > 4 ? 'we' : ''}${j === A ? ' auj' : ''}${jc(j)}" data-cal-jour="${j}" data-cal-depot data-jour="${j}" data-mois aria-pressed="${j === d}">${JOURS[i]}<b>${parse(j).getDate()}</b><i class="${n ? '' : 'non'}"></i></button>`; }
      h += '</div>';
      const L = Ew.filter((x) => x.jour === d).map(vu);
      const band = L.filter((x) => !x.debut && !x.moment);
      const blocs = L.filter((x) => !band.includes(x)).map((x) => { const a = x.debut ? enMin(x.debut) : enMin(x.moment ? MOMENT_H[x.moment] : DEFAUT[x.src]); x.flou = !x.debut; return { x, a, b: a + Math.max(x.min || 60, 20) }; });
      blocs.sort((p, q) => p.a - q.a || q.b - p.b); const fins = []; blocs.forEach((b) => { let l = fins.findIndex((f) => f <= b.a); if (l < 0) { l = fins.length; fins.push(0); } fins[l] = b.b; b.l = l; });
      const nl = Math.max(1, fins.length), haut = PLAGE * HPX;
      h += `<div class="cal-j"><div class="cal-j-band" data-cal-depot data-jour="${d}" data-moment="" title="Toute la journée">${band.map((x) => puce(V, x, 's')).join('') || '<span class="vide">toute la journée</span>'}</div><div class="cal-j-g"><div class="cal-j-h" style="height:${haut}px">`;
      for (let t = H0; t <= H1; t++) h += `<span style="top:${(t - H0) * HPX}px">${t}</span>`;
      h += `</div><div class="cal-pv" data-cal-depot data-piste data-v data-jour="${d}" style="height:${haut}px">`;
      if (d === A) { const n = new Date(), mn = n.getHours() * 60 + n.getMinutes(); if (mn >= H0 * 60 && mn <= H1 * 60) h += `<i class="maint" style="top:${pv(mn)}px"></i>`; }
      blocs.forEach((b) => {
        const x = b.x, top = pv(b.a), ht = Math.max(20, pv(b.b) - top), lw = 100 / nl, left = b.l * lw;
        const o2 = x.options || {}, av = (o2.prepa_min || 0) + (o2.trajet_min || 0), ap = o2.trajet_min || 0;
        if (x.debut && av) h += `<i class="marge" style="--c:${esc(x.coul || 'var(--ink-3)')};top:${pv(b.a - av)}px;height:${top - pv(b.a - av)}px;left:${left}%;width:${lw}%" title="préparation et trajet"></i>`;
        if (x.debut && ap) h += `<i class="marge" style="--c:${esc(x.coul || 'var(--ink-3)')};top:${pv(b.b)}px;height:${pv(b.b + ap) - pv(b.b)}px;left:${left}%;width:${lw}%" title="trajet"></i>`;
        const bords = x.mobile && (x.debut || x.moment) && ((x.src === 'p' && x.idx >= 0) || (x.src === 'e' && !x.multi));
        h += puce(V, x, 'v', { pos: `top:${top}px;height:${ht}px;left:calc(${left}% + 1px);width:calc(${lw}% - 2px)`, ab: [b.a, b.b], bords, court: ht < 36 });
      });
      return h + '</div></div></div>';
    }
    /* ---------- glisser-déposer (moteur de la routine du lundi, 23.11, élargi aux trois vues) ----------
       Un appui qui bouge de plus de 6 px soulève l'élément ; on le lâche sur une demi-journée, la ligne « journée », une heure
       (vue en heures, arrondie à la demi-heure), un jour du mois (il garde son moment ou son heure) ou « Semaine » (projets).
       Lâché hors du calendrier, un projet, une séance ou une tâche est enlevé de son jour. Les bords d'un bloc s'étirent. */
    let GL = null, AVALE = false;
    const vert = (row) => !!row && row.dataset.v != null;
    const pxParMin = (row) => { const p = row || root.querySelector('[data-piste]'); if (!p) return 0.3; const r = p.getBoundingClientRect(); return (vert(p) ? r.height : r.width) / (PLAGE * 60); };
    function cibleSous(x, y) { const t = document.elementFromPoint(x, y), r = t && t.closest && t.closest('[data-cal-depot]'); return r && root.contains(r) ? r : null; }
    function minuteSous(row, x, decal, y) { const r = row.getBoundingClientRect(); let mn = vert(row) ? H0 * 60 + (y - r.top) / r.height * PLAGE * 60 - (decal || 0) : H0 * 60 + (x - r.left) / r.width * PLAGE * 60 - (decal || 0); mn = Math.round(mn / 30) * 30; return Math.min(Math.max(mn, H0 * 60), H1 * 60 - 30); }
    function fin() { if (!GL) return; clearTimeout(GL.t); if (GL.src) GL.src.classList.remove('cal-tenu'); if (GL.fant) GL.fant.remove(); if (GL.row) GL.row.classList.remove('cal-cible'); if (GL.src) GL.src.style.opacity = ''; cancelAnimationFrame(GL.raf); root.classList.remove('glisse'); GL = null; }
    function decrire(row, mn) {
      if (!row) return GL.x0 != null && !GL.el.tray && GL.el.src !== 'e' && GL.el.src !== 'x' ? 'enlever' : '…';
      if (row.dataset.sem) return 'toute la semaine';
      const j = JOURS[jIdx(row.dataset.jour)] + ' ' + parse(row.dataset.jour).getDate();
      if (row.dataset.piste != null) return j + ' ' + hhmm(mn) + '–' + hhmm(Math.min(mn + GL.dur, 1440));
      if (row.dataset.mois != null) return j;
      return j + ' ' + (row.dataset.moment ? MOMENT_L[row.dataset.moment] : 'journée');
    }
    function bouger() {
      const g = GL; if (!g || !g.on) return; const row = cibleSous(g.x, g.y);
      if (row !== g.row) { if (g.row) g.row.classList.remove('cal-cible'); if (row) row.classList.add('cal-cible'); g.row = row; }
      const pm = pxParMin(row && row.dataset.piste != null ? row : null), mn = row && row.dataset.piste != null ? minuteSous(row, g.x, g.decal, g.y) : null;
      let left = g.x - 20, top = g.y - 34, w = '', ht = '';
      if (mn != null && vert(row)) { const r = row.getBoundingClientRect(); left = r.left + 4; top = r.top + (mn - H0 * 60) * pm; w = Math.max(90, r.width * 0.7) + 'px'; ht = Math.max(22, g.dur * pm) + 'px'; }
      else if (mn != null) { const r = row.getBoundingClientRect(); left = r.left + (mn - H0 * 60) * pm; top = r.top + 2; w = Math.max(46, g.dur * pm) + 'px'; }
      g.fant.style.width = w; g.fant.style.height = ht; g.fant.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
      g.fant.querySelector('small').textContent = decrire(row, mn); g.min = mn;
    }
    function defiler() {
      if (!GL || !GL.on) return; const z = 56, sc = V.o.defile || document.scrollingElement;
      const r = sc === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : sc.getBoundingClientRect();
      const v = GL.y < r.top + z ? -Math.ceil((r.top + z - GL.y) / 6) : GL.y > r.bottom - z ? Math.ceil((GL.y - (r.bottom - z)) / 6) : 0;
      if (v) { sc.scrollTop += v; bouger(); } GL.raf = requestAnimationFrame(defiler);
    }
    function redim() {
      const g = GL, dm = Math.round(((g.v ? g.y - g.y0 : g.x - g.x0)) / g.pm / 30) * 30;
      if (g.bord === 'g') g.a = Math.min(Math.max(g.a0 + dm, H0 * 60), g.b0 - 30); else g.b = Math.max(Math.min(g.b0 + dm, H1 * 60), g.a0 + 30);
      if (g.v) { g.src.style.top = pv(g.a) + 'px'; g.src.style.height = Math.max(20, pv(g.b) - pv(g.a)) + 'px'; }
      else { g.src.style.left = pc(g.a) + '%'; g.src.style.width = Math.max(2.5, +pc(g.b) - +pc(g.a)).toFixed(2) + '%'; }
      const r = g.src.getBoundingClientRect(), k = g.b - g.a;
      g.fant.style.transform = g.v ? `translate(${Math.round(Math.min(r.left, (window.innerWidth || 372) - 130))}px,${Math.round(g.bord === 'g' ? r.top - 20 : r.bottom + 2)}px)` : `translate(${Math.round(Math.min(Math.max(4, g.bord === 'g' ? r.left : r.right - 60), (window.innerWidth || 372) - 130))}px,${Math.round(r.top)}px)`;
      g.fant.querySelector('small').textContent = hhmm(g.a) + '–' + hhmm(g.b) + ' · ' + fmtMin(k);
    }
    function fantome(lab, coul) { const f = document.createElement('div'); f.id = 'cal-fantome'; if (coul) f.style.setProperty('--c', coul); f.innerHTML = '<small></small>' + esc(lab); document.body.appendChild(f); return f; }
    function bas(e) {
      const s = e.target.closest('[data-cal-drag]'); if (!s || !root.contains(s) || (e.button && e.button !== 0)) return;
      const x = V.map.get(s.dataset.calK); if (!x || !x.mobile) return;
      const bord = e.target.closest('[data-cal-bord]');
      if (bord) { e.preventDefault(); const pi = s.closest('[data-piste]'); GL = { bord: bord.dataset.calBord, src: s, el: x, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, a0: +s.dataset.a, b0: +s.dataset.b, on: true, v: vert(pi), pm: pxParMin(pi) };
        GL.a = GL.a0; GL.b = GL.b0; GL.fant = fantome('', x.coul); GL.fant.style.padding = '0'; GL.fant.style.boxShadow = 'none'; GL.fant.style.background = 'none'; redim(); return; }
      let decal = 0; if (s.dataset.a != null) { const r = s.getBoundingClientRect(), pi = s.closest('[data-piste]'); decal = Math.round((vert(pi) ? e.clientY - r.top : e.clientX - r.left) / pxParMin(pi)); }
      GL = { src: s, el: x, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, decal, dur: x.min || 60 };
      /* au doigt (11.12, demande de Nicolas) : rester appuyé TENIR ms avant de pouvoir déplacer ; bouger avant = faire défiler */
      if ((e.pointerType === 'touch' || e.pointerType === 'pen') && root.classList.contains('cal-tenir')) {
        GL.tenir = true; const g = GL;
        g.t = setTimeout(() => { if (GL !== g || !g.tenir) return; g.tenir = false; g.arme = true; s.classList.add('cal-tenu'); try { if (navigator.vibrate) navigator.vibrate(15); } catch (er) {} }, TENIR);
      }
    }
    function bouge(e) {
      if (!GL) return; GL.x = e.clientX; GL.y = e.clientY;
      if (GL.bord) { e.preventDefault(); redim(); return; }
      if (GL.tenir) { if (Math.hypot(GL.x - GL.x0, GL.y - GL.y0) > 8) fin(); return; } /* le doigt a bougé trop tôt : on laisse défiler */
      if (!GL.on) { if (Math.hypot(GL.x - GL.x0, GL.y - GL.y0) < (GL.arme ? 3 : 6)) return; GL.on = true; root.classList.add('glisse'); GL.fant = fantome(GL.el.titre, GL.el.coul); GL.src.style.opacity = '.35'; GL.raf = requestAnimationFrame(defiler); }
      e.preventDefault(); bouger();
    }
    async function haut() {
      if (!GL) return; const g = GL;
      if (!g.on) { if (g.arme) { AVALE = true; setTimeout(() => { AVALE = false; }, 80); } fin(); return; }
      AVALE = true; setTimeout(() => { AVALE = false; }, 80);
      if (g.bord) { fin(); if (g.a === g.a0 && g.b === g.b0) { dessiner(); return; } await C.regler(g.el, hhmm(g.a), g.b - g.a); dessiner(); return; }
      bouger(); const row = g.row, mn = g.min, x = g.el; fin();
      if (!row) { if (!x.tray) await C.oter(x); dessiner(); return; }
      if (row.dataset.sem) await C.poser(x, { sem: row.dataset.sem });
      else if (row.dataset.piste != null) await C.poser(x, { jour: row.dataset.jour, debut: hhmm(mn) });
      else if (row.dataset.mois != null) await C.poser(x, { jour: row.dataset.jour, garder: true });
      else { const mo = row.dataset.moment || null; /* même demi-journée : l'heure précise reste, seul le jour change */
        await C.poser(x, x.debut && mo && momentDe(x.debut) === mo ? { jour: row.dataset.jour, debut: x.debut } : { jour: row.dataset.jour, moment: mo }); }
      dessiner();
    }
    function clic(e) {
      if (AVALE) { e.stopPropagation(); e.preventDefault(); return; }
      const t = e.target.closest('[data-cal-k]'); if (t && root.contains(t)) { const x = V.map.get(t.dataset.calK); if (x && V.o.ouvrir) V.o.ouvrir(x); return; }
      if (e.target.closest('[data-cal-regles]')) { C.ficheRegles(); return; }
      const og = e.target.closest('[data-cal-org]'); if (og && root.contains(og)) { orgAction(og.dataset.calOrg); return; }
      if (e.target.closest('[data-cal-org-plus]')) { if (V.o.vide) V.o.vide({ jour: V.o.vue === 'journee' ? jourVu() : auj() >= lundi(semaine()) && auj() <= plusJ(lundi(semaine()), 6) ? auj() : lundi(semaine()), debut: '09:00' }); return; }
      const cv = e.target.closest('[data-cal-vue]'); if (cv && root.contains(cv)) { if (cv.dataset.calVue !== V.o.vue) { regler({ vue: cv.dataset.calVue }); if (V.o.surVue) V.o.surVue(cv.dataset.calVue); } return; }
      const cj = e.target.closest('[data-cal-jour]'); if (cj && root.contains(cj) && (V.o.vue === 'journee' || V.o.jourChoisi)) { if (V.o.vue === 'journee') { regler({ jour: cj.dataset.calJour }); if (V.o.surJour) V.o.surJour(cj.dataset.calJour); } else V.o.jourChoisi(cj.dataset.calJour); return; }
      const s = e.target.closest('[data-cal-semaine]'); if (s && V.o.semaineChoisie) { V.o.semaineChoisie(s.dataset.calSemaine); return; }
      const r = e.target.closest('[data-cal-depot]'); if (!r || !root.contains(r) || !V.o.vide || r.dataset.sem) return;
      if (e.target.closest('summary,details')) return;
      if (r.dataset.mois != null) { V.o.vide({ jour: r.dataset.jour, mois: true }); return; }
      if (r.dataset.piste != null) { const mn = minuteSous(r, e.clientX, 0, e.clientY); V.o.vide({ jour: r.dataset.jour, debut: hhmm(Math.floor(mn / 60) * 60) }); return; }
      V.o.vide({ jour: r.dataset.jour, moment: r.dataset.moment || null });
    }
    const tog = (e) => { const d = e.target.closest && e.target.closest('[data-cal-det]'); if (d) V.ouvert[d.dataset.calDet] = d.open; };
    const TENIR = 450; /* ms : comme l'appui long d'Android et d'iOS (environ 0,4 à 0,5 s) */
    /* une fois l'élément « pris », le doigt ne fait plus défiler la page (touchmove encore annulable : rien n'a défilé) */
    const tmove = (e) => { if (GL && (GL.arme || GL.on)) e.preventDefault(); };
    const ctxm = (e) => { if (GL && (GL.tenir || GL.arme || GL.on) && e.target.closest && e.target.closest('[data-cal-drag]')) e.preventDefault(); };
    window.addEventListener('touchmove', tmove, { passive: false }); root.addEventListener('contextmenu', ctxm);
    root.classList.toggle('cal-tenir', C.neuf()); /* Neutre : à partir du 15.12 */
    root.addEventListener('pointerdown', bas);
    window.addEventListener('pointermove', bouge, { passive: false });
    window.addEventListener('pointerup', haut);
    window.addEventListener('pointercancel', fin);
    root.addEventListener('click', clic, true);
    root.addEventListener('toggle', tog, true);
    dessiner();
    return { dessiner, regler, opts: V.o, detruire() { root.removeEventListener('pointerdown', bas); window.removeEventListener('pointermove', bouge); window.removeEventListener('pointerup', haut); window.removeEventListener('pointercancel', fin); window.removeEventListener('touchmove', tmove); root.removeEventListener('contextmenu', ctxm); root.removeEventListener('click', clic, true); root.removeEventListener('toggle', tog, true); } };
  }

  window.Calendrier = { creer: creerAvecApi, TYPES, TYPE_N, TYPE_C, MOMENT_H, MOMENT_L, JOURS, MOIS, MOIS_L, wkKey, wkNum, plusJ, parse, iso, jIdx, enMin, hhmm, hCourt, momentDe, fmtMin, clair, esc };
})();
