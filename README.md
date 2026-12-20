# Locus

Mes apps perso, réunies derrière un menu à tuiles. Une seule app à installer.

*Locus* (« le lieu » en latin) remplace le nom « ORGA » depuis le 14.11.2026 : seul l'affichage a changé (titres, en-têtes, nom de l'app installée, logo : un cercle avec un point au centre et cinq points autour, sur prune `#4A4458`). Les noms techniques restent : dépôt `Gottonic/orga`, adresse, session `orga-auth`, caches `orga-…`, table `idees`. La source du logo est `icons/logo.svg`.

- Accueil : https://gottonic.github.io/orga/
- **L’Établi** — mes projets, semaine par semaine : https://gottonic.github.io/orga/etabli/
- **La Bibliothèque** — vide-tête, notes (aussi celles des projets), photos dans les notes (remplace Workflowy) : https://gottonic.github.io/orga/bibliotheque/
- **La Banque** — mes comptes et mes dépenses (ex-« Cash ») : https://gottonic.github.io/orga/banque/
- **La Forge** — mon entraînement parkour (ex-« Carnet ») : https://gottonic.github.io/orga/forge/
- **Le Marché** — ma liste de courses, rangée par magasin : https://gottonic.github.io/orga/marche/
- **La Mine** — mon travail pro : mandats, clients, heures, devis, factures avec QR-facture : https://gottonic.github.io/orga/mine/

Toutes les apps partagent la même base Supabase et la même connexion : on se connecte une fois.
Chaque app garde son propre style : chacune est un lieu à part.
Tout fonctionne hors ligne ; les changements partent dès que le réseau revient.

## Organisation du dépôt

| Dossier | Contenu |
|---|---|
| `/` | accueil de Locus (`index.html`), `manifest.webmanifest`, `sw.js` (hors ligne pour toutes les apps), icônes |
| `etabli/` | l'app Établi |
| `banque/` | l'app Banque (`cash/` redirige vers elle) |
| `forge/` | l'app Forge, avec son programme (`programme.json`), ses polices et ses icônes |
| `marche/` | l'app Marché (liste de courses), avec sa police (Caveat) et ses icônes |
| `album/` | l'album à deux (photos et vidéos chez Infomaniak, liens donnés par la fonction Supabase `album` : `supabase/functions/album/`, fiches dans `supabase/album.sql`, accès réglé par la base ; `commun/album.js` : accès, liens, copie sur l'ordinateur) |
| `mine/` | l'app Mine (travail pro), avec sa police (Big Shoulders Stencil), ses icônes et `lib/qrcode.js` (générateur de codes QR, licence MIT) |
| `barometre/` | l'app Baromètre (check-in trois fois par jour à des heures au hasard ; module coupé par défaut, accès réglé par la base) : `commun/barometre.js` (règles, synchro, export), `supabase/barometre.sql`, envoi par la fonction Supabase `rappels`. Tests : `tests/barometre/` |
| `commun/` | ce que les apps partagent : `supabase.js`, `projets.js` (règles de la fiche projet commune), `ampoule.js` (bugs et idées), `cadre.css` et `cadre.js` (en-tête ; bouton ↶ Annuler : l'app répond à l'évènement `locus:annuler` et signale `locus:annulable` `{n}`, sinon le bouton reste grisé), `emojis.js` (tous les émojis, noms en français), polices |
| `supabase/` | `schema.sql` (Établi), `cash.sql` (Banque : la table s'appelle `cash_rows`), `carnet.sql` (Forge : la table garde l'ancien nom `carnet`), `orga.sql` (socle commun : ampoule 💡, captures, place utilisée — remplace `idees.sql`), pour toutes les apps), `marche.sql` (Marché : table `marche_rows`), `mine.sql` (Mine : table `mine_rows`), `biblio.sql` (Bibliothèque : table `biblio_rows`), `rappel.sql` (rappel du dimanche), `fichiers.sql` (dossiers de projet) |
| `.github/workflows/` | signal deux fois par semaine pour que Supabase ne se mette pas en veille ; rappel du dimanche de la Bibliothèque (`scripts/rappel-dimanche.mjs`) |

À chaque mise à jour du code, changer `VERSION` en haut de `sw.js`.

## Mise en route (une seule fois)

