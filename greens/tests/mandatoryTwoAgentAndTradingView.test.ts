import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type {
  AssetComparisonResult,
  HistoricalAnalysisRecord,
  HistoricalQualitySummary,
  MarketAsset,
  OhlcvCandle,
} from '../src/shared/types.ts';
import { inspectEnvReadiness } from '../src/server/config/loadEnv.ts';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import { parseTradingViewOhlcvCsv } from '../src/server/providers/market/tradingViewCsvParser.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { AIProviderManager } from '../src/server/services/ai/AIProviderManager.ts';
import { CostGuard } from '../src/server/services/ai/CostGuard.ts';
import { GeminiAnalysisService } from '../src/server/services/ai/geminiService.ts';
import { GreensGeminiCollaborator } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import {
  compareAssets,
  computeHistoricalQualitySummary,
} from '../src/server/services/ai/GreensIaEngine.ts';
import { computeTechnicalIndicatorsForAsset } from '../src/server/services/ai/technicalIndicators.ts';
import type { AIAnalysisContext } from '../src/server/services/ai/types.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import { evaluateTradingViewComparison } from '../src/server/services/market/tradingViewComparison.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import { provisionTestAdmin, TEST_ADMIN_LOGIN_BODY } from './helpers/testAdmin.ts';

async function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T>
): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    previous[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function buildWeekdayCandles(
  count: number,
  options: { startPrice?: number; mode?: 'sideways' | 'up' | 'down'; skipIndices?: number[] } = {}
): OhlcvCandle[] {
  const { startPrice = 100, mode = 'sideways', skipIndices = [] } = options;
  const skipSet = new Set(skipIndices);
  const candles: OhlcvCandle[] = [];
  const cursor = new Date('2025-01-02T00:00:00.000Z');
  let price = startPrice;
  let generated = 0;

  while (candles.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      if (!skipSet.has(generated)) {
        const osc = Math.sin(generated * 0.85) * 0.8;
        const drift = mode === 'up' ? 0.25 : mode === 'down' ? -0.25 : 0;
        const open = Number(price.toFixed(4));
        const close = Number(Math.max(1, open + drift + osc).toFixed(4));
        const high = Number((Math.max(open, close) + 0.6).toFixed(4));
        const low = Number(Math.max(0.5, Math.min(open, close) - 0.55).toFixed(4));
        const iso = cursor.toISOString();
        candles.push({
          timestamp: iso,
          date: iso.slice(0, 10),
          open,
          high,
          low,
          close,
          volume: 5000 + (generated % 5) * 700,
        });
        price = close;
      }
      generated += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return candles;
}

function buildAsset(
  symbol: string,
  count = 60,
  overrides: Partial<MarketAsset> = {}
): MarketAsset {
  const candles = count > 0 ? buildWeekdayCandles(count, { startPrice: 1.08, mode: 'sideways' }) : [];
  const latest = candles[candles.length - 1];
  const prev = candles.length > 1 ? candles[candles.length - 2] : latest;
  const price = latest?.close ?? 1.08;
  const change = latest && prev ? Number((latest.close - prev.close).toFixed(4)) : 0;
  const changePercent = prev && prev.close > 0 ? Number(((change / prev.close) * 100).toFixed(3)) : 0;
  const nowIso = new Date().toISOString();
  return {
    symbol,
    name: `${symbol} Reference`,
    region: 'GLOBAL',
    exchange: 'FX / BCE',
    exchangeCode: 'FX',
    geographicRegion: 'EUROPE',
    category: 'DEVISE',
    currency: 'USD',
    price,
    change,
    changePercent,
    dayHigh: latest?.high ?? price,
    dayLow: latest?.low ?? price,
    volumeLabel: 'N/D',
    isDemo: false,
    provider: 'Frankfurter / BCE (Test)',
    dataType: 'end_of_day_bar',
    freshnessStatus: 'END_OF_DAY',
    dataStatus: 'DELAYED',
    dataSourceLabel: 'Frankfurter / BCE',
    interval: '1D',
    lastUpdated: latest?.timestamp ?? nowIso,
    sourceTimestamp: latest?.timestamp ?? nowIso,
    fetchedAt: nowIso,
    candles,
    history: candles.map((c) => ({ date: c.date, value: c.close, volume: c.volume })),
    ...overrides,
  };
}

function buildContext(asset: MarketAsset, overrides: Partial<AIAnalysisContext> = {}): AIAnalysisContext {
  return {
    request: {
      symbol: asset.symbol,
      horizon: 'court_terme',
      focus: 'technique',
      customQuestion: 'Analyse factuelle de la série fournie.',
    },
    asset,
    relatedNews: [
      {
        id: 'n-1',
        title: 'Publication macroéconomique européenne conforme au consensus',
        summary: 'Maintien de la trajectoire de taux observée.',
        source: 'Reuters',
        publishedAt: new Date(Date.now() - 12 * 3600_000).toISOString(),
        url: 'https://www.reuters.com/markets/europe/test-macro-1',
        region: 'GLOBAL',
        relatedSymbols: [asset.symbol],
        sentimentTag: 'Neutre',
        isDemo: false,
        isAssetSpecificMatch: true,
      },
    ],
    newsDataMode: 'live',
    ...overrides,
  };
}

function validGeminiPayload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    stance: 'Neutre',
    timeHorizon: 'Court terme (1–4 semaines)',
    confidenceScore: 62,
    uncertaintyScore: 45,
    executiveSummary:
      'Seconde opinion cohérente avec les indicateurs du dossier sans extrapolation fondamentale.',
    newsSentimentSummary: 'Dépêche macroéconomique Reuters neutre et horodatée.',
    marketPerformanceSummary: 'Évolution mesurée sur les clôtures journalières transmises.',
    bullishFactors: ['Stabilité relative autour des moyennes mobiles calculées'],
    riskFactors: ['Risque macroéconomique sur les écarts de taux et absence de volumes spot'],
    contradictoryEvidence: ['Momentum équilibré sans signal directionnel marqué'],
    assumptions: ['Absence de choc de politique monétaire non annoncé'],
    missingData: ['Carnet d’ordres intrajournalier et fondamentaux absents'],
    regionalContext: 'Zone euro / dollar USD sous régime de taux directeurs.',
    dataLimitations: ['Série quotidienne fin de séance, non temps réel'],
    scenario: 'Poursuite de la consolidation dans la borne technique observée.',
    expectedDirectionOrThreshold: 'Surveillance des niveaux de support et résistance du dossier.',
    invalidationConditions: ['Cassure nette en clôture journalière hors bande de Bollinger'],
    citedSources: ['https://www.reuters.com/markets/europe/test-macro-1'],
    verifiedFactsUsed: ['Série quotidienne horodatée transmise par GREENS IA'],
    calculatedMetricsReferenced: ['SMA 20 et RSI 14 issus du dossier'],
    alternativeScenarios: ['Reprise de volatilité en cas de surprise d’inflation'],
    inconsistenciesDetected: ['Aucune donnée fondamentale fournie'],
    riskIndicators: [
      { label: 'Volatilité', level: 'Modéré', score: 44, rationale: 'Dispersion contrôlée.' },
      { label: 'Liquidité', level: 'Faible', score: 20, rationale: 'Paire majeure liquide.' },
      { label: 'Macro', level: 'Modéré', score: 52, rationale: 'Sensibilité aux banques centrales.' },
      { label: 'Incertitude', level: 'Modéré', score: 45, rationale: 'Horizon court terme.' },
    ],
    ...overrides,
  });
}

