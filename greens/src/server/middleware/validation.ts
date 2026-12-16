import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type {
  AIAnalysisRequest,
  AnalysisFocus,
  AnalysisHorizon,
  AppSettings,
  AssetCategory,
  DataFreshnessStatus,
  GlobalGeographicRegion,
  MarketDataType,
  MarketRegion,
  OhlcvInterval,
  TradingViewComparisonInput,
  TradingViewCsvIndicatorColumns,
  TradingViewPriceType,
  TradingViewSourceStatus,
} from '../../shared/types.ts';
import { extractMetadataFromTradingViewFilename } from '../../shared/tradingViewFilename.ts';
import type { AppStore } from '../services/storage/appStore.ts';

const VALID_HORIZONS: AnalysisHorizon[] = ['court_terme', 'moyen_terme', 'long_terme'];
const VALID_FOCUSES: AnalysisFocus[] = ['macro', 'fondamental', 'risque', 'technique'];
const VALID_REGIONS: Array<MarketRegion | 'ALL'> = ['ALL', 'GLOBAL', 'BRVM', 'NGX', 'JSE'];
const SYMBOL_REGEX = /^[A-Z0-9.\-]{1,20}$/;
const MAX_MEMORY_BUCKETS = 2000;

export class DistributedRateLimiter {
  private readonly hitsByClient = new Map<string, number[]>();
  private readonly lastRemainingByClient = new Map<string, number>();
  private readonly bucketName: string;
  readonly windowSeconds: number;
  readonly maxRequests: number;
  private readonly message: string;
  private store?: AppStore;

  constructor(
    bucketName: string,
    windowSeconds: number,
    maxRequests: number,
    message: string,
    store?: AppStore
  ) {
    this.bucketName = bucketName;
    this.windowSeconds = windowSeconds;
    this.maxRequests = maxRequests;
    this.message = message;
    this.store = store;
  }

  bindStore(store: AppStore): void {
    this.store = store;
  }

  private getClientId(req: Request): string {
    const ip = req.ip || req.socket?.remoteAddress || 'local-client';
    const authHeader =
      typeof req.get === 'function' ? req.get('authorization') : req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const digest = crypto
        .createHash('sha256')
        .update(authHeader.slice(7))
        .digest('hex')
        .slice(0, 10);
      return `${ip}:tok-${digest}`;
    }
    return ip;
  }

  private getBucketKey(req: Request): string {
    return `${this.bucketName}:${this.getClientId(req)}`;
  }

  private pruneMemoryMaps(cutoff: number): void {
    for (const [key, timestamps] of this.hitsByClient.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.hitsByClient.delete(key);
        this.lastRemainingByClient.delete(key);
      } else {
        this.hitsByClient.set(key, active);
      }
    }
    while (this.hitsByClient.size >= MAX_MEMORY_BUCKETS) {
      const oldest = this.hitsByClient.keys().next().value;
      if (!oldest) break;
      this.hitsByClient.delete(oldest);
      this.lastRemainingByClient.delete(oldest);
    }
    while (this.lastRemainingByClient.size >= MAX_MEMORY_BUCKETS) {
      const oldest = this.lastRemainingByClient.keys().next().value;
      if (!oldest) break;
      this.lastRemainingByClient.delete(oldest);
    }
  }

  getRemaining(req: Request): number {
    const clientKey = this.getClientId(req);
    if (this.store?.getStorageInfo().backend === 'postgresql_supabase') {
      return this.lastRemainingByClient.get(clientKey) ?? this.maxRequests;
    }
    const now = Date.now();
    const cutoff = now - this.windowSeconds * 1000;
    const recent = (this.hitsByClient.get(clientKey) ?? []).filter((ts) => ts > cutoff);
    this.hitsByClient.set(clientKey, recent);
    return Math.max(0, this.maxRequests - recent.length);
  }

  middleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const clientKey = this.getClientId(req);
    const requireDistributed =
      process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_JSON_STORE !== 'true';

    if (this.store) {
      try {
        const distributed = await this.store.consumeRateLimit(
          this.getBucketKey(req),
          this.windowSeconds,
          this.maxRequests
        );
        if (distributed) {
          if (this.lastRemainingByClient.size >= MAX_MEMORY_BUCKETS) {
            this.pruneMemoryMaps(Date.now() - this.windowSeconds * 1000);
          }
          this.lastRemainingByClient.set(clientKey, distributed.remaining);
          if (!distributed.allowed) {
            res.status(429).json({
              error: this.message,
              code: 'RATE_LIMIT_EXCEEDED',
            });
            return;
          }
          next();
          return;
        }
        if (requireDistributed) {
          res.status(503).json({
            error:
              'Limitation de débit distribuée indisponible : PostgreSQL requis en production.',
            code: 'RATE_LIMITER_UNAVAILABLE',
          });
          return;
        }
      } catch {
        if (requireDistributed) {
          res.status(503).json({
            error:
              'Limitation de débit distribuée indisponible : PostgreSQL requis en production.',
            code: 'RATE_LIMITER_UNAVAILABLE',
          });
          return;
        }
      }
    } else if (requireDistributed) {
      res.status(503).json({
        error: 'Limitation de débit distribuée non initialisée en production.',
        code: 'RATE_LIMITER_UNAVAILABLE',
      });
      return;
    }

    const now = Date.now();
    const cutoff = now - this.windowSeconds * 1000;
    const recent = (this.hitsByClient.get(clientKey) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      res.status(429).json({
        error: this.message,
        code: 'RATE_LIMIT_EXCEEDED',
      });
      return;
    }

    recent.push(now);
    if (this.hitsByClient.size >= MAX_MEMORY_BUCKETS) {
      this.pruneMemoryMaps(cutoff);
    }
    this.hitsByClient.set(clientKey, recent);
    this.lastRemainingByClient.set(clientKey, Math.max(0, this.maxRequests - recent.length));
    next();
  };

  reset(): void {
    this.hitsByClient.clear();
    this.lastRemainingByClient.clear();
  }
}

