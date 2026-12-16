import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiRouter } from '../src/server/routes/api.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import { MarketQuotaGuard } from '../src/server/providers/market/marketQuotaGuard.ts';
import { FrankfurterMarketAdapter } from '../src/server/providers/market/frankfurterMarketAdapter.ts';
import { FinnhubAdapter } from '../src/server/providers/market/finnhubAdapter.ts';
import { FmpAdapter } from '../src/server/providers/market/fmpAdapter.ts';
import {
  buildGlobalMarketsDirectory,
  getProviderAuditCatalog,
} from '../src/server/providers/market/exchangeDirectory.ts';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import { CostGuard } from '../src/server/services/ai/CostGuard.ts';
import { GreensGeminiCollaborator } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import { testGeminiConnectivity } from '../src/server/services/ai/geminiService.ts';
import { redactSensitiveText } from '../src/server/utils/redact.ts';
import type { AIAnalysisContext } from '../src/server/services/ai/types.ts';
import type { HistoricalAnalysisRecord } from '../src/shared/types.ts';

function startTestServer(
  router: express.Router
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use('/api', router);

  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Adresse serveur invalide'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}/api`,
        close: () =>
          new Promise<void>((resClose, rejClose) =>
            server.close((err) => (err ? rejClose(err) : resClose()))
          ),
      });
    });
  });
}

