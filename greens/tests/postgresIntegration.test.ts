import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueryResult, QueryResultRow } from 'pg';
import { PersistenceError } from '../src/server/services/storage/persistenceAdapter.ts';
import {
  assertValidIsolatedTestSchemaName,
  PostgresPersistenceAdapter,
  type PgPoolClientLike,
  type PgPoolLike,
} from '../src/server/services/storage/postgresAdapter.ts';
import {
  assertSafeTestDatabaseUrl,
  UnsafeTestDatabaseError,
} from '../src/server/services/storage/testDbGuard.ts';
import { GreensIaEngine } from '../src/server/services/ai/GreensIaEngine.ts';
import { greensIaReportToProviderResult } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import type { GeminiPartnerReport, HistoricalAnalysisRecord } from '../src/shared/types.ts';

// Exige EXPLICITEMENT TEST_DATABASE_URL : aucun fallback vers DATABASE_URL
const EXPLICIT_TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim();

function makeSchemaAwareIsolationPool() {
  const publicData = {
    cashUsd: 25000,
    positions: [{ symbol: 'AAPL', quantity: 12 }],
    transactions: [{ id: 'user-tx-real-1', symbol: 'AAPL', side: 'ACHAT' }],
    analyses: [{ id: 'user-an-real-1', symbol: 'AAPL' }],
  };

  const schemas = new Map<string, { dropped: boolean; tables: Set<string>; cashUsd: number }>([
    ['public', { dropped: false, tables: new Set(['virtual_portfolio_accounts']), cashUsd: 25000 }],
  ]);

  const execute = async <R extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[],
    activeSchemaRef: { current: string }
  ): Promise<QueryResult<R>> => {
    const q = text.replace(/\s+/g, ' ').trim();

    const createSchemaMatch = q.match(/^CREATE SCHEMA IF NOT EXISTS "([^"]+)"$/);
    if (createSchemaMatch) {
      const name = createSchemaMatch[1];
      if (!schemas.has(name)) {
        schemas.set(name, { dropped: false, tables: new Set(), cashUsd: 10000 });
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    }

    const dropSchemaMatch = q.match(/^DROP SCHEMA IF EXISTS "([^"]+)" CASCADE$/);
    if (dropSchemaMatch) {
      const name = dropSchemaMatch[1];
      assert.notEqual(name, 'public', 'Le schéma public ne doit JAMAIS être supprimé par les tests');
      const entry = schemas.get(name);
      if (entry) entry.dropped = true;
      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    }

    const searchPathMatch = q.match(/^SET LOCAL search_path TO "([^"]+)"$/);
    if (searchPathMatch) {
      activeSchemaRef.current = searchPathMatch[1];
      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    }

    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK' || q.startsWith('SELECT 1')) {
      return { rows: [{ ok: 1 }], rowCount: 1 } as unknown as QueryResult<R>;
    }

    // Toutes les requêtes applicatives du test doivent rester confinées hors du schéma public
    assert.notEqual(
      activeSchemaRef.current,
      'public',
      `Violation d’isolation : requête « ${q} » exécutée sur le schéma public !`
    );

    const schemaState = schemas.get(activeSchemaRef.current);
    assert.ok(schemaState, `Schéma isolé inconnu : ${activeSchemaRef.current}`);

    if (q === 'SELECT version, checksum FROM schema_migrations') {
      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    }
    if (q.includes('INSERT INTO virtual_portfolio_accounts')) {
      schemaState.cashUsd = 10000;
    }
    if (q.includes('FROM virtual_portfolio_accounts WHERE portfolio_mode = $1 FOR UPDATE')) {
      return {
        rows: [{ initial_cash_usd: 10000, cash_usd: schemaState.cashUsd }],
        rowCount: 1,
      } as unknown as QueryResult<R>;
    }
    if (q.includes('FROM virtual_portfolio_accounts WHERE portfolio_mode = $1')) {
      return {
        rows: [{ initial_cash_usd: 10000, cash_usd: schemaState.cashUsd, updated_at: new Date().toISOString() }],
        rowCount: 1,
      } as unknown as QueryResult<R>;
    }
    if (q.includes('UPDATE virtual_portfolio_accounts SET cash_usd = ROUND((cash_usd - $1)')) {
      const debit = Number(values[0]);
      if (schemaState.cashUsd < debit) return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
      schemaState.cashUsd -= debit;
      return { rows: [{ cash_usd: schemaState.cashUsd }], rowCount: 1 } as unknown as QueryResult<R>;
    }

    return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
  };

  const pool: PgPoolLike = {
    query: (text, values = []) => execute(text, values, { current: 'public' }),
    connect: async () => {
      const ref = { current: 'public' };
      const client: PgPoolClientLike = {
        query: (text, values = []) => execute(text, values, ref),
        release: () => {
          ref.current = 'public';
        },
      };
      return client;
    },
    end: async () => {},
  };

  return { pool, publicData, schemas };
}

