import type { MarketAsset, PricePoint } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { validateMarketAsset } from './marketDataValidator.ts';
import { defaultMarketQuotaGuard, type MarketQuotaGuard } from './marketQuotaGuard.ts';

const EUR_XOF_FIXED_PARITY = 655.957;

interface CachedFxSnapshot {
  fetchedAtMs: number;
  fetchedAtIso: string;
  assets: MarketAsset[];
}

interface FxPairDescriptor {
  symbol: string;
  name: string;
  base: string;
  quote: string;
  country: string;
  geographicRegion: MarketAsset['geographicRegion'];
  fixedParityFromEur?: number;
}

const TRACKED_ECB_FX_PAIRS: FxPairDescriptor[] = [
  {
    symbol: 'EURUSD',
    name: 'Euro / Dollar US (BCE)',
    base: 'EUR',
    quote: 'USD',
    country: 'Zone Euro / États-Unis',
    geographicRegion: 'EUROPE',
  },
  {
    symbol: 'USDXOF',
    name: 'Dollar US / Franc CFA UEMOA (BCE + Parité fixe EUR/XOF)',
    base: 'USD',
    quote: 'XOF',
    country: 'UEMOA (BRVM)',
    geographicRegion: 'AFRICA',
    fixedParityFromEur: EUR_XOF_FIXED_PARITY,
  },
  {
    symbol: 'USDZAR',
    name: 'Dollar US / Rand Sud-Africain (BCE)',
    base: 'USD',
    quote: 'ZAR',
    country: 'Afrique du Sud (JSE)',
    geographicRegion: 'AFRICA',
  },
  {
    symbol: 'EURZAR',
    name: 'Euro / Rand Sud-Africain (BCE)',
    base: 'EUR',
    quote: 'ZAR',
    country: 'Afrique du Sud',
    geographicRegion: 'AFRICA',
  },
  {
    symbol: 'USDJPY',
    name: 'Dollar US / Yen Japonais (BCE)',
    base: 'USD',
    quote: 'JPY',
    country: 'Japon (TSE)',
    geographicRegion: 'ASIA_PACIFIC',
  },
  {
    symbol: 'USDGBP',
    name: 'Dollar US / Livre Sterling (BCE)',
    base: 'USD',
    quote: 'GBP',
    country: 'Royaume-Uni (LSE)',
    geographicRegion: 'EUROPE',
  },
  {
    symbol: 'USDCHF',
    name: 'Dollar US / Franc Suisse (BCE)',
    base: 'USD',
    quote: 'CHF',
    country: 'Suisse (SIX)',
    geographicRegion: 'EUROPE',
  },
  {
    symbol: 'USDCAD',
    name: 'Dollar US / Dollar Canadien (BCE)',
    base: 'USD',
    quote: 'CAD',
    country: 'Canada (TSX)',
    geographicRegion: 'NORTH_AMERICA',
  },
  {
    symbol: 'AUDUSD',
    name: 'Dollar Australien / Dollar US (BCE)',
    base: 'AUD',
    quote: 'USD',
    country: 'Australie (ASX)',
    geographicRegion: 'ASIA_PACIFIC',
  },
  {
    symbol: 'USDCNY',
    name: 'Dollar US / Yuan Renminbi (BCE)',
    base: 'USD',
    quote: 'CNY',
    country: 'Chine (SSE/SZSE)',
    geographicRegion: 'ASIA_PACIFIC',
  },
  {
    symbol: 'USDINR',
    name: 'Dollar US / Roupie Indienne (BCE)',
    base: 'USD',
    quote: 'INR',
    country: 'Inde (NSE)',
    geographicRegion: 'ASIA_PACIFIC',
  },
  {
    symbol: 'USDKRW',
    name: 'Dollar US / Won Sud-Coréen (BCE)',
    base: 'USD',
    quote: 'KRW',
    country: 'Corée du Sud (KRX)',
    geographicRegion: 'ASIA_PACIFIC',
  },
];

