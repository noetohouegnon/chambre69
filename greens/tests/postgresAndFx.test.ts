import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueryResult, QueryResultRow } from 'pg';
import type { GeminiPartnerReport, HistoricalAnalysisRecord, MarketAsset } from '../src/shared/types.ts';
import { GreensIaEngine } from '../src/server/services/ai/GreensIaEngine.ts';
import { greensIaReportToProviderResult } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import { LiveExchangeRateProvider } from '../src/server/services/fx/currencyConverter.ts';
import { AppStore, createInitialStore } from '../src/server/services/storage/appStore.ts';
import { PersistenceError } from '../src/server/services/storage/persistenceAdapter.ts';
import {
  PostgresPersistenceAdapter,
  resolvePostgresSslConfig,
  type PgPoolClientLike,
  type PgPoolLike,
} from '../src/server/services/storage/postgresAdapter.ts';

function makeSharedPgEngine(options?: {
  failPing?: boolean;
  failOnSaveStatement?: string;
}) {
  const queries: string[] = [];
  let rollbacks = 0;
  let claimedPasscodeHash: string | null = null;
  let claimedUsername: string | null = null;
  let sessionVersion = 1;
  let revokedBeforeEpoch = 0;
  const revokedJtis = new Map<string, string>();
  const rateBuckets = new Map<string, { windowStartMs: number; count: number }>();

  let settingsRow = {
    market_provider_mode: 'demo',
    news_provider_mode: 'demo',
    cache_ttl_seconds: 60,
    default_horizon: 'moyen_terme',
    default_region_filter: 'ALL',
    enable_claude_comparison: true,
  };

  const analyses = new Map<string, { created_at: string; payload: string }>();

  const schemaMigrations = new Map<string, string>();
  const accounts = new Map<
    string,
    {
      portfolio_mode: string;
      initial_cash_usd: number;
      cash_usd: number;
      updated_at: string;
    }
  >([
    ['demo', { portfolio_mode: 'demo', initial_cash_usd: 10000, cash_usd: 10000, updated_at: new Date().toISOString() }],
    ['live', { portfolio_mode: 'live', initial_cash_usd: 10000, cash_usd: 10000, updated_at: new Date().toISOString() }],
  ]);

  const positions = new Map<
    string,
    {
      portfolio_mode: string;
      symbol: string;
      name: string;
      region: string;
      exchange: string;
      currency: string;
      quantity: number;
      average_cost_native: number;
      average_cost_usd: number;
    }
  >();

  const transactions: Array<{
    id: string;
    portfolio_mode: string;
    created_at: string;
    is_simulated: boolean;
    execution_type: 'SIMULATION_VIRTUELLE';
    side: 'ACHAT' | 'VENTE';
    symbol: string;
    name: string;
    currency: string;
    quantity: number;
    execution_price_native: number;
    price_source_mode: string;
    fx_rate_used: number;
    is_demo_fx_rate: boolean;
    execution_price_usd: number;
    total_usd: number;
    note: string;
  }> = [];

  // Verrou de ligne simulant SELECT ... FROM virtual_portfolio_accounts WHERE id = 1 FOR UPDATE
  let accountLockOwner: symbol | null = null;
  const accountWaiters: Array<() => void> = [];

  const acquireAccountLock = async (owner: symbol) => {
    while (accountLockOwner && accountLockOwner !== owner) {
      await new Promise<void>((resolve) => accountWaiters.push(resolve));
    }
    accountLockOwner = owner;
  };

  const releaseAccountLock = (owner: symbol) => {
    if (accountLockOwner === owner) {
      accountLockOwner = null;
      const next = accountWaiters.shift();
      if (next) next();
    }
  };

  const createPool = (): PgPoolLike => {
    const executeQuery = async <R extends QueryResultRow = QueryResultRow>(
      text: string,
      values: unknown[],
      txOwner: symbol | null,
      txUndo: Array<() => void>
    ): Promise<QueryResult<R>> => {
      const normalized = text.replace(/\s+/g, ' ').trim();
      queries.push(normalized);

      if (options?.failPing && normalized.startsWith('SELECT 1')) {
        throw new Error('connect ECONNREFUSED postgres://user:SecretDbPwd@localhost:5432/db');
      }

      if (options?.failOnSaveStatement && normalized.includes(options.failOnSaveStatement)) {
        throw new Error('Simulated SQL write failure mid-transaction');
      }

      if (normalized === 'BEGIN' || normalized === 'COMMIT') {
        if (normalized === 'COMMIT' && txOwner) {
          releaseAccountLock(txOwner);
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
      }

      if (normalized === 'ROLLBACK') {
        rollbacks += 1;
        while (txUndo.length > 0) {
          const fn = txUndo.pop();
          fn?.();
        }
        if (txOwner) {
          releaseAccountLock(txOwner);
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
      }

      if (normalized === 'SELECT version, checksum FROM schema_migrations') {
        const rows = Array.from(schemaMigrations.entries()).map(([version, checksum]) => ({
          version,
          checksum,
        }));
        return { rows, rowCount: rows.length } as unknown as QueryResult<R>;
      }

      if (normalized.startsWith('INSERT INTO schema_migrations')) {
        schemaMigrations.set(String(values[0]), String(values[2]));
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      // Auth & session
      if (normalized.includes('INSERT INTO auth_credentials')) {
        if (claimedPasscodeHash !== null) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
        }
        const prev = claimedPasscodeHash;
        txUndo.push(() => {
          claimedPasscodeHash = prev;
        });
        claimedPasscodeHash = String(values[0]);
        claimedUsername = String(values[1]);
        return { rows: [{ id: 1 }], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE auth_credentials')) {
        if (claimedPasscodeHash === null || claimedPasscodeHash !== String(values[2])) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
        }
        const prev = claimedPasscodeHash;
        txUndo.push(() => {
          claimedPasscodeHash = prev;
        });
        claimedPasscodeHash = String(values[0]);
        claimedUsername = String(values[1]);
        return { rows: [{ id: 1 }], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM auth_credentials')) {
        return {
          rows: claimedPasscodeHash
            ? [{ passcode_hash: claimedPasscodeHash, admin_username: claimedUsername, claimed_at: new Date().toISOString() }]
            : [],
          rowCount: claimedPasscodeHash ? 1 : 0,
        } as unknown as QueryResult<R>;
      }

      if (normalized.includes('INSERT INTO auth_session_state')) {
        const prevVer = sessionVersion;
        const prevRev = revokedBeforeEpoch;
        txUndo.push(() => {
          sessionVersion = prevVer;
          revokedBeforeEpoch = prevRev;
        });
        if (normalized.includes('session_version + 1')) {
          sessionVersion += 1;
          revokedBeforeEpoch = Math.max(revokedBeforeEpoch, Number(values[0]));
          return { rows: [{ session_version: sessionVersion }], rowCount: 1 } as unknown as QueryResult<R>;
        }
        if (normalized.includes('DO UPDATE')) {
          sessionVersion = Number(values[0]);
          revokedBeforeEpoch = Number(values[1]);
        }
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM auth_session_state')) {
        return {
          rows: [{ session_version: sessionVersion, revoked_before_epoch: revokedBeforeEpoch }],
          rowCount: 1,
        } as unknown as QueryResult<R>;
      }

      if (normalized.includes('INSERT INTO revoked_tokens')) {
        const jti = String(values[0]);
        const had = revokedJtis.has(jti);
        const prev = revokedJtis.get(jti);
        txUndo.push(() => {
          if (had && prev !== undefined) revokedJtis.set(jti, prev);
          else revokedJtis.delete(jti);
        });
        revokedJtis.set(jti, String(values[1]));
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM revoked_tokens')) {
        return {
          rows: Array.from(revokedJtis.entries()).map(([jti, expires_at]) => ({
            jti,
            expires_at,
          })),
          rowCount: revokedJtis.size,
        } as unknown as QueryResult<R>;
      }

      // Settings
      if (normalized.includes('FROM app_settings')) {
        return { rows: [settingsRow], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('INSERT INTO app_settings')) {
        const prev = { ...settingsRow };
        txUndo.push(() => {
          settingsRow = prev;
        });
        settingsRow = {
          market_provider_mode: String(values[0]),
          news_provider_mode: String(values[1]),
          cache_ttl_seconds: Number(values[2]),
          default_horizon: String(values[3]),
          default_region_filter: String(values[4]),
          enable_claude_comparison: Boolean(values[5]),
        };
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      // Analyses
      if (normalized.includes('INSERT INTO historical_analyses')) {
        const id = String(values[0]);
        const prev = analyses.get(id);
        txUndo.push(() => {
          if (prev) analyses.set(id, prev);
          else analyses.delete(id);
        });
        analyses.set(id, { created_at: String(values[1]), payload: String(values[13]) });
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE historical_analyses SET payload')) {
        const id = String(values[1]);
        const prev = analyses.get(id);
        if (prev) {
          txUndo.push(() => {
            analyses.set(id, prev);
          });
          analyses.set(id, { ...prev, payload: String(values[0]) });
        }
        return { rows: [], rowCount: prev ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM historical_analyses WHERE id = $1')) {
        const row = analyses.get(String(values[0]));
        return {
          rows: row ? [{ payload: row.payload }] : [],
          rowCount: row ? 1 : 0,
        } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM historical_analyses ORDER BY')) {
        const rows = Array.from(analyses.values())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((r) => ({ payload: r.payload }));
        return { rows, rowCount: rows.length } as unknown as QueryResult<R>;
      }

      if (normalized.includes('DELETE FROM historical_analyses WHERE id = $1')) {
        const id = String(values[0]);
        const existed = analyses.delete(id);
        return { rows: [], rowCount: existed ? 1 : 0 } as unknown as QueryResult<R>;
      }

      // Portfolio accounts (avec verrouillage FOR UPDATE + isolation portfolio_mode)
      if (normalized.includes('INSERT INTO virtual_portfolio_accounts')) {
        if (normalized.includes('ON CONFLICT (portfolio_mode) DO NOTHING')) {
          const mode = normalized.includes("'demo'")
            ? 'demo'
            : normalized.includes("'live'")
              ? 'live'
              : String(values[1] ?? 'demo');
          if (!accounts.has(mode)) {
            txUndo.push(() => accounts.delete(mode));
            accounts.set(mode, {
              portfolio_mode: mode,
              initial_cash_usd: Number(values[0] ?? 10000),
              cash_usd: Number(values[1] ?? values[0] ?? 10000),
              updated_at: new Date().toISOString(),
            });
          }
        } else {
          const mode = String(values[1] ?? 'demo');
          const prevAcc = accounts.get(mode);
          txUndo.push(() => {
            if (prevAcc) accounts.set(mode, prevAcc);
            else accounts.delete(mode);
          });
          accounts.set(mode, {
            portfolio_mode: mode,
            initial_cash_usd: Number(values[2]),
            cash_usd: Number(values[2]),
            updated_at: String(values[3] ?? new Date().toISOString()),
          });
        }
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM virtual_portfolio_accounts WHERE portfolio_mode = $1 FOR UPDATE')) {
        if (txOwner) {
          await acquireAccountLock(txOwner);
          await new Promise((r) => setTimeout(r, 15));
        }
        const acc = accounts.get(String(values[0] ?? 'demo'));
        return { rows: acc ? [acc] : [], rowCount: acc ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM virtual_portfolio_accounts WHERE portfolio_mode = $1')) {
        const acc = accounts.get(String(values[0] ?? 'demo'));
        return { rows: acc ? [acc] : [], rowCount: acc ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE virtual_portfolio_accounts SET cash_usd = ROUND((cash_usd - $1)')) {
        const amount = Number(values[0]);
        const mode = String(values[2] ?? 'demo');
        const acc = accounts.get(mode);
        if (!acc || acc.cash_usd < amount) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
        }
        const prev = { ...acc };
        txUndo.push(() => accounts.set(mode, prev));
        const updated = {
          ...acc,
          cash_usd: Number((acc.cash_usd - amount).toFixed(2)),
          updated_at: String(values[1]),
        };
        accounts.set(mode, updated);
        return { rows: [{ cash_usd: updated.cash_usd }], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE virtual_portfolio_accounts SET cash_usd = ROUND((cash_usd + $1)')) {
        const amount = Number(values[0]);
        const mode = String(values[2] ?? 'demo');
        const acc = accounts.get(mode);
        if (acc) {
          const prev = { ...acc };
          txUndo.push(() => accounts.set(mode, prev));
          accounts.set(mode, {
            ...acc,
            cash_usd: Number((acc.cash_usd + amount).toFixed(2)),
            updated_at: String(values[1]),
          });
        }
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      // Portfolio positions
      if (normalized.includes('FROM virtual_portfolio_positions WHERE portfolio_mode = $1 AND UPPER(symbol) = UPPER($2)')) {
        const key = `${String(values[0])}:${String(values[1]).toUpperCase()}`;
        const pos = positions.get(key);
        return { rows: pos ? [pos] : [], rowCount: pos ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM virtual_portfolio_positions WHERE portfolio_mode = $1')) {
        const mode = String(values[0]);
        const rows = Array.from(positions.values()).filter((p) => p.portfolio_mode === mode);
        return { rows, rowCount: rows.length } as unknown as QueryResult<R>;
      }

      if (normalized.includes('INSERT INTO virtual_portfolio_positions')) {
        const mode = String(values[0]);
        const sym = String(values[1]);
        const key = `${mode}:${sym.toUpperCase()}`;
        const prev = positions.get(key);
        txUndo.push(() => {
          if (prev) positions.set(key, prev);
          else positions.delete(key);
        });
        positions.set(key, {
          portfolio_mode: mode,
          symbol: sym,
          name: String(values[2]),
          region: String(values[3]),
          exchange: String(values[4]),
          currency: String(values[5]),
          quantity: Number(values[6]),
          average_cost_native: Number(values[7]),
          average_cost_usd: Number(values[8]),
        });
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE virtual_portfolio_positions SET quantity = $1, average_cost_native')) {
        const mode = String(values[3]);
        const sym = String(values[4]).toUpperCase();
        const key = `${mode}:${sym}`;
        const cur = positions.get(key);
        if (cur) {
          const prev = { ...cur };
          txUndo.push(() => positions.set(key, prev));
          positions.set(key, {
            ...cur,
            quantity: Number(values[0]),
            average_cost_native: Number(values[1]),
            average_cost_usd: Number(values[2]),
          });
        }
        return { rows: [], rowCount: cur ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('UPDATE virtual_portfolio_positions SET quantity = $1 WHERE portfolio_mode = $2')) {
        const mode = String(values[1]);
        const sym = String(values[2]).toUpperCase();
        const key = `${mode}:${sym}`;
        const cur = positions.get(key);
        if (cur) {
          const prev = { ...cur };
          txUndo.push(() => positions.set(key, prev));
          positions.set(key, { ...cur, quantity: Number(values[0]) });
        }
        return { rows: [], rowCount: cur ? 1 : 0 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('DELETE FROM virtual_portfolio_positions')) {
        const snapshot = new Map(positions);
        txUndo.push(() => {
          positions.clear();
          snapshot.forEach((v, k) => positions.set(k, v));
        });
        if (normalized.includes('WHERE portfolio_mode = $1 AND symbol = $2')) {
          positions.delete(`${String(values[0])}:${String(values[1]).toUpperCase()}`);
        } else if (normalized.includes('WHERE portfolio_mode = $1')) {
          const mode = String(values[0]);
          for (const [k, v] of positions.entries()) {
            if (v.portfolio_mode === mode) positions.delete(k);
          }
        } else {
          positions.clear();
        }
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      // Transactions
      if (normalized.includes('INSERT INTO virtual_portfolio_transactions')) {
        const id = String(values[0]);
        const mode = String(values[1]);
        if (!transactions.some((t) => t.id === id)) {
          const tx = {
            id,
            portfolio_mode: mode,
            created_at: String(values[2]),
            is_simulated: true,
            execution_type: 'SIMULATION_VIRTUELLE' as const,
            side: values[3] as 'ACHAT' | 'VENTE',
            symbol: String(values[4]),
            name: String(values[5]),
            currency: String(values[6]),
            quantity: Number(values[7]),
            execution_price_native: Number(values[8]),
            price_source_mode: String(values[9]),
            fx_rate_used: Number(values[10]),
            is_demo_fx_rate: Boolean(values[11]),
            execution_price_usd: Number(values[12]),
            total_usd: Number(values[13]),
            note: String(values[14]),
          };
          txUndo.push(() => {
            const idx = transactions.findIndex((t) => t.id === id);
            if (idx >= 0) transactions.splice(idx, 1);
          });
          transactions.unshift(tx);
        }
        return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
      }

      if (normalized.includes('FROM virtual_portfolio_transactions')) {
        const mode = values[0] ? String(values[0]) : undefined;
        const rows = mode ? transactions.filter((t) => t.portfolio_mode === mode) : [...transactions];
        return { rows, rowCount: rows.length } as unknown as QueryResult<R>;
      }

      // Rate limit buckets & cleanup
      if (normalized.includes('INSERT INTO rate_limit_buckets')) {
        const bucketKey = String(values[0]);
        const nowMs = Number(values[1]);
        const windowMs = Number(values[2]);
        const prev = rateBuckets.get(bucketKey);
        const next =
          !prev || nowMs - prev.windowStartMs >= windowMs
            ? { windowStartMs: nowMs, count: 1 }
            : { windowStartMs: prev.windowStartMs, count: prev.count + 1 };
        rateBuckets.set(bucketKey, next);
        return {
          rows: [{ window_start_ms: next.windowStartMs, hit_count: next.count }],
          rowCount: 1,
        } as unknown as QueryResult<R>;
      }

      if (normalized.includes('DELETE FROM rate_limit_buckets WHERE ($1 - window_start_ms) >= $2')) {
        const nowMs = Number(values[0]);
        const maxAgeMs = Number(values[1]);
        let deleted = 0;
        for (const [k, v] of rateBuckets.entries()) {
          if (nowMs - v.windowStartMs >= maxAgeMs) {
            rateBuckets.delete(k);
            deleted += 1;
          }
        }
        return { rows: [], rowCount: deleted } as unknown as QueryResult<R>;
      }

      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    };

    return {
      query: (text, values = []) => executeQuery(text, values, null, []),
      connect: async () => {
        const owner = Symbol('pg-client');
        const txUndo: Array<() => void> = [];
        const client: PgPoolClientLike = {
          query: (text, values = []) => executeQuery(text, values, owner, txUndo),
          release: () => {
            releaseAccountLock(owner);
          },
        };
        return client;
      },
      end: async () => {},
    };
  };

  return {
    createPool,
    queries,
    rateBuckets,
    get rollbacks() {
      return rollbacks;
    },
  };
}

test('PostgresPersistenceAdapter vérifie la connexion, exécute les transactions et gère bootstrap atomique, rate limit SQL & nettoyage', async () => {
  const engine = makeSharedPgEngine();
  const adapter = new PostgresPersistenceAdapter(
    'postgres://u:p@localhost:5432/marketmind',
    engine.createPool()
  );

  const ping = await adapter.verifyConnection();
  assert.equal(ping.ok, true);

  const state = await adapter.load(createInitialStore);
  assert.equal(state.portfolio.initialCashUsd, 10000);
  assert.ok(engine.queries.includes('BEGIN'));
  assert.ok(engine.queries.includes('COMMIT'));

  // Création admin multi-instances atomique : 1er succès, 2e rejeté
  assert.equal(await adapter.claimAdminCredentialIfUnset('eyram', 'hash-1', new Date().toISOString()), true);
  assert.equal(await adapter.claimAdminCredentialIfUnset('intrus', 'hash-2', new Date().toISOString()), false);
  const authAfterClaim = await adapter.getAuthState();
  assert.equal(authAfterClaim.adminUsername, 'eyram');
  assert.equal(authAfterClaim.claimedPasscodeHash, 'hash-1');
  // Compare-and-swap du mot de passe : refus si l'ancien hash ne correspond pas
  assert.equal(await adapter.updateAdminPasswordHash('mauvais', 'hash-3', 'eyram'), false);
  assert.equal(await adapter.updateAdminPasswordHash('hash-1', 'hash-3', 'eyram'), true);
  assert.equal((await adapter.getAuthState()).claimedPasscodeHash, 'hash-3');

  // Révocation et session versioning
  await adapter.revokeToken('jti-abc', new Date(Date.now() + 60_000).toISOString());
  await adapter.revokeAllSessions(2, 1700000000);
  const reloaded = await adapter.load(createInitialStore);
  assert.equal(reloaded.auth.sessionVersion, 2);
  assert.ok(reloaded.auth.revokedTokens.some((t) => t.jti === 'jti-abc'));

  // Rate limit distribué via SQL + purge des anciens buckets
  const r1 = await adapter.consumeRateLimit('auth:1.2.3.4', 60, 2);
  const r2 = await adapter.consumeRateLimit('auth:1.2.3.4', 60, 2);
  const r3 = await adapter.consumeRateLimit('auth:1.2.3.4', 60, 2);
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);

  engine.rateBuckets.set('stale:bucket', { windowStartMs: Date.now() - 1_000_000, count: 5 });
  const purged = await adapter.cleanupExpiredRateLimits(60_000);
  assert.equal(purged, 1);
  assert.equal(engine.rateBuckets.has('stale:bucket'), false);

  await adapter.close();
});

test('Concurrence multi-connexions PostgreSQL : deux ordres virtuels de 6 000 USD simultanés sur 10 000 USD ne dépassent jamais le solde et préservent l historique', async () => {
  const engine = makeSharedPgEngine();
  const adapterA = new PostgresPersistenceAdapter(
    'postgres://u:p@localhost:5432/marketmind',
    engine.createPool()
  );
  const adapterB = new PostgresPersistenceAdapter(
    'postgres://u:p@localhost:5432/marketmind',
    engine.createPool()
  );

  const storeA = new AppStore(adapterA);
  const storeB = new AppStore(adapterB);

  const sampleAsset: MarketAsset = {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    region: 'GLOBAL',
    exchange: 'NYSE Arca',
    category: 'INDICE',
    currency: 'USD',
    price: 600,
    change: 1,
    changePercent: 0.17,
    dayHigh: 602,
    dayLow: 598,
    volumeLabel: '1M',
    isDemo: true,
    dataSourceLabel: 'Démo',
    lastUpdated: '2026-12-04T10:00:00Z',
    history: [{ date: '2026-12-04', value: 600 }],
  };

  const greensEngine = new GreensIaEngine();
  const step1 = greensEngine.runStep1({
    request: { symbol: 'SPY', horizon: 'moyen_terme', focus: 'macro' },
    asset: sampleAsset,
    relatedNews: [],
    newsDataMode: 'demo',
  });
  const geminiPartner: GeminiPartnerReport = {
    agentId: 'gemini',
    agentLabel: 'GEMINI (Analyste Partenaire LLM)',
    modelName: 'gemini-4-hydrogen',
    status: 'success',
    provenance: 'api_verified',
    provenanceLabel: 'API Gemini (offre gratuite)',
    providerStatusCode: 'ACTIVE_FREE',
    latencyMs: 100,
    generatedAt: '2026-12-04T10:00:00Z',
    costFcfa: 0,
    stance: 'Neutre',
    rawConfidence: 55,
    uncertaintyScore: 45,
  };
  const confrontation = greensEngine.confrontAndValidateStep3And4(
    step1.dossierJson,
    step1.greensIa,
    geminiPartner
  );
  const collaborativeReport = greensEngine.assembleStep5Report({
    pipelineId: 'collab-conc-1',
    dossierJson: step1.dossierJson,
    greensIa: step1.greensIa,
    gemini: geminiPartner,
    confrontation,
    citations: [],
  });

  const sampleRecord: HistoricalAnalysisRecord = {
    id: 'an-conc-1',
    createdAt: '2026-12-04T10:00:00Z',
    symbol: 'SPY',
    assetName: 'SPDR S&P 500 ETF',
    region: 'GLOBAL',
    horizon: 'moyen_terme',
    focus: 'macro',
    referencePrice: 600,
    currency: 'USD',
    isDemoPrice: true,
    newsDataMode: 'demo',
    isDemoAnalysis: true,
    newsSourcesUsed: [],
    greensIa: greensIaReportToProviderResult(step1.greensIa),
    gemini: {
      provider: 'gemini',
      modelName: 'gemini-4-hydrogen',
      status: 'success',
      latencyMs: 100,
      generatedAt: '2026-12-04T10:00:00Z',
      stance: 'Neutre',
      confidenceScore: 55,
      uncertaintyScore: 45,
    },
    collaborativeReport,
    comparison: {
      comparable: true,
      agreementScore: 80,
      disagreementIndex: 20,
      stanceAligned: true,
      confidenceDelta: 5,
      consensusSummary: 'Convergence test',
      disagreements: [],
      contradictorySignals: [],
      combinedRiskScore: 50,
      combinedUncertaintyScore: 60,
      methodologicalNote: 'Note',
    },
    forecastEvaluation: {
      baselinePrice: 600,
      baselineCurrency: 'USD',
      baselineRecordedAt: '2026-12-04T10:00:00Z',
      horizonTargetDate: '2027-03-04T10:00:00Z',
      evaluationStatus: 'Non applicable (Démo)',
    },
  };

  await storeA.addAnalysis(sampleRecord);

  // Deux achats simultanés de 10 * 600 = 6 000 USD chacun depuis deux pools distincts (solde initial 10 000 USD)
  const [resA, resB] = await Promise.all([
    storeA.executeVirtualOrder(sampleAsset, 'ACHAT', 10, 'demo'),
    storeB.executeVirtualOrder(sampleAsset, 'ACHAT', 10, 'demo'),
  ]);

  const successes = [resA, resB].filter((r) => !('error' in r));
  const rejections = [resA, resB].filter((r): r is { error: string } => 'error' in r);
  assert.equal(successes.length, 1, 'Un seul ordre de 6 000 USD doit passer sur un solde de 10 000 USD');
  assert.equal(rejections.length, 1, 'Le second ordre concurrent doit être rejeté proprement');

  // Mise à jour des paramètres sur storeA ne doit jamais écraser les analyses ou transactions créées sur storeB
  await storeA.updateSettings({ cacheTtlSeconds: 180 });
  const portfolioAfter = await storeB.getPortfolioState([sampleAsset], 'demo');
  assert.equal(portfolioAfter.cashUsd, 4000);
  assert.equal(portfolioAfter.transactions.length, 1);
  assert.equal((await storeB.listAnalyses()).length, 1);

  await adapterA.close();
  await adapterB.close();
});

test('PostgresPersistenceAdapter effectue un ROLLBACK transactionnel en cas d erreur et masque les secrets DATABASE_URL', async () => {
  const failingPing = makeSharedPgEngine({ failPing: true });
  const badAdapter = new PostgresPersistenceAdapter(
    'postgres://user:SecretDbPwd@localhost:5432/db',
    failingPing.createPool()
  );

  const ping = await badAdapter.verifyConnection();
  assert.equal(ping.ok, false);
  assert.ok(ping.error && !ping.error.includes('SecretDbPwd'));
  assert.equal(badAdapter.getInfo().connected, false);

  await assert.rejects(
    () => badAdapter.init(),
    (err: unknown) => err instanceof PersistenceError
  );

  const midFail = makeSharedPgEngine({ failOnSaveStatement: 'DELETE FROM virtual_portfolio_positions' });
  const txAdapter = new PostgresPersistenceAdapter(
    'postgres://u:p@localhost:5432/db',
    midFail.createPool()
  );
  await txAdapter.init();
  const initial = createInitialStore();
  await assert.rejects(
    () => txAdapter.save(initial),
    (err: unknown) => err instanceof PersistenceError
  );
  assert.ok(midFail.rollbacks >= 1);

  await badAdapter.close();
  await txAdapter.close();
});

test('LiveExchangeRateProvider convertit USD/EUR/XOF/NGN/ZAR via FX_API_KEY, met en cache et rédige la clé en erreur', async () => {
  const prevKey = process.env.FX_API_KEY;
  const prevEnv = process.env.NODE_ENV;
  const origFetch = globalThis.fetch;
  process.env.FX_API_KEY = 'fx_super_secret_token_999';

  try {
    const provider = new LiveExchangeRateProvider(60_000);
    let fetchCalls = 0;

    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          result: 'success',
          time_last_update_utc: 'Fri, 04 Dec 2026 10:00:00 +0000',
          conversion_rates: {
            EUR: 0.95,
            XOF: 623.0,
            NGN: 1620.0,
            ZAR: 18.1,
            GBP: 0.79,
            JPY: 151.0,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const quotes = await provider.getQuotesToUsd(['USD', 'EUR', 'XOF', 'NGN', 'ZAR']);
    assert.equal(fetchCalls, 1);
    assert.equal(quotes.USD.rate, 1);
    assert.equal(quotes.XOF.isDemoRate, false);
    assert.equal(quotes.XOF.source, 'live_fx');
    assert.ok(Math.abs(quotes.NGN.rate - 1 / 1620.0) < 1e-8);
    assert.ok(Math.abs(quotes.ZAR.rate - 1 / 18.1) < 1e-8);

    // Le cache TTL évite un second appel réseau
    await provider.getQuoteToUsd('EUR');
    assert.equal(fetchCalls, 1);

    // En erreur réseau contenant l'URL avec FX_API_KEY, le secret doit être masqué
    provider.clearCache();
    globalThis.fetch = async () => {
      throw new Error(
        'fetch failed for https://v6.exchangerate-api.com/v6/fx_super_secret_token_999/latest/USD'
      );
    };
    await assert.rejects(
      () => provider.getQuoteToUsd('XOF'),
      (err: Error) => !err.message.includes('fx_super_secret_token_999')
    );

    // En production sans FX_API_KEY, le mode live refuse le repli statique silencieux
    delete process.env.FX_API_KEY;
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_DEMO_FX_RATES;
    const prodProvider = new LiveExchangeRateProvider();
    assert.equal(prodProvider.getStatus().activeMode, 'unavailable');
    await assert.rejects(
      () => prodProvider.getQuoteToUsd('XOF', { requireLive: true }),
      (err: Error & { code?: string }) => err.code === 'FX_PROVIDER_NOT_CONFIGURED'
    );
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.FX_API_KEY;
    else process.env.FX_API_KEY = prevKey;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
});

test('resolvePostgresSslConfig refuse sslmode=disable en production pour toute base distante et maintient rejectUnauthorized=true', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevPgSslMode = process.env.PGSSLMODE;
  const prevAllowInsecure = process.env.ALLOW_INSECURE_PG_SSL;
  const prevPem = process.env.PGSSLROOTCERT_PEM;

  try {
    // 1. Production + base distante + ?sslmode=disable => refus strict
    process.env.NODE_ENV = 'production';
    delete process.env.PGSSLMODE;
    delete process.env.ALLOW_INSECURE_PG_SSL;
    assert.throws(
      () => resolvePostgresSslConfig('postgresql://u:p@db.proj.supabase.co:5432/postgres?sslmode=disable'),
      (err: unknown) => err instanceof PersistenceError && /sslmode=disable/i.test(err.message)
    );

    // 2. Production + PGSSLMODE=disable + hôte distant => refus strict
    process.env.PGSSLMODE = 'disable';
    assert.throws(
      () => resolvePostgresSslConfig('postgresql://u:p@db.neon.tech:5432/neondb'),
      (err: unknown) => err instanceof PersistenceError && /sslmode=disable/i.test(err.message)
    );
    delete process.env.PGSSLMODE;

    // 3. Production + ALLOW_INSECURE_PG_SSL=true => ignoré, rejectUnauthorized reste true
    process.env.ALLOW_INSECURE_PG_SSL = 'true';
    const prodSsl = resolvePostgresSslConfig('postgresql://u:p@db.example.com:5432/marketmind');
    assert.equal(typeof prodSsl, 'object');
    if (prodSsl && typeof prodSsl === 'object') {
      assert.equal(prodSsl.rejectUnauthorized, true);
    }

    // 4. Développement + base distante + ?sslmode=disable SANS ALLOW_INSECURE_PG_SSL => refusé
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_INSECURE_PG_SSL;
    assert.throws(
      () => resolvePostgresSslConfig('postgresql://u:p@db.example.com:5432/devdb?sslmode=disable'),
      (err: unknown) => err instanceof PersistenceError && /ALLOW_INSECURE_PG_SSL/i.test(err.message)
    );

    // 5. Développement + base distante + ?sslmode=disable + ALLOW_INSECURE_PG_SSL=true => autorisé explicitement
    process.env.ALLOW_INSECURE_PG_SSL = 'true';
    assert.equal(
      resolvePostgresSslConfig('postgresql://u:p@db.example.com:5432/devdb?sslmode=disable'),
      false
    );

    // 6. Développement + base distante avec SSL + ALLOW_INSECURE_PG_SSL=true => rejectUnauthorized=false
    const devSelfSigned = resolvePostgresSslConfig('postgresql://u:p@db.proj.supabase.co:5432/devdb');
    assert.equal(typeof devSelfSigned, 'object');
    if (devSelfSigned && typeof devSelfSigned === 'object') {
      assert.equal(devSelfSigned.rejectUnauthorized, false);
    }

    // 7. Développement local (localhost) sans SSL ou avec sslmode=disable => autorisé pour dev local
    delete process.env.ALLOW_INSECURE_PG_SSL;
    assert.equal(resolvePostgresSslConfig('postgresql://u:p@localhost:5432/marketmind_dev'), undefined);
    assert.equal(
      resolvePostgresSslConfig('postgresql://u:p@127.0.0.1:5432/marketmind_dev?sslmode=disable'),
      false
    );
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevPgSslMode === undefined) delete process.env.PGSSLMODE;
    else process.env.PGSSLMODE = prevPgSslMode;
    if (prevAllowInsecure === undefined) delete process.env.ALLOW_INSECURE_PG_SSL;
    else process.env.ALLOW_INSECURE_PG_SSL = prevAllowInsecure;
    if (prevPem === undefined) delete process.env.PGSSLROOTCERT_PEM;
    else process.env.PGSSLROOTCERT_PEM = prevPem;
  }
});