### 1. Les bases de données
Supabase → ton projet → **SQL Editor** → **New query** → coller `supabase/schema.sql` → **Run**
(déjà fait pour Établi). Puis une nouvelle requête avec `supabase/cash.sql` → **Run** : le résultat doit être « cash_rows prête ».
Puis `supabase/orga.sql` → **Run** : le résultat doit être « ORGA prêt » (table des idées, dossier des captures, mesure de la place). On peut le relancer sans risque.
Puis `supabase/marche.sql` → **Run** : le résultat doit être « marche_rows prête ».
Puis `supabase/mine.sql` → **Run** : le résultat doit être « mine_rows prête ».

### 2. Ton compte
Supabase → **Authentication** → **Users** → **Add user** → **Create new user** :
adresse e-mail + mot de passe, cocher **Auto Confirm User**.
Puis fermer la porte aux inconnus : **Authentication** → **Sign In / Providers** →
désactiver **Allow new users to sign up**.

### 3. Le site
GitHub → dépôt `orga` → **Settings** → **Pages** → Source : **Deploy from a branch**,
branche `main`, dossier `/ (root)` → **Save**.

## Installer l'app

- **Téléphone** : ouvrir https://gottonic.github.io/orga/ → menu du navigateur → **Installer** ou
  **Ajouter à l'écran d'accueil**. Si l'ancienne icône « Établi » est encore là, la supprimer.
- **Ubuntu** : dans Chromium, Brave ou Vivaldi → icône d'installation dans la barre d'adresse.
  Dans Firefox : un onglet épinglé.

Dans chaque app, le petit carré en haut à gauche ramène à l'accueil ORGA.

## Réglages d'ORGA

- La roue dentée ⚙ en haut à droite de l'accueil → `reglages/` : place utilisée sur Supabase (base et fichiers, par app),
  compte (se déconnecter de toutes les apps), version installée et recherche de mise à jour.
- La place vient de la fonction `orga_espace()` (dans `supabase/orga.sql`) : seulement des totaux, réservée aux personnes connectées.
- Limites du plan gratuit : 500 Mo de base pour ce projet ; 1 Go de fichiers et 5 Go de trafic pour tout le compte Supabase.

## L'ampoule 💡 (toutes les apps)

- Dans chaque app et sur l'accueil, le bouton 💡 ouvre « Bugs et idées », comme dans l'app Gamins de Talus :
  choisir 🐞 Bug ou 💡 Idée, écrire le titre, « + » (détails facultatifs). Cocher = fait, la ligne quitte la liste.
- Chaque app a sa propre liste. Sur l'accueil : la liste d'ORGA (menu, liens entre apps…) et « Toutes les apps ».
- « Copier pour Claude » copie la liste en texte, à coller dans la conversation de l'app.
- **Captures d'écran** : coller (Ctrl+V), glisser ou « 📎 Joindre une capture », à l'ajout comme dans la fiche (6 au plus).
  Réduites à 1600 px (WebP), gardées sur l'appareil puis envoyées dans le dossier privé `idees` de Supabase.
  Retirer une capture ou supprimer l'idée efface aussi le fichier.
- On peut noter hors ligne : l'envoi (texte et captures) se fait dès que le réseau revient.
- Données : table `idees` (une ligne par idée, colonne `app`), dossier `idees`, même connexion que les apps.
- Pour l'ajouter à une nouvelle app : `<script src="../commun/ampoule.js" data-app="nom" data-avant="#bouton"></script>`
  (voir les explications en haut de `commun/ampoule.js`), puis ajouter son nom et son style dans `APPS` et `THEMES`.

## Bon à savoir (Établi)

