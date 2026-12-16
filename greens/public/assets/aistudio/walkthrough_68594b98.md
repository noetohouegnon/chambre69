# Security Summary

**Reviewed Files**: 36
**Issues Resolved**: 25

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Setup Token Bypass | `src/server/services/auth/authService.ts` | 167 | First-time operator passcode setup allowed registration without a server secret when `BOOTSTRAP_SETUP_TOKEN` was unset. | High | Fixed | Made `BOOTSTRAP_SETUP_TOKEN` mandatory (at least 16 characters in production) and rejected missing or mismatched tokens with HTTP 403. |
| Unauthenticated Private Reads | `src/server/routes/api.ts` | 355, 447, 569 | Historical analyses, virtual portfolio holdings, and server provider diagnostics were readable without signing in. | Medium | Fixed | Protected `GET /api/analyses`, `GET /api/portfolio`, and `GET /api/settings` with `requireAuth`, and updated the client UI to request sign-in first. |
| Health Error Leakage | `src/server/routes/api.ts` | 60 | `GET /api/health` returned raw database error messages to unauthenticated callers. | Low | Fixed | Removed `dbError` from the public health response while preserving boolean connection status and latency. |
| Rate Limit Fail-Open in Production | `src/server/middleware/validation.ts` | 62 | When PostgreSQL rate limiting returned unavailable or threw in production, traffic fell back to local in-memory counters. | Medium | Fixed | Enforced fail-closed HTTP 503 (`RATE_LIMITER_UNAVAILABLE`) in production when distributed storage is unavailable. |
| PostgreSQL TLS Certificate Bypass | `src/server/services/storage/postgresAdapter.ts` | 96 | Hosted database SSL configuration defaulted to skipping server certificate verification. | High | Fixed | Set `rejectUnauthorized: true` by default on SSL connections and added `PGSSLROOTCERT_PEM` / `PGSSLROOTCERT` root CA support. |
| Concurrent Snapshot Overwrites & Double-Spend | `src/server/services/storage/postgresAdapter.ts` | 684 | Whole-snapshot writes risked overwriting concurrent updates and lacked row locks on virtual cash balance. | High | Fixed | Replaced snapshot saves in mutations with targeted SQL operations, `SELECT ... FOR UPDATE`, `CHECK (cash_usd >= 0)`, and `WHERE cash_usd >= $1`. |
| Missing Same-Origin & Response Headers | `server.ts` | 78 | Mutating `/api/*` endpoints lacked `Origin` host verification, `Cache-Control: no-store`, CSP, and HSTS headers. | Medium | Fixed | Added production CSP, conditional HSTS, `Cache-Control: no-store` on `/api/*`, and same-origin validation for browser mutations. |
| Secret Redaction Coverage | `src/server/utils/redact.ts` | 24 | External API error sanitization did not explicitly mask Anthropic (`sk-ant-`), Google (`AIza`), or `x-api-key` headers. | Medium | Fixed | Added redaction patterns for `sk-ant-*`, `AIza*`, and `x-api-key` headers plus startup error sanitization in `server.ts`. |
| `.env.local` Configuration Gap | `server.ts`, `src/server/config/loadEnv.ts` | 12 | Static ESM imports instantiated `appStore` and `apiRouter` before `.env`/`.env.local` were loaded. | High | Fixed | Deferred service imports until after `verifyServerEnvBeforeBoot()` loads `.env` + `.env.local` and switched to lazy `getAppStore()` / factory `createApiRouter()`. |
| Unsafe `sslmode=disable` in Production | `src/server/services/storage/postgresAdapter.ts` | 106 | Connection strings with `sslmode=disable` or `PGSSLMODE=disable` could bypass TLS on remote production hosts. | High | Fixed | Explicitly rejected `sslmode=disable` / `PGSSLMODE=disable` on remote hosts in production (and in non-prod without `ALLOW_INSECURE_PG_SSL=true`) and enforced `rejectUnauthorized: true` unconditionally in production. |
| Unsafe Integration Test Fallback to `DATABASE_URL` | `tests/postgresIntegration.test.ts`, `src/server/services/storage/testDbGuard.ts` | 1 | PostgreSQL integration tests previously fell back to `DATABASE_URL` and ran directly in `public`, risking production data deletion. | Critical | Fixed | Removed `DATABASE_URL` fallback, enforced explicit `TEST_DATABASE_URL` + `assertSafeTestDatabaseUrl()`, and isolated live tests inside unique `mm_test_*` schemas cleaned up in `finally`. |
| Unvalidated `ADMIN_PASSCODE` Strength | `src/server/services/auth/authService.ts` | 150 | Server-configured `ADMIN_PASSCODE` skipped the minimum length, complexity, and weak-pattern checks enforced during interactive bootstrap. | High | Fixed | Added `validateAdminPasscodeStrength()` enforcing 12-128 chars, character diversity, and predictable-pattern rejection at startup and login without logging the secret. |
| Unredacted Unexpected Route Errors & Sub-Minimum Order Quantity | `src/server/routes/api.ts`, `src/server/middleware/validation.ts`, `src/server/utils/redact.ts` | 186, 266 | Unexpected provider/store errors in route catch blocks were not piped through `redactSensitiveText()`, and orders below `0.01` rounded down to `0`. | Medium | Fixed | Wrapped route catch error messages in `redactSensitiveText()`, expanded `password=` / `sk-*` masking, and enforced `quantity >= 0.01`. |
| Production Server Compilation & Graceful Shutdown | `package.json`, `server.ts` | 10, 212 | `npm run build` only compiled the frontend SPA (`vite build`) without bundling `server.ts` for production `node` execution or closing PG pools on `SIGTERM`. | High | Fixed | Added `build:server` (`esbuild` -> `dist-server/server.js`), `"start": "node dist-server/server.js"`, and graceful `SIGTERM`/`SIGINT` pool shutdown. |
| Reverse Proxy & Cross-Site Mutation Spoofing | `server.ts` | 8, 20 | `trust proxy` trusted spoofable `x-forwarded-host`/`x-forwarded-for` headers indiscriminately and did not reject `Sec-Fetch-Site: cross-site` or third-party `Referer`. | High | Fixed | Defaulted `TRUST_PROXY_HOPS=0`, enforced conditional proxy header usage, rejected `cross-site` mutations and forged `Origin`/`Referer`, and added `form-action 'self'`. |
| Missing Postgres RLS & URL SSL Override | `src/server/services/storage/migrations/002_rls_and_permissions.sql`, `postgresAdapter.ts` | 150, 380 | PostgREST roles (`anon`/`authenticated`/`PUBLIC`) lacked explicit `REVOKE` + RLS deny policies, and `pg` parsed `?sslmode=` from URL overriding explicit `ssl` verification. | Critical | Fixed | Stripped `ssl*` URL params in `buildPoolConnectionOptions()`, blocked insecure SSL modes (`disable`/`no-verify`/`allow`/`prefer`) in prod, added versioned checksummed migrations, and enforced RLS deny policies. |
| Demo/Live Portfolio Cross-Contamination & Cost Fallback | `appStore.ts`, `persistenceAdapter.ts`, `migrations/003_portfolio_mode_and_eval_columns.sql` | 53, 310 | Switching between `demo` and `live` shared a single account, and missing prices silently fell back to `averageCostNative`. | High | Fixed | Isolated `portfolios.demo` / `portfolios.live` across JSON & SQL, used exact integer cent rounding with ledger reconciliation, and emitted `unavailable_price` when live/demo prices are absent. |
| Ex-Post Evaluation Integrity & Premature Evaluation | `src/server/routes/api.ts`, `src/components/AiWorkspaceView.tsx` | 464 | Clients could evaluate forecasts before `horizonTargetDate`, overwrite finalized results, or supply unverified manual prices for non-demo analyses. | High | Fixed | Blocked premature evaluations (`409 HORIZON_NOT_REACHED`), locked finalized evaluations (`409 EVALUATION_ALREADY_FINALIZED`), enforced live provider price verification + currency parity checks, and enforced Zod + URL citation checks in AI services. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Session Signing & Token Revocation | `src/server/services/auth/authService.ts` | Requires a strong `SESSION_SECRET` (minimum 32 chars) in production, uses `scrypt` + `timingSafeEqual`, and persists individual + global session revocations. |
| Prompt Injection Isolation | `src/server/services/ai/promptSecurity.ts` | Treats external news articles and user questions as untrusted data with delimiter neutralization and strict system instructions. |
| Parameterized Database Access | `src/server/services/storage/postgresAdapter.ts` | Uses parameterized `$1..$n` SQL queries across all tables inside ACID transactions. |