export function createApiRateLimiters(store?: AppStore) {
  return {
    general: new DistributedRateLimiter(
      'general',
      60,
      120,
      'Trop de requêtes API sur une courte période. Veuillez patienter.',
      store
    ),
    auth: new DistributedRateLimiter(
      'auth',
      900,
      10,
      'Trop de tentatives d’authentification. Patientez 15 minutes avant de réessayer.',
      store
    ),
    mutation: new DistributedRateLimiter(
      'mutation',
      60,
      30,
      'Limite de modifications atteinte (30/min). Veuillez patienter.',
      store
    ),
    market: new DistributedRateLimiter(
      'market',
      60,
      60,
      'Trop de requêtes de cotations marchés. Veuillez patienter.',
      store
    ),
    news: new DistributedRateLimiter(
      'news',
      60,
      30,
      'Trop de requêtes d’actualités. Veuillez patienter.',
      store
    ),
    ai: new DistributedRateLimiter(
      'ai',
      60,
      10,
      'Limite de débit atteinte : maximum 10 analyses IA par minute. Veuillez patienter avant de relancer.',
      store
    ),
  };
}

export const generalApiRateLimiter = new DistributedRateLimiter(
  'general',
  60,
  120,
  'Trop de requêtes API sur une courte période. Veuillez patienter.'
);

export const authRateLimiter = new DistributedRateLimiter(
  'auth',
  900,
  10,
  'Trop de tentatives d’authentification. Patientez 15 minutes avant de réessayer.'
);

export const mutationRateLimiter = new DistributedRateLimiter(
  'mutation',
  60,
  30,
  'Limite de modifications atteinte (30/min). Veuillez patienter.'
);

export const aiRateLimiter = new DistributedRateLimiter(
  'ai',
  60,
  10,
  'Limite de débit atteinte : maximum 10 analyses IA par minute. Veuillez patienter avant de relancer.'
);

export const aiRateLimitMiddleware = aiRateLimiter.middleware;

export function getRateLimitStatus(req: Request, limiter: DistributedRateLimiter = aiRateLimiter) {
  return {
    aiRequestsWindowMax: limiter.maxRequests,
    aiRequestsRemaining: limiter.getRemaining(req),
    windowSeconds: limiter.windowSeconds,
  };
}

export function validatePaginationQuery(query: Record<string, unknown>): {
  limit: number;
  offset: number;
} {
  const rawLimit = Number(query?.limit);
  const rawOffset = Number(query?.offset);
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 50;
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  return { limit, offset };
}

export function validateAnalyzeBody(
  body: unknown
): { ok: true; data: AIAnalysisRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête JSON invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const symbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  if (!symbol || !/^[A-Z0-9.\-]{1,20}$/.test(symbol)) {
    return { ok: false, error: 'Symbole d’actif invalide ou manquant.' };
  }

  const horizon = VALID_HORIZONS.includes(obj.horizon as AnalysisHorizon)
    ? (obj.horizon as AnalysisHorizon)
    : 'moyen_terme';

  const focus = VALID_FOCUSES.includes(obj.focus as AnalysisFocus)
    ? (obj.focus as AnalysisFocus)
    : 'macro';

  let customQuestion: string | undefined;
  if (obj.customQuestion !== undefined && obj.customQuestion !== null) {
    if (typeof obj.customQuestion !== 'string') {
      return { ok: false, error: 'La question personnalisée doit être une chaîne de texte.' };
    }
    const trimmed = obj.customQuestion.trim();
    if (trimmed.length > 400) {
      return {
        ok: false,
        error: 'La question personnalisée ne doit pas dépasser 400 caractères.',
      };
    }
    if (trimmed.length > 0) {
      customQuestion = trimmed;
    }
  }

  const mode =
    obj.mode === 'greens_only' || obj.mode === 'full' ? obj.mode : undefined;
  const bypassCache = typeof obj.bypassCache === 'boolean' ? obj.bypassCache : undefined;
  const allowRevisionRound =
    typeof obj.allowRevisionRound === 'boolean' ? obj.allowRevisionRound : undefined;

  return {
    ok: true,
    data: {
      symbol,
      horizon,
      focus,
      customQuestion,
      ...(mode ? { mode } : {}),
      ...(bypassCache !== undefined ? { bypassCache } : {}),
      ...(allowRevisionRound !== undefined ? { allowRevisionRound } : {}),
    },
  };
}

