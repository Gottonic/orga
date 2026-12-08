/* Locus — le Ranger commun (retours de Chloé du 07.12, point 1 ; décision de Nicolas : pour les deux styles).
   Une seule feuille « Ranger » partout où l'on range une idée du vide-tête (Bibliothèque › Vide-tête, routine / Ma semaine),
   avec les mêmes six choix, dans le même ordre :
     Tâche        → le formulaire de tâche du calendrier (Pro, Perso ou un projet ; jour, échéance, admin) : C.nouveau({tache})
     Événement    → l'éditeur d'événement du calendrier, titre déjà rempli : C.nouveau({evenement, preset})
     Nouveau projet, Note, Courses, Dépense → la page hôte peut les faire elle-même (faire.projet / note / courses / depense),
                    sinon ce module a une façon de faire par défaut.
   Usage :
     LocusRanger.ouvrir({
       t,                        texte de l'idée
       C | (sb, uid, PB, url, cle)   le calendrier de la page, ou de quoi en créer un (chargé à la demande)
       profil,                   pour cacher Courses / Dépense / Note si l'app est retirée dans Mon Locus
       faire: { projet, note, courses, depense },   facultatif : la page s'en charge (et range l'idée elle-même)
       extras: [{ label, faire }],                  facultatif : choix en plus (Village : 2 minutes, journal, Forge…)
       fini(msg),                appelé quand l'idée a trouvé sa place par un choix par défaut : la page l'archive
       toast
     })
   Pas de couleur en dur : les jetons de commun/lieux.css. */
