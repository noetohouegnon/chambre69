import crypto from 'crypto';
import { Router } from 'express';
import type {
  AfricanExchangeOverview,
  AlertSeverity,
  AlertStatus,
  AlertType,
  AppSettings,
  HistoricalAnalysisRecord,
  ManualExternalReview,
  MarketAsset,
  MarketRegion,
  NewsArticle,
  NewsCitation,
  NewsFeedPayload,
  ProviderStatusItem,
  SettingsPayload,
  SurveillanceConfig,
  TradingViewComparisonInput,
} from '../../shared/types.ts';
import { createRequireAuthMiddleware, extractBearerToken } from '../middleware/auth.ts';
import {
  createApiRateLimiters,
  getRateLimitStatus,
  validateAlertStatusPatch,
  validateAnalyzeBody,
  validateBacktestBody,
  validateForecastEvaluationBody,
  validateImportCsvBody,
  validateManualCalendarEventBody,
  validateManualReviewBody,
  validateOrderBody,
  validatePaginationQuery,
  validateChangePasswordBody,
  validateCredentialsBody,
  validateSettingsPatch,
  validateSurveillanceConfigPatch,
  validateTradingViewComparisonBody,
} from '../middleware/validation.ts';
import { BrvmMarketAdapter } from '../providers/market/brvmAdapter.ts';
import { buildGlobalMarketsDirectory } from '../providers/market/exchangeDirectory.ts';
import { defaultFrankfurterAdapter } from '../providers/market/frankfurterMarketAdapter.ts';
import { defaultFredAdapter } from '../providers/market/fredMarketAdapter.ts';
import {
  defaultFundamentalAndMacroService,
  type FundamentalAndMacroService,
} from '../providers/market/fundamentalAndMacroService.ts';
import {
  defaultImportedDatasetStore,
  type ImportedDatasetStore,
} from '../providers/market/importedDatasetStore.ts';
import { JseMarketAdapter } from '../providers/market/jseAdapter.ts';
import { validateMarketAsset } from '../providers/market/marketDataValidator.ts';
import { defaultMarketQuotaGuard } from '../providers/market/marketQuotaGuard.ts';
import {
  getLiveMarketProvider,
  getMarketProvider,
} from '../providers/market/marketRegistry.ts';
import { NgxMarketAdapter } from '../providers/market/ngxAdapter.ts';
import { defaultOpenExchangeRatesAdapter } from '../providers/market/openExchangeRatesAdapter.ts';
import { parseTradingViewOhlcvCsv } from '../providers/market/tradingViewCsvParser.ts';
import { getLiveNewsProvider, getNewsProvider } from '../providers/news/newsRegistry.ts';
import {
  defaultPublicRssNewsProvider,
  type PublicRssNewsProvider,
} from '../providers/news/publicRssNewsProvider.ts';
import type { NewsProvider } from '../providers/news/types.ts';
import { AIProviderManager } from '../services/ai/AIProviderManager.ts';
import {
  GreensGeminiCollaborator,
  geminiPartnerReportToProviderResult,
  greensIaReportToProviderResult,
  isQuotaSaverExecutionMode,
} from '../services/ai/GreensGeminiCollaborator.ts';
import {
  compareAssets,
  computeHistoricalQualitySummary,
} from '../services/ai/GreensIaEngine.ts';
import {
  buildAnalysisComparison,
  createInitialForecastEvaluation,
} from '../services/ai/comparisonEngine.ts';
import {
  getGeminiModel,
  testGeminiConnectivity,
  verifyGeminiModelAccess,
} from '../services/ai/geminiService.ts';
import { AI_ROLE_DEFINITIONS } from '../services/ai/specializedRoles.ts';
import { runWalkForwardEvaluation, type WalkForwardReport } from '../services/ai/walkForwardEvaluation.ts';
import { computeTechnicalIndicatorsForAsset } from '../services/ai/technicalIndicators.ts';
import type { AIProviderService } from '../services/ai/types.ts';
import {
  buildCurrencyAnalysis,
  buildFinancialCalendar,
  buildSectorAnalysis,
  compareBacktestStrategies,
  computePortfolioAnalytics,
  runBacktest,
} from '../services/analytics/advancedAnalyticsService.ts';
import { AuthService, type SetupRequestContext } from '../services/auth/authService.ts';
import { currencyConverter } from '../services/fx/currencyConverter.ts';
import {
  buildCompanyAnalysisSheet,
  buildRiskReturnComparisonTable,
} from '../services/market/riskReturnEngine.ts';
import { evaluateTradingViewComparison } from '../services/market/tradingViewComparison.ts';
import { AppStore, getAppStore } from '../services/storage/appStore.ts';
import { PersistenceError } from '../services/storage/persistenceAdapter.ts';
import { MarketSurveillanceService } from '../services/surveillance/marketSurveillanceService.ts';
import { defaultMonitoring } from '../services/monitoring/monitoringService.ts';
import { createBackup, verifyBackup } from '../services/backup/backupService.ts';
import { redactSensitiveText } from '../utils/redact.ts';

export interface ApiRouterDeps {
  store?: AppStore;
  authService?: AuthService;
  aiManager?: AIProviderManager;
  collaborator?: GreensGeminiCollaborator;
  geminiService?: AIProviderService;
  datasetStore?: ImportedDatasetStore;
  surveillanceService?: MarketSurveillanceService;
  fundamentalService?: FundamentalAndMacroService;
  publicRssProvider?: PublicRssNewsProvider;
  resolveNewsProvider?: (mode: 'demo' | 'live') => NewsProvider;
  resolveMarketProvider?: (mode: 'demo' | 'live') => ReturnType<typeof getMarketProvider>;
}

function mapUpstreamErrorStatus(err: unknown, defaultCode: string): {
  status: number;
  code: string;
  message: string;
} {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : defaultCode;
  const message =
    err instanceof Error ? redactSensitiveText(err.message) : 'Erreur fournisseur amont.';

  if (code === 'RATE_LIMITED' || code === 'FX_RATE_LIMITED') {
    return { status: 429, code, message };
  }
  if (
    code === 'PROVIDER_NOT_CONFIGURED' ||
    code === 'FX_PROVIDER_NOT_CONFIGURED' ||
    code === 'TIMEOUT' ||
    code === 'RATE_LIMITER_UNAVAILABLE'
  ) {
    return { status: 503, code, message };
  }
  return { status: 502, code: code || defaultCode, message };
}

function selectAssetSpecificNews(articles: NewsArticle[], asset: MarketAsset): NewsArticle[] {
  const baseSymbol = asset.symbol.split('.')[0].toLowerCase();
  const nameTokens = asset.name
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/i)
    .filter((t) => t.length >= 4 && t !== 'flux' && t !== 'alpha' && t !== 'vantage');

  const tagged = articles.map((art) => {
    const text = `${art.title} ${art.summary}`.toLowerCase();
    const explicitMatch =
      art.relatedSymbols.some((s) => s.toUpperCase() === asset.symbol.toUpperCase()) ||
      (baseSymbol.length >= 3 && text.includes(baseSymbol)) ||
      nameTokens.some((token) => text.includes(token));

    return {
      ...art,
      isAssetSpecificMatch: explicitMatch,
    };
  });

  const specific = tagged.filter((a) => a.isAssetSpecificMatch);
  const regional = tagged.filter((a) => !a.isAssetSpecificMatch && a.region === asset.region);
  const others = tagged.filter((a) => !a.isAssetSpecificMatch && a.region !== asset.region);

  return [...specific, ...regional, ...others].slice(0, 5);
}

function dedupeAssetsBySymbol(lists: MarketAsset[][]): MarketAsset[] {
  const seen = new Set<string>();
  const out: MarketAsset[] = [];
  for (const list of lists) {
    for (const asset of list) {
      const key = asset.symbol.trim().toUpperCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(asset);
      }
    }
  }
  return out;
}

