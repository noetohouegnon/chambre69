import type {
  CompanyAnalysisSheet,
  FundamentalMetricsSnapshot,
  HorizonReturnScenarios,
  MacroSnapshot,
  MarketAlert,
  MarketAsset,
  NewsArticle,
  ReturnScenario,
  ReturnScenariosReport,
  RiskFactorContribution,
  RiskReturnComparisonRow,
  RiskScoreReport,
  TechnicalIndicatorsSnapshot,
  TrackedInstrumentEntry,
} from '../../../shared/types.ts';
import {
  computeSeriesCorrelation,
  computeTechnicalIndicatorsForAsset,
  computeTechnicalIndicatorsFromSeries,
} from '../ai/technicalIndicators.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function r2(v: number): number {
  return Number(v.toFixed(2));
}

export const MINIMUM_SCENARIO_BARS = 30;

export function computeRiskScore(params: {
  asset: MarketAsset | null;
  instrument?: TrackedInstrumentEntry;
  technical: TechnicalIndicatorsSnapshot;
  fundamentals: FundamentalMetricsSnapshot;
  linkedNews: NewsArticle[];
  benchmarkAsset?: MarketAsset | null;
}): RiskScoreReport {
  const { asset, instrument, technical, fundamentals, linkedNews, benchmarkAsset } = params;
  const factors: RiskFactorContribution[] = [];

  const addFactor = (
    id: string,
    label: string,
    weight: number,
    rawScore: number | null,
    evidence: string
  ) => {
    const available = rawScore !== null && Number.isFinite(rawScore);
    // Conservative neutral-elevated default (55) when a dimension is missing
    const effective = available ? clamp(Math.round(rawScore as number), 0, 100) : 55;
    factors.push({
      id,
      label,
      weight,
      rawScore: available ? effective : null,
      weightedScore: r2((effective * weight) / 100),
      available,
      evidence,
    });
  };

  // 1. Volatilité historique (20%)
  const vol = technical.volatilityAnnualizedPercent;
  addFactor(
    'volatility',
    'Volatilité historique annualisée',
    20,
    vol !== null ? clamp((vol / 50) * 100, 8, 100) : null,
    vol !== null ? `Volatilité annualisée : ${vol.toFixed(1)} % (référence 50 % = 100).` : 'Historique insuffisant pour calculer la volatilité.'
  );

  // 2. Drawdown maximal (15%)
  const dd = technical.maxDrawdownPercent;
  addFactor(
    'drawdown',
    'Drawdown maximal observé',
    15,
    dd !== null ? clamp((dd / 45) * 100, 5, 100) : null,
    dd !== null ? `Baisse pic-à-creux maximale : ${dd.toFixed(1)} %.` : 'Drawdown indisponible (< 2 points).'
  );

  // 3. Endettement / levier fondamental (12%)
  const dte = fundamentals.metrics.debtToEquity.value;
  addFactor(
    'leverage',
    'Levier / endettement (Dette LT / FP)',
    12,
    dte !== null ? clamp(dte * 35, 10, 100) : null,
    dte !== null ? `Ratio Dette LT / Fonds propres : ${dte.toFixed(2)}x (${fundamentals.provider}).` : 'États financiers indisponibles (score neutre prudent appliqué).'
  );

  // 4. Liquidité / volume (10%)
  const hasVol = technical.volumeAverage20 !== null && technical.volumeAverage20 > 0;
  const isFx = (asset?.category ?? instrument?.category) === 'DEVISE';
  addFactor(
    'liquidity',
    'Liquidité / profondeur observée',
    10,
    isFx ? 20 : hasVol ? clamp(60 - Math.log10(Math.max(10, technical.volumeAverage20 as number)) * 7, 12, 85) : null,
    isFx
      ? 'Paire FX de référence (marché interbancaire liquide).'
      : hasVol
        ? `Volume moyen 20 séances : ${Math.round(technical.volumeAverage20 as number).toLocaleString('fr-FR')}.`
        : 'Volume de transaction absent de la source.'
  );

  // 5. Risque sectoriel (8%)
  const sector = (asset?.sector ?? 'Non classifié').toLowerCase();
  const sectorScore = sector.includes('devise')
    ? 28
    : sector.includes('technolog') || sector.includes('énergie') || sector.includes('matières')
      ? 62
      : sector.includes('finance') || sector.includes('industrie')
        ? 54
        : sector.includes('santé') || sector.includes('consommation') || sector.includes('télécom')
          ? 42
          : 52;
  addFactor('sector', 'Sensibilité sectorielle', 8, sectorScore, `Secteur : ${asset?.sector ?? 'Non classifié'}.`);

  // 6. Risque de change (10%)
  const currency = (asset?.currency ?? instrument?.currency ?? 'USD').toUpperCase();
  const fxRisk =
    currency === 'USD' || currency === 'EUR' || currency === 'CHF'
      ? 25
      : currency === 'XOF'
        ? 30
        : currency === 'ZAR' || currency === 'MAD'
          ? 52
          : 68;
  addFactor(
    'fx',
    'Risque de change (devise)',
    10,
    fxRisk,
    currency === 'XOF'
      ? 'Devise XOF (parité fixe avec l’EUR à 655,957, risque vs USD).'
      : `Devise de cotation : ${currency}.`
  );

  // 7. Risque macro & géographique (7%)
  const geo = asset?.geographicRegion ?? instrument?.geographicRegion ?? 'NORTH_AMERICA';
  const macroScore = geo === 'NORTH_AMERICA' || geo === 'EUROPE' ? 35 : geo === 'ASIA_PACIFIC' ? 45 : 58;
  addFactor('macro', 'Exposition macroéconomique', 7, macroScore, `Zone géographique : ${geo}.`);

  // 8. Risque réglementaire (5%)
  const regNews = linkedNews.filter((n) => n.category === 'regulatory_decisions').length;
  addFactor(
    'regulatory',
    'Risque réglementaire',
    5,
    clamp(30 + regNews * 20, 25, 90),
    regNews > 0 ? `${regNews} dépêche(s) réglementaire(s) récente(s) liée(s).` : 'Aucun événement réglementaire majeur détecté dans les flux.'
  );

  // 9. Risque actualités / résultats (8%)
  const criticalNews = linkedNews.filter(
    (n) => n.importance === 'Critique' || n.sentimentTag === 'Prudent'
  ).length;
  addFactor(
    'news',
    'Risque actualités / résultats',
    8,
    linkedNews.length > 0 ? clamp(30 + criticalNews * 18, 20, 92) : null,
    linkedNews.length > 0
      ? `${linkedNews.length} dépêche(s) liée(s), dont ${criticalNews} sensible(s)/prudente(s).`
      : 'Aucune dépêche spécifique récente.'
  );

  // 10. Corrélation / concentration benchmark (5%)
  let corrScore: number | null = null;
  let corrNote = 'Corrélation benchmark non calculable.';
  if (asset && benchmarkAsset && asset.symbol !== benchmarkAsset.symbol) {
    const c = computeSeriesCorrelation(asset.history, benchmarkAsset.history);
    if (c.correlation !== null) {
      corrScore = clamp(Math.round(Math.abs(c.correlation) * 80), 15, 85);
      corrNote = `Corrélation avec ${benchmarkAsset.symbol} : ${c.correlation.toFixed(2)} (${c.overlappingPoints} pts).`;
    }
  }
  addFactor('correlation', 'Dépendance / corrélation marché', 5, corrScore, corrNote);

  const availableWeight = factors.filter((f) => f.available).reduce((s, f) => s + f.weight, 0);
  const baseTotal = factors.reduce((s, f) => s + f.weightedScore, 0);
  const missingPenalty = availableWeight < 50 ? 10 : availableWeight < 75 ? 4 : 0;
  const overallScore = clamp(Math.round(baseTotal + missingPenalty), 0, 100);

  const level: RiskScoreReport['level'] =
    overallScore >= 75
      ? 'Très élevé'
      : overallScore >= 55
        ? 'Élevé'
        : overallScore >= 35
          ? 'Modéré'
          : 'Faible';

  return {
    overallScore,
    level,
    dataCoveragePct: Math.round(availableWeight),
    isIncomplete: availableWeight < 65,
    factors,
    disclaimer:
      'Score composite interne heuristique (0–100) fondé uniquement sur les données disponibles. Il ne constitue PAS une probabilité calibrée de perte ni un conseil en investissement.',
  };
}

