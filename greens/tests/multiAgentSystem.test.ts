import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type {
  HistoricalAnalysisRecord,
  MarketAsset,
  OhlcvCandle,
} from '../src/shared/types.ts';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { AIProviderManager } from '../src/server/services/ai/AIProviderManager.ts';
import { CostGuard } from '../src/server/services/ai/CostGuard.ts';
import { GreensGeminiCollaborator } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import { GreensIaEngine } from '../src/server/services/ai/GreensIaEngine.ts';
import { computeTechnicalIndicatorsForAsset } from '../src/server/services/ai/technicalIndicators.ts';
import type { AIAnalysisContext } from '../src/server/services/ai/types.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import { provisionTestAdmin, TEST_ADMIN_LOGIN_BODY } from './helpers/testAdmin.ts';

function buildOhlcvSeries(
  count: number,
  mode: 'mild_up' | 'sideways' | 'down' = 'mild_up'
): OhlcvCandle[] {
  const candles: OhlcvCandle[] = [];
  const startMs = Date.now() - (count + 1) * 86_400_000;
  let price = 22000;

  for (let i = 0; i < count; i += 1) {
    const dt = new Date(startMs + (i + 1) * 86_400_000);
    const iso = dt.toISOString();
    const osc = Math.sin(i * 0.9) * 140;
    const drift = mode === 'mild_up' ? 35 : mode === 'down' ? -60 : 0;
    const open = price;
    const close = Math.max(100, Number((open + drift + osc).toFixed(2)));
    const high = Number((Math.max(open, close) + 120).toFixed(2));
    const low = Number((Math.min(open, close) - 110).toFixed(2));
    candles.push({
      timestamp: iso,
      date: iso.slice(0, 10),
      open,
      high,
      low,
      close,
      volume: 10000 + (i % 7) * 1200,
    });
    price = close;
  }
  return candles;
}

function buildCsvFromCandles(candles: OhlcvCandle[], delimiter = ','): string {
  const header = ['time', 'open', 'high', 'low', 'close', 'volume'].join(delimiter);
  const rows = candles.map((c) =>
    [c.date, c.open, c.high, c.low, c.close, c.volume ?? 0].join(delimiter)
  );
  return [header, ...rows].join('\n');
}

function buildAssetWithBars(count: number, mode: 'mild_up' | 'sideways' | 'down' = 'mild_up'): MarketAsset {
  const candles = buildOhlcvSeries(count, mode);
  const latest = candles[candles.length - 1];
  const prev = candles.length > 1 ? candles[candles.length - 2] : latest;
  const change = Number((latest.close - prev.close).toFixed(2));
  const changePercent = Number(((change / prev.close) * 100).toFixed(2));
  return {
    symbol: 'SNTS.BRVM',
    name: 'Sonatel SA',
    region: 'BRVM',
    exchange: 'BRVM (Abidjan)',
    exchangeCode: 'BRVM',
    geographicRegion: 'AFRICA',
    category: 'ACTION',
    currency: 'XOF',
    price: latest.close,
    change,
    changePercent,
    dayHigh: latest.high,
    dayLow: latest.low,
    volumeLabel: `${latest.volume ?? 0} (CSV)`,
    isDemo: false,
    provider: 'TradingView / Export CSV OHLCV',
    dataType: 'imported_ohlcv',
    freshnessStatus: 'IMPORTED',
    dataStatus: 'IMPORTED',
    dataSourceLabel: 'TradingView / Export CSV OHLCV (1D)',
    interval: '1D',
    lastUpdated: latest.timestamp,
    sourceTimestamp: latest.timestamp,
    fetchedAt: new Date().toISOString(),
    candles,
    history: candles.map((c) => ({ date: c.date, value: c.close, volume: c.volume })),
  };
}

