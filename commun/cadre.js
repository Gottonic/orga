/* Locus — cadre commun : la barre d'état du téléphone prend la couleur de l'en-tête de l'app ; le bouton ↶ Annuler de l'en-tête.
   La couleur est d'abord écrite en dur dans chaque page (<meta name="theme-color">, celle de --head du lieu) :
   Vivaldi sur Android ne lit cette balise qu'au chargement et ignore toute modification ; si on la remplace, il croit
   qu'il n'y en a pas et prend une couleur au hasard dans la page (elle change alors avec les onglets).
   Ici, on ne touche à la balise que si elle manque ou ne correspond pas à l'en-tête (oubli dans une page) : on corrige
   alors son contenu sans l'enlever. À inclure en bas de chaque page : <script src="../commun/cadre.js"></script> */
/* les brouillons des champs de texte (02.12) : commun/brouillon.js, chargé ici pour toutes les apps */
(function () { try { const src = (document.currentScript && document.currentScript.src) || ''; if (!src || window.LocusBrouillon) return;
  const b = document.createElement('script'); b.src = src.replace(/cadre\.js(\?.*)?$/, 'brouillon.js'); document.head.appendChild(b); } catch (e) {} })();
(function () {
  'use strict';
  const RACINE_CADRE = (() => { try { const x = (document.currentScript && document.currentScript.src) || ''; return x ? x.replace(/commun\/cadre\.js(\?.*)?$/, '') : ''; } catch (e) { return ''; } })();
  const rgb = (v) => { const d = document.createElement('i'); d.style.color = v; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  function appliquer() {
    const h = document.querySelector('header.oh'); if (!h || !document.body) return;
    const c = getComputedStyle(h).backgroundColor; if (!c || c === 'rgba(0, 0, 0, 0)') return;
    const m = document.querySelector('meta[name="theme-color"]');
    if (!m) { const n = document.createElement('meta'); n.name = 'theme-color'; n.content = c; document.head.appendChild(n); return; }
    if (rgb(m.content) !== c) { m.content = c; if (window.console) console.warn('theme-color de la page à corriger :', c); }
  }
  /* Bouton ↶ Annuler, à gauche de l'ampoule, dans toutes les apps (16.11, demande de Nicolas).
     Le bouton envoie l'évènement « locus:annuler » ; l'app qui sait annuler y répond et dit, par « locus:annulable »
     ({detail:{n}}), combien de pas peuvent être annulés. Tant qu'une app ne l'a jamais dit, le bouton reste grisé. */
  function annuler() {
    const amp = document.querySelector('header.oh [data-ampoule]'); if (!amp || document.querySelector('header.oh [data-annuler]')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'oh-b'; b.dataset.annuler = ''; b.disabled = true;
    b.setAttribute('aria-label', 'Annuler'); b.title = 'Annuler : pas encore dans cette app';
    b.innerHTML = '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4L3 8l4 4M3 8h9a5 5 0 0 1 0 10H8"/></svg>';
    b.addEventListener('pointerdown', (e) => e.preventDefault()); /* garder le curseur là où il était */
    b.addEventListener('click', () => document.dispatchEvent(new CustomEvent('locus:annuler', { detail: {} })));
    document.addEventListener('locus:annulable', (e) => { const n = (e.detail && e.detail.n) || 0; b.disabled = !n; b.title = n ? 'Annuler (Ctrl+Z)' : 'Rien à annuler'; });
    amp.before(b);
  }
  /* Au premier plan sur l'accueil (18.11, demande de Nicolas) : l'accueil de Locus ouvre l'app dans un cadre par-dessus lui
     (?dans=accueil). Seule la feuille de l'app (#scrim) se voit, sur l'accueil assombri ; quand elle se ferme, le cadre dit
     « fermer » et l'accueil reprend la main. Les messages (toasts) de l'app sont montrés par l'accueil.
     Avec &plein=1 (la Forge), toute l'app se voit, et c'est elle qui dit quand fermer.
     Depuis le 09.12 (inventaire, ACC-16), l'app se voit toujours en entier (voir PLEIN_ECRAN). */
  function premierPlan() {
    const q = new URLSearchParams(location.search); if (q.get('dans') !== 'accueil' || window.parent === window) return;
    const dire = (o) => { try { parent.postMessage(Object.assign({ locus: 1 }, o), location.origin); } catch (e) {} };
    window.LocusDans = { dire };
    /* fenêtre gardée prête en arrière-plan (&attente=1) : l'accueil envoie « ouvrir » au moment du toucher */
    addEventListener('message', (e) => { const d = e.data; if (e.origin !== location.origin || e.source !== parent || !d || d.locus !== 'ouvrir') return; document.dispatchEvent(new CustomEvent('locus:ouvrir', { detail: d })); });
    const html = document.documentElement; html.classList.add('dans-acc');
    /* inventaire du 08.12 (ACC-16) : Nicolas préfère le plein écran, pour toutes les apps. L'app se voit en entier, sa feuille
       par-dessus ; fermer la feuille ramène toujours à l'accueil. Ancien rendu (seule la feuille, sur l'accueil assombri) : PLEIN_ECRAN = false. */
    const PLEIN_ECRAN = true;
    if (!q.get('plein') && !PLEIN_ECRAN) {
      const st = document.createElement('style');
      st.textContent = 'html.dans-acc,html.dans-acc body{background:transparent!important}html.dans-acc body::before{display:none!important}' +
        'html.dans-acc body>*:not(#scrim):not(#toast):not(.toast):not(#login):not(.cal-scrim):not(script){display:none!important}';
      document.head.appendChild(st);
    }
    const sc = document.getElementById('scrim'); let vu = false, t = null;
    if (sc && !q.get('plein')) {
      const voir = () => { if (!sc.hidden) { vu = true; clearTimeout(t); dire({ etat: 'pret' }); } else if (vu) { clearTimeout(t); t = setTimeout(() => { if (sc.hidden) dire({ etat: 'fermer' }); }, 350); } };
      new MutationObserver(voir).observe(sc, { attributes: true, attributeFilter: ['hidden'] }); voir();
    }
    const lg = document.getElementById('login');
    if (lg) { const v = () => { if (!lg.hidden) dire({ etat: 'pret' }); }; new MutationObserver(v).observe(lg, { attributes: true, attributeFilter: ['hidden'] }); v(); }
    const to = document.getElementById('toast') || document.querySelector('.toast');
    if (to) { let der = ''; new MutationObserver(() => { if (to.hidden) { der = ''; return; } const s = to.querySelector('span'), x = ((s || to).textContent || '').trim(); if (x && x !== der) { der = x; dire({ toast: x }); } }).observe(to, { attributes: true, childList: true, subtree: true, characterData: true }); }
  }
  /* La barre Locus reste visible au-dessus des couches plein écran (10.12, voir commun/cadre.css « oh-garde ») */
  function garderBarre() {
    const oh = document.querySelector('header.oh'); if (!oh) return;
    const h = document.documentElement; h.classList.add('oh-garde');
    const poser = () => { const r = oh.getBoundingClientRect(); h.style.setProperty('--oh-h', Math.max(0, Math.round(r.bottom)) + 'px'); };
    poser(); try { new ResizeObserver(poser).observe(oh); } catch (e) {} addEventListener('resize', poser);
    /* le logo ramène au menu de Locus ; dans une app ouverte par-dessus l'accueil, il ferme simplement l'app */
    oh.addEventListener('click', (e) => { const a = e.target.closest('.oh-orga'); if (!a || window.parent === window) return;
      if (document.documentElement.classList.contains('dans-acc')) { e.preventDefault(); try { parent.postMessage({ locus: 1, etat: 'fermer' }, location.origin); } catch (x) {} } });
  }
  garderBarre();
  premierPlan();
  /* Une seule connexion (inventaire du 08.12, P-22) : une app ouverte seule, sans session, ne demande plus de se connecter
     chez elle ; elle renvoie à l'accueil, qui est le seul écran de connexion. Dans le cadre de l'accueil, rien ne change. */
  function uneConnexion() {
    const lg = document.getElementById('login'); if (!lg || window.parent !== window) return;
    let t = null;
    const voir = () => { clearTimeout(t); if (lg.hidden) return; t = setTimeout(() => {
      if (!lg.hidden) location.replace(RACINE_CADRE || '../');
    }, 400); };
    new MutationObserver(voir).observe(lg, { attributes: true, attributeFilter: ['hidden'] }); voir();
  }
  uneConnexion();
  /* Une sélection de texte commencée dans une feuille et relâchée sur le fond ne ferme plus la feuille (18.11) :
     le clic n'atteint le fond (#scrim) que si le doigt s'y était posé. */
  let posé = null;
  addEventListener('pointerdown', (e) => { posé = e.target; }, true);
  addEventListener('click', (e) => { const sc = e.target; if (sc && sc.id === 'scrim' && posé && posé !== sc) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  /* Loupe de la recherche commune dans chaque app (18.11) : seulement les éléments de cette app (commun/chercher.js) */
  const ICI = (document.currentScript && document.currentScript.src) || '';
  function chercher() {
    const h = document.querySelector('header.oh'); if (!h || h.querySelector('[data-chercher]')) return; /* aussi dans une app ouverte par-dessus l'accueil (barre gardée, 10.12) */
    const apps = ['etabli', 'banque', 'forge', 'marche', 'mine', 'bibliotheque'];
    const app = apps.find((a) => document.documentElement.dataset.lieu === a) || apps.find((a) => location.pathname.includes('/' + a + '/')); if (!app) return;
    const avant = h.querySelector('[data-annuler]') || h.querySelector('[data-ampoule]'); if (!avant) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'oh-b'; b.dataset.chercher = ''; b.setAttribute('aria-label', 'Chercher dans cette app');
    b.innerHTML = '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5.5 5.5"/></svg>';
    b.addEventListener('click', () => {
      const go = () => window.LocusChercher && LocusChercher.ouvrir({ app });
      if (window.LocusChercher) return go();
      const s = document.createElement('script'); s.src = ICI.replace(/cadre\.js(\?.*)?$/, 'chercher.js'); s.onload = go; document.head.appendChild(s);
    });
    avant.before(b);
  }
  /* « Mon Locus » (25.11, commun/profil.js) : une app coupée dans le profil renvoie à l'accueil ; le nom choisi
     (ou le nom du style Neutre) remplace celui du lieu dans l'en-tête, l'écran de connexion et le titre de l'onglet. */
  const VILLAGE = { etabli: 'L’Établi', bibliotheque: 'La Bibliothèque', banque: 'La Banque', marche: 'Le Marché', forge: 'La Forge', mine: 'La Mine' };
  const NEUTRE = { etabli: 'Projets', bibliotheque: 'Notes', banque: 'Banque', marche: 'Courses', forge: 'Sport', mine: 'Factures et heures' };
  function profil() {
    try { const a = JSON.parse(localStorage.getItem('orga-auth') || 'null'), uid = a && a.user && a.user.id; if (!uid) return null;
      return JSON.parse(localStorage.getItem('locus-profil-' + uid) || 'null'); } catch (e) { return null; }
  }
  function monLocus() {
    const app = Object.keys(VILLAGE).find((a) => document.documentElement.dataset.lieu === a) || Object.keys(VILLAGE).find((a) => location.pathname.includes('/' + a + '/'));
    const p = profil(); if (!app || !p) return;
    /* les couleurs de la palette sont posées par commun/couleurs.js, dans le <head>, avant l'affichage */
    if (p.modules && (p.modules[app] === 0 || p.modules[app] === false) && !/[?&]dans=/.test(location.search)) { location.replace(ICI ? new URL('../', ICI).href : '../'); return; }
    const nom = (p.noms && p.noms[app] && String(p.noms[app]).trim()) || (p.style === 'neutre' ? NEUTRE[app] : '');
    if (!nom || nom === VILLAGE[app]) return;
    document.querySelectorAll('h1').forEach((h) => { if (h.textContent.trim() === VILLAGE[app]) h.textContent = nom; });
    if (document.title.indexOf(VILLAGE[app]) >= 0) document.title = document.title.replace(VILLAGE[app], nom);
  }
  monLocus(); /* tout de suite : la palette avant le premier affichage */
  /* Notes pas encore envoyées (29.11, bug de Nicolas : notes écrites sur le Fairphone, absentes sur le Dumber) : la Bibliothèque
     garde sur l'appareil ce qui n'est pas parti (biblio-cache-<uid>, « dirty »), par exemple quand on ferme l'app juste après avoir écrit.
     Sur toute autre page de Locus, si quelque chose attend, une Bibliothèque cachée (?envoi=1) s'ouvre quelques secondes pour l'envoyer. */
  function envoyerNotes() {
    try {
      if (/\/bibliotheque\//.test(location.pathname) || window.parent !== window || !navigator.onLine) return;
      const a = JSON.parse(localStorage.getItem('orga-auth') || 'null'), u = a && (a.user || (a.currentSession && a.currentSession.user));
      if (!u || !u.id) return;
      const c = JSON.parse(localStorage.getItem('biblio-cache-' + u.id) || 'null');
      if (!c || !(c.dirty || []).length || document.getElementById('locus-envoi-notes')) return;
      const f = document.createElement('iframe'); f.id = 'locus-envoi-notes'; f.title = 'Envoi des notes'; f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none;left:-9999px';
      f.src = new URL('../bibliotheque/?envoi=1', ICI || location.href).href;
      const fin = () => { removeEventListener('message', lu); f.remove(); };
      const lu = (e) => { if (e.origin === location.origin && e.source === f.contentWindow && e.data && e.data.biblioEnvoye) fin(); };
      addEventListener('message', lu); setTimeout(fin, 60000); document.body.appendChild(f);
    } catch (e) {}
  }
  function tout() { appliquer(); annuler(); chercher(); setTimeout(envoyerNotes, 2500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tout); else tout();
})();
