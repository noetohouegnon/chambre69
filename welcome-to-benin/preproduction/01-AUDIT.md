# Welcome to benin : Étape 1, Audit (1er décembre 2026)

## 1. Environnement de production
| Élément | État |
|---|---|
| Dépôt `chambre69` | Contient un **autre projet** (boutique « Room69 », lingerie). Aucun fichier du film. Le projet est isolé dans `welcome-to-benin/` (non commité). |
| Node 22 / npm 10 / FFmpeg 6.1 | OK. Remotion et React à installer (étape 4). |
| Machine | 4 CPU, 15 Go RAM, 60 Go libres : suffisant pour un rendu 1080×1920 / 1920×1080, 30 fps (plusieurs minutes par export). |
| Chromium / Playwright | Pré-installé : sert aux captures d'écran du vrai site et au rendu Remotion. |
| Polices | Inter est installée localement. Petrona et Sora (celles du site) sont à récupérer via Google Fonts (à vérifier). |
| ElevenLabs | Connecteur **restreint** : voix et synthèse oui, **musique, image et vidéo non**. |

## 2. Site officiel (welcometobenin.com), constats vérifiés
- **Deux logos** coexistent :
  - En-tête : `/images/hero/wtb_weblogo.png` (2571×845). C'est un « W » en ruban doré avec un serpent, puis « benin.com », en or ≈ `#B19760`. C'est **le logo de la plateforme**.
  - Pied de page : `/images/hero/FR_BENIN_Logo_AvecIllu_RVB.png` (4040×2298). C'est « Bénin, Un Monde de Splendeurs », multicolore. Il ressemble à la marque nationale de destination, **à ne pas utiliser sans accord**.
  - Les deux fichiers sont dans `public/assets/logos/`.
- **Couleurs du site** : or `#B19760`, fond nuit `#09111a` / `#0f172a`, gris `#101828`, accents `#c20039` et `#b75000`. L'or du site est plus sourd que la proposition du brief (`#C49A45`). **Je propose de caler la palette sur le site** : or `#B19760`, avec `#C49A45` en reflet lumineux seulement.
- **Typographies** : Petrona (serif éditorial) et Sora (sans-serif). Elles correspondent au brief (serif pour les accroches, sans-serif pour le reste).
- **Accueil** : titre « Bienvenue au Bénin. » ; trois portes (Tourisme / Événements / Affaires) ; les 8 catégories et les 11 villes sont conformes au brief.
- **Hero** : une vidéo existe (affiche `/video/hero/hero-benin-wtb-poster.webp`), mais l'URL de la vidéo n'est pas encore trouvée.
- **Photos du site** : une cinquantaine d'images sont accessibles en HTTP 200 sous `/images/photo/` (Cotonou corniche, Ouidah, Abomey, Vodun Days, piscine, etc.). **Leur origine et leurs droits sont inconnus** : à faire confirmer par vous.

## 3. Points qui contredisent ou nuancent le brief
1. **Gratuité** : la page Tarifs affiche « 0 FCFA pendant toute la phase de lancement ». Des options payantes sont prévues ensuite, et la fiche de base resterait gratuite (FAQ). Durée de la phase non précisée. « Entièrement gratuit » est donc **risqué**.
   *Proposition : « gratuitement » dans le film, avec la mention « Offre de lancement » à l'écran.*
2. **Parcours CTA** : « Espace professionnel → Référencer mon établissement » n'existe pas tel quel. Réel : en-tête « Espace professionnel » (mène à Tarifs), puis bouton « **Référencer mon établissement gratuitement** » (vers `/fr/espace-professionnel/inscription`). Le lien « Référencer mon établissement » est dans le pied de page.
   *Écran final proposé : `welcometobenin.com` + « Espace professionnel → Référencer mon établissement gratuitement ».*
3. **Contact direct** : confirmé sur **une seule** fiche (MojoCars : WhatsApp + appel, libellé « Contact direct sans commission »). Je ne montrerai que des écrans réels.
4. **Fiches réelles très peu nombreuses** : MojoCars (Cotonou), Wonder Tours and Services (Ouidah), Bio Bangana Marouf, Villa st André (Grand-Popo). La fiche « Votre Établissement au Bénin » est un exemple de démo, **à ne pas présenter comme réelle**. Si je montre des fiches de partenaires, il faut leur accord.
5. **Slogan** « L'annuaire qui fait la différence » : absent du site lu. Je le garde car il figure dans votre brief. Je confirmerai avec vous qu'il est validé.
6. **Vérification** : le badge « Vérifié » suit un contrôle par téléphone ou sur place. La phrase « fiches vérifiées avant publication » est à confirmer, car le site parle d'un badge, pas forcément d'une validation avant mise en ligne.

## 4. Narration : durée
Le script fait **184 mots**. À un rythme cinématographique posé (≈ 2,2 mots/s avec respirations), il dure **≈ 85 à 90 s**, au-dessus des 75 s visées. Deux options :
- **A (recommandée)** : couper ≈ 25 mots (par exemple « Un pays aux mille découvertes… », la liste « Hébergement, transport… »). Cible 72 à 75 s.
- B : accepter ≈ 85 s.

**Voix** : le compte ElevenLabs contient « **Nafi** » (femme béninoise ≈ 30 ans, narratrice publicitaire premium, français) et « Afi ». Le brief demande une voix plus mûre, grave à médium-grave. Je propose de tester Nafi, puis de concevoir une voix plus mature via `design_voice`, et de comparer. Chaque génération consomme des crédits : je ne lancerai rien sans votre accord.

## 5. Éléments manquants
| Besoin | Statut |
|---|---|
| Accès **Freepik** (compte, licence, téléchargement sans filigrane) | Non vérifié. Probablement bloqué : je ne peux pas télécharger sans connexion. **À fournir par vous** (dossier de clips), ou je me limite à Pexels / Pixabay. |
| **Pexels / Pixabay** (clé API ou téléchargement) | À tester. |
| **Vidéos authentiques du Bénin** (Ganvié aérien, Grand-Popo, Ouidah) | Rares en stock libre. **À sourcer : vos propres images, vidéo du hero du site, office du tourisme.** |
| **Musique** | Aucun générateur disponible. Il faut une musique sous licence commerciale (Pixabay Music, ou fichier fourni). |
| **Droits** sur logos, marque « Un Monde de Splendeurs » et photos du site | À confirmer. |
| Polices Petrona / Sora | À récupérer. |
