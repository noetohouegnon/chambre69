import type { MarketAsset, PricePoint } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { validateMarketAsset } from './marketDataValidator.ts';

/**
 * Adaptateur FRED (Federal Reserve Bank of St. Louis) — 0 FCFA, sans clé API.
 *
 * Source : export CSV public `https://fred.stlouisfed.org/graph/fredgraph.csv?id=<SERIE>`.
 * Données : CLÔTURES JOURNALIÈRES officielles (jamais du temps réel), publiées avec
 * un décalage d'un jour ouvré environ. Chaque actif est marqué `END_OF_DAY`.
 *
 * Droits : les séries d'indices (S&P 500, Dow Jones, Nasdaq, Nikkei) appartiennent à
 * leurs éditeurs ; FRED en autorise la consultation pour un usage personnel / non
 * commercial. Les séries pétrole et gaz (EIA) sont du domaine public américain.
 */

interface FredSeriesDescriptor {
  seriesId: string;
  symbol: string;
  name: string;
  category: MarketAsset['category'];
  exchange: string;
  exchangeCode: string;
  country: string;
  geographicRegion: MarketAsset['geographicRegion'];
  currency: string;
  unitLabel: string;
  rights: string;
}

export const FRED_TRACKED_SERIES: FredSeriesDescriptor[] = [
  {
    seriesId: 'SP500',
    symbol: 'SP500',
    name: 'S&P 500 (clôture)',
    category: 'INDICE',
    exchange: 'NYSE / Nasdaq (indice S&P DJI)',
    exchangeCode: 'NYSE',
    country: 'États-Unis',
    geographicRegion: 'NORTH_AMERICA',
    currency: 'USD',
    unitLabel: 'points',
    rights: '© S&P Dow Jones Indices — usage personnel via FRED',
  },
  {
    seriesId: 'DJIA',
    symbol: 'DJIA',
    name: 'Dow Jones Industrial Average (clôture)',
    category: 'INDICE',
    exchange: 'NYSE (indice S&P DJI)',
    exchangeCode: 'NYSE',
    country: 'États-Unis',
    geographicRegion: 'NORTH_AMERICA',
    currency: 'USD',
    unitLabel: 'points',
    rights: '© S&P Dow Jones Indices — usage personnel via FRED',
  },
  {
    seriesId: 'NASDAQCOM',
    symbol: 'NASDAQCOM',
    name: 'Nasdaq Composite (clôture)',
    category: 'INDICE',
    exchange: 'NASDAQ Stock Market',
    exchangeCode: 'NASDAQ',
    country: 'États-Unis',
    geographicRegion: 'NORTH_AMERICA',
    currency: 'USD',
    unitLabel: 'points',
    rights: '© Nasdaq, Inc. — usage personnel via FRED',
  },
  {
    seriesId: 'NIKKEI225',
    symbol: 'NIKKEI225',
    name: 'Nikkei 225 (clôture)',
    category: 'INDICE',
    exchange: 'Tokyo Stock Exchange',
    exchangeCode: 'XTKS',
    country: 'Japon',
    geographicRegion: 'ASIA_PACIFIC',
    currency: 'JPY',
    unitLabel: 'points',
    rights: '© Nikkei Inc. — usage personnel via FRED',
  },
  {
    seriesId: 'DCOILWTICO',
    symbol: 'WTI',
    name: 'Pétrole brut WTI — Cushing (spot, clôture)',
    category: 'MATIERE_PREMIERE',
    exchange: 'EIA (prix spot)',
    exchangeCode: 'COMMODITIES',
    country: 'États-Unis',
    geographicRegion: 'NORTH_AMERICA',
    currency: 'USD',
    unitLabel: 'USD/baril',
    rights: 'U.S. Energy Information Administration — domaine public',
  },
  {
    seriesId: 'DCOILBRENTEU',
    symbol: 'BRENT',
    name: 'Pétrole brut Brent — Europe (spot, clôture)',
    category: 'MATIERE_PREMIERE',
    exchange: 'EIA (prix spot)',
    exchangeCode: 'COMMODITIES',
    country: 'Europe',
    geographicRegion: 'EUROPE',
    currency: 'USD',
    unitLabel: 'USD/baril',
    rights: 'U.S. Energy Information Administration — domaine public',
  },
  {
    seriesId: 'DHHNGSP',
    symbol: 'NATGAS',
    name: 'Gaz naturel Henry Hub (spot, clôture)',
    category: 'MATIERE_PREMIERE',
    exchange: 'EIA (prix spot)',
    exchangeCode: 'COMMODITIES',
    country: 'États-Unis',
    geographicRegion: 'NORTH_AMERICA',
    currency: 'USD',
    unitLabel: 'USD/MMBtu',
    rights: 'U.S. Energy Information Administration — domaine public',
  },
];