export function computeReturnScenarios(asset: MarketAsset | null): ReturnScenariosReport {
  const currency = asset?.currency ?? 'USD';
  const disclaimer =
    'Fourchettes empiriques dérivées uniquement de la dérive et de la volatilité historiques observées (non garanties). Les performances passées ne préjugent pas des performances futures — aucun conseil d’achat ou de vente.';

  if (!asset) {
    return {
      status: 'INSUFFICIENT_DATA',
      barsUsed: 0,
      minimumBarsRequired: MINIMUM_SCENARIO_BARS,
      referencePeriodStart: null,
      referencePeriodEnd: null,
      currency,
      annualizedDriftPct: null,
      annualizedVolatilityPct: null,
      horizons: [],
      reason: 'Aucune série historique connectée ou importée pour cet actif.',
      disclaimer,
    };
  }

  const closes = asset.candles?.length
    ? asset.candles.map((c) => c.close)
    : asset.history.map((h) => h.value);
  const dates = asset.candles?.length
    ? asset.candles.map((c) => c.date)
    : asset.history.map((h) => h.date);

  if (closes.length < MINIMUM_SCENARIO_BARS) {
    return {
      status: 'INSUFFICIENT_DATA',
      barsUsed: closes.length,
      minimumBarsRequired: MINIMUM_SCENARIO_BARS,
      referencePeriodStart: dates[0] ?? null,
      referencePeriodEnd: dates[dates.length - 1] ?? null,
      currency,
      annualizedDriftPct: null,
      annualizedVolatilityPct: null,
      horizons: [],
      reason: `Historique insuffisant (${closes.length} séances reçues, minimum ${MINIMUM_SCENARIO_BARS} requis pour estimer des fourchettes empiriques).`,
      disclaimer,
    };
  }

  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (logReturns.length < MINIMUM_SCENARIO_BARS - 1) {
    return {
      status: 'INSUFFICIENT_DATA',
      barsUsed: closes.length,
      minimumBarsRequired: MINIMUM_SCENARIO_BARS,
      referencePeriodStart: dates[0] ?? null,
      referencePeriodEnd: dates[dates.length - 1] ?? null,
      currency,
      annualizedDriftPct: null,
      annualizedVolatilityPct: null,
      horizons: [],
      reason: 'Rendements logarithmiques valides insuffisants.',
      disclaimer,
    };
  }

  const mean = logReturns.reduce((s, r) => s + r, 0) / logReturns.length;
  const variance =
    logReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, logReturns.length - 1);
  const dailyStd = Math.sqrt(variance);
  // Dampen historical drift conservatively to avoid extrapolating bubbles
  const rawAnnDrift = mean * 252;
  const dampenedAnnDrift = clamp(rawAnnDrift * 0.5, -0.3, 0.3);
  const annVol = clamp(dailyStd * Math.sqrt(252), 0.01, 1.5);

  const horizonSpecs: Array<{
    horizon: HorizonReturnScenarios['horizon'];
    label: string;
    tradingDays: number;
  }> = [
    { horizon: 'court_terme', label: 'Court terme (~1 mois · 21 séances)', tradingDays: 21 },
    { horizon: 'moyen_terme', label: 'Moyen terme (~6 mois · 126 séances)', tradingDays: 126 },
    { horizon: 'long_terme', label: 'Long terme (~12 mois · 252 séances)', tradingDays: 252 },
  ];

  const toSimplePct = (logVal: number) => r2((Math.exp(clamp(logVal, -2, 2)) - 1) * 100);

  const horizons: HorizonReturnScenarios[] = horizonSpecs.map((spec) => {
    const t = spec.tradingDays / 252;
    const muT = dampenedAnnDrift * t;
    const sigmaT = annVol * Math.sqrt(t);

    const scenarios: ReturnScenario[] = [
      {
        case: 'bullish',
        label: 'Scénario haussier (favorable)',
        minReturnPct: toSimplePct(muT + 0.35 * sigmaT),
        expectedReturnPct: toSimplePct(muT + 0.85 * sigmaT),
        maxReturnPct: toSimplePct(muT + 1.35 * sigmaT),
        hypotheses: [
          'Poursuite ou amélioration de la tendance observée avec volatilité contenue.',
          'Contexte macroéconomique et résultats sans choc négatif majeur.',
        ],
        favorableFactors: [
          'Dérive historique positive amortie ou cassure de résistance.',
          'Détente des taux directeurs ou amélioration des flux.',
        ],
        invalidationRisks: [
          'Rupture du support majeur ou surprise négative sur résultats/macro.',
        ],
      },
      {
        case: 'central',
        label: 'Scénario central (base empirique)',
        minReturnPct: toSimplePct(muT - 0.35 * sigmaT),
        expectedReturnPct: toSimplePct(muT),
        maxReturnPct: toSimplePct(muT + 0.35 * sigmaT),
        hypotheses: [
          `Maintien d’un régime proche de la volatilité observée (${r2(annVol * 100)} %/an).`,
          'Dérive historique amortie de 50 % pour éviter la sur-extrapolation.',
        ],
        favorableFactors: ['Stabilité de la devise et continuité des conditions de marché.'],
        invalidationRisks: ['Changement brutal de régime de volatilité (ratio > 1,5x).'],
      },
      {
        case: 'bearish',
        label: 'Scénario baissier (adverse)',
        minReturnPct: toSimplePct(muT - 1.35 * sigmaT),
        expectedReturnPct: toSimplePct(muT - 0.85 * sigmaT),
        maxReturnPct: toSimplePct(muT - 0.35 * sigmaT),
        hypotheses: [
          'Pression vendeuse comparable à un écart négatif de -0,85 à -1,35 sigma.',
          'Détérioration macroéconomique, réglementaire ou des perspectives de bénéfices.',
        ],
        favorableFactors: ['Limitation de la baisse uniquement si les supports techniques tiennent.'],
        invalidationRisks: ['Risque de queues épaisses pouvant dépasser la borne estimée.'],
      },
    ];

    return {
      horizon: spec.horizon,
      label: spec.label,
      tradingDays: spec.tradingDays,
      scenarios,
    };
  });

  return {
    status: 'AVAILABLE',
    barsUsed: closes.length,
    minimumBarsRequired: MINIMUM_SCENARIO_BARS,
    referencePeriodStart: dates[0] ?? null,
    referencePeriodEnd: dates[dates.length - 1] ?? null,
    currency,
    annualizedDriftPct: r2(rawAnnDrift * 100),
    annualizedVolatilityPct: r2(annVol * 100),
    horizons,
    disclaimer,
  };
}

