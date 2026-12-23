# Guide autonome — tout faire sans assistant

À lire si l'assistant n'est plus disponible (quota épuisé, nouvelle conversation…). Tout est décrit pas à pas, en mots simples.

## 1. Où est quoi

| Élément | Adresse |
|---|---|
| Dépôt du site (GitHub) | https://github.com/noetohouegnon/chambre69 (dossier `project_room69`) |
| Site de démonstration (Vercel, toujours à jour) | https://chambre69-sknk.vercel.app |
| Site public (OVH) | https://chambre69.sn |
| Administration (pour Nafi) | `/admin` sur l'un ou l'autre des sites |
| Robot de mise en ligne OVH | https://github.com/noetohouegnon/chambre69/actions/workflows/deploy-ovh.yml |
| Secrets et variables du robot | https://github.com/noetohouegnon/chambre69/settings/secrets/actions |

**Les trois guides du dépôt** : `ADMINISTRATION.md` (pour Nafi), `DEPLOYMENT.md` (mise en ligne), `README.md` (technique).

## 2. Comment le site se met à jour

1. Une modification arrive dans GitHub, sur la branche `main` (depuis `/admin`, ou directement sur GitHub).
2. **Vercel** met à jour tout seul la démonstration, en 1 à 2 minutes.
3. **OVH** ne se met à jour que si **vous** lancez le robot : *Actions → Mise en ligne OVH → Run workflow → bouton vert*. Comptez 2 à 4 minutes. Une **coche verte** veut dire que c'est en ligne.

**Règle d'or : on valide sur Vercel, puis on livre sur OVH.**

## 3. Mettre le site en ligne sur chambre69.sn

### Réglages à vérifier (GitHub → Settings → Secrets and variables → Actions)
- **Secrets** : `OVH_HOST`, `OVH_USER`, `OVH_PASSWORD` (accès FTP donnés par Mr Doré).
- **Variables** :
  - `SITE_URL` = `https://chambre69.sn`
  - `OVH_NOINDEX` = `true` **tant que Nafi n'a pas validé le site** (le site reste caché de Google)
  - supprimer `OVH_FORCE_HTTPS` (le HTTPS fonctionne)

### Mise en ligne
1. Vérifiez la démonstration Vercel : tout est bon ?
2. Actions → Mise en ligne OVH → **Run workflow**.
3. Attendez la coche verte, puis ouvrez https://chambre69.sn en **fenêtre privée**.
4. Contrôlez : accueil, une fiche produit, le panier jusqu'à WhatsApp, `/admin`, une adresse inexistante (page « Cette page n'existe pas »).

### Le jour de l'ouverture officielle (Nafi a validé)
1. Supprimez la variable `OVH_NOINDEX`.
2. Relancez le robot (**Run workflow**). Le site devient visible sur Google.

### Si le robot affiche une croix rouge
Cliquez sur la ligne rouge → **deploy** → l'étape en rouge. Les causes les plus fréquentes :
| Message | Cause | Solution |
|---|---|---|
| `Login failed` ou `530` | mot de passe FTP changé | mettre le nouveau dans le secret `OVH_PASSWORD` |
| `Could not resolve host` | `OVH_HOST` mal écrit | recopier le serveur FTP d'OVH |
| `Node.js 20 is deprecated` | simple avertissement | ignorer |

## 4. Expliquer l'administration à Nafi

### Méthode simple : une clé unique, installée par vous (5 minutes, une fois)
Nafi n'a **pas besoin de compte GitHub**. C'est vous qui la connectez, sur son téléphone ou son ordinateur.
1. Sur https://github.com/settings/personal-access-tokens/new (compte GitHub de l'administrateur, le vôtre ou un compte dédié) :
   - **Token name** : `chambre69-admin`
   - **Expiration** : 1 an (notez la date de renouvellement dans votre agenda)
   - **Repository access** : *Only select repositories* → `chambre69`
   - **Repository permissions** → **Contents : Read and write** (Metadata : Read se met seul)
2. *Generate token*, puis copiez la clé (`github_pat_…`). Elle ne sera plus affichée.
3. Sur l'appareil de Nafi, ouvrez `https://chambre69.sn/admin` → **« Sign In Using Access Token »** → collez la clé. L'appareil s'en souvient : Nafi n'a plus rien à saisir.
4. **Ne l'envoyez jamais par message** : saisissez-la vous-même sur l'appareil.

