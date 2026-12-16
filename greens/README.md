# Greens — Intelligence Financière Mondiale & Africaine

**Greens** est une plateforme d’analyse et de suivi des marchés financiers mondiaux et africains (**BRVM**, **NGX**, **JSE**), conçue pour fonctionner sous un **budget strict de 0 FCFA** avec des données vérifiables, un comparateur **Greens vs TradingView** et une architecture collaborative à **2 agents** : **GREENS IA** (moteur quantitatif interne déterministe) et **Google Gemini** (seconde opinion externe, offre gratuite uniquement).

> **Avertissement méthodologique :** Greens est un outil éducatif et analytique. Une analyse reste une hypothèse datée, jamais une certitude. Les ordres du simulateur sont purement fictifs (`SIMULATION_VIRTUELLE`), les indices internes (confiance, incertitude, convergence) sont heuristiques et non calibrés, et aucune recommandation personnalisée d’investissement n’est formulée.

---

## Architecture (2 Agents · 5 Étapes)

```text
+-----------------------------------------------------------------------+
|                       FRONTEND REACT + VITE                           |
|  Vue · Marchés · Greens vs TradingView · Portefeuille · IA · History  |
+----------------------------------+------------------------------------+
                                   | HTTP JSON + Bearer (mémoire JS)
                                   v
+-----------------------------------------------------------------------+
|                  SERVEUR EXPRESS + TYPESCRIPT                         |
|  Auth HMAC-SHA256 · Rate limit · Validation · Redaction secrets       |
+---------------+-----------------------------------+-------------------+
                |                                   |
                v                                   v
+-------------------------------+   +-----------------------------------+
|     DONNÉES DE MARCHÉ         |   |    COLLABORATION 2 AGENTS         |
| - Frankfurter / BCE FX (260j) |   |                                   |
| - Alpha Vantage (EOD option.) |   | 1. GREENS IA (local déterministe) |
| - Finnhub / FMP (optionnels)  |   |    -> Dossier JSON 12 sections    |
| - Import CSV TradingView      |   |    -> SMA/EMA/RSI/MACD/Bollinger  |
| - GNews (actu différée 12h)   |   | 2. Google Gemini (offre gratuite) |
| - BRVM/NGX/JSE : CSV requis   |   |    -> Seconde opinion structurée  |
|   en mode réel (0 fiction)    |   |    -> Cache SHA-256 (TTL local)   |
+---------------+---------------+   | 3. Confrontation + Objections     |
                |                   |    3b. Révision Gemini (option.)  |
                v                   | 4. Validation finale (anti-inflat)|
+-------------------------------+   | 5. Rapport consolidé + suivi      |
|  PERSISTANCE (JSON / PG RLS)  |   |    + CostGuard (RPM/RPD, 0 FCFA)  |
+-------------------------------+   +-----------------------------------+
```

- **Aucun connecteur tiers payant** : uniquement **GREENS IA** (local) et **Google Gemini** (`@google/genai`, offre gratuite).
- **Autonomie totale de GREENS IA** : si Gemini est désactivé, non configuré, en erreur réseau ou en quota épuisé, GREENS IA produit l’analyse complète et indique explicitement *« analyse réalisée sans seconde opinion »*, sans jamais fabriquer de réponse externe.
- **Cache local par empreinte SHA-256 (`AnalysisCache`)** : lorsque l’actif, l’historique, les dépêches, la dernière comparaison TradingView et les paramètres sont inchangés, un nouvel appel retourne le résultat mis en cache (`fromCache: true`, `0` appel Gemini), sauf si l’option *Ignorer le cache local* est cochée.
- **Garde-fous locaux ≠ garantie de facturation** : les compteurs RPM/RPD de `CostGuard` sont des garde-fous locaux approximatifs et **ne constituent pas une garantie de gratuité du fournisseur Google Gemini**. Vérifiez toujours votre console Google AI Studio et vos paramètres de facturation.

---

## Fournisseurs connectés & Budget 0 FCFA

| Source | Type | Clé requise | Fréquence / Couverture |
|---|---|---|---|
| **Frankfurter / BCE** | Devises FX (12 paires dont `EURUSD`, `USDXOF`) | Non | Quotidien (`1D`), jusqu’à 260 points (~320 j) en 1 appel — permet SMA 20/50/200, RSI 14, MACD immédiatement |
| **Import CSV OHLCV** | Actions, indices, ETF, FX, **BRVM / NGX / JSE** | Non | Export TradingView ou source officielle (détection auto du symbole, bourse, devise, intervalle, fuseau et trous) |
| **Alpha Vantage** | ETF/actions US (`SPY`, `QQQ`, `DIA`...) | `MARKET_DATA_API_KEY` | Fin de séance (`EOD`, non temps réel) |
| **Finnhub / FMP** | Connecteurs optionnels | `FINNHUB_API_KEY` / `FMP_API_KEY` | Selon offre gratuite activée |
| **GNews** | Actualités financières | `NEWS_API_KEY` | Différé (~12 h en offre gratuite) |
| **ExchangeRate-API** | Taux FX de conversion | `FX_API_KEY` | Vérification parité fixe `EUR/XOF = 655.957` |
| **Google Gemini** | Agent 2 (seconde opinion) | `MY_GEMINI_API_KEY` ou `GEMINI_API_KEY` | Offre gratuite uniquement, garde-fou `CostGuard` |

> Les bourses **BRVM**, **NGX** et **JSE** ne disposent pas d’API publique gratuite temps réel connectée : en mode réel, elles restent honnêtement marquées `unconnected` tant que vous n’importez pas une série CSV OHLCV officielle.

---

## Variables d’environnement

Copiez `.env.example` vers `.env.local` (ordre de priorité strict : `process.env` > `.env.local` > `.env`). Ne publiez jamais `.env.local`.

