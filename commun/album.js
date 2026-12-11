/* Locus — l'album à deux (10.12.2026) : ce que l'accueil, les Réglages et la page de l'album partagent.
   Fiches dans Supabase (table album_rows, supabase/album.sql), fichiers chez Infomaniak (liens présignés donnés par
   la fonction Supabase « album », supabase/functions/album/index.ts).

   L'accès est décidé par la base : album_droit() renvoie null tant que la personne n'a pas accès (l'autre personne avant
   la date d'ouverture), sinon {moi, proprio, ouvert, ouverture, noms, autre}. On garde la dernière réponse sur l'appareil
   (« locus-album-<uid> ») pour que l'accueil s'affiche tout de suite ; sans réponse : rien n'apparaît nulle part.

   Copie sur l'ordinateur (proprio seulement, navigateur avec accès au dossier Locus, commun/dossier.js) :
     <dossier Locus>/<nom de l'app>/<année>/<AAAA-MM-JJ titre>/  les fichiers + souvenir.md
   Un seul sens (Infomaniak → ordinateur) : un souvenir effacé dans l'app reste sur l'ordinateur.
   Ce qui est déjà copié est noté sur l'appareil (« locus-album-copie-<uid> »).
   Usage : Album.droit(uid) ; Album.visible(uid) ; Album.tirerDroit(sb, uid) ; Album.liens(sb, cles, 'liens'|'envoi') ;
           Album.copier(sb, uid, {nom}) ; Album.copieAuto(sb, uid, nom) */
