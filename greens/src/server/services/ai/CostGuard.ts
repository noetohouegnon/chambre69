import crypto from 'node:crypto';
import type {
  AIProviderId,
  AIProviderStatusCode,
  AIProviderTelemetrySnapshot,
  AiConnectivityTestResult,
  CostGuardCallLogEntry,
  CostGuardStatusSnapshot,
} from '../../../shared/types.ts';
import type { AIProviderRuntimeMeta } from './AIProvider.ts';
import { redactSensitiveText } from '../../utils/redact.ts';

/**
 * Modèles Gemini gratuits de base vérifiés dans Greens.
 * Tout modèle payant uniquement (ex. gemini-4-neon, gemini-4-carbon, gemini-4-argon)
 * ou déprécié (gemini-1.0-*, gemini-1.5-*, gemini-2.0-*, gemini-pro) est rejeté.
 */
export const FREE_TIER_GEMINI_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
]);

export const PAID_ONLY_GEMINI_MODELS = new Set<string>([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-3',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-3-clip-preview',
  'lyria-3-pro-preview',
  'veo-3.1',
  'veo-3.1-lite',
]);

const DEPRECATED_PREFIXES = ['gemini-1.0', 'gemini-1.5', 'gemini-pro', 'gemini-2.0', 'gemini-2.5'];

export function getAllowedFreeGeminiModels(): Set<string> {
  const allowed = new Set<string>(FREE_TIER_GEMINI_MODELS);
  const extraRaw = process.env.GEMINI_ALLOWED_FREE_MODELS?.trim();
  if (extraRaw) {
    for (const part of extraRaw.split(',')) {
      const m = part.trim().toLowerCase();
      if (
        m &&
        /^gemini-[a-z0-9.-]{2,48}$/.test(m) &&
        !PAID_ONLY_GEMINI_MODELS.has(m) &&
        !DEPRECATED_PREFIXES.some((p) => m.startsWith(p))
      ) {
        allowed.add(m);
      }
    }
  }
  return allowed;
}

export function isModelAllowedFreeTier(modelName: string): boolean {
  const normalized = modelName.trim().toLowerCase();
  if (!normalized) return false;
  if (PAID_ONLY_GEMINI_MODELS.has(normalized)) return false;
  if (DEPRECATED_PREFIXES.some((p) => normalized.startsWith(p))) return false;
  return getAllowedFreeGeminiModels().has(normalized);
}

export function parseBudgetFcfa(): number {
  const raw = process.env.AI_BUDGET_FCFA?.trim();
  if (!raw) return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.floor(parsed);
}

export function getConfiguredGeminiFreeLimits(): {
  rpm: number;
  rpd: number;
  maxConcurrent: number;
} {
  const rawRpm = Number(process.env.GEMINI_FREE_RPM_LIMIT);
  const rawRpd = Number(process.env.GEMINI_FREE_RPD_LIMIT);
  const rawConc = Number(process.env.GEMINI_MAX_CONCURRENT_CALLS);
  const rpm = Number.isInteger(rawRpm) && rawRpm >= 1 && rawRpm <= 60 ? rawRpm : 5;
  const rpd = Number.isInteger(rawRpd) && rawRpd >= 1 && rawRpd <= 2000 ? rawRpd : 50;
  const maxConcurrent = Number.isInteger(rawConc) && rawConc >= 1 && rawConc <= 10 ? rawConc : 2;
  return { rpm, rpd, maxConcurrent };
}

export function getNextUtcMidnightIso(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0)).toISOString();
}

