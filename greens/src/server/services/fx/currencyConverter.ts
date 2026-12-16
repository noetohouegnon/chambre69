import type { CurrencyConversionQuote, FxProviderStatus } from '../../../shared/types.ts';
import { sanitizeExternalError } from '../../utils/redact.ts';

const STATIC_REFERENCE_AS_OF = '2026-12-04T09:30:00Z';
const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'XOF', 'NGN', 'ZAR', 'GBP', 'JPY'] as const;
const EUR_TO_XOF_FIXED_PARITY = 655.957;
const STALE_FX_THRESHOLD_MS = 24 * 60 * 60 * 1000;

// Taux de référence statiques vers USD (réservés au développement ou mode démo)
// Cohérents avec la parité fixe 1 EUR = 655,957 XOF : 1.0542 USD/EUR => XOF/USD ~ 622.23
const DEV_STATIC_RATES_TO_USD: Record<string, number> = {
  USD: 1,
  EUR: 1.0542,
  GBP: 1.268,
  JPY: 0.0066,
  XOF: 1.0542 / EUR_TO_XOF_FIXED_PARITY,
  NGN: 1 / 1650,
  ZAR: 1 / 18.08,
};

export interface FxConversionOptions {
  requireLive?: boolean;
}

export interface ExchangeRateProvider {
  getSupportedCurrencies(): readonly string[];
  getStatus(): FxProviderStatus;
  getQuoteToUsd(currency: string, options?: FxConversionOptions): Promise<CurrencyConversionQuote>;
  getQuotesToUsd(
    currencies: string[],
    options?: FxConversionOptions
  ): Promise<Record<string, CurrencyConversionQuote>>;
  convertToUsd(
    amount: number,
    currency: string,
    options?: FxConversionOptions
  ): Promise<{
    amountUsd: number;
    quote: CurrencyConversionQuote;
  }>;
}

export class DevStaticCurrencyConverter implements ExchangeRateProvider {
  getSupportedCurrencies(): readonly string[] {
    return SUPPORTED_CURRENCIES;
  }

  getStatus(): FxProviderStatus {
    return {
      configured: false,
      activeMode: 'dev_static_fallback',
      providerName: 'Taux statiques de développement (repli non temps réel)',
      asOf: STATIC_REFERENCE_AS_OF,
      isDemoRate: true,
      isStale: true,
      supportedCurrencies: [...SUPPORTED_CURRENCIES],
      parityNotes: [`Parité fixe réglementaire respectée : 1 EUR = ${EUR_TO_XOF_FIXED_PARITY} XOF.`],
      message:
        'FX_API_KEY absente : utilisation des taux de référence statiques (développement / démo uniquement).',
    };
  }

  async getQuoteToUsd(currency: string): Promise<CurrencyConversionQuote> {
    const code = currency.trim().toUpperCase();
    const rate = DEV_STATIC_RATES_TO_USD[code];
    if (!rate) {
      throw new Error(`Devise non supportée pour la conversion USD : ${code}`);
    }
    return {
      fromCurrency: code,
      toCurrency: 'USD',
      rate,
      source: 'static_reference',
      providerName: 'Référence statique de développement',
      asOf: STATIC_REFERENCE_AS_OF,
      isDemoRate: code !== 'USD',
      isStale: code !== 'USD',
    };
  }

  async getQuotesToUsd(currencies: string[]): Promise<Record<string, CurrencyConversionQuote>> {
    const out: Record<string, CurrencyConversionQuote> = {};
    for (const cur of currencies) {
      const code = cur.trim().toUpperCase();
      out[code] = await this.getQuoteToUsd(code);
    }
    return out;
  }

  async convertToUsd(amount: number, currency: string) {
    if (!Number.isFinite(amount)) {
      throw new Error('Montant invalide pour la conversion de devise.');
    }
    const quote = await this.getQuoteToUsd(currency);
    return {
      amountUsd: Number((amount * quote.rate).toFixed(4)),
      quote,
    };
  }
}

export class LiveExchangeRateProvider implements ExchangeRateProvider {
  private readonly fallback = new DevStaticCurrencyConverter();
  private readonly cacheTtlMs: number;
  private cachedRatesToUsd: Record<string, number> | null = null;
  private cachedAsOf: string | null = null;
  private cachedAtMs = 0;

  constructor(cacheTtlMs = 15 * 60 * 1000) {
    this.cacheTtlMs = cacheTtlMs;
  }

