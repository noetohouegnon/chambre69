import type {
  AIProviderId,
  ProviderAnalysisResult,
} from '../../../shared/types.ts';
import type { AIAnalysisContext } from './types.ts';

export interface AIProviderRuntimeMeta {
  id: AIProviderId;
  displayName: string;
  modelName: string;
  costTier: 'free_tier' | 'local_deterministic';
  enabled: boolean;
  configured: boolean;
  notes: string;
}

export interface AIProvider {
  readonly providerId: AIProviderId;
  readonly displayName: string;
  readonly costTier: 'free_tier' | 'local_deterministic';
  getModelName(): string;
  isEnabled(): boolean;
  isConfigured(): boolean;
  getMeta(): AIProviderRuntimeMeta;
  analyze(context: AIAnalysisContext): Promise<ProviderAnalysisResult>;
}

const EMAIL_OR_SECRET_RE =
  /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|AIza[0-9A-Za-z_-]{20,}|AQ\.[A-Za-z0-9_-]{12,}|sk-[0-9A-Za-z_-]{16,}|Bearer\s+[A-Za-z0-9._-]+|postgres(?:ql)?:\/\/[^\s]+)/gi;

export function stripSensitiveIdentifiers(text: string): string {
  return text.replace(EMAIL_OR_SECRET_RE, '[DONNEE_SENSIBLE_SUPPRIMEE]');
}
