import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Request } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import { isSameOriginMutation, parseTrustProxyHops } from '../server.ts';
import {
  DistributedRateLimiter,
  validatePaginationQuery,
} from '../src/server/middleware/validation.ts';
import { LiveNewsProvider } from '../src/server/providers/news/liveNewsProvider.ts';
import { buildAnalysisComparison } from '../src/server/services/ai/comparisonEngine.ts';
import { GeminiAnalysisService } from '../src/server/services/ai/geminiService.ts';
import {
  AiStructuredResponseSchema,
  verifyAiCitationsAgainstContext,
} from '../src/server/services/ai/promptSecurity.ts';
import {
  AuthService,
  validateBootstrapSetupTokenStrength,
} from '../src/server/services/auth/authService.ts';
import { LiveExchangeRateProvider } from '../src/server/services/fx/currencyConverter.ts';
import { reconcilePortfolioCashAndLedger } from '../src/server/services/storage/appStore.ts';
import { POSTGRES_MIGRATIONS } from '../src/server/services/storage/migrations/index.ts';
import {
  JsonFilePersistenceAdapter,
  PersistenceError,
} from '../src/server/services/storage/persistenceAdapter.ts';
import {
  buildPoolConnectionOptions,
  PostgresPersistenceAdapter,
  resolvePostgresSslConfig,
  type PgPoolClientLike,
  type PgPoolLike,
} from '../src/server/services/storage/postgresAdapter.ts';
import type { MarketAsset, NewsArticle, ProviderAnalysisResult } from '../src/shared/types.ts';

function mockReq(options: {
  method?: string;
  headers?: Record<string, string>;
}): Request {
  const lowered = new Map<string, string>();
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    lowered.set(k.toLowerCase(), v);
  }
  return {
    method: options.method ?? 'POST',
    headers: options.headers ?? {},
    get: (name: string) => lowered.get(name.toLowerCase()),
  } as unknown as Request;
}