export function validateOrderBody(
  body: unknown
):
  | { ok: true; data: { symbol: string; side: 'ACHAT' | 'VENTE'; quantity: number } }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const symbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  if (!symbol || !/^[A-Z0-9.\-]{1,20}$/.test(symbol)) {
    return { ok: false, error: 'Symbole invalide.' };
  }
  if (obj.side !== 'ACHAT' && obj.side !== 'VENTE') {
    return { ok: false, error: 'Sens de l’ordre invalide (ACHAT ou VENTE requis).' };
  }
  const quantity = Number(obj.quantity);
  if (!Number.isFinite(quantity) || quantity < 0.01 || quantity > 100000) {
    return {
      ok: false,
      error: 'Quantité invalide (doit être comprise entre 0,01 et 100 000).',
    };
  }

  return {
    ok: true,
    data: {
      symbol,
      side: obj.side,
      quantity: Number(quantity.toFixed(4)),
    },
  };
}

export function validateSettingsPatch(
  body: unknown
): { ok: true; data: Partial<AppSettings> } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Paramètres invalides.' };
  }
  const obj = body as Record<string, unknown>;
  const patch: Partial<AppSettings> = {};

  if (obj.marketProviderMode !== undefined) {
    if (obj.marketProviderMode !== 'demo' && obj.marketProviderMode !== 'live') {
      return { ok: false, error: 'Mode fournisseur marché invalide.' };
    }
    patch.marketProviderMode = obj.marketProviderMode;
  }

  if (obj.newsProviderMode !== undefined) {
    if (obj.newsProviderMode !== 'demo' && obj.newsProviderMode !== 'live') {
      return { ok: false, error: 'Mode fournisseur actualités invalide.' };
    }
    patch.newsProviderMode = obj.newsProviderMode;
  }

  if (obj.cacheTtlSeconds !== undefined) {
    const ttl = Number(obj.cacheTtlSeconds);
    if (!Number.isInteger(ttl) || ttl < 10 || ttl > 3600) {
      return { ok: false, error: 'Le TTL du cache doit être compris entre 10 et 3600 secondes.' };
    }
    patch.cacheTtlSeconds = ttl;
  }

  if (obj.defaultHorizon !== undefined) {
    if (!VALID_HORIZONS.includes(obj.defaultHorizon as AnalysisHorizon)) {
      return { ok: false, error: 'Horizon par défaut invalide.' };
    }
    patch.defaultHorizon = obj.defaultHorizon as AnalysisHorizon;
  }

  if (obj.defaultRegionFilter !== undefined) {
    if (!VALID_REGIONS.includes(obj.defaultRegionFilter as MarketRegion | 'ALL')) {
      return { ok: false, error: 'Région par défaut invalide.' };
    }
    patch.defaultRegionFilter = obj.defaultRegionFilter as MarketRegion | 'ALL';
  }

  if (obj.enableGeminiAnalysis !== undefined) {
    if (typeof obj.enableGeminiAnalysis !== 'boolean') {
      return { ok: false, error: 'enableGeminiAnalysis doit être un booléen.' };
    }
    patch.enableGeminiAnalysis = obj.enableGeminiAnalysis;
  }

  return { ok: true, data: patch };
}

const VALID_INTERVALS: OhlcvInterval[] = ['1m', '5m', '15m', '1h', '4h', '1D', '1W', '1M'];
const VALID_CATEGORIES: AssetCategory[] = ['INDICE', 'ETF', 'ACTION', 'MATIERE_PREMIERE', 'DEVISE'];
const VALID_GEO_REGIONS: GlobalGeographicRegion[] = ['NORTH_AMERICA', 'EUROPE', 'ASIA_PACIFIC', 'AFRICA'];

