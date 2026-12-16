import type { MarketAsset, PricePoint, ProviderCoverageInfo } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { validateMarketAsset } from './marketDataValidator.ts';
import { defaultMarketQuotaGuard, type MarketQuotaGuard } from './marketQuotaGuard.ts';
import type { ExchangeMarketAdapter } from './types.ts';

const DEMO_SOURCE_LABEL = 'Jeu de données démo (statique — non temps réel)';
const DEMO_REFERENCE_TIMESTAMP = '2026-12-04T09:30:00Z';
const DEMO_SESSION_DATE = '2026-12-04';
const ALPHA_VANTAGE_DOC_URL = 'https://www.alphavantage.co/documentation/#daily';

function buildSeries(base: number, deltas: number[]): PricePoint[] {
  const dates = [
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
    '2026-11-27',
    '2026-11-28',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
  ];
  return deltas.map((pct, idx) => ({
    date: dates[idx] ?? `2026-12-0${idx + 1}`,
    value: Number((base * (1 + pct / 100)).toFixed(2)),
    volume: 100 + idx * 14 + Math.round(Math.abs(pct) * 22),
  }));
}

function withDemoMetadata(asset: MarketAsset): MarketAsset {
  return {
    ...asset,
    sessionDate: DEMO_SESSION_DATE,
    sourceTimestamp: DEMO_REFERENCE_TIMESTAMP,
    fetchedAt: DEMO_REFERENCE_TIMESTAMP,
    provider: 'GREENS Démo (Statique)',
    dataType: 'demo_snapshot',
    freshnessStatus: 'DEMO',
    validationStatus: 'VALID',
    validationIssues: [],
  };
}

const RAW_GLOBAL_DEMO_INDICES: MarketAsset[] = [
  {
    symbol: 'SPX',
    name: 'S&P 500',
    region: 'GLOBAL',
    exchange: 'NYSE / CBOE',
    category: 'INDICE',
    currency: 'USD',
    price: 5984.4,
    change: 24.8,
    changePercent: 0.42,
    dayHigh: 5998.1,
    dayLow: 5951.2,
    volumeLabel: '2,41 Md titres',
    sector: 'Indice large cap US',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(5890, [0, 0.35, 0.22, 0.68, 0.91, 1.12, 1.05, 1.18, 1.6]),
  },
  {
    symbol: 'NDX',
    name: 'NASDAQ 100',
    region: 'GLOBAL',
    exchange: 'NASDAQ',
    category: 'INDICE',
    currency: 'USD',
    price: 20942.15,
    change: 141.6,
    changePercent: 0.68,
    dayHigh: 21010.0,
    dayLow: 20780.4,
    volumeLabel: '1,84 Md titres',
    sector: 'Technologie & Croissance US',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(20420, [0, 0.5, 0.1, 0.95, 1.35, 1.72, 1.54, 1.87, 2.56]),
  },
  {
    symbol: 'PX1',
    name: 'CAC 40',
    region: 'GLOBAL',
    exchange: 'Euronext Paris',
    category: 'INDICE',
    currency: 'EUR',
    price: 7392.8,
    change: -18.4,
    changePercent: -0.25,
    dayHigh: 7438.5,
    dayLow: 7374.1,
    volumeLabel: '3,12 Md EUR',
    sector: 'Actions françaises',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(7460, [0, -0.2, 0.15, -0.35, -0.4, -0.62, -0.5, -0.65, -0.9]),
  },
  {
    symbol: 'SX5E',
    name: 'Euro Stoxx 50',
    region: 'GLOBAL',
    exchange: 'Eurex',
    category: 'INDICE',
    currency: 'EUR',
    price: 4918.6,
    change: 9.2,
    changePercent: 0.19,
    dayHigh: 4932.0,
    dayLow: 4895.5,
    volumeLabel: '4,80 Md EUR',
    sector: 'Zone Euro Blue Chips',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(4880, [0, 0.12, 0.25, 0.08, 0.4, 0.52, 0.44, 0.6, 0.79]),
  },
  {
    symbol: 'UKX',
    name: 'FTSE 100',
    region: 'GLOBAL',
    exchange: 'LSE Londres',
    category: 'INDICE',
    currency: 'GBP',
    price: 8264.1,
    change: 15.7,
    changePercent: 0.19,
    dayHigh: 8288.0,
    dayLow: 8239.2,
    volumeLabel: '1,95 Md GBP',
    sector: 'Royaume-Uni',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(8205, [0, 0.18, 0.3, 0.14, 0.35, 0.48, 0.42, 0.53, 0.72]),
  },
  {
    symbol: 'N225',
    name: 'Nikkei 225',
    region: 'GLOBAL',
    exchange: 'TSE Tokyo',
    category: 'INDICE',
    currency: 'JPY',
    price: 39185.0,
    change: -112.5,
    changePercent: -0.29,
    dayHigh: 39410.0,
    dayLow: 39090.0,
    volumeLabel: '1,62 Md titres',
    sector: 'Actions japonaises',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(39480, [0, -0.35, -0.1, -0.5, -0.25, -0.45, -0.6, -0.46, -0.75]),
  },
];