test('Sécurité PostgreSQL : la suite d intégration refuse de s exécuter sur DATABASE_URL ou en production et n altère jamais le portefeuille réel', async () => {
  // 1. Refus si TEST_DATABASE_URL est absent (aucun fallback vers DATABASE_URL)
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl(undefined, {
        productionDatabaseUrl: 'postgresql://user:pass@db.example.supabase.co:5432/postgres',
        nodeEnv: 'test',
      }),
    (err: unknown) => err instanceof UnsafeTestDatabaseError
  );

  // 2. Refus si TEST_DATABASE_URL pointe vers la même base que DATABASE_URL
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/marketmind_prod', {
        productionDatabaseUrl: 'postgresql://u:p@127.0.0.1:5432/marketmind_prod?sslmode=require',
        nodeEnv: 'test',
      }),
    (err: unknown) =>
      err instanceof UnsafeTestDatabaseError && /même base que DATABASE_URL/i.test(err.message)
  );

  // 3. Refus en NODE_ENV=production même avec une URL distincte
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/marketmind_test', {
        productionDatabaseUrl: 'postgresql://u:p@db.proj.supabase.co:5432/postgres',
        nodeEnv: 'production',
      }),
    (err: unknown) =>
      err instanceof UnsafeTestDatabaseError && /NODE_ENV=production/i.test(err.message)
  );

  // 4. Refus sur une base distante managée / production (Supabase)
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://postgres:pwd@db.abcdef.supabase.co:5432/postgres', {
        productionDatabaseUrl: 'postgresql://other:pwd@127.0.0.1:5432/other',
        nodeEnv: 'test',
      }),
    (err: unknown) => err instanceof UnsafeTestDatabaseError && /managée\/production/i.test(err.message)
  );

  // 5. Refus d'une URL locale ou tunnel sans jeton « test » dans le nom de la base (ex. tunnel SSH vers /postgres)
  for (const tunnelUrl of [
    'postgresql://postgres:pwd@127.0.0.1:5432/postgres',
    'postgresql://u:p@localhost:54322/marketmind',
    'postgresql://u:p@127.0.0.1:5432/latest',
    'postgresql://u:p@127.0.0.1:5432/marketmind_prod_test',
  ]) {
    assert.throws(
      () =>
        assertSafeTestDatabaseUrl(tunnelUrl, {
          productionDatabaseUrl: 'postgresql://other:pwd@db.other.example.com:5432/other',
          nodeEnv: 'test',
        }),
      (err: unknown) => err instanceof UnsafeTestDatabaseError
    );
  }

  // 6. Refus d'un hôte distant même si la base contient « test » sans ALLOW_REMOTE_TEST_DATABASE=true
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://u:p@db.abcdef.supabase.co:5432/marketmind_test', {
        productionDatabaseUrl: 'postgresql://other:pwd@127.0.0.1:5432/other',
        nodeEnv: 'test',
      }),
    (err: unknown) => err instanceof UnsafeTestDatabaseError
  );

  // 7. Même avec ALLOW_REMOTE_TEST_DATABASE=true : DATABASE_URL, NODE_ENV=production et bases sans « test » restent refusés
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://u:p@db.abcdef.supabase.co:5432/postgres', {
        productionDatabaseUrl: 'postgresql://other:pwd@127.0.0.1:5432/other',
        nodeEnv: 'test',
        allowRemoteTestDatabase: 'true',
      }),
    (err: unknown) => err instanceof UnsafeTestDatabaseError
  );
  assert.throws(
    () =>
      assertSafeTestDatabaseUrl('postgresql://u:p@db.abcdef.supabase.co:5432/marketmind_test', {
        productionDatabaseUrl: 'postgresql://other:pwd@127.0.0.1:5432/other',
        nodeEnv: 'production',
        allowRemoteTestDatabase: 'true',
      }),
    (err: unknown) => err instanceof UnsafeTestDatabaseError && /NODE_ENV=production/i.test(err.message)
  );
  const remoteDedicated = assertSafeTestDatabaseUrl(
    'postgresql://u:p@db.remote-branch.example.com:5432/marketmind_test',
    {
      productionDatabaseUrl: 'postgresql://u:p@db.prod.example.com:5432/postgres',
      nodeEnv: 'test',
      allowRemoteTestDatabase: 'true',
    }
  );
  assert.match(remoteDedicated.schemaName, /^mm_test_/);

  // 8. Une base de test locale dédiée obtient un schéma isolé mm_test_* et ne touche jamais au schéma public
  const safeCtx = assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/marketmind_test', {
    productionDatabaseUrl: 'postgresql://postgres:pwd@db.abcdef.supabase.co:5432/postgres',
    nodeEnv: 'test',
  });
  assert.match(safeCtx.schemaName, /^mm_test_/);

  const envMock = makeSchemaAwareIsolationPool();
  const isolatedAdapter = new PostgresPersistenceAdapter(safeCtx.url, {
    customPool: envMock.pool,
    schemaName: safeCtx.schemaName,
  });

  await isolatedAdapter.init();
  await isolatedAdapter.resetPortfolioAtomic(10000);
  await isolatedAdapter.executePortfolioOrderAtomic({
    txId: 'tx-isolated-1',
    timestamp: new Date().toISOString(),
    side: 'ACHAT',
    symbol: 'SPY',
    name: 'SPDR S&P 500',
    region: 'GLOBAL',
    exchange: 'NYSE Arca',
    currency: 'USD',
    quantity: 10,
    executionPriceNative: 500,
    priceSourceMode: 'demo',
    fxRateUsed: 1,
    isDemoFxRate: true,
    executionPriceUsd: 500,
    totalOrderUsd: 5000,
    note: 'Test isolé',
  });
  await isolatedAdapter.dropIsolatedSchema();
  await isolatedAdapter.close();

  // Vérifie que le schéma public réel et les données utilisateur n'ont subi aucune modification ni suppression
  assert.equal(envMock.schemas.get('public')?.cashUsd, 25000);
  assert.equal(envMock.schemas.get('public')?.dropped, false);
  assert.equal(envMock.publicData.positions.length, 1);
  assert.equal(envMock.publicData.transactions.length, 1);
  assert.equal(envMock.publicData.analyses.length, 1);
  assert.equal(envMock.schemas.get(safeCtx.schemaName)?.dropped, true);
});