export function validateImportCsvBody(body: unknown):
  | {
      ok: true;
      data: {
        symbol?: string;
        name?: string;
        exchange?: string;
        exchangeCode?: string;
        country?: string;
        region?: MarketRegion;
        geographicRegion?: GlobalGeographicRegion;
        category?: AssetCategory;
        currency?: string;
        interval?: OhlcvInterval;
        timezone?: string;
        sourceLabel?: string;
        fileName?: string;
        csvText: string;
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête JSON invalide pour l’import CSV.' };
  }
  const obj = body as Record<string, unknown>;

  if (typeof obj.csvText !== 'string' || obj.csvText.trim().length < 20 || obj.csvText.length > 1_500_000) {
    return { ok: false, error: 'Le contenu CSV OHLCV est manquant, trop court ou dépasse 1,5 Mo.' };
  }

  const fileName =
    typeof obj.fileName === 'string' && obj.fileName.trim()
      ? obj.fileName.trim().slice(0, 120)
      : undefined;

  const rawSymbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  let symbol: string | undefined;
  if (rawSymbol) {
    if (!/^[A-Z0-9._:-]{1,20}$/.test(rawSymbol)) {
      return { ok: false, error: 'Symbole invalide (ex. SPY, SNTS.BRVM, AAPL).' };
    }
    symbol = rawSymbol;
  } else {
    const inferred = extractMetadataFromTradingViewFilename(fileName).symbol;
    const firstLine = obj.csvText.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.toLowerCase() ?? '';
    const hasSymbolHeader = /\b(symbol|ticker|symbole|instrument)\b/.test(firstLine);
    if (!inferred && !hasSymbolHeader) {
      return {
        ok: false,
        error:
          'Symbole manquant. Renseignez-le ou utilisez un fichier TradingView nommé ex. NASDAQ_AAPL, 1D.csv.',
      };
    }
  }

  const timezone =
    typeof obj.timezone === 'string' && /^[A-Za-z0-9_+\-/: ]{1,48}$/.test(obj.timezone.trim())
      ? obj.timezone.trim()
      : undefined;

  const currency =
    typeof obj.currency === 'string' && /^[A-Za-z]{3}$/.test(obj.currency.trim())
      ? obj.currency.trim().toUpperCase()
      : undefined;

  const interval = VALID_INTERVALS.includes(obj.interval as OhlcvInterval)
    ? (obj.interval as OhlcvInterval)
    : undefined;
  const region = ['GLOBAL', 'BRVM', 'NGX', 'JSE'].includes(String(obj.region))
    ? (obj.region as MarketRegion)
    : undefined;
  const geographicRegion = VALID_GEO_REGIONS.includes(obj.geographicRegion as GlobalGeographicRegion)
    ? (obj.geographicRegion as GlobalGeographicRegion)
    : undefined;
  const category = VALID_CATEGORIES.includes(obj.category as AssetCategory)
    ? (obj.category as AssetCategory)
    : undefined;

  return {
    ok: true,
    data: {
      ...(symbol ? { symbol } : {}),
      ...(typeof obj.name === 'string' && obj.name.trim() ? { name: obj.name.trim().slice(0, 120) } : {}),
      ...(typeof obj.exchange === 'string' && obj.exchange.trim()
        ? { exchange: obj.exchange.trim().slice(0, 80) }
        : {}),
      ...(typeof obj.exchangeCode === 'string' && obj.exchangeCode.trim()
        ? { exchangeCode: obj.exchangeCode.trim().toUpperCase().slice(0, 20) }
        : {}),
      ...(typeof obj.country === 'string' && obj.country.trim()
        ? { country: obj.country.trim().slice(0, 60) }
        : {}),
      ...(region ? { region } : {}),
      ...(geographicRegion ? { geographicRegion } : {}),
      ...(category ? { category } : {}),
      ...(currency ? { currency } : {}),
      ...(interval ? { interval } : {}),
      ...(timezone ? { timezone } : {}),
      ...(typeof obj.sourceLabel === 'string' && obj.sourceLabel.trim()
        ? { sourceLabel: obj.sourceLabel.trim().slice(0, 100) }
        : {}),
      ...(fileName ? { fileName } : {}),
      csvText: obj.csvText,
    },
  };
}

export function validateCredentialsBody(
  body: unknown
): { ok: true; data: { username: string; password: string } } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const allowed = new Set(['username', 'password']);
  if (Object.keys(obj).some((k) => !allowed.has(k))) {
    return { ok: false, error: 'Champs non autorisés dans la requête.' };
  }
  const { username, password } = obj;
  if (typeof username !== 'string' || username.trim().length < 3 || username.length > 32) {
    return { ok: false, error: 'Identifiant invalide (3 à 32 caractères).' };
  }
  if (typeof password !== 'string' || password.length < 1 || password.length > 128) {
    return { ok: false, error: 'Mot de passe invalide (128 caractères maximum).' };
  }
  return { ok: true, data: { username: username.trim(), password } };
}

export function validateChangePasswordBody(
  body: unknown
): { ok: true; data: { currentPassword: string; newPassword: string } } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const allowed = new Set(['currentPassword', 'newPassword']);
  if (Object.keys(obj).some((k) => !allowed.has(k))) {
    return { ok: false, error: 'Champs non autorisés dans la requête.' };
  }
  const { currentPassword, newPassword } = obj;
  if (typeof currentPassword !== 'string' || currentPassword.length < 1 || currentPassword.length > 128) {
    return { ok: false, error: 'Mot de passe actuel invalide.' };
  }
  if (typeof newPassword !== 'string' || newPassword.length < 1 || newPassword.length > 128) {
    return { ok: false, error: 'Nouveau mot de passe invalide (128 caractères maximum).' };
  }
  return { ok: true, data: { currentPassword, newPassword } };
}