export const GLOBAL_DEMO_INDICES: MarketAsset[] = RAW_GLOBAL_DEMO_INDICES.map(withDemoMetadata);

const RAW_GLOBAL_DEMO_COMMODITIES_FX: MarketAsset[] = [
  {
    symbol: 'XAUUSD',
    name: 'Or Spot (Once)',
    region: 'GLOBAL',
    exchange: 'LBMA / COMEX',
    category: 'MATIERE_PREMIERE',
    currency: 'USD',
    price: 2648.5,
    change: 18.2,
    changePercent: 0.69,
    dayHigh: 2659.0,
    dayLow: 2624.8,
    volumeLabel: '184k contrats',
    sector: 'Métaux précieux',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(2595, [0, 0.4, 0.75, 0.6, 1.1, 1.35, 1.2, 1.36, 2.06]),
  },
  {
    symbol: 'BRENT',
    name: 'Pétrole Brent',
    region: 'GLOBAL',
    exchange: 'ICE Futures',
    category: 'MATIERE_PREMIERE',
    currency: 'USD',
    price: 73.84,
    change: -0.62,
    changePercent: -0.83,
    dayHigh: 74.9,
    dayLow: 73.45,
    volumeLabel: '312k contrats',
    sector: 'Énergie',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(75.6, [0, -0.4, -0.9, -0.6, -1.2, -1.4, -1.1, -1.5, -2.33]),
  },
  {
    symbol: 'EURUSD',
    name: 'EUR / USD',
    region: 'GLOBAL',
    exchange: 'Forex Interbancaire',
    category: 'DEVISE',
    currency: 'USD',
    price: 1.0542,
    change: -0.0018,
    changePercent: -0.17,
    dayHigh: 1.0575,
    dayLow: 1.0521,
    volumeLabel: 'Flux FX global',
    sector: 'Change G10',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(1.061, [0, -0.1, -0.25, -0.18, -0.35, -0.42, -0.39, -0.47, -0.64]),
  },
];

export const GLOBAL_DEMO_COMMODITIES_FX: MarketAsset[] =
  RAW_GLOBAL_DEMO_COMMODITIES_FX.map(withDemoMetadata);