function buildRecentDates(count = 10): string[] {
  const dates: string[] = [];
  const base = Date.now() - count * 24 * 60 * 60 * 1000;
  for (let i = 1; i <= count; i++) {
    dates.push(new Date(base + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  return dates;
}

function buildGeminiPartnerPayload(overrides: Record<string, unknown> = {}) {
  return {
    stance: 'Neutre',
    timeHorizon: 'Moyen terme (1 à 6 mois)',
    confidenceScore: 58,
    uncertaintyScore: 44,
    executiveSummary:
      'Analyse structurée basée sur la série de prix récente et la dépêche vérifiée transmise.',
    newsSentimentSummary: 'Dépêche Reuters transmise sur la politique monétaire BCE.',
    marketPerformanceSummary: 'Amplitude mesurée sur 10 séances BCE sans données fondamentales.',
    bullishFactors: ['Résilience relative sur la dernière clôture observée'],
    riskFactors: ['Risque de retournement si cassure du support récent'],
    contradictoryEvidence: ['Visibilité limitée hors série historique'],
    assumptions: ['Stabilité relative des anticipations de taux directeurs'],
    missingData: ['États financiers audités absents du dossier'],
    regionalContext: 'Zone Euro / Dollar US.',
    dataLimitations: ['Série courte de 10 séances BCE'],
    scenario: 'Consolidation entre 1,082 et 1,098 USD.',
    expectedDirectionOrThreshold: 'Surveillance du support 1,082 USD.',
    invalidationConditions: ['Clôture inférieure au plus bas de la fenêtre observée'],
    citedSources: ['https://www.reuters.com/markets/test-article'],
    alternativeScenarios: ['Repli vers 1,080 USD en cas de surprise macroéconomique US'],
    riskIndicators: [
      { label: 'Volatilité', level: 'Modéré', score: 40, rationale: 'Amplitude mesurée.' },
      { label: 'Liquidité', level: 'Faible', score: 20, rationale: 'Paire FX majeure.' },
      { label: 'Macro', level: 'Modéré', score: 52, rationale: 'Sensibilité taux BCE/Fed.' },
      { label: 'Incertitude', level: 'Modéré', score: 45, rationale: 'Horizon court.' },
    ],
    ...overrides,
  };
}

function buildRichContext(overrides: Partial<AIAnalysisContext> = {}): AIAnalysisContext {
  const dates = buildRecentDates(10);
  return {
    request: {
      symbol: 'EURUSD',
      horizon: 'moyen_terme',
      focus: 'macro',
      customQuestion: 'Quel impact sur les flux de capitaux ?',
    },
    asset: {
      symbol: 'EURUSD',
      name: 'Euro / Dollar US (BCE)',
      region: 'GLOBAL',
      exchange: 'ECB / Frankfurter',
      category: 'DEVISE',
      currency: 'USD',
      price: 1.092,
      change: 0.004,
      changePercent: 0.37,
      dayHigh: 1.095,
      dayLow: 1.084,
      volumeLabel: 'Référence BCE quotidienne',
      isDemo: false,
      freshnessStatus: 'DELAYED',
      dataStatus: 'DELAYED',
      provider: 'Frankfurter / BCE Open Data',
      dataSourceLabel: 'Frankfurter / BCE Open Data (taux de référence quotidiens)',
      lastUpdated: `${dates[dates.length - 1]}T15:00:00.000Z`,
      sourceTimestamp: `${dates[dates.length - 1]}T15:00:00.000Z`,
      fetchedAt: new Date().toISOString(),
      history: dates.map((d, idx) => ({
        date: d,
        value: Number((1.08 + idx * 0.0013).toFixed(4)),
      })),
    },
    relatedNews: [
      {
        id: 'news-1',
        title: 'La BCE maintient une approche dépendante des données sur ses taux directeurs',
        summary: 'Les marchés de change ajustent les anticipations euro-dollar.',
        source: 'Reuters',
        publishedAt: new Date(Date.now() - 14 * 60 * 60 * 1000).toISOString(),
        url: 'https://www.reuters.com/markets/test-article',
        region: 'GLOBAL',
        relatedSymbols: ['EURUSD'],
        sentimentTag: 'Neutre',
        isDemo: false,
        isAssetSpecificMatch: true,
      },
    ],
    newsDataMode: 'live',
    ...overrides,
  };
}

test('FrankfurterMarketAdapter : récupère les taux BCE sans clé, calcule USD/XOF (655.957) et gère le cache', async () => {
  const dates = buildRecentDates(8);
  const rates: Record<string, Record<string, number>> = {};
  dates.forEach((d, idx) => {
    rates[d] = {
      USD: Number((1.08 + idx * 0.002).toFixed(4)),
      ZAR: Number((19.5 + idx * 0.05).toFixed(4)),
      JPY: Number((162.0 + idx * 0.2).toFixed(2)),
      GBP: Number((0.855 + idx * 0.001).toFixed(4)),
      CHF: Number((0.96 + idx * 0.001).toFixed(4)),
      CAD: Number((1.48 + idx * 0.002).toFixed(4)),
      AUD: Number((1.64 + idx * 0.002).toFixed(4)),
      CNY: Number((7.85 + idx * 0.01).toFixed(4)),
      INR: Number((90.2 + idx * 0.1).toFixed(2)),
      KRW: Number((1470 + idx * 2).toFixed(1)),
    };
  });

  let fetchCalls = 0;
  const quotaGuard = new MarketQuotaGuard();
  const adapter = new FrankfurterMarketAdapter(quotaGuard, async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ base: 'EUR', rates }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const fxResult = await adapter.fetchFxAssets();
  const assets = fxResult.assets;
  assert.equal(fetchCalls, 1);
  assert.equal(fxResult.status, 'DELAYED');
  assert.equal(assets.length, 12);

  const eurusd = assets.find((a) => a.symbol === 'EURUSD');
  assert.ok(eurusd);
  assert.equal(eurusd.isDemo, false);
  assert.equal(eurusd.freshnessStatus, 'DELAYED');
  assert.equal(eurusd.dataStatus, 'DELAYED');
  assert.equal(eurusd.validationStatus, 'VALID');
  assert.equal(eurusd.history.length, 8);

  const usdxof = assets.find((a) => a.symbol === 'USDXOF');
  assert.ok(usdxof);
  const expectedUsdXof = 655.957 / rates[dates[dates.length - 1]].USD;
  assert.ok(Math.abs(usdxof.price - expectedUsdXof) < 0.05);

  // Deuxième appel : servi depuis le cache sans nouvel appel réseau
  const cachedRes = await adapter.fetchFxAssets();
  assert.equal(fetchCalls, 1);
  assert.equal(cachedRes.status, 'CACHED');
  assert.equal(cachedRes.assets[0].freshnessStatus, 'CACHED');
  assert.equal(cachedRes.assets[0].dataStatus, 'CACHED');
});

test('FinnhubAdapter & FmpAdapter : blocage commercial par défaut puis parsing honnête si licence activée', async () => {
  const prevFinKey = process.env.FINNHUB_API_KEY;
  const prevFinLic = process.env.FINNHUB_COMMERCIAL_LICENSE;
  const prevFmpKey = process.env.FMP_API_KEY;
  const prevFmpLic = process.env.FMP_COMMERCIAL_LICENSE;

  try {
    process.env.FINNHUB_API_KEY = 'fake-finnhub-key';
    delete process.env.FINNHUB_COMMERCIAL_LICENSE;
    process.env.FMP_API_KEY = 'fake-fmp-key';
    delete process.env.FMP_COMMERCIAL_LICENSE;

    const quota = new MarketQuotaGuard();
    const finnhubBlocked = new FinnhubAdapter(quota, async () => new Response('{}'));
    const fmpBlocked = new FmpAdapter(quota, async () => new Response('[]'));

    await assert.rejects(
      () => finnhubBlocked.fetchQuote('AAPL'),
      (err: Error & { code?: string }) => err.code === 'DISPLAY_RESTRICTED'
    );
    await assert.rejects(
      () => fmpBlocked.fetchEodQuote('AAPL'),
      (err: Error & { code?: string }) => err.code === 'DISPLAY_RESTRICTED'
    );

    process.env.FINNHUB_COMMERCIAL_LICENSE = 'true';
    process.env.FMP_COMMERCIAL_LICENSE = 'true';

    const finnhubLive = new FinnhubAdapter(quota, async () =>
      new Response(
        JSON.stringify({
          c: 212.4,
          d: 1.9,
          dp: 0.9,
          h: 213.1,
          l: 210.2,
          pc: 210.5,
          t: Math.floor((Date.now() - 300_000) / 1000),
        }),
        { status: 200 }
      )
    );
    const finQuote = await finnhubLive.fetchQuote('AAPL');
    assert.equal(finQuote.symbol, 'AAPL');
    assert.equal(finQuote.price, 212.4);
    assert.equal(finQuote.freshnessStatus, 'DELAYED');

    const dates = buildRecentDates(5);
    const fmpLive = new FmpAdapter(quota, async () =>
      new Response(
        JSON.stringify(
          dates.map((d, idx) => ({
            date: d,
            close: 205 + idx * 1.5,
            volume: 42_000_000,
          }))
        ),
        { status: 200 }
      )
    );
    const fmpQuote = await fmpLive.fetchEodQuote('AAPL');
    assert.equal(fmpQuote.symbol, 'AAPL');
    assert.equal(fmpQuote.dataStatus, 'HISTORICAL');
    assert.equal(fmpQuote.freshnessStatus, 'END_OF_DAY');
    assert.equal(fmpQuote.history.length, 5);

    const fmp429 = new FmpAdapter(quota, async () => new Response('rate limit', { status: 429 }));
    await assert.rejects(
      () => fmp429.fetchEodQuote('MSFT'),
      (err: Error & { code?: string }) => err.code === 'RATE_LIMITED'
    );
  } finally {
    if (prevFinKey === undefined) delete process.env.FINNHUB_API_KEY;
    else process.env.FINNHUB_API_KEY = prevFinKey;
    if (prevFinLic === undefined) delete process.env.FINNHUB_COMMERCIAL_LICENSE;
    else process.env.FINNHUB_COMMERCIAL_LICENSE = prevFinLic;
    if (prevFmpKey === undefined) delete process.env.FMP_API_KEY;
    else process.env.FMP_API_KEY = prevFmpKey;
    if (prevFmpLic === undefined) delete process.env.FMP_COMMERCIAL_LICENSE;
    else process.env.FMP_COMMERCIAL_LICENSE = prevFmpLic;
  }
});

test('exchangeDirectory : répertorie 23 bourses sur 4 régions et exclut explicitement Stooq', async () => {
  const providers = getProviderAuditCatalog();
  assert.equal(providers.length, 12);
  const stooq = providers.find((p) => p.providerId === 'stooq');
  assert.ok(stooq);
  assert.equal(stooq.tier, 'EXCLUDED');
  assert.equal(stooq.dataStatus, 'EXCLUDED');
  assert.equal(stooq.displayAllowed, false);

  const directory = await buildGlobalMarketsDirectory('demo', 120, {
    fxAssetsOverride: [],
    datasetStore: new ImportedDatasetStore(':memory:'),
  });
  assert.equal(directory.budgetFcfa, 0);
  assert.equal(directory.summary.totalExchanges, 23);
  assert.equal(directory.summary.northAmericaCount, 3);
  assert.equal(directory.summary.europeCount, 6);
  assert.equal(directory.summary.asiaPacificCount, 7);
  assert.equal(directory.summary.africaCount, 7);
  assert.ok(directory.exchanges.some((e) => e.code === 'BRVM' && e.dataStatus === 'DEMO'));
  assert.ok(directory.exchanges.some((e) => e.code === 'EGX' && e.dataStatus === 'NOT_CONFIGURED'));
  assert.ok(directory.exchanges.some((e) => e.code === 'XPAR' && e.region === 'EUROPE'));
  assert.ok(directory.exchanges.some((e) => e.code === 'XTKS' && e.region === 'ASIA_PACIFIC'));

  const liveDirectory = await buildGlobalMarketsDirectory('live', 120, {
    fxAssetsOverride: [],
    datasetStore: new ImportedDatasetStore(':memory:'),
  });
  assert.ok(liveDirectory.exchanges.some((e) => e.code === 'BRVM' && e.dataStatus === 'NOT_CONFIGURED'));
});

test('GreensGeminiCollaborator : protocole 2 agents / 5 étapes, transmission du dossier 12 sections et repli sans clé', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevAlias = process.env.MY_GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;

  try {
    // 1. Sans clé API : GREENS IA reste autonome, Gemini marqué indisponible
    delete process.env.GEMINI_API_KEY;
    delete process.env.MY_GEMINI_API_KEY;
    const blockedOrch = new GreensGeminiCollaborator({ costGuard: new CostGuard() });
    const blockedRes = await blockedOrch.run(buildRichContext());
    assert.equal(blockedRes.protocolVersion, '2-agents-5-steps-v1');
    assert.equal(blockedRes.executionStrategy, 'greens_autonomous_only');
    assert.equal(blockedRes.withoutSecondOpinion, true);
    assert.equal(blockedRes.greensIa.status, 'completed');
    assert.equal(blockedRes.gemini.status, 'unavailable');
    assert.equal(blockedRes.gemini.errorCode, 'MISSING_API_KEY');
    assert.equal(blockedRes.steps.length, 5);

    // 2. Avec clé API + client simulé : étape 2 reçoit le dossier 12 sections et l'analyse GREENS IA
    process.env.GEMINI_API_KEY = 'AIzaFakeKeyCollab2Agents123456';
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';

    const capturedPrompts: Array<{ sys: string; contents: string }> = [];
    const collab = new GreensGeminiCollaborator({
      costGuard: new CostGuard(),
      clientFactory: () => ({
        models: {
          async generateContent(args) {
            const config = (args.config ?? {}) as { systemInstruction?: string };
            capturedPrompts.push({
              sys: String(config.systemInstruction ?? ''),
              contents: String(args.contents ?? ''),
            });
            return {
              text: JSON.stringify(buildGeminiPartnerPayload({ stance: 'Prudent', confidenceScore: 52 })),
            };
          },
        },
      }),
    });

    const okRes = await collab.run(buildRichContext());
    assert.equal(okRes.executionStrategy, 'greens_plus_gemini');
    assert.equal(okRes.withoutSecondOpinion, false);
    assert.equal(capturedPrompts.length, 1);
    assert.ok(capturedPrompts[0].contents.includes('DOSSIER MARCHÉ JSON (12 SECTIONS)'));
    assert.ok(capturedPrompts[0].contents.includes('ANALYSE INITIALE AUTONOME DE GREENS IA'));
    assert.equal(okRes.gemini.status, 'success');
    assert.equal(okRes.confrontation.geminiAvailableForConfrontation, true);
    assert.equal(okRes.confrontation.step3Executed, true);
    assert.equal(okRes.confrontation.step4Executed, true);

    // 3. Test 429 quota épuisé
    const quota429 = new GreensGeminiCollaborator({
      costGuard: new CostGuard(),
      clientFactory: () => ({
        models: {
          async generateContent() {
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
        },
      }),
    });
    const quota429Res = await quota429.run(buildRichContext());
    assert.equal(quota429Res.executionStrategy, 'greens_autonomous_only');
    assert.equal(quota429Res.gemini.status, 'rate_limited');
    assert.equal(quota429Res.greensIa.status, 'completed');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevAlias === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAlias;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});

test('testGeminiConnectivity : ne simule jamais Succès sans clé, expose strictement 2 agents [greens_ia, gemini] et détecte un vrai appel live', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevAlias = process.env.MY_GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.MY_GEMINI_API_KEY;
    const noKey = await testGeminiConnectivity({ costGuard: new CostGuard() });
    assert.equal(noKey.overallStatus, 'unavailable');
    assert.equal(noKey.geminiLiveCallExecuted, false);
    assert.equal(noKey.geminiSucceeded, false);
    assert.equal(noKey.errorCode, 'MISSING_API_KEY');
    assert.deepEqual(
      noKey.providers.map((p) => p.id),
      ['greens_ia', 'gemini']
    );

    const liveOk = await testGeminiConnectivity({
      apiKey: 'AIzaFakeTestLiveKey123456',
      costGuard: new CostGuard(),
      clientFactory: () => ({
        models: {
          async generateContent() {
            return { text: '{"ok":true,"service":"greens-ai"}' };
          },
        },
      }),
    });
    assert.equal(liveOk.overallStatus, 'operational');
    assert.equal(liveOk.geminiLiveCallExecuted, true);
    assert.equal(liveOk.geminiSucceeded, true);
    assert.ok(liveOk.responsePreview?.includes('greens-ai'));
    assert.equal(liveOk.providers.length, 2);
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevAlias === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAlias;
  }
});

test('testGeminiConnectivity : bascule automatiquement vers gemini-3.1-flash-lite si le modèle primaire renvoie 503 UNAVAILABLE', async () => {
  const calls: string[] = [];
  const res = await testGeminiConnectivity({
    apiKey: 'AIzaFakeFallbackKey123456',
    modelName: 'gemini-4-hydrogen',
    costGuard: new CostGuard(),
    clientFactory: () => ({
      models: {
        async generateContent(args) {
          const m = String(args.model ?? '');
          calls.push(m);
          if (m === 'gemini-4-hydrogen') {
            throw new Error('503 UNAVAILABLE: model overloaded');
          }
          return { text: '{"ok":true,"service":"greens-ai"}' };
        },
      },
    }),
  });
  assert.deepEqual(calls, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
  assert.equal(res.overallStatus, 'operational');
  assert.equal(res.modelName, 'gemini-3.1-flash-lite');
  assert.equal(res.geminiSucceeded, true);
});

test('Routes HTTP : GET /api/markets/directory, POST /api/ai/test et POST /api/ai/analyze (2 agents sur FX BCE sans MARKET_DATA_API_KEY)', async () => {
  const prevPass = process.env.ADMIN_PASSCODE;
  const prevSetup = process.env.BOOTSTRAP_SETUP_TOKEN;
  const prevMarketKey = process.env.MARKET_DATA_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAliasKey = process.env.MY_GEMINI_API_KEY;
  delete process.env.ADMIN_PASSCODE;
  process.env.BOOTSTRAP_SETUP_TOKEN = 'test-2ag-bootstrap-token-2026';
  delete process.env.MARKET_DATA_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.MY_GEMINI_API_KEY;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'greens-2ag-http-'));
  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  await store.init();
  const authService = new AuthService(store);
  const datasetStore = new ImportedDatasetStore(':memory:');

  const originalFetch = globalThis.fetch;
  const dates = buildRecentDates(8);
  const rates: Record<string, Record<string, number>> = {};
  dates.forEach((d, idx) => {
    rates[d] = {
      USD: Number((1.08 + idx * 0.002).toFixed(4)),
      ZAR: 19.6,
      JPY: 162.1,
      GBP: 0.856,
      CHF: 0.962,
      CAD: 1.482,
      AUD: 1.645,
      CNY: 7.86,
      INR: 90.4,
      KRW: 1472,
    };
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return originalFetch(input, init);
    }
    if (url.includes('api.frankfurter.dev')) {
      return new Response(JSON.stringify({ base: 'EUR', rates }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  }) as typeof fetch;

  const router = createApiRouter({ store, authService, datasetStore });
  const srv = await startTestServer(router);

  try {
    // 1. Annuaire public 23 bourses + FX BCE live sans clé
    const dirRes = await fetch(`${srv.baseUrl}/markets/directory`);
    assert.equal(dirRes.status, 200);
    const dirBody = (await dirRes.json()) as {
      summary: { totalExchanges: number; liveFxCount: number };
      providers: Array<{ providerId: string; tier: string }>;
    };
    assert.equal(dirBody.summary.totalExchanges, 23);
    assert.equal(dirBody.summary.liveFxCount, 12);
    assert.equal(
      dirBody.providers.find((p) => p.providerId === 'stooq')?.tier,
      'EXCLUDED'
    );

    // 2. Auth requise pour /api/ai/test et /api/ai/analyze
    const unauthTest = await fetch(`${srv.baseUrl}/ai/test`, { method: 'POST' });
    assert.equal(unauthTest.status, 401);

    const bootRes = await fetch(`${srv.baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'Ops-Afrique-2026!',
        setupToken: 'test-2ag-bootstrap-token-2026',
      }),
    });
    assert.equal(bootRes.status, 200);
    const { token } = (await bootRes.json()) as { token: string };

    // 3. POST /api/ai/test sans GEMINI_API_KEY => honnêtement indisponible (2 agents uniquement)
    const aiTestRes = await fetch(`${srv.baseUrl}/ai/test`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(aiTestRes.status, 200);
    const aiTestBody = (await aiTestRes.json()) as {
      overallStatus: string;
      geminiLiveCallExecuted: boolean;
      errorCode: string;
      providers: Array<{ id: string }>;
    };
    assert.equal(aiTestBody.overallStatus, 'unavailable');
    assert.equal(aiTestBody.geminiLiveCallExecuted, false);
    assert.equal(aiTestBody.errorCode, 'MISSING_API_KEY');
    assert.deepEqual(
      aiTestBody.providers.map((p) => p.id),
      ['greens_ia', 'gemini']
    );

    // 4. POST /api/ai/analyze sur USDXOF (résolu via Frankfurter BCE !)
    const analyzeRes = await fetch(`${srv.baseUrl}/ai/analyze`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        symbol: 'USDXOF',
        horizon: 'moyen_terme',
        focus: 'macro',
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = (await analyzeRes.json()) as { record: HistoricalAnalysisRecord };
    assert.equal(analyzeBody.record.symbol, 'USDXOF');
    assert.equal(analyzeBody.record.isDemoPrice, false);
    assert.equal(analyzeBody.record.collaborativeReport.protocolVersion, '2-agents-5-steps-v1');
    assert.equal(analyzeBody.record.collaborativeReport.steps.length, 5);
    assert.equal(analyzeBody.record.collaborativeReport.executionStrategy, 'greens_autonomous_only');
    assert.equal(analyzeBody.record.collaborativeReport.withoutSecondOpinion, true);
  } finally {
    globalThis.fetch = originalFetch;
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
    if (prevPass !== undefined) process.env.ADMIN_PASSCODE = prevPass;
    if (prevSetup === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevSetup;
    if (prevMarketKey !== undefined) process.env.MARKET_DATA_API_KEY = prevMarketKey;
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAliasKey !== undefined) process.env.MY_GEMINI_API_KEY = prevAliasKey;
  }
});

test('GreensGeminiCollaborator : respecte MULTI_AGENT_EXECUTION_MODE=quota_saver (1 appel), résout MY_GEMINI_API_KEY et masque les jetons AQ.*', async () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAliasKey = process.env.MY_GEMINI_API_KEY;
  const prevExecMode = process.env.MULTI_AGENT_EXECUTION_MODE;

  try {
    delete process.env.GEMINI_API_KEY;
    process.env.MY_GEMINI_API_KEY = 'AQ.FakeTestTokenPrefix1234567890abcd';
    process.env.MULTI_AGENT_EXECUTION_MODE = 'quota_saver';

    const redacted = redactSensitiveText(
      'Erreur MY_GEMINI_API_KEY=AQ.FakeTestTokenPrefix1234567890abcd'
    );
    assert.equal(redacted.includes('AQ.FakeTestTokenPrefix1234567890abcd'), false);
    assert.ok(redacted.includes('[REDACTED]'));

    let callsCount = 0;
    const collab = new GreensGeminiCollaborator({
      costGuard: new CostGuard(),
      clientFactory: () => ({
        models: {
          async generateContent() {
            callsCount += 1;
            return { text: JSON.stringify(buildGeminiPartnerPayload()) };
          },
        },
      }),
    });

    const res = await collab.run(buildRichContext());
    assert.equal(callsCount, 1);
    assert.equal(res.executionStrategy, 'greens_plus_gemini');
    assert.equal(res.dossierJson.request_parameters.executionMode, 'quota_saver');
    assert.equal(res.greensIa.status, 'completed');
    assert.equal(res.gemini.status, 'success');
  } finally {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAliasKey === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAliasKey;
    if (prevExecMode === undefined) delete process.env.MULTI_AGENT_EXECUTION_MODE;
    else process.env.MULTI_AGENT_EXECUTION_MODE = prevExecMode;
  }
});