test('Test 1 — Greens IA seul, sans Gemini (mode greens_only et sans clé API)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest1',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      let geminiCalls = 0;
      const collab = new GreensGeminiCollaborator({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        clientFactory: () => ({
          models: {
            async generateContent() {
              geminiCalls += 1;
              return { text: validGeminiPayload() };
            },
          },
        }),
      });

      const ctx = buildContext(buildAsset('EURUSD', 210));
      const res = await collab.run(ctx, undefined, { mode: 'greens_only' });
      assert.equal(geminiCalls, 0, 'Aucun appel Gemini en mode greens_only');
      assert.equal(res.analysisMode, 'greens_only');
      assert.equal(res.withoutSecondOpinion, true);
      assert.equal(res.executionStrategy, 'greens_autonomous_only');
      assert.equal(res.greensIa.status, 'completed');
      assert.equal(typeof res.greensIa.indicators.sma20, 'number');
      assert.equal(typeof res.greensIa.indicators.sma50, 'number');
      assert.equal(typeof res.greensIa.indicators.sma200, 'number');
      assert.equal(typeof res.greensIa.indicators.rsi14, 'number');
    }
  );

  await withEnv({ GEMINI_API_KEY: undefined, MY_GEMINI_API_KEY: undefined }, async () => {
    const collabNoKey = new GreensGeminiCollaborator({
      costGuard: new CostGuard({ budgetFcfa: 0 }),
    });
    const resNoKey = await collabNoKey.run(buildContext(buildAsset('EURUSD', 60)));
    assert.equal(resNoKey.withoutSecondOpinion, true);
    assert.equal(resNoKey.greensIa.status, 'completed');
    assert.equal(resNoKey.gemini.status, 'unavailable');
  });
});