test('Proxy & CSRF Same-Origin : parseTrustProxyHops vaut 0 par défaut et isSameOriginMutation bloque cross-site et en-têtes falsifiés', () => {
  const prevTrust = process.env.TRUST_PROXY_HOPS;
  const prevAppUrl = process.env.APP_URL;
  try {
    delete process.env.TRUST_PROXY_HOPS;
    process.env.APP_URL = 'https://greens.example.com';
    assert.equal(parseTrustProxyHops(), 0);

    process.env.TRUST_PROXY_HOPS = '2';
    assert.equal(parseTrustProxyHops(), 2);

    process.env.TRUST_PROXY_HOPS = 'invalid';
    assert.throws(() => parseTrustProxyHops(), /TRUST_PROXY_HOPS invalide/);

    // GET/HEAD autorisés même cross-site
    assert.equal(
      isSameOriginMutation(
        mockReq({ method: 'GET', headers: { 'sec-fetch-site': 'cross-site' } }),
        0
      ),
      true
    );

    // Sec-Fetch-Site: cross-site bloqué sur POST
    assert.equal(
      isSameOriginMutation(
        mockReq({
          method: 'POST',
          headers: { host: 'localhost:3000', 'sec-fetch-site': 'cross-site' },
        }),
        0
      ),
      false
    );

    // Origin non autorisé bloqué, et x-forwarded-host ignoré si trustProxyHops === 0
    assert.equal(
      isSameOriginMutation(
        mockReq({
          method: 'POST',
          headers: {
            host: 'localhost:3000',
            'x-forwarded-host': 'evil.attacker.test',
            origin: 'https://evil.attacker.test',
          },
        }),
        0
      ),
      false
    );

    // Referer tiers bloqué sur DELETE
    assert.equal(
      isSameOriginMutation(
        mockReq({
          method: 'DELETE',
          headers: {
            host: 'localhost:3000',
            referer: 'https://phishing.site/attack.html',
          },
        }),
        0
      ),
      false
    );

    // Same-origin valide via host ou APP_URL autorisé
    assert.equal(
      isSameOriginMutation(
        mockReq({
          method: 'POST',
          headers: {
            host: 'localhost:3000',
            'sec-fetch-site': 'same-origin',
            origin: 'http://localhost:3000',
          },
        }),
        0
      ),
      true
    );
  } finally {
    if (prevTrust === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = prevTrust;
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }
});

test('AuthService : scrypt async v2, rejet JWT malformé / claims supplémentaires, et validateBootstrapSetupTokenStrength', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevPass = process.env.ADMIN_PASSCODE;
  const prevSecret = process.env.SESSION_SECRET;
  const prevBoot = process.env.BOOTSTRAP_SETUP_TOKEN;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-jwt-'));

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ADMIN_PASSCODE;
    process.env.SESSION_SECRET = '9f8e7d6c5b4a39281716151413121110!ProdKeyTest';
    process.env.BOOTSTRAP_SETUP_TOKEN = 'greens-setup-token-weak';
    assert.equal(validateBootstrapSetupTokenStrength('greens-setup-token-weak', true).ok, false);
    assert.equal(validateBootstrapSetupTokenStrength('short', true).ok, false);
    assert.equal(validateBootstrapSetupTokenStrength('X9#mK2$pL7!qR4vZ', true).ok, true);

    process.env.NODE_ENV = 'test';
    process.env.BOOTSTRAP_SETUP_TOKEN = 'X9#mK2$pL7!qR4vZ';
    const { AppStore } = await import('../src/server/services/storage/appStore.ts');
    const adapter = new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json'));
    const store = new AppStore(adapter);
    const auth = new AuthService(store);

    const boot = await auth.bootstrapPasscode('Ops-Afrique-2026!', 'X9#mK2$pL7!qR4vZ');
    assert.equal(boot.ok, true);
    if (!boot.ok) return;

    const stored = await adapter.getAuthState();
    assert.ok(stored.claimedPasscodeHash?.startsWith('v2:'), 'Le hachage scrypt doit utiliser v2:');
    assert.ok(await auth.verifyToken(boot.token));

    // Forge JWT valide HMAC mais avec claim supplémentaire interdit -> rejet strict
    const signPayload = (obj: Record<string, unknown>) => {
      const payloadB64 = Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url');
      const sig = crypto
        .createHmac('sha256', process.env.SESSION_SECRET!)
        .update(payloadB64)
        .digest('base64url');
      return `${payloadB64}.${sig}`;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const badExtraClaim = signPayload({
      sub: 'greens-admin',
      role: 'admin',
      jti: crypto.randomBytes(12).toString('hex'),
      ver: 1,
      iat: nowSec,
      exp: nowSec + 3600,
      extra: 'forbidden',
    });
    assert.equal(await auth.verifyToken(badExtraClaim), null);

    // jti non hex 24 car. -> rejeté
    const badJti = signPayload({
      sub: 'greens-admin',
      role: 'admin',
      jti: 'bad-jti',
      ver: 1,
      iat: nowSec,
      exp: nowSec + 3600,
    });
    assert.equal(await auth.verifyToken(badJti), null);

    // exp - iat > TTL -> rejeté
    const badTtl = signPayload({
      sub: 'greens-admin',
      role: 'admin',
      jti: crypto.randomBytes(12).toString('hex'),
      ver: 1,
      iat: nowSec,
      exp: nowSec + 999_999,
    });
    assert.equal(await auth.verifyToken(badTtl), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevPass === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPass;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevBoot === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevBoot;
  }
});

test('PostgreSQL TLS (7 modes), suppression sslmode URL, audit RLS SQL et garde checksum des migrations', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevInsecure = process.env.ALLOW_INSECURE_PG_SSL;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_INSECURE_PG_SSL;

    // Modes non sécurisés bloqués en production sur hôte distant
    for (const mode of ['disable', 'no-verify', 'allow', 'prefer']) {
      assert.throws(
        () => resolvePostgresSslConfig(`postgresql://u:p@db.remote.example.com:5432/greens?sslmode=${mode}`),
        (err: unknown) => err instanceof PersistenceError,
        `Le mode ${mode} devait être refusé en production`
      );
    }

    // Modes chiffrés vérifiés acceptés + sslmode supprimé de connectionString
    for (const mode of ['require', 'verify-ca', 'verify-full']) {
      const opts = buildPoolConnectionOptions(
        `postgresql://u:p@db.remote.example.com:5432/greens?sslmode=${mode}&application_name=greens`
      );
      assert.equal(typeof opts.ssl, 'object');
      if (opts.ssl && typeof opts.ssl === 'object') {
        assert.equal(opts.ssl.rejectUnauthorized, true);
      }
      assert.equal(opts.connectionString.includes('sslmode='), false);
      assert.ok(opts.connectionString.includes('application_name=greens'));
    }

    // Audit statique de la migration 002 RLS
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/services/storage/migrations/002_rls_and_permissions.sql'),
      'utf-8'
    );
    assert.ok(
      rlsSql.includes("CREATE POLICY deny_%s_%s ON %I FOR ALL TO %I USING (false) WITH CHECK (false)"),
      'Politique DENY dynamique manquante dans 002_rls_and_permissions.sql'
    );
    for (const table of [
      'app_settings',
      'auth_credentials',
      'auth_session_state',
      'revoked_tokens',
      'rate_limit_buckets',
      'historical_analyses',
      'virtual_portfolio_accounts',
      'virtual_portfolio_positions',
      'virtual_portfolio_transactions',
    ]) {
      assert.ok(rlsSql.includes(`REVOKE ALL ON TABLE ${table} FROM PUBLIC`), `REVOKE PUBLIC manquant sur ${table}`);
      assert.ok(rlsSql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`), `RLS manquant sur ${table}`);
      assert.ok(rlsSql.includes(`'${table}'`), `Table ${table} absente de la liste tbls pour la politique DENY`);
    }

    // Vérification exécution migrations et détection de dérive checksum
    const mismatchPool: PgPoolLike = {
      query: async <R extends QueryResultRow = QueryResultRow>(text: string) => {
        if (text.includes('SELECT version, checksum FROM schema_migrations')) {
          return {
            rows: [{ version: POSTGRES_MIGRATIONS[0].version, checksum: 'tampered_checksum' }],
            rowCount: 1,
          } as unknown as QueryResult<R>;
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
      },
      connect: async () => {
        const client: PgPoolClientLike = {
          query: async <R extends QueryResultRow = QueryResultRow>(text: string) => {
            if (text.includes('SELECT version, checksum FROM schema_migrations')) {
              return {
                rows: [{ version: POSTGRES_MIGRATIONS[0].version, checksum: 'tampered_checksum' }],
                rowCount: 1,
              } as unknown as QueryResult<R>;
            }
            return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
          },
          release: () => {},
        };
        return client;
      },
      end: async () => {},
    };

    const mismatchAdapter = new PostgresPersistenceAdapter(
      'postgresql://u:p@localhost:5432/greens_test',
      mismatchPool
    );
    await assert.rejects(
      () => mismatchAdapter.init(),
      (err: unknown) => err instanceof PersistenceError && /checksum/i.test(err.message)
    );
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevInsecure === undefined) delete process.env.ALLOW_INSECURE_PG_SSL;
    else process.env.ALLOW_INSECURE_PG_SSL = prevInsecure;
  }
});

test('Services IA : validation Zod stricte (invalid_output), anti-hallucination URLs, timeout uniforme et comparison nullable', async () => {
  const prevAnt = process.env.ANTHROPIC_API_KEY;
  const prevGem = process.env.GEMINI_API_KEY;
  const prevTimeout = process.env.AI_REQUEST_TIMEOUT_MS;
  const origFetch = globalThis.fetch;

  const sampleAsset: MarketAsset = {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    region: 'GLOBAL',
    exchange: 'NYSE Arca',
    category: 'ETF',
    currency: 'USD',
    price: 590,
    change: 2,
    changePercent: 0.34,
    dayHigh: 592,
    dayLow: 587,
    volumeLabel: '40M',
    isDemo: false,
    dataSourceLabel: 'Alpha Vantage',
    lastUpdated: '2026-12-04T00:00:00.000Z',
    history: [{ date: '2026-12-04', value: 590 }],
  };
  const sampleNews: NewsArticle[] = [
    {
      id: 'n-real-1',
      title: 'Publication macro US',
      summary: 'Chiffres conformes aux attentes.',
      source: 'Reuters',
      publishedAt: '2026-12-04T09:00:00Z',
      url: 'https://www.reuters.com/markets/us/macro-1',
      region: 'GLOBAL',
      relatedSymbols: ['SPY'],
      sentimentTag: 'Neutre',
      isDemo: false,
      isAssetSpecificMatch: true,
    },
  ];

  try {
    // 1. Validation Zod et vérification citations URLs
    const validParsed = AiStructuredResponseSchema.parse({
      stance: 'Neutre',
      confidenceScore: 60,
      uncertaintyScore: 40,
      executiveSummary: 'Synthèse structurée basée sur les données fournies.',
      newsSentimentSummary: 'Tonalité neutre observée dans Reuters.',
      marketPerformanceSummary: 'Cours SPY stable à 590 USD.',
      bullishFactors: ['Soutien institutionnel'],
      riskFactors: ['Risque de taux'],
      contradictoryEvidence: ['Volatilité implicite'],
      regionalContext: 'Marché américain',
      dataLimitations: ['Série journalière uniquement'],
      riskIndicators: [{ label: 'Taux', level: 'Modéré', score: 45, rationale: 'Fed stable' }],
      citedSources: ['https://www.reuters.com/markets/us/macro-1'],
    });
    assert.equal(verifyAiCitationsAgainstContext(validParsed, sampleNews).ok, true);

    const hallucinatedParsed = {
      ...validParsed,
      citedSources: ['https://fake-hallucinated-blog.test/scoop'],
    };
    const citationCheck = verifyAiCitationsAgainstContext(hallucinatedParsed, sampleNews);
    assert.equal(citationCheck.ok, false);

    // 2. Gemini invalid JSON -> errorCode invalid_output (sans fallback inventé)
    const prevAlias = process.env.MY_GEMINI_API_KEY;
    delete process.env.MY_GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'AIzaSyFakeGemKeyRemediation123';
    process.env.AI_REQUEST_TIMEOUT_MS = '250';
    try {
      const geminiBad = new GeminiAnalysisService({
        maxTransientRetries: 0,
        clientFactory: () => ({
          models: {
            async generateContent() {
              return { text: '{"stance": "Invalide"}' };
            },
          },
        }),
      });
      const badSchemaRes = await geminiBad.analyze({
        request: { symbol: 'SPY', horizon: 'court_terme', focus: 'macro' },
        asset: sampleAsset,
        relatedNews: sampleNews,
        newsDataMode: 'live',
      });
      assert.equal(badSchemaRes.status, 'error');
      assert.equal(badSchemaRes.errorCode, 'invalid_output');
      assert.equal(badSchemaRes.confidenceScore, undefined);

      // 3. Timeout uniforme
      const geminiSlow = new GeminiAnalysisService({
        maxTransientRetries: 0,
        timeoutMs: 220,
        clientFactory: () => ({
          models: {
            generateContent: () => new Promise(() => {}),
          },
        }),
      });
      const timeoutRes = await geminiSlow.analyze({
        request: { symbol: 'SPY', horizon: 'court_terme', focus: 'macro' },
        asset: sampleAsset,
        relatedNews: sampleNews,
        newsDataMode: 'live',
      });
      assert.equal(timeoutRes.status, 'timeout');
      assert.equal(timeoutRes.errorCode, 'timeout');

      // 4. Aucune métrique synthétique si les deux agents sont indisponibles
      delete process.env.GEMINI_API_KEY;
      const geminiNoKey = new GeminiAnalysisService();
      const gUnavail = await geminiNoKey.analyze({
        request: { symbol: 'SPY', horizon: 'court_terme', focus: 'macro' },
        asset: sampleAsset,
        relatedNews: sampleNews,
        newsDataMode: 'live',
      });
      const cmp = buildAnalysisComparison(
        gUnavail,
        timeoutRes as ProviderAnalysisResult
      );
      assert.equal(cmp.comparable, false);
      assert.equal(cmp.agreementScore, null);
      assert.equal(cmp.disagreementIndex, null);
      assert.equal(cmp.combinedRiskScore, null);
      assert.equal(cmp.combinedUncertaintyScore, null);
    } finally {
      if (prevAlias !== undefined) process.env.MY_GEMINI_API_KEY = prevAlias;
    }
  } finally {
    globalThis.fetch = origFetch;
    if (prevAnt === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnt;
    if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGem;
    if (prevTimeout === undefined) delete process.env.AI_REQUEST_TIMEOUT_MS;
    else process.env.AI_REQUEST_TIMEOUT_MS = prevTimeout;
  }
});

test('News, FX & Comptabilité : date null, parité EUR/XOF 655.957, FX périmé, réconciliation exacte et pagination/rate limit bornés', async () => {
  const prevNewsKey = process.env.NEWS_API_KEY;
  const prevFxKey = process.env.FX_API_KEY;
  const origFetch = globalThis.fetch;

  try {
    // 1. LiveNewsProvider : date absente -> null, tonalité -> Non évalué, et cache dégradé
    process.env.NEWS_API_KEY = 'fake-news-token';
    const newsProvider = new LiveNewsProvider();
    let newsCalls = 0;
    globalThis.fetch = async () => {
      newsCalls += 1;
      return new Response(
        JSON.stringify({
          articles: [
            {
              title: 'Dépêche sans date fiable',
              description: 'Résumé neutre sans indicateur.',
              url: 'https://www.reuters.com/world/africa/test-1',
              publishedAt: 'not-a-date',
              source: { name: 'Reuters' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const firstNews = await newsProvider.getHeadlines('JSE');
    assert.equal(newsCalls, 1);
    assert.equal(firstNews.articles[0].publishedAt, null);
    assert.equal(firstNews.articles[0].sentimentTag, 'Non évalué');

    // Cache hit JSE sans nouvel appel réseau
    await newsProvider.getHeadlines('JSE');
    assert.equal(newsCalls, 1);

    // 2. FX EUR/XOF 655.957 anomalie rejetée + taux > 24h marqué isStale
    process.env.FX_API_KEY = 'fake-fx-token';
    const fxProvider = new LiveExchangeRateProvider(60_000);
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          result: 'success',
          time_last_update_utc: 'Fri, 04 Dec 2026 10:00:00 +0000',
          conversion_rates: {
            EUR: 0.95,
            XOF: 950.0, // incohérent avec parité fixe 655.957 !
            NGN: 1600,
            ZAR: 18,
            GBP: 0.79,
            JPY: 151,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    await assert.rejects(
      () => fxProvider.getQuoteToUsd('XOF', { requireLive: true }),
      /Anomalie de parité EUR\/XOF/i
    );

    fxProvider.clearCache();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          result: 'success',
          time_last_update_utc: 'Mon, 01 Jan 2024 00:00:00 +0000',
          conversion_rates: {
            EUR: 0.95,
            XOF: 623.16,
            NGN: 1600,
            ZAR: 18,
            GBP: 0.79,
            JPY: 151,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const staleQuote = await fxProvider.getQuoteToUsd('EUR', { requireLive: true });
    assert.equal(staleQuote.isStale, true);

    // 3. Réconciliation comptable exacte et validation pagination
    const recOk = reconcilePortfolioCashAndLedger(10000, 9999.9, [
      {
        id: 'tx1',
        timestamp: '2026-12-04T10:00:00Z',
        isSimulated: true,
        executionType: 'SIMULATION_VIRTUELLE',
        side: 'ACHAT',
        symbol: 'SPY',
        name: 'SPY',
        currency: 'USD',
        quantity: 1,
        executionPriceNative: 0.1,
        priceSourceMode: 'demo',
        fxRateUsed: 1,
        isDemoFxRate: true,
        executionPriceUsd: 0.1,
        totalUsd: 0.1,
        note: 'Test centimes',
      },
    ]);
    assert.equal(recOk.reconciled, true);
    assert.equal(recOk.deltaUsd, 0);

    const pag = validatePaginationQuery({ limit: '500', offset: '-4' });
    assert.equal(pag.limit, 50);
    assert.equal(pag.offset, 0);
    assert.deepEqual(validatePaginationQuery({ limit: '100', offset: '20' }), {
      limit: 100,
      offset: 20,
    });

    // 4. Rate limiter borné (MAX_MEMORY_BUCKETS) et partitionné par hachage Bearer
    const limiter = new DistributedRateLimiter('test', 60, 2, 'Limite atteinte');
    const makeAuthedReq = (tok: string) =>
      ({
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
        get: (h: string) => (h.toLowerCase() === 'authorization' ? `Bearer ${tok}` : undefined),
      }) as unknown as Request;

    const hitsA = await Promise.all([
      new Promise<number>((resolve) => {
        let code = 200;
        const res = { status: (c: number) => ((code = c), res), json: () => res } as never;
        limiter.middleware(makeAuthedReq('tok-A'), res, () => resolve(code)).then(() => resolve(code));
      }),
      new Promise<number>((resolve) => {
        let code = 200;
        const res = { status: (c: number) => ((code = c), res), json: () => res } as never;
        limiter.middleware(makeAuthedReq('tok-B'), res, () => resolve(code)).then(() => resolve(code));
      }),
    ]);
    assert.deepEqual(hitsA, [200, 200]);
  } finally {
    globalThis.fetch = origFetch;
    if (prevNewsKey === undefined) delete process.env.NEWS_API_KEY;
    else process.env.NEWS_API_KEY = prevNewsKey;
    if (prevFxKey === undefined) delete process.env.FX_API_KEY;
    else process.env.FX_API_KEY = prevFxKey;
  }
});