// Mapping explicite des ETF répliquant les grands indices US interrogeables via Alpha Vantage
export const LIVE_ALPHA_VANTAGE_SYMBOLS: Array<{
  symbol: string;
  avSymbol: string;
  name: string;
  exchange: string;
  category: 'ETF';
  sector: string;
}> = [
  {
    symbol: 'SPY',
    avSymbol: 'SPY',
    name: 'SPDR S&P 500 ETF (Clôture journalière Alpha Vantage)',
    exchange: 'NYSE Arca',
    category: 'ETF',
    sector: 'ETF répliquant S&P 500',
  },
  {
    symbol: 'QQQ',
    avSymbol: 'QQQ',
    name: 'Invesco QQQ Trust (Clôture journalière Alpha Vantage)',
    exchange: 'NASDAQ',
    category: 'ETF',
    sector: 'ETF répliquant Nasdaq 100',
  },
  {
    symbol: 'DIA',
    avSymbol: 'DIA',
    name: 'SPDR Dow Jones Industrial Average ETF (Clôture journalière Alpha Vantage)',
    exchange: 'NYSE Arca',
    category: 'ETF',
    sector: 'ETF répliquant Dow Jones',
  },
];

interface CachedLiveSnapshot {
  fetchedAtMs: number;
  fetchedAtIso: string;
  assets: MarketAsset[];
}

function makeCodedError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

export class GlobalMarketAdapter implements ExchangeMarketAdapter {
  readonly region = 'GLOBAL' as const;
  readonly name = 'Adaptateur Marchés Mondiaux';
  private readonly quotaGuard: MarketQuotaGuard;
  private liveCache: CachedLiveSnapshot | null = null;
  private lastValidSnapshot: CachedLiveSnapshot | null = null;
  private inFlightFetch: Promise<MarketAsset[]> | null = null;
  private lastSuccessSyncAt: string | null = null;

  constructor(quotaGuard: MarketQuotaGuard = defaultMarketQuotaGuard) {
    this.quotaGuard = quotaGuard;
  }

  clearCache(): void {
    this.liveCache = null;
    this.lastValidSnapshot = null;
    this.inFlightFetch = null;
  }

  getQuotaInfo() {
    return this.quotaGuard.getProviderInfo('alpha_vantage');
  }

  getDemoAssets(): MarketAsset[] {
    return [...GLOBAL_DEMO_INDICES, ...GLOBAL_DEMO_COMMODITIES_FX];
  }

  getCoverage(mode: 'demo' | 'live'): ProviderCoverageInfo {
    const hasKey = Boolean(process.env.MARKET_DATA_API_KEY?.trim());
    if (mode === 'demo') {
      return {
        exchangeOrScope: 'GLOBAL',
        connected: false,
        isDemo: true,
        coverageStatus: 'demo',
        freshnessStatus: 'DEMO',
        freshnessLabel: 'Jeu de données démo statique (04 déc. 2026)',
        lastSyncAt: DEMO_REFERENCE_TIMESTAMP,
        supportedSymbolsCount: this.getDemoAssets().length,
        totalTrackedCount: this.getDemoAssets().length,
        note: 'Jeu de démonstration statique pour les indices mondiaux, l’or, le Brent et EUR/USD.',
        limitations: [
          'Données figées de démonstration : ne pas utiliser pour valoriser un portefeuille en conditions réelles.',
        ],
      };
    }

    const qInfo = this.quotaGuard.getProviderInfo('alpha_vantage');
    return {
      exchangeOrScope: 'GLOBAL',
      connected: hasKey,
      isDemo: false,
      coverageStatus: hasKey ? 'partial_live' : 'unconnected',
      freshnessStatus: hasKey ? 'END_OF_DAY' : 'UNAVAILABLE',
      freshnessLabel: hasKey
        ? 'Fin de séance / EOD uniquement (Alpha Vantage TIME_SERIES_DAILY — non temps réel)'
        : 'Non connecté',
      lastSyncAt: this.lastSuccessSyncAt ?? 'Non synchronisé',
      supportedSymbolsCount: hasKey ? LIVE_ALPHA_VANTAGE_SYMBOLS.length : 0,
      totalTrackedCount: this.getDemoAssets().length,
      licenseRestriction: qInfo.commercialRestriction,
      note: hasKey
        ? `Couverture réelle fin de séance (END_OF_DAY) sur les ETF US SPY, QQQ et DIA avec historique 30 séances (Alpha Vantage TIME_SERIES_DAILY). Quota restant : ${qInfo.remainingDaily}/${qInfo.safetyDailyLimit} req/jour (${qInfo.remainingMinute}/${qInfo.safetyMinuteLimit} req/min).`
        : 'MARKET_DATA_API_KEY absente : aucun flux mondial réel connecté.',
      limitations: hasKey
        ? [
            'Données de clôture journalière (END_OF_DAY) uniquement — jamais du temps réel tick-by-tick.',
            `Plafond gratuit Alpha Vantage : ${qInfo.officialDailyLimit} req/jour et ${qInfo.officialMinuteLimit} req/min (marge de sécurité GREENS : ${qInfo.safetyDailyLimit}/jour, ${qInfo.safetyMinuteLimit}/min).`,
            'Les matières premières (XAUUSD, BRENT) et paires FX hors flux dédié ne sont pas couvertes par cet adaptateur.',
          ]
        : ['MARKET_DATA_API_KEY manquante côté serveur.'],
    };
  }

