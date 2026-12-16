# Greens — Plateforme d’Intelligence Financière Mondiale & Africaine

**Greens** est une plateforme d’analyse et de suivi des marchés financiers mondiaux et africains (**BRVM**, **NGX**, **JSE**), dotée d’une double lecture comparative **Gemini vs Claude**, d’un fil d’actualités régionales, d’un simulateur de portefeuille virtuel isolé et d’une persistance sécurisée (PostgreSQL / Supabase en production, JSON local en développement).

> **Avertissement méthodologique :** Greens est un outil éducatif et analytique. Les ordres passés dans le simulateur sont purement fictifs (`SIMULATION_VIRTUELLE`), les scores de cohérence interne IA ne sont pas des probabilités calibrées, et aucune recommandation personnalisée d’investissement n’est formulée.

---

## Architecture technique

- **Frontend** : React 19, Vite, TypeScript, Tailwind CSS v4, Recharts, Lucide React (`src/App.tsx`, `src/components/`, `src/client/`).
- **Backend** : Express + TypeScript (`server.ts`, `src/server/routes/api.ts`), compilé pour la production via `esbuild` vers `dist-server/server.js`.
- **Fournisseurs de marché (`src/server/providers/market/`)** :
  - `DemoMarketProvider` : jeu pédagogique statique séparé par place (`GLOBAL`, `BRVM`, `NGX`, `JSE`).
  - `LiveMarketProvider` + `GlobalMarketAdapter` : flux réel Alpha Vantage (`SPY`, `QQQ`, `DIA` typés `ETF`), déduplication des requêtes en vol, cache TTL configurable et rétention dégradée (`isStale`) en cas d’erreur réseau. Les places `BRVM`, `NGX` et `JSE` restent explicitement marquées `unconnected` en mode réel tant qu’un flux temps réel vérifié n’est pas raccordé.
- **Fournisseurs d’actualités (`src/server/providers/news/`)** :
  - `DemoNewsProvider` : dépêches pédagogiques strictement fictives (`https://demo.greens.local/...`).
  - `LiveNewsProvider` : connecteur GNews multi-langues (`fr`+`en` sur `BRVM` et `ALL`, `en` sur `NGX`/`JSE`/`GLOBAL`), cache TTL par zone (5–15 min), conservation sécurisée de `publishedAt: null` et `sentimentTag: 'Non évalué'` sans fabrication.
