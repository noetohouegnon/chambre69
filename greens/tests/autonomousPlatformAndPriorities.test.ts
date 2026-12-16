import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type {
  FundamentalMetricsSnapshot,
  FundamentalMetricValue,
  HistoricalAnalysisRecord,
  MarketAsset,
  OhlcvCandle,
  VirtualPortfolioState,
} from '../src/shared/types.ts';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import {
  PUBLIC_RSS_FEEDS,
  PublicRssNewsProvider,
} from '../src/server/providers/news/publicRssNewsProvider.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { AIProviderManager } from '../src/server/services/ai/AIProviderManager.ts';
import { AnalysisCache } from '../src/server/services/ai/analysisCache.ts';
import {
  CostGuard,
  getConfiguredGeminiFreeLimits,
  isModelAllowedFreeTier,
  parseRetryAfterMs,
} from '../src/server/services/ai/CostGuard.ts';
import {
  FALLBACK_FREE_TIER_GEMINI_MODEL,
  testGeminiConnectivity,
} from '../src/server/services/ai/geminiService.ts';
import { GreensGeminiCollaborator } from '../src/server/services/ai/GreensGeminiCollaborator.ts';
import { AI_ROLE_DEFINITIONS } from '../src/server/services/ai/specializedRoles.ts';
import { computeTechnicalIndicatorsForAsset } from '../src/server/services/ai/technicalIndicators.ts';
import type { AIAnalysisContext } from '../src/server/services/ai/types.ts';
import {
  buildCurrencyAnalysis,
  buildFinancialCalendar,
  buildSectorAnalysis,
  computePortfolioAnalytics,
  runBacktest,
} from '../src/server/services/analytics/advancedAnalyticsService.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';
import {
  computeReturnScenarios,
  computeRiskScore,
  MINIMUM_SCENARIO_BARS,
} from '../src/server/services/market/riskReturnEngine.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import {
  DEFAULT_SURVEILLANCE_CONFIG,
  detectAnomaliesForAssets,
  MarketSurveillanceService,
} from '../src/server/services/surveillance/marketSurveillanceService.ts';
import { provisionTestAdmin, TEST_ADMIN_LOGIN_BODY } from './helpers/testAdmin.ts';

async function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T>
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function buildOscillatingCandles(count: number, startPrice = 100): OhlcvCandle[] {
  const candles: OhlcvCandle[] = [];
  const startMs = Date.now() - Math.ceil(count * 1.55) * 24 * 60 * 60 * 1000;
  const cursor = new Date(startMs);
  let i = 0;
  while (candles.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      // Alternance de phases haussières et baissières pour déclencher SMA/RSI/MACD
      const wave = Math.sin(i / 6.5) * 14 + Math.cos(i / 3.1) * 3;
      const trend = i * 0.12;
      const close = Number(Math.max(5, startPrice + wave + trend).toFixed(4));
      const open = i === 0 ? close : candles[i - 1].close;
      const high = Number((Math.max(open, close) + 1.2).toFixed(4));
      const low = Number(Math.max(1, Math.min(open, close) - 1.1).toFixed(4));
      const iso = cursor.toISOString();
      candles.push({
        timestamp: iso,
        date: iso.slice(0, 10),
        open,
        high,
        low,
        close,
        volume: 10000 + (i % 7) * 800,
      });
      i += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return candles;
}

function buildMarketAsset(
  symbol: string,
  count = 90,
  overrides: Partial<MarketAsset> = {}
): MarketAsset {
  const candles = buildOscillatingCandles(count, 100);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2] ?? last;
  const change = last ? Number((last.close - prev.close).toFixed(4)) : 0;
  const changePercent =
    last && prev.close > 0 ? Number(((change / prev.close) * 100).toFixed(2)) : 0;
  const nowIso = new Date().toISOString();
  return {
    symbol,
    name: `${symbol} Test Asset`,
    region: 'GLOBAL',
    exchange: 'NASDAQ',
    category: 'ACTION',
    currency: 'USD',
    price: last?.close ?? 100,
    change,
    changePercent,
    dayHigh: last?.high ?? 101,
    dayLow: last?.low ?? 99,
    volumeLabel: '12 000',
    isDemo: false,
    freshnessStatus: 'END_OF_DAY',
    dataStatus: 'HISTORICAL',
    interval: '1D',
    provider: 'Test Provider',
    dataSourceLabel: 'Test Provider (EOD)',
    lastUpdated: last?.timestamp ?? nowIso,
    sourceTimestamp: last?.timestamp ?? nowIso,
    fetchedAt: nowIso,
    candles,
    history: candles.map((c) => ({ date: c.date, value: c.close })),
    ...overrides,
  };
}

