/* L'album à deux : le dévoilement (10.12.2026). La première fois que l'autre personne ouvre l'album après la date
   d'ouverture, une feuille de papier kraft couvre l'écran, avec le numéro du jour écrit à la main. Un morceau de scotch
   la tient fermée : en le tirant, on déchire le papier le long du scotch, et l'album apparaît dessous.
   Usage : Devoiler.montrer({ jour: 14, mois: 'décembre' }) → une promesse, tenue quand le papier est parti.
   Couleurs : jetons du lieu « album » (commun/lieux.css : --kraft, --kraft-2, --encre, --scotch). Police : album/fonts. */
(function () {
  'use strict';
  const CSS = `
@font-face{font-family:"Caveat Brush";font-weight:400;font-display:block;src:url(fonts/caveat-brush-latin-400-normal.woff2) format("woff2")}
.dv{position:fixed;inset:0;z-index:200;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.dv-moitie{position:absolute;inset:0;pointer-events:none;will-change:transform}
.dv-ombre{position:absolute;inset:0}
.dv-bord,.dv-papier,.dv-sombre{position:absolute;inset:0}
.dv-sombre{background:color-mix(in srgb,var(--encre) 28%,transparent);filter:blur(3px)}
.dv-bord{background:var(--kraft-2)}
.dv-papier{background-color:var(--kraft);background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .3 0 0 0 0 .2 0 0 0 0 .1 0 0 0 .22 0'/%3E%3C/filter%3E%3Crect width='240' height='240' filter='url(%23g)'/%3E%3C/svg%3E"),url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='900' height='900'%3E%3Cfilter id='f'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.004 .03' numOctaves='2' seed='4'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .22 0 0 0 0 .1 0 0 0 .16 0'/%3E%3C/filter%3E%3Crect width='900' height='900' filter='url(%23f)'/%3E%3C/svg%3E");display:grid;place-items:center}
.dv-num{font:400 min(62vw,58vh)/.8 "Caveat Brush","Comic Sans MS",cursive;color:var(--encre);transform:rotate(-5deg) translateY(4vh);opacity:.92;letter-spacing:-.02em;text-align:center}
.dv-num small{display:block;font-size:.17em;line-height:1;margin-top:.12em;opacity:.85;transform:rotate(3deg)}
.dv-scotch{position:absolute;left:50%;top:-14px;width:min(78px,17vw);height:calc(30vh + 14px);margin-left:calc(min(78px,17vw) / -2);cursor:grab;pointer-events:auto;
  background:linear-gradient(90deg,color-mix(in srgb,var(--scotch) 96%,transparent),color-mix(in srgb,var(--scotch) 86%,transparent) 50%,color-mix(in srgb,var(--scotch) 96%,transparent));
  box-shadow:0 1px 3px color-mix(in srgb,var(--encre) 25%,transparent);transform-origin:50% 0;
  clip-path:polygon(0 0,100% 0,100% 97%,92% 100%,84% 97%,76% 100%,68% 96.5%,60% 100%,52% 97%,44% 100%,36% 96.5%,28% 100%,20% 97%,12% 100%,4% 96.5%,0 99%)}
.dv-scotch::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,transparent 0 5px,color-mix(in srgb,var(--encre) 4%,transparent) 5px 6px)}
.dv-scotch:focus-visible{outline:2px dashed var(--encre);outline-offset:4px}
.dv.tire .dv-scotch{cursor:grabbing}
.dv-aide{position:absolute;left:50%;top:calc(30vh + 22px);transform:translateX(-50%) rotate(-3deg);margin:0;font:400 clamp(22px,5.5vw,34px)/1 "Caveat Brush",cursive;color:var(--encre);opacity:0;transition:opacity .6s;pointer-events:none;white-space:nowrap}
.dv-aide.vu{opacity:.75}
@keyframes dv-bouge{0%,100%{transform:rotate(0)}30%{transform:rotate(2.5deg) translateY(4px)}60%{transform:rotate(-1.5deg) translateY(2px)}}
.dv-scotch.bouge{animation:dv-bouge .9s ease-in-out 2}
.dv-cache{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`;

  function montrer(o) {
    o = o || {};
    return new Promise((fini) => {
      if (!document.getElementById('dv-style')) { const st = document.createElement('style'); st.id = 'dv-style'; st.textContent = CSS; document.head.appendChild(st); }
      const W = () => innerWidth, H = () => innerHeight;
      const jour = o.jour || new Date().getDate(), mois = o.mois || '';
      const papier = `<div class="dv-num">${jour}${mois ? `<small>${mois}</small>` : ''}</div>`;
      const root = document.createElement('div'); root.className = 'dv'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Une surprise : tire sur le scotch');
      root.innerHTML = `<div class="dv-moitie g"><div class="dv-ombre"><div class="dv-sombre"></div><div class="dv-bord"></div><div class="dv-papier">${papier}</div></div></div>`
        + `<div class="dv-moitie d"><div class="dv-ombre"><div class="dv-sombre"></div><div class="dv-bord"></div><div class="dv-papier">${papier}</div></div></div>`
        + `<div class="dv-scotch" tabindex="0" role="button" aria-label="Tirer sur le scotch"></div><p class="dv-aide">tire sur le scotch</p>`;
      document.body.appendChild(root); document.documentElement.style.overflow = 'hidden';
      const [mg, md] = root.querySelectorAll('.dv-moitie'), [sg, bg, pg] = mg.querySelectorAll('.dv-sombre,.dv-bord,.dv-papier'), [sd, bd, pd] = md.querySelectorAll('.dv-sombre,.dv-bord,.dv-papier');
      const scotch = root.querySelector('.dv-scotch'), aide = root.querySelector('.dv-aide');

      /* la ligne de déchirure : des points en zigzag, un peu au hasard, au milieu de l'écran */
      let P = [];
      function ligne() { const n = Math.ceil(H() / 18) + 1; P = []; let x = 0;
        for (let i = 0; i < n; i++) { x = Math.max(-14, Math.min(14, x + (Math.random() - 0.5) * 13)); P.push([W() / 2 + x + Math.sin(i * 0.9) * 3, i * H() / (n - 1)]); } }
      ligne();
      const base = () => 0;
      let pointe = 0; /* jusqu'où la déchirure est descendue (px) */
      function dessiner(t) {
        pointe = t; const h = H(), w = W(), ouv = Math.min(1, t / h);
        const ecart = (y) => { const r = Math.max(0, t - y); return Math.min(w * 0.42, r * (0.12 + 0.3 * ouv)); };
        const gauche = P.map(([x, y]) => [x - ecart(y) / 2, y]), droite = P.map(([x, y]) => [x + ecart(y) / 2, y]);
        const poly = (L) => 'polygon(' + L.map(([x, y]) => x.toFixed(1) + 'px ' + y.toFixed(1) + 'px').join(',') + ')';
        pg.style.clipPath = poly([[0, 0]].concat(gauche, [[0, h]]));
        bg.style.clipPath = poly([[0, 0]].concat(gauche.map(([x, y]) => [x + (y < t ? 4 : 0), y]), [[0, h]]));
        pd.style.clipPath = poly([[w, 0]].concat(droite, [[w, h]]));
        bd.style.clipPath = poly([[w, 0]].concat(droite.map(([x, y]) => [x - (y < t ? 4 : 0), y]), [[w, h]]));
        /* l'ombre du bord déchiré, seulement là où le papier est ouvert */
        sg.style.clipPath = poly([[0, 0]].concat(gauche.map(([x, y]) => [x + (y < t ? 9 : 0), y]), [[0, h]]));
        sd.style.clipPath = poly([[w, 0]].concat(droite.map(([x, y]) => [x - (y < t ? 9 : 0), y]), [[w, h]]));
        mg.style.transform = `rotate(${-ouv * 1.5}deg)`; mg.style.transformOrigin = '0 100%';
        md.style.transform = `rotate(${ouv * 1.5}deg)`; md.style.transformOrigin = '100% 100%';
      }
      dessiner(0);
      addEventListener('resize', () => { ligne(); dessiner(Math.max(pointe, base())); });

      let tire = null, dernierVib = 0, fini_ = false;
      const vib = (p) => { if (navigator.vibrate && p - dernierVib > 0.07) { dernierVib = p; try { navigator.vibrate(8); } catch (e) {} } };
      function tirer(dy) { const d = Math.max(0, dy); scotch.style.transform = `translateY(${d}px) rotate(${Math.min(6, d / 60)}deg)`; const t = d * 1.9; dessiner(t); vib(t / H()); }
      function animer(de, vers, ms, sur, puis) { const t0 = performance.now(); const pas = (n) => { const k = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - k, 3); sur(de + (vers - de) * e); if (k < 1) requestAnimationFrame(pas); else if (puis) puis(); }; requestAnimationFrame(pas); }
      function ouvrir(depuis) {
        if (fini_) return; fini_ = true; root.classList.remove('tire'); aide.remove();
        animer(depuis, H() * 1.08, 420, (v) => { dessiner(v); scotch.style.transform = `translateY(${v / 1.9}px) rotate(5deg)`; }, () => {
          if (navigator.vibrate) try { navigator.vibrate([12, 40, 20]); } catch (e) {}
          animer(0, 1, 900, (k) => {
            mg.style.transform = `translate(${-k * 65}vw,${k * k * 30}vh) rotate(${-1.5 - k * 14}deg)`;
            md.style.transform = `translate(${k * 65}vw,${k * k * 30}vh) rotate(${1.5 + k * 14}deg)`;
            scotch.style.transform = `translate(${k * 20}vw,calc(${H() * 1.08 / 1.9}px + ${k * 60}vh)) rotate(${5 + k * 40}deg)`;
            root.style.opacity = String(1 - Math.max(0, k - 0.6) / 0.4);
          }, () => { root.remove(); document.documentElement.style.overflow = ''; fini(); });
        });
      }
      scotch.addEventListener('pointerdown', (e) => { if (fini_) return; e.preventDefault(); tire = { y0: e.clientY, d: 0 }; root.classList.add('tire'); scotch.classList.remove('bouge'); try { scotch.setPointerCapture(e.pointerId); } catch (x) {} aide.classList.remove('vu'); });
      scotch.addEventListener('pointermove', (e) => { if (!tire || fini_) return; e.preventDefault(); tire.d = e.clientY - tire.y0; tirer(tire.d); });
      const lacher = () => { if (!tire || fini_) return; const T = tire; tire = null; root.classList.remove('tire');
        if (Math.max(0, T.d) * 1.9 / H() > 0.45) ouvrir(T.d * 1.9);
        else { const d0 = Math.max(0, T.d); animer(d0, 0, 380, (d) => tirer(d)); if (d0 < 12) { scotch.classList.add('bouge'); aide.classList.add('vu'); } } };
      scotch.addEventListener('pointerup', lacher); scotch.addEventListener('pointercancel', lacher);
      scotch.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(base()); } });
      /* un petit signe si personne ne touche au scotch */
      setTimeout(() => { if (!fini_ && !tire) { scotch.classList.add('bouge'); aide.classList.add('vu'); } }, 2600);
      setTimeout(() => scotch.focus({ preventScroll: true }), 50);
    });
  }
  window.Devoiler = { montrer };
})();