export function buildCompanyAnalysisSheet(params: {
  symbol: string;
  asset: MarketAsset | null;
  instrument?: TrackedInstrumentEntry;
  fundamentals: FundamentalMetricsSnapshot;
  macro: MacroSnapshot;
  linkedNews: NewsArticle[];
  relatedAlerts: MarketAlert[];
  pastAnalyses: CompanyAnalysisSheet['pastAnalyses'];
  benchmarkAsset?: MarketAsset | null;
}): CompanyAnalysisSheet {
  const {
    symbol,
    asset,
    instrument,
    fundamentals,
    macro,
    linkedNews,
    relatedAlerts,
    pastAnalyses,
    benchmarkAsset,
  } = params;

  const technical = asset
    ? computeTechnicalIndicatorsForAsset(asset)
    : computeTechnicalIndicatorsFromSeries({ history: [] });

  const riskScore = computeRiskScore({
    asset,
    instrument,
    technical,
    fundamentals,
    linkedNews,
    benchmarkAsset,
  });

  const returnScenarios = computeReturnScenarios(asset);

  return {
    symbol: symbol.toUpperCase(),
    name: asset?.name ?? instrument?.name ?? fundamentals.entityName ?? symbol.toUpperCase(),
    exchangeCode: asset?.exchangeCode ?? instrument?.exchangeCode ?? (fundamentals.cik ? 'US_SEC' : 'N/D'),
    exchangeName: asset?.exchange ?? instrument?.exchangeName ?? (fundamentals.cik ? 'Marché US (dépôt SEC EDGAR)' : 'Non connecté'),
    country: asset?.country ?? instrument?.country ?? (fundamentals.cik ? 'États-Unis' : 'International'),
    region: asset?.region ?? 'GLOBAL',
    geographicRegion: asset?.geographicRegion ?? instrument?.geographicRegion ?? 'NORTH_AMERICA',
    sector: asset?.sector ?? (asset?.category === 'DEVISE' ? 'Devises / FX' : 'Non classifié'),
    currency: asset?.currency ?? instrument?.currency ?? fundamentals.currency ?? 'USD',
    category: asset?.category ?? instrument?.category ?? 'ACTION',
    generatedAt: new Date().toISOString(),
    dataStatus: asset?.dataStatus ?? instrument?.dataStatus ?? 'NOT_CONFIGURED',
    isDemo: Boolean(asset?.isDemo),
    quote: asset,
    ...(instrument?.unavailableReason ? { unavailableReason: instrument.unavailableReason } : {}),
    technical,
    fundamentals,
    macro,
    riskScore,
    returnScenarios,
    linkedNews,
    relatedAlerts,
    pastAnalyses,
    disclaimer:
      'Fiche d’analyse générée par GREENS à titre strictement informatif à partir de données vérifiées/importées. Aucune donnée manquante n’est inventée ; ceci ne constitue pas un conseil en investissement.',
  };
}

