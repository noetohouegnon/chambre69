import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import { parseTradingViewOhlcvCsv } from '../src/server/providers/market/tradingViewCsvParser.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { AIProviderManager } from '../src/server/services/ai/AIProviderManager.ts';
import { CostGuard } from '../src/server/services/ai/CostGuard.ts';
import { GeminiProvider } from '../src/server/services/ai/GeminiProvider.ts';
import { computeTechnicalIndicatorsForAsset } from '../src/server/services/ai/technicalIndicators.ts';
import type { AIAnalysisContext } from '../src/server/services/ai/types.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { evaluateTradingViewComparison } from '../src/server/services/market/tradingViewComparison.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import type { TradingViewComparisonRecord } from '../src/shared/types.ts';
import { provisionTestAdmin, TEST_ADMIN_LOGIN_BODY } from './helpers/testAdmin.ts';

function buildSampleContext(): AIAnalysisContext {
  return {
    request: {
      symbol: 'SNTS.BRVM',
      horizon: 'moyen_terme',
      focus: 'fondamental',
    },
    asset: {
      symbol: 'SNTS.BRVM',
      name: 'Sonatel SA',
      region: 'BRVM',
      exchange: 'BRVM',
      category: 'ACTION',
      currency: 'XOF',
      price: 18500,
      change: 150,
      changePercent: 0.82,
      dayHigh: 18600,
      dayLow: 18350,
      volumeLabel: '12 450 titres',
      isDemo: true,
      dataSourceLabel: 'Jeu de démonstration Greens',
      lastUpdated: '2026-04-01T10:00:00.000Z',
      history: [
        { date: '2026-03-28', value: 18200 },
        { date: '2026-03-31', value: 18350 },
        { date: '2026-04-01', value: 18500 },
      ],
    },
    relatedNews: [
      {
        id: 'n1',
        title: 'Sonatel confirme ses investissements fibre sur la zone UEMOA',
        summary: 'Déploiement réseau et croissance du trafic data.',
        source: 'Agence Ecofin',
        publishedAt: '2026-04-01T08:00:00.000Z',
        url: 'https://www.agenceecofin.com/telecoms/sonatel-uemoa-fibre',
        region: 'BRVM',
        relatedSymbols: ['SNTS.BRVM'],
        sentimentTag: 'Positif',
        isDemo: false,
        isAssetSpecificMatch: true,
      },
    ],
    newsDataMode: 'live',
  };
}

function buildValidAiJsonPayload(): string {
  return JSON.stringify({
    stance: 'Constructif',
    timeHorizon: 'Moyen terme (1 à 6 mois)',
    confidenceScore: 62,
    uncertaintyScore: 38,
    executiveSummary: 'Lecture factuelle positive appuyée sur la progression récente du titre.',
    newsSentimentSummary: 'Dépêche spécifique favorable sur le déploiement fibre UEMOA.',
    marketPerformanceSummary: 'Hausse de +0,82 % à 18 500 XOF sur la dernière séance observée.',
    scenario: 'Poursuite graduelle de la consolidation haussière au-dessus de 18 000 XOF.',
    expectedDirectionOrThreshold: 'Maintien au-dessus de 18 000 XOF sur 3 mois.',
    invalidationConditions: ['Clôture durable sous 17 800 XOF'],
    bullishFactors: ['Extension fibre UEMOA documentée'],
    riskFactors: ['Liquidité modérée sur le carnet BRVM'],
    contradictoryEvidence: ['Absence de comptes trimestriels audités complets dans le dossier'],
    assumptions: ['Stabilité réglementaire et parité XOF/EUR inchangée'],
    missingData: ['Résultats détaillés par filiale non fournis dans le dossier'],
    regionalContext: 'Zone UEMOA à politique monétaire stable.',
    dataLimitations: ['Série limitée à 3 points de clôture'],
    citedSources: ['https://www.agenceecofin.com/telecoms/sonatel-uemoa-fibre'],
    riskIndicators: [
      { label: 'Volatilité de marché', level: 'Faible', score: 28, rationale: 'Amplitude réduite.' },
      { label: 'Risque de liquidité', level: 'Modéré', score: 52, rationale: 'Carnet BRVM étroit.' },
      { label: 'Risque macroéconomique & change', level: 'Faible', score: 25, rationale: 'Ancrage XOF/EUR.' },
      { label: 'Incertitude analytique', level: 'Modéré', score: 45, rationale: 'Historique court.' },
    ],
  });
}