(function () {
  'use strict';
  const K = (uid) => 'locus-album-' + (uid || '');
  const KC = (uid) => 'locus-album-copie-' + (uid || '');
  const lireLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const ecrireLS = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  /* ---------- l'accès ---------- */
  function droit(uid) { const d = lireLS(K(uid)); return d && d.moi && d.moi === uid ? d : null; }
  /* l'album se montre (tuile, Mon Locus, Réglages) : à qui le prépare, et à l'autre une fois ouvert */
  function visible(uid) { const d = droit(uid); return !!(d && (d.proprio || d.ouvert)); }
  async function tirerDroit(sb, uid) {
    if (!sb || !uid || !navigator.onLine) return droit(uid);
    try {
      const { data, error } = await sb.rpc('album_droit');
      if (error) { /* fonction absente (SQL pas encore lancé) ou refus : rien à montrer */ if (error.code) ecrireLS(K(uid), null); return error.code ? null : droit(uid); }
      ecrireLS(K(uid), data && data.moi ? data : null);
      return data && data.moi ? data : (data || null);
    } catch (e) { return droit(uid); }
  }
  function nomDe(d, id) { return (d && d.noms && d.noms[id]) || ''; }
  /* « le 15.12 » ou « le 15.12 à 07:00 », heure suisse */
  function quand(iso) {
    if (!iso) return '';
    const f = new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const g = (t) => (f.find((x) => x.type === t) || {}).value || '';
    const h = g('hour') + ':' + g('minute');
    return 'le ' + g('day') + '.' + g('month') + (h === '00:00' ? '' : ' à ' + h);
  }

  /* ---------- les liens des fichiers (fonction « album »), gardés jusqu'à 5 min avant leur fin ---------- */
  const MEMO = new Map();
  async function erreurDe(error) {
    try { const r = error && error.context; if (r && r.json) { const j = await r.json(); if (j && j.erreur) return new Error(j.erreur + (j.detail ? ' — ' + j.detail : '')); } } catch (e) {}
    return new Error((error && error.message) || 'Fonction « album » injoignable');
  }
  async function liens(sb, cles, action) {
    action = action || 'liens'; const out = {}, manque = [], now = Date.now();
    for (const k of [...new Set(cles.filter(Boolean))]) {
      const m = action === 'liens' && MEMO.get(k);
      if (m && m.exp - 300000 > now) out[k] = m.url; else manque.push(k);
    }
    for (let i = 0; i < manque.length; i += 400) {
      const { data, error } = await sb.functions.invoke('album', { body: { action, cles: manque.slice(i, i + 400) } });
      if (error) throw await erreurDe(error);
      for (const [k, u] of Object.entries((data && data.liens) || {})) { out[k] = u; if (action === 'liens') MEMO.set(k, { url: u, exp: (data && data.expire) || now + 3600000 }); }
    }
    return out;
  }
  async function appeler(sb, body) { const { data, error } = await sb.functions.invoke('album', { body }); if (error) throw await erreurDe(error); return data; }

  /* ---------- la copie sur l'ordinateur ---------- */
  const propre = (s) => (window.Dossier ? Dossier.propre(s) : String(s || '').replace(/[\/\\:*?"<>|]+/g, '-').trim() || 'Sans nom');
  const extDe = (cle) => ((cle.match(/\.([a-z0-9]{1,5})$/) || [])[1] || 'bin');
  const sansExt = (n) => String(n || '').replace(/\.[^.]*$/, '');
  const dateFr = (j) => (j ? j.slice(8, 10) + '.' + j.slice(5, 7) + '.' + j.slice(0, 4) : '');
  function texte(s, d) {
    const L = ['# ' + (s.titre || 'Souvenir'), ''];
    if (s.jour) L.push('- Date : ' + dateFr(s.jour));
    if (s.lieu) L.push('- Lieu : ' + s.lieu);
    const qui = nomDe(d, s.auteur); if (qui) L.push('- Ajouté par : ' + qui);
    L.push('- Fichiers : ' + ((s.fichiers || []).length));
    if (s.mot) L.push('', s.mot);
    return L.join('\n') + '\n';
  }
  let enCours = false, dernier = 0;
  /* surProgres({fait, total, nom}) ; renvoie {souvenirs, fichiers, erreurs:[…], dossier} ou {etat} si impossible ici */
  async function copier(sb, uid, opts) {
    opts = opts || {}; const d = droit(uid);
    if (!d || !d.proprio) return { etat: 'pas-permis' };
    if (!window.Dossier) return { etat: 'non' };
    const et = await Dossier.etat(); if (et !== 'granted') return { etat: et };
    if (!sb || !navigator.onLine) return { etat: 'hors-ligne' };
    if (enCours) return { etat: 'en-cours' }; enCours = true; dernier = Date.now();
    const B = { souvenirs: 0, fichiers: 0, erreurs: [], dossier: '' };
    try {
      const st = lireLS(KC(uid)) || { s: {} }; st.s = st.s || {};
      if (!st.base) st.base = propre(opts.nom || 'TMNOÜS'); B.dossier = st.base;
      const { data, error } = await sb.from('album_rows').select('*').eq('deleted', false).order('jour', { ascending: true });
      if (error) throw error;
      const rows = data || [], total = rows.reduce((n, s) => n + (s.fichiers || []).length, 0); let fait = 0;
      for (const s of rows) {
        const e = st.s[s.id] || (st.s[s.id] = { f: {} });
        if (!e.dossier) { const j = s.jour || String(s.cree || '').slice(0, 10) || new Date().toISOString().slice(0, 10); e.dossier = [st.base, j.slice(0, 4), propre(j + ' ' + (s.titre || 'Souvenir'))].join('/'); }
        const F = s.fichiers || [], todo = F.filter((f) => f && f.cle && !e.f[f.cle]);
        let L = {}; if (todo.length) L = await liens(sb, todo.map((f) => f.cle), 'liens');
        for (const f of todo) {
          if (opts.surProgres) opts.surProgres({ fait, total, nom: s.titre });
          try {
            const pris = new Set(Object.values(e.f)), i = F.indexOf(f) + 1;
            let nom = propre(String(i).padStart(2, '0') + ' ' + (sansExt(f.nom) || f.type || 'fichier')) + '.' + extDe(f.cle);
            for (let n = 2; pris.has(nom); n++) nom = nom.replace(/( \(\d+\))?(\.[^.]*)$/, ' (' + n + ')$2');
            const r = await fetch(L[f.cle], { mode: 'cors', cache: 'no-store' });
            if (!r.ok) throw new Error('Infomaniak répond ' + r.status);
            const dos = await Dossier.dossier(e.dossier, true), fh = await dos.getFileHandle(nom, { create: true }), w = await fh.createWritable();
            if (r.body && r.body.pipeTo) await r.body.pipeTo(w); else { await w.write(await r.blob()); await w.close(); }
            const ecrit = await fh.getFile();
            if (f.taille && ecrit.size !== f.taille) throw new Error('taille différente après copie');
            e.f[f.cle] = nom; B.fichiers++; ecrireLS(KC(uid), st);
          } catch (err) { B.erreurs.push((s.titre || s.id) + ' : ' + ((err && err.message) || err)); }
          fait++;
        }
        if (e.u !== s.updated_at || todo.length) {
          try { await Dossier.ecrire(e.dossier, 'souvenir.md', new Blob([texte(s, d)], { type: 'text/markdown' }), true); e.u = s.updated_at; B.souvenirs++; ecrireLS(KC(uid), st); }
          catch (err) { B.erreurs.push((s.titre || s.id) + ' : ' + ((err && err.message) || err)); }
        }
      }
      st.le = new Date().toISOString(); st.bilan = { fichiers: B.fichiers, souvenirs: B.souvenirs, erreurs: B.erreurs.length }; ecrireLS(KC(uid), st);
    } catch (err) { B.erreurs.push((err && err.message) || String(err)); }
    finally { enCours = false; }
    return B;
  }
  /* au plus une fois toutes les 5 minutes, en silence (accueil, page de l'album) */
  function copieAuto(sb, uid, nom) {
    const d = droit(uid); if (!d || !d.proprio || !window.Dossier || Date.now() - dernier < 300000) return Promise.resolve(null);
    return Dossier.etat().then((e) => (e === 'granted' ? copier(sb, uid, { nom }) : null)).catch(() => null);
  }
  const etatCopie = (uid) => lireLS(KC(uid));
  /* la place prise chez Infomaniak : exacte par la fonction (action « place »), sinon estimée d'après les fiches
     (fichiers des souvenirs, supprimés compris, puisqu'ils restent dans le bucket ; sans les vignettes ni les essais).
     Prix Infomaniak : CHF 0,000015 par Go et par heure, hors TVA (≈ 0,011 CHF par Go et par mois). */
  const PRIX_GO_MOIS = 0.000015 * 24 * 365 / 12;
  async function place(sb) {
    try { const d = await appeler(sb, { action: 'place' }); if (d && typeof d.octets === 'number') return { octets: d.octets, fichiers: d.fichiers, exact: true }; } catch (e) {}
    const { data, error } = await sb.from('album_rows').select('fichiers'); if (error) throw error;
    let octets = 0, fichiers = 0; (data || []).forEach((r) => (r.fichiers || []).forEach((f) => { octets += f.taille || 0; fichiers++; }));
    return { octets, fichiers, exact: false };
  }
  function placeTexte(p) {
    const go = p.octets / 1e9, t = p.octets >= 1e9 ? (Math.round(go * 100) / 100).toLocaleString('fr-CH') + ' Go' : Math.round(p.octets / 1e5) / 10 + ' Mo';
    const chf = go * PRIX_GO_MOIS;
    return { taille: (p.exact ? '' : '≈ ') + t, fichiers: p.fichiers, prix: chf < 0.01 ? 'moins d’un centime par mois' : '≈ CHF ' + chf.toFixed(2) + ' par mois (hors TVA)' };
  }

  /* le dévoilement (album/devoiler.js) : une seule fois pour l'autre personne, noté sur l'appareil et dans biblio_rows
     (ligne s:album-vu, à elle) pour ne pas le rejouer sur un autre appareil */
  const KV = (uid) => 'locus-album-vu-' + (uid || '');
  const devoile = (uid) => { const d = droit(uid); return !d || d.proprio || !!lireLS(KV(uid)); };
  /* KO : la ligne s:album-vu est bien sur le serveur. C'est elle qui ouvre le partage « avec l'album » (supabase/partage.sql,
     11.12) : tant qu'elle n'y est pas (envoi raté, hors ligne), on la réécrit à chaque chargement. */
  const KO = (uid) => 'locus-album-vu-ok-' + (uid || '');
  async function aDevoiler(sb, uid) {
    const d = droit(uid); if (!d || d.proprio || !d.ouvert || lireLS(KV(uid))) return false;
    try { const { data, error } = await sb.from('biblio_rows').select('data,deleted').eq('user_id', uid).eq('key', 's:album-vu').maybeSingle();
      if (!error && data && !data.deleted) { ecrireLS(KV(uid), data.data || { le: true }); ecrireLS(KO(uid), 1); return false; } } catch (e) {}
    return true;
  }
  async function envoyerVu(sb, uid, v) {
    try { const { error } = await sb.from('biblio_rows').upsert({ user_id: uid, key: 's:album-vu', data: v, deleted: false }, { onConflict: 'user_id,key' });
      if (error) throw error; ecrireLS(KO(uid), 1); return true; } catch (e) { ecrireLS(KO(uid), null); return false; }
  }
  /* fin du papier kraft : noter et attendre l'écriture ; vrai si elle est sur le serveur */
  async function marquerDevoile(sb, uid) { const v = { le: new Date().toISOString() }; ecrireLS(KV(uid), v); return envoyerVu(sb, uid, v); }
  /* au chargement (accueil, album) : vrai si la ligne manquait et vient d'être écrite (relire alors partage_droit) */
  async function verifierDevoile(sb, uid) {
    const d = droit(uid), v = lireLS(KV(uid)); if (!sb || !d || d.proprio || !d.ouvert || !v || lireLS(KO(uid)) || !navigator.onLine) return false;
    try { const { data, error } = await sb.from('biblio_rows').select('key,deleted').eq('user_id', uid).eq('key', 's:album-vu').maybeSingle();
      if (error) return false; if (data && !data.deleted) { ecrireLS(KO(uid), 1); return false; } } catch (e) { return false; }
    return envoyerVu(sb, uid, v && v.le ? v : { le: new Date().toISOString() });
  }
  window.Album = { devoile, aDevoiler, marquerDevoile, verifierDevoile, droit, visible, tirerDroit, quand, nomDe, liens, appeler, copier, copieAuto, etatCopie, texte, place, placeTexte };
})();
