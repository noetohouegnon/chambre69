# GREENS — Rapport de correction et de validation (16 décembre 2026)

Ce rapport remplace l'ancien audit (qui décrivait le jeton `BOOTSTRAP_SETUP_TOKEN`, désormais supprimé).
Chaque statut ci-dessous repose sur un test exécuté ; rien n'est déclaré opérationnel sans preuve.

## 1. Tableau de validation

| Fonctionnalité | Statut | Preuve du test |
|---|---|---|
| Démarrage | Opérationnel et testé | `npm ci` propre (0 vulnérabilité), build OK, démarrage production et développement, sur fichier JSON et sur PostgreSQL 16 réel (migrations 001→006 appliquées). |
| Authentification | Opérationnel et testé | Création admin locale (201), via proxy refusée (403), seconde création refusée (409), CLI `admin:create` refusée après création, mauvais mot de passe 401, verrouillage après 5 échecs (429), changement de mot de passe : ancien jeton 401 / nouveau 200, `logout-all` révoque, session conservée après redémarrage. Hash Argon2id vérifié en base. |
| GREENS IA | Opérationnel et testé | Analyses sans Gemini sur S&P 500, Brent, EUR/USD, séries CSV (200). Indicateurs comparés à des implémentations indépendantes et à des valeurs exactes (MACD = 7 sur rampe, ATR = 2, volatilité analytique). Invalidations corrigées (supports sous le cours, résistances au-dessus). |
| Multi-agents | Opérationnel et testé | 8 rôles exécutés localement, signalés « moteur déterministe, 0 appel Gemini » ; rôles sans données marqués `degraded_local` ; Gemini absent → `missing_key`, analyse non bloquée. Seconde opinion Gemini : non testée (pas de clé). |
| Marchés mondiaux | Partiellement opérationnel | Sans clé, testé en réel : FRED (S&P 500, Dow Jones, Nasdaq, Nikkei 225, WTI, Brent, gaz — clôtures du 15-16/12/2026), BCE (12 paires du 16/12/2026). Actions individuelles : import CSV ou clé Alpha Vantage (non testée, pas de clé). Aucune cotation temps réel (aucune offre gratuite). Europe : pas d'indice actions gratuit (change BCE uniquement). |
| Marchés africains | Bloqué par un accès externe | Aucune API gratuite autorisée pour BRVM/NGX/JSE : affiché clairement « non connecté ». Import CSV testé (BRVM, XOF) avec analyse et backtest. Change XOF (parité fixe) et ZAR réels. Défaut corrigé : une action importée n'est plus présentée comme l'indice BRVM Composite. |
| Actualités | Opérationnel et testé | 5 flux RSS joignables depuis l'environnement de test (BBC ×2, France 24 ×2, AllAfrica : 100 articles réels datés et triés). BCE et Fed : hôtes non autorisés dans le réseau de test (à vérifier chez vous). CNBC retiré (accès refusé HTTP 403). GNews : non testé (pas de clé). |
| Portefeuille | Opérationnel et testé | Achat/vente virtuels, prix moyen, refus de vente supérieure à la position et de solde insuffisant, conversion BCE sans clé (1 000 USDXOF ≈ 1 000 USD vérifié), réconciliation exacte après 250 ordres et après réinitialisation sur PostgreSQL réel, persistance après redémarrage, mention « aucun ordre transmis à une bourse ». |
| Import CSV | Opérationnel et testé | Import de 20 000 bougies (1 Mo) en 111 ms ; 5 000 conservées avec période et nombre réels annoncés (auparavant 500 conservées mais 20 000 annoncées). Limite de corps HTTP portée à 2 Mo. |
| Sécurité | Opérationnel et testé | Routes privées 401 sans jeton, jeton forgé 401, origine croisée 403, chemins `.env`/`.git` 403, CSP et en-têtes en production, `frame-ancestors 'self'`, injection dans l'identifiant rejetée, aucun secret ni hash dans les sauvegardes, RLS PostgreSQL. |
| Tests | Opérationnel et testé | `npm test` : 111 tests, 106 réussis, 0 échec, 5 ignorés (tests d'API réelles nécessitant des clés : Gemini ×2, Alpha Vantage, Twelve Data, GNews). Avec `TEST_DATABASE_URL`, les 4 tests PostgreSQL réels passent. |
| Build | Opérationnel et testé | `npm run lint` (tsc) sans erreur ; `npm run build` : client Vite + serveur esbuild (849 Ko). |

Phase 3 :

| Fonctionnalité | Statut | Preuve |
|---|---|---|
| Backtesting | Opérationnel et testé | Absence de biais d'anticipation testée (ajout de données futures sans effet sur le passé), frais appliqués, Sharpe, Sortino, profit factor vérifié, clé de reproductibilité stable, comparaison des 3 stratégies. |
| Gestion des risques | Opérationnel et testé (existant) | Volatilité, drawdown, concentration HHI, corrélations, expositions sectorielle / géographique / devise dans l'analytique du portefeuille. |
| Fiabilité des prédictions | Opérationnel et testé | Walk-forward hors échantillon sur données réelles : précision 31 %–73 % selon l'actif, **aucune supériorité démontrée** ; calibration non applicable (pas de probabilité produite). |
| Surveillance | Opérationnel et testé | `/api/monitoring` + écran Exploitation : état réel base/FRED/BCE/RSS, données périmées, temps par route (moyenne, p95), journal des erreurs. |
| Sauvegardes | Opérationnel et testé | Export, chiffrement AES-256-GCM, vérification SHA-256 (falsification détectée), restauration dans une base PostgreSQL vierge identique et idempotente. |
| Performance | Opérationnel et testé | 10 analyses simultanées en 635 ms ; walk-forward sur 21 actifs en 692 ms ; backtest 3 stratégies en 13 ms ; mémoire ≈ 316 Mo RSS. |

## 2. Corrections principales

1. **Authentification** : suppression de `BOOTSTRAP_SETUP_TOKEN` et `ADMIN_PASSCODE` ; identifiant + mot de passe Argon2id ;
   création initiale réservée à l'accès local ou à la CLI ; fermeture définitive ; changement et réinitialisation du mot de passe ;
   migration transparente des anciens codes (identifiant `admin`). `REQUIRE_OPERATOR_AUTH` n'était utilisé nulle part : supprimé.
2. **Données** : nouvel adaptateur FRED sans clé ; FX BCE sans clé avant tout repli statique ; adaptateurs liant `fetch` à l'appel
   (corrige un test en échec) ; flux CNBC retirés ; libellés « en direct » / « temps réel » erronés corrigés.
3. **GREENS IA** : supports/résistances situés par rapport au cours, invalidations cohérentes, indicateurs exigeant 20 séances
   pour les niveaux et le volume moyen, score de confiance présenté comme heuristique avec score final cohérent.
4. **Portefeuille / PostgreSQL** : date de réinitialisation persistée (migration 006), journal complet (limite de 200 supprimée),
   migration 003 limitée au schéma courant (ancienne somme de contrôle acceptée), notes de transaction exactes.
5. **Interface** : en-tête mobile sans débordement, noms accessibles, panneaux Compte, Exploitation, Fiabilité, comparaison de backtests.
6. **Nettoyage** : suppression des artefacts AI Studio (copies du README et du lockfile servies publiquement), adresse e-mail fictive
   envoyée à la SEC remplacée par `SEC_CONTACT_EMAIL`.

## 3. Ce qui nécessite une action ou un accès externe

- **Votre mot de passe** : à créer vous-même au premier lancement (http://localhost:3000 ou `npm run admin:create`).
- **Gemini** (facultatif) : clé `GEMINI_API_KEY` ; le nom du modèle n'est vérifiable qu'avec une clé (bouton « Tester la connexion »).
- **Actions individuelles automatiques** : clé gratuite Alpha Vantage (`MARKET_DATA_API_KEY`) ou import CSV.
- **BRVM / NGX / JSE** : aucune source gratuite autorisée ; import CSV de vos exports ou bulletins officiels.
- **SEC EDGAR** : renseigner `SEC_CONTACT_EMAIL` (recommandé par la SEC).
- **Hébergement** : `SESSION_SECRET`, `DATABASE_URL` (PostgreSQL/Supabase), sauvegarde des séries CSV (stockées sur disque).
