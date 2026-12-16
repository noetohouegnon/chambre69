import type {
  AppSettings,
  CollaborativeAnalysisResult,
  CostGuardStatusSnapshot,
  ProviderAnalysisResult,
} from '../../../shared/types.ts';
import type { AIProvider, AIProviderRuntimeMeta } from './AIProvider.ts';
import { CostGuard, defaultCostGuard } from './CostGuard.ts';
import { GeminiProvider } from './GeminiProvider.ts';
import {
  GreensGeminiCollaborator,
  geminiPartnerReportToProviderResult,
  greensIaReportToProviderResult,
} from './GreensGeminiCollaborator.ts';
import { GreensIaEngine } from './GreensIaEngine.ts';
import type { GeminiClientLike } from './geminiService.ts';
import type { AIAnalysisContext, AIProviderService } from './types.ts';

export interface AIProviderManagerOptions {
  costGuard?: CostGuard;
  geminiProvider?: AIProvider;
  legacyGeminiService?: AIProviderService;
  clientFactory?: (apiKey: string) => GeminiClientLike;
}

export class AIProviderManager {
  readonly costGuard: CostGuard;
  readonly gemini: AIProvider;
  readonly collaborator: GreensGeminiCollaborator;
  private readonly greensIaEngine = new GreensIaEngine();

  constructor(options: AIProviderManagerOptions = {}) {
    this.costGuard = options.costGuard ?? defaultCostGuard;
    this.gemini =
      options.geminiProvider ??
      new GeminiProvider({
        costGuard: this.costGuard,
        ...(options.clientFactory ? { clientFactory: options.clientFactory } : {}),
      });
    this.collaborator = new GreensGeminiCollaborator({
      costGuard: this.costGuard,
      clientFactory: options.clientFactory,
      legacyGeminiService: options.legacyGeminiService,
    });
  }

  getGreensIaMeta(): AIProviderRuntimeMeta {
    return {
      id: 'greens_ia',
      displayName: 'GREENS IA (Moteur Quantitatif & Validation)',
      modelName: 'GREENS IA Quant & Validation Engine v1',
      costTier: 'local_deterministic',
      enabled: true,
      configured: true,
      notes:
        'Agent 1 autonome : validation des données, calcul d’indicateurs déterministes, dossier JSON 12 sections, confrontation et synthèse finale à 0 FCFA.',
    };
  }

  async runCollaborativeAnalysis(
    context: AIAnalysisContext,
    settings?: Partial<AppSettings>
  ): Promise<{
    collaborativeReport: CollaborativeAnalysisResult;
    greensIa: ProviderAnalysisResult;
    gemini: ProviderAnalysisResult;
  }> {
    const collaborativeReport = await this.collaborator.run(context, settings);
    return {
      collaborativeReport,
      greensIa: greensIaReportToProviderResult(collaborativeReport.greensIa),
      gemini: geminiPartnerReportToProviderResult(collaborativeReport.gemini),
    };
  }

  runGreensIaOnly(context: AIAnalysisContext): ProviderAnalysisResult {
    const step1 = this.greensIaEngine.runStep1(context, 'full');
    return greensIaReportToProviderResult(step1.greensIa);
  }

  getGovernanceSnapshot(settings?: Partial<AppSettings>): CostGuardStatusSnapshot {
    const geminiMeta = this.gemini.getMeta();
    const metas: AIProviderRuntimeMeta[] = [
      this.getGreensIaMeta(),
      {
        ...geminiMeta,
        enabled: geminiMeta.enabled && settings?.enableGeminiAnalysis !== false,
      },
    ];
    return this.costGuard.getSnapshot(metas);
  }
}