export function parseRetryAfterMs(errOrMessage: unknown, fallbackMs = 15 * 60_000): number {
  const MIN_MS = 15_000;
  const MAX_MS = 60 * 60_000;
  const clamp = (ms: number) => Math.max(MIN_MS, Math.min(MAX_MS, Math.round(ms)));

  if (errOrMessage && typeof errOrMessage === 'object') {
    const rec = errOrMessage as {
      headers?: { get?(name: string): string | null; ['retry-after']?: string };
      response?: { headers?: { get?(name: string): string | null; ['retry-after']?: string } };
      retryAfter?: number | string;
    };
    const rawHeader =
      rec.headers?.get?.('retry-after') ??
      rec.headers?.['retry-after'] ??
      rec.response?.headers?.get?.('retry-after') ??
      rec.response?.headers?.['retry-after'] ??
      (rec.retryAfter !== undefined ? String(rec.retryAfter) : null);

    if (rawHeader) {
      const secs = Number(rawHeader);
      if (Number.isFinite(secs) && secs > 0) return clamp(secs * 1000);
      const parsedDate = Date.parse(rawHeader);
      if (Number.isFinite(parsedDate) && parsedDate > Date.now()) {
        return clamp(parsedDate - Date.now());
      }
    }
  }

  const msg =
    typeof errOrMessage === 'string'
      ? errOrMessage
      : errOrMessage instanceof Error
        ? errOrMessage.message
        : '';

  const retryDelayJson = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayJson) {
    const secs = Number(retryDelayJson[1]);
    if (Number.isFinite(secs) && secs > 0) return clamp(secs * 1000);
  }

  const hmsMatch = msg.match(
    /(?:retry[- ]?after|retry in|try again in)\s*:?\s*(\d+(?:\.\d+)?)\s*(ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)?(?![a-z])/i
  );
  if (hmsMatch) {
    const val = Number(hmsMatch[1]);
    const unit = (hmsMatch[2] ?? 's').toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      if (unit === 'ms') return clamp(val);
      if (unit.startsWith('h')) return clamp(val * 3_600_000);
      if (unit.startsWith('m')) return clamp(val * 60_000);
      return clamp(val * 1000);
    }
  }

  return clamp(fallbackMs);
}

export interface CostGuardCheckResult {
  allowed: boolean;
  statusCode: AIProviderStatusCode;
  outcome: CostGuardCallLogEntry['outcome'];
  reason: string;
}

interface ProviderInternalStats {
  analysesCount: number;
  lastUsedAt: string | null;
  lastError: string | null;
  suspendedUntilMs: number | null;
  minuteTimestamps: number[];
  dailyDayKey: string;
  dailyCount: number;
}

const MAX_LOG_ENTRIES = 100;
const MAX_LATENCY_SAMPLES = 30;

export class CostGuard {
  private readonly stats = new Map<AIProviderId, ProviderInternalStats>();
  private readonly logs: CostGuardCallLogEntry[] = [];
  private readonly latencySamples: number[] = [];
  private totalSpentFcfa = 0;
  private totalBlockedCalls = 0;
  private totalAllowedFreeCalls = 0;
  private inFlightGemini = 0;
  private lastLatencyMs: number | null = null;
  private lastExecutionAt: string | null = null;
  private lastConnectivityTest: AiConnectivityTestResult | null = null;
  private readonly overrideBudgetFcfa?: number;

  constructor(options: { budgetFcfa?: number } = {}) {
    this.overrideBudgetFcfa = options.budgetFcfa;
    for (const id of ['greens_ia', 'gemini'] as const) {
      this.stats.set(id, this.createEmptyStats());
    }
  }

  private createEmptyStats(): ProviderInternalStats {
    return {
      analysesCount: 0,
      lastUsedAt: null,
      lastError: null,
      suspendedUntilMs: null,
      minuteTimestamps: [],
      dailyDayKey: new Date().toISOString().slice(0, 10),
      dailyCount: 0,
    };
  }

  getBudgetFcfa(): number {
    if (typeof this.overrideBudgetFcfa === 'number') {
      return Math.max(0, this.overrideBudgetFcfa);
    }
    return parseBudgetFcfa();
  }

  isStrictZeroBudget(): boolean {
    return this.getBudgetFcfa() <= 0;
  }

  getInFlightCount(): number {
    return this.inFlightGemini;
  }

  releaseCall(provider: AIProviderId): void {
    if (provider === 'gemini' && this.inFlightGemini > 0) {
      this.inFlightGemini -= 1;
    }
  }