  getSupportedCurrencies(): readonly string[] {
    return SUPPORTED_CURRENCIES;
  }

  private getApiKey(): string | undefined {
    const key = process.env.FX_API_KEY?.trim();
    return key && key.length > 0 ? key : undefined;
  }

  private keylessRatesToUsd: Record<string, number> | null = null;
  private keylessAsOf: string | null = null;
  private keylessAtMs = 0;
  private keylessInFlight: Promise<{ ratesToUsd: Record<string, number>; asOf: string }> | null = null;

  /** Taux sans clé (BCE via Frankfurter + open.er-api.com pour NGN). Désactivables : FX_KEYLESS_ENABLED=false. */
  private keylessEnabled(): boolean {
    const flag = process.env.FX_KEYLESS_ENABLED?.trim().toLowerCase();
    if (process.env.NODE_TEST_CONTEXT && flag !== 'true') return false;
    return flag !== 'false';
  }

  private async fetchKeylessRatesToUsd(): Promise<{ ratesToUsd: Record<string, number>; asOf: string }> {
    const now = Date.now();
    if (this.keylessRatesToUsd && this.keylessAsOf && now - this.keylessAtMs < this.cacheTtlMs) {
      return { ratesToUsd: this.keylessRatesToUsd, asOf: this.keylessAsOf };
    }
    if (!this.keylessInFlight) {
      this.keylessInFlight = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const resp = await globalThis.fetch(
            'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY,ZAR',
            { signal: controller.signal }
          );
          if (!resp.ok) throw new Error(`Frankfurter/BCE indisponible (HTTP ${resp.status}).`);
          const data = (await resp.json()) as { date?: string; rates?: Record<string, number> };
          const ratesToUsd: Record<string, number> = { USD: 1 };
          for (const cur of ['EUR', 'GBP', 'JPY', 'ZAR']) {
            const perUsd = Number(data.rates?.[cur]);
            if (!Number.isFinite(perUsd) || perUsd <= 0) throw new Error(`Taux BCE invalide pour ${cur}.`);
            ratesToUsd[cur] = 1 / perUsd;
          }
          // XOF : parité fixe réglementaire avec l'euro.
          ratesToUsd.XOF = ratesToUsd.EUR / EUR_TO_XOF_FIXED_PARITY;
          // NGN : non publié par la BCE -> open.er-api.com (gratuit, sans clé, attribution requise).
          try {
            const ngnResp = await globalThis.fetch('https://open.er-api.com/v6/latest/USD', {
              signal: controller.signal,
            });
            const ngnData = (await ngnResp.json()) as { result?: string; rates?: Record<string, number> };
            const ngnPerUsd = Number(ngnData.rates?.NGN);
            if (ngnData.result === 'success' && Number.isFinite(ngnPerUsd) && ngnPerUsd > 0) {
              ratesToUsd.NGN = 1 / ngnPerUsd;
            }
          } catch {
            // NGN restera indisponible : jamais de taux inventé.
          }
          const asOf = data.date ? `${data.date}T15:00:00.000Z` : new Date().toISOString();
          this.keylessRatesToUsd = ratesToUsd;
          this.keylessAsOf = asOf;
          this.keylessAtMs = Date.now();
          return { ratesToUsd, asOf };
        } finally {
          clearTimeout(timeout);
        }
      })().finally(() => {
        this.keylessInFlight = null;
      });
    }
    return this.keylessInFlight;
  }

  private allowStaticFallback(): boolean {
    if (process.env.NODE_ENV !== 'production') return true;
    return process.env.ALLOW_DEMO_FX_RATES === 'true';
  }

  private isTimestampStale(asOfIso: string | null): boolean {
    if (!asOfIso) return false;
    const ts = Date.parse(asOfIso);
    if (!Number.isFinite(ts)) return true;
    return Date.now() - ts > STALE_FX_THRESHOLD_MS;
  }

  getStatus(): FxProviderStatus {
    const hasKey = Boolean(this.getApiKey());
    if (hasKey) {
      const asOf = this.cachedAsOf ?? new Date().toISOString();
      const isStale = this.cachedAsOf ? this.isTimestampStale(this.cachedAsOf) : false;
      return {
        configured: true,
        activeMode: 'live',
        providerName: 'ExchangeRate-API v6 (Serveur)',
        asOf,
        isDemoRate: false,
        isStale,
        supportedCurrencies: [...SUPPORTED_CURRENCIES],
        parityNotes: [`Contrôle parité fixe EUR/XOF (${EUR_TO_XOF_FIXED_PARITY}) actif.`],
        message: 'Clé serveur FX_API_KEY détectée : conversions USD, EUR, XOF, NGN, ZAR via ExchangeRate-API (fréquence de mise à jour selon votre offre, quotidienne en gratuit).',
      };
    }

    if (this.keylessEnabled() && true) {
      const loaded = Boolean(this.keylessRatesToUsd);
      return {
        configured: true,
        activeMode: 'live',
        providerName: 'BCE (Frankfurter) + open.er-api.com — sans clé',
        asOf: this.keylessAsOf ?? new Date().toISOString(),
        isDemoRate: false,
        isStale: this.keylessAsOf ? Date.now() - Date.parse(this.keylessAsOf) > 4 * 86400_000 : false,
        supportedCurrencies: [...SUPPORTED_CURRENCIES],
        parityNotes: [`Parité fixe réglementaire : 1 EUR = ${EUR_TO_XOF_FIXED_PARITY} XOF.`],
        message: loaded
          ? 'Taux de référence BCE du dernier jour ouvré (non temps réel), NGN via open.er-api.com.'
          : 'Taux BCE sans clé : chargés à la première conversion (repli statique signalé en cas de panne réseau).',
      };
    }

    if (this.allowStaticFallback()) {
      return this.fallback.getStatus();
    }

    return {
      configured: false,
      activeMode: 'unavailable',
      providerName: 'Fournisseur FX réel non configuré',
      asOf: new Date().toISOString(),
      isDemoRate: false,
      isStale: true,
      supportedCurrencies: [...SUPPORTED_CURRENCIES],
      message:
        'FX_API_KEY manquante en production : le repli statique est désactivé sans ALLOW_DEMO_FX_RATES=true.',
    };
  }

  private async fetchLiveRatesToUsd(apiKey: string): Promise<{
    ratesToUsd: Record<string, number>;
    asOf: string;
    isStale: boolean;
  }> {
    const now = Date.now();
    if (this.cachedRatesToUsd && this.cachedAsOf && now - this.cachedAtMs < this.cacheTtlMs) {
      return {
        ratesToUsd: this.cachedRatesToUsd,
        asOf: this.cachedAsOf,
        isStale: this.isTimestampStale(this.cachedAsOf),
      };
    }

    const url = `https://v6.exchangerate-api.com/v6/${encodeURIComponent(apiKey)}/latest/USD`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (resp.status === 429) {
        const err = new Error('Limite de débit atteinte auprès du fournisseur FX (HTTP 429).');
        (err as Error & { code?: string }).code = 'FX_RATE_LIMITED';
        throw err;
      }
      if (!resp.ok) {
        throw new Error(`Erreur fournisseur de change FX (HTTP ${resp.status}).`);
      }

      const data = (await resp.json()) as {
        result?: string;
        'error-type'?: string;
        time_last_update_utc?: string;
        conversion_rates?: Record<string, number>;
      };

      if (data.result !== 'success' || !data.conversion_rates) {
        throw new Error(
          `Réponse invalide du fournisseur FX (${data['error-type'] ?? 'erreur inconnue'}).`
        );
      }

      const ratesToUsd: Record<string, number> = { USD: 1 };
      for (const cur of SUPPORTED_CURRENCIES) {
        if (cur === 'USD') continue;
        const perUsd = Number(data.conversion_rates[cur]);
        if (!Number.isFinite(perUsd) || perUsd <= 0) {
          throw new Error(`Taux FX incohérent ou invalide reçu pour ${cur}.`);
        }
        ratesToUsd[cur] = 1 / perUsd;
      }

      // Contrôle de cohérence parité EUR / XOF (1 EUR = 655.957 XOF ± 5 %)
      const eurPerUsd = Number(data.conversion_rates.EUR);
      const xofPerUsd = Number(data.conversion_rates.XOF);
      if (Number.isFinite(eurPerUsd) && Number.isFinite(xofPerUsd) && eurPerUsd > 0 && xofPerUsd > 0) {
        const impliedXofPerEur = xofPerUsd / eurPerUsd;
        const deviationRatio = Math.abs(impliedXofPerEur - EUR_TO_XOF_FIXED_PARITY) / EUR_TO_XOF_FIXED_PARITY;
        if (deviationRatio > 0.05) {
          throw new Error(
            `Anomalie de parité EUR/XOF détectée (${impliedXofPerEur.toFixed(2)} vs ${EUR_TO_XOF_FIXED_PARITY}).`
          );
        }
      }

      const parsedTime = data.time_last_update_utc ? Date.parse(data.time_last_update_utc) : NaN;
      const asOf = Number.isFinite(parsedTime)
        ? new Date(parsedTime).toISOString()
        : new Date().toISOString();

      this.cachedRatesToUsd = ratesToUsd;
      this.cachedAsOf = asOf;
      this.cachedAtMs = now;

      return {
        ratesToUsd,
        asOf,
        isStale: this.isTimestampStale(asOf),
      };
    } catch (err) {
      throw sanitizeExternalError(err, 'Échec de récupération des taux FX.', [apiKey]);
    } finally {
      clearTimeout(timeout);
    }
  }

  clearCache(): void {
    this.cachedRatesToUsd = null;
    this.cachedAsOf = null;
    this.cachedAtMs = 0;
  }

  async getQuoteToUsd(
    currency: string,
    options: FxConversionOptions = {}
  ): Promise<CurrencyConversionQuote> {
    const code = currency.trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(code as (typeof SUPPORTED_CURRENCIES)[number])) {
      throw new Error(`Devise non supportée pour la conversion USD : ${code}`);
    }

    if (code === 'USD') {
      return {
        fromCurrency: 'USD',
        toCurrency: 'USD',
        rate: 1,
        source: this.getApiKey() ? 'live_fx' : 'static_reference',
        providerName: this.getApiKey() ? 'ExchangeRate-API v6' : 'Parité nominale USD',
        asOf: new Date().toISOString(),
        isDemoRate: false,
        isStale: false,
      };
    }

    const apiKey = this.getApiKey();
    if (apiKey) {
      const { ratesToUsd, asOf, isStale } = await this.fetchLiveRatesToUsd(apiKey);
      const rate = ratesToUsd[code];
      if (!rate || !Number.isFinite(rate) || rate <= 0) {
        throw new Error(`Taux FX indisponible pour ${code} auprès du fournisseur temps réel.`);
      }
      return {
        fromCurrency: code,
        toCurrency: 'USD',
        rate,
        source: 'live_fx',
        providerName: 'ExchangeRate-API v6',
        asOf,
        isDemoRate: false,
        isStale,
      };
    }

    if (this.keylessEnabled()) {
      try {
        const { ratesToUsd, asOf } = await this.fetchKeylessRatesToUsd();
        const rate = ratesToUsd[code];
        if (rate && Number.isFinite(rate) && rate > 0) {
          return {
            fromCurrency: code,
            toCurrency: 'USD',
            rate,
            source: 'live_fx',
            providerName: code === 'NGN' ? 'open.er-api.com (sans clé)' : 'BCE via Frankfurter (sans clé)',
            asOf,
            isDemoRate: false,
            isStale: Date.now() - Date.parse(asOf) > 4 * 86400_000,
          };
        }
      } catch {
        // panne réseau : repli statique signalé ci-dessous (ou erreur si un taux réel est exigé)
      }
    }

    if (options.requireLive || !this.allowStaticFallback()) {
      const err = new Error(
        `Taux de change réel requis pour ${code} mais aucun fournisseur FX réel n’a répondu.`
      );
      (err as Error & { code?: string }).code = 'FX_PROVIDER_NOT_CONFIGURED';
      throw err;
    }

    return this.fallback.getQuoteToUsd(code);
  }

  async getQuotesToUsd(
    currencies: string[],
    options: FxConversionOptions = {}
  ): Promise<Record<string, CurrencyConversionQuote>> {
    const unique = Array.from(new Set(currencies.map((c) => c.trim().toUpperCase())));
    const out: Record<string, CurrencyConversionQuote> = {};
    for (const code of unique) {
      out[code] = await this.getQuoteToUsd(code, options);
    }
    return out;
  }

  async convertToUsd(
    amount: number,
    currency: string,
    options: FxConversionOptions = {}
  ) {
    if (!Number.isFinite(amount)) {
      throw new Error('Montant invalide pour la conversion de devise.');
    }
    const quote = await this.getQuoteToUsd(currency, options);
    return {
      amountUsd: Number((amount * quote.rate).toFixed(4)),
      quote,
    };
  }
}

export const currencyConverter: ExchangeRateProvider = new LiveExchangeRateProvider();