## PoC Verification

### Unauthenticated Bootstrap & Private Route Access
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Setup Token & Missing Sign-In Checks |
| Impact | High |
| Affected File | `src/server/services/auth/authService.ts:167` & `src/server/routes/api.ts:355` |
| Test Scenario | `POST /api/auth/bootstrap` without `setupToken`, and unauthenticated `GET /api/analyses`, `GET /api/portfolio`, `GET /api/settings` |

#### How It Was Fixed
Mandatory `BOOTSTRAP_SETUP_TOKEN` validation runs before any passcode hash can be written, and `requireAuth` validates the signed Bearer token before returning analyses, portfolio positions, or server configuration.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `POST /api/auth/bootstrap` without `setupToken` | Enters `authService.bootstrapPasscode()` |
| 2 | Checked against `BOOTSTRAP_SETUP_TOKEN` at `authService.ts:167-195` | Fails constant-time check -> HTTP `403` |
| 3 | Unauthenticated `GET /api/portfolio` reaches `requireAuth` at `api.ts:447` | **Rejected with HTTP `401`** |

#### Conclusion
**Fix Verified** - Neither first-time operator setup nor private portfolio/analysis reads can proceed without the server setup token and valid session authentication.

### Concurrent Virtual Spending Race Condition
#### Summary
| Field | Value |
|---|---|
| Issue Type | Concurrent Balance Overdraft & Snapshot Overwrite |
| Impact | High |
| Affected File | `src/server/services/storage/postgresAdapter.ts:684` |
| Test Scenario | Two simultaneous `$6,000` virtual buy orders against a `$10,000` balance from independent connections |

