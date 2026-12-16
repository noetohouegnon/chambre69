import type {
  AnalysisComparison,
  AnalysisHorizon,
  AnalyticalStance,
  CollaborativeAnalysisResult,
  DisagreementPoint,
  ForecastEvaluation,
  ProviderAnalysisResult,
} from '../../../shared/types.ts';

const STANCE_NUMERIC: Record<AnalyticalStance, number> = {
  Constructif: 2,
  Neutre: 1,
  Prudent: 0,
  Incertain: -0.5,
};

const HORIZON_DAYS: Record<AnalysisHorizon, number> = {
  court_terme: 14,
  moyen_terme: 90,
  long_terme: 365,
};

export function createInitialForecastEvaluation(
  baselinePrice: number,
  baselineCurrency: string,
  horizon: AnalysisHorizon,
  isDemoPrice: boolean,
  createdAtIso: string,
  options?: {
    greensIa?: ProviderAnalysisResult;
    gemini?: ProviderAnalysisResult;
    collaborativeReport?: CollaborativeAnalysisResult;
    dataUsedSummary?: string;
  }
): ForecastEvaluation {
  const baseDate = new Date(createdAtIso);
  const targetDate = new Date(
    baseDate.getTime() + HORIZON_DAYS[horizon] * 24 * 60 * 60 * 1000
  );

  const primary =
    options?.greensIa?.status === 'success'
      ? options.greensIa
      : options?.gemini?.status === 'success'
        ? options.gemini
        : undefined;

  const invalidations = Array.from(
    new Set([
      ...(options?.greensIa?.invalidationConditions ?? []),
      ...(options?.gemini?.invalidationConditions ?? []),
    ])
  ).slice(0, 6);

  const hypothesis =
    options?.collaborativeReport?.finalReport.mainScenario ??
    primary?.scenario ??
    'Suivi de l’évolution observée sur la fenêtre retenue.';

  const ind = options?.collaborativeReport?.greensIa.indicators;
  const indicatorConsistencyNote = ind
    ? `RSI14=${ind.rsi14 ?? 'N/D'} · SMA20=${ind.sma20 ?? 'N/D'} · Tendance=${ind.trendDirection}`
    : undefined;

  return {
    baselinePrice,
    baselineCurrency,
    baselineRecordedAt: createdAtIso,
    horizonTargetDate: targetDate.toISOString(),
    evaluationStatus: isDemoPrice ? 'Non applicable (Démo)' : 'En attente',
    ...(primary?.scenario ? { scenario: primary.scenario } : {}),
    ...(primary?.expectedDirectionOrThreshold
      ? { expectedDirectionOrThreshold: primary.expectedDirectionOrThreshold }
      : {}),
    ...(invalidations.length > 0 ? { invalidationConditions: invalidations } : {}),
    ...(options?.dataUsedSummary ? { dataUsedSummary: options.dataUsedSummary } : {}),
    scenarioQuality: {
      hypothesis,
      ...(options?.collaborativeReport?.dossierJson.asset_identity.interval
        ? { interval: options.collaborativeReport.dossierJson.asset_identity.interval }
        : {}),
      validationConditions: invalidations,
      observationHorizon: primary?.timeHorizon ?? horizon,
      scenarioRelevance: 'En attente',
      ...(indicatorConsistencyNote ? { indicatorConsistencyNote } : {}),
      dataQualityNote: options?.collaborativeReport
        ? `Fiabilité ${options.collaborativeReport.finalReport.dataReliability} (${options.collaborativeReport.dossierJson.provenance.freshnessStatus})`
        : isDemoPrice
          ? 'Données démo statiques'
          : 'Données réelles / importées',
    },
  };
}