function buildContext(
  barCount = 40,
  mode: 'mild_up' | 'sideways' | 'down' = 'mild_up',
  overrides: Partial<AIAnalysisContext> = {}
): AIAnalysisContext {
  const asset = buildAssetWithBars(barCount, mode);
  return {
    request: {
      symbol: asset.symbol,
      horizon: 'moyen_terme',
      focus: 'technique',
      customQuestion: 'Quelle est la solidité de la tendance ?',
    },
    asset,
    relatedNews: [
      {
        id: 'news-real-1',
        title: 'Sonatel publie ses résultats opérationnels T1 en zone UEMOA',
        summary: 'Croissance mesurée du chiffre d’affaires data mobile.',
        source: 'Agence Ecofin',
        publishedAt: new Date(Date.now() - 86_400_000).toISOString(),
        url: 'https://www.agenceecofin.com/telecoms/sonatel-t1-test',
        region: 'BRVM',
        relatedSymbols: ['SNTS.BRVM'],
        sentimentTag: 'Positif',
        isDemo: false,
        isAssetSpecificMatch: true,
      },
    ],
    newsDataMode: 'live',
    ...overrides,
  };
}

function buildGeminiStep2Json(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    stance: 'Neutre',
    timeHorizon: 'Moyen terme (1 à 6 mois)',
    confidenceScore: 68,
    uncertaintyScore: 44,
    executiveSummary:
      'Seconde opinion structurée : dynamique observée sur la série importée sans extrapolation fondamentale.',
    newsSentimentSummary: 'Dépêche Agence Ecofin favorable sur le segment data mobile.',
    marketPerformanceSummary: 'Variation suivie sur 40 bougies journalières OHLCV.',
    bullishFactors: ['Soutien relatif sur la fenêtre journalière'],
    riskFactors: ['Risque de liquidité sur carnet BRVM et absence de comptes audités'],
    contradictoryEvidence: ['Ratios fondamentaux non fournis dans le dossier'],
    assumptions: ['Maintien de la parité XOF/EUR et de la liquidité habituelle'],
    missingData: ['PER, BNA et flux de trésorerie indisponibles'],
    regionalContext: 'Zone UEMOA à politique monétaire BCEAO.',
    dataLimitations: ['Série issue d’un export CSV OHLCV importé'],
    scenario: 'Poursuite de la consolidation entre support et résistance observés.',
    expectedDirectionOrThreshold: 'Surveillance du support technique calculé par GREENS IA.',
    invalidationConditions: ['Clôture nette sous le support observé'],
    citedSources: ['https://www.agenceecofin.com/telecoms/sonatel-t1-test'],
    verifiedFactsUsed: ['Série CSV OHLCV 40 barres en XOF'],
    calculatedMetricsReferenced: ['RSI 14 et SMA 20 calculés par GREENS IA'],
    alternativeScenarios: ['Consolidation prolongée en cas de baisse des volumes'],
    inconsistenciesDetected: ['Aucune donnée fondamentale auditée dans le dossier'],
    riskIndicators: [
      { label: 'Volatilité', level: 'Modéré', score: 42, rationale: 'Amplitude mesurée.' },
      { label: 'Liquidité', level: 'Élevé', score: 66, rationale: 'Carnet BRVM étroit.' },
      { label: 'Macro', level: 'Faible', score: 30, rationale: 'Ancrage XOF/EUR.' },
      { label: 'Incertitude', level: 'Modéré', score: 48, rationale: 'Fondamentaux absents.' },
    ],
    ...overrides,
  });
}