#### How It Was Fixed
Each order executes inside a PostgreSQL transaction locking the account row (`SELECT ... FOR UPDATE`), enforcing `WHERE id = 1 AND cash_usd >= $1`, and backed by `CHECK (cash_usd >= 0)`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Two requests enter `executePortfolioOrderAtomic()` concurrently | Two independent transactions begin |
| 2 | First transaction acquires row lock at `postgresAdapter.ts:705` (`FOR UPDATE`), debits `$6,000`, commits `$4,000` | Second transaction waits for lock |
| 3 | Second transaction reads updated `$4,000` balance at `postgresAdapter.ts:729` | **Rejected (`Solde virtuel insuffisant`)** |

#### Conclusion
**Fix Verified** - Concurrent virtual orders serialize cleanly and cannot spend beyond the available balance or overwrite unrelated analyses.

### Weak Environment `ADMIN_PASSCODE` at Production Boot
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Passcode Complexity Enforcement |
| Impact | High |
| Affected File | `src/server/services/auth/authService.ts:154` |
| Test Scenario | Starting the server in `NODE_ENV=production` with `ADMIN_PASSCODE=admin12345678` |

#### How It Was Fixed
`validateAdminPasscodeStrength()` validates length (12-128 characters), distinct character count, multi-class complexity, and predictable patterns during `AuthService` construction and `getEnvPasscode()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `bootstrapRuntimeServices()` initializes `new AuthService(store)` in `server.ts:75` | Calls `validateAdminPasscodeStrength(process.env.ADMIN_PASSCODE)` |
| 2 | Checked against length, entropy, and `WEAK_PASSCODE_PATTERNS` at `authService.ts:154-164` | Throws `AuthConfigurationError` without echoing secret |
| 3 | Startup handler catches failure at `server.ts:190` | **Process exits before listening, secret unlogged** |

#### Conclusion
**Fix Verified** - Weak or predictable `ADMIN_PASSCODE` values block server startup cleanly in all environments without exposing the configured value.

### Premature & Unverified Ex-Post Forecast Evaluation + Cross-Site Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Forecast Integrity Bypass & Forwarded-Host Spoofing |
| Impact | High |
| Affected File | `src/server/routes/api.ts:464` & `server.ts:20` |
| Test Scenario | `POST /api/analyses/:id/evaluate` before maturity or with manual price in live mode, and cross-site `POST` with spoofed `X-Forwarded-Host` |

#### How It Was Fixed
`isSameOriginMutation()` rejects `Sec-Fetch-Site: cross-site` and untrusted `Origin`/`Referer` while ignoring forwarded headers when `TRUST_PROXY_HOPS=0`. `/api/analyses/:id/evaluate` rejects immature horizons (`409`), finalized records (`409`), and verifies live asset prices directly against the configured live market provider.

#### Conclusion
**Fix Verified** - Automated tests verify 403 origin rejection, 409 premature/finalized evaluation blocks, 200 live-verified evaluation, PostgreSQL TLS/RLS enforcement, and isolated demo/live portfolio reconciliation.
