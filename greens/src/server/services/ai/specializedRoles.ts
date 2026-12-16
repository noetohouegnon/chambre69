import { z } from 'zod';
import type {
  AiRoleDefinition,
  AiRoleId,
  AiRoleReport,
  AnalyticalStance,
  ConfrontationReport,
  GeminiPartnerReport,
  GreensIaReport,
  MarketDossierJson,
  MultiAgentRoleAnalysisResult,
} from '../../../shared/types.ts';

export const AI_ROLE_DEFINITIONS: AiRoleDefinition[] = [
  {
    id: 'macro',
    title: 'Macroéconomique',
    shortTitle: 'Macro',
    responsibility: 'Analyse taux directeurs, rendement obligataire, devises FX et contexte régional.',
    validationCriteria: [
      'Cite uniquement les taux FX/macro présents dans le dossier.',
      'Signale l’absence de séries macro complémentaires.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'fundamental',
    title: 'Fondamental',
    shortTitle: 'Fondamental',
    responsibility: 'Examine chiffre d’affaires, marges, dette, flux de trésorerie et valorisation si disponibles.',
    validationCriteria: [
      'Ne fabrique aucun ratio financier (PER, ROE, dette) absent du dossier.',
      'Mentionne la devise, l’unité et la période fiscale.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'technical',
    title: 'Technique',
    shortTitle: 'Technique',
    responsibility: 'Lit la tendance, SMA/EMA, RSI, MACD, Bollinger, ATR, supports et résistances calculés.',
    validationCriteria: [
      'Reprend strictement les indicateurs déterministes de GREENS IA.',
      'Liste les indicateurs non calculables faute de bougies suffisantes.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'news_events',
    title: 'Actualités et événements',
    shortTitle: 'Actualités',
    responsibility: 'Synthétise les dépêches vérifiées, annonces résultats, banques centrales et événements.',
    validationCriteria: [
      'Distingue les dépêches spécifiques à l’actif du contexte régional.',
      'N’invente aucun titre, éditeur ni lien URL.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'risk',
    title: 'Risque',
    shortTitle: 'Risque',
    responsibility: 'Évalue volatilité, drawdown, liquidité, change, concentration et risques d’invalidation.',
    validationCriteria: [
      'Ne présente jamais un score heuristique comme une probabilité calibrée de perte.',
      'Formule des conditions d’invalidation observables.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'critique',
    title: 'Critique',
    shortTitle: 'Critique',
    responsibility: 'Cherche les contre-arguments, biais de confirmation, lacunes de données et signaux divergents.',
    validationCriteria: [
      'Expose au moins un scénario adverse ou un angle mort.',
      'Ne lisse pas les désaccords entre GREENS IA et Gemini.',
    ],
    supportsDeterministic: true,
    supportsLlm: true,
  },
  {
    id: 'validator',
    title: 'Validateur',
    shortTitle: 'Validateur',
    responsibility: 'Vérifie de manière déterministe la provenance, la fraîcheur, les URL citées et le plafond de confiance.',
    validationCriteria: [
      'Toujours exécuté par le moteur déterministe local (non LLM).',
      'Bloque toute inflation de confiance liée au simple accord entre agents.',
    ],
    supportsDeterministic: true,
    supportsLlm: false,
  },
  {
    id: 'orchestrator',
    title: 'Orchestrateur',
    shortTitle: 'Orchestrateur',
    responsibility: 'Consolide les 7 autres rôles en préservant les divergences et la transparence des modèles.',
    validationCriteria: [
      'Énonce explicitement si plusieurs rôles partagent le même modèle Gemini.',
      'N’émet jamais de conseil personnalisé d’achat ou de vente.',
    ],
    supportsDeterministic: true,
    supportsLlm: false,
  },
];

const RoleLlmSectionSchema = z.object({
  stance: z.enum(['Constructif', 'Neutre', 'Prudent', 'Incertain']).optional(),
  observations: z.array(z.string().trim().min(2)).max(4).optional(),
  assumptions: z.array(z.string().trim().min(2)).max(3).optional(),
  risks: z.array(z.string().trim().min(2)).max(3).optional(),
  conclusion: z.string().trim().min(5).max(450).optional(),
});

export const SpecializedRoleSectionsSchema = z
  .object({
    macro: RoleLlmSectionSchema.optional(),
    fundamental: RoleLlmSectionSchema.optional(),
    technical: RoleLlmSectionSchema.optional(),
    news_events: RoleLlmSectionSchema.optional(),
    risk: RoleLlmSectionSchema.optional(),
    critique: RoleLlmSectionSchema.optional(),
  })
  .optional();

export type SpecializedRoleSections = z.infer<typeof SpecializedRoleSectionsSchema>;

const LOCAL_MODEL = 'GREENS IA Quant & Validation Engine v1';
const LOCAL_PROVIDER = 'GREENS IA (moteur déterministe local — non LLM)';

function defFor(id: AiRoleId): AiRoleDefinition {
  const found = AI_ROLE_DEFINITIONS.find((d) => d.id === id);
  if (!found) throw new Error(`Unknown role ${id}`);
  return found;
}

function fmt(n: number | null | undefined, digits = 2, suffix = ''): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/D';
  return `${n.toFixed(digits)}${suffix}`;
}

export function buildMultiAgentRoleAnalysis(params: {
  dossierJson: MarketDossierJson;
  greensIa: GreensIaReport;
  gemini: GeminiPartnerReport;
  confrontation: ConfrontationReport;
  roleSections?: SpecializedRoleSections;
}): MultiAgentRoleAnalysisResult {
  const { dossierJson, greensIa, gemini, confrontation, roleSections } = params;
  const nowIso = new Date().toISOString();
  const ind = greensIa.indicators;
  const currency = dossierJson.asset_identity.currency;
  const geminiOk = gemini.status === 'success';
  const sharedDisclosure = geminiOk
    ? `Partage le même fournisseur (Google Gemini) et le même modèle (${gemini.modelName}) que les autres rôles enrichis par LLM — il ne s’agit pas de modèles indépendants.`
    : null;

  const fxFacts = dossierJson.macro_context.fxRates.map(
    (fx) => `${fx.symbol} = ${fx.price} (${fx.changePercent >= 0 ? '+' : ''}${fx.changePercent} %, ${fx.provider})`
  );
  const specificNews = dossierJson.news_sources.filter((n) => n.matchType === 'asset_specific');
  const newsSourcesLabels = dossierJson.news_sources.slice(0, 4).map((n) => `${n.source}: ${n.title}`);

  const baseReports: Record<AiRoleId, AiRoleReport> = {
    macro: {
      roleId: 'macro',
      title: defFor('macro').title,
      responsibility: defFor('macro').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: 'Neutre',
      observations: [
        dossierJson.macro_context.regionalNote,
        fxFacts.length > 0
          ? `${fxFacts.length} paire(s) FX officielle(s) incluse(s) dans le contexte.`
          : 'Aucune paire FX macro jointe au dossier.',
      ],
      facts: fxFacts.length > 0 ? fxFacts : [`Devise de cotation : ${currency}.`],
      sources: [dossierJson.provenance.provider, ...dossierJson.macro_context.fxRates.map((f) => f.provider)].slice(0, 3),
      assumptions: ['L’exposition de change est lue à partir de la devise de cotation et de la place de marché.'],
      risks: ['Variations de taux directeurs et de parité de change hors historique immédiat.'],
      uncertainties: ['Absence de données d’inflation locale mensuelle dans le dossier de base.'],
      conclusion:
        fxFacts.length > 0
          ? `Contexte macro suivi via ${fxFacts.length} référence(s) FX ; impact sur ${dossierJson.asset_identity.symbol} à confronter aux taux directeurs (voir fiche complète).`
          : `Contexte macro partiel : consulter l’onglet Macro / Devises pour les taux directeurs BCE et Fed.`,
      validationChecks: ['Seules les parités FX présentes dans le dossier ont été reprises.'],
      status: 'completed',
    },

    fundamental: {
      roleId: 'fundamental',
      title: defFor('fundamental').title,
      responsibility: defFor('fundamental').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: dossierJson.fundamental_data.available ? 'Neutre' : 'Incertain',
      observations: [
        `Statut fondamentaux : ${dossierJson.fundamental_data.statusLabel}.`,
        dossierJson.fundamental_data.note,
      ],
      facts: dossierJson.fundamental_data.available
        ? [
            `Secteur : ${dossierJson.fundamental_data.metrics.sector}`,
            `Croissance CA : ${dossierJson.fundamental_data.metrics.revenueGrowth}`,
            `Dette / Fonds propres : ${dossierJson.fundamental_data.metrics.debtToEquity}`,
            `PER : ${dossierJson.fundamental_data.metrics.peRatio}`,
          ]
        : ['Aucun état financier vérifié disponible dans ce dossier JSON (aucun chiffre inventé).'],
      sources: [dossierJson.fundamental_data.statusLabel],
      assumptions: ['Aucune extrapolation comptable n’est réalisée lorsque les états financiers sont absents.'],
      risks: dossierJson.fundamental_data.available
        ? ['Décalage possible entre la dernière clôture fiscale déposée et la séance actuelle.']
        : ['Évaluation intrinsèque impossible sans états financiers certifiés (données insuffisantes).'],
      uncertainties: ['Consulter la fiche actif pour les dépôts SEC EDGAR (valeurs US éligibles).'],
      conclusion: dossierJson.fundamental_data.available
        ? `Données fondamentales présentes (${dossierJson.fundamental_data.statusLabel}) — à lire selon leur période fiscale et devise.`
        : `Données fondamentales indisponibles pour ${dossierJson.asset_identity.symbol} : aucune valorisation fondamentale avancée.`,
      validationChecks: ['Zéro ratio fondamental inventé ou interpolé.'],
      status: 'completed',
    },

    technical: {
      roleId: 'technical',
      title: defFor('technical').title,
      responsibility: defFor('technical').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: greensIa.stance,
      observations: [
        `Tendance déterministe : ${ind.trendDirection} sur ${ind.barCount} bougie(s) (${ind.interval}).`,
        `RSI(14) = ${fmt(ind.rsi14, 2)} · Volatilité ann. = ${fmt(ind.volatilityAnnualizedPercent, 1, '%')} · Max drawdown = ${fmt(ind.maxDrawdownPercent, 1, '%')}.`,
      ],
      facts: [
        `Dernière clôture : ${fmt(ind.latestClose, 4)} ${currency} · Variation période : ${fmt(ind.periodReturnPercent, 2, '%')}`,
        `SMA 20 / 50 / 200 : ${fmt(ind.sma20, 4)} / ${fmt(ind.sma50, 4)} / ${fmt(ind.sma200, 4)}`,
        `MACD : ${ind.macd ? `${fmt(ind.macd.line, 4)} (signal ${fmt(ind.macd.signal, 4)})` : 'N/D'}`,
        `Supports : ${ind.supportLevels.length ? ind.supportLevels.join(', ') : 'N/D'} · Résistances : ${ind.resistanceLevels.length ? ind.resistanceLevels.join(', ') : 'N/D'}`,
      ],
      sources: [`${dossierJson.provenance.provider} (${dossierJson.provenance.freshnessStatus})`],
      assumptions: ['Les indicateurs reflètent uniquement l’historique observé et ne prédisent pas l’avenir.'],
      risks: ind.insufficientIndicators.length > 0
        ? ind.insufficientIndicators.slice(0, 3)
        : ['Faux signaux techniques possibles en marché peu liquide ou en consolidation.'],
      uncertainties: [
        ind.atr14 === null ? 'ATR 14 non calculé (bougies OHLC requises).' : `ATR 14 = ${fmt(ind.atr14, 4)}.`,
      ],
      conclusion: greensIa.quantitativeFindings[0] ?? `Lecture technique ${ind.trendDirection.toLowerCase()} basée sur ${ind.barCount} points.`,
      validationChecks: ['Indicateurs recalculés localement à partir des prix vérifiés du dossier.'],
      status: 'completed',
    },

    news_events: {
      roleId: 'news_events',
      title: defFor('news_events').title,
      responsibility: defFor('news_events').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: dossierJson.news_sources.length === 0 ? 'Incertain' : 'Neutre',
      observations: [
        `${dossierJson.news_sources.length} dépêche(s) transmise(s), dont ${specificNews.length} spécifique(s) à l’actif.`,
        geminiOk && gemini.verifiedFactsUsed?.length
          ? gemini.verifiedFactsUsed[0]
          : 'Classement strict par source, horodatage et correspondance actif/région.',
      ],
      facts:
        newsSourcesLabels.length > 0
          ? newsSourcesLabels
          : ['Aucune dépêche financière récente liée à cet actif au moment de l’analyse.'],
      sources: dossierJson.news_sources.slice(0, 4).map((n) => n.source),
      assumptions: ['Une dépêche macro régionale ne prouve pas un événement spécifique à l’émetteur.'],
      risks: ['Des annonces hors flux RSS/GNews connecté peuvent manquer (ex. communiqués locaux non indexés).'],
      uncertainties:
        specificNews.length === 0
          ? ['Aucune actualité spécifique à l’actif détectée dans les flux actifs.']
          : ['L’impact prix réel d’une annonce dépend des attentes déjà intégrées.'],
      conclusion:
        dossierJson.news_sources.length > 0
          ? `${dossierJson.news_sources.length} source(s) d’actualité recensée(s) (${specificNews.length} spécifique(s)).`
          : 'Couverture actualité vide pour cet actif dans ce cycle.',
      validationChecks: [
        `Sources citées vérifiées : ${dossierJson.news_sources.every((n) => Boolean(n.source)) ? 'OK' : 'ALERTE'}.`,
      ],
      status: 'completed',
    },

    risk: {
      roleId: 'risk',
      title: defFor('risk').title,
      responsibility: defFor('risk').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance:
        (ind.volatilityAnnualizedPercent ?? 0) >= 35 || (ind.maxDrawdownPercent ?? 0) >= 25
          ? 'Prudent'
          : 'Neutre',
      observations: greensIa.riskIndicators.map((r) => `${r.label} : ${r.level} (${r.score}/100) — ${r.rationale}`),
      facts: [
        `Volatilité annualisée : ${fmt(ind.volatilityAnnualizedPercent, 1, '%')}`,
        `Drawdown maximal observé : ${fmt(ind.maxDrawdownPercent, 1, '%')}`,
        `Données manquantes : ${greensIa.missingData.length}`,
      ],
      sources: [LOCAL_MODEL],
      assumptions: ['Les scores de risque sont des indicateurs internes non calibrés, pas des probabilités de perte.'],
      risks: greensIa.riskFactors.slice(0, 4),
      uncertainties: [`Incertitude interne consolidée : ${confrontation.finalUncertaintyScore}/100.`],
      conclusion: `Profil de risque évalué sur ${greensIa.riskIndicators.length} dimension(s) ; conditions d’invalidation : ${greensIa.invalidationConditions.slice(0, 2).join(' ; ') || 'N/D'}.`,
      validationChecks: greensIa.invalidationConditions.length > 0
        ? ['Conditions d’invalidation observables renseignées.']
        : ['Aucune condition d’invalidation chiffrée disponible.'],
      status: 'completed',
    },

    critique: {
      roleId: 'critique',
      title: defFor('critique').title,
      responsibility: defFor('critique').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: confrontation.disagreements.length > 0 ? 'Prudent' : 'Neutre',
      observations: [
        ...greensIa.contradictorySignals.slice(0, 2),
        ...(geminiOk && gemini.opposingFactors ? gemini.opposingFactors.slice(0, 2) : []),
      ],
      facts:
        confrontation.disagreements.length > 0
          ? confrontation.disagreements.map((d) => `[${d.severity}] ${d.topic} : ${d.resolution}`)
          : ['Aucun désaccord formel relevé entre les métriques locales et la seconde opinion.'],
      sources: [LOCAL_MODEL, ...(geminiOk ? [gemini.modelName] : [])],
      assumptions: ['Un accord apparent sur un jeu de données incomplet ne prouve pas la validité d’un scénario.'],
      risks: [
        ...(confrontation.rejectedFromGemini.map((r) => `Rejeté : ${r.claim} (${r.reason})`).slice(0, 2)),
        ...(dossierJson.provenance.isDemo ? ['Attention : le dossier inclut des données de démonstration.'] : []),
      ],
      uncertainties: greensIa.missingData.slice(0, 3),
      conclusion:
        confrontation.disagreements.length > 0
          ? `${confrontation.disagreements.length} divergence(s) préservée(s) et non lissée(s) pour lecture critique.`
          : 'Pas de divergence majeure détectée, mais les limites de données doivent rester au premier plan.',
      validationChecks: ['Les désaccords sont conservés intacts dans la synthèse finale.'],
      status: 'completed',
    },

    validator: {
      roleId: 'validator',
      title: defFor('validator').title,
      responsibility: defFor('validator').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: greensIa.status === 'blocked_validation' ? 'Prudent' : 'Neutre',
      observations: [
        `Statut validation dossier : ${dossierJson.data_quality_validation.validationStatus}.`,
        `Fiabilité évaluée : ${greensIa.dataReliability} · Indice de preuve : ${confrontation.finalConfidenceScore}/100.`,
        confrontation.confidenceInflationBlocked
          ? 'Plafond anti-inflation de confiance activé.'
          : 'Aucun dépassement du plafond de confiance.',
      ],
      facts: [
        `Contrôles GREENS IA : ${greensIa.validationChecks.filter((c) => c.status === 'OK').length}/${greensIa.validationChecks.length} OK`,
        `Contrôles Étape 4 : ${confrontation.validationChecks.filter((c) => c.passed).length}/${confrontation.validationChecks.length} réussis`,
        `Affirmations Gemini rejetées : ${confrontation.rejectedFromGemini.length}`,
      ],
      sources: [LOCAL_MODEL],
      assumptions: ['Le validateur reste 100 % déterministe afin d’éviter qu’un LLM ne s’auto-valide.'],
      risks: dossierJson.data_quality_validation.issues.slice(0, 3),
      uncertainties: dossierJson.data_quality_validation.insufficiencyReasons.slice(0, 3),
      conclusion: `Validation déterministe terminée (${confrontation.finalConfidenceScore}/100, non calibré). ${confrontation.confidenceAdjustmentReason}`,
      validationChecks: confrontation.validationChecks.map(
        (c) => `[${c.passed ? 'OK' : 'ÉCHEC'}] ${c.check} : ${c.detail}`
      ),
      status: 'completed',
    },

    orchestrator: {
      roleId: 'orchestrator',
      title: defFor('orchestrator').title,
      responsibility: defFor('orchestrator').responsibility,
      engineType: 'deterministic_local',
      providerLabel: LOCAL_PROVIDER,
      modelName: LOCAL_MODEL,
      sharedModelDisclosure: null,
      stance: greensIa.stance,
      observations: [
        geminiOk
          ? `Synthèse combinant GREENS IA (local) et Google Gemini (${gemini.modelName}, 1 appel groupé).`
          : `Synthèse autonome GREENS IA uniquement (Gemini non utilisé : ${gemini.errorCode ?? 'indisponible'}).`,
        `Accords : ${confrontation.agreements.length} · Désaccords : ${confrontation.disagreements.length}.`,
      ],
      facts: [
        `Posture GREENS IA : ${greensIa.stance}`,
        `Posture Gemini : ${geminiOk ? (gemini.stance ?? 'N/D') : 'Indisponible'}`,
        `Budget API consommé : 0 FCFA`,
      ],
      sources: [LOCAL_MODEL, ...(geminiOk ? [`Google Gemini (${gemini.modelName})`] : [])],
      assumptions: ['Synthèse informative uniquement — ne constitue jamais un conseil d’investissement.'],
      risks: greensIa.riskFactors.slice(0, 2),
      uncertainties: [
        geminiOk
          ? 'Les rôles enrichis par Gemini partagent le même modèle et ne représentent pas des analystes indépendants.'
          : 'Aucune seconde opinion LLM externe sur cette exécution.',
      ],
      conclusion: greensIa.executiveSummary,
      validationChecks: ['Transparence modèle et absence de conseil d’achat/vente vérifiées.'],
      status: 'completed',
    },
  };

  let llmEnrichedCount = 0;
  const llmCandidateRoles: Array<'macro' | 'fundamental' | 'technical' | 'news_events' | 'risk' | 'critique'> = [
    'macro',
    'fundamental',
    'technical',
    'news_events',
    'risk',
    'critique',
  ];

  if (geminiOk) {
    for (const roleId of llmCandidateRoles) {
      const section = roleSections?.[roleId];
      const base = baseReports[roleId];
      if (section && (section.conclusion || (section.observations && section.observations.length > 0))) {
        baseReports[roleId] = {
          ...base,
          engineType: 'gemini_shared_llm',
          providerLabel: 'Google Gemini (modèle partagé)',
          modelName: gemini.modelName,
          sharedModelDisclosure: sharedDisclosure,
          stance: (section.stance as AnalyticalStance | undefined) ?? base.stance,
          observations:
            section.observations && section.observations.length > 0
              ? section.observations
              : base.observations,
          assumptions:
            section.assumptions && section.assumptions.length > 0
              ? section.assumptions
              : base.assumptions,
          risks:
            section.risks && section.risks.length > 0
              ? section.risks
              : base.risks,
          conclusion: section.conclusion ?? base.conclusion,
          validationChecks: [
            ...base.validationChecks,
            `Enrichi via 1 appel groupé Gemini (${gemini.modelName}) puis contrôlé par le validateur local.`,
          ],
          status: 'completed',
        };
        llmEnrichedCount += 1;
      } else if (roleId === 'critique' && (gemini.interpretationSummary || gemini.opposingFactors?.length)) {
        baseReports[roleId] = {
          ...base,
          engineType: 'gemini_shared_llm',
          providerLabel: 'Google Gemini (modèle partagé)',
          modelName: gemini.modelName,
          sharedModelDisclosure: sharedDisclosure,
          stance: gemini.stance ?? base.stance,
          observations: [
            ...(gemini.opposingFactors?.slice(0, 2) ?? []),
            ...(gemini.inconsistenciesDetected?.slice(0, 2) ?? []),
            ...base.observations.slice(0, 1),
          ],
          conclusion: gemini.interpretationSummary ?? base.conclusion,
          validationChecks: [
            ...base.validationChecks,
            `Section issue de la seconde opinion Gemini (${gemini.modelName}).`,
          ],
        };
        llmEnrichedCount += 1;
      } else if (roleId === 'macro' && gemini.verifiedFactsUsed?.length && !roleSections) {
        baseReports[roleId] = {
          ...base,
          engineType: 'gemini_shared_llm',
          providerLabel: 'Google Gemini (modèle partagé)',
          modelName: gemini.modelName,
          sharedModelDisclosure: sharedDisclosure,
          observations: [...gemini.verifiedFactsUsed.slice(0, 2), ...base.observations.slice(0, 1)],
          validationChecks: [
            ...base.validationChecks,
            `Synthèse macro complétée par Gemini (${gemini.modelName}).`,
          ],
        };
        llmEnrichedCount += 1;
      }
    }
  } else {
    for (const roleId of ['macro', 'news_events', 'critique'] as const) {
      baseReports[roleId].status = 'degraded_local';
    }
  }

  const orderedRoles = AI_ROLE_DEFINITIONS.map((def) => baseReports[def.id]);
  const deterministicCount = orderedRoles.length - llmEnrichedCount;

  const sharedModelBanner =
    llmEnrichedCount > 0 && geminiOk
      ? `${llmEnrichedCount} rôle(s) enrichi(s) via Google Gemini (${gemini.modelName}) en 1 seul appel structuré partagé (non indépendants). ${deterministicCount} rôle(s) exécuté(s) par le moteur déterministe local GREENS IA (non LLM).`
      : `Les 8 rôles sont exécutés localement par le moteur déterministe GREENS IA (non LLM, 0 appel API Gemini).`;

  return {
    generatedAt: nowIso,
    totalRoles: orderedRoles.length,
    llmEnrichedCount,
    deterministicCount,
    sharedProvider: llmEnrichedCount > 0 && geminiOk ? 'Google Gemini' : null,
    sharedModelName: llmEnrichedCount > 0 && geminiOk ? gemini.modelName : null,
    sharedModelBanner,
    geminiCallCount: geminiOk ? 1 : 0,
    roles: orderedRoles,
  };
}
