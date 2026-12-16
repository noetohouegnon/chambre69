import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiRouter } from '../src/server/routes/api.ts';
import type { AIAnalysisContext, AIProviderService } from '../src/server/services/ai/types.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import type { NewsProvider } from '../src/server/providers/news/types.ts';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import type {
  HistoricalAnalysisRecord,
  ProviderAnalysisResult,
} from '../src/shared/types.ts';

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

test('Les routes privées GET/mutations exigent un jeton Bearer (401 sinon), l’initialisation admin n’est ouverte qu’en local et une seule fois et le flux actualités réel est utilisé', async () => {
  const prevNewsKey = process.env.NEWS_API_KEY;
  process.env.NEWS_API_KEY = 'configured-for-test';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-api-'));
  const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
  const authService = new AuthService(store);

  const capturedContexts: AIAnalysisContext[] = [];
  const stubGemini: AIProviderService = {
    providerId: 'gemini',
    isConfigured: () => true,
    analyze: async (context): Promise<ProviderAnalysisResult> => {
      capturedContexts.push(context);
      return {
        provider: 'gemini',
        modelName: 'gemini-4-hydrogen',
        status: 'success',
        latencyMs: 42,
        generatedAt: new Date().toISOString(),
        stance: 'Neutre',
        confidenceScore: 60,
        uncertaintyScore: 45,
        executiveSummary: 'Synthèse de test.',
        newsSentimentSummary: 'Basé sur la dépêche fournie.',
        marketPerformanceSummary: 'Cours de référence observé.',
        bullishFactors: ['Résilience'],
        riskFactors: ['Volatilité'],
        contradictoryEvidence: ['Incertitude macro'],
        riskIndicators: [{ label: 'Risque global', level: 'Modéré', score: 45, rationale: 'Test' }],
      };
    },
  };

  let failLiveNews = false;
  const liveNewsStub: NewsProvider = {
    id: 'live-news',
    name: 'Live News Stub',
    isDemo: false,
    getStatus: () => ({
      id: 'live-news',
      name: 'Live News Stub',
      configured: true,
      isDemo: false,
      message: 'Stub configuré',
    }),
    getHeadlines: async () => {
      if (failLiveNews) {
        throw new Error('Panne réseau fournisseur réel simulée');
      }
      return {
        mode: 'live',
        providerName: 'Live News Stub',
        isDemo: false,
        notice: 'Flux réel test',
        generatedAt: new Date().toISOString(),
        articles: [
          {
            id: 'real-1',
            title: 'Bourse BRVM : publication trimestrielle réelle',
            summary: 'Chiffres officiels publiés ce matin.',
            source: 'Financial Afrik',
            publishedAt: '2026-12-04T09:30:00Z',
            url: 'https://www.financialafrik.com/article-test',
            region: 'BRVM',
            relatedSymbols: ['SNTS.BRVM'],
            sentimentTag: 'Positif',
            isDemo: false,
          },
        ],
      };
    },
  };

  const demoNewsStub: NewsProvider = {
    id: 'demo-news',
    name: 'Demo Stub',
    isDemo: true,
    getStatus: () => ({
      id: 'demo-news',
      name: 'Demo Stub',
      configured: true,
      isDemo: true,
      message: 'Démo',
    }),
    getHeadlines: async () => {
      throw new Error('DemoNewsProvider ne doit pas être appelé lorsque newsProviderMode=live');
    },
  };

  const router = createApiRouter({
    store,
    authService,
    geminiService: stubGemini,
    datasetStore: new ImportedDatasetStore(':memory:'),
    resolveNewsProvider: (mode) => (mode === 'live' ? liveNewsStub : demoNewsStub),
  });

  const srv = await startTestServer(router);

  try {
    // 1. Routes privées GET et toutes les mutations doivent retourner 401 sans jeton Bearer
    const unauthCalls = [
      fetch(`${srv.baseUrl}/analyses`),
      fetch(`${srv.baseUrl}/portfolio`),
      fetch(`${srv.baseUrl}/settings`),
      fetch(`${srv.baseUrl}/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: 'SNTS.BRVM', horizon: 'moyen_terme', focus: 'macro' }),
      }),
      fetch(`${srv.baseUrl}/portfolio/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: 'SNTS.BRVM', side: 'ACHAT', quantity: 2 }),
      }),
      fetch(`${srv.baseUrl}/portfolio/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seedDefaults: false }),
      }),
      fetch(`${srv.baseUrl}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cacheTtlSeconds: 120 }),
      }),
      fetch(`${srv.baseUrl}/analyses/an-123/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observedPrice: 24000 }),
      }),
      fetch(`${srv.baseUrl}/analyses/an-123`, {
        method: 'DELETE',
      }),
    ];

    const unauthResponses = await Promise.all(unauthCalls);
    for (const r of unauthResponses) {
      assert.equal(r.status, 401, `La route ${r.url} devait renvoyer 401 sans jeton`);
    }

    // 2a. Initialisation via un proxy (en-tête X-Forwarded-For) => 403, même depuis localhost
    const proxiedSetup = await fetch(`${srv.baseUrl}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
      body: JSON.stringify({ username: 'eyram', password: 'Audit-Sec-Pass-2026' }),
    });
    assert.equal(proxiedSetup.status, 403);

    // 2b. Mot de passe faible => 400
    const weakSetup = await fetch(`${srv.baseUrl}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'eyram', password: 'court' }),
    });
    assert.equal(weakSetup.status, 400);

    // 2c. Initialisation locale valide -> jeton Bearer
    const bootRes = await fetch(`${srv.baseUrl}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'eyram', password: 'Audit-Sec-Pass-2026' }),
    });
    assert.equal(bootRes.status, 201);
    const bootJson = (await bootRes.json()) as { token: string; status: { user?: { username: string } } };
    assert.ok(bootJson.token);
    assert.equal(bootJson.status.user?.username, 'eyram');

    // 2d. Une seconde initialisation est définitivement refusée (409)
    const secondSetup = await fetch(`${srv.baseUrl}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'intrus', password: 'Autre-Pass-Sec-2026!' }),
    });
    assert.equal(secondSetup.status, 409);
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bootJson.token}`,
    };

    // 2c. Les routes GET protégées fonctionnent maintenant avec le jeton Bearer
    const authGetCalls = await Promise.all([
      fetch(`${srv.baseUrl}/analyses`, { headers: authHeaders }),
      fetch(`${srv.baseUrl}/portfolio`, { headers: authHeaders }),
      fetch(`${srv.baseUrl}/settings`, { headers: authHeaders }),
    ]);
    for (const r of authGetCalls) {
      assert.equal(r.status, 200, `La route ${r.url} devait renvoyer 200 avec jeton valide`);
    }

    // 3. Activer marketProviderMode = 'demo' (pour tester SNTS.BRVM démo) et newsProviderMode = 'live'
    const patchRes = await fetch(`${srv.baseUrl}/settings`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ marketProviderMode: 'demo', newsProviderMode: 'live' }),
    });
    assert.equal(patchRes.status, 200);

    // 4. Si le fournisseur d'actualités réel échoue, aucun basculement silencieux vers démo : HTTP 502
    failLiveNews = true;
    const failedNewsAnalyze = await fetch(`${srv.baseUrl}/ai/analyze`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ symbol: 'SNTS.BRVM', horizon: 'moyen_terme', focus: 'macro' }),
    });
    assert.equal(failedNewsAnalyze.status, 502);
    assert.equal(capturedContexts.length, 0);

    // 5. Lorsque le flux réel réussit, les dépêches réelles (URL, date, source) sont transmises aux moteurs IA
    failLiveNews = false;
    const analyzeRes = await fetch(`${srv.baseUrl}/ai/analyze`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ symbol: 'SNTS.BRVM', horizon: 'moyen_terme', focus: 'macro' }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = (await analyzeRes.json()) as { record: HistoricalAnalysisRecord };
    assert.equal(capturedContexts.length, 1);
    assert.equal(capturedContexts[0].newsDataMode, 'live');
    assert.equal(capturedContexts[0].relatedNews[0].url, 'https://www.financialafrik.com/article-test');
    assert.equal(analyzeBody.record.newsDataMode, 'live');
    assert.equal(analyzeBody.record.newsSourcesUsed[0].source, 'Financial Afrik');
    assert.equal(analyzeBody.record.newsSourcesUsed[0].isDemo, false);

    // 6a. Une évaluation anticipée avant l'échéance (horizonTargetDate) est bloquée (HTTP 409)
    const prematureEvalRes = await fetch(
      `${srv.baseUrl}/analyses/${analyzeBody.record.id}/evaluate`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          observedPrice: Number((analyzeBody.record.referencePrice * 1.05).toFixed(2)),
          evaluationNote: 'Tentative anticipée',
        }),
      }
    );
    assert.equal(prematureEvalRes.status, 409);

    // 6b. Enregistrement ex-post authentifié et vérifié sur flux réel après échéance
    const maturedId = `an-matured-${Date.now()}`;
    await store.addAnalysis({
      ...analyzeBody.record,
      id: maturedId,
      symbol: 'SPY',
      assetName: 'SPDR S&P 500 ETF',
      region: 'GLOBAL',
      referencePrice: 580,
      currency: 'USD',
      isDemoPrice: false,
      forecastEvaluation: {
        baselinePrice: 580,
        baselineCurrency: 'USD',
        baselineRecordedAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
        horizonTargetDate: new Date(Date.now() - 86_400_000).toISOString(),
        evaluationStatus: 'En attente',
      },
    });
    const prevMarketForEval = process.env.MARKET_DATA_API_KEY;
    const prevOrigFetch = globalThis.fetch;
    process.env.MARKET_DATA_API_KEY = 'av-eval-stub-key';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('alphavantage.co')) {
        return new Response(
          JSON.stringify({
            'Time Series (Daily)': {
              '2026-12-03': { '2. high': '602', '3. low': '595', '4. close': '600', '5. volume': '1000000' },
              '2026-12-04': { '2. high': '610', '3. low': '601', '4. close': '609', '5. volume': '1200000' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return prevOrigFetch(input, init);
    }) as typeof fetch;

    try {
      const evalRes = await fetch(`${srv.baseUrl}/analyses/${maturedId}/evaluate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          evaluationNote: 'Relevé vérifié',
          observedOutcome: 'Hausse confirmée au-dessus du support',
          scenarioRelevance: 'Pertinent',
          analysisErrors: ['Léger sous-dimensionnement de la volatilité intraday'],
        }),
      });
      assert.equal(evalRes.status, 200);
      const evalJson = (await evalRes.json()) as { record: HistoricalAnalysisRecord };
      assert.equal(evalJson.record.forecastEvaluation.observedPrice, 609);
      assert.equal(evalJson.record.forecastEvaluation.evaluationStatus, 'Évalué');
      assert.equal(evalJson.record.forecastEvaluation.evaluationSource, 'live_market_verified');
      assert.equal(evalJson.record.forecastEvaluation.observedReturnPercent, 5);
      assert.equal(evalJson.record.forecastEvaluation.scenarioQuality?.scenarioRelevance, 'Pertinent');
      assert.equal(
        evalJson.record.forecastEvaluation.scenarioQuality?.observedOutcome,
        'Hausse confirmée au-dessus du support'
      );

      // Double finalisation interdite (HTTP 409)
      const secondEvalRes = await fetch(`${srv.baseUrl}/analyses/${maturedId}/evaluate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ evaluationNote: 'Tentative écrasement' }),
      });
      assert.equal(secondEvalRes.status, 409);
    } finally {
      globalThis.fetch = prevOrigFetch;
      if (prevMarketForEval === undefined) delete process.env.MARKET_DATA_API_KEY;
      else process.env.MARKET_DATA_API_KEY = prevMarketForEval;
    }

    // 7. Vérifier GET /api/health sans exposition de dbError interne
    const healthRes = await fetch(`${srv.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.dbConnected, true);
    assert.equal('dbError' in healthJson, false);

    // 8. En mode marketProviderMode='live' sans MARKET_DATA_API_KEY, /portfolio/order ne bascule PAS sur les prix démo
    const prevMarketKey = process.env.MARKET_DATA_API_KEY;
    process.env.MARKET_DATA_API_KEY = 'temp-key-for-settings';
    await fetch(`${srv.baseUrl}/settings`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ marketProviderMode: 'live' }),
    });
    delete process.env.MARKET_DATA_API_KEY;
    const liveOrderRes = await fetch(`${srv.baseUrl}/portfolio/order`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ symbol: 'SNTS.BRVM', side: 'ACHAT', quantity: 2 }),
    });
    assert.equal(liveOrderRes.status, 503);
    if (prevMarketKey !== undefined) process.env.MARKET_DATA_API_KEY = prevMarketKey;

    // 9. Vérifier que POST /api/auth/logout-all révoque immédiatement le jeton Bearer actif
    const logoutAllRes = await fetch(`${srv.baseUrl}/auth/logout-all`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(logoutAllRes.status, 200);
    const postRevokeSettings = await fetch(`${srv.baseUrl}/settings`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ cacheTtlSeconds: 90 }),
    });
    assert.equal(postRevokeSettings.status, 401);

    // 10. Vérifier que le rate limiter bloque les tentatives excessives de login (HTTP 429)
    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const loginAttempt = await fetch(`${srv.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'eyram', password: 'wrong-passcode-123' }),
      });
      if (loginAttempt.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Le rate limiter auth aurait dû renvoyer HTTP 429');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevNewsKey === undefined) delete process.env.NEWS_API_KEY;
    else process.env.NEWS_API_KEY = prevNewsKey;
  }
});
