import crypto from 'crypto';
import type { MarketRegion, NewsArticle, NewsFeedPayload } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { defaultMarketQuotaGuard, type MarketQuotaGuard } from '../market/marketQuotaGuard.ts';
import type { NewsProvider, NewsProviderStatus } from './types.ts';

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizePublishedAt(rawDate: unknown): string | null {
  if (typeof rawDate !== 'string' || !rawDate.trim()) return null;
  const parsed = Date.parse(rawDate);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

interface GNewsRawArticle {
  title?: string;
  description?: string;
  url?: string;
  publishedAt?: string;
  source?: { name?: string };
}

interface GNewsQuerySpec {
  q: string;
  lang: 'fr' | 'en';
  max: number;
  regionHint: MarketRegion;
}

interface CachedNewsRegionEntry {
  fetchedAtMs: number;
  fetchedAtIso: string;
  payload: NewsFeedPayload;
}

const DEFAULT_NEWS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_NEWS_CACHE_TTL_MS = 15 * 60 * 1000;
const GNEWS_LICENSE_NOTICE =
  'Offre gratuite GNews : délai minimum 12h (non temps réel), plafond 100 req/jour (marge GREENS 90/jour), extraits limités à 250 caractères, usage non commercial uniquement.';

function makeRateLimitError(message: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = 'RATE_LIMITED';
  return err;
}

export class LiveNewsProvider implements NewsProvider {
  readonly id = 'live-news';
  readonly name = 'Flux Actualités Différé 12h (GNews Offre Gratuite)';
  readonly isDemo = false;

  private readonly quotaGuard: MarketQuotaGuard;
  private readonly cacheByRegion = new Map<string, CachedNewsRegionEntry>();
  private readonly staleByRegion = new Map<string, CachedNewsRegionEntry>();
  private readonly inFlightByRegion = new Map<string, Promise<NewsFeedPayload>>();

  constructor(quotaGuard: MarketQuotaGuard = defaultMarketQuotaGuard) {
    this.quotaGuard = quotaGuard;
  }

  clearCache(): void {
    this.cacheByRegion.clear();
    this.staleByRegion.clear();
    this.inFlightByRegion.clear();
  }

  getQuotaInfo() {
    return this.quotaGuard.getProviderInfo('gnews');
  }

  private getApiKey(): string | undefined {
    const key = process.env.NEWS_API_KEY?.trim();
    return key && key.length > 0 ? key : undefined;
  }

  getStatus(): NewsProviderStatus {
    const configured = Boolean(this.getApiKey());
    const qInfo = this.quotaGuard.getProviderInfo('gnews');
    return {
      id: this.id,
      name: this.name,
      configured,
      isDemo: false,
      message: configured
        ? `Clé serveur NEWS_API_KEY détectée (flux GNews différé 12h, extraits 250 car. max, cache 5–15 min, quota restant ${qInfo.remainingDaily}/${qInfo.safetyDailyLimit} req/jour).`
        : 'NEWS_API_KEY absente sur le serveur. Le flux d’actualités GNews (différé 12h) est indisponible sans repli démo silencieux.',
    };
  }

  private async fetchGNewsQuery(spec: GNewsQuerySpec, apiKey: string): Promise<NewsArticle[]> {
    const auth = this.quotaGuard.authorize('gnews', 1);
    if (!auth.allowed) {
      throw makeRateLimitError(
        auth.reason ?? 'Quota quotidien ou cadence GNews atteints. Réessayez ultérieurement.'
      );
    }

    const url = `https://gnews.io/api/v4/search?q=${encodeURIComponent(spec.q)}&lang=${spec.lang}&max=${spec.max}&apikey=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      this.quotaGuard.consume('gnews', 1);
      const resp = await fetch(url, { signal: controller.signal });
      if (resp.status === 429 || resp.status === 403) {
        const msg = `Limite de requêtes atteinte auprès du fournisseur d’actualités GNews (HTTP ${resp.status}).`;
        this.quotaGuard.recordUpstreamRateLimited('gnews', msg);
        throw makeRateLimitError(msg);
      }
      if (!resp.ok) {
        throw new Error(`Erreur du fournisseur d’actualités GNews (HTTP ${resp.status}).`);
      }

      const data = (await resp.json()) as { articles?: GNewsRawArticle[]; errors?: string[] };
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        const joined = data.errors.join(' ; ');
        if (/request|limit|quota|too many/i.test(joined)) {
          this.quotaGuard.recordUpstreamRateLimited('gnews', joined);
          throw makeRateLimitError(`Quota GNews atteint : ${joined}`);
        }
        throw new Error(`Erreur GNews : ${joined}`);
      }

      return (data.articles ?? [])
        .filter((item) => item.title && item.url && isSafeHttpUrl(item.url))
        .map((item) => {
          const stableHash = crypto
            .createHash('sha1')
            .update(String(item.url))
            .digest('hex')
            .slice(0, 10);
          return {
            id: `live-news-${spec.regionHint}-${spec.lang}-${stableHash}`,
            title: item.title ?? 'Article sans titre',
            summary: (item.description?.trim() || 'Résumé indisponible auprès de la source.').slice(
              0,
              250
            ),
            source: item.source?.name?.trim() || 'Source externe',
            publishedAt: normalizePublishedAt(item.publishedAt),
            url: item.url as string,
            region: spec.regionHint,
            relatedSymbols: [],
            sentimentTag: 'Non évalué' as const,
            language: spec.lang,
            isDemo: false,
          };
        });
    } finally {
      clearTimeout(timeout);
    }
  }

  private async fetchFreshHeadlines(
    region: MarketRegion | 'ALL',
    apiKey: string
  ): Promise<NewsFeedPayload> {
    const neededCalls = region === 'NGX' || region === 'JSE' ? 1 : 2;
    const batchAuth = this.quotaGuard.authorize('gnews', neededCalls);
    if (!batchAuth.allowed) {
      throw makeRateLimitError(
        batchAuth.reason ?? 'Marge de sécurité GNews atteinte. Réessayez ultérieurement.'
      );
    }

    let collected: NewsArticle[] = [];

    if (region === 'BRVM') {
      const frArticles = await this.fetchGNewsQuery(
        {
          q: 'BRVM OR UEMOA OR BCEAO OR Sonatel OR Abidjan bourse',
          lang: 'fr',
          max: 6,
          regionHint: 'BRVM',
        },
        apiKey
      );
      collected = [...frArticles];
      if (frArticles.length < 3) {
        const enSupplement = await this.fetchGNewsQuery(
          {
            q: 'BRVM OR WAEMU OR UEMOA stock exchange West Africa',
            lang: 'en',
            max: 4,
            regionHint: 'BRVM',
          },
          apiKey
        ).catch((err) => {
          if ((err as Error & { code?: string }).code === 'RATE_LIMITED') throw err;
          return [] as NewsArticle[];
        });
        collected.push(...enSupplement);
      }
    } else if (region === 'NGX') {
      collected = await this.fetchGNewsQuery(
        {
          q: 'NGX OR "Nigerian Exchange" OR Dangote OR "Central Bank of Nigeria" stocks',
          lang: 'en',
          max: 8,
          regionHint: 'NGX',
        },
        apiKey
      );
    } else if (region === 'JSE') {
      collected = await this.fetchGNewsQuery(
        {
          q: 'JSE OR "Johannesburg Stock Exchange" OR Naspers OR SARB South Africa equities',
          lang: 'en',
          max: 8,
          regionHint: 'JSE',
        },
        apiKey
      );
    } else if (region === 'GLOBAL') {
      const [frGlobal, enGlobal] = await Promise.all([
        this.fetchGNewsQuery(
          {
            q: 'marchés financiers bourse économie mondiale',
            lang: 'fr',
            max: 5,
            regionHint: 'GLOBAL',
          },
          apiKey
        ),
        this.fetchGNewsQuery(
          {
            q: 'global stock markets central banks equities macro',
            lang: 'en',
            max: 5,
            regionHint: 'GLOBAL',
          },
          apiKey
        ),
      ]);
      collected = [...frGlobal, ...enGlobal];
    } else {
      const [frMix, enAfrica] = await Promise.all([
        this.fetchGNewsQuery(
          {
            q: 'bourse marchés financiers BRVM UEMOA économie',
            lang: 'fr',
            max: 6,
            regionHint: 'GLOBAL',
          },
          apiKey
        ),
        this.fetchGNewsQuery(
          {
            q: 'African stock markets JSE NGX equities finance',
            lang: 'en',
            max: 6,
            regionHint: 'GLOBAL',
          },
          apiKey
        ),
      ]);
      collected = [...frMix, ...enAfrica];
    }

    const seenUrls = new Set<string>();
    const deduped = collected
      .filter((item) => {
        const key = item.url.trim().toLowerCase();
        if (seenUrls.has(key)) return false;
        seenUrls.add(key);
        return true;
      })
      .sort((a, b) => {
        const tsA = a.publishedAt ? Date.parse(a.publishedAt) : Number.NEGATIVE_INFINITY;
        const tsB = b.publishedAt ? Date.parse(b.publishedAt) : Number.NEGATIVE_INFINITY;
        return tsB - tsA;
      });

    const fetchedAt = new Date().toISOString();

    return {
      mode: 'live',
      providerName: this.name,
      isDemo: false,
      freshnessStatus: 'DELAYED',
      fetchedAt,
      cacheAgeSeconds: 0,
      licenseNotice: GNEWS_LICENSE_NOTICE,
      quotaInfo: this.quotaGuard.getProviderInfo('gnews'),
      notice:
        'Flux d’actualités GNews (offre gratuite : délai minimum de 12h, extraits 250 car. max, non temps réel) récupéré côté serveur.',
      generatedAt: fetchedAt,
      articles: deduped,
    };
  }

  async getHeadlines(
    region: MarketRegion | 'ALL' = 'ALL',
    cacheTtlSeconds = 300
  ): Promise<NewsFeedPayload> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      const err = new Error(
        'Fournisseur d’actualités GNews non configuré : NEWS_API_KEY est absente côté serveur.'
      );
      (err as Error & { code?: string }).code = 'PROVIDER_NOT_CONFIGURED';
      throw err;
    }

    const now = Date.now();
    const ttlMs = Math.min(
      MAX_NEWS_CACHE_TTL_MS,
      Math.max(MIN_NEWS_CACHE_TTL_MS, cacheTtlSeconds * 1000 || DEFAULT_NEWS_CACHE_TTL_MS)
    );
    const cached = this.cacheByRegion.get(region);
    if (cached && now - cached.fetchedAtMs < ttlMs) {
      const ageSec = Math.max(0, Math.round((now - cached.fetchedAtMs) / 1000));
      return {
        ...cached.payload,
        freshnessStatus: 'CACHED',
        fetchedAt: cached.fetchedAtIso,
        cacheAgeSeconds: ageSec,
        quotaInfo: this.quotaGuard.getProviderInfo('gnews', now),
        generatedAt: new Date(now).toISOString(),
      };
    }

    let pending = this.inFlightByRegion.get(region);
    if (!pending) {
      pending = this.fetchFreshHeadlines(region, apiKey)
        .then((payload) => {
          const syncedAtMs = Date.now();
          const entry: CachedNewsRegionEntry = {
            fetchedAtMs: syncedAtMs,
            fetchedAtIso: payload.fetchedAt ?? new Date(syncedAtMs).toISOString(),
            payload,
          };
          this.cacheByRegion.set(region, entry);
          this.staleByRegion.set(region, entry);
          return payload;
        })
        .catch((err) => {
          throw sanitizeExternalError(err, 'Erreur lors de la récupération des actualités GNews.', [
            apiKey,
          ]);
        })
        .finally(() => {
          this.inFlightByRegion.delete(region);
        });
      this.inFlightByRegion.set(region, pending);
    }

    try {
      return await pending;
    } catch (err) {
      const stale = this.staleByRegion.get(region);
      // Rétention temporaire prudente (max 30 min) uniquement en cas d'échec/quota après un succès préalable
      if (stale && now - stale.fetchedAtMs < 30 * 60 * 1000) {
        const reason = err instanceof Error ? err.message : 'Erreur temporaire GNews';
        const ageSec = Math.max(0, Math.round((now - stale.fetchedAtMs) / 1000));
        return {
          ...stale.payload,
          freshnessStatus: 'CACHED',
          fetchedAt: stale.fetchedAtIso,
          cacheAgeSeconds: ageSec,
          quotaInfo: this.quotaGuard.getProviderInfo('gnews', now),
          isStale: true,
          staleReason: reason,
          notice: `Cache actualités conservé temporairement (${Math.round(ageSec / 60)} min) suite à un incident GNews (${reason}).`,
        };
      }
      throw err;
    }
  }
}