function makeCsv(count: number, delimiter = ',', includeIndicators = false, priceOffset = 0): string {
  const cols = ['time', 'open', 'high', 'low', 'close', 'Volume'];
  if (includeIndicators) {
    cols.push('SMA 20', 'RSI 14', 'MACD');
  }
  const lines = [cols.join(delimiter)];
  const start = Date.now() - (count + 2) * 86_400_000;
  for (let i = 0; i < count; i += 1) {
    const date = new Date(start + (i + 1) * 86_400_000).toISOString().slice(0, 10);
    const base = 100 + i * 0.4 + Math.sin(i * 0.6) * 1.2 + priceOffset;
    const open = Number((base - 0.3).toFixed(2));
    const close = Number(base.toFixed(2));
    const high = Number((Math.max(open, close) + 0.8).toFixed(2));
    const low = Number((Math.min(open, close) - 0.7).toFixed(2));
    const row: Array<string | number> = [date, open, high, low, close, 5000 + i * 100];
    if (includeIndicators) {
      row.push(i >= 19 ? Number((base - 2).toFixed(2)) : '', i >= 14 ? 54.5 : '', i >= 34 ? 0.85 : '');
    }
    lines.push(row.join(delimiter));
  }
  return lines.join('\n');
}

test('CostGuard applique strictement le duo [greens_ia, gemini], bloque les modèles payants et respecte RPM', async () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAlias = process.env.MY_GEMINI_API_KEY;
  const prevGeminiModel = process.env.GEMINI_MODEL;
  const prevRpm = process.env.GEMINI_FREE_RPM_LIMIT;
  const prevRpd = process.env.GEMINI_FREE_RPD_LIMIT;

  try {
    delete process.env.MY_GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'AIzaSyFakeTestGeminiKeyForUnitChecks123456';
    process.env.GEMINI_FREE_RPM_LIMIT = '2';
    process.env.GEMINI_FREE_RPD_LIMIT = '5';

    let sdkCalls = 0;
    const fakeClientFactory = () => ({
      models: {
        async generateContent() {
          sdkCalls += 1;
          return { text: buildValidAiJsonPayload() };
        },
      },
    });

    // 1. Modèle payant bloqué sans appel SDK
    process.env.GEMINI_MODEL = 'gemini-4-neon';
    const guard1 = new CostGuard({ budgetFcfa: 0 });
    const paidGemini = new GeminiProvider({ costGuard: guard1, clientFactory: fakeClientFactory });
    const paidRes = await paidGemini.analyze(buildSampleContext());
    assert.equal(sdkCalls, 0);
    assert.equal(paidRes.status, 'unavailable');
    assert.equal(paidRes.providerStatusCode, 'PAID_BLOCKED');

    // 2. Modèle gratuit autorisé + limite RPM=2
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
    const guard2 = new CostGuard({ budgetFcfa: 0 });
    const freeGemini = new GeminiProvider({ costGuard: guard2, clientFactory: fakeClientFactory });
    const manager = new AIProviderManager({ costGuard: guard2, geminiProvider: freeGemini });

    const r1 = await freeGemini.analyze(buildSampleContext());
    const r2 = await freeGemini.analyze(buildSampleContext());
    const r3 = await freeGemini.analyze(buildSampleContext());

    assert.equal(r1.status, 'success');
    assert.equal(r1.costFcfa, 0);
    assert.equal(r2.status, 'success');
    assert.equal(sdkCalls, 2);
    assert.equal(r3.status, 'rate_limited');
    assert.equal(r3.providerStatusCode, 'QUOTA_EXHAUSTED');

    const snap = manager.getGovernanceSnapshot();
    assert.deepEqual(
      snap.providers.map((p) => p.id),
      ['greens_ia', 'gemini']
    );
    assert.equal(snap.budgetFcfa, 0);
    assert.equal(snap.totalSpentFcfa, 0);
    assert.equal(snap.paidCallsBlocked, true);
    assert.equal(snap.paidFallbackAllowed, false);
    assert.equal(snap.paidSearchToolsAllowed, false);
    assert.equal(snap.maxRetriesAllowed, 0);
    assert.equal(snap.providers[0].statusCode, 'AUTONOMOUS_ENGINE');
    assert.equal(snap.providers[1].statusCode, 'QUOTA_EXHAUSTED');
  } finally {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAlias === undefined) delete process.env.MY_GEMINI_API_KEY;
    else process.env.MY_GEMINI_API_KEY = prevAlias;
    if (prevGeminiModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevGeminiModel;
    if (prevRpm === undefined) delete process.env.GEMINI_FREE_RPM_LIMIT;
    else process.env.GEMINI_FREE_RPM_LIMIT = prevRpm;
    if (prevRpd === undefined) delete process.env.GEMINI_FREE_RPD_LIMIT;
    else process.env.GEMINI_FREE_RPD_LIMIT = prevRpd;
  }
});

