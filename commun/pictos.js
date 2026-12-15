/* Locus — pictos au trait (charte du 15.11.2026, voir commun/CHARTE.md).
   Grille 20×20, centrés, traits de 1,8, bouts carrés, angles vifs, le moins de traits possible.
   Ils remplacent les émojis dans l'interface ; les émojis choisis pour les projets et domaines de l'Établi restent.
   Usage : Pictos.svg('mine')  →  <svg class="ic" …>  (le style .ic est dans commun/lieux.css)
           Pictos.plaque('mine') → le picto sur sa plaque (couleur de l'accent du lieu) */
(function () {
  'use strict';
  const P = {
    /* les apps (logos) */
    locus: '<circle cx="10" cy="10" r="8"/><path d="M8.5 8.5h3v3h-3zM10 2v2.5M10 15.5V18M2 10h2.5M15.5 10H18"/>',
    etabli: '<path d="M1 4.5h18M3 4.5v11M17 4.5v11M3 10.5h14"/>',
    banque: '<path d="M3 11.5a7 7 0 0 1 14 0zM3 15.5h14"/>',
    forge: '<path d="M3 17l7-7 7 7M3 10l7-7 7 7"/>',
    marche: '<path d="M2 4h16v12H2zM2 10h16M10 2.5v15"/>',
    mine: '<path d="M1 6.5c5-5 13-5 18 0M10 3v14.5"/>',
    bibliotheque: '<path d="M2.5 2.5v15M6.5 2.5v15M10.5 2.5v15M13.5 3l4 14.5"/>',
    album: '<path d="M10 16.5L3.6 10.1A3.5 3.5 0 1 1 10 5.4A3.5 3.5 0 1 1 16.4 10.1Z"/>',
    barometre: '<path d="M2 14.5a8 8 0 0 1 16 0M10 14.5l3.5-6M2 14.5h3.5M14.5 14.5H18"/>',
    /* interface */
    plus: '<path d="M10 3v14M3 10h14"/>',
    reglages: '<circle cx="10" cy="10" r="3"/><path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.1 2.1M13.9 13.9 16 16M16 4l-2.1 2.1M6.1 13.9 4 16"/>',
    idee: '<path d="M7 15h6M8 18h4M10 2a5 5 0 0 0-3.2 8.8V13h6.4v-2.2A5 5 0 0 0 10 2z"/>',
    retour: '<path d="M12 4l-6 6 6 6"/>',
    suivant: '<path d="M8 4l6 6-6 6"/>',
    /* éditeur, listes */
    retrait: '<path d="M3 3v14M17 10H7M11 6l-4 4 4 4"/>',
    emboiter: '<path d="M17 3v14M3 10h10M9 6l4 4-4 4"/>',
    monter: '<path d="M10 17V4M5 9l5-5 5 5"/>',
    descendre: '<path d="M10 3v13M5 11l5 5 5-5"/>',
    fait: '<path d="M3 10.5l4.5 4.5L17 5"/>',
    note: '<path d="M4 3h12v14H4zM7 7h6M7 10h6M7 13h3"/>',
    archiver: '<path d="M2 4h16v4H2zM3.5 8v9h13V8M8 11h4"/>',
    supprimer: '<path d="M4 4l12 12M16 4 4 16"/>',
    corbeille: '<path d="M3 5.5h14M8 5.5V3.5h4v2M5 5.5l1 11.5h8l1-11.5M8.5 9v5M11.5 9v5"/>',
    /* valider une saisie (↵), à la place du « + » (retours de Chloé, 29.11) */
    valider: '<path d="M16 3.5v7H4.5M8 7l-3.5 3.5L8 14"/>',
    entree: '<path d="M2 11h5l1.5 3h3L13 11h5M2 11l3-8h10l3 8v6H2z"/>',
    journal: '<path d="M4 2h12v16H4zM7.5 2v16"/>',
    autres: '<path d="M10 2l8 8-8 8-8-8z"/>',
    sync: '<path d="M16 11a6 6 0 1 1-2-5.2M15 2v4h-4"/>',
    etape: '<path d="M3 3h6v6H3zM11 11h6v6h-6zM6 9v5h5"/>',
    projet: '<path d="M10 2v16M2 10h16M4.5 4.5l11 11M15.5 4.5l-11 11"/>',
    priorites: '<path d="M4 18.5V2M4 3h12l-3 4 3 4H4"/>',
    epingle: '<path d="M7 2h6M8 2v6l-3 4h10l-3-4V2M10 12v6.5"/>',
    calendrier: '<path d="M3 5h14v12.5H3zM3 8.5h14M7 2.5v4M13 2.5v4"/>',
    coeur: '<path d="M10 16.5S3 12.3 3 7.6A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 7 1.6c0 4.7-7 8.9-7 8.9z"/>',
    drapeau: '<path d="M5.5 18.5V2.5M5.5 3.5h9.5l-2.2 3.2 2.2 3.3H5.5"/>',
    echeance: '<circle cx="10" cy="11" r="7"/><path d="M10 7.5V11l2.5 2M7.5 2h5"/>',
    conge: '<path d="M2 17.5h16M10 17.5V8M3 8c1.5-5 12.5-5 14 0z"/>',
    alerte: '<path d="M10 2 18.5 17h-17zM10 8v4M10 14v1"/>',
    /* accueil du jour (18.11) */
    chercher: '<circle cx="8" cy="8" r="5.5"/><path d="M12 12l5.5 5.5"/>',
    lecture: '<path d="M5 3.5v13l11-6.5z"/>',
    copier: '<path d="M7 7h10v10H7zM13 7V3H3v10h4"/>'
  };
  const svg = (k, cls) => P[k] ? `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 20 20" aria-hidden="true">${P[k]}</svg>` : '';
  window.Pictos = { P, svg, plaque: (k, cls) => `<span class="plaque${cls ? ' ' + cls : ''}">${svg(k)}</span>` };
})();
