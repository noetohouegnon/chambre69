import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type { MarketAsset, NewsArticle } from '../src/shared/types.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { GlobalMarketAdapter } from '../src/server/providers/market/globalAdapter.ts';
import { LiveMarketProvider } from '../src/server/providers/market/liveMarketProvider.ts';
import {
  validateMarketAsset,
  validateCrossProviderObservations,
} from '../src/server/providers/market/marketDataValidator.ts';
import { MarketQuotaGuard } from '../src/server/providers/market/marketQuotaGuard.ts';
import { TwelveDataAdapter } from '../src/server/providers/market/twelveDataAdapter.ts';
import { LiveNewsProvider } from '../src/server/providers/news/liveNewsProvider.ts';
import { GreensGeminiCollaborator } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import { clearGeminiVerificationCache, verifyGeminiModelAccess } from '../src/server/services/ai/geminiService.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { evaluateTradingViewComparison } from '../src/server/services/market/tradingViewComparison.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { POSTGRES_MIGRATIONS } from '../src/server/services/storage/migrations/index.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import type { MarketDataProvider } from '../src/server/providers/market/types.ts';
import type { NewsProvider } from '../src/server/providers/news/types.ts';

function startTestServer(router: express.Router): Promise<{ baseUrl: string; close: () => Promise<void> }> {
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

function recentIsoDate(daysAgo = 1): string {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function makeValidAsset(overrides: Partial<MarketAsset> = {}): MarketAsset {
  const d1 = recentIsoDate(3);
  const d2 = recentIsoDate(2);
  const d3 = recentIsoDate(1);
  return {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    region: 'GLOBAL',
    exchange: 'NYSE Arca',
    category: 'ETF',
    currency: 'USD',
    price: 598.4,
    change: 6.4,
    changePercent: 1.08,
    dayHigh: 599.0,
    dayLow: 591.0,
    volumeLabel: '35 000 000 titres',
    isDemo: false,
    provider: 'Alpha Vantage',
    dataType: 'end_of_day_bar',
    freshnessStatus: 'END_OF_DAY',
    dataSourceLabel: `Alpha Vantage EOD (${d3})`,
    sessionDate: d3,
    sourceTimestamp: `${d3}T21:00:00Z`,
    fetchedAt: new Date().toISOString(),
    lastUpdated: `${d3}T21:00:00Z`,
    history: [
      { date: d1, value: 586.0 },
      { date: d2, value: 592.0 },
      { date: d3, value: 598.4 },
    ],
    ...overrides,
  };
}

function buildDailyPayload(dates: [string, string, string]) {
  return {
    'Time Series (Daily)': {
      [dates[0]]: { '2. high': '590.0', '3. low': '582.0', '4. close': '586.0', '5. volume': '32000000' },
      [dates[1]]: { '2. high': '594.0', '3. low': '585.0', '4. close': '592.0', '5. volume': '34000000' },
      [dates[2]]: { '2. high': '599.0', '3. low': '591.0', '4. close': '598.4', '5. volume': '35000000' },
    },
  };
}

// 1. Alpha Vantage real + simulated EOD parsing & strict trading day
test(
  '1a. [LIVE API] Alpha Vantage récupère un actif EOD réel si MARKET_DATA_API_KEY est configurée',
  { skip: !process.env.MARKET_DATA_API_KEY?.trim() },
  async () => {
    const adapter = new GlobalMarketAdapter(new MarketQuotaGuard());
    const assets = await adapter.fetchLiveAssets(process.env.MARKET_DATA_API_KEY!.trim(), 60);
    assert.ok(assets.length >= 1);
    assert.equal(assets[0].isDemo, false);
    assert.ok(assets[0].sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(assets[0].sessionDate));
    assert.ok(assets[0].fetchedAt);
    assert.equal(assets[0].freshnessStatus, 'END_OF_DAY');
  }
);

test('1b. [SIMULATION / MOCK] GlobalMarketAdapter impose une date de séance stricte et enrichit les métadonnées EOD', async () => {
  const origFetch = globalThis.fetch;
  const d1 = recentIsoDate(3);
  const d2 = recentIsoDate(2);
  const d3 = recentIsoDate(1);
  const quotaGuard = new MarketQuotaGuard();
  const adapter = new GlobalMarketAdapter(quotaGuard);

  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify(buildDailyPayload([d1, d2, d3])), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const assets = await adapter.fetchLiveAssets('av_key_test_1', 60);
    assert.equal(assets.length, 3);
    assert.equal(assets[0].freshnessStatus, 'END_OF_DAY');
    assert.equal(assets[0].dataType, 'end_of_day_bar');
    assert.equal(assets[0].sessionDate, d3);
    assert.equal(assets[0].sourceTimestamp, `${d3}T21:00:00.000Z`);
    assert.ok(assets[0].fetchedAt);
    assert.equal(assets[0].validationStatus, 'VALID');

    // Rejette une série contenant une date invalide sans jamais utiliser new Date() en repli
    const badAdapter = new GlobalMarketAdapter(new MarketQuotaGuard());
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          'Time Series (Daily)': {
            'not-a-date': { '2. high': '599.0', '3. low': '591.0', '4. close': '598.4' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    await assert.rejects(
      () => badAdapter.fetchLiveAssets('av_key_test_bad', 60),
      (err: Error & { code?: string }) =>
        err.code === 'DATA_VALIDATION_FAILED' || err.code === 'UPSTREAM_ERROR'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 2. Missing MARKET_DATA_API_KEY explicit refusal
test('2. [SIMULATION / MOCK] LiveMarketProvider refuse explicitement l’absence de MARKET_DATA_API_KEY sans repli démo', async () => {
  const prevKey = process.env.MARKET_DATA_API_KEY;
  delete process.env.MARKET_DATA_API_KEY;
  try {
    const provider = new LiveMarketProvider();
    assert.equal(provider.getStatus().configured, false);
    await assert.rejects(
      () => provider.getGlobalOverview(),
      (err: Error & { code?: string }) => err.code === 'PROVIDER_NOT_CONFIGURED'
    );
  } finally {
    if (prevKey !== undefined) process.env.MARKET_DATA_API_KEY = prevKey;
  }
});

// 3. Alpha Vantage HTTP 429 & Note/Information throttling + cooldown + stale cache retention
test('3. [SIMULATION / MOCK] Alpha Vantage HTTP 429 ou Note déclenche le cooldown et préserve le cache existant', async () => {
  const origFetch = globalThis.fetch;
  const origDateNow = Date.now;
  const quotaGuard = new MarketQuotaGuard();
  const adapter = new GlobalMarketAdapter(quotaGuard);
  const d1 = recentIsoDate(3);
  const d2 = recentIsoDate(2);
  const d3 = recentIsoDate(1);
  let nowOffsetMs = 0;
  Date.now = () => origDateNow() + nowOffsetMs;

  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify(buildDailyPayload([d1, d2, d3])), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const initial = await adapter.fetchLiveAssets('av_key_429_test', 10);
    assert.equal(initial.length, 3);

    // Simule l'expiration du cache TTL (> 10s) et passage à la minute suivante (> 60s) puis Note/Information Alpha Vantage
    nowOffsetMs = 65_000;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          Note: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    // Avec un cache valide existant, l'adaptateur préserve le dernier snapshot valide en mode CACHED + isStale
    const staleFallback = await adapter.fetchLiveAssets('av_key_429_test', 10);
    assert.equal(staleFallback.length, 3);
    assert.equal(staleFallback[0].freshnessStatus, 'CACHED');
    assert.equal(staleFallback[0].isStale, true);

    // Le garde-fou doit enregistrer le cooldown 429 et bloquer un appel direct sans cache
    const status = quotaGuard.getProviderInfo('alpha_vantage');
    assert.ok(status.blockedUntil !== null);

    const coldAdapter = new GlobalMarketAdapter(quotaGuard);
    await assert.rejects(
      () => coldAdapter.fetchLiveAssets('av_key_429_test', 10),
      (err: Error & { code?: string }) => err.code === 'RATE_LIMITED'
    );
  } finally {
    Date.now = origDateNow;
    globalThis.fetch = origFetch;
  }
});

// 4. Concurrent deduplication + MarketQuotaGuard safety limits (20/day, 4/min)
test('4. [SIMULATION / MOCK] Déduplication des appels concurrents et plafonds de sécurité Alpha Vantage (20/j, 4/min)', async () => {
  const origFetch = globalThis.fetch;
  const quotaGuard = new MarketQuotaGuard();
  const adapter = new GlobalMarketAdapter(quotaGuard);
  const d1 = recentIsoDate(3);
  const d2 = recentIsoDate(2);
  const d3 = recentIsoDate(1);
  let networkCalls = 0;

  try {
    globalThis.fetch = async () => {
      networkCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify(buildDailyPayload([d1, d2, d3])), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const [batchA, batchB] = await Promise.all([
      adapter.fetchLiveAssets('av_dedup_key', 60),
      adapter.fetchLiveAssets('av_dedup_key', 60),
    ]);
    assert.equal(networkCalls, 3); // Un seul lot pour 2 appelants simultanés (3 symboles: SPY, QQQ, DIA)
    assert.equal(batchA.length, 3);
    assert.equal(batchB.length, 3);

    // Vérification stricte des seuils de sécurité MarketQuotaGuard (20/jour, 4/minute pour Alpha Vantage)
    const freshGuard = new MarketQuotaGuard();
    const firstCheck = freshGuard.authorize('alpha_vantage', 4);
    assert.equal(firstCheck.allowed, true);
    freshGuard.consume('alpha_vantage', 4);
    const overMinute = freshGuard.authorize('alpha_vantage', 1);
    assert.equal(overMinute.allowed, false);
    assert.match(overMinute.reason ?? '', /Cadence maximale atteinte/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 5. Upstream timeout & secret redaction
test('5. [SIMULATION / MOCK] Timeout amont et masquage strict de apikey dans les erreurs', async () => {
  const origFetch = globalThis.fetch;
  const secretKey = 'SECRET_AV_TOKEN_987654';
  const adapter = new GlobalMarketAdapter(new MarketQuotaGuard());

  try {
    globalThis.fetch = async () => {
      throw new Error(`request to https://www.alphavantage.co/query?apikey=${secretKey} failed`);
    };

    await assert.rejects(
      () => adapter.fetchLiveAssets(secretKey, 60),
      (err: Error) => {
        assert.equal(err.message.includes(secretKey), false);
        return true;
      }
    );

    const abortAdapter = new GlobalMarketAdapter(new MarketQuotaGuard());
    globalThis.fetch = async () => {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    };
    await assert.rejects(
      () => abortAdapter.fetchLiveAssets(secretKey, 60),
      (err: Error & { code?: string }) => err.code === 'TIMEOUT'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 6. Twelve Data Basic DISPLAY_RESTRICTED + internal diagnostic + optional live check
test('6a. [SIMULATION / MOCK] TwelveDataAdapter bloque l’affichage public sans licence commerciale et valide en diagnostic interne', async () => {
  const origFetch = globalThis.fetch;
  const prevLicense = process.env.TWELVE_DATA_COMMERCIAL_LICENSE;
  delete process.env.TWELVE_DATA_COMMERCIAL_LICENSE;

  try {
    const adapter = new TwelveDataAdapter(new MarketQuotaGuard());
    const coverage = adapter.getCoverage();
    assert.equal(coverage.connected, false);
    assert.equal(coverage.coverageStatus, 'unconnected');
    assert.match(coverage.licenseRestriction ?? '', /affichage public interdit/i);

    await assert.rejects(
      () => adapter.fetchValidatedQuote('SPY', { apiKey: 'td_test_key' }),
      (err: Error & { code?: string }) => err.code === 'DISPLAY_RESTRICTED'
    );

    const d3 = recentIsoDate(1);
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          symbol: 'SPY',
          name: 'SPDR S&P 500 ETF Trust',
          exchange: 'NYSE Arca',
          currency: 'USD',
          datetime: d3,
          close: '598.40',
          previous_close: '592.00',
          change: '6.40',
          percent_change: '1.08',
          high: '599.00',
          low: '591.00',
          volume: '35000000',
          is_market_open: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const asset = await adapter.fetchValidatedQuote('SPY', {
      allowInternalDiagnostic: true,
      apiKey: 'td_test_key',
    });
    assert.equal(asset.symbol, 'SPY');
    assert.equal(asset.provider, 'Twelve Data');
    assert.equal(asset.freshnessStatus, 'END_OF_DAY');
    assert.equal(asset.validationStatus, 'VALID');
  } finally {
    globalThis.fetch = origFetch;
    if (prevLicense === undefined) delete process.env.TWELVE_DATA_COMMERCIAL_LICENSE;
    else process.env.TWELVE_DATA_COMMERCIAL_LICENSE = prevLicense;
  }
});

test(
  '6b. [LIVE API] Twelve Data diagnostic interne si TWELVE_DATA_API_KEY est configurée',
  { skip: !process.env.TWELVE_DATA_API_KEY?.trim() },
  async () => {
    const adapter = new TwelveDataAdapter(new MarketQuotaGuard());
    const quote = await adapter.fetchValidatedQuote('SPY', {
      allowInternalDiagnostic: true,
      apiKey: process.env.TWELVE_DATA_API_KEY!.trim(),
    });
    assert.equal(quote.symbol, 'SPY');
    assert.ok(quote.price > 0);
  }
);

// 7. GNews real + simulated 12h delay, 250-char truncation, quota, missing key refusal
test(
  '7a. [LIVE API] GNews récupère des dépêches réelles avec marqueur de délai 12h si NEWS_API_KEY est configurée',
  { skip: !process.env.NEWS_API_KEY?.trim() },
  async () => {
    const provider = new LiveNewsProvider(new MarketQuotaGuard());
    const feed = await provider.getHeadlines('GLOBAL', 60);
    assert.equal(feed.isDemo, false);
    assert.equal(feed.freshnessStatus, 'DELAYED');
    assert.ok(feed.fetchedAt);
    assert.ok(feed.licenseNotice);
  }
);

test('7b. [SIMULATION / MOCK] LiveNewsProvider applique le statut DELAYED 12h, troncature 250 car., cache et refus sans NEWS_API_KEY', async () => {
  const origFetch = globalThis.fetch;
  const prevKey = process.env.NEWS_API_KEY;
  delete process.env.NEWS_API_KEY;

  try {
    const unconfigured = new LiveNewsProvider(new MarketQuotaGuard());
    await assert.rejects(
      () => unconfigured.getHeadlines('ALL', 60),
      (err: Error & { code?: string }) => err.code === 'PROVIDER_NOT_CONFIGURED'
    );

    process.env.NEWS_API_KEY = 'gnews_test_secret_123';
    const longDescription = 'A'.repeat(400);
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          articles: [
            {
              title: 'S&P 500 clôture en hausse modérée',
              description: longDescription,
              url: 'https://example.com/news/1',
              publishedAt: recentIsoDate(1) + 'T18:00:00Z',
              source: { name: 'Reuters' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const provider = new LiveNewsProvider(new MarketQuotaGuard());
    const first = await provider.getHeadlines('GLOBAL', 60);
    assert.equal(calls, 2); // GLOBAL exécute 2 requêtes parallèles (FR + EN)
    assert.equal(first.freshnessStatus, 'DELAYED');
    assert.equal(first.articles[0].summary.length <= 250, true);
    assert.ok(first.licenseNotice && /12/.test(first.licenseNotice));
    assert.ok(first.quotaInfo && first.quotaInfo.remainingDaily === 88);

    const cached = await provider.getHeadlines('GLOBAL', 60);
    assert.equal(calls, 2);
    assert.equal(cached.freshnessStatus, 'CACHED');
    assert.equal(typeof cached.cacheAgeSeconds, 'number');
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.NEWS_API_KEY;
    else process.env.NEWS_API_KEY = prevKey;
  }
});

// 8. Gemini verifyGeminiModelAccess real + unconfigured/mock verification
test(
  '8a. [LIVE API] verifyGeminiModelAccess vérifie l’accès réel au modèle configuré si GEMINI_API_KEY est présent',
  { skip: !process.env.GEMINI_API_KEY?.trim() },
  async () => {
    clearGeminiVerificationCache();
    const res = await verifyGeminiModelAccess({ bypassCache: true });
    assert.equal(res.configured, true);
    assert.ok(res.modelName.length > 0);
  }
);

test('8b. [SIMULATION / MOCK] verifyGeminiModelAccess signale honnêtement l’absence de GEMINI_API_KEY sans fabrication', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_API_KEY;
  process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
  clearGeminiVerificationCache();

  try {
    const res = await verifyGeminiModelAccess({ bypassCache: true });
    assert.equal(res.configured, false);
    assert.equal(res.verified, false);
    assert.equal(res.modelName, 'gemini-4-hydrogen');
    assert.match(res.reason, /GEMINI_API_KEY/);
  } finally {
    clearGeminiVerificationCache();
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});

// 9. BRVM / NGX / JSE unconnected coverage & live refusal
test('9. [SIMULATION / MOCK] BRVM, NGX et JSE sont marqués non connectés en mode réel et refusent toute donnée fabriquée', async () => {
  const prevKey = process.env.MARKET_DATA_API_KEY;
  process.env.MARKET_DATA_API_KEY = 'test-av-key';
  try {
    const provider = new LiveMarketProvider();
    const coverages = provider.getExchangeCoverages();
    for (const region of ['BRVM', 'NGX', 'JSE'] as const) {
      const cov = coverages.find((c) => c.exchangeOrScope === region);
      assert.ok(cov);
      assert.equal(cov.connected, false);
      assert.equal(cov.coverageStatus, 'unconnected');
      assert.equal(cov.supportedSymbolsCount, 0);
    }
    await assert.rejects(() => provider.getAfricanMarkets());
  } finally {
    if (prevKey === undefined) delete process.env.MARKET_DATA_API_KEY;
    else process.env.MARKET_DATA_API_KEY = prevKey;
  }
});

// 10. validateMarketAsset & validateCrossProviderObservations anomaly detection
test('10. [SIMULATION / MOCK] Moteur de validation détecte prix négatifs, fourchettes inversées, dates futures, obsolescence, doublons et contradictions', () => {
  const nowMs = Date.now();
  const valid = validateMarketAsset(makeValidAsset(), { nowMs });
  assert.equal(valid.status, 'VALID');

  const negativePrice = validateMarketAsset(makeValidAsset({ price: -12 }), { nowMs });
  assert.equal(negativePrice.status, 'REJECTED');

  const invertedRange = validateMarketAsset(makeValidAsset({ dayLow: 620, dayHigh: 590 }), { nowMs });
  assert.equal(invertedRange.status, 'REJECTED');

  const futureDate = recentIsoDate(-5);
  const futureAsset = validateMarketAsset(
    makeValidAsset({ sourceTimestamp: `${futureDate}T21:00:00Z`, lastUpdated: `${futureDate}T21:00:00Z` }),
    { nowMs }
  );
  assert.equal(futureAsset.status, 'REJECTED');

  const currencyMismatch = validateMarketAsset(
    makeValidAsset({ region: 'BRVM', exchange: 'BRVM', currency: 'USD' }),
    { nowMs }
  );
  assert.equal(currencyMismatch.status, 'REJECTED');

  const staleDate = recentIsoDate(12);
  const staleAsset = validateMarketAsset(
    makeValidAsset({
      sessionDate: staleDate,
      sourceTimestamp: `${staleDate}T21:00:00Z`,
      lastUpdated: `${staleDate}T21:00:00Z`,
    }),
    { nowMs }
  );
  assert.equal(staleAsset.status, 'SUSPECT');

  const dupDay = recentIsoDate(2);
  const duplicateHistory = validateMarketAsset(
    makeValidAsset({
      history: [
        { date: dupDay, value: 586 },
        { date: dupDay, value: 592 },
      ],
    }),
    { nowMs }
  );
  assert.equal(duplicateHistory.status, 'SUSPECT');

  const spikeAsset = validateMarketAsset(
    makeValidAsset({
      price: 598.4,
      change: 400,
      changePercent: 201,
    }),
    { nowMs }
  );
  assert.equal(spikeAsset.status, 'SUSPECT');

  const crossMismatch = validateCrossProviderObservations([
    makeValidAsset({ provider: 'Alpha Vantage', price: 598.4 }),
    makeValidAsset({ provider: 'Twelve Data', price: 700.0 }),
  ]);
  assert.equal(crossMismatch.consistent, false);
  assert.equal(crossMismatch.status, 'SUSPECT');
});

// 11. GreensGeminiCollaborator & POST /api/ai/analyze HTTP 422 DATA_VALIDATION_FAILED
test('11. [SIMULATION / MOCK] GreensGeminiCollaborator et POST /api/ai/analyze bloquent (HTTP 422) si les données marché sont REJECTED', async () => {
  const prevSetup = process.env.BOOTSTRAP_SETUP_TOKEN;
  const prevPass = process.env.ADMIN_PASSCODE;
  delete process.env.ADMIN_PASSCODE;
  process.env.BOOTSTRAP_SETUP_TOKEN = 'test-setup-token-greens-2026';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-validation-block-'));
  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  const authService = new AuthService(store);

  const brokenAsset = makeValidAsset({ price: -50, dayLow: 600, dayHigh: 500 });
  const collaborator = new GreensGeminiCollaborator();
  const pipelineRes = await collaborator.run({
    asset: brokenAsset,
    request: { symbol: 'SPY', horizon: 'moyen_terme', focus: 'risque' },
    newsDataMode: 'demo',
    relatedNews: [],
  });
  assert.equal(pipelineRes.dossierJson.data_quality_validation.validationStatus, 'REJECTED');
  assert.equal(pipelineRes.executionStrategy, 'blocked_validation');
  assert.equal(pipelineRes.greensIa.status, 'blocked_validation');
  assert.equal(pipelineRes.gemini.errorCode, 'DATA_VALIDATION_FAILED');

  const fakeMarketProvider: MarketDataProvider = {
    id: 'fake-invalid-market',
    name: 'Fake Invalid Market',
    isDemo: false,
    getStatus: () => ({ id: 'fake-invalid-market', name: 'Fake', configured: true, isDemo: false, message: 'ok' }),
    getExchangeCoverages: () => [],
    getGlobalOverview: async () => ({
      mode: 'live',
      providerName: 'Fake',
      isDemo: false,
      notice: 'Test',
      generatedAt: new Date().toISOString(),
      coverage: {
        exchangeOrScope: 'GLOBAL',
        connected: true,
        isDemo: false,
        coverageStatus: 'partial_live',
        freshnessLabel: 'EOD',
        lastSyncAt: new Date().toISOString(),
        supportedSymbolsCount: 1,
        totalTrackedCount: 1,
        note: 'Test',
      },
      indices: [brokenAsset],
      commoditiesAndFx: [],
    }),
    getAfricanMarkets: async () => ({
      mode: 'live',
      providerName: 'Fake',
      isDemo: false,
      notice: 'Test',
      generatedAt: new Date().toISOString(),
      exchanges: [],
    }),
    getAllAssets: async () => [brokenAsset],
    getAssetBySymbol: async () => brokenAsset,
  };

  const fakeNewsProvider: NewsProvider = {
    id: 'fake-news',
    name: 'Fake News',
    isDemo: true,
    getStatus: () => ({ id: 'fake-news', name: 'Fake News', configured: true, isDemo: true, message: 'ok' }),
    getHeadlines: async () => ({
      mode: 'demo',
      providerName: 'Fake News',
      isDemo: true,
      notice: 'Test',
      generatedAt: new Date().toISOString(),
      articles: [] as NewsArticle[],
    }),
  };

  const router = createApiRouter({
    store,
    authService,
    resolveMarketProvider: () => fakeMarketProvider,
    resolveNewsProvider: () => fakeNewsProvider,
  });
  const srv = await startTestServer(router);

  try {
    const bootRes = await fetch(`${srv.baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'Vault92!Kite#2026',
        setupToken: 'test-setup-token-greens-2026',
      }),
    });
    assert.equal(bootRes.status, 200);
    const bootJson = (await bootRes.json()) as { token: string };

    const analyzeRes = await fetch(`${srv.baseUrl}/ai/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bootJson.token}`,
      },
      body: JSON.stringify({ symbol: 'SPY', horizon: 'moyen_terme', focus: 'risque' }),
    });
    assert.equal(analyzeRes.status, 422);
    const analyzeJson = (await analyzeRes.json()) as { code?: string };
    assert.equal(analyzeJson.code, 'DATA_VALIDATION_FAILED');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevSetup === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevSetup;
    if (prevPass !== undefined) process.env.ADMIN_PASSCODE = prevPass;
  }
});

// 12. Strict Demo vs Live isolation
test('12. [SIMULATION / MOCK] Isolation stricte Démo vs Live sans substitution silencieuse en cas d’erreur', async () => {
  const prevMarket = process.env.MARKET_DATA_API_KEY;
  const prevNews = process.env.NEWS_API_KEY;
  delete process.env.MARKET_DATA_API_KEY;
  delete process.env.NEWS_API_KEY;

  try {
    const liveMarket = new LiveMarketProvider();
    const liveNews = new LiveNewsProvider(new MarketQuotaGuard());
    await assert.rejects(() => liveMarket.getAllAssets());
    await assert.rejects(() => liveNews.getHeadlines('ALL'));
  } finally {
    if (prevMarket !== undefined) process.env.MARKET_DATA_API_KEY = prevMarket;
    if (prevNews !== undefined) process.env.NEWS_API_KEY = prevNews;
  }
});

// 13. evaluateTradingViewComparison logic
test('13. [SIMULATION / MOCK] evaluateTradingViewComparison calcule écarts et niveaux EQUIVALENT / PARTIAL_DIFFERENCE / NON_COMPARABLE', () => {
  const d = recentIsoDate(1);

  const equivalent = evaluateTradingViewComparison({
    symbol: 'SPY',
    exchange: 'NYSE Arca',
    currency: 'USD',
    priceType: 'end_of_day_close',
    sessionDate: d,
    tradingViewPrice: 598.5,
    tradingViewObservedAt: `${d}T21:05:00Z`,
    tradingViewStatus: 'end_of_day',
    greensPrice: 598.4,
    greensProvider: 'Alpha Vantage',
    greensTimestamp: `${d}T21:00:00Z`,
    greensFreshnessStatus: 'END_OF_DAY',
    greensCurrency: 'USD',
    greensDataType: 'end_of_day_bar',
  });
  assert.equal(equivalent.comparable, true);
  assert.equal(equivalent.comparabilityLevel, 'EQUIVALENT');
  assert.equal(equivalent.absoluteDiff, 0.1);

  const eodVsSpot = evaluateTradingViewComparison({
    symbol: 'SPY',
    exchange: 'NYSE Arca',
    currency: 'USD',
    priceType: 'realtime_spot',
    sessionDate: d,
    tradingViewPrice: 604.4,
    tradingViewObservedAt: `${d}T21:10:00Z`,
    tradingViewStatus: 'realtime',
    greensPrice: 598.4,
    greensProvider: 'Alpha Vantage',
    greensTimestamp: `${d}T21:00:00Z`,
    greensFreshnessStatus: 'END_OF_DAY',
    greensCurrency: 'USD',
  });
  assert.equal(eodVsSpot.comparable, true);
  assert.equal(eodVsSpot.comparabilityLevel, 'PARTIAL_DIFFERENCE');
  assert.ok(eodVsSpot.explanations.some((e) => /clôture fin de séance/i.test(e)));

  const currencyMismatch = evaluateTradingViewComparison({
    symbol: 'SPY',
    exchange: 'NYSE Arca',
    currency: 'EUR',
    priceType: 'end_of_day_close',
    sessionDate: d,
    tradingViewPrice: 550,
    tradingViewObservedAt: `${d}T21:00:00Z`,
    tradingViewStatus: 'end_of_day',
    greensPrice: 598.4,
    greensProvider: 'Alpha Vantage',
    greensTimestamp: `${d}T21:00:00Z`,
    greensFreshnessStatus: 'END_OF_DAY',
    greensCurrency: 'USD',
  });
  assert.equal(currencyMismatch.comparable, false);
  assert.equal(currencyMismatch.comparabilityLevel, 'NON_COMPARABLE');

  const demoRecord = evaluateTradingViewComparison({
    symbol: 'BRVM-C',
    exchange: 'BRVM',
    currency: 'XOF',
    priceType: 'end_of_day_close',
    sessionDate: d,
    tradingViewPrice: 280,
    tradingViewObservedAt: `${d}T16:00:00Z`,
    tradingViewStatus: 'end_of_day',
    greensPrice: 276.4,
    greensProvider: 'Démo',
    greensTimestamp: `${d}T16:00:00Z`,
    greensFreshnessStatus: 'DEMO',
    greensCurrency: 'XOF',
  });
  assert.equal(demoRecord.comparable, false);
  assert.equal(demoRecord.comparabilityLevel, 'NON_COMPARABLE');
});

// 14. Persistence JSON + PostgreSQL Migration 004 + RLS check
test('14. [SIMULATION / MOCK] Persistance JSON des comparaisons TradingView et présence de la migration PostgreSQL 004 avec RLS', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-tv-store-'));
  const filePath = path.join(tmpDir, 'store.json');

  try {
    const store1 = new AppStore(new JsonFilePersistenceAdapter(filePath));
    const rec = evaluateTradingViewComparison({
      symbol: 'SPY',
      exchange: 'NYSE Arca',
      currency: 'USD',
      priceType: 'end_of_day_close',
      sessionDate: '2026-12-04',
      tradingViewPrice: 598.4,
      tradingViewObservedAt: '2026-12-04T21:00:00Z',
      tradingViewStatus: 'end_of_day',
      greensPrice: 598.4,
      greensProvider: 'Alpha Vantage',
      greensTimestamp: '2026-12-04T21:00:00Z',
      greensFreshnessStatus: 'END_OF_DAY',
      greensCurrency: 'USD',
    });

    await store1.addTradingViewComparison(rec);
    const store2 = new AppStore(new JsonFilePersistenceAdapter(filePath));
    const loaded = await store2.listTradingViewComparisons();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, rec.id);

    const mig004 = POSTGRES_MIGRATIONS.find((m) => m.version === '004_tradingview_comparisons');
    assert.ok(mig004);
    assert.match(mig004.sql, /CREATE TABLE IF NOT EXISTS tradingview_comparisons/);
    assert.match(mig004.sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(mig004.sql, /REVOKE ALL ON TABLE tradingview_comparisons/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// 15. Protected TradingView comparison API endpoints
test('15. [SIMULATION / MOCK] Routes /api/comparisons/tradingview protégées (401 sans jeton, 400 invalide, CRUD complet authentifié)', async () => {
  const prevSetup = process.env.BOOTSTRAP_SETUP_TOKEN;
  const prevPass = process.env.ADMIN_PASSCODE;
  delete process.env.ADMIN_PASSCODE;
  process.env.BOOTSTRAP_SETUP_TOKEN = 'test-tv-route-token-2026';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-tv-api-'));
  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  const authService = new AuthService(store);
  const srv = await startTestServer(createApiRouter({ store, authService }));

  try {
    const unauthGet = await fetch(`${srv.baseUrl}/comparisons/tradingview`);
    assert.equal(unauthGet.status, 401);

    const unauthPost = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(unauthPost.status, 401);

    const boot = await fetch(`${srv.baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'Vault92!Kite#2026',
        setupToken: 'test-tv-route-token-2026',
      }),
    });
    assert.equal(boot.status, 200);
    const { token } = (await boot.json()) as { token: string };

    const invalidPost = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'SPY', tradingViewPrice: -10 }),
    });
    assert.equal(invalidPost.status, 400);

    const createRes = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        symbol: 'SPY',
        exchange: 'NYSE Arca',
        currency: 'USD',
        priceType: 'end_of_day_close',
        sessionDate: '2026-12-04',
        tradingViewPrice: 599.1,
        tradingViewObservedAt: '2026-12-04T21:05:00Z',
        tradingViewStatus: 'end_of_day',
        greensPrice: 598.4,
        greensProvider: 'Alpha Vantage',
        greensTimestamp: '2026-12-04T21:00:00Z',
        greensFreshnessStatus: 'END_OF_DAY',
        greensCurrency: 'USD',
      }),
    });
    assert.equal(createRes.status, 200);
    const created = (await createRes.json()) as { record: { id: string; absoluteDiff: number } };
    assert.equal(created.record.absoluteDiff, 0.7);

    const listRes = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { comparisons: Array<{ id: string }>; total: number };
    assert.equal(listed.total, 1);
    assert.equal(listed.comparisons[0].id, created.record.id);

    const delRes = await fetch(`${srv.baseUrl}/comparisons/tradingview/${created.record.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevSetup === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevSetup;
    if (prevPass !== undefined) process.env.ADMIN_PASSCODE = prevPass;
  }
});

// 16. Rate limits on comparison mutations & zero secret leak
test('16. [SIMULATION / MOCK] Rate limit mutation appliqué sur POST /api/comparisons/tradingview et aucune fuite de secret', async () => {
  const prevSetup = process.env.BOOTSTRAP_SETUP_TOKEN;
  const prevPass = process.env.ADMIN_PASSCODE;
  delete process.env.ADMIN_PASSCODE;
  process.env.BOOTSTRAP_SETUP_TOKEN = 'test-tv-ratelimit-token-2026';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-tv-rl-'));
  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  const authService = new AuthService(store);
  const srv = await startTestServer(createApiRouter({ store, authService }));

  try {
    const boot = await fetch(`${srv.baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'Vault92!Kite#2026',
        setupToken: 'test-tv-ratelimit-token-2026',
      }),
    });
    assert.equal(boot.status, 200);
    const { token } = (await boot.json()) as { token: string };

    const validBody = JSON.stringify({
      symbol: 'SPY',
      exchange: 'NYSE Arca',
      currency: 'USD',
      priceType: 'end_of_day_close',
      sessionDate: '2026-12-04',
      tradingViewPrice: 599.1,
      tradingViewObservedAt: '2026-12-04T21:05:00Z',
      tradingViewStatus: 'end_of_day',
      greensPrice: 598.4,
      greensProvider: 'Alpha Vantage',
      greensTimestamp: '2026-12-04T21:00:00Z',
      greensFreshnessStatus: 'END_OF_DAY',
      greensCurrency: 'USD',
    });

    for (let i = 0; i < 30; i += 1) {
      const okRes = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: validBody,
      });
      assert.equal(okRes.status, 200, `La requête #${i + 1} devait réussir avant le seuil de 30/min`);
    }

    const blockedRes = await fetch(`${srv.baseUrl}/comparisons/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: validBody,
    });
    assert.equal(blockedRes.status, 429);
    const bodyText = await blockedRes.text();
    assert.match(bodyText, /RATE_LIMIT_EXCEEDED/);
    assert.equal(bodyText.includes('test-tv-ratelimit-token-2026'), false);
    assert.equal(bodyText.includes('Vault92!Kite#2026'), false);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevSetup === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevSetup;
    if (prevPass !== undefined) process.env.ADMIN_PASSCODE = prevPass;
  }
});