export function validateForecastEvaluationBody(
  body: unknown
):
  | {
      ok: true;
      data: {
        observedPrice?: number;
        evaluationNote?: string;
        observedOutcome?: string;
        scenarioRelevance?: 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente';
        indicatorCoherenceRating?: 'Cohérent' | 'Partiel' | 'Incohérent';
        dataQualityRating?: 'Élevée' | 'Modérée' | 'Faible';
        analysisErrors?: string[];
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  let observedPrice: number | undefined;
  if (obj.observedPrice !== undefined && obj.observedPrice !== null) {
    const parsedPrice = Number(obj.observedPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return { ok: false, error: 'Le cours observé doit être un nombre positif.' };
    }
    observedPrice = parsedPrice;
  }
  let evaluationNote: string | undefined;
  if (obj.evaluationNote !== undefined && obj.evaluationNote !== null) {
    if (typeof obj.evaluationNote !== 'string') {
      return { ok: false, error: 'Note d’évaluation invalide.' };
    }
    const trimmed = obj.evaluationNote.trim();
    if (trimmed.length > 300) {
      return { ok: false, error: 'La note d’évaluation ne doit pas dépasser 300 caractères.' };
    }
    if (trimmed.length > 0) evaluationNote = trimmed;
  }
  let observedOutcome: string | undefined;
  if (obj.observedOutcome !== undefined && obj.observedOutcome !== null) {
    if (typeof obj.observedOutcome !== 'string') {
      return { ok: false, error: 'Le résultat observé (observedOutcome) doit être un texte.' };
    }
    const trimmed = obj.observedOutcome.trim();
    if (trimmed.length > 500) {
      return { ok: false, error: 'observedOutcome ne doit pas dépasser 500 caractères.' };
    }
    if (trimmed.length > 0) observedOutcome = trimmed;
  }
  const VALID_RELEVANCE = ['Pertinent', 'Partiel', 'Invalidé', 'En attente'] as const;
  let scenarioRelevance: 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente' | undefined;
  if (obj.scenarioRelevance !== undefined && obj.scenarioRelevance !== null) {
    if (!VALID_RELEVANCE.includes(obj.scenarioRelevance as (typeof VALID_RELEVANCE)[number])) {
      return { ok: false, error: 'scenarioRelevance invalide.' };
    }
    scenarioRelevance = obj.scenarioRelevance as (typeof VALID_RELEVANCE)[number];
  }
  const VALID_COHERENCE = ['Cohérent', 'Partiel', 'Incohérent'] as const;
  let indicatorCoherenceRating: 'Cohérent' | 'Partiel' | 'Incohérent' | undefined;
  if (obj.indicatorCoherenceRating !== undefined && obj.indicatorCoherenceRating !== null && obj.indicatorCoherenceRating !== '') {
    if (!VALID_COHERENCE.includes(obj.indicatorCoherenceRating as (typeof VALID_COHERENCE)[number])) {
      return { ok: false, error: 'indicatorCoherenceRating invalide.' };
    }
    indicatorCoherenceRating = obj.indicatorCoherenceRating as (typeof VALID_COHERENCE)[number];
  }
  const VALID_DATA_QUALITY = ['Élevée', 'Modérée', 'Faible'] as const;
  let dataQualityRating: 'Élevée' | 'Modérée' | 'Faible' | undefined;
  if (obj.dataQualityRating !== undefined && obj.dataQualityRating !== null && obj.dataQualityRating !== '') {
    if (!VALID_DATA_QUALITY.includes(obj.dataQualityRating as (typeof VALID_DATA_QUALITY)[number])) {
      return { ok: false, error: 'dataQualityRating invalide.' };
    }
    dataQualityRating = obj.dataQualityRating as (typeof VALID_DATA_QUALITY)[number];
  }
  let analysisErrors: string[] | undefined;
  if (Array.isArray(obj.analysisErrors)) {
    analysisErrors = obj.analysisErrors
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().slice(0, 200))
      .slice(0, 10);
  }
  return {
    ok: true,
    data: {
      ...(observedPrice !== undefined ? { observedPrice } : {}),
      ...(evaluationNote !== undefined ? { evaluationNote } : {}),
      ...(observedOutcome !== undefined ? { observedOutcome } : {}),
      ...(scenarioRelevance !== undefined ? { scenarioRelevance } : {}),
      ...(indicatorCoherenceRating !== undefined ? { indicatorCoherenceRating } : {}),
      ...(dataQualityRating !== undefined ? { dataQualityRating } : {}),
      ...(analysisErrors !== undefined ? { analysisErrors } : {}),
    },
  };
}

const VALID_TV_PRICE_TYPES: TradingViewPriceType[] = [
  'realtime_spot',
  'delayed',
  'end_of_day_close',
  'intraday',
];
const VALID_TV_STATUSES: TradingViewSourceStatus[] = [
  'realtime',
  'delayed',
  'end_of_day',
  'market_closed',
  'unknown',
];
const VALID_FRESHNESS_STATUSES: DataFreshnessStatus[] = [
  'REALTIME',
  'REAL_TIME',
  'DELAYED',
  'END_OF_DAY',
  'HISTORICAL',
  'IMPORTED',
  'CACHED',
  'DEMO',
  'UNAVAILABLE',
];
const VALID_DATA_TYPES: MarketDataType[] = [
  'intraday_quote',
  'end_of_day_bar',
  'historical_series',
  'imported_ohlcv',
  'fx_rate',
  'demo_snapshot',
];

