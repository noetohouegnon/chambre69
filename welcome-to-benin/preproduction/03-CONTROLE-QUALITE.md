# Contrôle qualité — livraison du 1er décembre 2026

## Décisions prises (feu vert du client, sans réponse point par point)
| Question | Décision |
|---|---|
| Durée | Script resserré (131 mots au lieu de 184) : voix 64,4 s, film **75,0 s** |
| « Gratuit » | « gratuitement » dit à la voix ; **« OFFRE DE LANCEMENT »** affiché à l'écran (le site précise « 0 FCFA pendant la phase de lancement ») |
| Logo | Logo doré de la plateforme uniquement. Le logo multicolore « Un monde de splendeurs » n'est **pas** utilisé (accord requis) |
| Images du Bénin | Photos et vidéo hero du site officiel (Ganvié, Grand-Popo, Bouche du Roy, Ouidah, Cotonou, Abomey, Atacora) |
| Freepik / Pexels / Pixabay | **Non utilisés** : accès impossible depuis l'environnement (403 / hôtes bloqués) |
| Musique | **Originale, synthétisée par code** (aucun générateur musical disponible) |
| Voix | ElevenLabs, voix « Nafi ». Règle de prononciation : partout où le nom de marque apparaît (« Welcome to benin », y compris dans l'adresse dite à voix haute), on dit « Welcome to **Bénine** » ; le pays reste « Bénin ». L'écran garde l'orthographe « Welcome to benin » / `welcometobenin.com`. Montage vocal : prise n° 2 (nom de marque en « Bénine ») + phrase de l'adresse régénérée à part et insérée à la frontière entre deux phrases (fondu de 15 ms), puis accélération de 2 % pour garder le calage. Crédits consommés : 972 + 974 + 987 (prise écartée : « Bénine » mis aussi sur le pays) + 68. Anciennes prises conservées dans `public/assets/voiceover/` |
| Textes à l'écran (9:16) | Descendus dans la moitié basse. Les bulles « Badge Vérifié » et « Contact direct » sont placées sous le téléphone et ne recouvrent plus aucun texte des captures |

## Mesures effectuées sur les fichiers finaux
| Contrôle | Vertical | Horizontal |
|---|---|---|
| Résolution / format | 1080×1920, H.264 High, yuv420p BT.709 | 1920×1080, idem |
| Fréquence / durée | 30 fps, 75,000 s | 30 fps, 75,000 s |
| Audio | AAC-LC 48 kHz stéréo | idem |
| Sonie intégrée | −16,0 LUFS | −16,0 LUFS |
| Crête vraie | −1,5 dBFS | −1,5 dBFS |
| Poids | ≈ 73 Mo | ≈ 69 Mo |
| Synchronisation voix | début à 2,04 s (cible 2,0 s), vérifié par corrélation | idem |
| Image | contrôlée seconde par seconde (planches de contact), textes lisibles, pas de trou | idem |
| Orthographe « Welcome to benin » | conforme (à l'écran et dans le SRT) | conforme |
| Prévisualisation navigateur | testée (lecture, pause, début, progression, scènes, format) | — |

## Révision 4 (2 décembre 2026) — retours du client
| Retour | Traitement |
|---|---|
| Début avec la vidéo des arbres | Retirée. Ouverture : Ganvié (photo), puis aérien de la Bouche du Roy en bande nette, puis coucher de soleil de Grand-Popo |
| La capture « Transport » est gênée | Nouvelle capture propre de la page Transport (fiche MojoCars entière, badges visibles). Plus aucune bulle ni texte par-dessus les écrans de téléphone |
| Dernière page trop chargée | Écran final réduit à : logo, **une seule ligne de texte à la fois**, adresse. Suppression de « WELCOME TO BENIN », des filets et de la double signature |
| Ce qui est dit = ce qui est affiché | Chaque texte à l'écran est calé mot à mot sur la voix (`SyncTitle`, repères dans `src/config/cues.json`). Les mentions non dites (« Contact direct sans commission », « Un monde de splendeurs » en ouverture, etc.) sont supprimées. Les 5 catégories affichées sont exactement celles prononcées |
| Vidéo trop longue | **75 s → 61,5 s** : phrases « Derrière chaque voyage, il y a une expérience » et « Mais pour être découvert, encore faut-il être visible » retirées, pauses resserrées, voix accélérée de 5 %, écran final de 3 s |
| Qualité HD, vidéos libres de droits (Freepik…) | **Non réalisé.** Pexels/Pixabay/Freepik ne sont pas accessibles sans clé API ; la clé Pexels a été refusée dans le formulaire. Wikimedia Commons : photos libres trouvées mais peu cinématographiques, non retenues. Les images larges sont montrées en bande nette (non agrandies) pour préserver la définition. Pour passer à de vraies vidéos HD : fournir une clé Pexels (gratuite) ou des clips |

Contrôles : 61,53 s, 30 fps, yuv420p BT.709, AAC 48 kHz, −16,0 LUFS, crête −1,5 dBFS, voix à 1,04 s (corrélation).

## Révision 5 (2 décembre 2026) — vidéos HD Freepik
- Connecteur Magnific (Freepik) branché : recherche et téléchargement de vidéos **« free »** (non premium, sans IA), 7 clips 4K retenus sur 26 candidats, recadrés en 1080×1920 et 1920×1080 (netteté préservée : recadrage depuis le 4K).
- Intégrés : réceptionniste (« Un hôtel qui accueille »), cuisinier (« Un restaurant… »), mains du chauffeur (« Un chauffeur… »), voyageuse au téléphone (fond de « Et si votre établissement… »), deux portraits de professionnelles pour le montage « mérite d'être découvert ».
- **Licence à vérifier** : les ressources Freepik « free » imposent en général la mention de Freepik / de l'auteur (dans la description de la publication). Détail dans `public/assets/INVENTAIRE.md`.
- Ces clips illustrent des métiers de façon générique : ils ne sont pas présentés comme situés au Bénin ni comme des partenaires. Les lieux du Bénin restent les photos du site officiel.

## Révision 6 (2 décembre 2026)
- **Images en vertical** : dans la version 9:16, toutes les images occupent tout l'écran en format portrait (plus de bandes ni de fonds floutés). Les photos larges sont remplacées par des photos portrait du site : danseurs de Gani (ouverture), Temple des Pythons de Ouidah (« Un guide… »), procession Vodun et potier d'Adjarra (montage). La version 16:9 garde ses images larges.
- **Fin du film** : « Bienvenue au Bénin. Un monde de splendeurs. » est supprimé, **dans la voix et à l'écran**. La voix s'arrête sur « L'annuaire qui fait la différence ». Le film passe à **60,1 s**.
- **Écran final** : logo, slogan, adresse, puis les comptes réels relevés dans le pied de page du site : Instagram **@welcome.tobenin** et page Facebook **Welcome to Benin** (le site cite aussi un compte Instagram en anglais, @welcometobenin.en, non affiché).
- Contrôles : 60,13 s, 30 fps, yuv420p, −16,0 LUFS, crête −1,5 dBFS, voix à 1,04 s.

## Version « court métrage publicitaire » (style B, 2 décembre 2026)
Même voix, même texte, même musique ; autre réalisation (compositions `FILM-Vertical` et `FILM-Horizontal`, fichier `src/film/Film.tsx`).
- **Direction** : format cinéma (bandes noires, fenêtre 4:5 en vertical, 2,35:1 en horizontal), **sous-titres dans les bandes calés mot à mot sur la voix**, étalonnage ombres froides / lumières chaudes, éclats de lumière dorée aux coupes, grain de film, mots-clés plein cadre pour les catégories et les publics, petit logo dans la bande haute.
- **Récit** : le couple de voyageurs cherche, les professionnelles sourient à la caméra, puis la plateforme est révélée avec de vraies captures du site ; fin sobre (logo, slogan, adresse, comptes).
- **Images** : vraies vidéos Freepik « free » (réceptionniste, cuisinier, chauffeur, couple de voyageurs, portraits) et photos authentiques du site pour les lieux du Bénin. En 16:9, les photos portrait sont remplacées par des plans larges.
- **Limite rencontrée** : le compte Magnific gratuit a atteint sa limite de téléchargements après 10 clips ; 4 clips prévus (tailleur fier de sa boutique, artisans, couple qui cuisine, homme d'affaires) n'ont pas pu être récupérés.
- Contrôles : 60,13 s, 30 fps, yuv420p, −16,0 LUFS, crête −1,5 dBFS ; vertical 91 Mo, horizontal 52 Mo.

## Révision 7 — mockups téléphone refaits (2 décembre 2026)
Problèmes corrigés : îlot qui recouvrait l'en-tête du site, captures rognées et zoomées, textes de page qui débordaient de l'écran, pastille « Offre de lancement » collée au téléphone, inclinaison qui déformait l'écran.
- **Nouveau composant `ScrollPhone`** (`src/components/ScrollPhone.tsx`) : écran logique 390×844 ; barre d'état (9:41, signal, Wi-Fi, batterie) et îlot dans une zone sûre de 50 px ; **en-tête réel du site fixe** sous la barre ; **pages entières** du site (captures sans bandeau cookies ni bouton flottant) qui **défilent** comme sur un vrai téléphone ; aucun zoom, aucune inclinaison ; fondu et indicateur d'accueil en bas.
- **Mise en page calculée** : dimensions du téléphone dérivées de la largeur d'écran (`phoneBox`), pastilles placées sous le téléphone (vertical) ou à sa gauche (horizontal), jamais en recouvrement.
- **Défilements vérifiés** (`SCROLL`) : accueil → « Un pays, trois portes d'entrée » ; tarifs → bloc « 0 FCFA » puis liste « Ce que votre fiche inclut » ; transport → fiche MojoCars entière (sans la photo de la fiche suivante).
- Appliqué aux **quatre** exports (film principal et court métrage, vertical et horizontal).

## Ce que je n'ai PAS pu vérifier
- **L'écoute.** Je ne peux pas entendre l'audio, donc la prononciation « Bénine » n'est pas vérifiée à l'oreille (la transcription automatique rend bien « Bénine »). La musique et l'équilibre voix/musique (≈ 11 dB d'écart calculé) sont mesurés, pas écoutés. À écouter avant diffusion.
- **La lecture sur de vrais smartphones** et les réglages propres à Instagram / TikTok / Facebook.
- **Le fonctionnement du CTA** : l'URL `welcometobenin.com` répond, mais la page `/fr/espace-professionnel/inscription` n'a pas été lue et aucun compte n'a été créé.
- **Les droits** des photos, de la vidéo hero et des fiches (MojoCars, Wonder Tours) affichées.

## Écarts avec le brief (à connaître)
1. **Pas de portraits de professionnels** (hôtelier, restaurateur, guide, chauffeur, personne fière de son activité) : aucune source de stock accessible. Les scènes 2 et 5 illustrent les métiers avec des images de lieux et de produits du site. Pour les remplacer par de vrais portraits, déposer les clips fournis et les déclarer dans `src/config/assets.ts`.
2. **Pas de plan « salle de sport / bien-être »** ni de réceptionniste.
3. **Scène 3** : le « voyageur au téléphone » est remplacé par une interface de recherche générique (sans marque), car aucun plan de voyageur n'était disponible.
4. **CTA** : le parcours réel du site est affiché (« Espace professionnel → Référencer mon établissement gratuitement »), et non « Espace professionnel → Référencer mon établissement » seul.
5. Les captures montrent des fiches réelles (MojoCars, Wonder Tours and Services) : confirmer leur accord.
6. Remotion demande une licence commerciale pour certaines entreprises (voir https://www.remotion.pro).
