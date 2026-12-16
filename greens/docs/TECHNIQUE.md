# GREENS — Documentation technique

## 1. Architecture

```text
Navigateur (React 19 + Vite + Tailwind)
   │  JSON + jeton Bearer HMAC (sessionStorage, effacé à la fermeture de l'onglet)
   ▼
Serveur Express (server.ts)
   ├─ En-têtes de sécurité, CSP (prod), contrôle d'origine des mutations, garde des chemins sensibles
   ├─ Mesure des temps de réponse / journal d'erreurs (services/monitoring)
   └─ Routeur API (src/server/routes/api.ts)
        ├─ Auth : services/auth/authService.ts (Argon2id, HMAC, verrouillage)
        ├─ Données : providers/market/* (FRED, Frankfurter/BCE, Alpha Vantage, import CSV…)
        │            providers/news/* (RSS publics, GNews)
        ├─ GREENS IA : services/ai/GreensIaEngine.ts + technicalIndicators.ts + specializedRoles.ts
        │            Gemini facultatif : GreensGeminiCollaborator.ts + CostGuard.ts (budget 0 FCFA)
        ├─ Analytique : services/analytics/advancedAnalyticsService.ts (risque, backtest)
        │            services/ai/walkForwardEvaluation.ts (fiabilité hors échantillon)
        ├─ Sauvegardes : services/backup/backupService.ts
        └─ Persistance : services/storage/ (JSON local .data/ ou PostgreSQL/Supabase + migrations)
```

### Persistance
- **Local** : `.data/marketmind-store.json` (écriture atomique, verrou en mémoire, permissions 0600).
- **PostgreSQL** : transactions, `SELECT … FOR UPDATE` sur le compte virtuel, migrations versionnées
  avec somme de contrôle (`schema_migrations`), RLS refusant tout accès aux rôles `anon`/`authenticated`.
- Migrations : 001 schéma · 002 RLS · 003 modes démo/réel · 004 comparaisons TradingView ·
  **005 identifiant administrateur** · **006 date de réinitialisation du portefeuille**.
- Les séries CSV importées sont stockées dans `.data/imported-datasets.json` (y compris avec PostgreSQL) :
  sur un hébergement à disque éphémère, sauvegardez-les (`npm run backup`).

