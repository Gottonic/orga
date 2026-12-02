/* Locus — brouillons (02.12, ampoule de Nicolas : « le texte en cours disparaît quand je passe d'une app à l'autre »).
   Tout champ de texte (input texte, textarea) garde ce qu'on y tape sur l'appareil, jusqu'à ce qu'on le valide
   (Entrée, bouton d'envoi) ou qu'on le vide. Si la page se redessine, se recharge ou se rouvre, le texte revient.
   Rien à faire dans les apps : chargé par commun/cadre.js. Pour qu'un champ ne soit pas gardé : data-sans-brouillon.
   Pas gardés : mots de passe, e-mails, recherches, nombres, dates, et les champs déjà remplis par l'app (on ne remplace jamais un texte). */
(function () {
  'use strict';
  if (window.LocusBrouillon) return;
  const PRE = 'locus-brouillon:', MAX_AGE = 7 * 864e5;
  const TYPES = /^(text|)$/;
  function gardable(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.closest('[data-sans-brouillon], [role="search"], .loupe, #chercher, .chercher')) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    const t = (el.getAttribute('type') || '').toLowerCase();
    if (!TYPES.test(t)) return false;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    return !/username|email|password|one-time/.test(ac) && !/cherch|search|recherche/i.test((el.id || '') + ' ' + (el.name || '') + ' ' + (el.placeholder || ''));
  }
  /* une clé stable : la page, le champ (id, nom ou texte d'aide), et le titre de la feuille ou de la section où il est
     (le nom du projet pour un achat dans sa fiche, par exemple) */
  function cle(el) {
    const champ = el.getAttribute('data-brouillon') || el.id || el.name || el.placeholder || el.getAttribute('aria-label') || '';
    if (!champ) return '';
    let titre = '';
    for (let x = el.parentElement; x && !titre; x = x.parentElement) {
      const h = x.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > header h1, :scope > header h2, :scope > .head h2, :scope > .titre h3');
      if (h && !h.contains(el)) titre = h.textContent.trim().slice(0, 60);
      if (x.matches && x.matches('dialog, .sheet, .feuille, section, form.page, main')) { if (!titre) { const h2 = x.querySelector('h1, h2, h3'); if (h2 && !h2.contains(el)) titre = h2.textContent.trim().slice(0, 60); } break; }
    }
    titre = titre.replace(/\s*\d[\s\S]*$/, ''); /* sans les compteurs qui changent (« 5 j », « 3/8 ») */
    return PRE + location.pathname + '|' + champ + '|' + titre;
  }
  const lire = (k) => { try { const x = JSON.parse(localStorage.getItem(k) || 'null'); if (x && Date.now() - x.t < MAX_AGE) return x.v; if (x) localStorage.removeItem(k); } catch (e) {} return ''; };
  const ecrire = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify({ v, t: Date.now() })); else localStorage.removeItem(k); } catch (e) {} };
  const oublier = (el) => { const k = el.__brK || cle(el); if (k) ecrire(k, ''); };

  const suivis = new Set();
  document.addEventListener('input', (e) => { const el = e.target; if (!gardable(el)) return; const k = el.__brK || (el.__brK = cle(el)); if (k) { ecrire(k, el.value.trim() ? el.value : ''); suivis.add(el); } }, true);
  /* l'app a vidé le champ elle-même (texte ajouté par un bouton) : le brouillon part aussi */
  setInterval(() => { suivis.forEach((el) => { if (!el.isConnected) { suivis.delete(el); return; } if (!el.value) { oublier(el); suivis.delete(el); } }); }, 1200);
  /* validé : par Entrée (pas dans un textarea) ou par l'envoi du formulaire */
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'INPUT' && gardable(e.target)) oublier(e.target); }, true);
  document.addEventListener('submit', (e) => { e.target.querySelectorAll('input, textarea').forEach((el) => { if (gardable(el)) oublier(el); }); }, true);
  document.addEventListener('click', (e) => { const b = e.target.closest('button[type="submit"], [data-valider]'); if (!b) return; const f = b.form || b.closest('form'); if (f) f.querySelectorAll('input, textarea').forEach((el) => { if (gardable(el)) oublier(el); }); }, true);

  /* rendre le texte gardé à un champ vide qui apparaît */
  function rendre(racine) {
    (racine.querySelectorAll ? racine.querySelectorAll('input, textarea') : []).forEach((el) => {
      if (el.__brVu || !gardable(el)) return; el.__brVu = true;
      if (el.value) return;
      const k = cle(el); if (!k) return; el.__brK = k;
      const v = lire(k); if (!v) return;
      el.value = v; el.dataset.brouillon = '1';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const go = () => { rendre(document); new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) rendre(n.matches && n.matches('input, textarea') ? n.parentElement || n : n); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  window.LocusBrouillon = { oublier, cle };
})();
