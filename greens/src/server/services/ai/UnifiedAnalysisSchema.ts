import { z } from 'zod';

/**
 * Schéma unifié de sortie analytique pour Google Gemini (Agent 2 — Analyste Partenaire)
 * et pour les structures de validation GREENS IA.
 */
export const UnifiedRiskIndicatorSchema = z.object({
  label: z.string().trim().min(2),
  level: z.enum(['Faible', 'Modéré', 'Élevé', 'Critique']),
  score: z.number().min(0).max(100),
  rationale: z.string().trim().min(2),
});

export const UnifiedAnalysisSchema = z.object({
  stance: z.enum(['Constructif', 'Neutre', 'Prudent', 'Incertain']),
  timeHorizon: z.string().trim().min(2).max(160).optional(),
  confidenceScore: z.number().min(0).max(100),
  uncertaintyScore: z.number().min(0).max(100),
  executiveSummary: z.string().trim().min(10),
  newsSentimentSummary: z.string().trim().min(5),
  marketPerformanceSummary: z.string().trim().min(5),
  bullishFactors: z.array(z.string().trim().min(1)).max(8),
  riskFactors: z.array(z.string().trim().min(1)).max(8),
  contradictoryEvidence: z.array(z.string().trim().min(1)).max(6),
  assumptions: z.array(z.string().trim().min(2)).max(8).optional(),
  missingData: z.array(z.string().trim().min(2)).max(8).optional(),
  regionalContext: z.string().trim().min(5),
  dataLimitations: z.array(z.string().trim().min(1)).min(1).max(6),
  riskIndicators: z.array(UnifiedRiskIndicatorSchema).min(1).max(4),
  scenario: z.string().trim().min(5).optional(),
  expectedDirectionOrThreshold: z.string().trim().min(2).optional(),
  invalidationConditions: z.array(z.string().trim().min(2)).max(6).optional(),
  citedSources: z.array(z.string().trim().min(1)).max(10).optional(),
  // Champs structurés supplémentaires de seconde opinion (Étape 2)
  verifiedFactsUsed: z.array(z.string().trim().min(2)).max(10).optional(),
  calculatedMetricsReferenced: z.array(z.string().trim().min(2)).max(10).optional(),
  alternativeScenarios: z.array(z.string().trim().min(2)).max(6).optional(),
  inconsistenciesDetected: z.array(z.string().trim().min(2)).max(6).optional(),
  roleAnalyses: z
    .record(
      z.string(),
      z.object({
        stance: z.enum(['Constructif', 'Neutre', 'Prudent', 'Incertain']).optional(),
        observations: z.array(z.string().trim().min(1)).max(4).optional(),
        assumptions: z.array(z.string().trim().min(1)).max(3).optional(),
        risks: z.array(z.string().trim().min(1)).max(3).optional(),
        conclusion: z.string().trim().min(2).max(500).optional(),
      })
    )
    .optional(),
});

export type UnifiedAnalysisOutput = z.infer<typeof UnifiedAnalysisSchema>;

export function extractJsonObjectFromText(text: string): unknown {
  const trimmed = text.trim();
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = codeBlockMatch ? codeBlockMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Aucun objet JSON valide détecté dans la réponse.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}