test('parseTradingViewOhlcvCsv et evaluateTradingViewComparison gèrent CSV virgule/point-virgule, indicateurs TV et rejettent les anomalies OHLC', () => {
  // 1. Virgule + colonnes indicateurs
  const csvComma = makeCsv(36, ',', true);
  const okComma = parseTradingViewOhlcvCsv(csvComma, { symbol: 'ORAC.BRVM' });
  assert.equal(okComma.ok, true);
  if (okComma.ok) {
    assert.equal(okComma.dataset.barCount, 36);
    assert.equal(okComma.dataset.region, 'BRVM');
    assert.equal(okComma.dataset.currency, 'XOF');
    assert.equal(okComma.asset.freshnessStatus, 'IMPORTED');
    assert.equal(okComma.dataset.latestTvIndicators?.rsi14, 54.5);
    assert.equal(okComma.dataset.latestTvIndicators?.macdLine, 0.85);

    const grInd = computeTechnicalIndicatorsForAsset(okComma.asset);
    const cmp = evaluateTradingViewComparison({
      symbol: 'ORAC.BRVM',
      exchange: 'BRVM',
      currency: 'XOF',
      interval: '1D',
      priceType: 'end_of_day_close',
      sessionDate: okComma.dataset.periodEnd.slice(0, 10),
      tradingViewPrice: okComma.asset.price,
      tradingViewObservedAt: okComma.dataset.periodEnd,
      tradingViewStatus: 'end_of_day',
      tradingViewIndicators: {
        sma20: grInd.sma20 ?? undefined,
        rsi14: 80, // écart volontaire pour tester DIVERGENT
      },
      greensPrice: okComma.asset.price,
      greensProvider: okComma.asset.dataSourceLabel,
      greensTimestamp: okComma.dataset.periodEnd,
      greensFreshnessStatus: 'IMPORTED',
      greensCurrency: 'XOF',
      greensInterval: '4h', // écart d'intervalle volontaire
      greensIndicators: grInd,
    });
    assert.equal(cmp.comparable, false);
    assert.equal(cmp.comparabilityLevel, 'NON_COMPARABLE');
    assert.ok(cmp.comparabilityWarnings.some((w) => w.includes('Intervalles distincts')));
    assert.equal(cmp.indicatorComparisons.find((r) => r.metric === 'price')?.status, 'ALIGNED');
    assert.equal(cmp.indicatorComparisons.find((r) => r.metric === 'sma20')?.status, 'ALIGNED');
    assert.equal(cmp.indicatorComparisons.find((r) => r.metric === 'rsi14')?.status, 'DIVERGENT');
  }

  // 2. Point-virgule
  const csvSemi = makeCsv(10, ';', false);
  const okSemi = parseTradingViewOhlcvCsv(csvSemi, { symbol: 'MC.PA' });
  assert.equal(okSemi.ok, true);
  if (okSemi.ok) {
    assert.equal(okSemi.dataset.exchangeCode, 'XPAR');
    assert.equal(okSemi.dataset.currency, 'EUR');
  }

  // 3. Rejet high < low
  const badOhlc = 'time,open,high,low,close\n2026-01-01,100,90,95,98\n2026-01-02,98,101,97,100';
  assert.equal(parseTradingViewOhlcvCsv(badOhlc, { symbol: 'TEST' }).ok, false);

  // 4. Rejet prix négatif
  const badNeg = 'time,open,high,low,close\n2026-01-01,-5,10,-6,2\n2026-01-02,2,4,1,3';
  assert.equal(parseTradingViewOhlcvCsv(badNeg, { symbol: 'TEST' }).ok, false);

  // 5. Rejet dates toutes invalides
  const badDates = 'time,open,high,low,close\nnot-a-date,10,12,9,11\nalso-bad,11,13,10,12';
  assert.equal(parseTradingViewOhlcvCsv(badDates, { symbol: 'TEST' }).ok, false);
});

