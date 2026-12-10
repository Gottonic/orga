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
.dv-scotch{position:absolute;width:min(70px,16vw);cursor:grab;pointer-events:auto;touch-action:none;
  background:linear-gradient(90deg,color-mix(in srgb,var(--scotch) 96%,transparent),color-mix(in srgb,var(--scotch) 86%,transparent) 50%,color-mix(in srgb,var(--scotch) 96%,transparent));
  box-shadow:0 1px 3px color-mix(in srgb,var(--encre) 25%,transparent);transform-origin:0 0;
  clip-path:polygon(0 0,100% 0,100% 97%,92% 100%,84% 97%,76% 100%,68% 96.5%,60% 100%,52% 97%,44% 100%,36% 96.5%,28% 100%,20% 97%,12% 100%,4% 96.5%,0 99%)}
.dv-scotch::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,transparent 0 5px,color-mix(in srgb,var(--encre) 4%,transparent) 5px 6px)}
.dv-scotch:focus-visible{outline:2px dashed var(--encre);outline-offset:4px}
.dv.tire .dv-scotch{cursor:grabbing}
.dv-fleche{position:absolute;width:clamp(34px,9vw,52px);height:clamp(34px,9vw,52px);fill:none;stroke:var(--encre);stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;opacity:.8;pointer-events:none;transition:opacity .3s}
@keyframes dv-bouge{0%,100%{translate:0 0}35%{translate:5px 5px}65%{translate:2px 2px}}
.dv-scotch.bouge{animation:dv-bouge .9s ease-in-out 2}
.dv-scotch.bouge~.dv-fleche{animation:dv-bouge .9s ease-in-out 2}
.dv-cache{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`;

  /* La déchirure (retour de Nicolas, 10.12) : le scotch, collé en haut à gauche, tient le morceau de droite ; on le tire
     vers le bas à droite, il emporte le coin de ce morceau, et la déchirure descend en diagonale à sa gauche. Une petite
     flèche dessinée à la main montre le sens. */
  function montrer(o) {
    o = o || {};
    return new Promise((fini) => {
      if (!document.getElementById('dv-style')) { const st = document.createElement('style'); st.id = 'dv-style'; st.textContent = CSS; document.head.appendChild(st); }
      const W = () => innerWidth, H = () => innerHeight;
      const jour = o.jour || new Date().getDate(), mois = o.mois || '';
      const papier = `<div class="dv-num">${jour}${mois ? `<small>${mois}</small>` : ''}</div>`;
      const root = document.createElement('div'); root.className = 'dv'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Une surprise : tire sur le scotch');
      const moitie = (c) => `<div class="dv-moitie ${c}"><div class="dv-ombre"><div class="dv-sombre"></div><div class="dv-bord"></div><div class="dv-papier">${papier}</div></div></div>`;
      root.innerHTML = moitie('g') + moitie('d')
        + `<div class="dv-scotch" tabindex="0" role="button" aria-label="Tirer sur le scotch vers le bas à droite"></div>`
        + `<svg class="dv-fleche" viewBox="0 0 60 60" aria-hidden="true"><path d="M6 8c7 4 15 11 22 19s13 15 20 22"/><path d="M33 47c5 1 10 2 15 2c1-5 1-10 0-16"/></svg>`;
      document.body.appendChild(root); document.documentElement.style.overflow = 'hidden';
      const [mg, md] = root.querySelectorAll('.dv-moitie');
      const [sg, bg, pg] = mg.querySelectorAll('.dv-sombre,.dv-bord,.dv-papier'), [sd, bd, pd] = md.querySelectorAll('.dv-sombre,.dv-bord,.dv-papier');
      const scotch = root.querySelector('.dv-scotch'), fleche = root.querySelector('.dv-fleche');

      /* la ligne de déchirure : du bord du haut (≈ 20 % de la largeur) au bord du bas (≈ 62 %), en zigzag */
      let G = null;
      function geo() {
        const w = W(), h = H(), A = [w * (w < h ? 0.1 : 0.2), 0], B = [w * 0.62, h]; /* téléphone (en hauteur) : elle part plus à gauche */
        const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), nx = dy / L, ny = -dx / L; /* normale vers la droite */
        const n = Math.ceil(L / 18) + 1, P = []; let j = 0;
        for (let i = 0; i < n; i++) { const s = i / (n - 1); j = Math.max(-12, Math.min(12, j + (Math.random() - 0.5) * 11)); const k = i === 0 || i === n - 1 ? 0 : j;
          P.push({ s, x: A[0] + dx * s + nx * k, y: A[1] + dy * s + ny * k }); }
        /* le scotch : collé sur le morceau de droite, juste à droite du début de la déchirure, en biais vers le bas à droite */
        const ang = Math.max(35, Math.min(70, Math.atan2(dy, dx) * 180 / Math.PI - 9)), len = Math.min(h * 0.3, 280), ux = Math.cos(ang * Math.PI / 180), uy = Math.sin(ang * Math.PI / 180);
        G = { w, h, A, P, nx, ny, L, ang, len, ux, uy, ax: A[0] + (w < h ? 20 : 26), ay: -18 };
        scotch.style.left = G.ax + 'px'; scotch.style.top = G.ay + 'px'; scotch.style.height = len + 'px';
      }
      /* le bout du scotch (là où on le prend) : sa rotation est de (ang - 90)° autour de son coin haut gauche */
      function bout(dx, dy) { const r = (G.ang - 90) * Math.PI / 180, cx = scotch.offsetWidth / 2;
        return [G.ax + dx + Math.cos(r) * cx - Math.sin(r) * G.len, G.ay + dy + Math.sin(r) * cx + Math.cos(r) * G.len]; }
      geo();

      let A = 0, V = [0, 0]; /* tirage : longueur dans le sens du scotch, et déplacement du coin */
      const poly = (L) => 'polygon(' + L.map(([x, y]) => x.toFixed(1) + 'px ' + y.toFixed(1) + 'px').join(',') + ')';
      function dessiner(a, v, envol) {
        A = a; V = v; const { w, h, P, nx, ny } = G, tip = Math.min(1.05, a * 1.7 / h);
        const f = (s) => (s < tip && tip > 0 ? Math.pow(1 - s / tip, 1.15) : 0);
        const ouvert = (p) => p.s < tip;
        /* morceau de droite : bord du haut (plié avec le coin), déchirure déplacée, coins de droite */
        const haut = []; for (let x = w; x > G.A[0]; x -= 28) { const k = Math.max(0, 1 - (x - G.A[0]) / (w * 0.55)); haut.push([x + v[0] * k, v[1] * k]); }
        const dch = (off) => P.map((p) => { const k = f(p.s), o = ouvert(p) ? off : (off ? -3 : 0); /* fermé : ombre et bord restent sous le papier */ return [p.x + v[0] * k - nx * o, p.y + v[1] * k - ny * o]; });
        const droite = (off) => poly([[w, 0]].concat(haut, dch(off), [[w, h]]));
        pd.style.clipPath = droite(0); bd.style.clipPath = droite(4); sd.style.clipPath = droite(10);
        /* morceau de gauche : il ne bouge pas, ses bords se voient là où c'est déchiré */
        const gch = (off) => poly([[0, 0], [G.A[0] + 2, 0]].concat(P.map((p) => { const o = ouvert(p) ? off : 2; /* fermé : il passe un peu sous l'autre, pas de trait */ return [p.x + nx * o, p.y + ny * o]; }), [[0, h]]));
        pg.style.clipPath = gch(0); bg.style.clipPath = gch(4); sg.style.clipPath = gch(10);
        /* au repos : une seule feuille entière, sans trait de déchirure */
        if (a < 0.5 && !envol) { [pd, bd, sd].forEach((x) => { x.style.clipPath = 'none'; }); mg.style.visibility = 'hidden'; } else mg.style.visibility = '';
        const e = envol || 0;
        md.style.transformOrigin = '100% 0'; md.style.transform = e ? `translate(${e * 75}vw,${e * 70}vh) rotate(${e * 22}deg)` : '';
        mg.style.transformOrigin = '0 100%'; mg.style.transform = e ? `translate(${-e * 50}vw,${e * 25}vh) rotate(${-e * 12}deg)` : '';
        /* le scotch suit le coin du morceau de droite */
        const tr = `translate(${v[0]}px,${v[1]}px)` + (e ? ` translate(${e * 75}vw,${e * 70}vh)` : '');
        scotch.style.transform = `${tr} rotate(${G.ang - 90 + Math.min(10, a / 40) + e * 30}deg)`;
        /* la flèche : juste après le bout du scotch, dans son sens (dessinée à 45°) */
        const b = bout(0, 0), fl = fleche.getBoundingClientRect().width || 44; fleche.style.left = (b[0] + G.ux * 22 - fl / 2 + 10) + 'px'; fleche.style.top = (b[1] + G.uy * 22 - fl / 2 + 4) + 'px'; fleche.style.transform = `rotate(${G.ang - 45}deg)`;
        fleche.style.opacity = a > 8 ? '0' : '';
      }
      dessiner(0, [0, 0]);
      addEventListener('resize', () => { geo(); dessiner(A, V); });

      let tire = null, dernierVib = 0, fini_ = false;
      const vib = (p) => { if (navigator.vibrate && p - dernierVib > 0.07) { dernierVib = p; try { navigator.vibrate(8); } catch (e) {} } };
      function tirer(dx, dy) {
        const a = Math.max(0, dx * G.ux + dy * G.uy), px = dx - (dx * G.ux + dy * G.uy) * G.ux, py = dy - (dx * G.ux + dy * G.uy) * G.uy;
        dessiner(a, [a * G.ux + px * 0.3, a * G.uy + py * 0.3]); vib(a * 1.7 / H());
      }
      function animer(de, vers, ms, sur, puis) { const t0 = performance.now(); const pas = (n) => { const k = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - k, 3); sur(de + (vers - de) * e, k); if (k < 1) requestAnimationFrame(pas); else if (puis) puis(); }; requestAnimationFrame(pas); }
      function ouvrir() {
        if (fini_) return; fini_ = true; root.classList.remove('tire'); fleche.remove();
        const a0 = A, a1 = H() * 1.05 / 1.7, v0 = V.slice();
        animer(0, 1, 420, (k) => { const a = a0 + (a1 - a0) * k; dessiner(a, [v0[0] + (a * G.ux - a0 * G.ux) , v0[1] + (a * G.uy - a0 * G.uy)]); }, () => {
          if (navigator.vibrate) try { navigator.vibrate([12, 40, 20]); } catch (e) {}
          const v1 = V.slice();
          animer(0, 1, 950, (k) => { dessiner(A, v1, k); root.style.opacity = String(1 - Math.max(0, k - 0.6) / 0.4); },
            () => { root.remove(); document.documentElement.style.overflow = ''; fini(); });
        });
      }
      scotch.addEventListener('pointerdown', (e) => { if (fini_) return; e.preventDefault(); tire = { x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }; root.classList.add('tire'); scotch.classList.remove('bouge'); try { scotch.setPointerCapture(e.pointerId); } catch (x) {} });
      scotch.addEventListener('pointermove', (e) => { if (!tire || fini_) return; e.preventDefault(); tire.dx = e.clientX - tire.x0; tire.dy = e.clientY - tire.y0; tirer(tire.dx, tire.dy); });
      const lacher = () => { if (!tire || fini_) return; const T = tire; tire = null; root.classList.remove('tire');
        if (A * 1.7 / H() > 0.45) ouvrir();
        else { const a0 = A, v0 = V.slice(); animer(1, 0, 380, (k) => dessiner(a0 * k, [v0[0] * k, v0[1] * k])); if (Math.hypot(T.dx, T.dy) < 12) scotch.classList.add('bouge'); } };
      scotch.addEventListener('pointerup', lacher); scotch.addEventListener('pointercancel', lacher);
      scotch.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(); } });
      setTimeout(() => { if (!fini_ && !tire) scotch.classList.add('bouge'); }, 2600);
      setTimeout(() => scotch.focus({ preventScroll: true }), 50);
    });
  }
  window.Devoiler = { montrer };
})();
