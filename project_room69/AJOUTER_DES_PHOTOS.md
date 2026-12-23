# Ajouter des photos au site (procédure)

À utiliser quand de nouvelles photos arrivent (par exemple en janvier), par le développeur ou par la gérante.

## 1. Préparer les photos
- Fichiers **originaux** (pas passés par WhatsApp ou une appli qui compresse).
- **Verticales** (portrait), au moins **1200 px** de large, lumière naturelle, sans flash (charte : page « Direction photo »).
- Plusieurs vues par pièce : devant, détail, porté.
- Nommer les fichiers de façon claire (ex. `ensemble-kimono-rouge-1.jpg`) ou les envoyer groupés par pièce.
- Pas de photos de sites tiers (filigranes, droits).

## 2. Cas A : remplacer ou ajouter une photo à une pièce existante
1. `https://chambre69.sn/admin` → **Produits** → la pièce.
2. Champ **Photos** → **Ajouter** (ou la corbeille pour retirer). Glisser-déposer pour l'ordre : la **première** est la photo principale.
3. Si la pièce était masquée (photo trop petite), décocher **« Masquer du site »**.
4. **Enregistrer**.

## 3. Cas B : ajouter une nouvelle pièce
1. `/admin` → **Produits** → **Nouveau**.
2. Photos, puis au minimum **Nom**, **Maison**, **Catégorie**. Prix, tailles et description sont facultatifs.
3. **Enregistrer**.

## 4. Publier sur le site officiel
Les modifications faites dans `/admin` arrivent dans GitHub et sur la démo Vercel en une à deux minutes. Pour le site **chambre69.sn** :
GitHub → **Actions** → « Mise en ligne OVH » → **Run workflow**.

## 5. Les pièces qui attendent de meilleures photos
Voir `PHOTOS_A_REFAIRE.md` : 9 pièces masquées (dont 3 soutiens-gorge Curvy Kate / Freya) et la liste des photos à améliorer. Les photos de ces pièces sont à traiter en priorité.

## 6. Si vous passez par l'assistant (IA) en janvier
Il suffit de lui donner :
1. le dépôt `noetohouegnon/chambre69` (dossier `project_room69`) ;
2. les photos (à placer dans le dépôt ou à lui envoyer) ;
3. pour chaque pièce : nom, maison, catégorie, prix, tailles, et à quelle pièce existante la photo appartient.

Modèle de demande :
> « Projet Chambre 69 (dépôt `noetohouegnon/chambre69`, dossier `project_room69`). Lis `GUIDE_AUTONOME.md` et `AJOUTER_DES_PHOTOS.md`. Voici N photos : [liste pièce → fichiers]. Ajoute-les à ces pièces, vérifie le rendu mobile et bureau, puis pousse sur `main`. »

Les photos ajoutées sont automatiquement allégées et recadrées en deux tailles (480 et 960 px) à la mise en ligne.