  private parseStrictTradingDay(dateStr: string | undefined): {
    sessionDate: string;
    sourceTimestamp: string;
  } | null {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      return null;
    }
    const clean = dateStr.trim();
    const parsedMs = Date.parse(`${clean}T21:00:00Z`);
    if (!Number.isFinite(parsedMs)) {
      return null;
    }
    return {
      sessionDate: clean,
      sourceTimestamp: new Date(parsedMs).toISOString(),
    };
  }

  private async performAlphaVantageFetch(apiKey: string): Promise<MarketAsset[]> {
    const authBatch = this.quotaGuard.authorize(
      'alpha_vantage',
      LIVE_ALPHA_VANTAGE_SYMBOLS.length
    );
    if (!authBatch.allowed) {
      throw makeCodedError(
        authBatch.reason ?? 'Quota Alpha Vantage atteint. Réessayez ultérieurement.',
        'RATE_LIMITED'
      );
    }

    const results: MarketAsset[] = [];
    const rejectedReasons: string[] = [];

    for (const target of LIVE_ALPHA_VANTAGE_SYMBOLS) {
      const authSingle = this.quotaGuard.authorize('alpha_vantage', 1);
      if (!authSingle.allowed) {
        throw makeCodedError(
          authSingle.reason ?? 'Quota Alpha Vantage atteint. Réessayez ultérieurement.',
          'RATE_LIMITED'
        );
      }

      const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(target.avSymbol)}&outputsize=compact&apikey=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        this.quotaGuard.consume('alpha_vantage', 1);
        const resp = await fetch(url, { signal: controller.signal });
        if (resp.status === 429) {
          this.quotaGuard.recordUpstreamRateLimited(
            'alpha_vantage',
            'Limite de requêtes Alpha Vantage atteinte (HTTP 429).'
          );
          throw makeCodedError(
            'Limite de requêtes Alpha Vantage atteinte (HTTP 429).',
            'RATE_LIMITED'
          );
        }
        if (resp.status === 401 || resp.status === 403) {
          throw makeCodedError(`Clé API Alpha Vantage refusée (HTTP ${resp.status}).`, 'AUTH_ERROR');
        }
        if (!resp.ok) {
          throw makeCodedError(
            `Erreur fournisseur marché mondial (HTTP ${resp.status}).`,
            'UPSTREAM_ERROR'
          );
        }
        const json = (await resp.json()) as Record<string, unknown>;
        if (json['Note'] || json['Information']) {
          this.quotaGuard.recordUpstreamRateLimited(
            'alpha_vantage',
            'Quota Alpha Vantage atteint (message fournisseur Note/Information).'
          );
          throw makeCodedError('Quota Alpha Vantage atteint. Réessayez ultérieurement.', 'RATE_LIMITED');
        }
        if (json['Error Message']) {
          throw makeCodedError(
            `Symbole invalide ou rejeté par Alpha Vantage (${target.symbol}).`,
            'INVALID_SYMBOL'
          );
        }

        const fetchedAt = new Date().toISOString();
        const dailySeries = json['Time Series (Daily)'] as
          | Record<string, Record<string, string>>
          | undefined;

        let candidate: MarketAsset | null = null;

        if (dailySeries && typeof dailySeries === 'object') {
          const sortedDates = Object.keys(dailySeries).sort((a, b) => a.localeCompare(b));
          const recentDates = sortedDates.slice(-30);
          if (recentDates.length > 0) {
            const latestDate = recentDates[recentDates.length - 1];
            const parsedDate = this.parseStrictTradingDay(latestDate);
            if (!parsedDate) {
              rejectedReasons.push(`${target.symbol}: date de séance invalide (« ${latestDate} »).`);
              continue;
            }
            const prevDate = recentDates.length > 1 ? recentDates[recentDates.length - 2] : null;
            const latestBar = dailySeries[latestDate];
            const prevBar = prevDate ? dailySeries[prevDate] : undefined;

            const price = Number(latestBar['4. close']);
            const prevClose = prevBar ? Number(prevBar['4. close']) : price;
            const change = Number((price - prevClose).toFixed(4));
            const changePercent =
              prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0;
            const dayHigh = Number(latestBar['2. high']);
            const dayLow = Number(latestBar['3. low']);
            const volumeRaw = Number(latestBar['5. volume'] ?? 0);

            const history: PricePoint[] = recentDates.map((dateStr) => {
              const bar = dailySeries[dateStr];
              const closeVal = Number(bar['4. close']);
              const volVal = Number(bar['5. volume']);
              return {
                date: dateStr,
                value: Number.isFinite(closeVal) ? Number(closeVal.toFixed(2)) : NaN,
                ...(Number.isFinite(volVal) ? { volume: volVal } : {}),
              };
            });

            candidate = {
              symbol: target.symbol,
              name: target.name,
              region: 'GLOBAL',
              exchange: target.exchange,
              category: target.category,
              currency: 'USD',
              price,
              change,
              changePercent,
              dayHigh: Number.isFinite(dayHigh) ? dayHigh : price,
              dayLow: Number.isFinite(dayLow) ? dayLow : price,
              volumeLabel:
                Number.isFinite(volumeRaw) && volumeRaw > 0
                  ? `${volumeRaw.toLocaleString('fr-FR')} titres`
                  : 'N/D',
              sector: target.sector,
              isDemo: false,
              provider: 'Alpha Vantage',
              dataType: 'end_of_day_bar',
              freshnessStatus: 'END_OF_DAY',
              dataSourceLabel: `Alpha Vantage TIME_SERIES_DAILY (Clôture ${parsedDate.sessionDate})`,
              sessionDate: parsedDate.sessionDate,
              sourceTimestamp: parsedDate.sourceTimestamp,
              fetchedAt,
              lastUpdated: parsedDate.sourceTimestamp,
              sourceUrl: ALPHA_VANTAGE_DOC_URL,
              history,
            };
          }
        } else {
          const quote = json['Global Quote'] as Record<string, string> | undefined;
          if (quote && quote['05. price']) {
            const latestDay = quote['07. latest trading day'];
            const parsedDate = this.parseStrictTradingDay(latestDay);
            if (!parsedDate) {
              rejectedReasons.push(
                `${target.symbol}: date de séance absente ou invalide dans Global Quote.`
              );
              continue;
            }
            const price = Number(quote['05. price']);
            const change = Number(quote['09. change'] ?? 0);
            const changePct = Number((quote['10. change percent'] ?? '0%').replace('%', ''));
            candidate = {
              symbol: target.symbol,
              name: target.name,
              region: 'GLOBAL',
              exchange: target.exchange,
              category: target.category,
              currency: 'USD',
              price,
              change,
              changePercent: Number.isFinite(changePct) ? changePct : 0,
              dayHigh: Number(quote['03. high'] ?? price),
              dayLow: Number(quote['04. low'] ?? price),
              volumeLabel: quote['06. volume'] ?? 'N/D',
              sector: target.sector,
              isDemo: false,
              provider: 'Alpha Vantage',
              dataType: 'end_of_day_bar',
              freshnessStatus: 'END_OF_DAY',
              dataSourceLabel: `Alpha Vantage Global Quote (${parsedDate.sessionDate})`,
              sessionDate: parsedDate.sessionDate,
              sourceTimestamp: parsedDate.sourceTimestamp,
              fetchedAt,
              lastUpdated: parsedDate.sourceTimestamp,
              sourceUrl: ALPHA_VANTAGE_DOC_URL,
              history: [{ date: parsedDate.sessionDate, value: price }],
            };
          }
        }

        if (!candidate) continue;

        const validation = validateMarketAsset(candidate);
        candidate.validationStatus = validation.status;
        candidate.validationIssues = validation.issues;

        if (validation.status === 'REJECTED') {
          rejectedReasons.push(`${target.symbol}: ${validation.issues.join(' ; ')}`);
          continue;
        }

        results.push(candidate);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw makeCodedError('Délai dépassé lors de l’appel Alpha Vantage.', 'TIMEOUT');
        }
        throw sanitizeExternalError(err, 'Erreur lors de l’appel Alpha Vantage.', [apiKey]);
      } finally {
        clearTimeout(timeout);
      }
    }

    if (results.length === 0) {
      if (rejectedReasons.length > 0) {
        throw makeCodedError(
          `Données de marché rejetées par validation (${rejectedReasons.join(' | ')}). Aucune substitution démo effectuée.`,
          'DATA_VALIDATION_FAILED'
        );
      }
      throw makeCodedError(
        'Aucune cotation valide retournée par Alpha Vantage (vérifiez MARKET_DATA_API_KEY ou le quota).',
        'INVALID_SYMBOL'
      );
    }

    return results;
  }

  getCacheInfo(): { cached: boolean; fetchedAt: string | null; cacheAgeSeconds: number | null } {
    if (!this.liveCache) {
      return { cached: false, fetchedAt: null, cacheAgeSeconds: null };
    }
    return {
      cached: true,
      fetchedAt: this.liveCache.fetchedAtIso,
      cacheAgeSeconds: Math.max(0, Math.round((Date.now() - this.liveCache.fetchedAtMs) / 1000)),
    };
  }

  async fetchLiveAssets(apiKey: string, cacheTtlSeconds = 60): Promise<MarketAsset[]> {
    const nowMs = Date.now();
    const ttlMs = Math.max(10, cacheTtlSeconds) * 1000;
    if (this.liveCache && nowMs - this.liveCache.fetchedAtMs < ttlMs) {
      return this.liveCache.assets.map((asset) => ({
        ...asset,
        freshnessStatus: 'CACHED',
      }));
    }

    if (!this.inFlightFetch) {
      this.inFlightFetch = this.performAlphaVantageFetch(apiKey)
        .then((assets) => {
          const syncedAt = new Date().toISOString();
          const now = Date.now();
          this.lastSuccessSyncAt = syncedAt;
          this.liveCache = { fetchedAtMs: now, fetchedAtIso: syncedAt, assets };
          this.lastValidSnapshot = { fetchedAtMs: now, fetchedAtIso: syncedAt, assets };
          return assets;
        })
        .finally(() => {
          this.inFlightFetch = null;
        });
    }

    try {
      return await this.inFlightFetch;
    } catch (err) {
      if (this.lastValidSnapshot) {
        const reason = err instanceof Error ? err.message : 'Erreur temporaire fournisseur marché';
        return this.lastValidSnapshot.assets.map((asset) => ({
          ...asset,
          freshnessStatus: 'CACHED',
          isStale: true,
          staleReason: reason,
        }));
      }
      throw err;
    }
  }
}