- **Moteurs & Gouvernance Multi-IA à Budget Strict 0 FCFA (`src/server/services/ai/`)** :
  - **Architecture commune** : interface `AIProvider`, schémas partagés `UnifiedAnalysisSchema` / `StrictManualAnalysisSchema`, validation anti-hallucination `SourceValidator`, orchestrateur `AIProviderManager`, garde-fou budgétaire `CostGuard`, comparateur 8 dimensions `AIComparisonEngine` et passerelle manuelle `ManualAIReview`.
  - **Google Gemini (`GeminiProvider`)** : activable uniquement sur modèles gratuits autorisés (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`), sans repli payant ni recherche web payante, sans relance automatique (`0` retry), avec suivi des limites RPM/RPD et suspension automatique en cas d’épuisement de quota (`QUOTA_EXHAUSTED`).
  - **OpenAI (`OpenAIProvider`) & Anthropic Claude (`ClaudeProvider`)** : connecteurs API officiels préparés côté serveur mais **désactivés par défaut** (`OPENAI_API_ENABLED=false`, `ANTHROPIC_API_ENABLED=false`) et strictement bloqués sous `AI_BUDGET_FCFA=0` (**0 requête réseau**, **0 réponse simulée**). L’accès web gratuit ChatGPT Free / Claude Free ne donne pas accès aux API payantes.
  - **Mode manuel structuré (`ManualAIReview`)** : génération de dossiers de marché standardisés sans secret serveur (`POST /api/ai/manual-dossier`), importation et validation JSON stricte (`POST /api/ai/manual-import`), étiquetage explicite `Import manuel utilisateur — non vérifié par API`, détection des sources non vérifiées et comparaison sur **8 dimensions** sans pourcentage artificiel de précision.
  - **Système Multi-Agents Greens (`MultiAgentOrchestrator`, `GreensValidator`, `AnalysisCache`)** :
    - **Gemini — Analyste principal (`greens_gemini`)** : synthèse factuelle de référence via l’offre gratuite Gemini.
    - **Greens GPT — Contre-analyste simulé (`SimulatedGPTAgent`)** : rôle critique alimenté par Gemini (instructions adverses : contestation des hypothèses, détection des biais et risques oubliés, scénarios alternatifs) — **n’utilise pas OpenAI API**.
    - **Greens Claude — Auditeur simulé (`SimulatedClaudeAgent`)** : rôle d’audit méthodique alimenté par Gemini (cohérence logique, limites/fraîcheur des données, refus des conclusions sans preuve via `insufficient_data`) — **n’utilise pas Anthropic API**.
    - **Greens Validator (`GreensValidator`)** : comparateur logique **déterministe** (pas une 4e IA) distinguant les désaccords fondés sur les données des désaccords d’interprétation, vérifiant les URLs/dates contre le dossier commun et affichant l’avertissement obligatoire de non-indépendance (modèle sous-jacent commun).
    - **Gestion stricte du quota gratuit** : cache TTL en mémoire (`AnalysisCache`), 3 appels isolés en parallèle lorsque le quota RPM/RPD ≥ 3 (`MULTI_AGENT_EXECUTION_MODE=isolated`), ou repli explicite en mode économie de quota (`quota_saver_single_call`) lorsque `MULTI_AGENT_EXECUTION_MODE=quota_saver` ou que le quota restant est inférieur à 3.
  - **Télémétrie IA (`GET /api/ai/status`)** : état des 3 fournisseurs + mode manuel + statistiques de cache multi-agents, compteurs RPM/RPD, dépenses (`0 FCFA`), dernière erreur et journal récent expurgé de toute clé API.
- **Taux de change FX (`src/server/services/fx/`)** :
  - `LiveExchangeRateProvider` avec vérification de la parité fixe `EUR/XOF = 655.957` (±5 %), détection de fraîcheur (> 24 h → `isStale`), et mode strict en production.
- **Persistance & Migrations SQL (`src/server/services/storage/`)** :
  - `PostgresPersistenceAdapter` avec migrations SQL versionnées et vérifiées par checksum (`migrations/001..003` + table `schema_migrations`), verrouillage transactionnel `SELECT ... FOR UPDATE`, isolation stricte des comptes virtuels `demo` et `live`, révocation `PUBLIC`/`anon`/`authenticated` et **Row-Level Security (RLS)** activé sur toutes les tables.

---

## Variables d’environnement

Copiez `.env.example` et configurez vos variables serveur (ordre de priorité strict : `process.env` > `.env.local` > `.env`) :

| Variable | Rôle | Obligatoire en production |
|---|---|---|
| `SESSION_SECRET` | Clé HMAC-SHA256 de signature des jetons opérateur (≥ 32 caractères, forte entropie) | **Oui** |
| `DATABASE_URL` | Chaîne de connexion PostgreSQL / Supabase | **Oui** (sauf `ALLOW_LOCAL_JSON_STORE=true` explicite) |
| `ADMIN_PASSCODE` | Code d’accès opérateur (12 à 128 caractères, 3 classes, non prévisible) | Recommandé (sinon bootstrap) |
| `BOOTSTRAP_SETUP_TOKEN` | Jeton serveur requis pour le premier enregistrement interactif (≥ 16 caractères en prod) | Si `ADMIN_PASSCODE` absent |
| `TRUST_PROXY_HOPS` | Nombre de proxies inverses de confiance (`0` par défaut, `1` derrière Render/Nginx/Cloudflare) | Non (`0` par défaut) |
| `APP_URL` | URL publique de l’application (ex. `https://greens.example.com`) pour la validation `Origin`/`Referer` | Recommandé en prod |
| `AI_BUDGET_FCFA` | Budget API IA maximal en FCFA (`0` par défaut = blocage strict de tout appel payant) | Non (`0` par défaut) |
| `GEMINI_API_KEY` | Clé serveur Google Gemini (offre gratuite uniquement) | Pour activer Gemini |
| `GEMINI_ENABLED` | Active/désactive Gemini (`true` par défaut) | Non |
| `GEMINI_MODEL` | Modèle gratuit autorisé (`gemini-4-hydrogen` ou `gemini-3.1-flash-lite`) | Non |
| `GEMINI_FREE_RPM_LIMIT` / `GEMINI_FREE_RPD_LIMIT` | Plafonds locaux RPM / RPD Gemini (défaut `10` / `200`) | Non |
| `OPENAI_API_KEY` / `OPENAI_API_ENABLED` | Connecteur OpenAI officiel (`OPENAI_API_ENABLED=false` par défaut) | Non (bloqué à 0 FCFA) |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_API_ENABLED` | Connecteur Anthropic Claude (`ANTHROPIC_API_ENABLED=false` par défaut) | Non (bloqué à 0 FCFA) |
| `MARKET_DATA_API_KEY` | Clé Alpha Vantage | Pour le mode marché réel |
| `NEWS_API_KEY` | Clé GNews | Pour les actualités réelles |
| `FX_API_KEY` | Clé ExchangeRate-API | Pour les taux de change réels |
| `PGSSLROOTCERT` / `PGSSLROOTCERT_PEM` | Certificat CA racine personnalisé pour PostgreSQL TLS (`verify-ca` / `verify-full`) | Si CA privée |
| `AI_REQUEST_TIMEOUT_MS` | Timeout uniforme par moteur IA en ms (200–60000, défaut `18000`) | Non |
| `TEST_DATABASE_URL` | Base PostgreSQL de test isolée (contenant `test`, distincte de `DATABASE_URL`) | Pour tests PG réels |

---

## Sécurité PostgreSQL (TLS, RLS & Migrations)

1. **TLS strict** : `buildPoolConnectionOptions()` supprime `sslmode`, `sslcert`, `sslkey` et `sslrootcert` de l’URL avant de passer l’objet `ssl` validé au driver `pg`. En production vers un hôte distant, les modes `disable`, `no-verify`, `allow` et `prefer` sont refusés ; seuls `require`, `verify-ca` et `verify-full` avec `rejectUnauthorized: true` sont acceptés.
2. **RLS & Permissions** : La migration `002_rls_and_permissions.sql` révoque tous les privilèges `PUBLIC`, `anon` et `authenticated` sur l’ensemble des tables et active `ENABLE ROW LEVEL SECURITY` avec des politiques de refus explicite pour les rôles PostgREST publics.
3. **Comptes Demo / Live isolés** : La migration `003_portfolio_mode_and_eval_columns.sql` ajoute `portfolio_mode` (`'demo'` | `'live'`) tout en préservant intégralement les données existantes sous `'demo'`.

---

## Déploiement derrière un proxy inverse

Lorsque Greens est exécuté derrière un proxy TLS (Nginx, Caddy, Render, Fly.io, Cloud Run) :
- Définissez `TRUST_PROXY_HOPS=1` (ou le nombre exact de sauts proxy, de `0` à `5`).
- Définissez `APP_URL=https://votre-domaine.exemple`.
- Lorsque `TRUST_PROXY_HOPS=0`, le serveur ignore `x-forwarded-for`, `x-forwarded-host` et `x-forwarded-proto` afin d’empêcher l’usurpation d’IP ou d’origine.

---

## Commandes

```bash
# Installation stricte depuis package-lock.json
npm ci

# Vérification TypeScript
npm run lint

# Suite de tests automatisés
npm test

# Build complet (frontend Vite + serveur dist-server/server.js)
npm run build

# Démarrage en production
NODE_ENV=production npm start
```