Les modifications apparaissent dans l'historique GitHub au nom du compte qui a créé la clé (votre nom, ou un nom neutre avec un compte dédié `chambre69-boutique` invité comme collaborateur).
Si la clé est perdue ou volée : supprimez-la sur https://github.com/settings/personal-access-tokens et créez-en une autre.
Si GitHub la refuse, utilisez une clé classique (https://github.com/settings/tokens/new, case `repo`).
Quand la clé expire (dans 1 an), `/admin` redemande une connexion : refaites les étapes 1 à 3.

### Ce qu'elle fait au quotidien (détail dans `ADMINISTRATION.md`)
- **Ajouter une pièce** : *Produits → Nouveau* → photos, nom, maison, catégorie, prix → *Enregistrer*.
- **Retirer une pièce** : la rendre invisible (case « Masquer du site ») ou la supprimer.
- **Ajouter ou retirer une photo** : dans la fiche, rubrique *Photos*.
- **Horaires, adresses, témoignages, adresses des réseaux** : *Réglages du site*.

### Les trois choses à lui dire clairement
1. **Sa clé est comme un mot de passe** : elle ne la partage pas. Si elle la perd, elle en crée une autre.
2. **Ses changements apparaissent d'abord sur Vercel**, puis sur `chambre69.sn` **après un lancement du robot par vous**. Quelques minutes de délai.
3. **Rien n'est perdu** : chaque modification est conservée dans l'historique GitHub.

### Pour la rendre autonome (livraison automatique)
Pour que ses modifications de contenu partent seules sur `chambre69.sn`, dans `.github/workflows/deploy-ovh.yml`, remplacez :
```
on:
  workflow_dispatch:
```
par :
```
on:
  workflow_dispatch:
  push:
    branches: [main]
    paths: ['project_room69/content/**', 'project_room69/public/media/**']
```
Les modifications de code, elles, restent manuelles.

## 5. Ajouter des photos vous-même (sans assistant)
1. Ouvrez `/admin` avec **votre** clé d'accès (créée comme pour Nafi).
2. *Produits* → choisissez la pièce → *Photos* → **Ajouter** → sélectionnez les fichiers (originaux, pas transférés par une application).
3. Glissez pour mettre la **meilleure photo en première**. *Enregistrer*.
4. Pour une **nouvelle** pièce : *Produits → Nouveau*. Nom, maison, catégorie, photos ; le reste est facultatif.
5. Pour les **pièces masquées** (photo trop petite) : ajoutez une bonne photo, puis décochez « Masquer du site ».
6. Pour de **belles photos** : lumière naturelle près d'une fenêtre, sans flash, verticale (au moins 1200 px de large), fond calme. Liste des photos à refaire : `PHOTOS_A_REFAIRE.md`.

## 6. Si quelque chose va mal

| Problème | Que faire |
|---|---|
| Une modification casse le site | GitHub → *Commits* → le commit fautif → **Revert** → Vercel se met à jour ; relancer le robot OVH |
| La démonstration Vercel ne se met pas à jour | vercel.com → projet **chambre69-sknk** → *Deployments* → regarder le dernier déploiement (rouge = erreur) |
| Une page affiche l'ancienne version | rechargez en fenêtre privée (le navigateur garde l'ancienne en mémoire) |
| Nafi ne peut plus se connecter | sa clé a expiré ou est perdue : elle en crée une nouvelle (§ 4) |
| Un client signale un lien qui ne marche pas | vérifier d'abord l'adresse dans `/admin` → *Réglages du site* |

## 7. Choses à ne PAS faire
- Ne validez jamais la « configuration DNS automatique » d'OVH : elle supprime des entrées et peut couper les e-mails ou le site.
- Ne partagez pas de mot de passe ni de clé dans une conversation ou une capture d'écran.
- Ne touchez pas aux enregistrements **MX** du domaine (ce sont les e-mails).

## 8. Reprendre avec un assistant (nouvelle conversation)
Pour économiser les ressources, commencez toujours une nouvelle conversation par ce texte :

> Projet Chambre 69 : site React/Vite, dépôt GitHub `noetohouegnon/chambre69` (dossier `project_room69`), branche `main`. Démonstration sur Vercel (chambre69-sknk), site public sur OVH (chambre69.sn) livré par un robot GitHub manuel. Lis `README.md`, `DEPLOYMENT.md`, `ADMINISTRATION.md` et `GUIDE_AUTONOME.md`. Je veux : [votre demande, une seule].

Une conversation par sujet. Des demandes précises. Envoyer des captures d'écran recadrées plutôt que des photos de l'écran.

## 9. Ce qui reste à faire (par ordre d'utilité)
1. **Validation** du site par Nafi sur Vercel.
2. **Photos** : les deux Curvy Kate, la Freya « Signature », et des vues supplémentaires pour les pièces Chambre 69.
3. **Prix, tailles, témoignages réels**, horaires confirmés : tout se saisit dans `/admin`.
4. **Mr Doré** : changer le mot de passe FTP, puis mettre le nouveau dans `OVH_PASSWORD`.
5. **Fiches Google Business Profile** (gratuit) pour les boutiques Point E et Corniche Ouest.
6. **Statistiques de visites sur chambre69.sn** : Vercel Analytics ne fonctionne que sur Vercel. Pour OVH, ajouter Google Analytics 4 (variable `VITE_GA4_ID`) ou un outil sans cookie.
7. **Redirections** des anciennes adresses de l'ancien site (`/contact/`, `/lingerie-homme-a-dakar/`…) vers les nouvelles pages.
8. **Plus tard** : tableau des demandes (Google Sheets), paiement mobile, version anglaise, police Erotique.
