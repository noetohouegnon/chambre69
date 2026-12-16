import type { MarketAsset } from '../../../shared/types.ts';

const OPEN_ER_EUR_URL = 'https://open.er-api.com/v6/latest/EUR';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface OpenErResponse {
  result?: string;
  time_last_update_utc?: string;
  time_last_update_unix?: number;
  base_code?: string;
  rates?: Record<string, number>;
}

const TARGET_PAIRS: Array<{
  symbol: string;
  name: string;
  base: 'USD' | 'EUR';
  quote: string;
  region: MarketAsset['region'];
  geographicRegion: MarketAsset['geographicRegion'];
  country: string;
  exchangeCode: string;
}> = [
  {
    symbol: 'USDNGN',
    name: 'Dollar US / Naira nigérian',
    base: 'USD',
    quote: 'NGN',
    region: 'NGX',
    geographicRegion: 'AFRICA',
    country: 'Nigeria',
    exchangeCode: 'NGX',
  },
  {
    symbol: 'EURNGN',
    name: 'Euro / Naira nigérian',
    base: 'EUR',
    quote: 'NGN',
    region: 'NGX',
    geographicRegion: 'AFRICA',
    country: 'Nigeria',
    exchangeCode: 'NGX',
  },
  {
    symbol: 'USDKES',
    name: 'Dollar US / Shilling kényan',
    base: 'USD',
    quote: 'KES',
    region: 'GLOBAL',
    geographicRegion: 'AFRICA',
    country: 'Kenya',
    exchangeCode: 'NSE_KE',
  },
  {
    symbol: 'USDGHS',
    name: 'Dollar US / Cedi ghanéen',
    base: 'USD',
    quote: 'GHS',
    region: 'GLOBAL',
    geographicRegion: 'AFRICA',
    country: 'Ghana',
    exchangeCode: 'GSE',
  },
  {
    symbol: 'USDEGP',
    name: 'Dollar US / Livre égyptienne',
    base: 'USD',
    quote: 'EGP',
    region: 'GLOBAL',
    geographicRegion: 'AFRICA',
    country: 'Égypte',
    exchangeCode: 'EGX',
  },
  {
    symbol: 'USDMAD',
    name: 'Dollar US / Dirham marocain',
    base: 'USD',
    quote: 'MAD',
    region: 'GLOBAL',
    geographicRegion: 'AFRICA',
    country: 'Maroc',
    exchangeCode: 'CSE',
  },
  {
    symbol: 'EURXOF',
    name: 'Euro / Franc CFA (UEMOA)',
    base: 'EUR',
    quote: 'XOF',
    region: 'BRVM',
    geographicRegion: 'AFRICA',
    country: 'Zone UEMOA',
    exchangeCode: 'BRVM',
  },
];

export class OpenExchangeRatesAdapter {
  private cache: { expiresAtMs: number; fetchedAt: string; assets: MarketAsset[] } | null = null;

  clearCache(): void {
    this.cache = null;
  }

  async fetchAfricanFxAssets(
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
  ): Promise<{ assets: MarketAsset[]; status: 'DELAYED' | 'CACHED' | 'UNAVAILABLE'; fetchedAt: string }> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (this.cache && this.cache.expiresAtMs > nowMs) {
      return { assets: this.cache.assets, status: 'CACHED', fetchedAt: this.cache.fetchedAt };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetchImpl(OPEN_ER_EUR_URL, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'GreensPlatform/1.0' },
      });
      if (!res.ok) {
        return { assets: this.cache?.assets ?? [], status: this.cache ? 'CACHED' : 'UNAVAILABLE', fetchedAt: nowIso };
      }
      const data = (await res.json()) as OpenErResponse;
      if (data.result !== 'success' || !data.rates || typeof data.rates.USD !== 'number') {
        return { assets: this.cache?.assets ?? [], status: this.cache ? 'CACHED' : 'UNAVAILABLE', fetchedAt: nowIso };
      }

      const eurUsd = data.rates.USD;
      const asOfIso =
        typeof data.time_last_update_unix === 'number'
          ? new Date(data.time_last_update_unix * 1000).toISOString()
          : nowIso;
      const sessionDate = asOfIso.slice(0, 10);

      const assets: MarketAsset[] = [];
      for (const pair of TARGET_PAIRS) {
        const eurToQuote = data.rates[pair.quote];
        if (typeof eurToQuote !== 'number' || !Number.isFinite(eurToQuote) || eurToQuote <= 0) {
          continue;
        }
        const rawRate = pair.base === 'EUR' ? eurToQuote : eurToQuote / eurUsd;
        const rate = Number(rawRate.toFixed(pair.quote === 'XOF' ? 3 : 4));
        assets.push({
          symbol: pair.symbol,
          name: pair.name,
          region: pair.region,
          exchange: 'ExchangeRate-API (Open FX)',
          exchangeCode: pair.exchangeCode,
          country: pair.country,
          geographicRegion: pair.geographicRegion,
          category: 'DEVISE',
          currency: pair.quote,
          price: rate,
          change: 0,
          changePercent: 0,
          dayHigh: rate,
          dayLow: rate,
          volumeLabel: 'Taux spot journalier',
          sector: 'Devises / FX',
          isDemo: false,
          dataSourceLabel: 'Rates By Exchange Rate API (open.er-api.com)',
          provider: 'ExchangeRate-API Open Access',
          lastUpdated: asOfIso,
          sessionDate,
          sourceTimestamp: asOfIso,
          fetchedAt: nowIso,
          dataType: 'fx_rate',
          freshnessStatus: 'DELAYED',
          dataStatus: 'DELAYED',
          validationStatus: 'VALID',
          sourceUrl: 'https://www.exchangerate-api.com',
          interval: '1D',
          history: [{ date: sessionDate, value: rate }],
        });
      }

      if (assets.length > 0) {
        this.cache = { expiresAtMs: nowMs + CACHE_TTL_MS, fetchedAt: nowIso, assets };
      }
      return { assets, status: assets.length > 0 ? 'DELAYED' : 'UNAVAILABLE', fetchedAt: nowIso };
    } catch {
      return { assets: this.cache?.assets ?? [], status: this.cache ? 'CACHED' : 'UNAVAILABLE', fetchedAt: nowIso };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const defaultOpenExchangeRatesAdapter = new OpenExchangeRatesAdapter();