export function buildRiskReturnComparisonTable(
  instruments: TrackedInstrumentEntry[],
  benchmarkAsset: MarketAsset | null,
  allNews: NewsArticle[]
): RiskReturnComparisonRow[] {
  const benchmarkSymbol = benchmarkAsset?.symbol ?? 'EURUSD';
  const benchmarkInd = benchmarkAsset ? computeTechnicalIndicatorsForAsset(benchmarkAsset) : null;
  const benchRet = benchmarkInd?.returnsByPeriod?.m3 ?? benchmarkInd?.periodReturnPercent ?? null;

  const emptyFund = (symbol: string): FundamentalMetricsSnapshot => ({
    symbol,
    entityName: null,
    cik: null,
    available: false,
    status: 'INSUFFICIENT_DATA',
    provider: 'Non chargé dans la table synthétique',
    currency: null,
    fiscalPeriod: null,
    filedAt: null,
    fetchedAt: new Date().toISOString(),
    sourceUrl: null,
    note: '',
    metrics: {
      revenue: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      revenueGrowthYoY: { label: '', value: null, unit: '%', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      netIncome: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      netMarginPct: { label: '', value: null, unit: '%', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      operatingIncome: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      longTermDebt: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      cashAndEquivalents: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      operatingCashFlow: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      freeCashFlow: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      stockholdersEquity: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      totalAssets: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      debtToEquity: { label: '', value: null, unit: 'ratio', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      roePct: { label: '', value: null, unit: '%', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      roaPct: { label: '', value: null, unit: '%', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      epsDiluted: { label: '', value: null, unit: 'USD/action', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
      dividendsPaid: { label: '', value: null, unit: 'USD', currency: null, period: null, filedAt: null, source: '', formatted: 'N/D' },
    },
  });

  const rows: RiskReturnComparisonRow[] = [];
  for (const inst of instruments) {
    if (!inst.asset || inst.dataStatus === 'DEMO' || inst.dataStatus === 'NOT_CONFIGURED') continue;
    const asset = inst.asset;
    const technical = computeTechnicalIndicatorsForAsset(asset);
    const linkedNews = allNews.filter((n) =>
      n.relatedSymbols.some((s) => s.toUpperCase() === asset.symbol.toUpperCase())
    );
    const risk = computeRiskScore({
      asset,
      instrument: inst,
      technical,
      fundamentals: emptyFund(asset.symbol),
      linkedNews,
      benchmarkAsset,
    });
    const scenarios = computeReturnScenarios(asset);
    const mediumCentral = scenarios.horizons
      .find((h) => h.horizon === 'moyen_terme')
      ?.scenarios.find((s) => s.case === 'central')?.expectedReturnPct ?? null;
    const histRet = technical.returnsByPeriod?.m3 ?? technical.periodReturnPercent;

    rows.push({
      symbol: asset.symbol,
      name: asset.name,
      exchangeCode: inst.exchangeCode,
      sector: asset.sector ?? (asset.category === 'DEVISE' ? 'Devises / FX' : 'Non classifié'),
      currency: asset.currency,
      dataStatus: inst.dataStatus,
      price: asset.price,
      historicalReturnPct: histRet,
      volatilityPct: technical.volatilityAnnualizedPercent,
      maxDrawdownPct: technical.maxDrawdownPercent,
      riskScore: risk.overallScore,
      riskLevel: risk.level,
      centralMediumTermReturnPct: mediumCentral,
      relativeToBenchmarkPct:
        histRet !== null && benchRet !== null && asset.symbol !== benchmarkSymbol
          ? r2(histRet - benchRet)
          : null,
      benchmarkSymbol,
      barsUsed: technical.barCount,
    });
  }

  return rows.sort((a, b) => (a.riskScore ?? 999) - (b.riskScore ?? 999));
}