function buildEmptyFundamentals(symbol: string): FundamentalMetricsSnapshot {
  const empty = (label: string, unit = 'USD'): FundamentalMetricValue => ({
    label,
    value: null,
    unit,
    currency: unit === 'USD' ? 'USD' : null,
    period: null,
    filedAt: null,
    source: 'N/D',
    formatted: 'N/D',
  });
  return {
    symbol,
    entityName: null,
    cik: null,
    available: false,
    status: 'INSUFFICIENT_DATA',
    provider: 'SEC EDGAR',
    currency: 'USD',
    fiscalPeriod: null,
    filedAt: null,
    fetchedAt: new Date().toISOString(),
    sourceUrl: null,
    note: 'Données fondamentales non disponibles pour cet actif de test.',
    metrics: {
      revenue: empty('Chiffre d’affaires'),
      revenueGrowthYoY: empty('Croissance CA YoY', '%'),
      netIncome: empty('Résultat net'),
      netMarginPct: empty('Marge nette', '%'),
      operatingIncome: empty('Résultat opérationnel'),
      longTermDebt: empty('Dette long terme'),
      cashAndEquivalents: empty('Trésorerie'),
      operatingCashFlow: empty('Flux opérationnel'),
      freeCashFlow: empty('Free Cash Flow'),
      stockholdersEquity: empty('Capitaux propres'),
      totalAssets: empty('Total actif'),
      debtToEquity: empty('Dette / Fonds propres', 'x'),
      roePct: empty('ROE', '%'),
      roaPct: empty('ROA', '%'),
      epsDiluted: empty('BPA dilué', 'USD/action'),
      dividendsPaid: empty('Dividendes versés'),
    },
  };
}

function buildGeminiJsonPayload(withRoles = false): string {
  const roleBlock = {
    stance: 'Neutre',
    observations: ['Tendance mesurée sur la fenêtre récente.'],
    assumptions: ['Continuité du régime de volatilité actuel.'],
    risks: ['Retournement brusque sur surprise macro.'],
    conclusion: 'Lecture prudente fondée sur les chiffres vérifiés.',
  };
  return JSON.stringify({
    stance: 'Prudent',
    timeHorizon: 'Moyen terme (1–6 mois)',
    confidenceScore: 54,
    uncertaintyScore: 46,
    executiveSummary: 'Analyse critique structurée basée uniquement sur la série transmise.',
    newsSentimentSummary: 'Flux neutre sans catalyseur exceptionnel.',
    marketPerformanceSummary: 'Oscillation modérée autour de la moyenne mobile.',
    bullishFactors: ['Rebond technique à proximité du support'],
    riskFactors: ['Volatilité cyclique et absence de fondamentaux audités'],
    contradictoryEvidence: ['Signaux mixtes entre tendance courte et longue'],
    assumptions: ['Absence de choc de liquidité'],
    missingData: ['États financiers complets absents'],
    regionalContext: 'Marché mondial de référence.',
    dataLimitations: ['Série journalière de test'],
    scenario: 'Évolution en canal entre 90 et 115 USD.',
    expectedDirectionOrThreshold: 'Surveillance du seuil 95 USD.',
    invalidationConditions: ['Clôture nette sous 88 USD'],
    citedSources: [],
    alternativeScenarios: ['Extension haussière au-dessus de 115 USD'],
    riskIndicators: [
      { label: 'Volatilité', level: 'Modéré', score: 48, rationale: 'Amplitude oscillatoire.' },
      { label: 'Liquidité', level: 'Faible', score: 22, rationale: 'Volume stable.' },
    ],
    ...(withRoles
      ? {
          roleAnalyses: {
            macro: roleBlock,
            fundamental: roleBlock,
            technical: roleBlock,
            news_events: roleBlock,
            risk: roleBlock,
            critique: roleBlock,
            orchestrator: roleBlock,
          },
        }
      : {}),
  });
}

