/* Locus — barre d'outils posée sur le bord haut du clavier virtuel (20.12, inventaire lot 2, BIB-07).
   Utilisée par la Bibliothèque ; prévue pour toute app qui a des champs longs (L'établi 2 pour ses fiches).

   Le problème qu'elle règle : sur téléphone, le clavier ne rétrécit que la partie visible de la page la plus haute
   (visualViewport). Les apps de Locus sont souvent dans un cadre (l'accueil ouvre chaque app dans un cadre plein écran,
   l'Établi met les notes d'un projet dans un cadre) : ce cadre ne « voit » pas le clavier, et une barre en bas de la page
   reste derrière lui. Ici, la barre est déplacée dans la page la plus haute de même origine (adoptNode : ses boutons gardent
   leurs écouteurs, ils agissent dans l'app qui l'a créée), et posée sur le bord haut du clavier de cette page.

   Utilisation (dans l'app, après avoir créé l'élément de la barre, caché au départ) :
     const barre = LocusOutils.barre(el, {
       aussi: ['.ic'],          // règles d'éléments à l'intérieur (icônes…), recopiées sous la barre (#id .ic …)
       selecteur: '.outils',   // ses règles CSS (celles qui COMMENCENT par ce sélecteur, aussi dans @media) sont recopiées
                               // dans la page qui l'accueille, limitées à cet élément ; les var(--…) qu'elles utilisent aussi
       reserve: document.getElementById('view'), // élément de l'app qui garde en bas la place de la barre (padding-bottom)
       cadre: false,            // true si l'app est un cadre haut comme son contenu (fiche de l'Établi) : marge sous le cadre
       champ: el => …           // quels champs, une fois actifs, doivent rester visibles au-dessus de la barre
     });
     barre.montrer(true|false)  // à l'entrée / la sortie d'un champ
     barre.placer()             // replacer (après un changement de contenu de la barre)
     barre.garderVisible()      // remonter le champ actif s'il passe sous la barre (à appeler sur « input »)
     barre.detruire()
   Les boutons doivent appeler preventDefault sur pointerdown/mousedown pour ne pas faire perdre le focus au champ
   (la barre le fait déjà pour tous ses enfants).
   Sur Android, garder aussi interactive-widget=resizes-content dans la balise viewport de l'app (la page rétrécit avec le
   clavier : rien ne bouge par à-coups) ; le calcul ci-dessous vaut alors 0 et ne gêne pas. */
