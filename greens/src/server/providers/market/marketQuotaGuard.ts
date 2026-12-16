import type { MarketQuotaSnapshot, ProviderQuotaInfo } from '../../../shared/types.ts';

export type ExternalDataProviderId =
  | 'alpha_vantage'
  | 'twelve_data'
  | 'finnhub'
  | 'fmp'
  | 'frankfurter_ecb'
  | 'gnews';

interface ProviderQuotaConfig {
  providerId: ExternalDataProviderId;
  displayName: string;
  planName: string;
  officialDailyLimit: number;
  safetyDailyLimit: number;
  officialMinuteLimit: number;
  safetyMinuteLimit: number;
  commercialRestriction: string;
  displayAllowed: boolean;
}

interface QuotaProviderRuntime {
  dayKey: string;
  usedToday: number;
  minuteTimestamps: number[];
  blockedUntilMs: number | null;
  blockReason: string | null;
}

function getUtcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

const PROVIDER_CONFIGS: Record<ExternalDataProviderId, ProviderQuotaConfig> = {
  alpha_vantage: {
    providerId: 'alpha_vantage',
    displayName: 'Alpha Vantage',
    planName: 'Offre Gratuite (25 req/jour · 5 req/min)',
    officialDailyLimit: 25,
    safetyDailyLimit: 20,
    officialMinuteLimit: 5,
    safetyMinuteLimit: 4,
    commercialRestriction:
      'Données gratuites limitées à 25 requêtes/jour et 5/min (TIME_SERIES_DAILY fin de séance, usage non redistribuable).',
    displayAllowed: true,
  },
  twelve_data: {
    providerId: 'twelve_data',
    displayName: 'Twelve Data',
    planName: 'Basic Free (800 crédits/jour · 8 crédits/min)',
    officialDailyLimit: 800,
    safetyDailyLimit: 650,
    officialMinuteLimit: 8,
    safetyMinuteLimit: 6,
    commercialRestriction:
      'Plan Basic gratuit strictement réservé à un usage personnel/interne : affichage public et usage commercial interdits sans licence payante.',
    displayAllowed: false,
  },
  finnhub: {
    providerId: 'finnhub',
    displayName: 'Finnhub',
    planName: 'Offre Gratuite (60 req/min · US temps réel limité)',
    officialDailyLimit: 10000,
    safetyDailyLimit: 5000,
    officialMinuteLimit: 60,
    safetyMinuteLimit: 45,
    commercialRestriction:
      'Plan gratuit Finnhub réservé à un usage personnel/non commercial (redistribution publique soumise à FINNHUB_COMMERCIAL_LICENSE=true).',
    displayAllowed: false,
  },
  fmp: {
    providerId: 'fmp',
    displayName: 'Financial Modeling Prep (FMP)',
    planName: 'Starter Free (250 req/jour · EOD)',
    officialDailyLimit: 250,
    safetyDailyLimit: 200,
    officialMinuteLimit: 30,
    safetyMinuteLimit: 20,
    commercialRestriction:
      'Plan gratuit FMP limité à 250 req/jour en fin de séance et usage personnel (redistribution soumise à FMP_COMMERCIAL_LICENSE=true).',
    displayAllowed: false,
  },
  frankfurter_ecb: {
    providerId: 'frankfurter_ecb',
    displayName: 'Frankfurter / Banque Centrale Européenne',
    planName: 'Open Data MIT (0 FCFA · sans clé API)',
    officialDailyLimit: 10000,
    safetyDailyLimit: 2000,
    officialMinuteLimit: 60,
    safetyMinuteLimit: 30,
    commercialRestriction:
      'Données publiques de référence BCE (licence ouverte MIT, utilisable publiquement à 0 FCFA ; actualisation ouvrée ~16h CET).',
    displayAllowed: true,
  },
  gnews: {
    providerId: 'gnews',
    displayName: 'GNews',
    planName: 'Offre Gratuite (100 req/jour · délai 12h)',
    officialDailyLimit: 100,
    safetyDailyLimit: 90,
    officialMinuteLimit: 10,
    safetyMinuteLimit: 6,
    commercialRestriction:
      'Offre gratuite GNews : délai minimum de 12 heures (non temps réel), extraits tronqués à 250 caractères, usage non commercial uniquement.',
    displayAllowed: true,
  },
};

export interface QuotaAuthorizationResult {
  allowed: boolean;
  reason?: string;
  code?: 'RATE_LIMITED';
}

export class MarketQuotaGuard {
  private readonly configs: Record<ExternalDataProviderId, ProviderQuotaConfig>;
  private readonly runtime = new Map<ExternalDataProviderId, QuotaProviderRuntime>();

  constructor(
    overrides?: Partial<Record<ExternalDataProviderId, Partial<ProviderQuotaConfig>>>
  ) {
    this.configs = {
      alpha_vantage: { ...PROVIDER_CONFIGS.alpha_vantage, ...(overrides?.alpha_vantage ?? {}) },
      twelve_data: { ...PROVIDER_CONFIGS.twelve_data, ...(overrides?.twelve_data ?? {}) },
      finnhub: { ...PROVIDER_CONFIGS.finnhub, ...(overrides?.finnhub ?? {}) },
      fmp: { ...PROVIDER_CONFIGS.fmp, ...(overrides?.fmp ?? {}) },
      frankfurter_ecb: {
        ...PROVIDER_CONFIGS.frankfurter_ecb,
        ...(overrides?.frankfurter_ecb ?? {}),
      },
      gnews: { ...PROVIDER_CONFIGS.gnews, ...(overrides?.gnews ?? {}) },
    };
  }