test('P1 Auth : premier admin local unique (Argon2id), refus distant/proxy, persistance, changement de mot de passe et révocation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-p1-auth-'));
  const storePath = path.join(tmpDir, 'store.json');
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const local = { remoteAddress: '127.0.0.1', hasForwardingHeaders: false, trustProxyHops: 0 };
  const remote = { remoteAddress: '198.51.100.20', hasForwardingHeaders: false, trustProxyHops: 0 };
  const proxied = { remoteAddress: '127.0.0.1', hasForwardingHeaders: true, trustProxyHops: 0 };

  try {
    let firstToken = '';
    await withEnv({ NODE_ENV: 'development', SESSION_SECRET: sessionSecret, INITIAL_ADMIN_USERNAME: 'eyram' }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(storePath));
      const auth = new AuthService(store);

      const stRemote = await auth.getAuthStatus(undefined, remote);
      assert.equal(stRemote.adminConfigured, false);
      assert.equal(stRemote.setupAvailable, false);
      assert.ok(stRemote.setupBlockedReason);
      assert.equal(stRemote.suggestedUsername, undefined, 'pas de suggestion hors contexte local');

      const stLocal = await auth.getAuthStatus(undefined, local);
      assert.equal(stLocal.setupAvailable, true);
      assert.equal(stLocal.suggestedUsername, 'eyram');

      // Refus distant, via proxy et sans contexte
      for (const ctx of [remote, proxied, undefined]) {
        const denied = await auth.createInitialAdmin('eyram', 'K9mP!xR4#vT2wQ8@', ctx);
        assert.equal(denied.ok, false);
        if (!denied.ok) assert.equal(denied.code, 'SETUP_NOT_ALLOWED');
      }
      // Mot de passe faible / contenant l'identifiant / identifiant invalide
      const weak = await auth.createInitialAdmin('eyram', 'motdepasse', local);
      assert.equal(weak.ok, false);
      const withName = await auth.createInitialAdmin('eyram', 'Eyram!2026-Secure', local);
      assert.equal(withName.ok, false);
      const badName = await auth.createInitialAdmin('a', 'K9mP!xR4#vT2wQ8@', local);
      assert.equal(badName.ok, false);
      if (!badName.ok) assert.equal(badName.code, 'INVALID_USERNAME');

      const created = await auth.createInitialAdmin('Eyram', 'K9mP!xR4#vT2wQ8@', local);
      assert.equal(created.ok, true);
      if (created.ok) {
        assert.equal(created.username, 'eyram');
        firstToken = created.token;
      }

      // Le hash stocké est Argon2id, jamais le mot de passe en clair
      const raw = fs.readFileSync(storePath, 'utf-8');
      assert.ok(!raw.includes('K9mP!xR4#vT2wQ8@'));
      const cred = await store.getAdminCredential();
      assert.ok(cred?.hash.startsWith('$argon2id$'));
      assert.equal(cred?.username, 'eyram');

      // Initialisation définitivement fermée (même en local, même via CLI)
      const second = await auth.createInitialAdmin('autre', 'Z3nL!bC7#dF5gH1@', local);
      assert.equal(second.ok, false);
      if (!second.ok) assert.equal(second.code, 'ALREADY_INITIALIZED');
      const secondCli = await auth.createInitialAdmin('autre', 'Z3nL!bC7#dF5gH1@', 'cli');
      assert.equal(secondCli.ok, false);
      const stAfter = await auth.getAuthStatus(undefined, local);
      assert.equal(stAfter.setupAvailable, false);
      assert.equal(stAfter.adminConfigured, true);
    });

    // Redémarrage simulé : nouvelles instances sur le même fichier
    await withEnv({ NODE_ENV: 'development', SESSION_SECRET: sessionSecret }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(storePath));
      const auth = new AuthService(store);
      assert.ok(await auth.verifyToken(firstToken), 'la session survit au redémarrage');
      const st = await auth.getAuthStatus(firstToken, local);
      assert.equal(st.authenticated, true);
      assert.equal(st.user?.username, 'eyram');

      assert.equal((await auth.login('eyram', 'K9mP!xR4#vT2wQ8@', 'c1')).ok, true);
      assert.equal((await auth.login('EYRAM ', 'K9mP!xR4#vT2wQ8@', 'c1')).ok, true);
      const wrongPass = await auth.login('eyram', 'Wrong-Passcode-99!', 'c2');
      assert.equal(wrongPass.ok, false);
      const wrongUser = await auth.login('inconnu', 'K9mP!xR4#vT2wQ8@', 'c2');
      assert.equal(wrongUser.ok, false);
      if (!wrongPass.ok && !wrongUser.ok) assert.equal(wrongPass.error, wrongUser.error, 'message identique');

      // Changement de mot de passe : ancien refusé, nouveau accepté, anciennes sessions révoquées
      const badCurrent = await auth.changePassword('pas-le-bon', 'N3wP@ss-Greens!x', 'c3');
      assert.equal(badCurrent.ok, false);
      const changed = await auth.changePassword('K9mP!xR4#vT2wQ8@', 'N3wP@ss-Brvm!x', 'c3');
      assert.equal(changed.ok, true);
      assert.equal(await auth.verifyToken(firstToken), null, 'ancienne session révoquée');
      if (changed.ok) assert.ok(await auth.verifyToken(changed.token), 'nouvelle session active');
      assert.equal((await auth.login('eyram', 'K9mP!xR4#vT2wQ8@', 'c4')).ok, false);
      assert.equal((await auth.login('eyram', 'N3wP@ss-Brvm!x', 'c4')).ok, true);
    });

    // Verrouillage après 5 échecs pour un même client
    await withEnv({ NODE_ENV: 'development', SESSION_SECRET: sessionSecret }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(storePath));
      const auth = new AuthService(store);
      for (let i = 0; i < 5; i++) await auth.login('eyram', `Bad-${i}-Password!`, 'attacker');
      const locked = await auth.login('eyram', 'N3wP@ss-Brvm!x', 'attacker');
      assert.equal(locked.ok, false);
      if (!locked.ok) assert.equal(locked.status, 429);
    });

    // Production : SESSION_SECRET obligatoire, initialisation distante refusée
    const prodStorePath = path.join(tmpDir, 'prod-store.json');
    await withEnv({ NODE_ENV: 'production', ALLOW_LOCAL_JSON_STORE: 'true', SESSION_SECRET: undefined }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(prodStorePath));
      assert.throws(() => new AuthService(store), /SESSION_SECRET/);
    });
    await withEnv({ NODE_ENV: 'production', ALLOW_LOCAL_JSON_STORE: 'true', SESSION_SECRET: sessionSecret }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(prodStorePath));
      const auth = new AuthService(store);
      const res = await auth.createInitialAdmin('eyram', 'K9mP!xR4#vT2wQ8@', { ...remote, trustProxyHops: 1 });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.code, 'SETUP_NOT_ALLOWED');
      assert.equal(await auth.isAdminConfigured(), false);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1 Auth : un ancien code opérateur (hash scrypt) reste utilisable avec l’identifiant « admin » puis est migré en Argon2id', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-legacy-auth-'));
  const storePath = path.join(tmpDir, 'store.json');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync('Legacy-Code!2026', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  fs.writeFileSync(
    storePath,
    JSON.stringify({ auth: { claimedPasscodeHash: `v2:${salt}:${derived}`, sessionVersion: 1, revokedBeforeEpoch: 0, revokedTokens: [] } })
  );
  try {
    await withEnv({ NODE_ENV: 'development', SESSION_SECRET: crypto.randomBytes(32).toString('hex') }, async () => {
      const store = new AppStore(new JsonFilePersistenceAdapter(storePath));
      const auth = new AuthService(store);
      assert.equal((await auth.login('admin', 'Legacy-Code!2026')).ok, true);
      const cred = await store.getAdminCredential();
      assert.ok(cred?.hash.startsWith('$argon2id$'), 'hash migré');
      assert.equal(cred?.username, 'admin');
      assert.equal((await auth.login('admin', 'Legacy-Code!2026')).ok, true);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P2 & P3 Gemini + CostGuard : limites 5/50/2, concurrence, Retry-After, modèles payants bloqués et fallback ordonné', async () => {
  await withEnv(
    {
      GEMINI_API_KEY: 'unit-test-gemini-token-123456',
      MY_GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-4-hydrogen',
      GEMINI_FREE_RPM_LIMIT: undefined,
      GEMINI_FREE_RPD_LIMIT: undefined,
      GEMINI_MAX_CONCURRENT: undefined,
      GEMINI_ALLOWED_FREE_MODELS: undefined,
      AI_BUDGET_FCFA: '0',
    },
    async () => {
      // Limites par défaut 5/50/2
      const limits = getConfiguredGeminiFreeLimits();
      assert.equal(limits.rpm, 5);
      assert.equal(limits.rpd, 50);
      assert.equal(limits.maxConcurrent, 2);

      // Modèles gratuits vs payants / dépréciés
      assert.equal(isModelAllowedFreeTier('gemini-4-hydrogen'), true);
      assert.equal(isModelAllowedFreeTier('gemini-3.5-flash-lite'), true);
      assert.equal(isModelAllowedFreeTier('gemini-3.1-flash-lite'), true);
      assert.equal(isModelAllowedFreeTier('gemini-2.5-pro'), false);
      assert.equal(isModelAllowedFreeTier('gemini-1.5-pro'), false);
      assert.equal(isModelAllowedFreeTier('gemini-2.0-flash'), false);

      // Retry-After parsing
      assert.equal(parseRetryAfterMs({ retryAfter: '45' }), 45_000);
      assert.equal(parseRetryAfterMs('429 RESOURCE_EXHAUSTED retry in 30s'), 30_000);

      // Garde-fou de concurrence (max 2 en vol)
      const cg = new CostGuard({ budgetFcfa: 0 });
      const meta = {
        id: 'gemini' as const,
        displayName: 'Google Gemini',
        modelName: 'gemini-3.1-flash-lite',
        costTier: 'free_tier' as const,
        enabled: true,
        configured: true,
        notes: 'test',
      };
      const baseNow = Date.UTC(2026, 5, 10, 12, 0, 0);
      assert.equal(cg.authorizeCall(meta, baseNow).allowed, true);
      assert.equal(cg.authorizeCall(meta, baseNow + 100).allowed, true);
      assert.equal(cg.getInFlightCount(), 2);
      const third = cg.authorizeCall(meta, baseNow + 200);
      assert.equal(third.allowed, false);
      cg.releaseCall('gemini');
      assert.equal(cg.getInFlightCount(), 1);
      assert.equal(cg.authorizeCall(meta, baseNow + 300).allowed, true);
      cg.releaseCall('gemini');
      cg.releaseCall('gemini');

      // Fallback ordonné sur 503 vers gemini-3.1-flash-lite
      const attempted: string[] = [];
      const fallbackRes = await testGeminiConnectivity({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        modelName: 'gemini-4-hydrogen',
        clientFactory: () => ({
          models: {
            async generateContent(args) {
              const m = String(args.model);
              attempted.push(m);
              if (m === 'gemini-4-hydrogen') {
                throw new Error('503 UNAVAILABLE high demand');
              }
              return { text: 'OK' };
            },
          },
        }),
      });
      assert.equal(fallbackRes.geminiSucceeded, true);
      assert.equal(fallbackRes.requestedModel, 'gemini-4-hydrogen');
      assert.equal(fallbackRes.actualModel, FALLBACK_FREE_TIER_GEMINI_MODEL);
      assert.deepEqual(attempted, ['gemini-4-hydrogen', FALLBACK_FREE_TIER_GEMINI_MODEL]);

      // Pas de fallback sur 401/403 (clé invalide)
      const attempted401: string[] = [];
      const res401 = await testGeminiConnectivity({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        modelName: 'gemini-4-hydrogen',
        clientFactory: () => ({
          models: {
            async generateContent(args) {
              attempted401.push(String(args.model));
              throw new Error('401 UNAUTHENTICATED invalid api key');
            },
          },
        }),
      });
      assert.equal(res401.geminiSucceeded, false);
      assert.equal(attempted401.length, 1);

      // Pas de fallback sur 429 (quota épuisé) + cooldown enregistré
      const attempted429: string[] = [];
      const cg429 = new CostGuard({ budgetFcfa: 0 });
      const res429 = await testGeminiConnectivity({
        costGuard: cg429,
        modelName: 'gemini-4-hydrogen',
        clientFactory: () => ({
          models: {
            async generateContent(args) {
              attempted429.push(String(args.model));
              throw new Error('429 RESOURCE_EXHAUSTED retry in 60s');
            },
          },
        }),
      });
      assert.equal(res429.geminiSucceeded, false);
      assert.equal(attempted429.length, 1);
      assert.equal(res429.connectionStatus, 'quota_exhausted');

      // Modèle payant explicitement bloqué sans appel réseau
      let calledPaid = false;
      const resPaid = await testGeminiConnectivity({
        costGuard: new CostGuard({ budgetFcfa: 0 }),
        modelName: 'gemini-2.5-pro',
        clientFactory: () => ({
          models: {
            async generateContent() {
              calledPaid = true;
              return { text: 'OK' };
            },
          },
        }),
      });
      assert.equal(calledPaid, false);
      assert.equal(resPaid.geminiSucceeded, false);
    }
  );
});

test('P4 8 rôles spécialisés, cache honnête (originalGeneratedAt) et import manuel HTTP sans fuite dans /ai/status', async () => {
  assert.equal(AI_ROLE_DEFINITIONS.length, 8);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-p4-roles-'));

  try {
    await withEnv(
      {
        GEMINI_API_KEY: 'unit-test-gemini-token-roles-123',
        MY_GEMINI_API_KEY: undefined,
        GEMINI_MODEL: 'gemini-3.1-flash-lite',
        AI_BUDGET_FCFA: '0',
        SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
        ADMIN_PASSCODE: 'P4rT!vN8#cX2mK6@',
      },
      async () => {
        let callCount = 0;
        const guard = new CostGuard({ budgetFcfa: 0 });
        const cache = new AnalysisCache();
        const collab = new GreensGeminiCollaborator({
          costGuard: guard,
          cache,
          clientFactory: () => ({
            models: {
              async generateContent() {
                callCount += 1;
                return { text: buildGeminiJsonPayload(true) };
              },
            },
          }),
        });

        const asset = buildMarketAsset('EURUSD', 40, {
          category: 'DEVISE',
          exchange: 'ECB / Frankfurter',
          freshnessStatus: 'DELAYED',
          dataStatus: 'DELAYED',
        });
        const ctx: AIAnalysisContext = {
          request: { symbol: 'EURUSD', horizon: 'moyen_terme', focus: 'macro' },
          asset,
          relatedNews: [],
          newsDataMode: 'live',
        };

        const first = await collab.run(ctx);
        assert.equal(callCount, 1);
        assert.equal(first.executionStatus, 'gemini_live');
        assert.equal(first.multiAgentRoles?.totalRoles, 8);
        assert.ok((first.multiAgentRoles?.llmEnrichedCount ?? 0) >= 6);
        assert.equal(first.multiAgentRoles?.geminiCallCount, 1);
        assert.match(first.multiAgentRoles?.sharedModelBanner ?? '', /partagé.*non indépendants/i);

        // Deuxième appel identique => servi depuis le cache en préservant originalGeneratedAt
        const second = await collab.run(ctx);
        assert.equal(callCount, 1);
        assert.equal(second.fromCache, true);
        assert.equal(second.executionStatus, 'cached');
        assert.equal(second.originalGeneratedAt, first.originalGeneratedAt ?? first.generatedAt);

        // Intégration HTTP : POST/DELETE /api/analyses/:id/manual-reviews + GET /api/ai/status propre
        const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
        await store.init();
        const authService = new AuthService(store);
        await provisionTestAdmin(authService);
        const record: HistoricalAnalysisRecord = {
          id: 'ana-manual-test-1',
          createdAt: new Date().toISOString(),
          symbol: 'EURUSD',
          assetName: 'Euro / Dollar US',
          region: 'GLOBAL',
          horizon: 'moyen_terme',
          focus: 'macro',
          referencePrice: asset.price,
          currency: 'USD',
          isDemoPrice: false,
          newsDataMode: 'live',
          isDemoAnalysis: false,
          newsSourcesUsed: [],
          greensIa: {
            provider: 'greens_ia',
            modelName: 'greens-ia-quant-v1',
            status: 'success',
            latencyMs: 5,
            generatedAt: new Date().toISOString(),
            stance: 'Neutre',
          },
          gemini: {
            provider: 'gemini',
            modelName: 'gemini-3.1-flash-lite',
            status: 'success',
            latencyMs: 120,
            generatedAt: new Date().toISOString(),
            stance: 'Prudent',
          },
          comparison: {
            comparable: true,
            agreementScore: 65,
            disagreementIndex: 35,
            stanceAligned: false,
            confidenceDelta: 4,
            consensusSummary: 'Synthèse test.',
            disagreements: [],
            contradictorySignals: [],
            combinedRiskScore: 45,
            combinedUncertaintyScore: 46,
            methodologicalNote: 'Test.',
          },
          collaborativeReport: first,
          executionStatus: 'gemini_live',
          forecastEvaluation: {
            baselinePrice: asset.price,
            baselineCurrency: 'USD',
            baselineRecordedAt: new Date().toISOString(),
            horizonTargetDate: new Date(Date.now() + 90 * 86400_000).toISOString(),
            evaluationStatus: 'En attente',
          },
        };
        await store.addAnalysis(record);

        const app = express();
        app.use(express.json());
        app.use(
          '/api',
          createApiRouter({
            store,
            authService,
            datasetStore: new ImportedDatasetStore(':memory:'),
            aiManager: new AIProviderManager({ costGuard: guard }),
            collaborator: collab,
            surveillanceService: new MarketSurveillanceService(':memory:'),
          })
        );
        const server = app.listen(0);
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
        try {
          const login = await fetch(`${baseUrl}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: TEST_ADMIN_LOGIN_BODY,
          });
          const { token } = (await login.json()) as { token: string };
          const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

          const statusRes = await fetch(`${baseUrl}/ai/status`, { headers });
          assert.equal(statusRes.status, 200);
          const statusBody = await statusRes.text();
          assert.doesNotMatch(statusBody, /openai|anthropic|claude/i);
          const statusJson = JSON.parse(statusBody) as { roleDefinitions?: unknown[] };
          assert.equal(statusJson.roleDefinitions?.length, 8);

          const addRes = await fetch(`${baseUrl}/analyses/${record.id}/manual-reviews`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              provider: 'chatgpt_free',
              stance: 'Prudent',
              summary: 'Avis copié manuellement depuis l’interface web gratuite.',
              keyPoints: ['Support technique proche'],
              risks: ['Risque macro'],
              sourceDate: '2026-06-10',
            }),
          });
          assert.equal(addRes.status, 201);
          const added = (await addRes.json()) as {
            review: { id: string; disclosure: string };
            record: HistoricalAnalysisRecord;
          };
          assert.equal(added.record.manualReviews?.length, 1);
          assert.match(added.review.disclosure, /manuel/i);

          const delRes = await fetch(
            `${baseUrl}/analyses/${record.id}/manual-reviews/${added.review.id}`,
            { method: 'DELETE', headers }
          );
          assert.equal(delRes.status, 200);
          const afterDel = (await delRes.json()) as { record: HistoricalAnalysisRecord };
          assert.equal(afterDel.record.manualReviews?.length ?? 0, 0);
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PublicRssNewsProvider : parse RSS + Atom, déduplique, classe, relie aux actifs et tolère un flux en échec', async () => {
  assert.equal(PUBLIC_RSS_FEEDS.length, 7, "CNBC retiré : accès automatisé refusé (HTTP 403)");
  const provider = new PublicRssNewsProvider([
    PUBLIC_RSS_FEEDS[0],
    PUBLIC_RSS_FEEDS[1],
    PUBLIC_RSS_FEEDS[2],
  ]);

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>ECB</title>
      <item>
        <title>BCE : décision sur les taux directeurs et l'inflation en zone euro</title>
        <link>https://example.org/ecb-rates-1</link>
        <description>La Banque centrale européenne maintient son taux directeur face à EUR/USD.</description>
        <pubDate>Wed, 10 Jun 2026 12:00:00 GMT</pubDate>
      </item>
      <item>
        <title>BCE : décision sur les taux directeurs et l'inflation en zone euro</title>
        <link>https://example.org/ecb-rates-1/</link>
        <description>Doublon exact d'URL avec slash final.</description>
        <pubDate>Wed, 10 Jun 2026 12:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;

  const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>Apple (AAPL) publie des résultats trimestriels records et un dividende en hausse</title>
        <link href="https://example.org/aapl-earnings"/>
        <summary>Le chiffre d'affaires et le bénéfice net dépassent le consensus.</summary>
        <updated>2026-06-10T10:00:00Z</updated>
      </entry>
    </feed>`;

  const feed = await provider.getNews({
    bypassCache: true,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url === PUBLIC_RSS_FEEDS[0].url) return new Response(rssXml, { status: 200 });
      if (url === PUBLIC_RSS_FEEDS[1].url) return new Response(atomXml, { status: 200 });
      return new Response('Upstream error', { status: 500 });
    },
  });

  assert.equal(feed.isDemo, false);
  assert.equal(feed.mode, 'live');
  assert.equal(feed.articles.length, 2); // 3 entrées - 1 doublon
  assert.equal(feed.sourcesStatus?.filter((s) => s.status === 'ok').length, 2);
  assert.equal(feed.sourcesStatus?.filter((s) => s.status === 'error').length, 1);
  assert.ok(feed.articles.some((a) => a.relatedSymbols.includes('AAPL')));
  assert.ok(feed.articles.some((a) => a.category === 'central_banks' || a.category === 'inflation_rates'));
});

test('riskReturnEngine : score risque 0–100 pondéré, INSUFFICIENT_DATA < 30 barres et scénarios 3x3 >= 30 barres', () => {
  const shortAsset = buildMarketAsset('SHORT', MINIMUM_SCENARIO_BARS - 5);
  const shortScenarios = computeReturnScenarios(shortAsset);
  assert.equal(shortScenarios.status, 'INSUFFICIENT_DATA');
  assert.equal(shortScenarios.horizons.length, 0);

  const longAsset = buildMarketAsset('AAPL', 80);
  const longScenarios = computeReturnScenarios(longAsset);
  assert.equal(longScenarios.status, 'AVAILABLE');
  assert.equal(longScenarios.horizons.length, 3);
  for (const h of longScenarios.horizons) {
    assert.equal(h.scenarios.length, 3);
  }

  const tech = computeTechnicalIndicatorsForAsset(longAsset);
  const risk = computeRiskScore({
    asset: longAsset,
    technical: tech,
    fundamentals: buildEmptyFundamentals('AAPL'),
    linkedNews: [],
  });
  assert.ok(risk.overallScore >= 0 && risk.overallScore <= 100);
  assert.ok(risk.factors.length >= 4);
  assert.match(risk.disclaimer, /probabilité/i);
});

test('MarketSurveillanceService : anomalies adaptées, ignore DEMO, verrou doublon, reprise de tâche interrompue et cycle alertes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-surv-'));
  const filePath = path.join(tmpDir, 'surveillance.json');

  try {
    // 1. Reprise d'une tâche laissée "running" avant redémarrage
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        version: 1,
        config: DEFAULT_SURVEILLANCE_CONFIG,
        alerts: [],
        recentJobs: [
          {
            id: 'job-crashed-1',
            jobType: 'anomaly_scan',
            status: 'running',
            startedAt: new Date(Date.now() - 60_000).toISOString(),
            finishedAt: null,
            durationMs: null,
            itemsProcessed: 0,
            alertsGenerated: 0,
            analysesTriggered: 0,
          },
        ],
        lastRunByJob: {
          markets_sync: null,
          news_sync: null,
          macro_sync: null,
          anomaly_scan: null,
        },
        totalAnalysesTriggered: 0,
        manualCalendarEvents: [],
      }),
      'utf-8'
    );

    const service = new MarketSurveillanceService(filePath);
    const st = service.getStatus();
    assert.equal(st.recoveredInterruptedCount, 1);
    assert.equal(st.recentJobs[0].status, 'interrupted');

    // 2. Verrou anti-doublon sur exécution concurrente
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((r) => {
      releaseSlow = r;
    });
    service.setCallbacks({
      syncMarkets: async () => {
        await slowGate;
        return { assets: [], benchmark: null };
      },
    });
    const firstJobPromise = service.executeJob('markets_sync', 0);
    const secondJob = await service.executeJob('markets_sync', 0);
    assert.equal(secondJob.status, 'skipped');
    releaseSlow();
    const firstJob = await firstJobPromise;
    assert.equal(firstJob.status, 'completed');

    // 3. Détection d'anomalie sur choc de prix réel (> z-score), jamais sur DEMO
    const shocked = buildMarketAsset('SHOCK', 40);
    const lastIdx = shocked.candles!.length - 1;
    shocked.candles![lastIdx].close = shocked.candles![lastIdx - 1].close * 1.45;
    shocked.history[lastIdx].value = shocked.candles![lastIdx].close;
    shocked.price = shocked.candles![lastIdx].close;

    const demoShocked = { ...shocked, symbol: 'DEMOS', isDemo: true, dataStatus: 'DEMO' as const };
    const detected = detectAnomaliesForAssets([shocked, demoShocked], null, []);
    assert.ok(detected.some((a) => a.symbol === 'SHOCK'));
    assert.equal(detected.some((a) => a.symbol === 'DEMOS'), false);

    // 4. Déduplication & cycle de vie des alertes
    const a1 = service.upsertAlert(detected[0]);
    const a2 = service.upsertAlert(detected[0]);
    assert.equal(a1.created, true);
    assert.equal(a2.created, false);
    assert.equal(a2.alert.occurrenceCount, 2);

    const ack = service.updateAlertStatus(a1.alert.id, 'acknowledged');
    assert.equal(ack?.status, 'acknowledged');
    const resolvedCount = service.resolveAllAlerts();
    assert.ok(resolvedCount >= 1);
    service.stop();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('advancedAnalyticsService : backtest sans biais d’anticipation (zero look-ahead), frais/slippage et analyses calendrier/secteur/devises/portefeuille', () => {
  const asset = buildMarketAsset('BTST', 120);

  // Refus si série trop courte
  const tooShort = runBacktest(buildMarketAsset('TINY', 20), {
    symbol: 'TINY',
    strategy: 'sma_crossover',
    initialCapital: 10000,
    feeBps: 10,
    slippageBps: 5,
  });
  assert.equal(tooShort.ok, false);

  const btZeroFee = runBacktest(asset, {
    symbol: 'BTST',
    strategy: 'rsi_mean_reversion',
    initialCapital: 10000,
    feeBps: 0,
    slippageBps: 0,
  });
  assert.equal(btZeroFee.ok, true);
  if (!btZeroFee.ok) return;
  assert.ok(btZeroFee.result.equityCurve.length >= 20);
  assert.ok(btZeroFee.result.benchmark.finalEquity > 0);

  const btWithFee = runBacktest(asset, {
    symbol: 'BTST',
    strategy: 'rsi_mean_reversion',
    initialCapital: 10000,
    feeBps: 25,
    slippageBps: 15,
  });
  assert.equal(btWithFee.ok, true);
  if (btWithFee.ok && btZeroFee.result.tradesCount > 0) {
    assert.ok(btWithFee.result.finalEquity < btZeroFee.result.finalEquity);
  }

  // Test strict zero look-ahead : muter la toute dernière barre ne change AUCUNE valeur d'équité précédente
  const mutated: MarketAsset = {
    ...asset,
    candles: asset.candles!.map((c, idx, arr) =>
      idx === arr.length - 1 ? { ...c, open: c.open * 8, close: c.close * 9, high: c.high * 9 } : { ...c }
    ),
  };
  const btMutated = runBacktest(mutated, {
    symbol: 'BTST',
    strategy: 'rsi_mean_reversion',
    initialCapital: 10000,
    feeBps: 0,
    slippageBps: 0,
  });
  assert.equal(btMutated.ok, true);
  if (btMutated.ok) {
    const checkLen = Math.min(btZeroFee.result.equityCurve.length, btMutated.result.equityCurve.length) - 1;
    for (let i = 0; i < checkLen; i++) {
      assert.equal(
        btMutated.result.equityCurve[i].strategyEquity,
        btZeroFee.result.equityCurve[i].strategyEquity
      );
    }
  }

  // Calendrier (ignore DEMO)
  const cal = buildFinancialCalendar(
    [
      {
        id: 'n1',
        title: 'Résultats annuels AAPL',
        summary: 'Test',
        source: 'CNBC',
        publishedAt: '2026-06-10T10:00:00Z',
        url: 'https://example.org/r',
        region: 'GLOBAL',
        relatedSymbols: ['AAPL'],
        sentimentTag: 'Positif',
        category: 'earnings_results',
        importance: 'Élevée',
        isDemo: false,
      },
      {
        id: 'n2',
        title: 'Démo ignorée',
        summary: 'Test',
        source: 'Demo',
        publishedAt: '2026-06-10T10:00:00Z',
        url: 'https://example.org/d',
        region: 'GLOBAL',
        relatedSymbols: [],
        sentimentTag: 'Neutre',
        category: 'earnings_results',
        isDemo: true,
      },
    ],
    []
  );
  assert.equal(cal.length, 1);

  // Secteurs (8) & Devises (5)
  const sectors = buildSectorAnalysis([]);
  assert.equal(sectors.length, 8);
  const currencies = buildCurrencyAnalysis([]);
  assert.equal(currencies.length, 5);

  // Analytique portefeuille
  const portfolio: VirtualPortfolioState = {
    isSimulationOnly: true,
    hasUnavailablePositions: false,
    initialCashUsd: 10000,
    cashUsd: 5000,
    totalInvestedUsd: 5000,
    totalEquityUsd: 10000,
    totalPnlUsd: 0,
    totalPnlPercent: 0,
    marketValuationMode: 'live',
    fxNotice: 'test',
    fxProviderStatus: {
      configured: true,
      activeMode: 'live',
      providerName: 'Test FX',
      asOf: new Date().toISOString(),
      isDemoRate: false,
      supportedCurrencies: ['USD', 'EUR', 'XOF'],
      message: 'OK',
    },
    updatedAt: new Date().toISOString(),
    positions: [
      {
        symbol: 'AAPL',
        name: 'Apple Inc.',
        region: 'GLOBAL',
        exchange: 'NASDAQ',
        currency: 'USD',
        quantity: 50,
        averageCostNative: 100,
        averageCostUsd: 100,
        valuationStatus: 'ok',
        priceSourceMode: 'live',
        currentPriceNative: 100,
        currentPriceUsd: 100,
        fxRateUsed: 1,
        isDemoFxRate: false,
        marketValueUsd: 5000,
        unrealizedPnlUsd: 0,
        unrealizedPnlPercent: 0,
      },
    ],
    transactions: [],
  };
  const pAnalytics = computePortfolioAnalytics(portfolio, [buildMarketAsset('AAPL', 60)]);
  assert.equal(pAnalytics.isSimulationOnly, true);
  assert.equal(pAnalytics.cashWeightPct, 50);
  assert.equal(pAnalytics.investedWeightPct, 50);
  assert.ok(pAnalytics.allocations.bySector.length >= 1);
});