| Variable | Rôle | Obligatoire |
|---|---|---|
| `SESSION_SECRET` | Clé HMAC-SHA256 de signature des jetons opérateur (≥ 32 caractères) | **Oui en prod** |
| `DATABASE_URL` | Chaîne PostgreSQL (TLS strict en prod, sinon JSON local `.data/`) | **Oui en prod** |
| `ALLOW_LOCAL_JSON_STORE` | Autorise le stockage JSON local en prod si `true` | Non |
| `ADMIN_PASSCODE` | Code d’accès opérateur (12–128 car., 3 classes) | Optionnel (sinon bootstrap) |
| `BOOTSTRAP_SETUP_TOKEN` | Jeton serveur pour initialiser le premier code opérateur | Si `ADMIN_PASSCODE` absent |
| `MY_GEMINI_API_KEY` / `GEMINI_API_KEY` | Clé serveur Google Gemini (offre gratuite uniquement) | Pour activer Gemini |
| `GEMINI_ENABLED` | Active/désactive Gemini (`true` par défaut) | Non |
| `GEMINI_MODEL` | Nom de modèle gratuit autorisé (**ne jamais y coller une clé API**) | Non |
| `GEMINI_FREE_RPM_LIMIT` / `GEMINI_FREE_RPD_LIMIT` | Plafonds locaux RPM / RPD Gemini (défaut `10` / `200`) | Non |
| `AI_BUDGET_FCFA` | Budget API IA maximal en FCFA (`0` par défaut) | Non (`0`) |
| `AI_CACHE_TTL_SECONDS` | Durée du cache d’analyse en secondes (`900` = 15 min) | Non |
| `MULTI_AGENT_EXECUTION_MODE` | `quota_saver` (recommandé) ou `full` | Non |
| `AI_REQUEST_TIMEOUT_MS` | Timeout uniforme par appel IA en ms (défaut `18000`) | Non |
| `MARKET_DATA_API_KEY` | Clé Alpha Vantage (EOD) | Optionnel |
| `NEWS_API_KEY` | Clé GNews | Optionnel |
| `FX_API_KEY` | Clé ExchangeRate-API | Optionnel |
| `FINNHUB_API_KEY` / `FMP_API_KEY` | Clés optionnelles de marché | Optionnel |
| `TRUST_PROXY_HOPS` / `APP_URL` | Configuration proxy inverse et validation `Origin` | En production |

---

## Lancement sur PC Windows (PowerShell)

1. **Installer Node.js 20+ LTS** depuis le site officiel [nodejs.org](https://nodejs.org/) et ouvrir **PowerShell** dans le dossier du projet Greens.
2. **Créer le fichier `.env.local`** à partir du modèle :
   ```powershell
   Copy-Item .env.example .env.local
   notepad .env.local
   ```
3. **Renseigner au minimum** dans `.env.local` :
   - `BOOTSTRAP_SETUP_TOKEN` (une chaîne aléatoire de 20+ caractères) pour créer votre code opérateur au premier lancement.
   - `MY_GEMINI_API_KEY` (optionnel : sans clé, GREENS IA fonctionne seul à 100 %).
   - Vérifiez que `GEMINI_MODEL` est **vide ou commenté** (ou contient uniquement un nom de modèle, jamais une clé API).
4. **Installer les dépendances** :
   ```powershell
   npm install
   ```
5. **Démarrer en mode développement** :
   ```powershell
   npm run dev
   ```
   Puis ouvrez `http://localhost:3000` dans votre navigateur.
6. **Ou compiler et démarrer en mode production** :
   ```powershell
   npm run build
   $env:NODE_ENV="production"
   npm start
   ```

---

## Exporter un CSV depuis TradingView et l’importer dans Greens

1. Ouvrez **TradingView** (web ou Desktop) et affichez l’actif souhaité (ex. `FX:EURUSD`, `NASDAQ:AAPL` ou `NYSE:SPY`).
2. Sélectionnez l’intervalle souhaité (ex. **1D**).
3. *(Optionnel)* Ajoutez vos indicateurs sur le graphique (**SMA 20**, **SMA 50**, **SMA 200**, **RSI 14**, **MACD**) : TradingView les inclut dans l’export CSV.
4. Dézoomez le graphique afin d’afficher au moins **60 à 260 bougies** (200+ bougies sont nécessaires pour calculer la SMA 200).
5. Cliquez sur la flèche à côté du nom de votre mise en page (en haut à droite) → **Exporter les données du graphique…**.
6. Choisissez le format d’heure **ISO** (ou Unix) et enregistrez le fichier sans le renommer (ex. `NASDAQ_AAPL, 1D.csv` ou `FX_EURUSD, 1D.csv`).
7. Dans Greens, ouvrez **Greens vs TradingView** (accessible en 1 clic depuis *Vue*, *Marchés* ou *Intelligence IA*).
8. Déverrouillez votre session opérateur, puis :
   - **Onglet 1 — Importer CSV OHLCV** : ajoute la série dans Greens pour l’analyser avec GREENS IA et Gemini (le symbole, la bourse, la devise et l’intervalle sont détectés automatiquement depuis le nom du fichier ou la colonne `symbol`).
   - **Onglet 2 — Comparer CSV TV** : compare directement l’export TradingView face aux données actives de Greens (écarts absolu et relatif sur prix, SMA 20/50/200, RSI 14, MACD et volatilité, avec blocage `NON_COMPARABLE` si l’actif, l’intervalle ou la période diffèrent).

---

## Commandes de vérification

```bash
npm run lint     # Vérification TypeScript (tsc --noEmit)
npm test         # Suite complète de tests automatisés
npm run build    # Build frontend Vite (dist/) + serveur (dist-server/server.js)
```
