# Gérer le site Chambre 69 soi-même

L'espace d'administration permet, sans compétence technique :

- d'**ajouter une pièce** (photos, nom, maison, catégorie, prix, tailles…) ;
- de **retirer une pièce** du site (temporairement ou définitivement) ;
- d'**ajouter, retirer ou réordonner des photos** d'une pièce ;
- de modifier les **boutiques** (adresse, horaires), le **contact**, les **témoignages** et les chiffres des réseaux.

Chaque enregistrement met le site à jour **automatiquement, en une à deux minutes**.

Adresse : **https://VOTRE-SITE/admin** (par exemple `https://chambre69.sn/admin` une fois le domaine branché).

---

## 1. Mise en place (une seule fois, environ 5 minutes)

La gérante n'a **pas besoin de compte GitHub**. Le responsable technique crée une clé d'accès limitée à ce seul site et la saisit sur l'appareil de la gérante.

### Pour le responsable technique
1. Ouvrez https://github.com/settings/personal-access-tokens/new et remplissez :
   - **Token name** : `chambre69-admin`
   - **Expiration** : 1 an (notez la date de renouvellement dans votre agenda)
   - **Repository access** : *Only select repositories* → `chambre69`
   - **Repository permissions** → **Contents : Read and write**
2. Cliquez **Generate token** et copiez la clé (`github_pat_…`). Elle ne sera plus affichée.
3. Sur l'appareil de la gérante, ouvrez **https://VOTRE-SITE/admin** → **« Sign In Using Access Token »** → collez la clé → validez.
   L'appareil s'en souvient ensuite : la gérante ouvre `/admin` et c'est connecté.

> **Cette clé donne le droit de modifier le site : ne l'envoyez jamais par message.**
> Si elle est perdue ou volée, supprimez-la sur https://github.com/settings/personal-access-tokens et créez-en une autre.
> Quand elle expire, l'administration redemande une connexion : refaites les étapes 1 à 3.
> Les modifications apparaissent dans l'historique GitHub au nom du compte qui a créé la clé.
> Si GitHub refuse ce type de clé, utilisez une clé classique : https://github.com/settings/tokens/new, case `repo` cochée.

---

## 2. Au quotidien

### Ajouter une pièce
1. **Produits** → **Nouveau**.
2. **Photos** → **Ajouter** → choisissez une ou plusieurs photos (directement depuis le téléphone,
   y compris les photos d'iPhone). Elles sont allégées automatiquement.
   La **première photo** est celle qui s'affiche dans la boutique : glissez-déposez pour changer l'ordre.
3. Remplissez au minimum : **Nom de la pièce**, **Maison**, **Catégorie**.
4. Facultatif : prix, description, tailles, couleur…
   (sans prix, le site affiche « Prix communiqué par votre conseillère » ;
   sans description, un texte adapté à la catégorie est affiché).
5. **Enregistrer**. La pièce apparaît sur le site une à deux minutes plus tard.

### Retirer une pièce
- **Temporairement** (rupture, fin de saison) : ouvrez la pièce, cochez **« Masquer du site »**, enregistrez.
  Pour la remettre, décochez.
- **Définitivement** : ouvrez la pièce → menu **⋮** → **Supprimer**.

### Ajouter ou retirer une photo d'une pièce existante
Ouvrez la pièce → **Photos** :
- **Ajouter** pour une nouvelle photo ;
- l'icône **corbeille** à côté d'une photo pour la retirer ;
- glissez-déposez pour changer l'ordre.
Puis **Enregistrer**.

### Une taille en rupture
Ouvrez la pièce → **Tailles en rupture** → ajoutez la taille (ex. `95G` ou `L`) → **Enregistrer**.
Elle apparaît barrée sur la fiche, avec un bouton « Prévenez-moi de son retour ».

### Boutiques, horaires, contact, témoignages
**Réglages du site** → **Boutiques, contact, témoignages**.
- Les **témoignages** ne s'affichent sur l'accueil que s'il y en a au moins un :
  uniquement des clientes réelles, avec leur accord.

### Trouver une pièce
Utilisez la recherche en haut de la liste, ou les filtres (catégorie, masqués, nouveautés)
et le regroupement par maison.

---

## 3. Bon à savoir
- **Rien n'est perdu** : chaque modification est enregistrée dans l'historique GitHub et peut être annulée
  (demandez au responsable technique).
- Si une modification n'apparaît pas après 5 minutes, rafraîchissez la page du site
  (ou videz le cache du navigateur).
- **Photos** : privilégiez des photos nettes, en lumière naturelle, sur fond calme
  (voir la charte graphique, page « Direction photo »). Format portrait idéal.
- Pour ajouter une **nouvelle maison** (marque) à la liste, demandez au responsable technique :
  c'est une ligne à ajouter dans `public/admin/config.yml`.

## 4. Pour un développeur
- Fiches produits : `content/produits/*.json` (une par pièce) ; réglages : `content/reglages.json`.
- `scripts/prepare-content.mjs` (lancé par `npm run dev` et `npm run build`) génère
  `src/data/catalog.json` et les tailles 480/960 px des photos ajoutées (`public/media/generated/`).
- Interface : Sveltia CMS (`public/admin/`), connexion **uniquement par jeton d'accès GitHub** (`auth_methods: [token]` dans `public/admin/config.yml`).