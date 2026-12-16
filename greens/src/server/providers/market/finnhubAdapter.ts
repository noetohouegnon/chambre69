import type { MarketAsset, ProviderCoverageInfo } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';
import { validateMarketAsset } from './marketDataValidator.ts';
import { defaultMarketQuotaGuard, type MarketQuotaGuard } from './marketQuotaGuard.ts';

function makeCodedError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

/**
 * Connecteur Finnhub (offre gratuite : 60 req/min, sans carte requise).
 * Bloqué pour l'affichage public par défaut sans FINNHUB_COMMERCIAL_LICENSE=true.
 */
export class FinnhubAdapter {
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
    return Boolean(process.env.FINNHUB_API_KEY?.trim());
  }

  isPublicDisplayAllowed(): boolean {
    return process.env.FINNHUB_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
  }

  getCoverage(): ProviderCoverageInfo {
    const configured = this.isConfigured();
    const displayAllowed = this.isPublicDisplayAllowed();
    return {
      exchangeOrScope: 'GLOBAL',
      connected: configured && displayAllowed,
      isDemo: false,
      coverageStatus: configured && displayAllowed ? 'partial_live' : 'unconnected',
      freshnessStatus: configured && displayAllowed ? 'DELAYED' : 'UNAVAILABLE',
      freshnessLabel:
        configured && displayAllowed
          ? 'Finnhub (60 req/min · Licence opt-in)'
          : configured
            ? 'Finnhub configuré mais restreint (FINNHUB_COMMERCIAL_LICENSE=false)'
            : 'FINNHUB_API_KEY non configurée',
      lastSyncAt: 'Sur demande',
      supportedSymbolsCount: configured && displayAllowed ? 10 : 0,
      totalTrackedCount: 10,
      licenseRestriction:
        'Offre gratuite Finnhub (60 req/min) limitée aux données US en usage personnel/non commercial sans licence.',
      note: configured
        ? displayAllowed
          ? 'Connecteur Finnhub actif avec licence commerciale opt-in.'
          : 'Clé Finnhub détectée mais affichage public désactivé par conformité.'
        : 'FINNHUB_API_KEY absente côté serveur.',
    };
  }

  async fetchQuote(
    symbol: string,
    options: { allowInternalDiagnostic?: boolean; apiKey?: string } = {}
  ): Promise<MarketAsset> {
    if (!this.isPublicDisplayAllowed() && !options.allowInternalDiagnostic) {
      throw makeCodedError(
        'Accès public Finnhub restreint : définissez FINNHUB_COMMERCIAL_LICENSE=true uniquement si vous disposez d’une licence adaptée.',
        'DISPLAY_RESTRICTED'
      );
    }

    const apiKey = options.apiKey?.trim() || process.env.FINNHUB_API_KEY?.trim();
    if (!apiKey) {
      throw makeCodedError('FINNHUB_API_KEY absente côté serveur.', 'PROVIDER_NOT_CONFIGURED');
    }

    const auth = this.quotaGuard.authorize('finnhub', 1);
    if (!auth.allowed) {
      throw makeCodedError(auth.reason ?? 'Quota Finnhub atteint.', 'RATE_LIMITED');
    }

    const cleanSymbol = symbol.trim().toUpperCase();
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(cleanSymbol)}&token=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      this.quotaGuard.consume('finnhub', 1);
      const resp = await this.fetchImpl(url, { signal: controller.signal });
      if (resp.status === 429) {
        this.quotaGuard.recordUpstreamRateLimited('finnhub', 'Limite Finnhub atteinte (HTTP 429).');
        throw makeCodedError('Limite Finnhub atteinte (HTTP 429).', 'RATE_LIMITED');
      }
      if (!resp.ok) {
        throw makeCodedError(`Erreur Finnhub (HTTP ${resp.status}).`, 'UPSTREAM_ERROR');
      }

      const json = (await resp.json()) as {
        c?: number;
        d?: number;
        dp?: number;
        h?: number;
        l?: number;
        pc?: number;
        t?: number;
      };

      const price = Number(json.c);
      const unixSec = Number(json.t);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(unixSec) || unixSec <= 0) {
        throw makeCodedError(
          `Cotation Finnhub absente ou invalide pour ${cleanSymbol}.`,
          'DATA_VALIDATION_FAILED'
        );
      }

      const sourceTimestamp = new Date(unixSec * 1000).toISOString();
      const sessionDate = sourceTimestamp.slice(0, 10);
      const fetchedAt = new Date().toISOString();
      const prevClose = Number(json.pc ?? price);
      const change = Number(json.d ?? (Number.isFinite(prevClose) ? price - prevClose : 0));
      const changePercent = Number(json.dp ?? 0);

      const asset: MarketAsset = {
        symbol: cleanSymbol,
        name: cleanSymbol,
        region: 'GLOBAL',
        exchange: 'US / Global',
        category: 'ACTION',
        currency: 'USD',
        price,
        change: Number.isFinite(change) ? Number(change.toFixed(4)) : 0,
        changePercent: Number.isFinite(changePercent) ? Number(changePercent.toFixed(2)) : 0,
        dayHigh: Number.isFinite(Number(json.h)) && Number(json.h) > 0 ? Number(json.h) : price,
        dayLow: Number.isFinite(Number(json.l)) && Number(json.l) > 0 ? Number(json.l) : price,
        volumeLabel: 'N/D',
        isDemo: false,
        provider: 'Finnhub',
        dataType: 'delayed' as unknown as MarketAsset['dataType'],
        freshnessStatus: 'DELAYED',
        dataStatus: 'DELAYED',
        dataSourceLabel: `Finnhub (${sessionDate})`,
        sessionDate,
        sourceTimestamp,
        fetchedAt,
        lastUpdated: sourceTimestamp,
        sourceUrl: 'https://finnhub.io/docs/api/quote',
        history: [{ date: sessionDate, value: price }],
      };
      asset.dataType = 'intraday_quote';

      const validation = validateMarketAsset(asset);
      asset.validationStatus = validation.status;
      asset.validationIssues = validation.issues;
      if (validation.status === 'REJECTED') {
        throw makeCodedError(
          `Donnée Finnhub rejetée (${validation.issues.join(' ; ')}).`,
          'DATA_VALIDATION_FAILED'
        );
      }
      return asset;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw makeCodedError('Délai dépassé lors de l’appel Finnhub.', 'TIMEOUT');
      }
      throw sanitizeExternalError(err, 'Erreur lors de l’appel Finnhub.', [apiKey]);
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const defaultFinnhubAdapter = new FinnhubAdapter();