function computePairRate(
  desc: FxPairDescriptor,
  eurRates: Record<string, number>
): number | null {
  if (desc.base === 'EUR' && desc.quote === 'XOF') {
    return EUR_XOF_FIXED_PARITY;
  }
  const rateBase = desc.base === 'EUR' ? 1 : eurRates[desc.base];
  if (!Number.isFinite(rateBase) || rateBase <= 0) return null;

  if (desc.quote === 'XOF' && desc.fixedParityFromEur) {
    return Number((desc.fixedParityFromEur / rateBase).toFixed(4));
  }

  const rateQuote = desc.quote === 'EUR' ? 1 : eurRates[desc.quote];
  if (!Number.isFinite(rateQuote) || rateQuote <= 0) return null;

  return Number((rateQuote / rateBase).toFixed(4));
}

function makeCodedError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

/**
 * Adaptateur Frankfurter / Banque Centrale Européenne (Open Data MIT, 0 FCFA, aucune clé API).
 * Fournit des taux de change de référence BCE réels et un historique journalier sur 30 jours.
 */
export class FrankfurterMarketAdapter {
  private readonly quotaGuard: MarketQuotaGuard;
  private readonly fetchImpl: typeof fetch;
  private cache: CachedFxSnapshot | null = null;
  private lastValidSnapshot: CachedFxSnapshot | null = null;
  private inFlight: Promise<MarketAsset[]> | null = null;

  constructor(
    quotaGuard: MarketQuotaGuard = defaultMarketQuotaGuard,
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
  ) {
    this.quotaGuard = quotaGuard;
    this.fetchImpl = fetchImpl;
  }

  clearCache(): void {
    this.cache = null;
    this.lastValidSnapshot = null;
    this.inFlight = null;
  }