test('Routes HTTP : /api/ai/status (2 agents sans fuite), /api/markets/import-csv, /api/comparisons/tradingview/from-csv et suppression routes manuelles', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'greens-zero-budget-'));
  const prevEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    MY_GEMINI_API_KEY: process.env.MY_GEMINI_API_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
    AI_BUDGET_FCFA: process.env.AI_BUDGET_FCFA,
  };

  delete process.env.MY_GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'AIzaSySecretUnitKeyShouldNeverLeak98765';
  process.env.SESSION_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.ADMIN_PASSCODE = 'X9kP!mQ7#vR4tZ8@';
  process.env.AI_BUDGET_FCFA = '0';

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return originalFetch(input, init);
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      return new Response(JSON.stringify({ name: 'models/gemini-4-hydrogen' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ base: 'EUR', rates: {} }), { status: 200 });
  }) as typeof fetch;

  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  await store.init();
  const authService = new AuthService(store);
  await provisionTestAdmin(authService);
  const datasetStore = new ImportedDatasetStore(':memory:');

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter({ store, authService, datasetStore }));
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
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. GET /api/ai/status sans fuite ni mention openai/claude
    const statusRes = await fetch(`${baseUrl}/ai/status`, { headers: authHeaders });
    assert.equal(statusRes.status, 200);
    const statusText = await statusRes.text();
    assert.ok(!statusText.includes('SecretUnitKey'));
    assert.equal(/openai|claude|anthropic/i.test(statusText), false);
    const statusJson = JSON.parse(statusText) as {
      protocol: string;
      costGuard: {
        budgetFcfa: number;
        paidCallsBlocked: boolean;
        providers: Array<{ id: string }>;
      };
    };
    assert.equal(statusJson.protocol, '2-agents-5-steps-v1');
    assert.equal(statusJson.costGuard.budgetFcfa, 0);
    assert.equal(statusJson.costGuard.paidCallsBlocked, true);
    assert.deepEqual(
      statusJson.costGuard.providers.map((p) => p.id),
      ['greens_ia', 'gemini']
    );

    // 2. Anciennes routes manuelles supprimées (404)
    const manualDossierRes = await fetch(`${baseUrl}/ai/manual-dossier`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ symbol: 'SPY' }),
    });
    assert.equal(manualDossierRes.status, 404);

    // 3. POST /api/markets/import-csv (38 bougies)
    const greensCsv = makeCsv(38, ',', false, 0);
    const importRes = await fetch(`${baseUrl}/markets/import-csv`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        symbol: 'SGBC.BRVM',
        name: 'Société Générale Côte d’Ivoire',
        currency: 'XOF',
        csvText: greensCsv,
      }),
    });
    assert.equal(importRes.status, 200);
    const importJson = (await importRes.json()) as {
      dataset: { symbol: string; barCount: number };
      indicators: { sma20: number | null; rsi14: number | null; macd: unknown };
    };
    assert.equal(importJson.dataset.symbol, 'SGBC.BRVM');
    assert.equal(importJson.dataset.barCount, 38);
    assert.ok(importJson.indicators.sma20 !== null);
    assert.ok(importJson.indicators.rsi14 !== null);
    assert.ok(importJson.indicators.macd !== null);

    // 4. POST /api/comparisons/tradingview/from-csv
    const tvCsv = makeCsv(38, ',', true, 0.25);
    const cmpRes = await fetch(`${baseUrl}/comparisons/tradingview/from-csv`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        symbol: 'SGBC.BRVM',
        currency: 'XOF',
        csvText: tvCsv,
      }),
    });
    assert.equal(cmpRes.status, 200);
    const cmpJson = (await cmpRes.json()) as { record: TradingViewComparisonRecord };
    assert.equal(cmpJson.record.symbol, 'SGBC.BRVM');
    assert.equal(cmpJson.record.comparable, true);
    assert.ok(cmpJson.record.indicatorComparisons.length >= 6);
    assert.ok(cmpJson.record.indicatorComparisons.some((r) => r.metric === 'price'));
    assert.ok(cmpJson.record.indicatorComparisons.some((r) => r.metric === 'sma20'));

    // 5. GET / DELETE /api/markets/imported
    const listRes = await fetch(`${baseUrl}/markets/imported`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { datasets: Array<{ symbol: string }> };
    assert.equal(listJson.datasets.length, 1);

    const delRes = await fetch(`${baseUrl}/markets/imported/SGBC.BRVM`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delRes.status, 200);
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
