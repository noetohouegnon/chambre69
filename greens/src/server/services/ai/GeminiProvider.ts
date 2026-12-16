import type { ProviderAnalysisResult } from '../../../shared/types.ts';
import type { AIProvider, AIProviderRuntimeMeta } from './AIProvider.ts';
import {
  CostGuard,
  defaultCostGuard,
  getAllowedFreeGeminiModels,
  isModelAllowedFreeTier,
  parseRetryAfterMs,
} from './CostGuard.ts';
import {
  GeminiAnalysisService,
  getGeminiModel,
  isVerifiedGeminiModel,
  type GeminiServiceOptions,
} from './geminiService.ts';
import type { AIAnalysisContext } from './types.ts';
import { redactSensitiveText } from '../../utils/redact.ts';

export class GeminiProvider implements AIProvider {
  readonly providerId = 'gemini' as const;
  readonly displayName = 'Google Gemini (Offre gratuite)';
  readonly costTier = 'free_tier' as const;

  private readonly service: GeminiAnalysisService;
  private readonly costGuard: CostGuard;
  private readonly explicitEnabled?: boolean;

  constructor(
    options: GeminiServiceOptions & {
      costGuard?: CostGuard;
      enabled?: boolean;
    } = {}
  ) {
    this.service = new GeminiAnalysisService({ maxTransientRetries: 0, ...options });
    this.costGuard = options.costGuard ?? defaultCostGuard;
    this.explicitEnabled = options.enabled;
  }

  getModelName(): string {
    return getGeminiModel();
  }

  isConfigured(): boolean {
    return this.service.isConfigured();
  }

  isEnabled(): boolean {
    if (typeof this.explicitEnabled === 'boolean') return this.explicitEnabled;
    if (process.env.GEMINI_ENABLED?.trim().toLowerCase() === 'false') {
      return false;
    }
    return true;
  }

  getMeta(): AIProviderRuntimeMeta {
    const modelName = this.getModelName();
    return {
      id: 'gemini',
      displayName: this.displayName,
      modelName,
      costTier: 'free_tier',
      enabled: this.isEnabled(),
      configured: this.isConfigured(),
      notes: `Modèles gratuits autorisés : ${Array.from(getAllowedFreeGeminiModels()).join(', ')}. Aucun basculement payant ni recherche web payante.`,
    };
  }

  async analyze(context: AIAnalysisContext): Promise<ProviderAnalysisResult> {
    const startedAt = Date.now();
    const meta = this.getMeta();
    const modelName = meta.modelName;

    if (!isVerifiedGeminiModel(modelName) || !isModelAllowedFreeTier(modelName)) {
      const safeModelName = redactSensitiveText(modelName);
      const msg = `Modèle Gemini « ${safeModelName} » bloqué : seul un modèle officiellement accessible gratuitement (${Array.from(getAllowedFreeGeminiModels()).join(', ')}) est autorisé sous budget 0 FCFA.`;
      this.costGuard.recordError('gemini', safeModelName, msg);
      return {
        provider: 'gemini',
        modelName: safeModelName,
        status: 'unavailable',
        provenance: 'disabled',
        provenanceLabel: 'Bloqué par CostGuard (modèle non gratuit)',
        providerStatusCode: 'PAID_BLOCKED',
        costFcfa: 0,
        errorCode: 'PAID_MODEL_BLOCKED',
        errorMessage: msg,
        latencyMs: Date.now() - startedAt,
        generatedAt: new Date().toISOString(),
      };
    }

    const guard = this.costGuard.authorizeCall(meta);
    if (!guard.allowed) {
      return {
        provider: 'gemini',
        modelName,
        status: guard.statusCode === 'QUOTA_EXHAUSTED' ? 'rate_limited' : 'unavailable',
        provenance: 'disabled',
        provenanceLabel:
          guard.statusCode === 'QUOTA_EXHAUSTED'
            ? 'Suspendu (quota gratuit épuisé)'
            : 'Désactivé / Non configuré',
        providerStatusCode: guard.statusCode,
        costFcfa: 0,
        errorCode: guard.statusCode,
        errorMessage: guard.reason,
        latencyMs: Date.now() - startedAt,
        generatedAt: new Date().toISOString(),
      };
    }

    let result: ProviderAnalysisResult;
    try {
      result = await this.service.analyze(context);
    } finally {
      this.costGuard.releaseCall('gemini');
    }

    this.costGuard.recordLatency(Date.now() - startedAt);

    if (result.status === 'rate_limited') {
      const cooldownMs = parseRetryAfterMs(result.errorMessage);
      this.costGuard.recordUpstreamQuotaExhausted(
        'gemini',
        result.modelName || modelName,
        result.errorMessage ?? 'Quota gratuit Gemini épuisé (HTTP 429).',
        cooldownMs
      );
      return {
        ...result,
        provenance: 'error',
        provenanceLabel: 'Quota gratuit épuisé (suspension temporaire)',
        providerStatusCode: 'QUOTA_EXHAUSTED',
        costFcfa: 0,
      };
    }

    if (result.status !== 'success') {
      this.costGuard.recordError(
        'gemini',
        result.modelName || modelName,
        result.errorMessage ?? 'Erreur lors de l’appel Gemini.'
      );
      return {
        ...result,
        provenance: 'error',
        provenanceLabel: result.status === 'timeout' ? 'Délai dépassé' : 'Erreur API Gemini',
        providerStatusCode: result.status === 'timeout' ? 'TIMEOUT' : 'ERROR',
        costFcfa: 0,
      };
    }

    return {
      ...result,
      provenance: 'api_verified',
      provenanceLabel: 'API Gemini (offre gratuite)',
      providerStatusCode: 'ACTIVE_FREE',
      costFcfa: 0,
    };
  }
}