### Authentification
- Un seul administrateur (identifiant + mot de passe Argon2id m=64 Mio, t=3, p=1).
- Création : interface **uniquement** si la connexion TCP vient de la machine locale **et** sans en-tête de
  proxy (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`) **et** `TRUST_PROXY_HOPS=0` ; sinon `npm run admin:create`.
  Insertion atomique « si absent » : une seconde création est impossible (409), y compris en concurrence.
- Sessions : jeton `payload.signature` HMAC-SHA256, 24 h, champs stricts, révocation unitaire (jti),
  globale (version de session) et automatique au changement de mot de passe.
- Brute force : limiteur 10 requêtes / 15 min sur les routes d'authentification + verrouillage 15 min
  après 5 échecs par client + délai progressif ; message identique pour identifiant ou mot de passe faux.
- `REQUIRE_OPERATOR_AUTH` (ancien `.env.example`) n'était lu nulle part dans le code : supprimé. Les
  opérations sensibles exigent toujours une session.

## 2. Formules (GREENS IA)

Toutes les valeurs sont calculées sur les clôtures `C_t` (et Haut/Bas `H_t`, `L_t` si disponibles).
Un indicateur n'est **jamais** produit sans le nombre de séances requis ; la raison est listée dans
« Données manquantes ».

| Indicateur | Formule | Minimum |
|---|---|---|
| SMA n | moyenne arithmétique des n dernières clôtures | n (20/50/200) |
| EMA n | `EMA_t = α·C_t + (1−α)·EMA_{t−1}`, `α = 2/(n+1)`, amorçage par SMA n | n (12/26) |
| RSI 14 | Wilder : moyennes lissées `G_t = (13·G_{t−1} + gain)/14`, idem pertes ; `RSI = 100 − 100/(1+G/P)` | 15 |
| MACD | `EMA12 − EMA26`, signal = EMA9 du MACD, histogramme = MACD − signal | 35 |
| Bollinger | SMA20 ± 2·σ (écart-type population des 20 clôtures) | 20 |
| ATR 14 | TR = max(H−L, \|H−C_{t−1}\|, \|L−C_{t−1}\|), lissage de Wilder | 15 bougies **OHLC** (jamais sur clôtures seules) |
| Volatilité annualisée | écart-type échantillon des rendements log × √(périodes/an) (252 en journalier) | 10 |
| Drawdown max | max des baisses depuis le plus haut précédent | 2 |
| Supports / résistances | pivots fractals 5 barres sur 120 séances ; support < dernier cours < résistance, plus proches d'abord | 20 |

Vérification : `tests/indicatorReferenceValues.test.ts` compare chaque indicateur à une implémentation
indépendante et à des valeurs analytiques exactes (rampe linéaire : MACD = (26−1)/2 − (12−1)/2 = 7 ;
amplitude constante 2 : ATR = 2 ; rendements alternés ±a : volatilité = a·√(n/(n−1))·√252).

### Posture et confiance
- Posture : *Constructif* (tendance haussière, RSI 45–70, histogramme MACD ≥ 0) ; *Prudent* (tendance
  baissière, RSI > 75 ou < 30, volatilité > 38 %, ou données suspectes) ; *Neutre* sinon ; *Incertain* (< 5 points).
- **Score de confiance** = qualité des données (76/62/44/28 selon la fiabilité) − 6 par signal contradictoire,
  borné à [15, 85], − 4 sans seconde opinion. C'est une **heuristique non calibrée**, pas une probabilité.

### Backtest (`runBacktest`)
Signal calculé à la clôture de la barre *t* avec les seules données [0..t], exécution à l'ouverture
(ou clôture) de *t+1*, frais + glissement en points de base. Métriques : rendement total, annualisé
`(V_f/V_0)^{252/N} − 1`, drawdown max, Sharpe `μ/σ·√252` et Sortino `μ/σ_baisse·√252` (taux sans risque 0),
taux de réussite, nombre de transactions, profit factor = gains bruts / pertes brutes, benchmark
« acheter et conserver ». Une clé SHA-256 des entrées garantit la reproductibilité.

### Fiabilité hors échantillon (`runWalkForwardEvaluation`)
À chaque date t (pas de 5 séances, ≥ 60 séances d'apprentissage) GREENS IA ne voit que [0..t] ;
sa posture est comparée au rendement réalisé à t+h. Indicateurs : précision directionnelle,
référence naïve « toujours haussier », p-valeur binomiale (approximation normale), précision par
période (stabilité) et par classe d'actifs. Aucun paramètre n'est ajusté sur ces résultats.
Calibration des probabilités : **non applicable** (GREENS IA ne produit pas de probabilité).

Mesure réalisée le 16/12/2026 sur données réelles (FRED, BCE ; horizon 20 séances) : précision de
31 % à 73 % selon l'actif, **sans supériorité statistiquement démontrée** sur le hasard ni sur la
référence naïve. La posture GREENS IA doit être lue comme une description du contexte, pas comme une prévision.

## 3. Multi-agents

Huit rôles (macro, fondamental, technique, actualités, risque, critique, validateur, orchestrateur)
sont exécutés **localement et de façon déterministe** par GREENS IA. Le rapport l'indique explicitement
(`engineType: deterministic_local`, « 0 appel API Gemini »). Un rôle sans données d'entrée est marqué
`degraded_local` et n'invente rien (ex. fondamental sans états financiers : « Données indisponibles »).
Si Gemini est configuré, il apporte une seconde opinion confrontée point par point ; une panne Gemini
n'interrompt jamais l'analyse (statut `missing_key`, `unavailable`, etc.).

## 4. Sources de données et licences

| Source | Accès | Usage / limite |
|---|---|---|
| FRED (fred.stlouisfed.org) | CSV public, sans clé | Indices : droits des éditeurs (S&P DJI, Nasdaq, Nikkei), usage personnel. EIA : domaine public. |
| Frankfurter (api.frankfurter.dev) | sans clé | Taux de référence BCE quotidiens (vers 16 h CET). |
| open.er-api.com | sans clé | Attribution requise ; utilisé seulement pour NGN. |
| Flux RSS (BCE, Fed, France 24, BBC, AllAfrica) | public | Titres et liens ; l'article complet reste chez l'éditeur. CNBC retiré (accès automatisé refusé). |
| Alpha Vantage, GNews, Finnhub, FMP, Twelve Data | clé gratuite | Quotas et licences d'affichage propres à chaque offre. |
| BRVM, NGX, JSE | aucune API gratuite autorisée | Import CSV (bulletins officiels, exports personnels). |

Un proxy d'entreprise peut bloquer ces hôtes : l'écran Exploitation l'indique (statut « Indisponible »).

## 5. Maintenance

- **État des services** : Découvrir → Paramètres → Exploitation (ou `GET /api/monitoring`, authentifié) :
  base, FRED, BCE, RSS, clés configurées ; données périmées (> 4 jours) signalées ; temps de réponse par
  route (moyenne, p95) ; 50 dernières erreurs serveur. Le journal est en mémoire (remis à zéro au redémarrage).
- **Sauvegardes** : quotidienne conseillée (`npm run backup` via le planificateur du système) ; avec
  PostgreSQL : `pg_dump --format=custom "$DATABASE_URL" > greens.dump` et restauration `pg_restore`.
- **Mises à jour** : `npm ci && npm run lint && npm test && npm run build`.
- **Secrets** : `SESSION_SECRET` (changer révoque toutes les sessions), clés API dans `.env` (permissions
  0600 appliquées au démarrage), jamais préfixées `VITE_`.
- **Perte du mot de passe** : `npm run admin:reset-password` sur le serveur.

## 6. Limites connues

- Pas de cotation temps réel ni de flux africains automatiques (absence d'offre gratuite autorisée).
- Données FRED : clôtures publiées avec environ un jour de décalage ; pas de volumes ni de Haut/Bas
  (donc pas d'ATR, supports/résistances estimés sur clôtures).
- Fondamentaux : SEC EDGAR pour les sociétés américaines (fiche actif) ; sinon « Données indisponibles ».
- Les analyses IA sont limitées par le limiteur de débit (anti-abus) ; au-delà, l'API répond 429.
- Les séries CSV conservent au plus 5 000 bougies (les plus récentes), ce qui est signalé à l'import.
