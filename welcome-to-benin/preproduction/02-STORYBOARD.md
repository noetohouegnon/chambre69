# Étape 2 : Préproduction — Storyboard et liste de plans

Titre de campagne : « Le Bénin a tant à offrir. Faites partie de ceux qui le font découvrir. »
Format maître : 9:16 (1080×1920), 30 fps, ≈ 75 s (2 250 images). Le 16:9 est **recomposé** (voir fin du document).

## Direction artistique (proposée)
- **Palette** : noir `#171411`, brun `#38271F`, crème `#F5F0E6`, or `#B19760` (couleur du logo du site) avec reflet `#C49A45`.
- **Typo** : Petrona (accroches, capitales espacées), Sora (textes secondaires). Marges de sécurité mobile ≥ 120 px haut/bas (interfaces Instagram/TikTok).
- **Étalonnage** : tons chauds, noirs légèrement relevés, grain fin 8 %, vignettage doux. Un seul LUT pour tous les plans.
- **Mouvement** : push-in lents (100 → 112 %), parallaxe sur photos, ralentis ×0.8. Transitions : fondu enchaîné, « match cut » par masque doré. Aucune transition « PowerPoint ».
- **Logo** : logo doré du site en dévoilement par trait (le ruban du « W » se dessine). Le logo multicolore « Un Monde de Splendeurs » n'apparaît **que si l'accord est obtenu**.

## Découpage (durées cibles)

| # | Temps | Plans | Texte à l'écran | Voix | Musique / son |
|---|---|---|---|---|---|
| **1** | 0–9 s | Ganvié aérien à l'aube → Grand-Popo → Ouidah → scène de vie | « LE BÉNIN… » puis « Un monde de splendeurs. » | « Le Bénin… Une terre de richesses… » | Piano seul, nappes de cordes, vent, lagune. Montée |
| **2** | 9–23 s | Réception ; chef ; chauffeur ; guide sur site historique ; activité ; salle de sport / spa | « Des talents. » « Des services. » « Des expériences. » « Des femmes et des hommes qui font découvrir le Bénin. » | « Derrière chaque voyage… souvenir inoubliable. » | Percussions légères en entrée |
| **3** | 23–32 s | Voyageur avec smartphone (hébergement, restaurant, transport, activité) ; écran qui s'éteint | « Mais pour être découvert, encore faut-il être visible. » puis « Et si votre établissement pouvait être plus facilement découvert ? » | « Mais pour être découvert… » | Suspension, creux musical |
| **4** | 32–53 s | Logo ; **vrais écrans du site** dans un smartphone : accueil, 8 catégories, fiches réelles, bouton WhatsApp | « Découvrez Welcome to benin. » « Le magazine-pays et l'annuaire marchand du Bénin. » « Votre activité peut être référencée gratuitement. » « Visibilité : voyageurs, diaspora, investisseurs. » | « Découvrez Welcome to benin… Votre activité a sa place… » | Rythme plus dynamique, percussions, whooshes discrets |
| **5** | 53–75 s | Hôtelier, restaurateur, guide, chauffeur, portrait fier ; montée ; carton CTA | « Votre établissement mérite d'être découvert. » « FAITES-VOUS RÉFÉRENCER GRATUITEMENT. » `welcometobenin.com` ; écran final | « Rejoignez l'annuaire… Bienvenue au Bénin. Un monde de splendeurs. » | Apogée orchestrale, résolution émotionnelle, fin nette |

**Écran final : ≥ 5 s** (de 70 à 75 s ou davantage si on étire à 80 s). Il porte le logo, l'URL en grand, la signature.

## Contrainte de durée
Avec le script actuel (184 mots), il faut soit couper ~25 mots, soit passer à 80–85 s. À trancher (voir l'audit).

## Liste des ressources

### A. Site officiel (HTTP 200 vérifié)
- Logo web (or) ; images : `hebergement-sunset-pool.jpg`, `vodun-days-site-aerial.jpg`, `vodun-days-dancers-white.jpg`, `cotonou-corniche.jpeg`, `ouidah-temple-pythons-facade.jpg`, `goho-refine.jpeg` (Abomey), `tarifs-hero-poolside-welcome.jpg`, `novotel-cotonou-accommodation.jpg`, `grilled-meat-street-food.jpg`, `cars-lineup-cotonou.jpg`.
- **Captures d'écran réelles** (Playwright, mobile 390 px à ×3) : accueil, recherche rapide (8 catégories, 11 villes), fiche MojoCars, page hébergements, page « Référencer mon établissement ». Aucune fausse fonction.
- Droits des photos : **à confirmer**.

### B. À sourcer (Freepik / Pexels / Pixabay / vos fichiers)
| Plan | Besoin | Statut d'authenticité |
|---|---|---|
| 1 | Ganvié aérien | **Bénin authentique obligatoire.** Pas de substitut. |
| 1 | Grand-Popo, plage | Authentique obligatoire |
| 1 | Ouidah (Route des Esclaves, Porte du Non-Retour) | Authentique obligatoire |
| 2 | Réceptionniste, chef, chauffeur, guide, sport/bien-être | Générique africain autorisé, **jamais présenté comme partenaire** |
| 3 | Voyageur au smartphone | Générique |
| 5 | Hôtelier, restaurateur, guide, chauffeur, portrait | Générique |

Chaque fichier ajouté est inscrit dans `public/assets/INVENTAIRE.md` (source, URL, licence, date, auteur, usage commercial O/N). Aucune ressource filigranée.

## Format horizontal (16:9)
Recomposition réelle, pas un recadrage : photos en plein cadre avec cadrage 16:9 propre, texte à gauche / visuel à droite sur la scène 4 (smartphone + 3 cartes de catégories), écran final centré avec logo à gauche et URL à droite. Mêmes voix, musique et timing.

## Proposition pour l'étape 3 (validation visuelle)
Avant tout export final, je produirai en Remotion **3 scènes témoin** (ouverture avec texte, scène smartphone avec vraies captures, écran final) avec images du site en attente de stock, sans voix finale. À valider avant production complète.

## Décisions attendues de vous
1. Longueur : couper le script (≈ 75 s) ou accepter ≈ 85 s ?
2. « Gratuit » : formulation « gratuitement » + mention « offre de lancement » acceptée ?
3. Logo multicolore « Un Monde de Splendeurs » : utilisable, oui ou non ?
4. Images authentiques du Bénin (Ganvié, Grand-Popo, Ouidah) : pouvez-vous fournir des vidéos, ou autoriser l'usage des photos du site ?
5. Freepik : pouvez-vous fournir les clips téléchargés avec leur licence ?
6. Musique : un fichier sous licence, ou je pars sur Pixabay Music ?
7. Voix : test de « Nafi » et d'une voix conçue plus mature, ok (crédits ElevenLabs) ?