test('Test 2 — Gemini seul, avec un dossier de données valide', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest2',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      const service = new GeminiAnalysisService({
        clientFactory: () => ({
          models: {
            async generateContent() {
              return { text: validGeminiPayload({ stance: 'Neutre' }) };
            },
          },
        }),
      });
      const result = await service.analyze(buildContext(buildAsset('EURUSD', 60)));
      assert.equal(result.provider, 'gemini');
      assert.equal(result.status, 'success');
      assert.equal(result.stance, 'Neutre');
      assert.deepEqual(result.citedSources, ['https://www.reuters.com/markets/europe/test-macro-1']);
    }
  );
});

test('Test 3 — Collaboration normale entre les deux (+ cache SHA-256 + bypassCache + révision)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest3',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
      AI_CACHE_TTL_SECONDS: '600',
    },
    async () => {
      let calls = 0;
      const guard = new CostGuard({ budgetFcfa: 0 });
      const collab = new GreensGeminiCollaborator({
        costGuard: guard,
        clientFactory: () => ({
          models: {
            async generateContent() {
              calls += 1;
              if (calls <= 2) {
                return {
                  text: validGeminiPayload({
                    stance: 'Constructif',
                    executiveSummary:
                      'Le titre semble en fort surachat avec une source non vérifiée.',
                    citedSources: ['https://invented-domain.exemple/article'],
                  }),
                };
              }
              return {
                text: validGeminiPayload({
                  stance: 'Neutre',
                  confidenceScore: 54,
                  executiveSummary:
                    'Révision après objections : posture ramenée à Neutre et source retirée.',
                  citedSources: ['https://www.reuters.com/markets/europe/test-macro-1'],
                }),
              };
            },
          },
        }),
      });

      const ctx = buildContext(buildAsset('EURUSD', 60));
      const first = await collab.run(ctx);
      assert.equal(first.executionStrategy, 'greens_plus_gemini');
      assert.equal(first.fromCache, false);
      assert.equal(calls, 1);

      // Second appel strictement identique -> cache local (0 appel Gemini)
      const second = await collab.run(ctx);
      assert.equal(second.fromCache, true);
      assert.ok(second.cacheKeyHash && second.cacheKeyHash.length === 12);
      assert.equal(calls, 1, 'Le cache doit éviter un 2e appel Gemini');
      assert.equal(collab.cache.getStats().hits, 1);
      assert.ok(
        new AIProviderManager({ costGuard: guard })
          .getGovernanceSnapshot()
          .recentLogs.some((l) => l.outcome === 'cached_hit')
      );

      // bypassCache -> force un nouvel appel
      const forced = await collab.run(ctx, undefined, { bypassCache: true });
      assert.equal(forced.fromCache, false);
      assert.equal(calls, 2);

      // Étape 3b : révision sur objections
      assert.ok(
        (forced.confrontation.objectionsForGemini?.length ?? 0) > 0,
        'Des objections doivent être générées suite aux rejets'
      );
      const revised = await collab.reviseWithObjections(ctx, forced);
      assert.equal(calls, 3);
      assert.equal(revised.confrontation.revisionRound?.executed, true);
      assert.equal(revised.confrontation.revisionRound?.status, 'revised');
      assert.equal(revised.confrontation.revisionRound?.revisedStance, 'Neutre');
    }
  );
});

test('Test 4 — Désaccord entre les deux agents (objections, rejets, anti-inflation)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest4',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      const collab = new GreensGeminiCollaborator({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        clientFactory: () => ({
          models: {
            async generateContent() {
              return {
                text: validGeminiPayload({
                  stance: 'Constructif',
                  confidenceScore: 98,
                  executiveSummary: 'Le marché est en situation extrême de surachat immédiat.',
                  citedSources: ['https://fake-source.exemple/nowhere'],
                }),
              };
            },
          },
        }),
      });

      const ctx = buildContext(buildAsset('EURUSD', 60));
      const res = await collab.run(ctx);
      assert.ok(res.confrontation.rejectedFromGemini.length >= 2);
      assert.ok(res.confrontation.disagreements.length >= 1);
      assert.ok((res.confrontation.objectionsForGemini?.length ?? 0) >= 1);
      assert.ok((res.confrontation.requestedVerifications?.length ?? 0) >= 1);
      assert.ok(
        res.confrontation.confidenceInflationBlocked ||
          res.confrontation.finalConfidenceScore < res.greensIa.confidenceScore
      );
    }
  );
});