(function () {
  'use strict';
  if (window.LocusRanger) return;
  const RACINE = (() => { try { const s = (document.currentScript && document.currentScript.src) || ''; return s ? s.replace(/commun\/ranger\.js(\?.*)?$/, '') : ''; } catch (e) { return ''; } })();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const charges = {};
  function script(nom) {
    if (charges[nom]) return charges[nom];
    return (charges[nom] = new Promise((ok, ko) => {
      const s = document.createElement('script'); s.src = RACINE + 'commun/' + nom; s.onload = () => ok();
      s.onerror = () => { delete charges[nom]; ko(new Error('pas chargé : ' + nom)); }; document.head.appendChild(s);
    }));
  }
  let CAL = null;
  async function calendrier(o) {
    if (o.C) return typeof o.C === 'function' ? o.C() : o.C;
    if (CAL) return CAL;
    if (!window.Projets) await script('projets.js');
    if (!window.Calendrier) await script('calendrier.js');
    const PB = o.PB || (o.sb && o.uid ? window.Projets.base(o.sb, o.uid) : null);
    CAL = window.Calendrier.creer({ sb: o.sb, uid: o.uid, PB, url: o.url, cle: o.cle, toast: o.toast || (() => {}), base: RACINE });
    return CAL;
  }
  function styles() {
    if (document.getElementById('rg-css')) return;
    const st = document.createElement('style'); st.id = 'rg-css';
    st.textContent = `.rg-scrim{position:fixed;inset:0;z-index:74;background:color-mix(in srgb,var(--creux,#000) 72%,transparent);display:flex;align-items:flex-end;justify-content:center}
.rg-scrim[hidden]{display:none}
.rg-f{background:var(--surface);color:var(--ink);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;font:15px/1.4 var(--f-body,system-ui)}
@media (min-width:640px){.rg-scrim{align-items:center}.rg-f{border-radius:20px}}
.rg-tete{display:flex;align-items:center;gap:10px}.rg-tete h2{margin:0;flex:1;font:700 17px/1.2 var(--f-display,inherit);letter-spacing:-.01em}
.rg-x,.rg-p button{border:0;border-radius:99px;padding:8px 14px;background:var(--surface-2);color:var(--ink);font:600 14px var(--f-body,inherit);cursor:pointer}
.rg-idee{margin:0;padding:10px 12px;border-radius:12px;background:var(--surface-2);font-weight:600;overflow-wrap:anywhere}
.rg-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rg-g button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;border:1.5px solid var(--line);border-radius:14px;padding:11px 12px;background:none;color:var(--ink);font:inherit;cursor:pointer;min-height:64px}
.rg-g button:hover{border-color:var(--accent)}
.rg-g b{font:700 15px var(--f-display,inherit)}
.rg-g span{font-size:12.5px;color:var(--ink-3)}
.rg-l{font:600 10.5px/1.2 var(--f-mono,monospace);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
.rg-p{display:flex;flex-wrap:wrap;gap:6px}
.rg-pied{display:flex;justify-content:flex-end}`;
    document.head.appendChild(st);
  }
  let $s = null, O = null;
  function fermer() { if ($s) { $s.hidden = true; $s.innerHTML = ''; } O = null; }
  const actif = (o, id) => !o.profil || !window.LocusProfil || window.LocusProfil.actif(o.profil, id);
  /* les choix, dans l'ordre des maquettes du 07.12 */
  function choix(o) {
    const L = [
      ['tache', '☐ Tâche', 'Se fait et se coche'],
      ['ev', '◷ Événement', 'Un moment à une heure'],
      ['projet', '＋ Nouveau projet', 'Une idée à développer'],
    ];
    if (actif(o, 'bibliotheque')) L.push(['note', '✎ Note', 'Dans une note']);
    if (actif(o, 'marche')) L.push(['courses', '🛒 Courses', 'Sur la liste de courses']);
    if (actif(o, 'banque')) L.push(['depense', '¤ Dépense', 'À saisir dans les comptes']);
    return L;
  }
  function ouvrir(o) {
    styles(); O = o || {};
    if (!$s) {
      $s = document.createElement('div'); $s.className = 'rg-scrim'; $s.hidden = true; document.body.appendChild($s);
      let pose = null;
      $s.addEventListener('pointerdown', (e) => { pose = e.target; });
      $s.addEventListener('click', (e) => { if (e.target === $s && pose === $s) { fermer(); return; } const b = e.target.closest('[data-rg]'); if (b) agir(b.dataset.rg, b.dataset.i); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $s && !$s.hidden) fermer(); });
    }
    const ex = (O.extras || []).filter((x) => x && x.label);
    $s.innerHTML = `<div class="rg-f" role="dialog" aria-modal="true" aria-label="Ranger">
      <div class="rg-tete"><h2>Ranger</h2><button class="rg-x" type="button" data-rg="fermer">Fermer</button></div>
      <p class="rg-idee">${esc(O.t || '…')}</p>
      <div class="rg-g">${choix(O).map(([k, l, s]) => `<button type="button" data-rg="${k}"><b>${esc(l)}</b><span>${esc(s)}</span></button>`).join('')}</div>
      ${ex.length ? `<span class="rg-l">Aussi</span><div class="rg-p">${ex.map((x, i) => `<button type="button" data-rg="extra" data-i="${i}">${esc(x.label)}</button>`).join('')}</div>` : ''}
      <div class="rg-pied"><button class="rg-x" type="button" data-rg="fermer">Annuler</button></div></div>`;
    $s.hidden = false;
  }
  const toastDe = (o) => o.toast || (() => {});
  async function agir(k, i) {
    const o = O; if (!o) return;
    if (k === 'fermer') { fermer(); return; }
    if (k === 'extra') { const x = (o.extras || [])[Number(i)]; fermer(); if (x && x.faire) x.faire(); return; }
    if (o.faire && typeof o.faire[k] === 'function') { fermer(); o.faire[k](); return; }
    const fini = (m) => { if (o.fini) o.fini(m); };
    fermer();
    try {
      if (k === 'tache' || k === 'ev') {
        const C = await calendrier(o);
        if (k === 'tache') C.nouveau({ tache: true, t: o.t || '', jour: o.jour || '', apres: () => fini(null) });
        else C.nouveau({ evenement: true, jour: o.jour || undefined, preset: { titre: o.t || '' }, apres: () => fini(null) });
        return;
      }
      if (k === 'projet') {
        if (!window.Projets) await script('projets.js');
        const PB = o.PB || (o.C && o.C.opts && o.C.opts.PB); if (!PB) throw new Error('projets pas chargés');
        const p = window.Projets.nouveau({ name: o.t || 'Nouveau projet', later: true, emoji: '💡' }); PB.ecrire(p);
        fini('Nouveau projet (Idée)');
        try { if (PB.pousser) await PB.pousser(); } catch (e) {}
        location.href = RACINE + 'etabli/#p:' + encodeURIComponent(p.id); return;
      }
      if (k === 'note') { vers('bibliotheque', {}, 'bibliotheque/#vide'); return; }
      if (k === 'courses') {
        if (!window.Achats) await script('achats.js');
        const AB = window.Achats.base(o.sb, o.uid); AB.ajouter(null, o.t || ''); fini('Sur la liste de courses'); return;
      }
      if (k === 'depense') { fini('À saisir à la Banque'); vers('banque', { act: 'saisie' }, 'banque/'); return; }
    } catch (e) { toastDe(o)('Pas rangé : ' + ((e && e.message) || e)); }
  }
  /* aller dans une app (même passage que l'accueil : « locus-vers », lu une fois par l'app) */
  function vers(app, q, chemin) { try { sessionStorage.setItem('locus-vers', JSON.stringify(Object.assign({ app }, q || {}))); } catch (e) {} location.href = RACINE + chemin; }
  window.LocusRanger = { ouvrir, fermer, choix: (o) => choix(o || {}).map((c) => c[0]) };
})();