test('Sécurité des schémas PostgreSQL : constructeur et dropIsolatedSchema() refusent public, auth, storage, extensions et schémas applicatifs hors mm_test_*', async () => {
  const executedDropStatements: string[] = [];
  const spyPool: PgPoolLike = {
    query: async <R extends QueryResultRow = QueryResultRow>(text: string) => {
      if (/DROP\s+SCHEMA/i.test(text)) {
        executedDropStatements.push(text);
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
    },
    connect: async () => ({
      query: async <R extends QueryResultRow = QueryResultRow>() =>
        ({ rows: [], rowCount: 0 }) as unknown as QueryResult<R>,
      release: () => {},
    }),
    end: async () => {},
  };

  const forbiddenSchemas = [
    'public',
    'auth',
    'storage',
    'extensions',
    'realtime',
    'vault',
    'pg_catalog',
    'information_schema',
    'marketmind_app',
    'app_data',
    'mm_test_',
    'mm_test_bad-name',
    '',
  ];

  // 1. Le constructeur rejette tous les schémas protégés ou non préfixés par mm_test_
  for (const forbidden of forbiddenSchemas) {
    assert.throws(
      () =>
        new PostgresPersistenceAdapter('postgresql://u:p@127.0.0.1:5432/marketmind_test', {
          customPool: spyPool,
          schemaName: forbidden,
        }),
      (err: unknown) => err instanceof PersistenceError,
      `Le constructeur aurait dû refuser le schéma « ${forbidden} »`
    );
  }

  // 2. dropIsolatedSchema() refuse lorsqu'aucun schéma isolé n'est actif
  const defaultAdapter = new PostgresPersistenceAdapter(
    'postgresql://u:p@127.0.0.1:5432/marketmind_test',
    { customPool: spyPool }
  );
  await assert.rejects(
    () => defaultAdapter.dropIsolatedSchema(),
    (err: unknown) => err instanceof PersistenceError
  );

  // 3. dropIsolatedSchema() refuse également toute tentative de contournement ciblant public/auth/storage/extensions/app
  for (const forbidden of ['public', 'auth', 'storage', 'extensions', 'marketmind_app']) {
    const adapter = new PostgresPersistenceAdapter(
      'postgresql://u:p@127.0.0.1:5432/marketmind_test',
      { customPool: spyPool, schemaName: 'mm_test_temp_guard' }
    );
    (adapter as unknown as { schemaName?: string }).schemaName = forbidden;
    await assert.rejects(
      () => adapter.dropIsolatedSchema(),
      (err: unknown) => err instanceof PersistenceError,
      `dropIsolatedSchema() aurait dû refuser « ${forbidden} »`
    );
  }
  assert.equal(executedDropStatements.length, 0);

  // 4. Les schémas mm_test_* valides restent supprimables
  assert.equal(assertValidIsolatedTestSchemaName('mm_test_safe_unit_1'), 'mm_test_safe_unit_1');
  const validAdapter = new PostgresPersistenceAdapter(
    'postgresql://u:p@127.0.0.1:5432/marketmind_test',
    { customPool: spyPool, schemaName: 'mm_test_safe_unit_1' }
  );
  await validAdapter.dropIsolatedSchema();
  assert.deepEqual(executedDropStatements, ['DROP SCHEMA IF EXISTS "mm_test_safe_unit_1" CASCADE']);
});

const liveSkipReason = !EXPLICIT_TEST_DB_URL
  ? 'TEST_DATABASE_URL absent : test d intégration PostgreSQL réel ignoré (aucun fallback vers DATABASE_URL).'
  : false;

test(
  'Intégration PostgreSQL réelle sur schéma de test isolé (2 pools indépendants) : atomicité ACID, verrouillage FOR UPDATE et nettoyage complet',
  { skip: liveSkipReason },
  async () => {
    const safeCtx = assertSafeTestDatabaseUrl(EXPLICIT_TEST_DB_URL);
    const adapterA = new PostgresPersistenceAdapter(safeCtx.url, {
      schemaName: safeCtx.schemaName,
    });
    const adapterB = new PostgresPersistenceAdapter(safeCtx.url, {
      schemaName: safeCtx.schemaName,
    });

    try {
      const pingA = await adapterA.verifyConnection();
      const pingB = await adapterB.verifyConnection();
      assert.equal(pingA.ok, true, `Connexion pool A impossible: ${pingA.error}`);
      assert.equal(pingB.ok, true, `Connexion pool B impossible: ${pingB.error}`);

      await adapterA.init();
      await adapterA.resetPortfolioAtomic(10000);

      const testId = `pg-int-${Date.now()}`;
      const greensEngine = new GreensIaEngine();
      const step1 = greensEngine.runStep1({
        request: { symbol: 'SPY', horizon: 'moyen_terme', focus: 'macro' },
        asset: {
          symbol: 'SPY',
          name: 'SPDR S&P 500 ETF',
          region: 'GLOBAL',
          exchange: 'NYSE Arca',
          category: 'ETF',
          currency: 'USD',
          price: 600,
          change: 0,
          changePercent: 0,
          dayHigh: 602,
          dayLow: 598,
          volumeLabel: '1M',
          isDemo: true,
          dataSourceLabel: 'Démo',
          lastUpdated: new Date().toISOString(),
          history: [{ date: '2026-12-04', value: 600 }],
        },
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
        latencyMs: 50,
        generatedAt: new Date().toISOString(),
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
        pipelineId: `collab-${testId}`,
        dossierJson: step1.dossierJson,
        greensIa: step1.greensIa,
        gemini: geminiPartner,
        confrontation,
        citations: [],
      });

      const record: HistoricalAnalysisRecord = {
        id: testId,
        createdAt: new Date().toISOString(),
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
          latencyMs: 50,
          generatedAt: new Date().toISOString(),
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
          consensusSummary: 'Test intégration PG',
          disagreements: [],
          contradictorySignals: [],
          combinedRiskScore: 50,
          combinedUncertaintyScore: 60,
          methodologicalNote: 'Test',
        },
        forecastEvaluation: {
          baselinePrice: 600,
          baselineCurrency: 'USD',
          baselineRecordedAt: new Date().toISOString(),
          horizonTargetDate: new Date(Date.now() + 86_400_000).toISOString(),
          evaluationStatus: 'Non applicable (Démo)',
        },
      };

      await adapterA.insertAnalysis(record);

      // Deux ordres concurrents de 6 000 USD sur 10 000 USD dans le schéma isolé
      const [orderA, orderB] = await Promise.all([
        adapterA.executePortfolioOrderAtomic({
          txId: `tx-pg-a-${Date.now()}`,
          timestamp: new Date().toISOString(),
          side: 'ACHAT',
          symbol: 'SPY',
          name: 'SPDR S&P 500 ETF',
          region: 'GLOBAL',
          exchange: 'NYSE Arca',
          currency: 'USD',
          quantity: 10,
          executionPriceNative: 600,
          priceSourceMode: 'demo',
          fxRateUsed: 1,
          isDemoFxRate: true,
          executionPriceUsd: 600,
          totalOrderUsd: 6000,
          note: 'Concurrence pool A',
        }),
        adapterB.executePortfolioOrderAtomic({
          txId: `tx-pg-b-${Date.now()}`,
          timestamp: new Date().toISOString(),
          side: 'ACHAT',
          symbol: 'SPY',
          name: 'SPDR S&P 500 ETF',
          region: 'GLOBAL',
          exchange: 'NYSE Arca',
          currency: 'USD',
          quantity: 10,
          executionPriceNative: 600,
          priceSourceMode: 'demo',
          fxRateUsed: 1,
          isDemoFxRate: true,
          executionPriceUsd: 600,
          totalOrderUsd: 6000,
          note: 'Concurrence pool B',
        }),
      ]);

      const okCount = [orderA, orderB].filter((o) => o.ok).length;
      assert.equal(okCount, 1);

      const snapshot = await adapterB.getRawPortfolio();
      assert.equal(snapshot.cashUsd, 4000);
      assert.ok(snapshot.cashUsd >= 0);

      await adapterA.updateSettings({ cacheTtlSeconds: 120 });
      const fetched = await adapterB.getAnalysisById(testId);
      assert.ok(fetched);
    } finally {
      // Nettoyage complet du schéma temporaire de test (tables, positions, transactions, analyses)
      await adapterA.dropIsolatedSchema().catch(() => {});
      await adapterA.close();
      await adapterB.close();
    }
  }
);