function makeCodedError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

/** Parse un export CSV FRED (« observation_date,SERIE »). Les valeurs manquantes (« . » ou vide) sont ignorées. */
export function parseFredCsv(csv: string, seriesId: string): PricePoint[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const valueIdx = header.findIndex((h) => h.toUpperCase() === seriesId.toUpperCase());
  const dateIdx = header.findIndex((h) => /date/i.test(h));
  if (valueIdx < 0 || dateIdx < 0) {
    throw makeCodedError(`En-tête CSV FRED inattendu pour ${seriesId}.`, 'DATA_VALIDATION_FAILED');
  }
  const points: PricePoint[] = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(',');
    const date = cols[dateIdx]?.trim();
    const raw = cols[valueIdx]?.trim();
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !raw || raw === '.') continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) continue;
    points.push({ date, value });
  }
  points.sort((a, b) => a.date.localeCompare(b.date));
  return points;
}

export function buildFredAsset(
  desc: FredSeriesDescriptor,
  history: PricePoint[],
  fetchedAt: string
): MarketAsset | null {
  if (history.length < 2) return null;
  const last = history[history.length - 1];
  const prev = history[history.length - 2];
  const change = Number((last.value - prev.value).toFixed(4));
  const changePercent = Number(((change / prev.value) * 100).toFixed(2));
  const recent = history.slice(-5).map((p) => p.value);
  const sourceTimestamp = `${last.date}T21:00:00.000Z`;
  const asset: MarketAsset = {
    symbol: desc.symbol,
    name: desc.name,
    region: 'GLOBAL',
    exchange: desc.exchange,
    exchangeCode: desc.exchangeCode,
    country: desc.country,
    geographicRegion: desc.geographicRegion,
    category: desc.category,
    currency: desc.currency,
    price: last.value,
    change,
    changePercent,
    // FRED ne publie qu'une valeur par jour : plus haut / plus bas sur 5 séances.
    dayHigh: Math.max(...recent),
    dayLow: Math.min(...recent),
    volumeLabel: 'Non publié par FRED',
    sector: `Clôture journalière (${desc.unitLabel})`,
    isDemo: false,
    provider: 'FRED — Federal Reserve Bank of St. Louis',
    dataType: 'end_of_day_bar',
    freshnessStatus: 'END_OF_DAY',
    dataStatus: 'HISTORICAL',
    dataSourceLabel: `FRED ${desc.seriesId} (clôture du ${last.date}) · ${desc.rights}`,
    sessionDate: last.date,
    sourceTimestamp,
    fetchedAt,
    lastUpdated: sourceTimestamp,
    sourceUrl: `https://fred.stlouisfed.org/series/${desc.seriesId}`,
    interval: '1D',
    history: history.slice(-300),
  };
  const validation = validateMarketAsset(asset);
  asset.validationStatus = validation.status;
  asset.validationIssues = validation.issues;
  return validation.status === 'REJECTED' ? null : asset;
}

interface FredSnapshot {
  fetchedAtMs: number;
  assets: MarketAsset[];
  errors: string[];
}

export class FredMarketAdapter {
  private readonly fetchImpl: typeof fetch;
  private cache: FredSnapshot | null = null;
  private lastValid: FredSnapshot | null = null;
  private inFlight: Promise<FredSnapshot> | null = null;
  private readonly timeoutMs: number;

  constructor(
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
    timeoutMs = Number(process.env.FRED_TIMEOUT_MS) || 25000
  ) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  isEnabled(): boolean {
    const flag = process.env.FRED_ENABLED?.trim().toLowerCase();
    // Sous `node --test`, aucun appel réseau implicite : activation explicite requise.
    if (process.env.NODE_TEST_CONTEXT && flag !== 'true') return false;
    return flag !== 'false';
  }

