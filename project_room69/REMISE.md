# Remise du site Chambre 69 — à l'attention de Monsieur Doré

Ce document accompagne la livraison du site de Chambre 69 (développement et mise en ligne par Noé Tohouegnon). Il vous dit **quoi reprendre**, **où est quoi** et **quoi faire ensuite**. Le détail de chaque tâche est dans les autres guides (liste en bas).

## 1. Le site en une minute
- Site **statique** (React + Vite + Tailwind), sans base de données ni serveur applicatif : rien à surveiller côté serveur.
- Le catalogue est dans des fichiers : `content/produits/*.json` (une pièce = un fichier) et `content/reglages.json` (boutiques, horaires, contact, témoignages, réseaux).
- **Site public** : https://chambre69.sn (hébergement OVH Perso), mis en ligne par un robot GitHub **lancé à la main**.
- **Démo** : Vercel (`chambre69-sknk`), mise à jour automatique à chaque modification. Elle n'est pas nécessaire au site officiel.
- **Administration** pour Nafi : https://chambre69.sn/admin (Sveltia CMS, connexion par clé d'accès GitHub).
- Pas de paiement en ligne : la commande se termine par un message WhatsApp avec les liens des pièces.

## 2. Ce qu'il faut reprendre (checklist)
Cochez au fur et à mesure.

- [ ] **Dépôt GitHub** `noetohouegnon/chambre69` (privé). À transférer à votre compte (Settings → Danger Zone → Transfer ownership) ou à partager en collaborateur. Il doit rester **privé**.
- [ ] **Mot de passe FTP OVH** : le changer (OVH Manager → Hébergement → FTP – SSH → Changer le mot de passe), puis mettre à jour le secret GitHub `OVH_PASSWORD` (Settings → Secrets and variables → Actions). Il a circulé en clair pendant le projet.
- [ ] **Clé d'accès de l'administration** : l'actuelle est liée au compte de Noé. Après transfert, en créer une depuis votre compte (procédure : `ADMINISTRATION.md`, section 1) et la saisir sur l'appareil de Nafi. À renouveler **chaque année** (noter la date).
- [ ] **Vercel** : garder, transférer ou supprimer la démo. Supprimer aussi le projet parasite « backend » s'il existe.
- [ ] **OAuth App GitHub** : s'il en reste une inutilisée (Settings → Developer settings → OAuth Apps), la supprimer.
- [ ] **Google Search Console** : inscrire `https://chambre69.sn` (balise HTML de vérification), envoyer `sitemap.xml`. Au nom de Nafi ou au vôtre.
- [ ] **Fiches Google Maps** des deux boutiques : y ajouter le site web `https://chambre69.sn` (les fiches existent déjà).
- [ ] **Statistiques de visite** : Vercel Analytics ne fonctionne pas sur OVH. Installer Google Analytics 4 si l'on veut suivre les visites.

## 3. Mise en ligne en pratique
Chaque modification est enregistrée dans GitHub (branche `main`). Pour qu'elle apparaisse sur chambre69.sn :
1. GitHub → **Actions** → « Mise en ligne OVH » → **Run workflow** (branche `main`).
2. Attendre la coche verte (2 à 4 minutes), puis vérifier https://chambre69.sn en navigation privée.

Variables GitHub utiles (Settings → Secrets and variables → Actions → Variables) :
| Nom | Valeur | Rôle |
|---|---|---|
| `SITE_URL` | `https://chambre69.sn` | adresse utilisée dans le plan du site et les liens |
| `OVH_NOINDEX` | **absente** | si elle vaut `true`, le site est caché de Google (période de test) |
| `OVH_DIR` | `www` (défaut) | dossier de destination sur OVH |
| `OVH_CLEAN` | `true` seulement en cas de besoin | supprime sur OVH les fichiers qui n'existent plus (à utiliser avec prudence) |

Secrets : `OVH_HOST`, `OVH_USER`, `OVH_PASSWORD`.

## 4. À confirmer ou à décider
- **Témoignages** : la section n'apparaît que s'il y en a. Uniquement de vraies clientes, avec leur accord.
- **Horaires et adresses** : ceux affichés viennent d'une recherche publique, à faire **confirmer** par Nafi.
- **Tailles et prix** des 10 pièces de lingerie traditionnelle ajoutées : provisoires (S à 2XL), à confirmer.
- **Photos faibles / pièces masquées** : voir `PHOTOS_A_REFAIRE.md`. D'autres photos seront ajoutées en janvier : voir `AJOUTER_DES_PHOTOS.md`.
- **Redirections des anciennes adresses** de l'ancien site : non faites (liste des anciennes URL non disponible). À ajouter dans `ovh/.htaccess` (règles `Redirect 301 /ancienne-url /nouvelle-url`) si des anciennes pages apparaissent encore dans Google.
- Idées futures : version anglaise, paiement mobile, police « Erotique » de la charte (payante), formulaire de contacts vers un tableur.

## 5. En cas de problème
Voir le tableau de dépannage de `GUIDE_AUTONOME.md`. Les trois cas les plus fréquents :
- **Le robot est rouge** : ouvrir l'exécution, lire la ligne en rouge. Souvent le mot de passe FTP a changé : mettre à jour `OVH_PASSWORD`.
- **Le site affiche l'ancienne version** : relancer le robot, puis vider le cache du navigateur.
- **L'administration refuse la connexion** : la clé a expiré ou a été supprimée, en créer une nouvelle.

## 6. Les guides du dépôt
| Guide | Pour qui | Contenu |
|---|---|---|
| `REMISE.md` (ce fichier) | M. Doré | reprise du projet, à lire en premier |
| `GUIDE_AUTONOME.md` | M. Doré | exploitation au quotidien, dépannage |
| `DEPLOYMENT.md` | M. Doré | mise en ligne OVH, domaine, variables |
| `ADMINISTRATION.md` | Nafi (et M. Doré pour la clé) | ajouter / retirer des pièces et des photos |
| `AJOUTER_DES_PHOTOS.md` | M. Doré, Nafi | procédure d'ajout de photos |
| `PHOTOS_A_REFAIRE.md` | Nafi | photos faibles à remplacer |
| `README.md` | développeur | technique |
