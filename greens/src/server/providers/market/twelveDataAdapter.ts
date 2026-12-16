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
 * Adaptateur documenté et bridé pour Twelve Data (Plan Basic Gratuit).
 *
 * Limites officielles vérifiées :
 * - 8 crédits / minute et 800 crédits / jour maximum sur le plan Basic gratuit.
 * - Licence strictement personnelle / interne : l'affichage public ou commercial
 *   (distribution sur une interface publique ou produit SaaS) est interdit sur l'offre gratuite.
 *
 * Par défaut, cet adaptateur REFUSE tout affichage public dans GREENS tant que
 * TWELVE_DATA_COMMERCIAL_LICENSE !== 'true'. Il reste utilisable uniquement à des fins
 * de vérification interne ou de diagnostic si TWELVE_DATA_API_KEY est fournie.
 */
export class TwelveDataAdapter {
  private readonly quotaGuard: MarketQuotaGuard;

  constructor(quotaGuard: MarketQuotaGuard = defaultMarketQuotaGuard) {
    this.quotaGuard = quotaGuard;
  }

  isConfigured(): boolean {
    return Boolean(process.env.TWELVE_DATA_API_KEY?.trim());
  }

  isPublicDisplayAllowed(): boolean {
    return process.env.TWELVE_DATA_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
  }

  getCoverage(): ProviderCoverageInfo {
    const configured = this.isConfigured();
    const displayAllowed = this.isPublicDisplayAllowed();
    return {
      exchangeOrScope: 'GLOBAL',
      connected: configured && displayAllowed,
      isDemo: false,
      coverageStatus: configured && displayAllowed ? 'partial_live' : 'unconnected',
      freshnessStatus: displayAllowed ? 'DELAYED' : 'UNAVAILABLE',
      freshnessLabel: displayAllowed
        ? 'Twelve Data (Licence commerciale opt-in)'
        : 'Restreint — Affichage public interdit (Basic Gratuit)',
      lastSyncAt: 'Non utilisé en affichage public',
      supportedSymbolsCount: 0,
      totalTrackedCount: 0,
      licenseRestriction:
        'Plan Twelve Data Basic gratuit (8 crédits/min, 800/jour) limité à un usage interne/personnel ; affichage public interdit sans licence commerciale.',
      note: configured
        ? displayAllowed
          ? 'Clé Twelve Data configurée avec opt-in licence commerciale explicite.'
          : 'Clé Twelve Data détectée mais bloquée pour l’affichage UI GREENS (conformité non-display du plan gratuit).'
        : 'TWELVE_DATA_API_KEY non configurée (plan gratuit soumis à restriction non-display).',
    };
  }

  /**
   * Interroge un cours EOD Twelve Data uniquement si explicitement autorisé (test/diagnostic interne
   * ou licence commerciale activée), avec contrôle de quota et moteur de validation.
   */
  async fetchValidatedQuote(
    symbol: string,
    options: { allowInternalDiagnostic?: boolean; apiKey?: string } = {}
  ): Promise<MarketAsset> {
    if (!this.isPublicDisplayAllowed() && !options.allowInternalDiagnostic) {
      throw makeCodedError(
        'Accès bloqué par conformité Twelve Data : le plan Basic gratuit interdit l’affichage public (définissez TWELVE_DATA_COMMERCIAL_LICENSE=true uniquement avec une licence commerciale valide).',
        'DISPLAY_RESTRICTED'
      );
    }

    const apiKey = options.apiKey?.trim() || process.env.TWELVE_DATA_API_KEY?.trim();
    if (!apiKey) {
      throw makeCodedError('TWELVE_DATA_API_KEY absente côté serveur.', 'PROVIDER_NOT_CONFIGURED');
    }

    const auth = this.quotaGuard.authorize('twelve_data', 1);
    if (!auth.allowed) {
      throw makeCodedError(auth.reason ?? 'Quota Twelve Data atteint.', 'RATE_LIMITED');
    }

    const cleanSymbol = symbol.trim().toUpperCase();
    const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(cleanSymbol)}&apikey=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      this.quotaGuard.consume('twelve_data', 1);
      const resp = await fetch(url, { signal: controller.signal });
      if (resp.status === 429) {
        this.quotaGuard.recordUpstreamRateLimited(
          'twelve_data',
          'Limite de requêtes Twelve Data atteinte (HTTP 429).'
        );
        throw makeCodedError('Limite de requêtes Twelve Data atteinte (HTTP 429).', 'RATE_LIMITED');
      }
      if (!resp.ok) {
        throw makeCodedError(`Erreur Twelve Data (HTTP ${resp.status}).`, 'UPSTREAM_ERROR');
      }