  clearCache(): void {
    this.cache = null;
    this.lastValid = null;
    this.inFlight = null;
  }

  private async fetchSeries(desc: FredSeriesDescriptor): Promise<PricePoint[]> {
    const start = new Date(Date.now() - 450 * 86400_000).toISOString().slice(0, 10);
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${desc.seriesId}&cosd=${start}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await this.fetchImpl(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'GREENS-local/1.0', Accept: 'text/csv' },
      });
      if (resp.status === 429) throw makeCodedError('FRED : limite de requêtes atteinte (HTTP 429).', 'RATE_LIMITED');
      if (!resp.ok) throw makeCodedError(`FRED ${desc.seriesId} : HTTP ${resp.status}.`, 'UPSTREAM_ERROR');
      const text = await resp.text();
      return parseFredCsv(text, desc.seriesId);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw makeCodedError(`FRED ${desc.seriesId} : délai dépassé.`, 'TIMEOUT');
      }
      throw sanitizeExternalError(err, `Erreur FRED ${desc.seriesId}.`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchAll(): Promise<FredSnapshot> {
    const fetchedAt = new Date().toISOString();
    const results = await Promise.allSettled(FRED_TRACKED_SERIES.map((d) => this.fetchSeries(d)));
    const assets: MarketAsset[] = [];
    const errors: string[] = [];
    results.forEach((r, i) => {
      const desc = FRED_TRACKED_SERIES[i];
      if (r.status === 'rejected') {
        errors.push(r.reason instanceof Error ? r.reason.message : `FRED ${desc.seriesId} indisponible.`);
        return;
      }
      const asset = buildFredAsset(desc, r.value, fetchedAt);
      if (asset) assets.push(asset);
      else errors.push(`FRED ${desc.seriesId} : série insuffisante ou rejetée par la validation.`);
    });
    if (assets.length === 0) {
      throw makeCodedError(`Aucune série FRED disponible (${errors.join(' | ')}).`, 'UPSTREAM_ERROR');
    }
    return { fetchedAtMs: Date.now(), assets, errors };
  }

  /**
   * Retourne les clôtures FRED. Cache de 6 h minimum (données journalières) ; en cas de panne,
   * la dernière copie valide est renvoyée marquée `CACHED` + `isStale`.
   */
  async fetchAssets(cacheTtlSeconds = 21600): Promise<{
    assets: MarketAsset[];
    status: 'HISTORICAL' | 'CACHED' | 'DISABLED' | 'ERROR';
    error?: string;
  }> {
    if (!this.isEnabled()) {
      return { assets: [], status: 'DISABLED', error: 'FRED désactivé (FRED_ENABLED=false).' };
    }
    const ttlMs = Math.max(3600, cacheTtlSeconds) * 1000;
    if (this.cache && Date.now() - this.cache.fetchedAtMs < ttlMs) {
      return { assets: this.cache.assets, status: 'HISTORICAL' };
    }
    if (!this.inFlight) {
      this.inFlight = this.fetchAll()
        .then((snap) => {
          this.cache = snap;
          this.lastValid = snap;
          return snap;
        })
        .finally(() => {
          this.inFlight = null;
        });
    }
    try {
      const snap = await this.inFlight;
      return {
        assets: snap.assets,
        status: 'HISTORICAL',
        ...(snap.errors.length ? { error: snap.errors.join(' | ') } : {}),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'FRED indisponible.';
      if (this.lastValid) {
        return {
          assets: this.lastValid.assets.map((a) => ({
            ...a,
            freshnessStatus: 'CACHED' as const,
            dataStatus: 'CACHED' as const,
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

  async getAssetBySymbol(symbol: string): Promise<MarketAsset | null> {
    const clean = symbol.trim().toUpperCase();
    if (!FRED_TRACKED_SERIES.some((d) => d.symbol === clean)) return null;
    const res = await this.fetchAssets();
    return res.assets.find((a) => a.symbol === clean) ?? null;
  }
}

export const defaultFredAdapter = new FredMarketAdapter();