- **Fiche projet commune** (14.11.2026, `commun/projets.js`) : tout est un projet, de 4 h à ∞.
  - Un projet peut être **rangé sous** un autre (deux niveaux au plus) et il est **perso ou pro** (un sous-projet suit son parent, sauf s'il dit autre chose).
  - États : **Idée** (pas décidé), **Prévu** (« Prévu à partir du » : il passe en cours tout seul ce jour-là, ou dès qu'il est placé au planning), **En cours**, **Archivé** (terminé ou abandonné, avec une ligne pour dire pourquoi). Archiver un projet archive aussi ses sous-projets.
  - Onglet Projets : filtres En cours, Non planifiés, Prévus, Idées, Archivés ; compteur ; les projets ∞ dans une rangée à part (ils ne comptent pas dans les projets en cours) ; tri « Par parent ».
  - **Projets qui dorment** : un projet en cours qui n'a pas bougé depuis 4 mois (et n'a rien de prévu au planning) apparaît en haut du Récap, avec Terminé, Abandonné, Prévu plus tard, Redevient une idée ou Il avance encore. Le champ `touche` garde la date de la dernière modification.
  - Les **tags** sont remplacés par les projets parents : l'écran « Nouvelle organisation » (onglet Projets) propose un rangement, télécharge une sauvegarde, puis enregistre (ligne `m:reprise`). Les tags restent dans les données mais ne s'affichent plus.
- **Domaines** (14.11.2026, étape 1b) : deux niveaux aux rôles nets. Un **domaine** range (nom, émoji, couleur, petites tâches, notes ; ni perso/pro, ni état, ni temps ; lignes `d:<id>`). Un **projet** prend du temps (4 h à ∞), il est perso ou pro sur lui-même (plus d'héritage) et son champ `parent` est son domaine. « Autres projets » (`d:autres`) est automatique.
  - L'écran « Passer aux domaines » (onglet Projets) transforme les projets parents en domaines, fige le perso/pro de chaque projet, garde si on veut un projet ∞ du même nom pour le temps au planning, et change les mini projets en tâches ; sauvegarde téléchargée avant, ligne `m:domaines`.
  - **Tâches** : titres de section (« + Section », ou une ligne qui commence par #) ; les tâches faites descendent à la fin de leur section.
  - **Petites tâches** (moins de 4 h, hors projet) : les tâches des domaines, réunies dans une liste (onglet Projets, En vrac, mode mini). Il n'y a plus de mini projets.

- Le petit symbole à côté du numéro de semaine indique l'état : ✓ tout est enregistré,
  ↻ envoi en cours, « hors ligne », ⚠ problème (toucher pour les détails).
- Toucher ce symbole permet aussi d'**exporter toutes tes données** dans un fichier.
- GitHub arrête les signaux de réveil après 60 jours sans aucune modification du dépôt :
  il suffit alors de relancer l'action à la main (onglet **Actions**).

## Bon à savoir (Forge)

- Le programme (blocs, séances, conseils) est dans `forge/programme.json`. Quand Claude publie une nouvelle version,
  l'app l'installe toute seule à l'ouverture (ce fichier ne passe jamais par le cache). Ton journal, tes charges
  et tes tests ne sont jamais dans ce dépôt.
- Un bloc ou une séance modifié dans l'app n'est plus écrasé par les mises à jour de Claude : la version de Claude
  attend dans **Données → Programme**, où tu choisis de la prendre ou de garder la tienne.
- **Données → Exporter** crée un fichier avec tout l'entraînement : à envoyer à Claude pour un bilan, ou à garder.
- Les données sont dans la table `carnet` et le dossier privé `carnet` de Supabase (ancien nom, inchangé).
- Les images d'exercices sont gardées sur l'appareil (cache `carnet-media`), que les mises à jour n'effacent pas.
- Les clés présentes dans le code (adresse du projet, clé « publishable ») sont faites pour être publiques.
  Ne jamais mettre ici la clé « secret / service_role » ni le mot de passe de la base.

## Bon à savoir (Marché)

- **Liste** : les articles à acheter, rangés par magasin, et dans chaque magasin par **rayon** (Fruits, Légumes,
  Produits laitiers…). « Je suis chez » ne montre que ce qu'on trouve dans ce magasin, en un seul bloc, dans
  l'ordre des rayons de ce magasin. Le champ du haut ajoute un article (dans le magasin choisi) ou en remet un connu.
- **Rayons** : un article est rangé tout seul d'après son nom (mots de chaque rayon, `RAYONS0` dans `marche/index.html`).
  Le changer de rayon dans sa fiche apprend le nom pour la suite. Onglet Magasins → Rayons : renommer, ajouter,
  supprimer, ordre par défaut ; fiche d'un magasin → « Ordre des rayons » : glisser-déposer par les trois traits (ordre propre au magasin, ou « Même ordre que <autre magasin> »), toucher le nom d'un rayon pour le renommer, et son + pour voir, modifier, retirer ou ajouter ce qui y va (mots et articles, par ordre alphabétique, communs à tous les magasins).
  Un article que le Marché ne sait pas ranger déclenche la question « Quel rayon ? » à l'ajout.
- **Cocher = acheté** : l'achat est noté tout de suite ; « Acheté aujourd'hui » jusqu'au lendemain, décocher pour annuler.
- **Basiques** : ce qu'on rachète quand c'est fini. « Fini » le remet sur la liste ; un rythme le fait revenir tout seul.
- **À mijoter** : les envies d'achat reposent (1 semaine à 3 mois), avec des options à comparer, puis « Toujours envie ? ».
- **Plusieurs magasins par article** : un ou plusieurs magasins ou types de magasin (« Supermarché (tous) »), ou n'importe où ; l'article apparaît dans la liste de chacun.
- **Magasins** : un magasin a un ou plusieurs types (Supermarché, Brico, Jardin…), dont la couleur fait sa pastille.
- Style : charte commune de Locus (`commun/lieux.css`, `data-lieu="marche"`), pictos de `commun/pictos.js`.
- Données : table `marche_rows` (magasin `m:`, type `y:`, rayon `c:` sous le genre `type`, article `a:`, envie `e:` sous le genre `article`).

## Bon à savoir (Mine)

- **Mandats = projets de l'Établi** (14.11.2026, étape 2) : après l'écran « Relier aux projets » (bandeau de l'onglet Mandats,
  ou ⚙ Gérer les activités), chaque activité est un projet pro ∞ de l'Établi et chaque mandat un projet rangé sous lui
  (champs `a.projet` et `m.projet`). Le projet garde le nom, l'état (Prospection = Idée, En cours, Terminé = Archivé) et les tâches,
  les mêmes dans les deux apps ; la Mine garde le client, les heures, les devis, les factures et l'argent.
  Un nouveau mandat crée son projet ; un projet pro rangé dans l'Établi sous une activité devient un mandat (sauf les activités
  « aperçu seulement », comme GDT). Noter des heures compte comme une activité du projet (projets qui dorment).
  Les projets sont lus et écrits par `Projets.base` (`commun/projets.js`, copie locale `locus-projets-<utilisateur>`).
- **Activité = qui paie** (14.11.2026, étape 1b) : une activité n'est plus un projet ; elle a un domaine de l'Établi par défaut
  (`a.domaine`) où vont ses nouveaux mandats. Un projet pro rangé dans ce domaine devient un mandat de l'activité (si une seule
  activité y range ses mandats). Les autres projets pro sans mandat s'affichent en haut de l'onglet Mandats : choisir l'activité,
  ou « pas un mandat » (`regl.horsMine`). Les anciens liens `a.projet` sont repris tout seuls.
- **Argent et heures d'un projet** (14.11.2026, étape 2) : dans la Banque, « + Projet » relie une opération à un projet de l'Établi (champ `projet` de l'opération, perso ou pro).
  La fiche d'un projet dans l'Établi affiche « Argent et heures », lu en ligne dans la Banque (opérations reliées, plus celles rattachées à son mandat)
  et dans la Mine (heures, facturé, encaissé) ; le dernier aperçu est gardé pour le hors ligne (`etabli-apercu-<utilisateur>`).
- **Dossiers de projet** (14.11.2026, étape 3, `commun/dossier.js`, `supabase/fichiers.sql` à lancer une fois) : les fichiers vivent sur l'ordinateur,
  dans le dossier Locus choisi dans Réglages (Vivaldi, app installée, « Autoriser à chaque visite ») : `Projets/<domaine>/<projet>/`, `À trier/`, `Archives/<année>/`.
  La fiche d'un projet : « Créer le dossier du projet », liste des fichiers (fiches de la table `fichiers`, lisibles partout), « Envoyer un fichier ».
  Sans accès au dossier (téléphone), le fichier part dans le stockage `transit` (50 Mo au plus) et descend dans le bon dossier à la prochaine ouverture
  de Locus sur l'ordinateur, puis il est effacé de Supabase. 📥 À trier (onglet Projets) : « Ranger dans… » déplace un fichier dans le dossier d'un projet.
  Archiver un projet déplace son dossier dans `Archives/<année>/`. Les fichiers ajoutés à la main dans un dossier de projet sont repris à chaque ouverture.
  - **La Mine** : marquer une facture ou un devis envoyé en range une copie (la page du document en HTML, qui s'ouvre et s'imprime comme l'aperçu)
    dans `Factures/` du dossier du projet ; « Ranger le PDF » y ajoute le PDF enregistré depuis l'aperçu.
  - **La Banque** : sur l'ordinateur, l'Établi copie les justificatifs des opérations reliées à un projet (ou rattachées à son mandat dans la Mine)
    dans `Justificatifs/` (« date tiers nom ») ; ils restent aussi dans Supabase. Copies déjà faites : `etabli-justifs-<utilisateur>`.

- **Mandats** : le travail pro rangé par activité (les « filons » : GDT, Isolation, Fertik, Parkour, Petits travaux,
  comme les sous-catégories Pro de la Banque). Un mandat = un chantier, un cours, une commande : son client, son état
  (Prospection, En cours, Terminé), ses tâches, ses heures, ses opérations de la Banque, ses devis et factures.
  En haut, « À faire » : paiements reçus à confirmer, factures en retard, heures pas encore facturées.
- **Heures** : chronomètre (▶ sur un mandat, ■ pour noter) ou saisie après coup (« 2:30 », « 2,5 », « 45 min ») ; vue par semaine.
- **Factures** et **Devis** : numéros `F-2026-001` et `D-2026-001`. « Facturer » reprend les heures pas encore facturées ;
  « + Matériel de la Banque » reprend les dépenses rattachées au mandat. Un devis accepté devient une facture en un geste.
  « Aperçu et PDF » → Imprimer → « Enregistrer en PDF » (A4, sans marges).
- **QR-facture** : bulletin suisse en bas de chaque facture (normes SIX, version 2.3, adresses structurées).
  Il faut ton nom, ton NPA et lieu, et ton IBAN (⚙ Réglages). Référence `RF…` tirée du numéro de facture
  (référence `QRR` si c'est une QR-IBAN). Une activité peut facturer sous un autre nom ou sur un autre IBAN.
- **Banque** : la Mine lit les opérations Pro de la Banque (table `cash_rows`) sans jamais les modifier.
  Rattacher une opération à un mandat compte ses dépenses dans le mandat ; un paiement reçu du même montant qu'une
  facture envoyée est proposé pour la marquer payée. « Bilan » → « Trier les opérations » range celles de l'année.
- **Contacts** : clients et fournisseurs ; leur adresse va sur les documents et dans la QR-facture.
- Données : table `mine_rows` (une ligne par activité `a:`, mandat `m:`, contact `c:`, heure `h:`, document `d:`,
  lien vers la Banque `l:`, réglages `s:reglages`, chrono en cours `s:chrono`). ⚙ Réglages → Exporter.

## Bon à savoir (Bibliothèque)

- **Étape 4 du plan (14.11.2026)** : `bibliotheque/`, table `biblio_rows` (`supabase/biblio.sql`, à lancer une fois). Une ligne de notes = `n:<id>`
  `{id, p, o, t, d, x, a, c}` : parent (ligne ou racine `vide`, `p:<projet>`, `d:<domaine>`, `j:<AAAA-Wss>`), ordre, texte, note dessous, fait, archivée le, repliée.
  `w:<semaine>` = bilan de la semaine `{calme, energie, prod}` sur 10 (avant le 15.11 : une seule note `n`) ; `s:reprise` = reprise faite ;
  `s:push-<appareil>` = abonnement aux notifications d'un appareil, avec ses clés VAPID.
- **Vide-tête** : une seule boîte d'entrée. On y écrit depuis la Bibliothèque, le champ de l'accueil de Locus (`bibliotheque/?note=…`) et le vrac de l'Établi
  (file d'attente `etabli-vide-<utilisateur>`, envoyée dans `biblio_rows`). « → » range une idée dans un projet, un domaine ou le journal de la semaine.
- **Notes masquées dans la base** (26.11, « rideau », choix de Nicolas) : le texte des lignes des Notes (racines `arbre`, `d:`, `p:`) est
  chiffré (AES-GCM, champ `z`) avant de partir ; vide-tête, tâches et journal restent en clair. Une clé par compte, créée toute seule et rangée
  dans `s:chiffre` `{v:2, k}` : connecté = notes ouvertes, rien à retenir, le mot de passe n'y joue aucun rôle. Ce n'est pas un coffre (la clé
  est dans la base). Par défaut pour tout le monde ; `s:chiffre.off` = plus de chiffrement. La recherche de l'en-tête et « Ranger » de l'accueil
  lisent la copie locale (`biblio-cache-<uid>`).
- **Dossiers** : « Modifier le dossier » (nom, couleur) depuis Post-its et Liste ; un domaine se modifie dans l'Établi.
- **Retours de Chloé (02.12)** : Mon Locus › Notes « Seulement mes notes » (`profil.notes = 'autres'`, par défaut en Neutre : ni domaines
  comme dossiers, ni ligne « Domaines », ni projets dans « Ranger ») ; corbeille à deux touchers (« Supprimer ? ») sur une note ouverte et
  sur chaque ligne de la vue Liste ; « Ranger » du vide-tête propose les dossiers et les notes déjà écrites (l'idée part en bas de la note) ;
  le vide-tête se valide par ↵.
- **Lignes pas encore envoyées** (29.11) : la Bibliothèque envoie 0,9 s après la frappe et garde sur l'appareil ce qui n'est pas parti
  (`dirty` de `biblio-cache-<uid>`). Envoi immédiat en quittant la page (`pagehide`, page cachée). Dans la fiche de l'Établi, le cadre
  dit ce qui attend (message `biblioAttente`) et l'Établi le garde caché jusqu'à l'envoi (`nbJeter`, 30 s au plus). Sur toute autre page,
  `commun/cadre.js` ouvre une Bibliothèque cachée (`?envoi=1`) s'il reste des lignes, qui répond `biblioEnvoye`. Sous les notes intégrées,
  une ligne dit ce qui n'est pas parti (hors ligne, clé des notes manquante, erreur). La lecture reprend 2 minutes avant la dernière.
- **Trois vues des Notes** (26.11) : Post-its (toutes les notes mélangées, filtres par dossier, la dernière modifiée en haut), Liste
  (dossiers puis notes, comme Notes sur iPhone) et Arbre (Workflowy), sur les mêmes lignes. Dossier = ligne de premier niveau marquée `dos`
  ou domaine de l'Établi (sa couleur) ; note = ligne d'un dossier (texte = titre, contenu = corps) ; dossier automatique « Notes » pour les
  lignes de premier niveau qui ne sont pas des dossiers. Date de modification `m` sur chaque ligne. Vue gardée sur l'appareil (`biblio-vue`).
- Onglets : Notes, Vide-tête (20.12 : plus de Journal ni de rappel du dimanche ; les lignes `j:<semaine>` et `w:<semaine>` restent, lues et écrites par l'accueil et `locus_lundi`).
- **Notes** (15.11, ex-onglet Projets) : une page libre façon Workflowy (racine `arbre`), avec en tête la ligne « Domaines » (repliable) : chaque domaine
  de l'Établi y a sa page, avec ses notes à lui et la liste de ses projets. **Les notes d'un projet** (racine `p:<id>`, toujours dans `biblio_rows`) **ne
  s'affichent que dans l'Établi** : modifiables directement dans la fiche, qui contient `bibliotheque/?seul=p:<id>&dans=fiche` (mode « seul » :
  juste l'éditeur, fond transparent, hauteur envoyée à l'Établi par le message `biblioH` ; le cadre est gardé d'un rendu à l'autre avec `moveBefore`).
  « Plein écran » ouvre `?seul=p:<id>` en grand. Un projet touché dans la Bibliothèque ouvre `../etabli/#p:<id>` (l'Établi ouvre alors sa fiche). « Notes dans la
  Bibliothèque » d'un domaine ouvre `bibliotheque/#d:<id>`. « → » range toujours une idée dans un projet, un domaine ou Notes.
- **Éditeur** : Entrée (nouvelle ligne, coupe au curseur), Tab / Maj+Tab (emboîter), Maj+Entrée (note sous la ligne), Ctrl+Entrée (fait),
  Alt+↑/↓ (déplacer), Ctrl+↑/↓ (plier), Entrée sur une ligne vide et emboîtée (recule d'un cran), Retour arrière sur une ligne vide (la supprime) ;
  clic sur la puce = plier, double-clic = zoomer ; barre d'outils pendant l'écriture (📷 ⇤ ⇥ ↑ ↓ ✓ 📝 🗄 ×), posée sur le clavier par `commun/outils.js`
  (voir plus bas) ; plusieurs lignes à la fois à la souris (glisser, Maj+clic, Ctrl+clic). Les liens d'une ligne s'affichent à droite, cliquables. Coller plusieurs lignes = une ligne chacune.
- **Chercher** : dans l'en-tête commun (`commun/chercher.js`).
- **Photos dans les notes** (20.12, `supabase/photos.sql` à lancer une fois) : bouton 📷 de la barre, ou coller une image. Réduite à 1600 px (WebP),
  gardée d'abord sur l'appareil, puis envoyée masquée (AES-GCM) dans le dossier privé `biblio-photos` : `<utilisateur>/<id>.bin`, ou `<utilisateur>/c/<id>.bin`
  pour une note de TMNOÜS (clé commune, lisible par les deux ; re-masquée quand la note entre dans TMNOÜS ou en sort). Effacée 10 min après sa ligne.
- **Barre d'outils au-dessus du clavier** (`commun/outils.js`, 20.12) : la barre est déplacée dans la page la plus haute de même origine (l'accueil ouvre
  les apps dans un cadre, l'Établi met les notes d'un projet dans un cadre : ces cadres ne voient pas le clavier) et posée sur le bord haut du clavier
  (`visualViewport`) ; elle garde la place en bas de la page et remonte le champ en cours. Mode d'emploi en tête du fichier. Test : `tests/outils/t.py`.
- **Annuler / refaire** (16.11) : Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y, et le bouton ↶ de l'en-tête (`commun/cadre.js`). Chaque changement de `n:` ou `w:` garde l'état d'avant
  (`HIST` ; changements rapprochés sur une même ligne = un seul pas).
- **Émoji en début de ligne** (16.11) : bouton 🙂 de la barre d'outils, sur l'ordinateur (le téléphone a son clavier) : tous les émojis
  par catégories officielles, avec une recherche en français (`commun/emojis.js`, chargé à la première ouverture).
- **Bloc du lundi** : « Objectif principal : », « Objectif secondaire : », « Conseil : », sans émojis (16.11 ; les lignes déjà collées sont corrigées).
- **Pas de + flottant** (15.11) : le vide-tête a son champ, l'accueil aussi.
- **L'adresse ne change pas** en changeant d'onglet ou de page (15.11) : sur Vivaldi Android, chaque changement d'adresse faisait perdre la couleur
  de la barre d'état. Le `#…` (`#vide`, `#p:<id>`, `#d:<id>`) n'est lu qu'à l'ouverture.
- **Reprise** (bandeau du vide-tête) : copie les feuilles de notes de l'Établi (projets et domaines, gardées aussi dans l'Établi) et déménage son « En vrac ».

## Le pont du lundi (étape 5, 14.11.2026)

- **Récap de l'Établi** : en plus des projets, il ajoute (lu en ligne) les heures pro des 7 derniers jours (Mine), le vide-tête et le journal de la semaine passée
  (Bibliothèque) et les échéances des 3 semaines. « Copier le texte » pour le coller dans la séance.
- **Lien privé** (`supabase/lundi.sql`, à lancer une fois) : Récap › « Lien pour la séance du lundi » crée une clé (Supabase ne garde que son empreinte, table
  `locus_cles`) ; la fonction `locus_lundi(cle)` renvoie en lecture seule projets ouverts, domaines, heures, factures ouvertes, vide-tête et journal.
  La tâche planifiée la lit avec `curl` (le domaine du Supabase de Locus doit être autorisé). Créer un nouveau lien invalide l'ancien.
- **Retour de la séance** : les objectifs se collent sur l'accueil (le bloc de Claude se répartit dans les champs) ; ils restent rangés dans les lignes
  `j:<semaine>` de `biblio_rows` (l'onglet Journal de la Bibliothèque est retiré depuis le 20.12).
- **Heures de GDT dans la Mine** (lecture seule) : onglet Heures, lues dans l'app GDT avec la connexion GDT de la Banque (Réglages › GDT, même navigateur) ;
  un résumé par semaine (`regl.gdtHeures`) est repris par `locus_lundi` (`heures_gdt_par_semaine`).

## Design commun (15.11.2026)

La charte est dans `commun/CHARTE.md`. Toutes les apps prennent les polices et les formes de la Forge, et des pictos au trait. Chacune garde son ambiance de couleurs : c'est un lieu.
- `commun/lieux.css` : une page l'adopte avec `<html data-lieu="…">` et ce fichier. Il fournit les jetons `--page`, `--surface`, `--ink`, `--accent`, `--on-acc`… et habille l'en-tête commun.
- `commun/pictos.js` : `Pictos.svg('mine')` et `Pictos.plaque('mine')`.
- Logos des apps : leur picto sur la couleur d'accent du lieu (`*/icons/`, avec `logo.svg`).
- Fait : l'accueil Locus. Les autres apps suivront une par une.