      const json = (await resp.json()) as Record<string, unknown>;
      if (json['status'] === 'error') {
        const codeNum = Number(json['code']);
        if (codeNum === 429) {
          this.quotaGuard.recordUpstreamRateLimited(
            'twelve_data',
            'Quota Twelve Data épuisé (réponse JSON 429).'
          );
          throw makeCodedError('Quota Twelve Data atteint.', 'RATE_LIMITED');
        }
        throw makeCodedError(
          `Réponse erreur Twelve Data pour ${cleanSymbol}.`,
          'UPSTREAM_ERROR'
        );
      }

      const price = Number(json['close'] ?? json['price']);
      const prevClose = Number(json['previous_close']);
      const change = Number(json['change'] ?? (Number.isFinite(prevClose) ? price - prevClose : 0));
      const changePercent = Number(json['percent_change'] ?? 0);
      const dayHigh = Number(json['high'] ?? price);
      const dayLow = Number(json['low'] ?? price);
      const datetimeRaw = typeof json['datetime'] === 'string' ? json['datetime'].trim() : '';
      const sessionDate = /^\d{4}-\d{2}-\d{2}/.test(datetimeRaw)
        ? datetimeRaw.slice(0, 10)
        : '';
      if (!sessionDate) {
        throw makeCodedError('Horodatage source absent dans la réponse Twelve Data.', 'DATA_VALIDATION_FAILED');
      }
      const sourceTimestamp = datetimeRaw.includes('T') || datetimeRaw.includes(' ')
        ? new Date(datetimeRaw.replace(' ', 'T') + (datetimeRaw.endsWith('Z') ? '' : 'Z')).toISOString()
        : `${sessionDate}T21:00:00Z`;
      const fetchedAt = new Date().toISOString();

      const asset: MarketAsset = {
        symbol: cleanSymbol,
        name: typeof json['name'] === 'string' ? json['name'] : cleanSymbol,
        region: 'GLOBAL',
        exchange: typeof json['exchange'] === 'string' ? json['exchange'] : 'GLOBAL',
        category: 'ETF',
        currency: typeof json['currency'] === 'string' ? json['currency'] : 'USD',
        price,
        change: Number.isFinite(change) ? Number(change.toFixed(4)) : 0,
        changePercent: Number.isFinite(changePercent) ? Number(changePercent.toFixed(2)) : 0,
        dayHigh: Number.isFinite(dayHigh) ? dayHigh : price,
        dayLow: Number.isFinite(dayLow) ? dayLow : price,
        volumeLabel: json['volume'] ? `${Number(json['volume']).toLocaleString('fr-FR')} titres` : 'N/D',
        isDemo: false,
        provider: 'Twelve Data',
        dataType: Boolean(json['is_market_open']) ? 'intraday_quote' : 'end_of_day_bar',
        freshnessStatus: Boolean(json['is_market_open']) ? 'DELAYED' : 'END_OF_DAY',
        dataSourceLabel: `Twelve Data (${sessionDate})`,
        sessionDate,
        sourceTimestamp,
        fetchedAt,
        lastUpdated: sourceTimestamp,
        sourceUrl: 'https://twelvedata.com/docs#quote',
        history: [{ date: sessionDate, value: price }],
      };

      const validation = validateMarketAsset(asset);
      asset.validationStatus = validation.status;
      asset.validationIssues = validation.issues;
      if (validation.status === 'REJECTED') {
        throw makeCodedError(
          `Donnée Twelve Data rejetée par validation (${validation.issues.join(' ; ')}).`,
          'DATA_VALIDATION_FAILED'
        );
      }
      return asset;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw makeCodedError('Délai dépassé lors de l’appel Twelve Data.', 'TIMEOUT');
      }
      throw sanitizeExternalError(err, 'Erreur lors de l’appel Twelve Data.', [apiKey]);
    } finally {
      clearTimeout(timeout);
    }
  }
}
