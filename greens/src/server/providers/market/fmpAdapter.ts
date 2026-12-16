import type { MarketAsset, PricePoint, ProviderCoverageInfo } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { validateMarketAsset } from './marketDataValidator.ts';
import { defaultMarketQuotaGuard, type MarketQuotaGuard } from './marketQuotaGuard.ts';

function makeCodedError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

/**
 * Connecteur Financial Modeling Prep (FMP) Starter Gratuit (250 req/jour EOD).
 * Soumis au garde-fou commercial FMP_COMMERCIAL_LICENSE=true pour l'affichage public.
 */
export class FmpAdapter {
  private readonly quotaGuard: MarketQuotaGuard;
  private readonly fetchImpl: typeof fetch;

  constructor(
    quotaGuard: MarketQuotaGuard = defaultMarketQuotaGuard,
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
  ) {
    this.quotaGuard = quotaGuard;
    this.fetchImpl = fetchImpl;
  }

  isConfigured(): boolean {
    return Boolean(process.env.FMP_API_KEY?.trim());
  }

  isPublicDisplayAllowed(): boolean {
    return process.env.FMP_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
  }

  getCoverage(): ProviderCoverageInfo {
    const configured = this.isConfigured();
    const displayAllowed = this.isPublicDisplayAllowed();
    return {
      exchangeOrScope: 'GLOBAL',
      connected: configured && displayAllowed,
      isDemo: false,
      coverageStatus: configured && displayAllowed ? 'partial_live' : 'unconnected',
      freshnessStatus: configured && displayAllowed ? 'END_OF_DAY' : 'UNAVAILABLE',
      freshnessLabel:
        configured && displayAllowed
          ? 'FMP (250 req/jour · EOD)'
          : configured
            ? 'FMP configuré mais restreint (FMP_COMMERCIAL_LICENSE=false)'
            : 'FMP_API_KEY non configurée',
      lastSyncAt: 'Sur demande',
      supportedSymbolsCount: configured && displayAllowed ? 10 : 0,
      totalTrackedCount: 10,
      licenseRestriction:
        'Plan gratuit Financial Modeling Prep (250 req/jour, EOD US) réservé à un usage personnel sans FMP_COMMERCIAL_LICENSE=true.',
      note: configured
        ? displayAllowed
          ? 'Connecteur FMP actif avec licence commerciale opt-in.'
          : 'Clé FMP détectée mais affichage public bloqué par conformité.'
        : 'FMP_API_KEY absente côté serveur.',
    };
  }

  async fetchEodQuote(
    symbol: string,
    options: { allowInternalDiagnostic?: boolean; apiKey?: string } = {}
  ): Promise<MarketAsset> {
    if (!this.isPublicDisplayAllowed() && !options.allowInternalDiagnostic) {
      throw makeCodedError(
        'Accès public FMP restreint : définissez FMP_COMMERCIAL_LICENSE=true uniquement avec une licence commerciale valide.',
        'DISPLAY_RESTRICTED'
      );
    }

    const apiKey = options.apiKey?.trim() || process.env.FMP_API_KEY?.trim();
    if (!apiKey) {
      throw makeCodedError('FMP_API_KEY absente côté serveur.', 'PROVIDER_NOT_CONFIGURED');
    }

    const auth = this.quotaGuard.authorize('fmp', 1);
    if (!auth.allowed) {
      throw makeCodedError(auth.reason ?? 'Quota FMP atteint.', 'RATE_LIMITED');
    }

    const cleanSymbol = symbol.trim().toUpperCase();
    const url = `https://financialmodelingprep.com/stable/historical-price-eod/light?symbol=${encodeURIComponent(cleanSymbol)}&apikey=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      this.quotaGuard.consume('fmp', 1);
      const resp = await this.fetchImpl(url, { signal: controller.signal });
      if (resp.status === 429) {
        this.quotaGuard.recordUpstreamRateLimited('fmp', 'Limite FMP atteinte (HTTP 429).');
        throw makeCodedError('Limite FMP atteinte (HTTP 429).', 'RATE_LIMITED');
      }
      if (!resp.ok) {
        throw makeCodedError(`Erreur FMP (HTTP ${resp.status}).`, 'UPSTREAM_ERROR');
      }

      const raw = (await resp.json()) as Array<{
        date?: string;
        price?: number;
        close?: number;
        volume?: number;
      }>;

      if (!Array.isArray(raw) || raw.length === 0) {
        throw makeCodedError(`Aucune série EOD FMP pour ${cleanSymbol}.`, 'DATA_VALIDATION_FAILED');
      }

      const sorted = [...raw]
        .filter((row) => typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(row.date))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .slice(-30);

      if (sorted.length === 0) {
        throw makeCodedError(`Dates EOD FMP invalides pour ${cleanSymbol}.`, 'DATA_VALIDATION_FAILED');
      }

      const latest = sorted[sorted.length - 1];
      const prev = sorted.length > 1 ? sorted[sorted.length - 2] : latest;
      const latestPrice = Number(latest.price ?? latest.close);
      const prevPrice = Number(prev.price ?? prev.close ?? latestPrice);
      const sessionDate = String(latest.date).slice(0, 10);
      const sourceTimestamp = `${sessionDate}T21:00:00.000Z`;
      const fetchedAt = new Date().toISOString();

      const history: PricePoint[] = sorted
        .map((row) => ({
          date: String(row.date).slice(0, 10),
          value: Number(row.price ?? row.close),
          ...(Number.isFinite(Number(row.volume)) ? { volume: Number(row.volume) } : {}),
        }))
        .filter((pt) => Number.isFinite(pt.value) && pt.value > 0);

      const change = Number((latestPrice - prevPrice).toFixed(4));
      const changePercent =
        prevPrice > 0 ? Number(((change / prevPrice) * 100).toFixed(2)) : 0;

      const asset: MarketAsset = {
        symbol: cleanSymbol,
        name: cleanSymbol,
        region: 'GLOBAL',
        exchange: 'US / FMP EOD',
        category: 'ACTION',
        currency: 'USD',
        price: latestPrice,
        change,
        changePercent,
        dayHigh: latestPrice,
        dayLow: latestPrice,
        volumeLabel: latest.volume ? `${Number(latest.volume).toLocaleString('fr-FR')} titres` : 'N/D',
        isDemo: false,
        provider: 'Financial Modeling Prep',
        dataType: 'end_of_day_bar',
        freshnessStatus: 'END_OF_DAY',
        dataStatus: 'HISTORICAL',
        dataSourceLabel: `FMP EOD (${sessionDate})`,
        sessionDate,
        sourceTimestamp,
        fetchedAt,
        lastUpdated: sourceTimestamp,
        sourceUrl: 'https://site.financialmodelingprep.com/developer/docs',
        history,
      };

      const validation = validateMarketAsset(asset);
      asset.validationStatus = validation.status;
      asset.validationIssues = validation.issues;
      if (validation.status === 'REJECTED') {
        throw makeCodedError(
          `Donnée FMP rejetée (${validation.issues.join(' ; ')}).`,
          'DATA_VALIDATION_FAILED'
        );
      }
      return asset;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw makeCodedError('Délai dépassé lors de l’appel FMP.', 'TIMEOUT');
      }
      throw sanitizeExternalError(err, 'Erreur lors de l’appel FMP.', [apiKey]);
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const defaultFmpAdapter = new FmpAdapter();