export function createApiRouter(deps: ApiRouterDeps = {}): Router {
  const store = deps.store ?? getAppStore();
  const authService = deps.authService ?? new AuthService(store);
  const datasetStore = deps.datasetStore ?? defaultImportedDatasetStore;
  const aiManager =
    deps.aiManager ??
    new AIProviderManager({
      legacyGeminiService: deps.geminiService,
    });
  const collaborator = deps.collaborator ?? aiManager.collaborator;
  const hasCustomMarketResolver = Boolean(deps.resolveMarketProvider);
  const hasCustomNewsResolver = Boolean(deps.resolveNewsProvider);
  const resolveNewsProvider = deps.resolveNewsProvider ?? getNewsProvider;
  const resolveMarketProvider = deps.resolveMarketProvider ?? getMarketProvider;
  const publicRssProvider = deps.publicRssProvider ?? defaultPublicRssNewsProvider;
  const fundamentalService = deps.fundamentalService ?? defaultFundamentalAndMacroService;
  const surveillanceService =
    deps.surveillanceService ?? new MarketSurveillanceService(':memory:');
  const requireAuth = createRequireAuthMiddleware(authService);
  const limiters = createApiRateLimiters(store);

  const router = Router();
  router.use(limiters.general.middleware);

  const fetchEffectiveNews = async (
    region: MarketRegion | 'ALL',
    settings: AppSettings,
    bypassCache = false
  ): Promise<NewsFeedPayload> => {
    if (hasCustomNewsResolver || settings.newsProviderMode === 'demo') {
      const provider = resolveNewsProvider(settings.newsProviderMode);
      return provider.getHeadlines(region, settings.cacheTtlSeconds);
    }

    const rssPayload = await publicRssProvider.getNews({ region, bypassCache });
    if (!getLiveNewsProvider().getStatus().configured) {
      return rssPayload;
    }

    const gnewsPayload = await getLiveNewsProvider()
      .getHeadlines(region, settings.cacheTtlSeconds)
      .catch(() => null);
    if (!gnewsPayload || gnewsPayload.articles.length === 0) {
      return rssPayload;
    }

    const seenUrls = new Set(rssPayload.articles.map((a) => a.url));
    const merged: NewsArticle[] = [...rssPayload.articles];
    for (const art of gnewsPayload.articles) {
      if (!seenUrls.has(art.url)) {
        seenUrls.add(art.url);
        merged.push({ ...art, verificationStatus: art.verificationStatus ?? 'gnews_delayed' });
      }
    }
    merged.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
    return {
      ...rssPayload,
      providerName: `${rssPayload.providerName} + GNews (différé 12h)`,
      articles: merged.slice(0, 120),
    };
  };

  const resolveAssetBySymbol = async (
    symbol: string,
    mode: 'demo' | 'live',
    cacheTtlSeconds: number
  ): Promise<MarketAsset | null> => {
    const upper = symbol.trim().toUpperCase();
    const imported = datasetStore.getAsset(upper);
    if (imported) return imported;

    const fxAsset = await defaultFrankfurterAdapter
      .getAssetBySymbol(upper, Math.max(300, cacheTtlSeconds))
      .catch(() => null);
    if (fxAsset) return fxAsset;

    if (mode === 'live') {
      const fredAsset = await defaultFredAdapter.getAssetBySymbol(upper).catch(() => null);
      if (fredAsset) return fredAsset;
    }

    if (!hasCustomMarketResolver) {
      const openFx = await defaultOpenExchangeRatesAdapter
        .fetchAfricanFxAssets()
        .catch(() => ({ assets: [] as MarketAsset[] }));
      const matchedOpen = openFx.assets.find((a) => a.symbol.toUpperCase() === upper);
      if (matchedOpen) return matchedOpen;
    }

    if (mode === 'demo' || hasCustomMarketResolver || getLiveMarketProvider().getStatus().configured) {
      const activeMarket = resolveMarketProvider(mode);
      const fromMarket = await activeMarket
        .getAssetBySymbol(upper, cacheTtlSeconds)
        .catch(() => null);
      if (fromMarket) return fromMarket;
    }

    return null;
  };

  // Câblage des callbacks de surveillance autonome (uniquement si pas déjà fourni avec :memory: ou serveur)
  surveillanceService.setCallbacks({
    syncMarkets: async () => {
      const settings = await store.getSettings();
      const dir = await buildGlobalMarketsDirectory(
        settings.marketProviderMode,
        settings.cacheTtlSeconds,
        { datasetStore }
      );
      const realAssets = dir.instruments
        .filter((i) => i.asset && i.dataStatus !== 'DEMO')
        .map((i) => i.asset as MarketAsset);
      const benchmark =
        realAssets.find((a) => a.symbol.toUpperCase() === 'SPY') ??
        realAssets.find((a) => a.symbol.toUpperCase() === 'EURUSD') ??
        null;
      const providerErrors: string[] = [];
      if (dir.liveFxAssets.length === 0) {
        providerErrors.push('Flux FX BCE / Open ExchangeRate-API indisponible lors du cycle.');
      }
      return { assets: realAssets, benchmark, providerErrors };
    },
    syncNews: async () => {
      const settings = await store.getSettings();
      const feed = await fetchEffectiveNews('ALL', { ...settings, newsProviderMode: 'live' }, true);
      const failedSources = (feed.sourcesStatus ?? [])
        .filter((s) => s.status === 'error')
        .map((s) => s.name);
      return { articles: feed.articles.filter((a) => !a.isDemo), failedSources };
    },
    syncMacro: async () => {
      const snap = await fundamentalService.getMacroSnapshot();
      const availableCount = snap.indicators.filter((i) => i.status === 'AVAILABLE').length;
      return { availableCount, totalCount: snap.indicators.length };
    },
    onTriggerAnalysis: async ({ symbol, severity, useGemini }) => {
      const settings = await store.getSettings();
      const asset = await resolveAssetBySymbol(
        symbol,
        settings.marketProviderMode,
        settings.cacheTtlSeconds
      );
      if (!asset || asset.isDemo) return null;
      const assetValidation = validateMarketAsset(asset);
      if (assetValidation.status === 'REJECTED') return null;

      const newsFeed = await fetchEffectiveNews(asset.region, settings).catch(() => null);
      const selectedNews = newsFeed ? selectAssetSpecificNews(newsFeed.articles, asset) : [];
      const newsSourcesUsed: NewsCitation[] = selectedNews.map((n) => ({
        title: n.title,
        source: n.source,
        publishedAt: n.publishedAt,
        url: n.url,
        isDemo: n.isDemo,
        matchType: n.isAssetSpecificMatch ? 'asset_specific' : 'regional_macro',
      }));
      const collaborativeReport = await collaborator.run(
        {
          request: {
            symbol: asset.symbol,
            horizon: 'court_terme',
            focus: 'risque',
            customQuestion: `Analyse déclenchée automatiquement par la surveillance autonome (alerte ${severity}).`,
          },
          asset,
          relatedNews: selectedNews,
          newsDataMode: newsFeed?.mode ?? 'live',
        },
        settings,
        { mode: useGemini ? 'full' : 'greens_only' }
      );
      const greensIa = greensIaReportToProviderResult(collaborativeReport.greensIa);
      const gemini = geminiPartnerReportToProviderResult(collaborativeReport.gemini);
      const comparison = buildAnalysisComparison(greensIa, gemini);
      const record: HistoricalAnalysisRecord = {
        id: `an-auto-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        createdAt: collaborativeReport.generatedAt,
        symbol: asset.symbol,
        assetName: asset.name,
        region: asset.region,
        interval: collaborativeReport.dossierJson.asset_identity.interval,
        horizon: 'court_terme',
        focus: 'risque',
        customQuestion: `Déclenchement automatique surveillance (${severity}).`,
        referencePrice: asset.price,
        currency: asset.currency,
        isDemoPrice: false,
        newsDataMode: newsFeed?.mode ?? 'live',
        isDemoAnalysis: false,
        newsSourcesUsed,
        greensIa,
        gemini,
        comparison,
        collaborativeReport,
        executionStatus: collaborativeReport.executionStatus,
        forecastEvaluation: createInitialForecastEvaluation(
          asset.price,
          asset.currency,
          'court_terme',
          false,
          collaborativeReport.generatedAt,
          {
            greensIa,
            gemini,
            collaborativeReport,
            dataUsedSummary: `Surveillance autonome (${severity}) · ${asset.dataSourceLabel}`,
          }
        ),
      };
      await store.addAnalysis(record);
      return record.id;
    },
  });

  router.get('/health', async (_req, res) => {
    const storage = store.getStorageInfo();
    const dbCheck = await store.verifyConnection();
    res.status(dbCheck.ok ? 200 : 503).json({
      ok: dbCheck.ok,
      service: 'Greens API',
      storageBackend: storage.backend,
      dbConnected: dbCheck.ok,
      dbLatencyMs: dbCheck.latencyMs,
      timestamp: new Date().toISOString(),
    });
  });

  // Authentification administrateur (identifiant + mot de passe Argon2id)
  const getSetupContext = (req: import('express').Request): SetupRequestContext => ({
    remoteAddress: req.socket?.remoteAddress,
    hasForwardingHeaders: Boolean(
      req.headers['x-forwarded-for'] ||
        req.headers['x-forwarded-host'] ||
        req.headers['forwarded'] ||
        req.headers['x-real-ip']
    ),
    trustProxyHops: Number(req.app?.get('trust proxy')) || 0,
  });
  const getClientKey = (req: import('express').Request) =>
    req.ip || req.socket?.remoteAddress || 'default';

  router.get('/auth/status', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      const status = await authService.getAuthStatus(token, getSetupContext(req));
      res.json(status);
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de vérifier le statut d’authentification.' });
    }
  });

  router.post('/auth/setup', limiters.auth.middleware, async (req, res) => {
    const parsed = validateCredentialsBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }
    try {
      const result = await authService.createInitialAdmin(
        parsed.data.username,
        parsed.data.password,
        getSetupContext(req)
      );
      if (!result.ok) {
        const statusCode =
          result.code === 'SETUP_NOT_ALLOWED' ? 403 : result.code === 'ALREADY_INITIALIZED' ? 409 : 400;
        res.status(statusCode).json({ error: result.error, code: result.code });
        return;
      }
      res.status(201).json({
        token: result.token,
        status: await authService.getAuthStatus(result.token, getSetupContext(req)),
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Échec de la création du compte administrateur.' });
    }
  });

  router.post('/auth/login', limiters.auth.middleware, async (req, res) => {
    const parsed = validateCredentialsBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }

    try {
      const result = await authService.login(parsed.data.username, parsed.data.password, getClientKey(req));
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, code: result.code });
        return;
      }

      res.json({
        token: result.token,
        status: await authService.getAuthStatus(result.token, getSetupContext(req)),
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Erreur lors de l’authentification.' });
    }
  });

  router.post('/auth/change-password', requireAuth, limiters.auth.middleware, async (req, res) => {
    const parsed = validateChangePasswordBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }
    try {
      const result = await authService.changePassword(
        parsed.data.currentPassword,
        parsed.data.newPassword,
        getClientKey(req)
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, code: result.code });
        return;
      }
      res.json({
        ok: true,
        token: result.token,
        status: await authService.getAuthStatus(result.token, getSetupContext(req)),
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Échec du changement de mot de passe.' });
    }
  });

  router.post('/auth/logout', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        await authService.revokeToken(token);
      }
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Erreur lors de la révocation du jeton.' });
    }
  });

  router.post('/auth/logout-all', requireAuth, async (_req, res) => {
    try {
      const sessionVersion = await authService.revokeAllSessions();
      res.json({ ok: true, sessionVersion });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de révoquer les sessions actives.' });
    }
  });

  // Import CSV OHLCV TradingView / officiel (0 FCFA)
  router.get('/markets/imported', async (_req, res) => {
    const datasets = datasetStore.listDatasets();
    res.json({ datasets });
  });

  router.post('/markets/import-csv', requireAuth, limiters.mutation.middleware, async (req, res) => {
    const parsed = validateImportCsvBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }

    const csvParsed = parseTradingViewOhlcvCsv(parsed.data.csvText, {
      symbol: parsed.data.symbol,
      name: parsed.data.name,
      exchange: parsed.data.exchange,
      exchangeCode: parsed.data.exchangeCode,
      country: parsed.data.country,
      region: parsed.data.region,
      geographicRegion: parsed.data.geographicRegion,
      category: parsed.data.category,
      currency: parsed.data.currency,
      interval: parsed.data.interval,
      timezone: parsed.data.timezone,
      sourceLabel: parsed.data.sourceLabel,
      fileName: parsed.data.fileName,
    });

    if (!csvParsed.ok) {
      res.status(400).json({
        error: csvParsed.error,
        details: csvParsed.details,
        code: 'INVALID_CSV',
      });
      return;
    }

    const saved = datasetStore.upsertDataset(csvParsed.dataset);
    const indicators = computeTechnicalIndicatorsForAsset(csvParsed.asset);

    res.json({
      dataset: saved,
      asset: csvParsed.asset,
      indicators,
    });
  });

  // Comparaison multi-actifs déterministe (GREENS IA, 0 FCFA)
  router.get('/markets/compare', limiters.market.middleware, async (req, res) => {
    const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const requested = Array.from(
      new Set(
        rawSymbols
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^[A-Z0-9._:-]{1,20}$/.test(s))
      )
    ).slice(0, 6);

    if (requested.length === 0) {
      res.status(400).json({
        error: 'Fournissez entre 1 et 6 symboles séparés par des virgules (ex. ?symbols=EURUSD,USDXOF).',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    try {
      const settings = await store.getSettings();
      const resolved = await Promise.all(
        requested.map(async (sym) => ({
          sym,
          asset: await resolveAssetBySymbol(
            sym,
            settings.marketProviderMode,
            settings.cacheTtlSeconds
          ),
        }))
      );
      const found: MarketAsset[] = [];
      const missing: string[] = [];
      for (const item of resolved) {
        if (item.asset) found.push(item.asset);
        else missing.push(item.sym);
      }
      res.json(compareAssets(found, missing));
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de comparer les actifs demandés.' });
    }
  });

  router.delete(
    '/markets/imported/:symbol',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const symbol = String(req.params.symbol ?? '').trim().toUpperCase();
      if (!symbol) {
        res.status(400).json({ error: 'Symbole manquant.' });
        return;
      }
      const deleted = datasetStore.deleteDataset(symbol);
      if (!deleted) {
        res.status(404).json({ error: `Jeu CSV « ${symbol} » introuvable.` });
        return;
      }
      res.json({ ok: true });
    }
  );

  // Données de marché (lecture avec limitation dédiée)
  router.get('/markets/overview', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const provider = resolveMarketProvider(settings.marketProviderMode);
      const importedAssets = datasetStore.listAssets();

      if (settings.marketProviderMode === 'demo') {
        const payload = await provider.getGlobalOverview(settings.cacheTtlSeconds);
        res.json({
          ...payload,
          indices: dedupeAssetsBySymbol([importedAssets, payload.indices]),
        });
        return;
      }

      const [fxResult, alphaOverview, fredResult] = await Promise.all([
        defaultFrankfurterAdapter.fetchFxAssets(Math.max(300, settings.cacheTtlSeconds)),
        hasCustomMarketResolver || getLiveMarketProvider().getStatus().configured
          ? provider.getGlobalOverview(settings.cacheTtlSeconds).catch(() => null)
          : Promise.resolve(null),
        defaultFredAdapter.fetchAssets().catch(() => ({ assets: [] as MarketAsset[], status: 'ERROR' as const, error: 'FRED indisponible' })),
      ]);
      const fredIndices = fredResult.assets.filter((a) => a.category === 'INDICE');
      const fredCommodities = fredResult.assets.filter((a) => a.category !== 'INDICE');

      const combinedIndices = dedupeAssetsBySymbol([
        importedAssets,
        alphaOverview?.indices ?? [],
        fredIndices,
      ]);
      const combinedFx = dedupeAssetsBySymbol([
        alphaOverview?.commoditiesAndFx ?? [],
        fredCommodities,
        fxResult.assets,
      ]);

      const noticeParts = [
        importedAssets.length > 0
          ? `${importedAssets.length} série(s) OHLCV importée(s) (CSV)`
          : null,
        alphaOverview
          ? 'Alpha Vantage EOD actif (SPY, QQQ, DIA)'
          : 'Alpha Vantage non configuré (MARKET_DATA_API_KEY absente)',
        fredResult.assets.length > 0
          ? `FRED actif : ${fredResult.assets.length} séries en clôture journalière (indices US/Japon, pétrole, gaz)`
          : `FRED indisponible${fredResult.error ? ` (${fredResult.error})` : ''}`,
        fxResult.assets.length > 0
          ? `Frankfurter BCE FX actif (${fxResult.assets.length} paires)`
          : fxResult.error ?? 'Flux FX BCE indisponible',
      ].filter(Boolean);

      res.json({
        mode: 'live',
        providerName: 'GREENS Live (FRED clôtures + Frankfurter BCE FX + Import CSV OHLCV + Alpha Vantage EOD)',
        isDemo: false,
        freshnessStatus:
          importedAssets.length > 0 && !alphaOverview
            ? 'IMPORTED'
            : alphaOverview?.freshnessStatus ?? (fredResult.assets.length > 0 ? 'END_OF_DAY' : fxResult.status),
        fetchedAt: alphaOverview?.fetchedAt ?? new Date().toISOString(),
        quotaSummary: defaultMarketQuotaGuard.getSnapshot(),
        licenseNotice:
          'Budget 0 FCFA : FRED (clôtures journalières, usage personnel), Frankfurter/BCE (sans clé), exports CSV OHLCV importés et Alpha Vantage EOD (25 req/j, clé gratuite). Aucune cotation temps réel ; aucune donnée fictive présentée comme réelle.',
        notice: noticeParts.join(' · '),
        generatedAt: new Date().toISOString(),
        coverage: alphaOverview?.coverage ?? getLiveMarketProvider().getExchangeCoverages()[0],
        indices: combinedIndices,
        commoditiesAndFx: combinedFx,
      });
    } catch (err: unknown) {
      const mapped = mapUpstreamErrorStatus(err, 'MARKET_PROVIDER_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/markets/africa', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const provider = resolveMarketProvider(settings.marketProviderMode);
      if (settings.marketProviderMode === 'demo' || hasCustomMarketResolver) {
        const payload = await provider.getAfricanMarkets();
        res.json(payload);
        return;
      }

      const importedAfrica = datasetStore
        .listAssets()
        .filter((a) => a.region === 'BRVM' || a.region === 'NGX' || a.region === 'JSE');

      const brvmMeta = new BrvmMarketAdapter().getCoverage('live');
      const ngxMeta = new NgxMarketAdapter().getCoverage('live');
      const jseMeta = new JseMarketAdapter().getCoverage('live');

      const buildExchangeCard = (
        code: 'BRVM' | 'NGX' | 'JSE',
        fullName: string,
        countryOrZone: string,
        city: string,
        currency: string,
        benchmarkSymbol: string,
        benchmarkName: string,
        tradingHours: string,
        baseCoverage: AfricanExchangeOverview['coverage']
      ): AfricanExchangeOverview => {
        const assets = importedAfrica.filter((a) => a.region === code);
        const hasImported = assets.length > 0;
        // L'indice de référence n'est affiché QUE si une série de cet indice a été importée :
        // le cours d'une action importée n'est jamais présenté comme la valeur de l'indice.
        const normalize = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const benchmarkAliases: Record<string, string[]> = {
          BRVM: ['BRVMC', 'BRVMCOMPOSITE', 'BRVMCI', 'BRVM'],
          NGX: ['NGXASI', 'ASI', 'NGXALLSHARE', 'NGSEINDEX', 'NGSEINDX'],
          JSE: ['JSETOP40', 'TOP40', 'J200', 'JTOPI', 'JALSH', 'JSEALSI'],
        };
        const aliases = new Set([normalize(benchmarkSymbol), ...(benchmarkAliases[code] ?? [])]);
        const lead = assets.find((a) => aliases.has(normalize(a.symbol.replace(/\.(BRVM|NGX|JSE)$/i, ''))));
        return {
          code,
          fullName,
          countryOrZone,
          city,
          currency,
          benchmarkSymbol,
          benchmarkName,
          benchmarkValue: lead ? lead.price : 0,
          benchmarkChangePercent: lead ? lead.changePercent : 0,
          benchmarkAvailable: Boolean(lead),
          ...(lead ? { benchmarkAsOf: lead.sessionDate ?? lead.lastUpdated } : {}),
          tradingHours,
          marketStatusLabel: hasImported
            ? `${assets.length} série(s) importée(s) via CSV OHLCV`
            : 'Flux temps réel non connecté (import CSV disponible à 0 FCFA)',
          totalMarketCapLabel: hasImported ? 'Données importées' : 'Données indisponibles',
          macroHighlights: hasImported
            ? [
                `${assets.length} actif(s) ${code} importé(s) via CSV officiel / TradingView.`,
                'Indicateurs techniques calculés localement par GREENS IA.',
              ]
            : [
                `Aucune API publique gratuite officielle pour ${code} sous licence 0 FCFA.`,
                `Importez un fichier CSV OHLCV ${code} pour analyser ces titres avec GREENS IA + Gemini.`,
              ],
          isDemo: false,
          dataSourceLabel: hasImported ? 'Import CSV OHLCV' : `Non connecté (${code})`,
          coverage: hasImported
            ? {
                ...baseCoverage,
                connected: true,
                coverageStatus: 'partial_live',
                freshnessStatus: 'IMPORTED',
                freshnessLabel: 'Import CSV OHLCV',
                supportedSymbolsCount: assets.length,
                note: `${assets.length} actif(s) importé(s) via CSV.`,
              }
            : {
                ...baseCoverage,
                connected: false,
                coverageStatus: 'unconnected',
                freshnessStatus: 'UNAVAILABLE',
              },
          assets,
        };
      };

      const exchanges: AfricanExchangeOverview[] = [
        buildExchangeCard(
          'BRVM',
          'Bourse Régionale des Valeurs Mobilières',
          'UEMOA (8 pays)',
          'Abidjan',
          'XOF',
          'BRVM-C',
          'BRVM Composite',
          '09:45 – 15:30 GMT',
          brvmMeta
        ),
        buildExchangeCard(
          'NGX',
          'Nigerian Exchange Group',
          'Nigeria',
          'Lagos',
          'NGN',
          'NGX-ASI',
          'NGX All-Share Index',
          '10:00 – 14:30 WAT',
          ngxMeta
        ),
        buildExchangeCard(
          'JSE',
          'Johannesburg Stock Exchange',
          'Afrique du Sud',
          'Johannesburg',
          'ZAR',
          'JSE-TOP40',
          'FTSE/JSE Top 40',
          '09:00 – 17:00 SAST',
          jseMeta
        ),
      ];

      res.json({
        mode: 'live',
        providerName: 'Places Africaines (Import CSV OHLCV + Statut honnête 0 FCFA)',
        isDemo: false,
        freshnessStatus: importedAfrica.length > 0 ? 'IMPORTED' : 'UNAVAILABLE',
        notice:
          importedAfrica.length > 0
            ? `${importedAfrica.length} titre(s) africain(s) importé(s) via CSV. Les places sans import restent marquées non connectées.`
            : 'Aucune API gratuite temps réel n’existe pour BRVM, NGX et JSE. Importez un CSV officiel ou basculez en Démo pour tester l’interface.',
        generatedAt: new Date().toISOString(),
        exchanges,
      });
    } catch (err: unknown) {
      const mapped = mapUpstreamErrorStatus(err, 'AFRICA_MARKET_PROVIDER_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/markets/assets', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const provider = resolveMarketProvider(settings.marketProviderMode);
      const importedAssets = datasetStore.listAssets();

      if (settings.marketProviderMode === 'demo') {
        const assets = await provider.getAllAssets(settings.cacheTtlSeconds);
        res.json({
          mode: settings.marketProviderMode,
          isDemo: provider.isDemo,
          quotaSummary: defaultMarketQuotaGuard.getSnapshot(),
          assets: dedupeAssetsBySymbol([importedAssets, assets]),
        });
        return;
      }

      const [fxRes, alphaAssets, fredRes] = await Promise.all([
        defaultFrankfurterAdapter.fetchFxAssets(Math.max(300, settings.cacheTtlSeconds)),
        hasCustomMarketResolver || getLiveMarketProvider().getStatus().configured
          ? provider.getAllAssets(settings.cacheTtlSeconds).catch(() => [] as MarketAsset[])
          : Promise.resolve([] as MarketAsset[]),
        defaultFredAdapter.fetchAssets().catch(() => ({ assets: [] as MarketAsset[] })),
      ]);

      res.json({
        mode: 'live',
        isDemo: false,
        quotaSummary: defaultMarketQuotaGuard.getSnapshot(),
        assets: dedupeAssetsBySymbol([importedAssets, alphaAssets, fredRes.assets, fxRes.assets]),
      });
    } catch (err: unknown) {
      const mapped = mapUpstreamErrorStatus(err, 'MARKET_PROVIDER_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Répertoire mondial unifié (23 places sur 4 régions + 8 fournisseurs audités + flux BCE FX 0 FCFA + CSV)
  router.get('/markets/directory', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const directory = await buildGlobalMarketsDirectory(
        settings.marketProviderMode,
        settings.cacheTtlSeconds,
        { datasetStore }
      );
      res.json(directory);
    } catch (err: unknown) {
      const mapped = mapUpstreamErrorStatus(err, 'MARKET_DIRECTORY_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Actualités financières (10 flux RSS publics vérifiés + GNews optionnel si configuré, avec filtres)
  router.get('/news', limiters.news.middleware, async (req, res) => {
    try {
      const regionParam = String(req.query.region ?? 'ALL').toUpperCase();
      const allowed: Array<MarketRegion | 'ALL'> = ['ALL', 'GLOBAL', 'BRVM', 'NGX', 'JSE'];
      const region = allowed.includes(regionParam as MarketRegion | 'ALL')
        ? (regionParam as MarketRegion | 'ALL')
        : 'ALL';

      const settings = await store.getSettings();
      const payload = await fetchEffectiveNews(region, settings);

      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const importance = typeof req.query.importance === 'string' ? req.query.importance.trim() : '';
      const country = typeof req.query.country === 'string' ? req.query.country.trim().toLowerCase() : '';
      const market = typeof req.query.market === 'string' ? req.query.market.trim().toLowerCase() : '';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';

      let articles = payload.articles;
      if (category && category !== 'ALL') {
        articles = articles.filter(
          (a) => a.category === category || (a.categories ?? []).includes(category as NewsArticle['category'] & string)
        );
      }
      if (importance && importance !== 'ALL') {
        articles = articles.filter((a) => a.importance === importance);
      }
      if (country) {
        articles = articles.filter((a) => (a.country ?? '').toLowerCase().includes(country));
      }
      if (market) {
        articles = articles.filter(
          (a) => (a.market ?? '').toLowerCase().includes(market) || a.region.toLowerCase() === market
        );
      }
      if (q) {
        articles = articles.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.summary.toLowerCase().includes(q) ||
            a.source.toLowerCase().includes(q) ||
            (a.companyName ?? '').toLowerCase().includes(q) ||
            a.relatedSymbols.some((s) => s.toLowerCase().includes(q))
        );
      }

      res.json({ ...payload, articles });
    } catch (err: unknown) {
      const mapped = mapUpstreamErrorStatus(err, 'NEWS_PROVIDER_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Analyse collaborative 2 agents (GREENS IA + Gemini) en 5 étapes
  router.post('/ai/analyze', requireAuth, limiters.ai.middleware, async (req, res) => {
    const parsed = validateAnalyzeBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }

    try {
      const settings = await store.getSettings();
      const asset = await resolveAssetBySymbol(
        parsed.data.symbol,
        settings.marketProviderMode,
        settings.cacheTtlSeconds
      );

      if (!asset) {
        res.status(404).json({
          error:
            settings.marketProviderMode === 'live'
              ? `Actif « ${parsed.data.symbol} » indisponible sur les flux réels actifs. Importez une série CSV OHLCV ou choisissez une paire BCE / indice configuré.`
              : `Actif « ${parsed.data.symbol} » introuvable dans les places suivies.`,
          code: 'ASSET_NOT_FOUND',
        });
        return;
      }

      const assetValidation = validateMarketAsset(asset);
      if (assetValidation.status === 'REJECTED') {
        res.status(422).json({
          error: `Analyse IA bloquée : les données de marché pour ${asset.symbol} ont été rejetées par le moteur de validation (${assetValidation.issues.join(' ; ')}).`,
          code: 'DATA_VALIDATION_FAILED',
          validationIssues: assetValidation.issues,
        });
        return;
      }

      let newsFeed;
      try {
        newsFeed = await fetchEffectiveNews(asset.region, settings);
      } catch (newsErr: unknown) {
        const mapped = mapUpstreamErrorStatus(newsErr, 'NEWS_PROVIDER_ERROR');
        res.status(mapped.status).json({
          error: `${mapped.message} (Aucune substitution par des actualités de démonstration n’a été effectuée.)`,
          code: mapped.code,
        });
        return;
      }

      const selectedNews = selectAssetSpecificNews(newsFeed.articles, asset);
      const specificCount = selectedNews.filter((n) => n.isAssetSpecificMatch).length;

      const newsSourcesUsed: NewsCitation[] = selectedNews.map((n) => ({
        title: n.title,
        source: n.source,
        publishedAt: n.publishedAt,
        url: n.url,
        isDemo: n.isDemo,
        matchType: n.isAssetSpecificMatch ? 'asset_specific' : 'regional_macro',
      }));

      const [fxMacro, tvAll] = await Promise.all([
        defaultFrankfurterAdapter
          .fetchFxAssets(Math.max(300, settings.cacheTtlSeconds))
          .then((r) => r.assets)
          .catch(() => [] as MarketAsset[]),
        store.listTradingViewComparisons().catch(() => []),
      ]);

      const latestTradingViewComparison =
        tvAll.find((c) => c.symbol.toUpperCase() === asset.symbol.toUpperCase()) ?? null;

      const context = {
        request: parsed.data,
        asset,
        relatedNews: selectedNews,
        newsDataMode: newsFeed.mode,
        macroFxAssets: fxMacro,
        latestTradingViewComparison,
      };

      const collaborativeReport = await collaborator.run(context, settings, {
        mode: parsed.data.mode ?? 'full',
        bypassCache: parsed.data.bypassCache ?? false,
        allowRevisionRound: parsed.data.allowRevisionRound ?? false,
      });
      const greensIa = greensIaReportToProviderResult(collaborativeReport.greensIa);
      const gemini = geminiPartnerReportToProviderResult(collaborativeReport.gemini);
      const comparison = buildAnalysisComparison(greensIa, gemini);
      const createdAt = collaborativeReport.generatedAt;

      const dataUsedSummary = `Cours ${asset.isDemo ? 'Démo' : (asset.freshnessStatus ?? 'EOD')} (${asset.dataSourceLabel}) ; Actualités ${newsFeed.mode === 'demo' ? 'Démo' : newsFeed.providerName} (${specificCount} spécifiques, ${selectedNews.length} transmises) ; Protocole ${collaborativeReport.analysisMode === 'greens_only' ? 'GREENS IA seul' : 'GREENS IA + Gemini (8 rôles)'}`;

      const record: HistoricalAnalysisRecord = {
        id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt,
        symbol: asset.symbol,
        assetName: asset.name,
        region: asset.region,
        interval: collaborativeReport.dossierJson.asset_identity.interval,
        horizon: parsed.data.horizon,
        focus: parsed.data.focus,
        customQuestion: parsed.data.customQuestion,
        referencePrice: asset.price,
        currency: asset.currency,
        isDemoPrice: asset.isDemo,
        newsDataMode: newsFeed.mode,
        isDemoAnalysis: asset.isDemo || newsFeed.isDemo,
        newsSourcesUsed,
        greensIa,
        gemini,
        comparison,
        collaborativeReport,
        executionStatus: collaborativeReport.executionStatus,
        forecastEvaluation: createInitialForecastEvaluation(
          asset.price,
          asset.currency,
          parsed.data.horizon,
          asset.isDemo,
          createdAt,
          {
            greensIa,
            gemini,
            collaborativeReport,
            dataUsedSummary,
          }
        ),
      };

      await store.addAnalysis(record);
      res.json({
        record,
        rateLimit: getRateLimitStatus(req, limiters.ai),
        aiGovernance: aiManager.getGovernanceSnapshot(settings),
      });
    } catch (err: unknown) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Erreur interne lors de l’orchestration IA.';
      res.status(500).json({ error: message, code: 'AI_ORCHESTRATION_ERROR' });
    }
  });

  // Gouvernance 2 agents (GREENS IA + Gemini) & 8 rôles spécialisés (budget 0 FCFA)
  router.get('/ai/status', requireAuth, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const geminiVerification = await verifyGeminiModelAccess();
      res.json({
        costGuard: aiManager.getGovernanceSnapshot(settings),
        cache: collaborator.cache.getStats(),
        geminiVerification,
        protocol: '2-agents-5-steps-v1',
        multiAgentExecutionMode: isQuotaSaverExecutionMode() ? 'quota_saver' : 'full',
        roleDefinitions: AI_ROLE_DEFINITIONS,
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de charger la télémétrie IA.' });
    }
  });

  // Test réel de connectivité IA (exécute un véritable generateContent Gemini sous CostGuard)
  router.post('/ai/test', requireAuth, limiters.ai.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const result = await testGeminiConnectivity({
        costGuard: aiManager.costGuard,
        enabled: settings.enableGeminiAnalysis !== false,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Impossible d’exécuter le test de connectivité IA.';
      res.status(500).json({ error: message, code: 'AI_TEST_ERROR' });
    }
  });

  // Historique des analyses & évaluation ex-post (protégé + paginé)
  router.get('/analyses', requireAuth, async (req, res) => {
    try {
      const { limit, offset } = validatePaginationQuery(req.query as Record<string, unknown>);
      const all = await store.listAnalyses();
      const paged = all.slice(offset, offset + limit);
      res.json({
        analyses: paged,
        total: all.length,
        limit,
        offset,
        hasMore: offset + limit < all.length,
        qualitySummary: computeHistoricalQualitySummary(all),
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de charger l’historique des analyses.' });
    }
  });

  const rebuildContextFromRecord = (existing: HistoricalAnalysisRecord) => {
    const d = existing.collaborativeReport.dossierJson;
    const asset: MarketAsset = {
      symbol: d.asset_identity.symbol,
      name: d.asset_identity.name,
      region: d.asset_identity.region,
      exchange: d.asset_identity.exchange,
      exchangeCode: d.asset_identity.exchangeCode,
      geographicRegion: d.asset_identity.geographicRegion,
      category: d.asset_identity.category,
      currency: d.asset_identity.currency,
      price: d.quote_summary.price,
      change: d.quote_summary.change,
      changePercent: d.quote_summary.changePercent,
      dayHigh: d.quote_summary.dayHigh,
      dayLow: d.quote_summary.dayLow,
      volumeLabel: d.quote_summary.volumeLabel,
      isDemo: d.provenance.isDemo,
      provider: d.provenance.provider,
      dataType: d.provenance.dataType,
      freshnessStatus: d.provenance.freshnessStatus,
      dataStatus: d.provenance.dataStatus,
      dataSourceLabel: d.provenance.dataSourceLabel,
      sessionDate: d.quote_summary.sessionDate ?? undefined,
      sourceTimestamp: d.quote_summary.sourceTimestamp ?? undefined,
      fetchedAt: d.quote_summary.fetchedAt ?? undefined,
      lastUpdated: d.quote_summary.sourceTimestamp ?? existing.createdAt,
      history: [],
    };
    const relatedNews: NewsArticle[] = existing.newsSourcesUsed.map((c, idx) => ({
      id: `ctx-news-${idx}`,
      title: c.title,
      summary: c.title,
      source: c.source,
      publishedAt: c.publishedAt,
      region: existing.region,
      relatedSymbols: c.matchType === 'asset_specific' ? [existing.symbol] : [],
      sentimentTag: 'Non évalué',
      url: c.url,
      isDemo: c.isDemo,
      isAssetSpecificMatch: c.matchType === 'asset_specific',
    }));
    return {
      request: {
        symbol: existing.symbol,
        horizon: existing.horizon,
        focus: existing.focus,
        customQuestion: existing.customQuestion,
      },
      asset,
      relatedNews,
      newsDataMode: existing.newsDataMode,
      latestTradingViewComparison: d.tradingview_comparison_if_present,
    };
  };

  // Étape 2 différée : lancer la seconde opinion Gemini sur un dossier GREENS IA existant
  router.post(
    '/analyses/:id/run-gemini',
    requireAuth,
    limiters.ai.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant d’analyse invalide.' });
        return;
      }
      try {
        const existing = await store.getAnalysisById(id);
        if (!existing || !existing.collaborativeReport) {
          res.status(404).json({ error: 'Analyse introuvable.' });
          return;
        }
        if (existing.collaborativeReport.executionStrategy === 'blocked_validation') {
          res.status(409).json({
            error: 'Impossible de solliciter Gemini : les données ont été bloquées à l’étape 1 par GREENS IA.',
            code: 'DATA_VALIDATION_FAILED',
          });
          return;
        }
        const settings = await store.getSettings();
        const ctx = rebuildContextFromRecord(existing);
        const updatedCollab = await collaborator.runGeminiOnExisting(
          ctx,
          existing.collaborativeReport,
          settings
        );
        const greensIa = greensIaReportToProviderResult(updatedCollab.greensIa);
        const gemini = geminiPartnerReportToProviderResult(updatedCollab.gemini);
        const comparison = buildAnalysisComparison(greensIa, gemini);
        const updatedRecord: HistoricalAnalysisRecord = {
          ...existing,
          greensIa,
          gemini,
          comparison,
          collaborativeReport: updatedCollab,
          executionStatus: updatedCollab.executionStatus,
        };
        await store.updateAnalysis(updatedRecord);
        res.json({
          record: updatedRecord,
          rateLimit: getRateLimitStatus(req, limiters.ai),
          aiGovernance: aiManager.getGovernanceSnapshot(settings),
        });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        const message =
          err instanceof Error
            ? redactSensitiveText(err.message)
            : 'Erreur lors de la seconde opinion Gemini.';
        res.status(500).json({ error: message, code: 'AI_ORCHESTRATION_ERROR' });
      }
    }
  );

  // Étape 3b : soumettre les objections de GREENS IA à Gemini pour révision
  router.post(
    '/analyses/:id/revise',
    requireAuth,
    limiters.ai.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant d’analyse invalide.' });
        return;
      }
      try {
        const existing = await store.getAnalysisById(id);
        if (!existing || !existing.collaborativeReport) {
          res.status(404).json({ error: 'Analyse introuvable.' });
          return;
        }
        const collab = existing.collaborativeReport;
        if (collab.gemini.status !== 'success') {
          res.status(400).json({
            error: 'Aucune analyse Gemini valide à réviser sur cet enregistrement.',
            code: 'GEMINI_NOT_AVAILABLE',
          });
          return;
        }
        const objections = collab.confrontation.objectionsForGemini ?? [];
        const verifs = collab.confrontation.requestedVerifications ?? [];
        if (objections.length === 0 && verifs.length === 0) {
          res.status(400).json({
            error: 'Aucune objection ni vérification complémentaire n’a été formulée par GREENS IA.',
            code: 'NO_OBJECTIONS',
          });
          return;
        }
        const settings = await store.getSettings();
        const ctx = rebuildContextFromRecord(existing);
        const updatedCollab = await collaborator.reviseWithObjections(ctx, collab, settings);
        const greensIa = greensIaReportToProviderResult(updatedCollab.greensIa);
        const gemini = geminiPartnerReportToProviderResult(updatedCollab.gemini);
        const comparison = buildAnalysisComparison(greensIa, gemini);
        const updatedRecord: HistoricalAnalysisRecord = {
          ...existing,
          greensIa,
          gemini,
          comparison,
          collaborativeReport: updatedCollab,
          executionStatus: updatedCollab.executionStatus,
        };
        await store.updateAnalysis(updatedRecord);
        res.json({
          record: updatedRecord,
          rateLimit: getRateLimitStatus(req, limiters.ai),
          aiGovernance: aiManager.getGovernanceSnapshot(settings),
        });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        const message =
          err instanceof Error
            ? redactSensitiveText(err.message)
            : 'Erreur lors de la révision Gemini.';
        res.status(500).json({ error: message, code: 'AI_ORCHESTRATION_ERROR' });
      }
    }
  );

  // Import STRICTEMENT MANUEL d'une revue externe (aucun appel API externe)
  router.post(
    '/analyses/:id/manual-reviews',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant d’analyse invalide.' });
        return;
      }
      const parsed = validateManualReviewBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }
      try {
        const existing = await store.getAnalysisById(id);
        if (!existing) {
          res.status(404).json({ error: 'Analyse introuvable.' });
          return;
        }
        const defaultLabel =
          parsed.data.provider === 'chatgpt_free'
            ? 'ChatGPT Free (import manuel)'
            : 'Claude Free (import manuel)';
        const review: ManualExternalReview = {
          id: `rev-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          provider: parsed.data.provider,
          analystLabel: parsed.data.analystLabel ?? defaultLabel,
          stance: parsed.data.stance,
          summary: parsed.data.summary,
          keyPoints: parsed.data.keyPoints,
          risks: parsed.data.risks,
          sourceDate: parsed.data.sourceDate,
          importedAt: new Date().toISOString(),
          ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
          disclosure:
            'Revue externe importée manuellement par copier-coller. Aucune API externe ni facturation n’a été utilisée.',
        };
        const currentReviews = Array.isArray(existing.manualReviews) ? existing.manualReviews : [];
        const updatedRecord: HistoricalAnalysisRecord = {
          ...existing,
          manualReviews: [review, ...currentReviews].slice(0, 12),
        };
        await store.updateAnalysis(updatedRecord);
        res.status(201).json({ review, record: updatedRecord });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Impossible d’enregistrer la revue manuelle.' });
      }
    }
  );

  router.delete(
    '/analyses/:id/manual-reviews/:reviewId',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      const reviewId = String(req.params.reviewId ?? '').trim();
      if (!id || !reviewId || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id) || !/^[a-zA-Z0-9\-_]{3,64}$/.test(reviewId)) {
        res.status(400).json({ error: 'Identifiant invalide.' });
        return;
      }
      try {
        const existing = await store.getAnalysisById(id);
        if (!existing) {
          res.status(404).json({ error: 'Analyse introuvable.' });
          return;
        }
        const filtered = (existing.manualReviews ?? []).filter((r) => r.id !== reviewId);
        if (filtered.length === (existing.manualReviews ?? []).length) {
          res.status(404).json({ error: 'Revue manuelle introuvable.' });
          return;
        }
        const updatedRecord: HistoricalAnalysisRecord = {
          ...existing,
          manualReviews: filtered,
        };
        await store.updateAnalysis(updatedRecord);
        res.json({ ok: true, record: updatedRecord });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Impossible de supprimer la revue manuelle.' });
      }
    }
  );

  router.post(
    '/analyses/:id/evaluate',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant d’analyse invalide.' });
        return;
      }

      const parsed = validateForecastEvaluationBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const existing = await store.getAnalysisById(id);
        if (!existing) {
          res.status(404).json({ error: 'Analyse introuvable.' });
          return;
        }

        if (existing.forecastEvaluation.evaluationStatus === 'Évalué') {
          res.status(409).json({
            error:
              'Cette évaluation ex-post est déjà finalisée et verrouillée afin de préserver l’intégrité de l’historique.',
            code: 'EVALUATION_ALREADY_FINALIZED',
          });
          return;
        }

        const targetTimeMs = Date.parse(existing.forecastEvaluation.horizonTargetDate);
        if (Number.isFinite(targetTimeMs) && Date.now() < targetTimeMs) {
          res.status(409).json({
            error: `L’horizon cible (${existing.forecastEvaluation.horizonTargetDate}) n’est pas encore échu : une analyse anticipée ne peut pas être finalisée comme résultat ex-post.`,
            code: 'HORIZON_NOT_REACHED',
          });
          return;
        }

        const buildUpdatedScenarioQuality = (
          observedReturnPercent: number,
          verifiedSourceLabel?: string
        ) => {
          const base = existing.forecastEvaluation.scenarioQuality;
          const autoRelevance =
            parsed.data.scenarioRelevance ??
            (Math.abs(observedReturnPercent) < 0.25 ? 'Partiel' : 'Pertinent');
          return {
            hypothesis:
              base?.hypothesis ??
              existing.forecastEvaluation.scenario ??
              'Suivi ex-post de la trajectoire observée.',
            ...((base?.interval ?? existing.interval)
              ? { interval: base?.interval ?? existing.interval }
              : {}),
            validationConditions:
              base?.validationConditions ?? existing.forecastEvaluation.invalidationConditions ?? [],
            observationHorizon: base?.observationHorizon ?? existing.horizon,
            observedOutcome:
              parsed.data.observedOutcome ??
              `Écart observé de ${observedReturnPercent >= 0 ? '+' : ''}${observedReturnPercent}% (${verifiedSourceLabel ?? 'suivi'}).`,
            ...(base?.indicatorConsistencyNote
              ? { indicatorConsistencyNote: base.indicatorConsistencyNote }
              : {}),
            ...(base?.dataQualityNote ? { dataQualityNote: base.dataQualityNote } : {}),
            ...(parsed.data.indicatorCoherenceRating
              ? { indicatorCoherenceRating: parsed.data.indicatorCoherenceRating }
              : {}),
            ...(parsed.data.dataQualityRating
              ? { dataQualityRating: parsed.data.dataQualityRating }
              : {}),
            scenarioRelevance: autoRelevance,
            ...(parsed.data.analysisErrors ? { analysisErrors: parsed.data.analysisErrors } : {}),
          };
        };

        if (existing.isDemoPrice) {
          if (parsed.data.observedPrice === undefined) {
            res.status(400).json({
              error:
                'Pour une analyse démo, fournissez une valeur de suivi explicite (elle restera marquée Non applicable Démo).',
              code: 'VALIDATION_ERROR',
            });
            return;
          }
          const observedReturnPercent =
            existing.referencePrice > 0
              ? Number(
                  (
                    ((parsed.data.observedPrice - existing.referencePrice) /
                      existing.referencePrice) *
                    100
                  ).toFixed(2)
                )
              : 0;
          const updated = await store.updateForecastEvaluation(id, {
            ...existing.forecastEvaluation,
            evaluationStatus: 'Non applicable (Démo)',
            evaluationSource: 'manual_demo_note',
            evaluatedAt: new Date().toISOString(),
            observedPrice: parsed.data.observedPrice,
            observedReturnPercent,
            evaluationNote:
              parsed.data.evaluationNote ??
              'Observation de suivi enregistrée sur base de cours de démonstration (jamais comptabilisée comme évaluation réelle).',
            scenarioQuality: buildUpdatedScenarioQuality(observedReturnPercent, 'Démo'),
          });
          res.json({ record: updated });
          return;
        }

        // Analyse sur base de cours réel / importé : vérification obligatoire auprès d'une source non-démo
        const settings = await store.getSettings();
        let liveAsset: MarketAsset | null = datasetStore.getAsset(existing.symbol);
        if (!liveAsset) {
          liveAsset = await defaultFrankfurterAdapter
            .getAssetBySymbol(existing.symbol, Math.max(300, settings.cacheTtlSeconds))
            .catch(() => null);
        }
        if (!liveAsset) {
          liveAsset = await defaultFredAdapter.getAssetBySymbol(existing.symbol).catch(() => null);
        }
        if (!liveAsset) {
          const liveMarket = resolveMarketProvider('live');
          try {
            liveAsset = await liveMarket.getAssetBySymbol(
              existing.symbol,
              settings.cacheTtlSeconds
            );
          } catch (marketErr) {
            const mapped = mapUpstreamErrorStatus(marketErr, 'LIVE_PRICE_VERIFICATION_REQUIRED');
            res.status(mapped.status === 502 ? 503 : mapped.status).json({
              error: `Vérification du cours réel impossible pour finaliser l’évaluation (${mapped.message}).`,
              code: 'LIVE_PRICE_VERIFICATION_REQUIRED',
            });
            return;
          }
        }

        if (!liveAsset || liveAsset.isDemo) {
          res.status(503).json({
            error: `Aucun cours réel vérifiable disponible pour ${existing.symbol}. La saisie manuelle n’est pas acceptée comme vérité de marché.`,
            code: 'LIVE_PRICE_VERIFICATION_REQUIRED',
          });
          return;
        }

        if (liveAsset.currency.toUpperCase() !== existing.currency.toUpperCase()) {
          res.status(409).json({
            error: `Incohérence de devise lors de l’évaluation : référence en ${existing.currency}, cotation live en ${liveAsset.currency}.`,
            code: 'CURRENCY_MISMATCH',
          });
          return;
        }

        const verifiedPrice = liveAsset.price;
        const observedReturnPercent =
          existing.referencePrice > 0
            ? Number(
                (((verifiedPrice - existing.referencePrice) / existing.referencePrice) * 100).toFixed(
                  2
                )
              )
            : 0;

        const updated = await store.updateForecastEvaluation(id, {
          ...existing.forecastEvaluation,
          evaluationStatus: 'Évalué',
          evaluationSource: 'live_market_verified',
          evaluatedAt: new Date().toISOString(),
          observedPrice: verifiedPrice,
          observedReturnPercent,
          evaluationNote:
            parsed.data.evaluationNote ??
            `Évaluation ex-post vérifiée via ${liveAsset.dataSourceLabel} (${verifiedPrice} ${liveAsset.currency}).`,
          scenarioQuality: buildUpdatedScenarioQuality(
            observedReturnPercent,
            liveAsset.dataSourceLabel
          ),
        });
        res.json({ record: updated });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Erreur lors de la mise à jour de l’évaluation.' });
      }
    }
  );

  router.delete('/analyses/:id', requireAuth, limiters.mutation.middleware, async (req, res) => {
    const id = String(req.params.id ?? '').trim();
    if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Identifiant d’analyse invalide.' });
      return;
    }
    try {
      const deleted = await store.deleteAnalysis(id);
      if (!deleted) {
        res.status(404).json({ error: 'Analyse introuvable.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Erreur lors de la suppression.' });
    }
  });

  // Comparaison « Greens vs TradingView » (zéro scraping, multi-indicateurs + CSV)
  router.get('/comparisons/tradingview', requireAuth, async (req, res) => {
    try {
      const { limit, offset } = validatePaginationQuery(req.query as Record<string, unknown>);
      const all = await store.listTradingViewComparisons();
      const paged = all.slice(offset, offset + limit);
      res.json({
        comparisons: paged,
        total: all.length,
        limit,
        offset,
        hasMore: offset + limit < all.length,
      });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de charger les comparaisons TradingView.' });
    }
  });

  router.post(
    '/comparisons/tradingview',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const parsed = validateTradingViewComparisonBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }
      try {
        const settings = await store.getSettings();
        const activeAsset = await resolveAssetBySymbol(
          parsed.data.symbol,
          settings.marketProviderMode,
          settings.cacheTtlSeconds
        );
        const greensIndicators =
          parsed.data.greensIndicators ??
          (activeAsset ? computeTechnicalIndicatorsForAsset(activeAsset) : undefined);

        const evaluated = evaluateTradingViewComparison({
          ...parsed.data,
          ...(activeAsset?.interval && !parsed.data.greensInterval
            ? { greensInterval: activeAsset.interval }
            : {}),
          ...(greensIndicators ? { greensIndicators } : {}),
        });
        const saved = await store.addTradingViewComparison(evaluated);
        res.json({ record: saved });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Impossible d’enregistrer la comparaison TradingView.' });
      }
    }
  );

  router.post(
    '/comparisons/tradingview/from-csv',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const parsed = validateImportCsvBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }

      const tvCsv = parseTradingViewOhlcvCsv(parsed.data.csvText, {
        symbol: parsed.data.symbol,
        name: parsed.data.name,
        exchange: parsed.data.exchange ?? 'TradingView Export',
        currency: parsed.data.currency,
        interval: parsed.data.interval,
        timezone: parsed.data.timezone,
        sourceLabel: 'Export CSV TradingView',
        fileName: parsed.data.fileName,
      });

      if (!tvCsv.ok) {
        res.status(400).json({
          error: tvCsv.error,
          details: tvCsv.details,
          code: 'INVALID_CSV',
        });
        return;
      }

      try {
        const settings = await store.getSettings();
        const activeAsset = await resolveAssetBySymbol(
          tvCsv.dataset.symbol,
          settings.marketProviderMode,
          settings.cacheTtlSeconds
        );

        const tvComputed = computeTechnicalIndicatorsForAsset(tvCsv.asset);
        const tvCsvCols = tvCsv.dataset.latestTvIndicators;
        const mergedTvIndicators = {
          sma20: tvCsvCols?.sma20 ?? tvComputed.sma20 ?? undefined,
          sma50: tvCsvCols?.sma50 ?? tvComputed.sma50 ?? undefined,
          sma200: tvCsvCols?.sma200 ?? tvComputed.sma200 ?? undefined,
          rsi14: tvCsvCols?.rsi14 ?? tvComputed.rsi14 ?? undefined,
          macdLine: tvCsvCols?.macdLine ?? tvComputed.macd?.line ?? undefined,
          macdSignal: tvCsvCols?.macdSignal ?? tvComputed.macd?.signal ?? undefined,
          macdHistogram: tvCsvCols?.macdHistogram ?? tvComputed.macd?.histogram ?? undefined,
          volatilityPct:
            tvCsvCols?.volatilityPct ?? tvComputed.volatilityAnnualizedPercent ?? undefined,
        };

        const greensIndicators = activeAsset
          ? computeTechnicalIndicatorsForAsset(activeAsset)
          : undefined;

        const bodyObj = (req.body && typeof req.body === 'object'
          ? req.body
          : {}) as Record<string, unknown>;

        const input: TradingViewComparisonInput = {
          symbol: tvCsv.dataset.symbol,
          exchange: parsed.data.exchange ?? activeAsset?.exchange ?? tvCsv.dataset.exchange,
          currency: parsed.data.currency ?? tvCsv.dataset.currency,
          interval: tvCsv.dataset.interval,
          periodLabel: `${tvCsv.dataset.periodStart.slice(0, 10)} → ${tvCsv.dataset.periodEnd.slice(0, 10)} (${tvCsv.dataset.barCount} bougies)`,
          priceType: 'end_of_day_close',
          sessionDate: tvCsv.dataset.periodEnd.slice(0, 10),
          tradingViewPrice: tvCsv.asset.price,
          tradingViewObservedAt: tvCsv.dataset.periodEnd,
          tradingViewStatus:
            tvCsv.dataset.interval === '1D' || tvCsv.dataset.interval === '1W'
              ? 'end_of_day'
              : 'delayed',
          tradingViewIndicators: mergedTvIndicators,
          ...(activeAsset ? { greensSymbol: activeAsset.symbol } : {}),
          greensPrice: activeAsset ? activeAsset.price : 0,
          greensProvider: activeAsset
            ? activeAsset.dataSourceLabel
            : 'Aucun flux GREENS actif pour ce symbole',
          greensTimestamp: activeAsset
            ? activeAsset.sourceTimestamp ?? activeAsset.lastUpdated
            : new Date().toISOString(),
          greensFreshnessStatus: activeAsset
            ? activeAsset.freshnessStatus ?? (activeAsset.isDemo ? 'DEMO' : 'END_OF_DAY')
            : 'UNAVAILABLE',
          greensCurrency: activeAsset ? activeAsset.currency : tvCsv.dataset.currency,
          greensDataType: activeAsset?.dataType,
          greensInterval: activeAsset?.interval ?? (activeAsset ? '1D' : undefined),
          tvPeriodStart: tvCsv.dataset.periodStart,
          tvPeriodEnd: tvCsv.dataset.periodEnd,
          ...(greensIndicators?.periodStart ? { greensPeriodStart: greensIndicators.periodStart } : {}),
          ...(greensIndicators?.periodEnd ? { greensPeriodEnd: greensIndicators.periodEnd } : {}),
          greensIndicators,
          ...(typeof bodyObj.notes === 'string' && bodyObj.notes.trim()
            ? { notes: bodyObj.notes.trim().slice(0, 500) }
            : {}),
        };

        const evaluated = evaluateTradingViewComparison(input);
        const saved = await store.addTradingViewComparison(evaluated);
        res.json({
          record: saved,
          tvIndicators: tvComputed,
          tvDataset: tvCsv.dataset,
        });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Impossible de comparer le CSV TradingView.' });
      }
    }
  );

  router.delete(
    '/comparisons/tradingview/:id',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant de comparaison invalide.' });
        return;
      }
      try {
        const deleted = await store.deleteTradingViewComparison(id);
        if (!deleted) {
          res.status(404).json({ error: 'Comparaison introuvable.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        if (err instanceof PersistenceError) {
          res.status(500).json({ error: err.message, code: err.code });
          return;
        }
        res.status(500).json({ error: 'Erreur lors de la suppression de la comparaison.' });
      }
    }
  );

  // Simulateur de portefeuille virtuel (isolation démo/live, sans repli démo en mode live)
  router.get('/portfolio', requireAuth, async (req, res) => {
    try {
      const { limit, offset } = validatePaginationQuery(req.query as Record<string, unknown>);
      const settings = await store.getSettings();
      const marketMode = settings.marketProviderMode;
      const activeMarket = resolveMarketProvider(marketMode);
      const importedAssets = datasetStore.listAssets();

      let assets: MarketAsset[] = [];
      if (marketMode === 'demo') {
        const demoAssets = await activeMarket.getAllAssets(settings.cacheTtlSeconds);
        assets = dedupeAssetsBySymbol([importedAssets, demoAssets]);
      } else {
        const [fxRes, alphaAssets, fredRes] = await Promise.all([
          defaultFrankfurterAdapter.fetchFxAssets(Math.max(300, settings.cacheTtlSeconds)),
          hasCustomMarketResolver || getLiveMarketProvider().getStatus().configured
            ? activeMarket.getAllAssets(settings.cacheTtlSeconds).catch(() => [] as MarketAsset[])
            : Promise.resolve([] as MarketAsset[]),
          defaultFredAdapter.fetchAssets().catch(() => ({ assets: [] as MarketAsset[] })),
        ]);
        assets = dedupeAssetsBySymbol([importedAssets, alphaAssets, fredRes.assets, fxRes.assets]);
      }

      const fullState = await store.getPortfolioState(assets, marketMode);
      res.json({
        ...fullState,
        transactions: fullState.transactions.slice(offset, offset + limit),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Impossible de charger le portefeuille virtuel.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/portfolio/order', requireAuth, limiters.mutation.middleware, async (req, res) => {
    const parsed = validateOrderBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }

    try {
      const settings = await store.getSettings();
      const marketMode = settings.marketProviderMode;
      const activeMarket = resolveMarketProvider(marketMode);

      let asset = datasetStore.getAsset(parsed.data.symbol);
      let allAssets: MarketAsset[] = datasetStore.listAssets();

      if (!asset && marketMode === 'live') {
        asset = await defaultFrankfurterAdapter
          .getAssetBySymbol(parsed.data.symbol, Math.max(300, settings.cacheTtlSeconds))
          .catch(() => null);
      }
      if (!asset && marketMode === 'live') {
        asset = await defaultFredAdapter.getAssetBySymbol(parsed.data.symbol).catch(() => null);
      }

      if (!asset) {
        try {
          const marketAssets = await activeMarket.getAllAssets(settings.cacheTtlSeconds);
          allAssets = dedupeAssetsBySymbol([allAssets, marketAssets]);
          asset =
            marketAssets.find(
              (a) => a.symbol.toUpperCase() === parsed.data.symbol.toUpperCase()
            ) ?? null;
        } catch (marketErr: unknown) {
          const mapped = mapUpstreamErrorStatus(marketErr, 'MARKET_PROVIDER_ERROR');
          res.status(mapped.status).json({
            error: `${mapped.message} (Aucune substitution par les prix de démonstration n’est effectuée.)`,
            code: mapped.code,
          });
          return;
        }
      }

      if (!asset) {
        res.status(404).json({
          error:
            marketMode === 'live'
              ? `Actif « ${parsed.data.symbol} » indisponible sur le fournisseur de marché actuel. Aucune substitution par les prix de démonstration.`
              : 'Actif introuvable pour le simulateur virtuel.',
          code: 'ASSET_NOT_FOUND',
        });
        return;
      }

      const result = await store.executeVirtualOrder(
        asset,
        parsed.data.side,
        parsed.data.quantity,
        marketMode
      );
      if ('error' in result) {
        res.status(400).json({ error: result.error, code: 'PORTFOLIO_ORDER_REJECTED' });
        return;
      }

      res.json(await store.getPortfolioState(allAssets, marketMode));
    } catch (err: unknown) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Erreur lors de la simulation d’ordre.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/portfolio/reset', requireAuth, limiters.mutation.middleware, async (req, res) => {
    try {
      const seed = Boolean((req.body as Record<string, unknown> | undefined)?.seedDefaults);
      const settings = await store.getSettings();
      const marketMode = settings.marketProviderMode;
      const activeMarket = resolveMarketProvider(marketMode);

      let allAssets: MarketAsset[] = datasetStore.listAssets();
      if (marketMode === 'live' && seed) {
        const fredRes = await defaultFredAdapter.fetchAssets().catch(() => ({ assets: [] as MarketAsset[] }));
        allAssets = dedupeAssetsBySymbol([allAssets, fredRes.assets]);
      }
      if (marketMode === 'demo' || (seed && !allAssets.some((a) => a.symbol === 'SP500'))) {
        try {
          const marketAssets = await activeMarket.getAllAssets(settings.cacheTtlSeconds);
          allAssets = dedupeAssetsBySymbol([allAssets, marketAssets]);
        } catch (marketErr: unknown) {
          if (seed) {
            const mapped = mapUpstreamErrorStatus(marketErr, 'MARKET_PROVIDER_ERROR');
            res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
            return;
          }
        }
      }

      await store.resetPortfolio(seed, allAssets, marketMode);
      res.json(await store.getPortfolioState(allAssets, marketMode));
    } catch (err: unknown) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Impossible de réinitialiser le portefeuille.';
      res.status(500).json({ error: message });
    }
  });

  // Paramètres & diagnostics fournisseurs (protégé par authentification)
  router.get('/settings', requireAuth, async (req, res) => {
    try {
      const settings = await store.getSettings();
      const marketProvider = resolveMarketProvider(settings.marketProviderMode);
      const marketLiveStatus = getLiveMarketProvider().getStatus();
      const newsLiveStatus = getLiveNewsProvider().getStatus();
      const fxStatus = currencyConverter.getStatus();
      const storageInfo = store.getStorageInfo();
      const dbConn =
        storageInfo.backend === 'postgresql_supabase'
          ? await store.verifyConnection()
          : { ok: true, latencyMs: 0 };

      const aiGovernance = aiManager.getGovernanceSnapshot(settings);
      const greensTel = aiGovernance.providers.find((p) => p.id === 'greens_ia');
      const geminiTel = aiGovernance.providers.find((p) => p.id === 'gemini');
      const importedCount = datasetStore.listDatasets().length;

      const providerStatuses: ProviderStatusItem[] = [
        {
          id: 'greens_ia',
          label: 'Agent 1 : GREENS IA (Moteur Quantitatif & Validation)',
          envVarName: 'LOCAL_ENGINE',
          configured: true,
          activeMode: greensTel?.statusLabel ?? 'Moteur autonome actif (0 FCFA)',
          description:
            'Calcule localement les indicateurs (SMA, EMA, RSI, MACD, Bollinger, ATR), construit le dossier JSON en 12 sections, confronte Gemini et rédige la synthèse finale.',
        },
        {
          id: 'gemini',
          label: 'Agent 2 : Google Gemini (Analyste Partenaire)',
          envVarName: 'MY_GEMINI_API_KEY / GEMINI_API_KEY',
          configured: aiManager.gemini.isConfigured(),
          activeMode: geminiTel?.statusLabel ?? 'Non configuré',
          description: `Seconde opinion LLM côté serveur via ${getGeminiModel()} sous budget strict ${aiGovernance.budgetFcfa} FCFA.`,
        },
        {
          id: 'market',
          label: 'Flux Marchés (BCE FX + Import CSV OHLCV + Alpha Vantage)',
          envVarName: 'MARKET_DATA_API_KEY',
          configured: true,
          activeMode:
            settings.marketProviderMode === 'live'
              ? `Mode Réel actif · BCE FX + ${importedCount} série(s) CSV${marketLiveStatus.configured ? ' + Alpha Vantage EOD' : ''}`
              : 'Mode Démo statique',
          description: marketLiveStatus.configured
            ? marketLiveStatus.message
            : `Frankfurter BCE FX (0 FCFA) et import CSV TradingView (${importedCount} série(s) chargée(s)) actifs sans clé. ${marketLiveStatus.message}`,
        },
        {
          id: 'news',
          label: 'Fournisseur d’actualités financières (10 RSS publics + GNews)',
          envVarName: 'NEWS_API_KEY',
          configured: true,
          activeMode:
            settings.newsProviderMode === 'live'
              ? newsLiveStatus.configured
                ? '10 flux RSS publics + GNews (différé 12h)'
                : '10 flux RSS publics actifs (0 FCFA, sans clé)'
              : 'Mode Démo statique',
          description: newsLiveStatus.configured
            ? `10 flux RSS/RDF financiers vérifiés complétés par GNews (${newsLiveStatus.message}).`
            : '10 flux RSS/RDF financiers publics (HTTP 200) actifs sans clé API, avec déduplication et classification en 16 catégories. GNews optionnel via NEWS_API_KEY.',
        },
        {
          id: 'fx',
          label: 'Fournisseur de taux de change (BCE + Open ER-API)',
          envVarName: 'FX_API_KEY',
          configured: true,
          activeMode:
            fxStatus.activeMode === 'live'
              ? 'Flux FX réel (ExchangeRate-API / BCE / Open ER-API)'
              : 'Frankfurter BCE + Open ExchangeRate-API (0 FCFA sans clé)',
          description: `Devises mondiales via Frankfurter BCE et devises africaines (NGN, KES, GHS, EGP, MAD, XOF) via Open ExchangeRate-API. ${fxStatus.message}`,
        },
        {
          id: 'storage',
          label: 'Couche de persistance',
          envVarName: 'DATABASE_URL',
          configured: storageInfo.backend === 'postgresql_supabase' && dbConn.ok,
          activeMode:
            storageInfo.backend === 'postgresql_supabase'
              ? dbConn.ok
                ? `PostgreSQL connecté (${dbConn.latencyMs} ms)`
                : 'PostgreSQL en échec de connexion'
              : 'JSON local (développement)',
          description:
            storageInfo.backend === 'postgresql_supabase' && !dbConn.ok
              ? `${storageInfo.locationLabel} — Erreur : ${dbConn.error ?? 'connexion impossible'}`
              : storageInfo.locationLabel,
        },
      ];

      const payload: SettingsPayload = {
        settings,
        providerStatuses,
        exchangeCoverages: marketProvider.getExchangeCoverages(),
        rateLimit: getRateLimitStatus(req, limiters.ai),
        aiGovernance,
        marketQuotas: defaultMarketQuotaGuard.getSnapshot(),
      };

      res.json(payload);
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Impossible de charger les paramètres serveur.' });
    }
  });

  router.patch('/settings', requireAuth, limiters.mutation.middleware, async (req, res) => {
    const parsed = validateSettingsPatch(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }

    try {
      const updated = await store.updateSettings(parsed.data);
      res.json({ settings: updated });
    } catch (err) {
      if (err instanceof PersistenceError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Erreur lors de l’enregistrement des paramètres.' });
    }
  });

  // ============================================================================
  // MACROÉCONOMIE, FONDAMENTAUX & FICHE ENTREPRISE / ACTIF COMPLÈTE
  // ============================================================================
  router.get('/markets/macro', limiters.market.middleware, async (_req, res) => {
    try {
      const fxRes = await defaultFrankfurterAdapter
        .fetchFxAssets(300)
        .catch(() => ({ assets: [] as MarketAsset[] }));
      const snapshot = await fundamentalService.getMacroSnapshot(fxRes.assets);
      res.json(snapshot);
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'MACRO_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/markets/assets/:symbol/sheet', limiters.market.middleware, async (req, res) => {
    const symbol = String(req.params.symbol ?? '').trim().toUpperCase();
    if (!symbol || !/^[A-Z0-9._\-]{1,20}$/.test(symbol)) {
      res.status(400).json({ error: 'Symbole d’actif invalide.' });
      return;
    }
    try {
      const settings = await store.getSettings();
      const [directory, fundamentals, newsFeed, authStatus] = await Promise.all([
        buildGlobalMarketsDirectory(settings.marketProviderMode, settings.cacheTtlSeconds, {
          datasetStore,
        }),
        fundamentalService.getFundamentals(symbol),
        fetchEffectiveNews('ALL', settings).catch(() => null),
        authService.getAuthStatus(extractBearerToken(req)).catch(() => ({ authenticated: false })),
      ]);

      const instrument = directory.instruments.find((i) => i.symbol.toUpperCase() === symbol);
      const asset =
        instrument?.asset ??
        (await resolveAssetBySymbol(symbol, settings.marketProviderMode, settings.cacheTtlSeconds));
      const macro = await fundamentalService.getMacroSnapshot(directory.liveFxAssets);
      const benchmarkAsset =
        directory.instruments.find((i) => i.symbol.toUpperCase() === 'SPY')?.asset ??
        directory.liveFxAssets.find((a) => a.symbol.toUpperCase() === 'EURUSD') ??
        null;

      const baseSym = symbol.split('.')[0].toLowerCase();
      const linkedNews = (newsFeed?.articles ?? [])
        .filter((a) => {
          if (a.primarySymbol?.toUpperCase() === symbol) return true;
          if (a.relatedSymbols.some((s) => s.toUpperCase() === symbol)) return true;
          const hay = `${a.title} ${a.summary} ${a.companyName ?? ''}`.toLowerCase();
          return baseSym.length >= 3 && hay.includes(baseSym);
        })
        .slice(0, 12);

      const relatedAlerts = surveillanceService.listAlerts({ symbol, limit: 15 });

      const pastAnalyses = authStatus.authenticated
        ? (await store.listAnalyses())
            .filter((r) => r.symbol.toUpperCase() === symbol)
            .slice(0, 10)
            .map((r) => ({
              id: r.id,
              createdAt: r.createdAt,
              horizon: r.horizon,
              stance: r.collaborativeReport?.finalReport?.stance ?? r.greensIa.stance ?? 'Neutre',
              confidenceScore:
                r.collaborativeReport?.finalReport?.confidenceScore ??
                r.greensIa.confidenceScore ??
                50,
              executionStatus: r.executionStatus ?? r.collaborativeReport?.executionStatus,
            }))
        : [];

      const sheet = buildCompanyAnalysisSheet({
        symbol,
        asset: asset ?? null,
        instrument,
        fundamentals,
        macro,
        linkedNews,
        relatedAlerts,
        pastAnalyses,
        benchmarkAsset,
      });

      res.json(sheet);
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'ASSET_SHEET_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // ============================================================================
  // SURVEILLANCE AUTONOME & CENTRE D'ALERTES
  // ============================================================================
  router.get('/surveillance/status', (_req, res) => {
    res.json(surveillanceService.getStatus());
  });

  router.post(
    '/surveillance/run-now',
    requireAuth,
    limiters.mutation.middleware,
    async (_req, res) => {
      try {
        const result = await surveillanceService.runCycleNow();
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? redactSensitiveText(err.message) : 'Échec du cycle de surveillance.';
        res.status(500).json({ error: message });
      }
    }
  );

  const handleSurveillanceConfigUpdate = (req: import('express').Request, res: import('express').Response) => {
    const parsed = validateSurveillanceConfigPatch(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }
    const config = surveillanceService.updateConfig(parsed.data as Partial<SurveillanceConfig>);
    res.json({ config, status: surveillanceService.getStatus() });
  };

  router.put(
    '/surveillance/config',
    requireAuth,
    limiters.mutation.middleware,
    handleSurveillanceConfigUpdate
  );
  router.patch(
    '/surveillance/config',
    requireAuth,
    limiters.mutation.middleware,
    handleSurveillanceConfigUpdate
  );

  router.get('/alerts', (req, res) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as AlertStatus | 'all') : 'all';
    const severity =
      typeof req.query.severity === 'string' ? (req.query.severity as AlertSeverity | 'all') : 'all';
    const type = typeof req.query.type === 'string' ? (req.query.type as AlertType | 'all') : 'all';
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : undefined;
    const limit = Number(req.query.limit) || 100;
    const alerts = surveillanceService.listAlerts({ status, severity, type, symbol, limit });
    res.json({
      alerts,
      newAlertsCount: surveillanceService.getStatus().newAlertsCount,
      total: alerts.length,
    });
  });

  router.patch('/alerts/:id', requireAuth, limiters.mutation.middleware, (req, res) => {
    const id = String(req.params.id ?? '').trim();
    if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Identifiant d’alerte invalide.' });
      return;
    }
    const parsed = validateAlertStatusPatch(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
      return;
    }
    const updated = surveillanceService.updateAlertStatus(id, parsed.data.status);
    if (!updated) {
      res.status(404).json({ error: 'Alerte introuvable.' });
      return;
    }
    res.json({ alert: updated });
  });

  router.post('/alerts/resolve-all', requireAuth, limiters.mutation.middleware, (_req, res) => {
    const resolvedCount = surveillanceService.resolveAllAlerts();
    res.json({ ok: true, resolvedCount });
  });

  // ============================================================================
  // ANALYTIQUE AVANCÉE (RISQUE/RENDEMENT, SECTEURS, DEVISES, CALENDRIER, BACKTEST)
  // ============================================================================
  router.get('/analytics/risk-return', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const [dir, newsFeed] = await Promise.all([
        buildGlobalMarketsDirectory(settings.marketProviderMode, settings.cacheTtlSeconds, {
          datasetStore,
        }),
        fetchEffectiveNews('ALL', settings).catch(() => null),
      ]);
      const benchmark =
        dir.instruments.find((i) => i.symbol.toUpperCase() === 'SPY')?.asset ??
        dir.liveFxAssets.find((a) => a.symbol.toUpperCase() === 'EURUSD') ??
        null;
      const rows = buildRiskReturnComparisonTable(dir.instruments, benchmark, newsFeed?.articles ?? []);
      res.json({ generatedAt: new Date().toISOString(), rows });
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'ANALYTICS_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/analytics/sectors', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const dir = await buildGlobalMarketsDirectory(
        settings.marketProviderMode,
        settings.cacheTtlSeconds,
        { datasetStore }
      );
      const benchmark =
        dir.instruments.find((i) => i.symbol.toUpperCase() === 'SPY')?.asset ??
        dir.liveFxAssets.find((a) => a.symbol.toUpperCase() === 'EURUSD') ??
        null;
      const sectors = buildSectorAnalysis(dir.instruments, benchmark);
      res.json({ generatedAt: new Date().toISOString(), sectors });
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'ANALYTICS_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/analytics/currencies', limiters.market.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const dir = await buildGlobalMarketsDirectory(
        settings.marketProviderMode,
        settings.cacheTtlSeconds,
        { datasetStore }
      );
      const currencies = buildCurrencyAnalysis(dir.liveFxAssets);
      res.json({ generatedAt: new Date().toISOString(), currencies });
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'ANALYTICS_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.get('/analytics/calendar', limiters.news.middleware, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const newsFeed = await fetchEffectiveNews('ALL', settings).catch(() => null);
      const manualEvents = surveillanceService.listManualCalendarEvents();
      const events = buildFinancialCalendar(newsFeed?.articles ?? [], manualEvents);
      res.json({
        generatedAt: new Date().toISOString(),
        events,
        note: 'Événements issus uniquement des dépêches RSS publiques datées et de vos saisies manuelles. Aucune date future n’est inventée.',
      });
    } catch (err) {
      const mapped = mapUpstreamErrorStatus(err, 'CALENDAR_ERROR');
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  router.post(
    '/analytics/calendar',
    requireAuth,
    limiters.mutation.middleware,
    (req, res) => {
      const parsed = validateManualCalendarEventBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }
      const event = surveillanceService.addManualCalendarEvent(parsed.data);
      res.status(201).json({ event });
    }
  );

  router.delete(
    '/analytics/calendar/:id',
    requireAuth,
    limiters.mutation.middleware,
    (req, res) => {
      const id = String(req.params.id ?? '').trim();
      if (!id || !/^[a-zA-Z0-9\-_]{3,64}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant invalide.' });
        return;
      }
      const deleted = surveillanceService.deleteManualCalendarEvent(id);
      if (!deleted) {
        res.status(404).json({ error: 'Événement manuel introuvable.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.get('/portfolio/analytics', requireAuth, async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const dir = await buildGlobalMarketsDirectory(
        settings.marketProviderMode,
        settings.cacheTtlSeconds,
        { datasetStore }
      );
      const assets = dir.instruments
        .filter((i) => Boolean(i.asset))
        .map((i) => i.asset as MarketAsset);
      const portfolio = await store.getPortfolioState(assets, settings.marketProviderMode);
      const benchmark =
        assets.find((a) => a.symbol.toUpperCase() === 'SPY') ??
        assets.find((a) => a.symbol.toUpperCase() === 'EURUSD') ??
        null;
      const report = computePortfolioAnalytics(portfolio, assets, benchmark);
      res.json(report);
    } catch (err) {
      const message =
        err instanceof Error
          ? redactSensitiveText(err.message)
          : 'Impossible de calculer l’analytique de portefeuille.';
      res.status(500).json({ error: message });
    }
  });

  router.post(
    '/analytics/backtest',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const parsed = validateBacktestBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }
      try {
        const settings = await store.getSettings();
        const asset = await resolveAssetBySymbol(
          parsed.data.symbol,
          settings.marketProviderMode,
          settings.cacheTtlSeconds
        );
        if (!asset) {
          res.status(404).json({
            error: `Actif « ${parsed.data.symbol} » introuvable ou sans série historique disponible.`,
            code: 'ASSET_NOT_FOUND',
          });
          return;
        }
        const run = runBacktest(asset, parsed.data);
        if (!run.ok) {
          res.status(422).json({ error: run.error, code: 'INSUFFICIENT_HISTORY' });
          return;
        }
        res.json(run.result);
      } catch (err) {
        const message =
          err instanceof Error
            ? redactSensitiveText(err.message)
            : 'Erreur lors de l’exécution du backtest.';
        res.status(500).json({ error: message });
      }
    }
  );

  router.post(
    '/analytics/backtest/compare',
    requireAuth,
    limiters.mutation.middleware,
    async (req, res) => {
      const parsed = validateBacktestBody({ ...(req.body ?? {}), strategy: 'sma_crossover' });
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: 'VALIDATION_ERROR' });
        return;
      }
      try {
        const settings = await store.getSettings();
        const asset = await resolveAssetBySymbol(
          parsed.data.symbol,
          settings.marketProviderMode,
          settings.cacheTtlSeconds
        );
        if (!asset) {
          res.status(404).json({
            error: `Actif « ${parsed.data.symbol} » introuvable ou sans série historique disponible.`,
            code: 'ASSET_NOT_FOUND',
          });
          return;
        }
        const { strategy: _ignored, ...base } = parsed.data;
        const comparison = compareBacktestStrategies(asset, base);
        if (comparison.results.length === 0) {
          res.status(422).json({ error: comparison.errors.map((e) => e.error).join(' | '), code: 'INSUFFICIENT_HISTORY' });
          return;
        }
        res.json({ symbol: asset.symbol, dataSource: asset.dataSourceLabel, isDemo: asset.isDemo, ...comparison });
      } catch (err) {
        const message = err instanceof Error ? redactSensitiveText(err.message) : 'Erreur de comparaison.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Évaluation chronologique hors échantillon de la posture GREENS IA (walk-forward)
  router.post('/ai/walk-forward', requireAuth, limiters.mutation.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    if (!/^[A-Z0-9._:-]{1,20}$/.test(symbol)) {
      res.status(400).json({ error: 'Symbole invalide (ou « ALL » pour tous les actifs réels).', code: 'VALIDATION_ERROR' });
      return;
    }
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const opts = { horizonBars: num(body.horizonBars), stepBars: num(body.stepBars), minTrainBars: num(body.minTrainBars) };
    try {
      const settings = await store.getSettings();
      let assets: MarketAsset[] = [];
      if (symbol === 'ALL') {
        const dir = await buildGlobalMarketsDirectory(settings.marketProviderMode, settings.cacheTtlSeconds, { datasetStore });
        assets = dir.instruments.map((i) => i.asset).filter((a): a is MarketAsset => Boolean(a && !a.isDemo));
      } else {
        const one = await resolveAssetBySymbol(symbol, settings.marketProviderMode, settings.cacheTtlSeconds);
        if (one) assets = [one];
      }
      if (assets.length === 0) {
        res.status(404).json({ error: `Aucun actif avec série historique pour « ${symbol} ».`, code: 'ASSET_NOT_FOUND' });
        return;
      }
      const reports: WalkForwardReport[] = [];
      const skipped: Array<{ symbol: string; reason: string }> = [];
      for (const asset of assets.slice(0, 40)) {
        const run = runWalkForwardEvaluation(asset, opts);
        if (run.ok) reports.push(run.report);
        else skipped.push({ symbol: asset.symbol, reason: run.error });
      }
      const byCategory: Record<string, { assets: number; calls: number; hits: number; accuracyPct: number | null }> = {};
      for (const r of reports) {
        const c = (byCategory[r.category] ??= { assets: 0, calls: 0, hits: 0, accuracyPct: null });
        c.assets += 1;
        c.calls += r.directionalCalls;
        c.hits += r.hits;
        c.accuracyPct = c.calls ? Number(((c.hits / c.calls) * 100).toFixed(2)) : null;
      }
      res.json({ generatedAt: new Date().toISOString(), reports, skipped, byCategory });
    } catch (err) {
      const message = err instanceof Error ? redactSensitiveText(err.message) : 'Erreur d’évaluation.';
      res.status(500).json({ error: message });
    }
  });

  // État des services, des fournisseurs et journal technique (administrateur)
  router.get('/monitoring', requireAuth, async (_req, res) => {
    const STALE_EOD_MS = 4 * 86400_000;
    const now = Date.now();
    const isStale = (iso?: string) => !iso || now - Date.parse(iso) > STALE_EOD_MS;
    const timed = async <T,>(fn: () => Promise<T>) => {
      const t0 = Date.now();
      try {
        return { ok: true as const, value: await fn(), ms: Date.now() - t0 };
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? redactSensitiveText(err.message) : 'erreur', ms: Date.now() - t0 };
      }
    };
    const [db, fred, fx, news] = await Promise.all([
      timed(() => store.verifyConnection()),
      timed(() => defaultFredAdapter.fetchAssets()),
      timed(() => defaultFrankfurterAdapter.fetchFxAssets(300)),
      timed(() => publicRssProvider.getNews({ region: 'ALL' })),
    ]);
    const providers = [
      {
        id: 'database',
        name: `Persistance (${store.getStorageInfo().backend})`,
        status: db.ok && db.value.ok ? 'ok' : 'down',
        detail: db.ok ? (db.value.ok ? `latence ${db.value.latencyMs} ms` : db.value.error) : db.error,
      },
      {
        id: 'fred',
        name: 'FRED (clôtures)',
        status: !fred.ok || fred.value.assets.length === 0 ? (fred.ok && fred.value.status === 'DISABLED' ? 'disabled' : 'down') : fred.value.assets.some((a) => isStale(a.lastUpdated) || a.isStale) ? 'stale' : 'ok',
        detail: fred.ok ? `${fred.value.assets.length} séries · ${fred.value.error ?? 'aucune erreur'}` : fred.error,
        latestDataAt: fred.ok ? fred.value.assets.map((a) => a.sessionDate).sort().at(-1) : undefined,
      },
      {
        id: 'ecb_fx',
        name: 'Frankfurter / BCE (change)',
        status: !fx.ok || fx.value.assets.length === 0 ? 'down' : fx.value.assets.some((a) => a.isStale || isStale(a.lastUpdated)) ? 'stale' : 'ok',
        detail: fx.ok ? `${fx.value.assets.length} paires · ${fx.value.error ?? fx.value.status}` : fx.error,
        latestDataAt: fx.ok ? fx.value.assets[0]?.sessionDate : undefined,
      },
      {
        id: 'rss_news',
        name: 'Actualités RSS publiques',
        status: !news.ok ? 'down' : news.value.articles.length === 0 ? 'down' : 'ok',
        detail: news.ok ? `${news.value.providerName} · ${news.value.articles.length} articles` : news.error,
        sources: news.ok ? news.value.sourcesStatus : undefined,
      },
      {
        id: 'alpha_vantage',
        name: 'Alpha Vantage (clé gratuite)',
        status: process.env.MARKET_DATA_API_KEY?.trim() ? 'configured' : 'not_configured',
        detail: process.env.MARKET_DATA_API_KEY?.trim() ? 'clé présente (connectivité non garantie)' : 'MARKET_DATA_API_KEY absente',
      },
      {
        id: 'gemini',
        name: 'Gemini (seconde opinion facultative)',
        status: process.env.GEMINI_API_KEY?.trim() ? 'configured' : 'not_configured',
        detail: process.env.GEMINI_API_KEY?.trim() ? 'clé présente : utilisez « Tester la connexion » pour vérifier le modèle' : 'GEMINI_API_KEY absente — GREENS IA fonctionne seul',
      },
    ];
    const alerts = providers
      .filter((p) => p.status === 'down' || p.status === 'stale')
      .map((p) => `${p.name} : ${p.status === 'down' ? 'indisponible' : 'données périmées'} (${p.detail ?? ''})`);
    res.json({ generatedAt: new Date().toISOString(), alerts, providers, runtime: defaultMonitoring.getSnapshot() });
  });

  // Export de sauvegarde (téléchargement, sans secrets d'authentification). La restauration se fait
  // en ligne de commande sur le serveur (npm run backup:restore) pour rester dans un contexte contrôlé.
  router.get('/admin/backup', requireAuth, async (_req, res) => {
    try {
      const backup = await createBackup(store, datasetStore);
      const check = verifyBackup(backup);
      res.setHeader('Content-Disposition', `attachment; filename="greens-backup-${backup.createdAt.slice(0, 10)}.json"`);
      res.json({ ...backup, ...(check.ok ? {} : { warning: check.error }) });
    } catch (err) {
      const message = err instanceof Error ? redactSensitiveText(err.message) : 'Export impossible.';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