test('Test 5 — Données de marché manquantes (indicateurs null + raisons)', () => {
  const shortAsset = buildAsset('THIN', 3);
  const ind = computeTechnicalIndicatorsForAsset(shortAsset);
  assert.equal(ind.sma20, null);
  assert.equal(ind.sma50, null);
  assert.equal(ind.sma200, null);
  assert.equal(ind.rsi14, null);
  assert.equal(ind.macd, null);
  assert.ok(ind.insufficientIndicators.length >= 4);

  const emptyAsset = buildAsset('EMPTY', 0);
  const indEmpty = computeTechnicalIndicatorsForAsset(emptyAsset);
  assert.equal(indEmpty.barCount, 0);
  assert.equal(indEmpty.sma20, null);
});

test('Test 6 — Données fictives en mode Démo (plafond + NON_COMPARABLE + exclusion stats)', async () => {
  await withEnv({ GEMINI_API_KEY: undefined, MY_GEMINI_API_KEY: undefined }, async () => {
    const demoAsset = buildAsset('DEMO_SYM', 60, {
      isDemo: true,
      freshnessStatus: 'DEMO',
      dataType: 'demo_snapshot',
      provider: 'DemoMarketProvider',
    });
    const collab = new GreensGeminiCollaborator({ costGuard: new CostGuard({ budgetFcfa: 0 }) });
    const res = await collab.run(buildContext(demoAsset, { newsDataMode: 'demo' }));
    assert.ok(res.greensIa.confidenceScore <= 45, `Score démo doit être plafonné, obtenu ${res.greensIa.confidenceScore}`);

    const cmp = evaluateTradingViewComparison({
      symbol: 'DEMO_SYM',
      greensSymbol: 'DEMO_SYM',
      exchange: 'DEMO',
      currency: 'USD',
      interval: '1D',
      greensInterval: '1D',
      priceType: 'end_of_day_close',
      sessionDate: '2025-03-20',
      tradingViewPrice: 100,
      tradingViewObservedAt: '2025-03-20T16:00:00.000Z',
      tradingViewStatus: 'end_of_day',
      greensPrice: 100,
      greensProvider: 'DemoMarketProvider',
      greensTimestamp: '2025-03-20T16:00:00.000Z',
      greensFreshnessStatus: 'DEMO',
      greensCurrency: 'USD',
      greensDataType: 'demo_snapshot',
    });
    assert.equal(cmp.comparable, false);
    assert.equal(cmp.comparabilityLevel, 'NON_COMPARABLE');

    const summary = computeHistoricalQualitySummary([
      {
        id: 'demo-rec',
        isDemoAnalysis: true,
        isDemoPrice: true,
        forecastEvaluation: {
          evaluationStatus: 'Non applicable (Démo)',
          observedReturnPercent: 25,
          scenarioQuality: { scenarioRelevance: 'Pertinent' },
        },
        collaborativeReport: res,
      } as unknown as HistoricalAnalysisRecord,
    ]);
    assert.equal(summary.totalAnalyses, 1);
    assert.equal(summary.demoCount, 1);
    assert.equal(summary.realOrImportedCount, 0);
    assert.equal(summary.evaluatedRealCount, 0);
    assert.equal(summary.averageObservedReturnPercent, null);
  });
});

test('Test 8 — Quota Gemini épuisé (RPM dépassé et HTTP 429 RESOURCE_EXHAUSTED)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest8',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
      GEMINI_FREE_RPM_LIMIT: '1',
      GEMINI_FREE_RPD_LIMIT: '10',
    },
    async () => {
      const guard429 = new CostGuard({ budgetFcfa: 0 });
      const collab429 = new GreensGeminiCollaborator({
        costGuard: guard429,
        clientFactory: () => ({
          models: {
            async generateContent() {
              throw new Error('429 RESOURCE_EXHAUSTED');
            },
          },
        }),
      });
      const res429 = await collab429.run(buildContext(buildAsset('EURUSD', 60)));
      assert.equal(res429.gemini.status, 'rate_limited');
      assert.equal(res429.gemini.providerStatusCode, 'QUOTA_EXHAUSTED');
      assert.equal(res429.withoutSecondOpinion, true);
      const geminiSnap = new AIProviderManager({ costGuard: guard429 })
        .getGovernanceSnapshot()
        .providers.find((p) => p.id === 'gemini');
      assert.ok(geminiSnap?.suspendedUntil, 'Une période de suspension doit être appliquée');
    }
  );
});