export function buildAnalysisComparison(
  greensIa: ProviderAnalysisResult,
  gemini: ProviderAnalysisResult
): AnalysisComparison {
  const greensOk = greensIa.status === 'success';
  const geminiOk = gemini.status === 'success';

  const contradictorySignals = Array.from(
    new Set([
      ...(greensIa.contradictoryEvidence ?? []),
      ...(gemini.contradictoryEvidence ?? []),
    ])
  ).slice(0, 8);

  if (!greensOk && !geminiOk) {
    return {
      comparable: false,
      agreementScore: null,
      disagreementIndex: null,
      stanceAligned: false,
      confidenceDelta: 0,
      consensusSummary:
        'Comparaison impossible : GREENS IA et Gemini n’ont pas pu produire d’analyse sur cette requête.',
      disagreements: [],
      contradictorySignals,
      combinedRiskScore: null,
      combinedUncertaintyScore: null,
      methodologicalNote:
        'Aucun score synthétique n’est calculé lorsque les données sources sont rejetées.',
    };
  }

  if (!greensOk || !geminiOk) {
    const active = greensOk ? greensIa : gemini;
    const avgRisk =
      active.riskIndicators && active.riskIndicators.length > 0
        ? Math.round(
            active.riskIndicators.reduce((acc, r) => acc + r.score, 0) /
              active.riskIndicators.length
          )
        : null;

    return {
      comparable: false,
      agreementScore: null,
      disagreementIndex: null,
      stanceAligned: false,
      confidenceDelta: 0,
      consensusSummary:
        'Analyse réalisée sans seconde opinion (Gemini indisponible ou non sollicité) — rapport autonome validé par GREENS IA.',
      disagreements: [
        {
          dimension: 'Disponibilité partenaire LLM',
          greensIaPosition: greensOk
            ? `Posture : ${greensIa.stance ?? 'N/D'} (${greensIa.confidenceScore ?? 'N/D'}/100)`
            : `Indisponible (${greensIa.errorCode ?? greensIa.status})`,
          geminiPosition: geminiOk
            ? `Posture : ${gemini.stance ?? 'N/D'} (${gemini.confidenceScore ?? 'N/D'}/100)`
            : `Indisponible (${gemini.errorCode ?? gemini.status})`,
          severity: 'Modérée',
        },
      ],
      contradictorySignals,
      combinedRiskScore: avgRisk,
      combinedUncertaintyScore:
        typeof active.uncertaintyScore === 'number'
          ? Math.min(100, active.uncertaintyScore + 10)
          : null,
      methodologicalNote:
        'Mode autonome GREENS IA : aucune seconde opinion LLM disponible pour confrontation.',
    };
  }

  const gStance = greensIa.stance ?? 'Neutre';
  const mStance = gemini.stance ?? 'Neutre';
  const gConf = greensIa.confidenceScore ?? 50;
  const mConf = gemini.confidenceScore ?? 50;
  const gUnc = greensIa.uncertaintyScore ?? 50;
  const mUnc = gemini.uncertaintyScore ?? 50;

  const stanceAligned = gStance === mStance;
  const stanceGap = Math.abs(STANCE_NUMERIC[gStance] - STANCE_NUMERIC[mStance]);
  const confidenceDelta = Math.abs(gConf - mConf);
  const uncertaintyDelta = Math.abs(gUnc - mUnc);

  const gRiskAvg =
    greensIa.riskIndicators && greensIa.riskIndicators.length > 0
      ? greensIa.riskIndicators.reduce((a, b) => a + b.score, 0) / greensIa.riskIndicators.length
      : null;
  const mRiskAvg =
    gemini.riskIndicators && gemini.riskIndicators.length > 0
      ? gemini.riskIndicators.reduce((a, b) => a + b.score, 0) / gemini.riskIndicators.length
      : null;
  const riskDelta =
    gRiskAvg !== null && mRiskAvg !== null ? Math.abs(gRiskAvg - mRiskAvg) : 0;

  const disagreementIndex = Math.min(
    100,
    Math.round(stanceGap * 26 + confidenceDelta * 0.45 + riskDelta * 0.45 + uncertaintyDelta * 0.25)
  );
  const agreementScore = Math.max(0, 100 - disagreementIndex);

  const disagreements: DisagreementPoint[] = [];

  if (!stanceAligned) {
    disagreements.push({
      dimension: 'Posture analytique globale',
      greensIaPosition: `${gStance} (confiance ${gConf}/100)`,
      geminiPosition: `${mStance} (proposé ${mConf}/100)`,
      severity: stanceGap >= 1.5 ? 'Forte' : 'Modérée',
    });
  }

  if (confidenceDelta >= 15) {
    disagreements.push({
      dimension: 'Évaluation de confiance',
      greensIaPosition: `${gConf} / 100 (calculée)`,
      geminiPosition: `${mConf} / 100 (proposée)`,
      severity: confidenceDelta >= 25 ? 'Forte' : 'Modérée',
    });
  }

  if (gRiskAvg !== null && mRiskAvg !== null && riskDelta >= 12) {
    disagreements.push({
      dimension: 'Appréciation moyenne du risque',
      greensIaPosition: `${Math.round(gRiskAvg)} / 100`,
      geminiPosition: `${Math.round(mRiskAvg)} / 100`,
      severity: riskDelta >= 22 ? 'Forte' : 'Modérée',
    });
  }

  const consensusSummary = stanceAligned
    ? `Convergence entre GREENS IA et Gemini sur la posture « ${gStance} » (indice de convergence heuristique ${agreementScore}/100, non calibré, sans inflation du score de confiance).`
    : `Divergence confrontée : GREENS IA retient « ${gStance} » face à Gemini « ${mStance} » (indice d’écart heuristique ${disagreementIndex}/100).`;

  return {
    comparable: true,
    agreementScore,
    disagreementIndex,
    stanceAligned,
    confidenceDelta,
    consensusSummary,
    disagreements,
    contradictorySignals,
    combinedRiskScore:
      gRiskAvg !== null && mRiskAvg !== null ? Math.round((gRiskAvg + mRiskAvg) / 2) : null,
    combinedUncertaintyScore: Math.min(
      100,
      Math.round((gUnc + mUnc) / 2 + disagreementIndex * 0.15)
    ),
    methodologicalNote:
      'GREENS IA valide toujours les calculs déterministes et ne majore jamais la confiance sur la seule base d’un accord avec Gemini.',
  };
}