  recordLatency(ms: number, nowMs = Date.now()): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const rounded = Math.round(ms);
    this.lastLatencyMs = rounded;
    this.lastExecutionAt = new Date(nowMs).toISOString();
    this.latencySamples.push(rounded);
    if (this.latencySamples.length > MAX_LATENCY_SAMPLES) {
      this.latencySamples.shift();
    }
  }

  recordConnectivityTest(result: AiConnectivityTestResult): void {
    this.lastConnectivityTest = result;
  }

  getLastConnectivityTest(): AiConnectivityTestResult | null {
    return this.lastConnectivityTest;
  }

  private getOrCreateStats(provider: AIProviderId): ProviderInternalStats {
    const existing = this.stats.get(provider);
    if (existing) return existing;
    const created = this.createEmptyStats();
    this.stats.set(provider, created);
    return created;
  }

  private refreshWindows(st: ProviderInternalStats, nowMs: number): void {
    const todayKey = new Date(nowMs).toISOString().slice(0, 10);
    if (st.dailyDayKey !== todayKey) {
      st.dailyDayKey = todayKey;
      st.dailyCount = 0;
    }
    const oneMinuteAgo = nowMs - 60_000;
    st.minuteTimestamps = st.minuteTimestamps.filter((ts) => ts > oneMinuteAgo);
    if (st.suspendedUntilMs !== null && nowMs >= st.suspendedUntilMs) {
      st.suspendedUntilMs = null;
    }
  }

  private pushLog(entry: Omit<CostGuardCallLogEntry, 'id' | 'timestamp'>, nowMs = Date.now()): void {
    this.logs.unshift({
      id: `cg-${nowMs}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date(nowMs).toISOString(),
      provider: entry.provider,
      modelName: entry.modelName,
      outcome: entry.outcome,
      estimatedCostFcfa: entry.estimatedCostFcfa,
      ...(entry.reason ? { reason: redactSensitiveText(entry.reason).slice(0, 220) } : {}),
    });
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.length = MAX_LOG_ENTRIES;
    }
  }

  /**
   * Autorise les appels de GREENS IA (moteur local déterministe 0 FCFA)
   * et contrôle strictement Gemini (offre gratuite uniquement, RPM/RPD, concurrence, modèle autorisé).
   * Toute autorisation Gemini acceptée doit appeler `releaseCall('gemini')` dans un bloc `finally`.
   */
  authorizeCall(meta: AIProviderRuntimeMeta, nowMs = Date.now()): CostGuardCheckResult {
    const st = this.getOrCreateStats(meta.id);
    this.refreshWindows(st, nowMs);

    if (meta.id === 'greens_ia') {
      st.analysesCount += 1;
      st.lastUsedAt = new Date(nowMs).toISOString();
      this.totalAllowedFreeCalls += 1;
      this.pushLog(
        {
          provider: 'greens_ia',
          modelName: meta.modelName,
          outcome: 'allowed_free',
          estimatedCostFcfa: 0,
        },
        nowMs
      );
      return {
        allowed: true,
        statusCode: 'AUTONOMOUS_ENGINE',
        outcome: 'allowed_free',
        reason: 'GREENS IA exécuté localement à 0 FCFA.',
      };
    }

    if (!meta.enabled) {
      const reason = `${meta.displayName} est désactivé dans la configuration Greens.`;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_disabled',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: meta.configured ? 'DISABLED' : 'NOT_CONFIGURED',
        outcome: 'blocked_disabled',
        reason,
      };
    }

    if (!meta.configured) {
      const reason = `Clé API serveur absente pour ${meta.displayName}. GREENS IA fonctionne en mode autonome sans seconde opinion.`;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_disabled',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'NOT_CONFIGURED',
        outcome: 'blocked_disabled',
        reason,
      };
    }

    if (!isModelAllowedFreeTier(meta.modelName)) {
      const safeModelName = redactSensitiveText(meta.modelName);
      const allowedList = Array.from(getAllowedFreeGeminiModels()).join(', ');
      const reason = `Modèle Gemini « ${safeModelName} » bloqué par CostGuard : seuls les modèles gratuits vérifiés (${allowedList}) sont autorisés sous budget 0 FCFA.`;
      this.totalBlockedCalls += 1;
      st.lastError = reason;
      this.pushLog(
        {
          provider: meta.id,
          modelName: safeModelName,
          outcome: 'blocked_model',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'PAID_BLOCKED',
        outcome: 'blocked_model',
        reason,
      };
    }

    const limits = getConfiguredGeminiFreeLimits();

    if (this.inFlightGemini >= limits.maxConcurrent) {
      const reason = `Limite d’appels Gemini simultanés atteinte (${this.inFlightGemini}/${limits.maxConcurrent}). Patientez quelques secondes.`;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_quota',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'QUOTA_EXHAUSTED',
        outcome: 'blocked_quota',
        reason,
      };
    }

    if (st.suspendedUntilMs !== null && nowMs < st.suspendedUntilMs) {
      const resumeIso = new Date(st.suspendedUntilMs).toISOString();
      const reason = `Quota gratuit Gemini épuisé : appels Gemini suspendus jusqu’à ${resumeIso}. GREENS IA reste autonome.`;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_quota',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'QUOTA_EXHAUSTED',
        outcome: 'blocked_quota',
        reason,
      };
    }

    if (st.dailyCount >= limits.rpd) {
      const nextUtcMidnight = Date.parse(getNextUtcMidnightIso(nowMs));
      st.suspendedUntilMs = nextUtcMidnight;
      const reason = `Quota journalier local Gemini atteint (${st.dailyCount}/${limits.rpd}). Suspension jusqu’au renouvellement UTC (${new Date(nextUtcMidnight).toISOString()}).`;
      st.lastError = reason;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_quota',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'QUOTA_EXHAUSTED',
        outcome: 'blocked_quota',
        reason,
      };
    }

    if (st.minuteTimestamps.length >= limits.rpm) {
      const oldest = st.minuteTimestamps[0] ?? nowMs;
      st.suspendedUntilMs = oldest + 60_000;
      const reason = `Limite par minute locale Gemini atteinte (${st.minuteTimestamps.length}/${limits.rpm} RPM). Pause de 60 s.`;
      st.lastError = reason;
      this.totalBlockedCalls += 1;
      this.pushLog(
        {
          provider: meta.id,
          modelName: meta.modelName,
          outcome: 'blocked_quota',
          estimatedCostFcfa: 0,
          reason,
        },
        nowMs
      );
      return {
        allowed: false,
        statusCode: 'QUOTA_EXHAUSTED',
        outcome: 'blocked_quota',
        reason,
      };
    }

    this.inFlightGemini += 1;
    st.minuteTimestamps.push(nowMs);
    st.dailyCount += 1;
    st.analysesCount += 1;
    st.lastUsedAt = new Date(nowMs).toISOString();
    this.lastExecutionAt = st.lastUsedAt;
    this.totalAllowedFreeCalls += 1;
    this.pushLog(
      {
        provider: meta.id,
        modelName: meta.modelName,
        outcome: 'allowed_free',
        estimatedCostFcfa: 0,
      },
      nowMs
    );
    return {
      allowed: true,
      statusCode: 'ACTIVE_FREE',
      outcome: 'allowed_free',
      reason: 'Appel gratuit Gemini autorisé sous budget 0 FCFA.',
    };
  }

  recordAutonomousExecution(modelName: string, nowMs = Date.now()): void {
    const st = this.getOrCreateStats('greens_ia');
    this.refreshWindows(st, nowMs);
    st.analysesCount += 1;
    st.lastUsedAt = new Date(nowMs).toISOString();
    this.lastExecutionAt = st.lastUsedAt;
    this.totalAllowedFreeCalls += 1;
    this.pushLog(
      {
        provider: 'greens_ia',
        modelName,
        outcome: 'allowed_free',
        estimatedCostFcfa: 0,
      },
      nowMs
    );
  }

  recordCacheHit(
    modelName: string,
    reason = 'Résultat servi depuis le cache local (données inchangées, 0 appel API).',
    nowMs = Date.now()
  ): void {
    this.pushLog(
      {
        provider: 'gemini',
        modelName: redactSensitiveText(modelName),
        outcome: 'cached_hit',
        estimatedCostFcfa: 0,
        reason,
      },
      nowMs
    );
  }

  recordUpstreamQuotaExhausted(
    provider: AIProviderId,
    modelName: string,
    message: string,
    cooldownMs = 15 * 60_000,
    nowMs = Date.now()
  ): void {
    const st = this.getOrCreateStats(provider);
    st.suspendedUntilMs = nowMs + cooldownMs;
    st.lastError = redactSensitiveText(message);
    this.pushLog(
      {
        provider,
        modelName,
        outcome: 'rate_limited',
        estimatedCostFcfa: 0,
        reason: st.lastError,
      },
      nowMs
    );
  }

  recordError(
    provider: AIProviderId,
    modelName: string,
    message: string,
    nowMs = Date.now()
  ): void {
    const st = this.getOrCreateStats(provider);
    st.lastError = redactSensitiveText(message);
    this.pushLog(
      {
        provider,
        modelName,
        outcome: 'api_error',
        estimatedCostFcfa: 0,
        reason: st.lastError,
      },
      nowMs
    );
  }

  getSnapshot(metas: AIProviderRuntimeMeta[], nowMs = Date.now()): CostGuardStatusSnapshot {
    const limits = getConfiguredGeminiFreeLimits();
    const dailyResetAt = getNextUtcMidnightIso(nowMs);
    const allowedFreeModels = Array.from(getAllowedFreeGeminiModels());
    const averageLatencyMs =
      this.latencySamples.length > 0
        ? Math.round(
            this.latencySamples.reduce((sum, v) => sum + v, 0) / this.latencySamples.length
          )
        : null;

    const providers: AIProviderTelemetrySnapshot[] = metas.map((meta) => {
      const st = this.getOrCreateStats(meta.id);
      this.refreshWindows(st, nowMs);

      if (meta.id === 'greens_ia') {
        return {
          id: 'greens_ia',
          displayName: meta.displayName,
          modelName: meta.modelName,
          costTier: 'local_deterministic',
          enabled: true,
          configured: true,
          statusCode: 'AUTONOMOUS_ENGINE',
          statusLabel: 'Opérationnel (moteur local déterministe 0 FCFA)',
          provenanceDefault: 'deterministic_engine',
          analysesCount: st.analysesCount,
          quotaLimitRpm: null,
          quotaLimitRpd: null,
          quotaRemainingRpm: null,
          quotaRemainingRpd: null,
          quotaUsedRpm: null,
          quotaUsedRpd: null,
          quotaExposedByProvider: false,
          dailyResetAt: null,
          suspendedUntil: null,
          lastUsedAt: st.lastUsedAt,
          lastError: st.lastError,
          notes: meta.notes,
        };
      }

      let statusCode: AIProviderStatusCode = 'DISABLED';
      let statusLabel = 'Désactivé';

      if (!meta.enabled) {
        statusCode = 'DISABLED';
        statusLabel = 'Désactivé par configuration';
      } else if (!meta.configured) {
        statusCode = 'NOT_CONFIGURED';
        statusLabel = 'Clé absente (GEMINI_API_KEY non configurée)';
      } else if (st.suspendedUntilMs !== null && nowMs < st.suspendedUntilMs) {
        statusCode = 'QUOTA_EXHAUSTED';
        statusLabel = `Suspendu jusqu’à ${new Date(st.suspendedUntilMs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
      } else if (!isModelAllowedFreeTier(meta.modelName)) {
        statusCode = 'PAID_BLOCKED';
        statusLabel = 'Modèle non gratuit bloqué par CostGuard';
      } else {
        statusCode = 'ACTIVE_FREE';
        statusLabel =
          this.lastConnectivityTest?.geminiSucceeded === true
            ? `Connecté et vérifié (${this.lastConnectivityTest.actualModel ?? this.lastConnectivityTest.modelName})`
            : 'Clé présente (non testé en direct)';
      }

      return {
        id: 'gemini',
        displayName: meta.displayName,
        modelName: redactSensitiveText(meta.modelName),
        costTier: 'free_tier',
        enabled: meta.enabled,
        configured: meta.configured,
        statusCode,
        statusLabel,
        provenanceDefault: statusCode === 'ACTIVE_FREE' ? 'api_verified' : 'disabled',
        analysesCount: st.analysesCount,
        quotaLimitRpm: limits.rpm,
        quotaLimitRpd: limits.rpd,
        quotaUsedRpm: st.minuteTimestamps.length,
        quotaUsedRpd: st.dailyCount,
        quotaRemainingRpm: Math.max(0, limits.rpm - st.minuteTimestamps.length),
        quotaRemainingRpd: Math.max(0, limits.rpd - st.dailyCount),
        quotaExposedByProvider: false,
        dailyResetAt,
        inFlightCount: this.inFlightGemini,
        maxConcurrent: limits.maxConcurrent,
        suspendedUntil: st.suspendedUntilMs ? new Date(st.suspendedUntilMs).toISOString() : null,
        lastUsedAt: st.lastUsedAt,
        lastError: st.lastError,
        notes: meta.notes,
      };
    });

    return {
      budgetFcfa: this.getBudgetFcfa(),
      strictZeroBudget: this.isStrictZeroBudget(),
      paidCallsBlocked: true,
      paidFallbackAllowed: false,
      paidSearchToolsAllowed: false,
      maxRetriesAllowed: 0,
      totalSpentFcfa: this.totalSpentFcfa,
      totalBlockedCalls: this.totalBlockedCalls,
      totalAllowedFreeCalls: this.totalAllowedFreeCalls,
      inFlightCount: this.inFlightGemini,
      maxConcurrent: limits.maxConcurrent,
      dailyResetAt,
      allowedFreeModels,
      averageLatencyMs,
      lastLatencyMs: this.lastLatencyMs,
      lastExecutionAt: this.lastExecutionAt,
      lastConnectivityTest: this.lastConnectivityTest,
      localQuotaDisclaimer:
        'Les compteurs RPM/RPD affichés sont des garde-fous locaux en mémoire : ils ne reflètent pas le quota réel facturé par Google et ne constituent pas une garantie de gratuité.',
      providers,
      recentLogs: [...this.logs],
    };
  }
}

export const defaultCostGuard = new CostGuard();