(function () {
  'use strict';
  function hote() { let w = window, h = window;
    for (let i = 0; i < 8; i++) { let p; try { p = w.parent; if (!p || p === w || !p.document || !p.document.body) break; } catch (e) { break; } h = p; w = p; }
    return h; }
  /* hauteur du clavier (ou de ce qui cache le bas) dans la page hôte */
  function clavier(w) { const v = w.visualViewport; return v ? Math.max(0, Math.round(w.innerHeight - (v.offsetTop + v.height))) : 0; }
  /* rectangle d'un élément dans les coordonnées de la page hôte (on additionne les cadres) */
  function rectHote(el, H) { const r = el.getBoundingClientRect(); let x = r.left, y = r.top, w = el.ownerDocument.defaultView;
    for (let i = 0; i < 8 && w && w !== H; i++) { const f = w.frameElement; if (!f) break; const fr = f.getBoundingClientRect(); x += fr.left + f.clientLeft; y += fr.top + f.clientTop; w = w.parent; }
    return { top: y, bottom: y + r.height, left: x, right: x + r.width, height: r.height }; }
  /* haut de la fenêtre d'un cadre dans les coordonnées de la page hôte */
  function origine(w, H) { let y = 0; for (let i = 0; i < 8 && w && w !== H; i++) { const f = w.frameElement; if (!f) break; y += f.getBoundingClientRect().top + f.clientTop; w = w.parent; } return y; }
  function defile(el) { const cs = el.ownerDocument.defaultView.getComputedStyle(el); return /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1; }
  /* fait défiler vers le bas de d px le premier ancêtre qui peut encore défiler, en remontant les cadres */
  function descendre(el, d) { let n = el.parentElement, w = el.ownerDocument.defaultView;
    for (let g = 0; g < 60 && w; g++) {
      if (!n) { const se = w.document.scrollingElement; if (se && se.scrollTop + se.clientHeight < se.scrollHeight - 1) { const av = se.scrollTop; w.scrollBy(0, d); if (se.scrollTop !== av) return true; }
        const f = w.frameElement; if (!f) return false; n = f.parentElement; w = w.parent; continue; }
      if (defile(n) && n.scrollTop + n.clientHeight < n.scrollHeight - 1) { const av = n.scrollTop; n.scrollTop += d; if (n.scrollTop !== av) return true; }
      n = n.parentElement; }
    return false; }
  /* règles CSS de l'app qui commencent par le sélecteur, réécrites pour ne viser que la barre */
  function regles(doc, sel, cible, aussi) { const out = [], vars = new Set(), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), mk = x => new RegExp('^\\s*' + esc(x) + '(?![\\w-])');
    const re = mk(sel), RA = (aussi || []).map(mk), vise = s => re.test(s) || RA.some(r => r.test(s)), recrire = s => re.test(s) ? s.replace(re, cible) : cible + ' ' + s;
    const prendre = (list, into) => { for (const r of list) {
      if (r.type === 1) { const parts = r.selectorText.split(',').map(s => s.trim()).filter(vise); if (!parts.length) continue;
        const t = parts.map(recrire).join(',') + '{' + r.style.cssText + '}'; into.push(t); (r.style.cssText.match(/var\((--[\w-]+)/g) || []).forEach(v => vars.add(v.slice(4))); }
      else if (r.type === 4) { const inner = []; prendre(r.cssRules, inner); if (inner.length) into.push('@media ' + r.media.mediaText + '{' + inner.join('\n') + '}'); } } };
    for (const s of doc.styleSheets) { let L; try { L = s.cssRules; } catch (e) { continue; } if (L) prendre(L, out); }
    return { css: out.join('\n'), vars: [...vars] }; }

  function barre(el, o) {
    o = o || {}; const W = window, D = document, H = hote(), HD = H.document, SOI = H === W;
    const id = el.id || ('locus-outils-' + Math.random().toString(36).slice(2, 7)); el.id = id;
    const champ = o.champ || (a => a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|submit|file|range|color)$/i.test(a.type)) || a.isContentEditable));
    let st = null, vu = false, jusque = 0, mort = false, garde = null;
    function style() { if (!o.selecteur) return; const cible = '#' + id; const { css, vars } = regles(D, o.selecteur, cible, o.aussi);
      const rs = W.getComputedStyle(D.documentElement); vars.forEach(v => { const x = rs.getPropertyValue(v).trim(); if (x) el.style.setProperty(v, x); });
      const base = cible + '{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;box-sizing:border-box}' + cible + '[hidden]{display:none!important}';
      if (SOI) { if (!st) { st = D.createElement('style'); st.dataset.locusOutils = id; D.head.appendChild(st); } if (st.textContent !== base) st.textContent = base; return; }
      if (!st || !st.isConnected) { st = HD.createElement('style'); st.dataset.locusOutils = id; HD.head.appendChild(st); }
      const t = base + '\n' + css; if (st.textContent !== t) st.textContent = t; }
    if (!SOI) { HD.body.appendChild(HD.adoptNode(el)); }
    const stop = e => { if (!(e.target.closest && e.target.closest('input,select,textarea'))) e.preventDefault(); };
    el.addEventListener('pointerdown', stop); el.addEventListener('mousedown', stop);
    function cadreMarge(h) { if (!o.cadre) return; const f = W.frameElement; if (f) f.style.marginBottom = h ? h + 'px' : ''; }
    function placer() { if (mort) return; if (!SOI && (!W.frameElement || !W.frameElement.isConnected)) { detruire(); return; }
      const k = clavier(H); el.style.bottom = k + 'px'; el.style.paddingBottom = k ? '6px' : '';
      const h = vu ? Math.ceil(el.getBoundingClientRect().height) : 0;
      /* la place gardée dans l'app : ce que la barre (et le clavier) cachent du bas de sa fenêtre */
      if (o.reserve && !o.cadre) { let pad = 0; if (vu) { const haut = H.innerHeight - k - h; let basApp;
          basApp = Math.min(H.innerHeight, origine(W, H) + W.innerHeight);
          pad = Math.max(0, Math.ceil(basApp - haut)) + 16; }
        o.reserve.style.paddingBottom = pad ? pad + 'px' : ''; D.documentElement.style.scrollPaddingBottom = pad ? pad + 'px' : ''; }
      cadreMarge(vu ? h + k + 16 : 0); }
    function suivre() { const go = !jusque; jusque = performance.now() + 900; if (!go) return;
      const pas = () => { placer(); if (performance.now() < jusque) W.requestAnimationFrame(pas); else jusque = 0; }; W.requestAnimationFrame(pas); }
    function garderVisible() { if (!vu || mort) return; const a = D.activeElement; if (!champ(a)) return;
      for (let i = 0; i < 4; i++) { const r = rectHote(a, H), haut = el.getBoundingClientRect().top - 8, v = H.visualViewport, h0 = v ? v.offsetTop : 0;
        const d = Math.ceil(r.bottom - haut); if (d <= 1 || r.top - d < h0 - 4 && r.height > haut - h0) break; if (!descendre(a, d)) break; } }
    function montrer(on) { if (mort) return; vu = !!on; if (on) style(); el.hidden = !on; placer(); if (on) { suivre(); W.requestAnimationFrame(garderVisible); } }
    const V = [H.visualViewport, SOI ? null : W.visualViewport].filter(Boolean), onR = () => { placer(); suivre(); W.setTimeout(garderVisible, 120); }, onS = () => placer();
    V.forEach(v => { v.addEventListener('resize', onR); v.addEventListener('scroll', onS); });
    /* si le cadre disparaît sans prévenir, la page hôte retire la barre elle-même (code créé dans la page hôte) */
    if (!SOI) { try { const f = W.frameElement; garde = H.setInterval(new H.Function('b', 'f', 's', 'return function(){ if(!f.isConnected){ b.remove(); if(s) s.remove(); } }')(el, f, null), 1500); } catch (e) {} }
    function detruire() { if (mort) return; mort = true; V.forEach(v => { v.removeEventListener('resize', onR); v.removeEventListener('scroll', onS); });
      try { if (garde) H.clearInterval(garde); } catch (e) {}
      try { el.remove(); } catch (e) {} try { if (st && !SOI) st.remove(); } catch (e) {} cadreMarge(0); }
    W.addEventListener('pagehide', detruire);
    el.hidden = true;
    return { el, montrer, placer, garderVisible, detruire, get visible() { return vu; }, hote: H }; }
  window.LocusOutils = { barre, clavier, hote };
})();
