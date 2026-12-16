# GREENS — Intelligence Financière Mondiale & Africaine

GREENS est une plateforme personnelle d'analyse des marchés mondiaux et africains (BRVM, NGX, JSE).
Elle fonctionne **à 0 FCFA, sans aucune clé API**, grâce à son moteur d'analyse autonome **GREENS IA**.
Google Gemini peut être ajouté comme seconde opinion facultative.

> **Avertissement.** GREENS est un outil d'analyse et d'apprentissage. Les analyses sont des hypothèses
> datées, jamais des certitudes. Les scores de confiance sont des **estimations heuristiques non calibrées**.
> Le portefeuille est **100 % virtuel** : aucun ordre n'est jamais transmis à une bourse ou à un courtier.

---

## 1. Démarrage rapide (local, 0 FCFA)

Prérequis : **Node.js 22** (ou plus récent) et npm.

```bash
cd greens
npm ci                 # installe exactement les versions du package-lock.json
cp .env.example .env   # facultatif : tout fonctionne sans clé
npm run dev            # http://localhost:3000
```

### Créer votre compte administrateur (une seule fois)

1. Sur **la machine qui exécute GREENS**, ouvrez <http://localhost:3000>.
2. Cliquez sur **« Créer le compte »** (en haut à droite).
3. L'identifiant `eyram` est proposé (variable `INITIAL_ADMIN_USERNAME`) ; saisissez et confirmez votre mot de passe
   (12 à 128 caractères, plusieurs types de caractères, sans l'identifiant).
4. Vous êtes connecté. **L'initialisation est alors définitivement fermée** : plus personne ne peut créer de compte.

Alternative en ligne de commande (serveur distant, hébergement derrière un proxy) :

```bash
npm run admin:create            # demande l'identifiant et le mot de passe (saisie masquée)
```

- Changer le mot de passe : **Découvrir → Paramètres → Compte administrateur** (les autres sessions sont révoquées).
- Mot de passe oublié : `npm run admin:reset-password` sur le serveur.
- Le mot de passe est haché en **Argon2id** (64 Mio, 3 passes) ; il n'est jamais stocké ni journalisé en clair.

### Mode production (build)

```bash
npm run build
NODE_ENV=production SESSION_SECRET="<48+ caractères aléatoires>" DATABASE_URL="postgres://..." npm start
# ou, en mono-poste sans PostgreSQL : ALLOW_LOCAL_JSON_STORE=true
```

Générer un secret : `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

---

## 2. Ce qui fonctionne sans aucune clé

| Fonction | Source | Nature des données |
|---|---|---|
| Indices S&P 500, Dow Jones, Nasdaq Composite, Nikkei 225 | FRED (St. Louis Fed) | **Clôture** journalière (J-1 environ) |
| Pétrole WTI, Brent, gaz naturel Henry Hub | FRED / EIA | **Clôture** spot journalière |
| 12 paires de change (EUR, USD, XOF, ZAR, JPY, GBP…) | BCE via Frankfurter | **Référence** quotidienne BCE |
| Conversion de devises du portefeuille (NGN inclus) | BCE + open.er-api.com | Référence quotidienne |
| Taux Fed / Trésor US 10 ans / BCE | FRED, BCE | Historique officiel |
| Actualités (BCE, Fed, France 24 ×2, BBC ×2, AllAfrica) | Flux RSS publics | Articles réels, liens sources |
| BRVM, NGX, JSE et toute autre valeur | **Import CSV OHLCV** (TradingView, bulletins officiels) | **Importé** |
| GREENS IA, 8 rôles multi-agents, indicateurs, backtest, fiabilité | Calcul local | — |

**Aucune cotation temps réel n'est disponible gratuitement** : GREENS ne prétend jamais le contraire.
Pour BRVM, NGX et JSE, aucune API publique gratuite et autorisée n'existe ; l'interface l'indique et
propose l'import CSV. L'indice de référence d'une place africaine n'est affiché que si sa propre série
a été importée (jamais déduit du cours d'une action).

Le mode **Démo** (Paramètres) affiche un jeu de données fictif, clairement étiqueté « DÉMO », isolé du mode réel.

---

## 3. Clés facultatives (offres gratuites)

| Variable | Service | Apport |
|---|---|---|
| `MARKET_DATA_API_KEY` | Alpha Vantage (25 req/jour) | Clôtures SPY, QQQ, DIA |
| `NEWS_API_KEY` | GNews | Actualités supplémentaires (différées) |
| `FX_API_KEY` | ExchangeRate-API | Change alternatif |
| `GEMINI_API_KEY` | Google AI Studio | Seconde opinion IA (désactivable) |
| `FINNHUB_API_KEY`, `FMP_API_KEY`, `TWELVE_DATA_API_KEY` | Offres gratuites | Connecteurs optionnels (licence d'affichage à vérifier) |

Une clé présente n'est **jamais** considérée comme une preuve de connectivité : utilisez
**Paramètres → Exploitation → Vérifier les services** ou **Gouvernance IA → Tester la connexion**.
Le budget IA reste à 0 FCFA (`AI_BUDGET_FCFA=0`) : aucun appel payant n'est possible.

Toutes les variables sont documentées dans [`.env.example`](./.env.example).

---

## 4. Espaces de l'application

| Espace | Accès |
|---|---|
| Vue générale | **Vue** |
| Marchés mondiaux / africains, fiche entreprise, analytique, Greens vs TradingView | **Marchés** |
| Portefeuille virtuel (démo et réel séparés) | **Portefeuille** |
| GREENS IA, système multi-agents, historique | **Intelligence IA** |
| Actualités, surveillance & alertes, paramètres, gouvernance IA, exploitation | **Découvrir** |

Analytique (Marchés → Analytique) : risque/rendement, secteurs, devises, calendrier, **backtest**
(comparaison des 3 stratégies) et **Fiabilité GREENS IA** (évaluation hors échantillon).

---

## 5. Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement (API + interface) |
| `npm run build` / `npm start` | Build de production / démarrage |
| `npm run lint` | Vérification TypeScript |
| `npm test` | Tests automatisés |
| `npm run e2e` | Scénario de bout en bout sur un serveur démarré (`BASE`, `E2E_USER`, `E2E_PASS`) |
| `npm run admin:create` / `admin:reset-password` | Compte administrateur |
| `npm run backup` / `backup:verify -- <f>` / `backup:restore -- <f>` | Sauvegardes |

Tests PostgreSQL réels : `TEST_DATABASE_URL=postgres://.../greens_test npm test` (base dédiée dont le nom contient « test »).

---

## 6. Sauvegardes

- **Interface** : Paramètres → Exploitation → **Exporter une sauvegarde** (JSON avec empreinte SHA-256).
- **Serveur** : `npm run backup` → `.data/backups/` (permissions 0600). Avec `BACKUP_PASSPHRASE`, le fichier est chiffré (AES-256-GCM).
- **Vérifier** : `npm run backup:verify -- fichier` (détecte toute modification).
- **Restaurer** : `npm run backup:restore -- fichier [--with-portfolios] [--with-settings]`
  (une sauvegarde de l'état actuel est faite avant ; restauration non destructive et idempotente).
- Le compte administrateur et les sessions ne sont jamais exportés ni restaurés.
- Avec PostgreSQL, complétez par `pg_dump` (voir [docs/TECHNIQUE.md](./docs/TECHNIQUE.md)).

---

## 7. Sécurité (résumé)

Sessions par jeton signé HMAC-SHA256 (24 h, révocables), Argon2id, verrouillage après 5 échecs + limiteur
(10 tentatives / 15 min), contrôle d'origine sur les mutations, en-têtes de sécurité et CSP en production,
blocage des chemins sensibles (`.env`, `.git`, `.data`…), validation stricte des entrées, masquage des
secrets dans les journaux, aucune clé exposée au navigateur, RLS PostgreSQL refusant tout accès `anon`/`authenticated`.

Documentation détaillée : [docs/TECHNIQUE.md](./docs/TECHNIQUE.md) · Rapport de validation : [walkthrough.md](./walkthrough.md)