  private async fetchFromEcb(): Promise<MarketAsset[]> {
    const auth = this.quotaGuard.authorize('frankfurter_ecb', 1);
    if (!auth.allowed) {
      throw makeCodedError(auth.reason ?? 'Quota Frankfurter/BCE atteint.', 'RATE_LIMITED');
    }

    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 320 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const symbolsParam = 'USD,ZAR,JPY,GBP,CHF,CAD,AUD,CNY,INR,KRW';
    const url = `https://api.frankfurter.dev/v1/${startDate}..${endDate}?base=EUR&symbols=${symbolsParam}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      this.quotaGuard.consume('frankfurter_ecb', 1);
      const resp = await this.fetchImpl(url, { signal: controller.signal });
      if (!resp.ok) {
        throw makeCodedError(`Erreur API Frankfurter/BCE (HTTP ${resp.status}).`, 'UPSTREAM_ERROR');
      }

      const json = (await resp.json()) as {
        base?: string;
        start_date?: string;
        end_date?: string;
        rates?: Record<string, Record<string, number>>;
      };

      const ratesByDate = json.rates;
      if (!ratesByDate || typeof ratesByDate !== 'object') {
        throw makeCodedError('Réponse Frankfurter/BCE sans série de taux.', 'DATA_VALIDATION_FAILED');
      }

      const dates = Object.keys(ratesByDate).sort((a, b) => a.localeCompare(b));
      if (dates.length === 0) {
        throw makeCodedError('Série historique Frankfurter/BCE vide.', 'DATA_VALIDATION_FAILED');
      }

      const latestDate = dates[dates.length - 1];
      const prevDate = dates.length > 1 ? dates[dates.length - 2] : latestDate;
      const fetchedAt = new Date().toISOString();
      const sourceTimestamp = `${latestDate}T15:00:00.000Z`;

      const assets: MarketAsset[] = [];

      for (const desc of TRACKED_ECB_FX_PAIRS) {
        const history: PricePoint[] = [];
        for (const d of dates) {
          const val = computePairRate(desc, ratesByDate[d] ?? {});
          if (val !== null) {
            history.push({ date: d, value: val });
          }
        }
        const latestRate = computePairRate(desc, ratesByDate[latestDate] ?? {});
        const prevRate = computePairRate(desc, ratesByDate[prevDate] ?? {});
        if (latestRate === null || history.length === 0) continue;

        const change = prevRate !== null ? Number((latestRate - prevRate).toFixed(4)) : 0;
        const changePercent =
          prevRate !== null && prevRate > 0 ? Number(((change / prevRate) * 100).toFixed(2)) : 0;
        const values = history.map((h) => h.value);

        const asset: MarketAsset = {
          symbol: desc.symbol,
          name: desc.name,
          region: 'GLOBAL',
          exchange: 'ECB / Frankfurter',
          exchangeCode: 'ECB_FX',
          country: desc.country,
          geographicRegion: desc.geographicRegion,
          category: 'DEVISE',
          currency: desc.quote,
          price: latestRate,
          change,
          changePercent,
          dayHigh: Math.max(...values.slice(-5)),
          dayLow: Math.min(...values.slice(-5)),
          volumeLabel: 'Référence BCE (J)',
          sector: 'Change officiel BCE (0 FCFA)',
          isDemo: false,
          provider: 'Frankfurter / Banque Centrale Européenne',
          dataType: 'fx_rate',
          freshnessStatus: 'DELAYED',
          dataStatus: 'DELAYED',
          dataSourceLabel: `Frankfurter BCE (${latestDate}${desc.fixedParityFromEur ? ' · Parité fixe EUR/XOF' : ''})`,
          sessionDate: latestDate,
          sourceTimestamp,
          fetchedAt,
          lastUpdated: sourceTimestamp,
          sourceUrl: 'https://frankfurter.dev/',
          interval: '1D',
          history: history.slice(-260),
        };

        const validation = validateMarketAsset(asset);
        asset.validationStatus = validation.status;
        asset.validationIssues = validation.issues;
        if (validation.status !== 'REJECTED') {
          assets.push(asset);
        }
      }

      if (assets.length === 0) {
        throw makeCodedError('Aucune paire FX validée depuis Frankfurter/BCE.', 'DATA_VALIDATION_FAILED');
      }

      return assets;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw makeCodedError('Délai dépassé lors de la requête Frankfurter/BCE.', 'TIMEOUT');
      }
      throw sanitizeExternalError(err, 'Erreur Frankfurter/BCE.');
    } finally {
      clearTimeout(timeout);
    }
  }

  async fetchFxAssets(cacheTtlSeconds = 900): Promise<{
    assets: MarketAsset[];
    status: 'DELAYED' | 'CACHED' | 'UNAVAILABLE' | 'ERROR';
    error?: string;
  }> {
    const nowMs = Date.now();
    const ttlMs = Math.max(60, cacheTtlSeconds) * 1000;

    if (this.cache && nowMs - this.cache.fetchedAtMs < ttlMs) {
      return {
        assets: this.cache.assets.map((a) => ({
          ...a,
          freshnessStatus: 'CACHED',
          dataStatus: 'CACHED',
        })),
        status: 'CACHED',
      };
    }

    if (!this.inFlight) {
      this.inFlight = this.fetchFromEcb()
        .then((assets) => {
          const syncedAt = new Date().toISOString();
          const now = Date.now();
          this.cache = { fetchedAtMs: now, fetchedAtIso: syncedAt, assets };
          this.lastValidSnapshot = { fetchedAtMs: now, fetchedAtIso: syncedAt, assets };
          return assets;
        })
        .finally(() => {
          this.inFlight = null;
        });
    }

    try {
      const freshAssets = await this.inFlight;
      return { assets: freshAssets, status: 'DELAYED' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Flux Frankfurter/BCE indisponible.';
      if (this.lastValidSnapshot) {
        return {
          assets: this.lastValidSnapshot.assets.map((a) => ({
            ...a,
            freshnessStatus: 'CACHED',
            dataStatus: 'CACHED',
            isStale: true,
            staleReason: msg,
          })),
          status: 'CACHED',
          error: msg,
        };
      }
      return { assets: [], status: 'ERROR', error: msg };
    }
  }

  async getAssetBySymbol(symbol: string, cacheTtlSeconds = 900): Promise<MarketAsset | null> {
    const clean = symbol.trim().toUpperCase();
    const res = await this.fetchFxAssets(cacheTtlSeconds);
    return res.assets.find((a) => a.symbol.toUpperCase() === clean) ?? null;
  }
}

export const defaultFrankfurterAdapter = new FrankfurterMarketAdapter();