test('Test 9 — Réponse Gemini mal structurée (non-JSON et JSON incomplet)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest9',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      for (const badText of ['pas du json du tout', '{}']) {
        const collab = new GreensGeminiCollaborator({
          costGuard: new CostGuard({ budgetFcfa: 0 }),
          clientFactory: () => ({
            models: {
              async generateContent() {
                return { text: badText };
              },
            },
          }),
        });
        const res = await collab.run(buildContext(buildAsset('EURUSD', 60)));
        assert.equal(res.gemini.status, 'error');
        assert.equal(res.gemini.errorCode, 'invalid_output');
        assert.equal(res.withoutSecondOpinion, true);
        assert.equal(res.greensIa.status, 'completed');
      }
    }
  );
});

test('Test 10 — Erreur ou interruption réseau (ECONNRESET + AbortController timeout)', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest10',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      // 1. ECONNRESET
      const collabNet = new GreensGeminiCollaborator({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        clientFactory: () => ({
          models: {
            async generateContent() {
              throw new Error('read ECONNRESET');
            },
          },
        }),
      });
      const resNet = await collabNet.run(buildContext(buildAsset('EURUSD', 60)));
      assert.equal(resNet.withoutSecondOpinion, true);
      assert.notEqual(resNet.gemini.status, 'success');
      assert.equal(resNet.greensIa.status, 'completed');

      // 2. Interruption timeout via AbortController
      let observedSignal: AbortSignal | undefined;
      const collabSlow = new GreensGeminiCollaborator({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        timeoutMs: 40,
        clientFactory: () => ({
          models: {
            generateContent(args) {
              const cfg = args.config as { abortSignal?: AbortSignal } | undefined;
              observedSignal = cfg?.abortSignal;
              return new Promise<{ text?: string }>((_resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('late')), 5000);
                timer.unref?.();
                observedSignal?.addEventListener(
                  'abort',
                  () => {
                    clearTimeout(timer);
                    reject(new Error('aborted'));
                  },
                  { once: true }
                );
              });
            },
          },
        }),
      });
      const resSlow = await collabSlow.run(buildContext(buildAsset('EURUSD', 60)));
      assert.equal(observedSignal?.aborted, true, 'AbortSignal doit être déclenché au timeout');
      assert.equal(resSlow.withoutSecondOpinion, true);
      assert.equal(resSlow.gemini.status, 'timeout');
    }
  );
});

test('Test 11 — Vérification du rapport final & clause de non-garantie des quotas locaux', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyTest11',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
    },
    async () => {
      const guard = new CostGuard({ budgetFcfa: 0 });
      const snap = new AIProviderManager({ costGuard: guard }).getGovernanceSnapshot();
      assert.ok(snap.localQuotaDisclaimer && snap.localQuotaDisclaimer.length > 20);
      const geminiSnap = snap.providers.find((p) => p.id === 'gemini');
      assert.equal(geminiSnap?.quotaExposedByProvider, false);

      const collab = new GreensGeminiCollaborator({
        costGuard: guard,
        clientFactory: () => ({
          models: {
            async generateContent() {
              return { text: validGeminiPayload({ confidenceScore: 99 }) };
            },
          },
        }),
      });
      const res = await collab.run(buildContext(buildAsset('EURUSD', 60)));
      assert.ok(res.greensIa.executiveSummary.length > 0);
      assert.ok(res.gemini.interpretationSummary && res.gemini.interpretationSummary.length > 0);
      assert.ok(Array.isArray(res.confrontation.agreements));
      assert.ok(Array.isArray(res.confrontation.disagreements));
      assert.ok(res.confrontation.validationChecks.length >= 1);
      assert.ok(res.finalReport.majorRisks.length >= 1);
      assert.ok(res.finalReport.mainScenario.length > 0);
      assert.ok(Array.isArray(res.finalReport.missingData));
      assert.ok(res.finalReport.executiveConclusion.length > 0);
      assert.ok(res.finalReport.confidenceScore <= res.greensIa.confidenceScore);
    }
  );
});