  reset(): void {
    this.runtime.clear();
  }

  private getState(providerId: ExternalDataProviderId, nowMs: number): QuotaProviderRuntime {
    const today = getUtcDayKey(nowMs);
    const existing = this.runtime.get(providerId);
    if (!existing) {
      const fresh: QuotaProviderRuntime = {
        dayKey: today,
        usedToday: 0,
        minuteTimestamps: [],
        blockedUntilMs: null,
        blockReason: null,
      };
      this.runtime.set(providerId, fresh);
      return fresh;
    }

    if (existing.dayKey !== today) {
      existing.dayKey = today;
      existing.usedToday = 0;
      existing.blockedUntilMs = null;
      existing.blockReason = null;
    }

    const cutoff = nowMs - 60_000;
    existing.minuteTimestamps = existing.minuteTimestamps.filter((ts) => ts > cutoff);

    if (existing.blockedUntilMs !== null && nowMs >= existing.blockedUntilMs) {
      existing.blockedUntilMs = null;
      existing.blockReason = null;
    }

    return existing;
  }

  authorize(
    providerId: ExternalDataProviderId,
    costUnits = 1,
    nowMs = Date.now()
  ): QuotaAuthorizationResult {
    const cfg = this.configs[providerId];
    const st = this.getState(providerId, nowMs);

    if (st.blockedUntilMs !== null && nowMs < st.blockedUntilMs) {
      return {
        allowed: false,
        code: 'RATE_LIMITED',
        reason:
          st.blockReason ??
          `Fournisseur ${cfg.displayName} temporairement suspendu après dépassement de quota jusqu’à ${new Date(st.blockedUntilMs).toISOString()}.`,
      };
    }

    if (st.usedToday + costUnits > cfg.safetyDailyLimit) {
      return {
        allowed: false,
        code: 'RATE_LIMITED',
        reason: `Marge de sécurité quotidienne atteinte pour ${cfg.displayName} (${st.usedToday}/${cfg.safetyDailyLimit} req., plafond officiel ${cfg.officialDailyLimit}/jour).`,
      };
    }

    if (st.minuteTimestamps.length + costUnits > cfg.safetyMinuteLimit) {
      return {
        allowed: false,
        code: 'RATE_LIMITED',
        reason: `Cadence maximale atteinte pour ${cfg.displayName} (${st.minuteTimestamps.length}/${cfg.safetyMinuteLimit} req/min, plafond officiel ${cfg.officialMinuteLimit}/min). Patientez 60 secondes.`,
      };
    }

    return { allowed: true };
  }

  consume(providerId: ExternalDataProviderId, costUnits = 1, nowMs = Date.now()): void {
    const st = this.getState(providerId, nowMs);
    st.usedToday += costUnits;
    for (let i = 0; i < costUnits; i += 1) {
      st.minuteTimestamps.push(nowMs);
    }
  }

  recordUpstreamRateLimited(
    providerId: ExternalDataProviderId,
    reason: string,
    cooldownSeconds = 120,
    nowMs = Date.now()
  ): void {
    const st = this.getState(providerId, nowMs);
    st.blockedUntilMs = nowMs + cooldownSeconds * 1000;
    st.blockReason = reason;
  }

  getProviderInfo(providerId: ExternalDataProviderId, nowMs = Date.now()): ProviderQuotaInfo {
    const cfg = this.configs[providerId];
    const st = this.getState(providerId, nowMs);
    let displayAllowed = cfg.displayAllowed;
    if (providerId === 'twelve_data') {
      displayAllowed = process.env.TWELVE_DATA_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
    } else if (providerId === 'finnhub') {
      displayAllowed = process.env.FINNHUB_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
    } else if (providerId === 'fmp') {
      displayAllowed = process.env.FMP_COMMERCIAL_LICENSE?.trim().toLowerCase() === 'true';
    }

    return {
      providerId: cfg.providerId,
      displayName: cfg.displayName,
      planName: cfg.planName,
      usedToday: st.usedToday,
      officialDailyLimit: cfg.officialDailyLimit,
      safetyDailyLimit: cfg.safetyDailyLimit,
      remainingDaily: Math.max(0, cfg.safetyDailyLimit - st.usedToday),
      usedCurrentMinute: st.minuteTimestamps.length,
      officialMinuteLimit: cfg.officialMinuteLimit,
      safetyMinuteLimit: cfg.safetyMinuteLimit,
      remainingMinute: Math.max(0, cfg.safetyMinuteLimit - st.minuteTimestamps.length),
      blockedUntil: st.blockedUntilMs ? new Date(st.blockedUntilMs).toISOString() : null,
      blockReason: st.blockReason,
      commercialRestriction: cfg.commercialRestriction,
      displayAllowed,
    };
  }

  getSnapshot(nowMs = Date.now()): MarketQuotaSnapshot {
    return {
      updatedAt: new Date(nowMs).toISOString(),
      providers: [
        this.getProviderInfo('frankfurter_ecb', nowMs),
        this.getProviderInfo('alpha_vantage', nowMs),
        this.getProviderInfo('finnhub', nowMs),
        this.getProviderInfo('fmp', nowMs),
        this.getProviderInfo('twelve_data', nowMs),
        this.getProviderInfo('gnews', nowMs),
      ],
    };
  }
}

export const defaultMarketQuotaGuard = new MarketQuotaGuard();