export function validateTradingViewComparisonBody(
  body: unknown
): { ok: true; data: TradingViewComparisonInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide pour la comparaison TradingView.' };
  }
  const obj = body as Record<string, unknown>;

  const symbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  if (!symbol || !SYMBOL_REGEX.test(symbol)) {
    return { ok: false, error: 'Symbole financier invalide ou manquant.' };
  }

  const exchange = typeof obj.exchange === 'string' ? obj.exchange.trim() : '';
  if (!exchange || exchange.length > 80) {
    return { ok: false, error: 'Place de cotation (exchange) invalide ou manquante.' };
  }

  const currency = typeof obj.currency === 'string' ? obj.currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: 'Devise TradingView invalide (code ISO à 3 lettres requis).' };
  }

  const greensCurrency =
    typeof obj.greensCurrency === 'string' ? obj.greensCurrency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(greensCurrency)) {
    return { ok: false, error: 'Devise GREENS invalide (code ISO à 3 lettres requis).' };
  }

  if (!VALID_TV_PRICE_TYPES.includes(obj.priceType as TradingViewPriceType)) {
    return { ok: false, error: 'Type de prix TradingView invalide.' };
  }

  if (!VALID_TV_STATUSES.includes(obj.tradingViewStatus as TradingViewSourceStatus)) {
    return { ok: false, error: 'Statut de flux TradingView invalide.' };
  }

  if (!VALID_FRESHNESS_STATUSES.includes(obj.greensFreshnessStatus as DataFreshnessStatus)) {
    return { ok: false, error: 'Statut de fraîcheur GREENS invalide.' };
  }

  const sessionDate = typeof obj.sessionDate === 'string' ? obj.sessionDate.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
    return { ok: false, error: 'Date de séance invalide (format YYYY-MM-DD requis).' };
  }

  const tradingViewPrice = Number(obj.tradingViewPrice);
  if (!Number.isFinite(tradingViewPrice) || tradingViewPrice <= 0) {
    return { ok: false, error: 'Le prix observé sur TradingView doit être strictement positif.' };
  }

  const greensPrice = Number(obj.greensPrice);
  if (!Number.isFinite(greensPrice) || greensPrice < 0) {
    return { ok: false, error: 'Le prix de référence GREENS est invalide.' };
  }

  const tradingViewObservedAt =
    typeof obj.tradingViewObservedAt === 'string' ? obj.tradingViewObservedAt.trim() : '';
  if (!tradingViewObservedAt || tradingViewObservedAt.length > 64) {
    return { ok: false, error: 'Horodatage TradingView invalide ou manquant.' };
  }

  const greensProvider =
    typeof obj.greensProvider === 'string' ? obj.greensProvider.trim().slice(0, 120) : '';
  if (!greensProvider) {
    return { ok: false, error: 'Fournisseur GREENS manquant.' };
  }

  const greensTimestamp =
    typeof obj.greensTimestamp === 'string' ? obj.greensTimestamp.trim().slice(0, 64) : '';
  if (!greensTimestamp) {
    return { ok: false, error: 'Horodatage GREENS manquant.' };
  }

  let greensDataType: MarketDataType | undefined;
  if (obj.greensDataType !== undefined && obj.greensDataType !== null) {
    if (!VALID_DATA_TYPES.includes(obj.greensDataType as MarketDataType)) {
      return { ok: false, error: 'Type de données GREENS invalide.' };
    }
    greensDataType = obj.greensDataType as MarketDataType;
  }

  let notes: string | undefined;
  if (obj.notes !== undefined && obj.notes !== null) {
    if (typeof obj.notes !== 'string') {
      return { ok: false, error: 'Le champ notes doit être un texte.' };
    }
    const clean = obj.notes.trim();
    if (clean.length > 500) {
      return { ok: false, error: 'Les notes ne doivent pas dépasser 500 caractères.' };
    }
    if (clean.length > 0) notes = clean;
  }

  const tvIndRaw =
    obj.tradingViewIndicators && typeof obj.tradingViewIndicators === 'object'
      ? (obj.tradingViewIndicators as Record<string, unknown>)
      : null;
  let tradingViewIndicators: TradingViewCsvIndicatorColumns | undefined;
  if (tvIndRaw) {
    const parsedInd: TradingViewCsvIndicatorColumns = {};
    for (const key of ['sma20', 'sma50', 'sma200', 'rsi14', 'macdLine', 'macdSignal', 'macdHistogram', 'volatilityPct'] as const) {
      if (tvIndRaw[key] !== undefined && tvIndRaw[key] !== null && tvIndRaw[key] !== '') {
        const val = Number(tvIndRaw[key]);
        if (Number.isFinite(val)) parsedInd[key] = val;
      }
    }
    if (Object.keys(parsedInd).length > 0) tradingViewIndicators = parsedInd;
  }

  const interval = VALID_INTERVALS.includes(obj.interval as OhlcvInterval)
    ? (obj.interval as OhlcvInterval)
    : undefined;
  const greensSymbol =
    typeof obj.greensSymbol === 'string' && SYMBOL_REGEX.test(obj.greensSymbol.trim().toUpperCase())
      ? obj.greensSymbol.trim().toUpperCase()
      : undefined;
  const greensInterval = VALID_INTERVALS.includes(obj.greensInterval as OhlcvInterval)
    ? (obj.greensInterval as OhlcvInterval)
    : undefined;
  const safeIso = (v: unknown) =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 40) : undefined;
  const tvPeriodStart = safeIso(obj.tvPeriodStart);
  const tvPeriodEnd = safeIso(obj.tvPeriodEnd);
  const greensPeriodStart = safeIso(obj.greensPeriodStart);
  const greensPeriodEnd = safeIso(obj.greensPeriodEnd);

  return {
    ok: true,
    data: {
      symbol,
      exchange,
      currency,
      ...(interval ? { interval } : {}),
      priceType: obj.priceType as TradingViewPriceType,
      sessionDate,
      tradingViewPrice,
      tradingViewObservedAt,
      tradingViewStatus: obj.tradingViewStatus as TradingViewSourceStatus,
      ...(tradingViewIndicators ? { tradingViewIndicators } : {}),
      ...(greensSymbol ? { greensSymbol } : {}),
      greensPrice,
      greensProvider,
      greensTimestamp,
      greensFreshnessStatus: obj.greensFreshnessStatus as DataFreshnessStatus,
      greensCurrency,
      ...(greensDataType ? { greensDataType } : {}),
      ...(greensInterval ? { greensInterval } : {}),
      ...(tvPeriodStart ? { tvPeriodStart } : {}),
      ...(tvPeriodEnd ? { tvPeriodEnd } : {}),
      ...(greensPeriodStart ? { greensPeriodStart } : {}),
      ...(greensPeriodEnd ? { greensPeriodEnd } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

const VALID_STANCES = ['Constructif', 'Neutre', 'Prudent', 'Incertain'] as const;
const VALID_ALERT_STATUSES = ['new', 'acknowledged', 'resolved'] as const;
const VALID_CALENDAR_TYPES = [
  'earnings',
  'central_bank',
  'economic',
  'dividend',
  'corporate',
  'manual',
] as const;
const VALID_IMPORTANCE = ['Faible', 'Modérée', 'Élevée', 'Critique'] as const;
const VALID_BACKTEST_STRATEGIES = [
  'sma_crossover',
  'rsi_mean_reversion',
  'macd_crossover',
] as const;

export function validateManualReviewBody(body: unknown):
  | {
      ok: true;
      data: {
        provider: 'chatgpt_free' | 'claude_free';
        analystLabel?: string;
        stance: (typeof VALID_STANCES)[number];
        summary: string;
        keyPoints: string[];
        risks: string[];
        sourceDate: string;
        notes?: string;
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  if (obj.provider !== 'chatgpt_free' && obj.provider !== 'claude_free') {
    return {
      ok: false,
      error: 'Fournisseur externe manuel invalide (chatgpt_free ou claude_free uniquement).',
    };
  }
  const stance = VALID_STANCES.includes(obj.stance as (typeof VALID_STANCES)[number])
    ? (obj.stance as (typeof VALID_STANCES)[number])
    : 'Neutre';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (summary.length < 10 || summary.length > 3000) {
    return {
      ok: false,
      error: 'Le résumé de la revue manuelle doit contenir entre 10 et 3000 caractères.',
    };
  }
  const toList = (raw: unknown): string[] => {
    if (Array.isArray(raw)) {
      return raw
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim().slice(0, 300))
        .slice(0, 12);
    }
    if (typeof raw === 'string') {
      return raw
        .split(/\r?\n/)
        .map((s) => s.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean)
        .map((s) => s.slice(0, 300))
        .slice(0, 12);
    }
    return [];
  };
  const sourceDateRaw = typeof obj.sourceDate === 'string' ? obj.sourceDate.trim() : '';
  const sourceDate = /^\d{4}-\d{2}-\d{2}/.test(sourceDateRaw)
    ? sourceDateRaw.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const analystLabel =
    typeof obj.analystLabel === 'string' && obj.analystLabel.trim()
      ? obj.analystLabel.trim().slice(0, 80)
      : undefined;
  const notes =
    typeof obj.notes === 'string' && obj.notes.trim()
      ? obj.notes.trim().slice(0, 1000)
      : undefined;

  return {
    ok: true,
    data: {
      provider: obj.provider,
      ...(analystLabel ? { analystLabel } : {}),
      stance,
      summary,
      keyPoints: toList(obj.keyPoints),
      risks: toList(obj.risks),
      sourceDate,
      ...(notes ? { notes } : {}),
    },
  };
}

export function validateSurveillanceConfigPatch(body: unknown):
  | { ok: true; data: Record<string, number | boolean> }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Configuration de surveillance invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const patch: Record<string, number | boolean> = {};

  const boolKeys = ['enabled', 'autoAnalyzeHighSeverity', 'autoGeminiOnCritical'] as const;
  for (const key of boolKeys) {
    if (obj[key] !== undefined) {
      if (typeof obj[key] !== 'boolean') {
        return { ok: false, error: `Le champ ${key} doit être un booléen.` };
      }
      patch[key] = obj[key] as boolean;
    }
  }

  const numRanges: Array<[string, number, number]> = [
    ['marketIntervalMinutes', 5, 1440],
    ['newsIntervalMinutes', 5, 1440],
    ['macroIntervalMinutes', 30, 10080],
    ['scanIntervalMinutes', 5, 1440],
    ['zScoreThreshold', 1.2, 6],
    ['volatilityRatioThreshold', 1.1, 5],
    ['volumeSpikeRatioThreshold', 1.2, 10],
    ['benchmarkDivThresholdPct', 1, 30],
    ['correlationShiftThreshold', 0.15, 1.5],
    ['staleDataMaxHours', 4, 720],
  ];
  for (const [key, min, max] of numRanges) {
    if (obj[key] !== undefined) {
      const val = Number(obj[key]);
      if (!Number.isFinite(val) || val < min || val > max) {
        return { ok: false, error: `Le paramètre ${key} doit être compris entre ${min} et ${max}.` };
      }
      patch[key] = Number(val.toFixed(2));
    }
  }

  return { ok: true, data: patch };
}

export function validateAlertStatusPatch(body: unknown):
  | { ok: true; data: { status: (typeof VALID_ALERT_STATUSES)[number] } }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const status = (body as Record<string, unknown>).status;
  if (!VALID_ALERT_STATUSES.includes(status as (typeof VALID_ALERT_STATUSES)[number])) {
    return { ok: false, error: 'Statut d’alerte invalide (new, acknowledged ou resolved).' };
  }
  return { ok: true, data: { status: status as (typeof VALID_ALERT_STATUSES)[number] } };
}

export function validateManualCalendarEventBody(body: unknown):
  | {
      ok: true;
      data: {
        title: string;
        eventType: (typeof VALID_CALENDAR_TYPES)[number];
        date: string;
        symbol: string | null;
        countryOrZone: string;
        importance: (typeof VALID_IMPORTANCE)[number];
        source: string;
        notes?: string;
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (title.length < 3 || title.length > 200) {
    return { ok: false, error: 'Le titre de l’événement doit contenir entre 3 et 200 caractères.' };
  }
  const date = typeof obj.date === 'string' ? obj.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) {
    return { ok: false, error: 'Date invalide (format YYYY-MM-DD requis).' };
  }
  const eventType = VALID_CALENDAR_TYPES.includes(
    obj.eventType as (typeof VALID_CALENDAR_TYPES)[number]
  )
    ? (obj.eventType as (typeof VALID_CALENDAR_TYPES)[number])
    : 'manual';
  const importance = VALID_IMPORTANCE.includes(
    obj.importance as (typeof VALID_IMPORTANCE)[number]
  )
    ? (obj.importance as (typeof VALID_IMPORTANCE)[number])
    : 'Modérée';
  const rawSym = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  const symbol = rawSym && SYMBOL_REGEX.test(rawSym) ? rawSym : null;
  const countryOrZone =
    typeof obj.countryOrZone === 'string' && obj.countryOrZone.trim()
      ? obj.countryOrZone.trim().slice(0, 60)
      : 'International';
  const source =
    typeof obj.source === 'string' && obj.source.trim()
      ? obj.source.trim().slice(0, 100)
      : 'Saisie manuelle opérateur';
  const notes =
    typeof obj.notes === 'string' && obj.notes.trim()
      ? obj.notes.trim().slice(0, 500)
      : undefined;

  return {
    ok: true,
    data: {
      title,
      eventType,
      date: date.slice(0, 10),
      symbol,
      countryOrZone,
      importance,
      source,
      ...(notes ? { notes } : {}),
    },
  };
}

export function validateBacktestBody(body: unknown):
  | {
      ok: true;
      data: {
        symbol: string;
        strategy: (typeof VALID_BACKTEST_STRATEGIES)[number];
        initialCapital: number;
        feeBps: number;
        slippageBps: number;
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête de backtest invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const symbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  if (!symbol || !SYMBOL_REGEX.test(symbol)) {
    return { ok: false, error: 'Symbole d’actif invalide.' };
  }
  const strategy = obj.strategy;
  if (!VALID_BACKTEST_STRATEGIES.includes(strategy as (typeof VALID_BACKTEST_STRATEGIES)[number])) {
    return {
      ok: false,
      error: 'Stratégie invalide (sma_crossover, rsi_mean_reversion ou macd_crossover).',
    };
  }
  const initialCapital = obj.initialCapital === undefined ? 10000 : Number(obj.initialCapital);
  if (!Number.isFinite(initialCapital) || initialCapital < 100 || initialCapital > 1_000_000_000) {
    return { ok: false, error: 'Capital initial invalide (entre 100 et 1 000 000 000).' };
  }
  const feeBps = obj.feeBps === undefined ? 10 : Number(obj.feeBps);
  if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps > 200) {
    return { ok: false, error: 'Frais (feeBps) invalides (entre 0 et 200 bps).' };
  }
  const slippageBps = obj.slippageBps === undefined ? 5 : Number(obj.slippageBps);
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 200) {
    return { ok: false, error: 'Slippage (slippageBps) invalide (entre 0 et 200 bps).' };
  }
  return {
    ok: true,
    data: {
      symbol,
      strategy: strategy as (typeof VALID_BACKTEST_STRATEGIES)[number],
      initialCapital,
      feeBps,
      slippageBps,
    },
  };
}