test('CSV TradingView : détection auto nom de fichier, trous, fuseau, SMA 200, et comparaison non comparable', () => {
  // 25 jours ouvrés avec 3 jours manquants (indices 5, 6, 7)
  const candles = buildWeekdayCandles(25, { startPrice: 180, mode: 'up', skipIndices: [5, 6, 7] });
  const header = 'time,open,high,low,close,Volume,Volume MA,MA,SMA 50,SMA 200,RSI,MACD';
  const rows = candles.map((c, i) =>
    [
      `${c.date}T14:30:00-05:00`,
      c.open,
      c.high,
      c.low,
      c.close,
      c.volume ?? 1000,
      900,
      (c.close - 1).toFixed(2),
      (c.close - 3).toFixed(2),
      (c.close - 10).toFixed(2),
      (50 + (i % 5)).toFixed(2),
      '0.42',
    ].join(',')
  );
  const parsed = parseTradingViewOhlcvCsv([header, ...rows].join('\n'), {
    fileName: 'NASDAQ_AAPL, 1D.csv',
  });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.dataset.symbol, 'AAPL');
    assert.equal(parsed.dataset.autoDetectedSymbol, true);
    assert.equal(parsed.dataset.interval, '1D');
    assert.equal(parsed.dataset.autoDetectedInterval, true);
    assert.equal(parsed.dataset.currency, 'USD');
    assert.ok(parsed.dataset.sourceTimezone && parsed.dataset.sourceTimezone.length > 0);
    assert.ok((parsed.dataset.missingBarsEstimate ?? 0) >= 3);
    assert.ok(typeof parsed.dataset.latestTvIndicators?.sma200 === 'number');
    assert.equal(parsed.dataset.latestTvIndicators?.macdLine, 0.42);
  }

  // Comparateur multi-actifs
  const multi = compareAssets([buildAsset('EURUSD', 210), buildAsset('USDXOF', 210, { currency: 'XOF' })], ['UNKNOWN']);
  assert.equal(multi.rows.length, 2);
  assert.deepEqual(multi.missingSymbols, ['UNKNOWN']);
  assert.ok(typeof multi.rows[0].sma200 === 'number');

  // Séries incompatibles : actif différent & période disjointe
  const diffSymbol = evaluateTradingViewComparison({
    symbol: 'AAPL',
    greensSymbol: 'MSFT',
    exchange: 'NASDAQ',
    currency: 'USD',
    interval: '1D',
    greensInterval: '1D',
    priceType: 'end_of_day_close',
    sessionDate: '2025-03-20',
    tradingViewPrice: 190,
    tradingViewObservedAt: '2025-03-20T16:00:00.000Z',
    tradingViewStatus: 'end_of_day',
    greensPrice: 400,
    greensProvider: 'CSV',
    greensTimestamp: '2025-03-20T16:00:00.000Z',
    greensFreshnessStatus: 'IMPORTED',
    greensCurrency: 'USD',
  });
  assert.equal(diffSymbol.comparable, false);
  assert.equal(diffSymbol.comparabilityLevel, 'NON_COMPARABLE');

  const disjointPeriod = evaluateTradingViewComparison({
    symbol: 'AAPL',
    greensSymbol: 'AAPL',
    exchange: 'NASDAQ',
    currency: 'USD',
    interval: '1D',
    greensInterval: '1D',
    priceType: 'end_of_day_close',
    sessionDate: '2025-03-20',
    tvPeriodStart: '2024-01-01',
    tvPeriodEnd: '2024-06-01',
    greensPeriodStart: '2025-01-01',
    greensPeriodEnd: '2025-03-20',
    tradingViewPrice: 190,
    tradingViewObservedAt: '2025-03-20T16:00:00.000Z',
    tradingViewStatus: 'end_of_day',
    greensPrice: 190,
    greensProvider: 'CSV',
    greensTimestamp: '2025-03-20T16:00:00.000Z',
    greensFreshnessStatus: 'IMPORTED',
    greensCurrency: 'USD',
  });
  assert.equal(disjointPeriod.comparable, false);
  assert.equal(disjointPeriod.comparabilityLevel, 'NON_COMPARABLE');
});