test('computeTechnicalIndicatorsForAsset : renvoie null + raisons explicites sur série courte et calcule SMA/RSI/MACD/Bollinger/ATR sur 40 barres', () => {
  const shortAsset = buildAssetWithBars(4);
  const shortInd = computeTechnicalIndicatorsForAsset(shortAsset);
  assert.equal(shortInd.barCount, 4);
  assert.equal(shortInd.sma20, null);
  assert.equal(shortInd.rsi14, null);
  assert.equal(shortInd.macd, null);
  assert.equal(shortInd.bollinger20, null);
  assert.equal(shortInd.atr14, null);
  assert.equal(shortInd.trendDirection, 'Données insuffisantes');
  assert.ok(shortInd.insufficientIndicators.some((m) => m.includes('SMA 20')));
  assert.ok(shortInd.insufficientIndicators.some((m) => m.includes('RSI 14')));
  assert.ok(shortInd.insufficientIndicators.some((m) => m.includes('MACD')));

  const fullAsset = buildAssetWithBars(40, 'mild_up');
  const fullInd = computeTechnicalIndicatorsForAsset(fullAsset);
  assert.equal(fullInd.barCount, 40);
  assert.equal(typeof fullInd.sma20, 'number');
  assert.equal(fullInd.sma50, null);
  assert.equal(fullInd.sma200, null);
  assert.equal(typeof fullInd.ema12, 'number');
  assert.equal(typeof fullInd.ema26, 'number');
  assert.ok(fullInd.rsi14 !== null && fullInd.rsi14 >= 0 && fullInd.rsi14 <= 100);
  assert.ok(fullInd.macd !== null && typeof fullInd.macd.histogram === 'number');
  assert.ok(fullInd.bollinger20 !== null && fullInd.bollinger20.upper > fullInd.bollinger20.lower);
  assert.ok(fullInd.atr14 !== null && fullInd.atr14 > 0);
  assert.ok(fullInd.volatilityAnnualizedPercent !== null && fullInd.volatilityAnnualizedPercent > 0);
  assert.ok(fullInd.maxDrawdownPercent !== null && fullInd.maxDrawdownPercent >= 0);
  // Supports sous le cours, résistances au-dessus (une série haussière à ses plus hauts peut n'en avoir aucune).
  assert.ok(fullInd.supportLevels.length + fullInd.resistanceLevels.length > 0);
  assert.ok(fullInd.supportLevels.every((v) => v < fullInd.latestClose!));
  assert.ok(fullInd.resistanceLevels.every((v) => v > fullInd.latestClose!));
  assert.ok(fullInd.volumeAverage20 !== null && fullInd.volumeRatio !== null);
});

test('GreensIaEngine : génère un Dossier Marché JSON en 12 sections avec fondamentaux « Données indisponibles »', () => {
  const engine = new GreensIaEngine();
  const { dossierJson, greensIa, validationBlocked } = engine.runStep1(buildContext(40), 'full');
  assert.equal(validationBlocked, false);
  assert.equal(greensIa.agentId, 'greens_ia');
  assert.equal(greensIa.status, 'completed');

  const expectedSections = [
    'metadata',
    'asset_identity',
    'quote_summary',
    'provenance',
    'historical_series_summary',
    'technical_indicators',
    'fundamental_data',
    'macro_context',
    'news_sources',
    'data_quality_validation',
    'tradingview_comparison_if_present',
    'request_parameters',
  ];
  assert.deepEqual(Object.keys(dossierJson).sort(), expectedSections.sort());
  assert.equal(dossierJson.fundamental_data.available, false);
  assert.equal(dossierJson.fundamental_data.statusLabel, 'Données indisponibles');
  assert.equal(dossierJson.fundamental_data.metrics.peRatio, 'Données indisponibles');
  assert.equal(dossierJson.provenance.freshnessStatus, 'IMPORTED');
});