test('Tests 7 & 12 + HTTP : absence OpenAI/Anthropic, 404 actif réel indisponible, import CSV auto, compare, run-gemini, revise & evaluate', async () => {
  // Vérification statique de l'absence OpenAI/Anthropic
  const root = process.cwd();
  const [pkgRaw, envEx, htmlRaw, metaRaw, loadEnvRaw] = await Promise.all([
    fs.readFile(path.join(root, 'package.json'), 'utf8'),
    fs.readFile(path.join(root, '.env.example'), 'utf8'),
    fs.readFile(path.join(root, 'index.html'), 'utf8'),
    fs.readFile(path.join(root, 'metadata.json'), 'utf8'),
    fs.readFile(path.join(root, 'src/server/config/loadEnv.ts'), 'utf8'),
  ]);
  for (const [name, content] of [
    ['package.json', pkgRaw],
    ['.env.example', envEx],
    ['index.html', htmlRaw],
    ['metadata.json', metaRaw],
    ['loadEnv.ts', loadEnvRaw],
  ]) {
    assert.doesNotMatch(
      content,
      /openai|anthropic|gpt-|claude/i,
      `Référence interdite détectée dans ${name}`
    );
  }
  const readiness = inspectEnvReadiness([]);
  assert.equal('openai' in readiness.configuredProviders, false);
  assert.equal('anthropic' in readiness.configuredProviders, false);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'greens-mandatory-http-'));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return originalFetch(input, init);
    }
    if (url.includes('gnews.io')) {
      return new Response(JSON.stringify({ totalArticles: 0, articles: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ base: 'EUR', rates: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  await withEnv(
    {
      GEMINI_API_KEY: 'AIzaSyFakeKeyHttp12',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
      NEWS_API_KEY: 'gnews_mock_test_12',
      AI_BUDGET_FCFA: '0',
      SESSION_SECRET: crypto.randomBytes(48).toString('hex'),
      ADMIN_PASSCODE: 'K8mN!pQ5#vT2wY9@',
      GEMINI_FREE_RPM_LIMIT: '20',
    },
    async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
      await store.init();
      await store.updateSettings({ marketProviderMode: 'live', newsProviderMode: 'live' });
      const authService = new AuthService(store);
      await provisionTestAdmin(authService);
      const datasetStore = new ImportedDatasetStore(':memory:');
      const guard = new CostGuard({ budgetFcfa: 0 });
      let geminiTurn = 0;
      const collaborator = new GreensGeminiCollaborator({
        costGuard: guard,
        clientFactory: () => ({
          models: {
            async generateContent() {
              geminiTurn += 1;
              if (geminiTurn === 1) {
                return {
                  text: validGeminiPayload({
                    stance: 'Constructif',
                    executiveSummary: 'Zone de surachat marquée.',
                    citedSources: ['https://hallucinated.exemple/x'],
                  }),
                };
              }
              return {
                text: validGeminiPayload({
                  stance: 'Neutre',
                  executiveSummary: 'Révisé en Neutre après objections de GREENS IA.',
                  citedSources: [],
                }),
              };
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

        // GET /api/ai/status sans openai/anthropic/claude + cache présent
        const statusRes = await fetch(`${baseUrl}/ai/status`, { headers });
        assert.equal(statusRes.status, 200);
        const statusText = await statusRes.text();
        assert.doesNotMatch(statusText, /openai|anthropic|claude/i);
        const statusJson = JSON.parse(statusText) as { cache?: unknown; costGuard?: { localQuotaDisclaimer?: string } };
        assert.ok(statusJson.cache);
        assert.ok(statusJson.costGuard?.localQuotaDisclaimer);

        // Ancien endpoint manual-dossier -> 404
        const manualRes = await fetch(`${baseUrl}/ai/manual-dossier`, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        });
        assert.equal(manualRes.status, 404);

        // Test 7 : actif réel indisponible (BRVM-C en mode live sans CSV) -> 404 sans repli Démo
        const unavailRes = await fetch(`${baseUrl}/ai/analyze`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ symbol: 'BRVM-C', horizon: 'court_terme', focus: 'technique' }),
        });
        assert.equal(unavailRes.status, 404);

        // Test 5 HTTP : symbole inconnu -> 404
        const unknownRes = await fetch(`${baseUrl}/ai/analyze`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ symbol: 'ZZZZUNKNOWN', horizon: 'court_terme', focus: 'technique' }),
        });
        assert.equal(unknownRes.status, 404);

        // Import CSV SANS symbol explicite (détection auto depuis fileName)
        const candles = buildWeekdayCandles(40, { startPrice: 150, mode: 'sideways' });
        const csvText = [
          'time,open,high,low,close,volume,SMA 200',
          ...candles.map((c) => `${c.date},${c.open},${c.high},${c.low},${c.close},${c.volume},140`),
        ].join('\n');
        const impRes = await fetch(`${baseUrl}/markets/import-csv`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ fileName: 'NASDAQ_TESTA, 1D.csv', timezone: 'UTC', csvText }),
        });
        assert.equal(impRes.status, 200);
        const impJson = (await impRes.json()) as { dataset: { symbol: string; autoDetectedSymbol?: boolean } };
        assert.equal(impJson.dataset.symbol, 'TESTA');
        assert.equal(impJson.dataset.autoDetectedSymbol, true);

        // GET /api/markets/compare
        const cmpRes = await fetch(`${baseUrl}/markets/compare?symbols=TESTA,MISSING_X`, { headers });
        assert.equal(cmpRes.status, 200);
        const cmpJson = (await cmpRes.json()) as AssetComparisonResult;
        assert.equal(cmpJson.rows.length, 1);
        assert.deepEqual(cmpJson.missingSymbols, ['MISSING_X']);

        // 1. GREENS IA seul
        const gRes = await fetch(`${baseUrl}/ai/analyze`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            symbol: 'TESTA',
            horizon: 'court_terme',
            focus: 'technique',
            mode: 'greens_only',
          }),
        });
        assert.equal(gRes.status, 200);
        const gJson = (await gRes.json()) as { record: HistoricalAnalysisRecord };
        assert.equal(gJson.record.collaborativeReport?.analysisMode, 'greens_only');
        assert.equal(gJson.record.collaborativeReport?.withoutSecondOpinion, true);
        assert.equal(geminiTurn, 0);

        // 2. Étape 2 différée : run-gemini
        const rgRes = await fetch(`${baseUrl}/analyses/${gJson.record.id}/run-gemini`, {
          method: 'POST',
          headers,
        });
        assert.equal(rgRes.status, 200);
        const rgJson = (await rgRes.json()) as { record: HistoricalAnalysisRecord };
        assert.equal(rgJson.record.gemini.status, 'success');
        assert.equal(geminiTurn, 1);

        // 3. Étape 3b : revise
        const revRes = await fetch(`${baseUrl}/analyses/${gJson.record.id}/revise`, {
          method: 'POST',
          headers,
        });
        assert.equal(revRes.status, 200);
        const revJson = (await revRes.json()) as { record: HistoricalAnalysisRecord };
        assert.equal(revJson.record.collaborativeReport?.confrontation.revisionRound?.executed, true);
        assert.equal(revJson.record.gemini.stance, 'Neutre');
        assert.equal(geminiTurn, 2);

        // 4. Évaluation ex-post avec ratings séparés (après expiration horizon simulée)
        const stored = await store.getAnalysisById(gJson.record.id);
        assert.ok(stored?.forecastEvaluation);
        stored.forecastEvaluation.horizonTargetDate = new Date(Date.now() - 86_400_000).toISOString();
        await store.updateAnalysis(stored);

        const evRes = await fetch(`${baseUrl}/analyses/${gJson.record.id}/evaluate`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            scenarioRelevance: 'Partiel',
            indicatorCoherenceRating: 'Cohérent',
            dataQualityRating: 'Élevée',
            observedOutcome: 'Consolidation conforme.',
            analysisErrors: ['Amplitude légère surestimée'],
          }),
        });
        assert.equal(evRes.status, 200);

        const listRes = await fetch(`${baseUrl}/analyses`, { headers });
        assert.equal(listRes.status, 200);
        const listJson = (await listRes.json()) as { qualitySummary?: HistoricalQualitySummary };
        assert.equal(listJson.qualitySummary?.evaluatedRealCount, 1);
        assert.equal(listJson.qualitySummary?.relevanceCounts.Partiel, 1);
        assert.equal(listJson.qualitySummary?.indicatorCoherenceCounts.Cohérent, 1);
        assert.equal(listJson.qualitySummary?.dataQualityCounts.Élevée, 1);
        assert.equal(listJson.qualitySummary?.revisedConfrontationsCount, 1);
        assert.equal(listJson.qualitySummary?.totalAnalysisErrorsLogged, 1);
      } finally {
        server.closeAllConnections?.();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  );

  globalThis.fetch = originalFetch;
  await fs.rm(tmpDir, { recursive: true, force: true });
});