test('GreensGeminiCollaborator : protocole 5 étapes, rejet contradiction RSI & URL inventée, et anti-inflation de confiance', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevAlias = process.env.MY_GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;

  try {
    delete process.env.MY_GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'AIzaSyFakeCollabTestKey123456789';
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';

    // Série sideways pour garantir RSI(14) < 58
    const sidewaysCtx = buildContext(40, 'sideways');
    const engine = new GreensIaEngine();
    const previewStep1 = engine.runStep1(sidewaysCtx, 'full');
    assert.ok(
      previewStep1.greensIa.indicators.rsi14 !== null &&
        previewStep1.greensIa.indicators.rsi14 < 58,
      `RSI attendu < 58 pour le test, obtenu ${previewStep1.greensIa.indicators.rsi14}`
    );

    const collab = new GreensGeminiCollaborator({
      costGuard: new CostGuard({ budgetFcfa: 0 }),
      clientFactory: () => ({
        models: {
          async generateContent() {
            return {
              text: buildGeminiStep2Json({
                stance: previewStep1.greensIa.stance,
                confidenceScore: 95,
                executiveSummary: 'Le titre est en fort surachat selon notre lecture.',
                citedSources: [
                  'https://www.agenceecofin.com/telecoms/sonatel-t1-test',
                  'https://source-hallucinee.exemple/fake',
                ],
              }),
            };
          },
        },
      }),
    });

    const result = await collab.run(sidewaysCtx);
    assert.equal(result.protocolVersion, '2-agents-5-steps-v1');
    assert.equal(result.executionStrategy, 'greens_plus_gemini');
    assert.equal(result.withoutSecondOpinion, false);
    assert.equal(result.budgetFcfa, 0);
    assert.equal(result.totalSpentFcfa, 0);
    assert.equal(result.steps.length, 5);
    assert.ok(result.steps.every((s) => s.status === 'completed'));

    // Anti-inflation bloquée (Gemini proposait 95 en accord)
    assert.equal(result.confrontation.confidenceInflationBlocked, true);
    assert.ok(result.confrontation.finalConfidenceScore <= result.greensIa.confidenceScore);

    // Contradiction RSI surachat rejetée + URL inventée rejetée
    assert.ok(
      result.confrontation.rejectedFromGemini.some(
        (r) => r.category === 'calculation_based' && r.claim.includes('surachat')
      ),
      'Une affirmation de surachat contredite par RSI < 58 doit être rejetée'
    );
    assert.ok(
      result.confrontation.rejectedFromGemini.some(
        (r) => r.category === 'unverified_source' && r.claim.includes('source-hallucinee.exemple')
      ),
      'Une URL hors dossier doit être rejetée'
    );
    assert.ok(result.finalReport.confidenceScore < result.greensIa.confidenceScore);
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevAlias === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAlias;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});

test('GreensGeminiCollaborator : bascule 503 vers gemini-3.1-flash-lite, MY_GEMINI_API_KEY, quota_saver et repli gracieux sans seconde opinion', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevAlias = process.env.MY_GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;
  const prevExecMode = process.env.MULTI_AGENT_EXECUTION_MODE;

  try {
    // 1. Sans clé : repli gracieux "Analyse sans seconde opinion (Gemini indisponible)"
    delete process.env.GEMINI_API_KEY;
    delete process.env.MY_GEMINI_API_KEY;
    const collabNoKey = new GreensGeminiCollaborator({ costGuard: new CostGuard({ budgetFcfa: 0 }) });
    const resNoKey = await collabNoKey.run(buildContext(40));
    assert.equal(resNoKey.executionStrategy, 'greens_autonomous_only');
    assert.equal(resNoKey.withoutSecondOpinion, true);
    assert.equal(resNoKey.greensIa.status, 'completed');
    assert.equal(resNoKey.gemini.status, 'unavailable');
    assert.equal(resNoKey.steps[1].status, 'unavailable');
    assert.match(resNoKey.steps[4].detail, /Analyse sans seconde opinion \(Gemini indisponible\)/);

    // 2. MY_GEMINI_API_KEY + quota_saver + bascule 503 vers gemini-3.1-flash-lite
    process.env.MY_GEMINI_API_KEY = 'AQ.FakeCollabToken1234567890abcdef';
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
    process.env.MULTI_AGENT_EXECUTION_MODE = 'quota_saver';

    const calledModels: string[] = [];
    const collabFallback = new GreensGeminiCollaborator({
      costGuard: new CostGuard({ budgetFcfa: 0 }),
      clientFactory: () => ({
        models: {
          async generateContent(args) {
            const m = String(args.model ?? '');
            calledModels.push(m);
            if (m === 'gemini-4-hydrogen') {
              throw new Error('503 UNAVAILABLE: overloaded');
            }
            return { text: buildGeminiStep2Json({ stance: 'Prudent', confidenceScore: 55 }) };
          },
        },
      }),
    });
    const resFallback = await collabFallback.run(buildContext(40));
    assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    assert.equal(resFallback.gemini.status, 'success');
    assert.equal(resFallback.gemini.modelName, 'gemini-3.1-flash-lite');
    assert.equal(resFallback.dossierJson.request_parameters.executionMode, 'quota_saver');

    // 3. HTTP 429 : suspend Gemini et renvoie analyse autonome GREENS IA
    const guard429 = new CostGuard({ budgetFcfa: 0 });
    let calls429 = 0;
    const collab429 = new GreensGeminiCollaborator({
      costGuard: guard429,
      clientFactory: () => ({
        models: {
          async generateContent() {
            calls429 += 1;
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
        },
      }),
    });
    const first429 = await collab429.run(buildContext(40));
    assert.equal(calls429, 1);
    assert.equal(first429.withoutSecondOpinion, true);
    assert.equal(first429.gemini.status, 'rate_limited');
    assert.equal(first429.greensIa.status, 'completed');

    const second429 = await collab429.run(buildContext(40));
    assert.equal(calls429, 1, 'CostGuard doit bloquer le second appel sans contacter Gemini');
    assert.equal(second429.gemini.status, 'rate_limited');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevAlias === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAlias;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
    if (prevExecMode === undefined) delete process.env.MULTI_AGENT_EXECUTION_MODE;
    else process.env.MULTI_AGENT_EXECUTION_MODE = prevExecMode;
  }
});

test('POST /api/ai/analyze orchestre et persiste collaborativeReport 2 agents / 5 étapes sur un CSV OHLCV importé', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'greens-collab-api-'));
  const prevEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    MY_GEMINI_API_KEY: process.env.MY_GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    AI_BUDGET_FCFA: process.env.AI_BUDGET_FCFA,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
    GEMINI_FREE_RPM_LIMIT: process.env.GEMINI_FREE_RPM_LIMIT,
  };

  delete process.env.MY_GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'AIzaSyFakeCollabRouteKey123456';
  process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
  process.env.AI_BUDGET_FCFA = '0';
  process.env.SESSION_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.ADMIN_PASSCODE = 'X9kP!mQ7#vR4tZ8@';
  process.env.GEMINI_FREE_RPM_LIMIT = '15';

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return originalFetch(input, init);
    }
    return new Response(JSON.stringify({ base: 'EUR', rates: {} }), { status: 200 });
  }) as typeof fetch;

  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  await store.init();
  const authService = new AuthService(store);
  await provisionTestAdmin(authService);
  const datasetStore = new ImportedDatasetStore(':memory:');
  const guard = new CostGuard({ budgetFcfa: 0 });
  const collaborator = new GreensGeminiCollaborator({
    costGuard: guard,
    clientFactory: () => ({
      models: {
        async generateContent() {
          return { text: buildGeminiStep2Json({ stance: 'Neutre', confidenceScore: 60 }) };
        },
      },
    }),
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createApiRouter({
      store,
      authService,
      datasetStore,
      aiManager: new AIProviderManager({ costGuard: guard }),
      collaborator,
    })
  );

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: TEST_ADMIN_LOGIN_BODY,
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    const csvText = buildCsvFromCandles(buildOhlcvSeries(40, 'mild_up'));
    const importRes = await fetch(`${baseUrl}/markets/import-csv`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'SNTS.BRVM',
        name: 'Sonatel SA',
        currency: 'XOF',
        interval: '1D',
        csvText,
      }),
    });
    assert.equal(importRes.status, 200);

    const analyzeRes = await fetch(`${baseUrl}/ai/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'SNTS.BRVM',
        horizon: 'moyen_terme',
        focus: 'technique',
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const body = (await analyzeRes.json()) as { record: HistoricalAnalysisRecord };
    assert.equal(body.record.collaborativeReport.protocolVersion, '2-agents-5-steps-v1');
    assert.equal(body.record.collaborativeReport.steps.length, 5);
    assert.equal(body.record.greensIa.provider, 'greens_ia');
    assert.equal(body.record.greensIa.status, 'success');
    assert.equal(body.record.gemini.provider, 'gemini');
    assert.equal(body.record.gemini.status, 'success');
    assert.equal(body.record.isDemoPrice, false);

    const stored = await store.getAnalysisById(body.record.id);
    assert.equal(stored?.collaborativeReport.protocolVersion, '2-agents-5-steps-v1');
    assert.equal(stored?.greensIa.provider, 'greens_ia');
    assert.equal('claude' in (body.record as unknown as Record<string, unknown>), false);
    assert.equal('openai' in (body.record as unknown as Record<string, unknown>), false);
  } finally {
    globalThis.fetch = originalFetch;
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
