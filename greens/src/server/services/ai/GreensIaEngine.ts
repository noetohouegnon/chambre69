import crypto from 'node:crypto';
import type {
  AnalyticalStance,
  AssetComparisonResult,
  AssetComparisonRow,
  CollaborativeAnalysisResult,
  ConfrontationDisagreementItem,
  ConfrontationRejectedClaim,
  ConfrontationReport,
  GeminiPartnerReport,
  GreensIaReport,
  GreensIaValidationCheck,
  HistoricalAnalysisRecord,
  HistoricalQualitySummary,
  MarketAsset,
  MarketDossierJson,
  NewsCitation,
  RiskIndicator,
} from '../../../shared/types.ts';
import { validateMarketAsset } from '../../providers/market/marketDataValidator.ts';
import { computeTechnicalIndicatorsForAsset } from './technicalIndicators.ts';
import type { AIAnalysisContext } from './types.ts';

const HORIZON_LABELS = {
  court_terme: 'Court terme (1 à 4 semaines)',
  moyen_terme: 'Moyen terme (1 à 6 mois)',
  long_terme: 'Long terme (6 à 24 mois)',
} as const;

function buildVerifiedNewsCitations(context: AIAnalysisContext): NewsCitation[] {
  const baseSymbol = context.asset.symbol.split('.')[0].toLowerCase();
  const nameTokens = context.asset.name
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/i)
    .filter((t) => t.length >= 4);

  return context.relatedNews.slice(0, 5).map((art) => {
    const text = `${art.title} ${art.summary}`.toLowerCase();
    const isSpecific =
      Boolean(art.isAssetSpecificMatch) ||
      art.relatedSymbols.some((s) => s.toUpperCase() === context.asset.symbol.toUpperCase()) ||
      (baseSymbol.length >= 3 && text.includes(baseSymbol)) ||
      nameTokens.some((token) => text.includes(token));
    return {
      title: art.title,
      source: art.source,
      publishedAt: art.publishedAt,
      url: art.url,
      isDemo: art.isDemo,
      matchType: isSpecific ? 'asset_specific' : 'regional_macro',
    };
  });
}

function resolveGeographicRegion(asset: MarketAsset): MarketAsset['geographicRegion'] & string {
  if (asset.geographicRegion) return asset.geographicRegion;
  if (asset.region === 'BRVM' || asset.region === 'NGX' || asset.region === 'JSE') {
    return 'AFRICA';
  }
  const ex = asset.exchange.toUpperCase();
  if (ex.includes('PARIS') || ex.includes('LONDON') || ex.includes('ECB') || ex.includes('XETRA')) {
    return 'EUROPE';
  }
  if (ex.includes('TOKYO') || ex.includes('HONG') || ex.includes('ASX')) {
    return 'ASIA_PACIFIC';
  }
  return 'NORTH_AMERICA';
}

export class GreensIaEngine {
  /**
   * ÉTAPE 1 :
   * 1. Valide la donnée brute (prix, plage OHLC, provenance, fraîcheur, historique)
   * 2. Calcule les indicateurs techniques déterministes (sans jamais inventer si bars insuffisantes)
   * 3. Construit le Dossier Marché JSON complet en 12 sections
   * 4. Produit l'analyse autonome initiale de GREENS IA
   */
  runStep1(
    context: AIAnalysisContext,
    executionMode: 'full' | 'quota_saver' = 'full'
  ): {
    dossierJson: MarketDossierJson;
    greensIa: GreensIaReport;
    validationBlocked: boolean;
    blockingReason?: string;
  } {
    const startedAt = Date.now();
    const { asset, request, newsDataMode } = context;
    const nowIso = new Date().toISOString();
    const assetValidation = validateMarketAsset(asset);
    const indicators = computeTechnicalIndicatorsForAsset(asset);
    const citations = buildVerifiedNewsCitations(context);

    const historyPrices = asset.history
      .map((p) => p.value)
      .filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const minPrice = historyPrices.length > 0 ? Math.min(...historyPrices) : null;
    const maxPrice = historyPrices.length > 0 ? Math.max(...historyPrices) : null;
    const amplitudePercent =
      minPrice !== null && maxPrice !== null && minPrice > 0
        ? Number((((maxPrice - minPrice) / minPrice) * 100).toFixed(2))
        : null;

    const missingData: string[] = [
      'Ratios fondamentaux détaillés (PER, BNA, marge opérationnelle, flux de trésorerie, dette/EBITDA) : Données indisponibles.',
    ];
    if (indicators.insufficientIndicators.length > 0) {
      missingData.push(...indicators.insufficientIndicators.slice(0, 6));
    }
    if (citations.length === 0) {
      missingData.push(
        newsDataMode === 'demo'
          ? 'Actualités temps réel absentes (aucune dépêche associée ou mode Démo actif).'
          : 'Aucune dépêche vérifiée spécifique à cet actif dans le flux GNews actuel.'
      );
    }
    if (!context.latestTradingViewComparison) {
      missingData.push('Aucun relevé comparatif « Greens vs TradingView » enregistré pour cet actif.');
    }

    const insufficiencyReasons: string[] = [...assetValidation.issues];
    if (asset.history.length < 15) {
      insufficiencyReasons.push(
        `Historique limité (${asset.history.length} points) : certains indicateurs techniques restent indisponibles.`
      );
    }

    const freshnessStatus =
      asset.freshnessStatus ?? (asset.isDemo ? 'DEMO' : 'END_OF_DAY');
    const dataStatus =
      asset.dataStatus ??
      (asset.isDemo
        ? 'DEMO'
        : freshnessStatus === 'IMPORTED'
          ? 'IMPORTED'
          : freshnessStatus === 'DELAYED'
            ? 'DELAYED'
            : 'HISTORICAL');

    const dossierJson: MarketDossierJson = {
      metadata: {
        dossierId: `dos-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        createdAt: nowIso,
        horizon: request.horizon,
        focus: request.focus,
        budgetFcfa: 0,
      },
      asset_identity: {
        symbol: asset.symbol,
        name: asset.name,
        exchange: asset.exchange,
        exchangeCode: asset.exchangeCode ?? asset.region,
        region: asset.region,
        geographicRegion: resolveGeographicRegion(asset),
        category: asset.category,
        currency: asset.currency,
        interval: asset.interval ?? (asset.dataType === 'fx_rate' ? 'fx_daily' : 'daily_eod'),
      },
      quote_summary: {
        price: asset.price,
        change: asset.change,
        changePercent: asset.changePercent,
        dayHigh: asset.dayHigh,
        dayLow: asset.dayLow,
        volumeLabel: asset.volumeLabel,
        sessionDate: asset.sessionDate ?? null,
        sourceTimestamp: asset.sourceTimestamp ?? asset.lastUpdated ?? null,
        fetchedAt: asset.fetchedAt ?? null,
      },
      provenance: {
        freshnessStatus,
        dataStatus,
        dataType: asset.dataType ?? (asset.isDemo ? 'demo_snapshot' : 'end_of_day_bar'),
        provider: asset.provider ?? asset.dataSourceLabel,
        dataSourceLabel: asset.dataSourceLabel,
        isDemo: asset.isDemo,
        ...(asset.sourceUrl ? { sourceUrl: asset.sourceUrl } : {}),
        ...(freshnessStatus === 'END_OF_DAY'
          ? { licenseRestriction: 'Clôture journalière EOD uniquement (non temps réel).' }
          : freshnessStatus === 'DELAYED'
            ? { licenseRestriction: 'Flux différé / référence journalière.' }
            : freshnessStatus === 'IMPORTED'
              ? { licenseRestriction: 'Série OHLCV importée par l’utilisateur.' }
              : {}),
      },
      historical_series_summary: {
        pointsCount: asset.history.length,
        periodStart: indicators.periodStart,
        periodEnd: indicators.periodEnd,
        minPrice,
        maxPrice,
        periodReturnPercent: indicators.periodReturnPercent,
        amplitudePercent,
        hasOhlcvCandles: Boolean(asset.candles && asset.candles.length > 0),
      },
      technical_indicators: indicators,
      fundamental_data: {
        available: false,
        statusLabel: 'Données indisponibles',
        metrics: {
          marketCapLabel: asset.marketCapLabel ?? 'Données indisponibles',
          sector: asset.sector ?? 'Données indisponibles',
          peRatio: 'Données indisponibles',
          dividendYield: 'Données indisponibles',
          revenueGrowth: 'Données indisponibles',
          debtToEquity: 'Données indisponibles',
        },
        note:
          'Aucun connecteur fondamental gratuit sans restriction commerciale n’est actif à 0 FCFA : les ratios fondamentaux non fournis restent marqués « Données indisponibles ».',
      },
      macro_context: {
        fxRates: (context.macroFxAssets ?? []).slice(0, 6).map((fx) => ({
          symbol: fx.symbol,
          price: fx.price,
          currency: fx.currency,
          changePercent: fx.changePercent,
          provider: fx.provider ?? fx.dataSourceLabel,
          ...(fx.sessionDate ? { sessionDate: fx.sessionDate } : {}),
        })),
        regionalNote:
          asset.region === 'BRVM'
            ? 'Zone UEMOA : parité fixe EUR/XOF (655,957), taux USD/XOF dérivé via BCE lorsque disponible.'
            : asset.region === 'NGX'
              ? 'Nigeria (NGX) : vigilance sur la liquidité, le change NGN et l’inflation locale.'
              : asset.region === 'JSE'
                ? 'Afrique du Sud (JSE) : sensibilité au ZAR (suivi BCE), taux directeurs et matières premières.'
                : 'Contexte international : dynamique des taux, change EUR/USD et liquidité sectorielle.',
      },
      news_sources: citations.map((c) => ({
        title: c.title,
        source: c.source,
        publishedAt: c.publishedAt,
        url: c.url,
        sentimentTag:
          context.relatedNews.find((n) => n.url === c.url)?.sentimentTag ?? 'Non évalué',
        isDemo: c.isDemo,
        matchType: c.matchType ?? 'regional_macro',
      })),
      data_quality_validation: {
        validationStatus: assetValidation.status,
        issues: assetValidation.issues,
        insufficientDataDetected: asset.history.length < 15 || assetValidation.status !== 'VALID',
        insufficiencyReasons,
        missingData,
      },
      tradingview_comparison_if_present: context.latestTradingViewComparison ?? null,
      request_parameters: {
        symbol: request.symbol,
        horizon: request.horizon,
        focus: request.focus,
        ...(request.customQuestion ? { customQuestion: request.customQuestion } : {}),
        executionMode,
      },
    };

    const validationChecks: GreensIaValidationCheck[] = [
      {
        check: 'Validation cours & plage OHLC',
        status:
          assetValidation.status === 'REJECTED'
            ? 'BLOQUÉ'
            : assetValidation.status === 'SUSPECT'
              ? 'ALERTE'
              : 'OK',
        detail:
          assetValidation.issues.length > 0
            ? assetValidation.issues.join(' | ')
            : `Cours ${asset.price} ${asset.currency} cohérent avec la plage [${asset.dayLow} – ${asset.dayHigh}].`,
      },
      {
        check: 'Provenance & horodatage',
        status: asset.isDemo || freshnessStatus === 'UNAVAILABLE' ? 'ALERTE' : 'OK',
        detail: asset.isDemo
          ? 'Données DÉMO statiques : à ne jamais interpréter comme une cotation de marché réelle.'
          : `${dossierJson.provenance.provider} · ${freshnessStatus} (${dossierJson.quote_summary.sourceTimestamp ?? 'horodatage N/D'}).`,
      },
      {
        check: 'Profondeur historique & indicateurs',
        status: indicators.barCount >= 20 ? 'OK' : indicators.barCount >= 5 ? 'ALERTE' : 'BLOQUÉ',
        detail: `${indicators.barCount} bougies/points disponibles. ${indicators.insufficientIndicators.length} indicateur(s) non calculables faute de profondeur.`,
      },
      {
        check: 'Sources d’actualités vérifiées',
        status: citations.length > 0 && newsDataMode === 'live' ? 'OK' : 'ALERTE',
        detail:
          citations.length > 0
            ? `${citations.length} dépêche(s) transmise(s) (${newsDataMode === 'demo' ? 'statut DÉMO' : 'flux GNews'}).`
            : 'Aucune dépêche vérifiée transmise pour cet actif.',
      },
    ];

    if (context.latestTradingViewComparison) {
      const tv = context.latestTradingViewComparison;
      validationChecks.push({
        check: 'Comparaison TradingView',
        status: tv.comparabilityLevel === 'NON_COMPARABLE' ? 'ALERTE' : 'OK',
        detail: `Dernier relevé TradingView (${tv.comparabilityLevel}) : écart cours ${tv.absoluteDiff >= 0 ? '+' : ''}${tv.absoluteDiff} ${tv.currency}.`,
      });
    }

    if (assetValidation.status === 'REJECTED') {
      const blockingReason = `Données marché rejetées par GREENS IA (${assetValidation.issues.join(' ; ') || 'anomalie critique'}).`;
      const blockedReport: GreensIaReport = {
        agentId: 'greens_ia',
        agentLabel: 'GREENS IA (Moteur Quantitatif & Validation)',
        status: 'blocked_validation',
        generatedAt: nowIso,
        latencyMs: Date.now() - startedAt,
        stance: 'Incertain',
        timeHorizon: HORIZON_LABELS[request.horizon],
        executiveSummary: `Analyse bloquée : ${blockingReason} Aucune conclusion ni simulation n’est produite sur des données invalides.`,
        quantitativeFindings: [],
        bullishFactors: [],
        riskFactors: assetValidation.issues,
        contradictorySignals: [],
        assumptions: [],
        missingData,
        validationChecks,
        dataReliability: 'Insuffisante',
        confidenceScore: 0,
        uncertaintyScore: 100,
        confidenceJustification: 'Validation bloquante échouée sur la donnée source.',
        scenario: 'Analyse suspendue jusqu’à fourniture d’une série OHLCV ou cotation valide.',
        expectedDirectionOrThreshold: 'Non applicable (donnée rejetée)',
        invalidationConditions: ['Importer un jeu CSV OHLCV valide ou activer une source conforme.'],
        riskIndicators: [
          {
            label: 'Intégrité des données',
            level: 'Critique',
            score: 100,
            rationale: blockingReason,
          },
        ],
        indicators,
        verifiedSourcesUsed: [],
      };
      return { dossierJson, greensIa: blockedReport, validationBlocked: true, blockingReason };
    }

    // Détermination de la posture quantitative et technique de GREENS IA
    let stance: AnalyticalStance = 'Neutre';
    if (asset.isDemo || indicators.barCount < 5 || assetValidation.status === 'SUSPECT') {
      stance = indicators.barCount < 5 ? 'Incertain' : 'Prudent';
    } else if (
      indicators.trendDirection === 'Haussière' &&
      (indicators.rsi14 === null || (indicators.rsi14 >= 45 && indicators.rsi14 <= 70)) &&
      (indicators.macd === null || indicators.macd.histogram >= 0)
    ) {
      stance = 'Constructif';
    } else if (
      indicators.trendDirection === 'Baissière' ||
      (indicators.rsi14 !== null && (indicators.rsi14 > 75 || indicators.rsi14 < 30)) ||
      (indicators.volatilityAnnualizedPercent !== null && indicators.volatilityAnnualizedPercent > 38)
    ) {
      stance = 'Prudent';
    } else {
      stance = 'Neutre';
    }

    const quantitativeFindings: string[] = [
      `Cours actuel : ${asset.price} ${asset.currency} (séance ${asset.changePercent >= 0 ? '+' : ''}${asset.changePercent}%).`,
    ];
    if (indicators.periodReturnPercent !== null) {
      quantitativeFindings.push(
        `Rendement observé sur la fenêtre (${indicators.barCount} points) : ${indicators.periodReturnPercent >= 0 ? '+' : ''}${indicators.periodReturnPercent}%.`
      );
    }
    if (indicators.sma20 !== null) {
      quantitativeFindings.push(
        `Moyenne mobile SMA 20 = ${indicators.sma20} ${asset.currency} (cours ${asset.price >= indicators.sma20 ? 'au-dessus' : 'en dessous'}).`
      );
    }
    if (indicators.sma50 !== null) {
      quantitativeFindings.push(`Moyenne mobile SMA 50 = ${indicators.sma50} ${asset.currency}.`);
    }
    if (indicators.rsi14 !== null) {
      const zone =
        indicators.rsi14 >= 70
          ? 'zone de surachat (>= 70)'
          : indicators.rsi14 <= 30
            ? 'zone de survente (<= 30)'
            : 'zone neutre (30–70)';
      quantitativeFindings.push(`RSI (14) = ${indicators.rsi14} (${zone}).`);
    }
    if (indicators.macd !== null) {
      quantitativeFindings.push(
        `MACD (12,26,9) : ligne ${indicators.macd.line}, signal ${indicators.macd.signal}, histogramme ${indicators.macd.histogram >= 0 ? '+' : ''}${indicators.macd.histogram}.`
      );
    }
    if (indicators.volatilityAnnualizedPercent !== null) {
      quantitativeFindings.push(
        `Volatilité annualisée estimée : ${indicators.volatilityAnnualizedPercent}% | Drawdown maximal observé : ${indicators.maxDrawdownPercent ?? 'N/D'}%.`
      );
    }
    if (indicators.supportLevels.length > 0 || indicators.resistanceLevels.length > 0) {
      quantitativeFindings.push(
        `Niveaux techniques observés — Supports : ${indicators.supportLevels.join(', ') || 'N/D'} | Résistances : ${indicators.resistanceLevels.join(', ') || 'N/D'}.`
      );
    }

    const bullishFactors: string[] = [];
    const riskFactors: string[] = [];
    const contradictorySignals: string[] = [];

    if (indicators.trendDirection === 'Haussière') {
      bullishFactors.push(`Tendance technique haussière confirmée sur la fenêtre (${indicators.barCount} barres).`);
    }
    if (indicators.sma20 !== null && asset.price > indicators.sma20) {
      bullishFactors.push(`Cours maintenu au-dessus de la SMA 20 (${indicators.sma20} ${asset.currency}).`);
    }
    if (indicators.macd !== null && indicators.macd.histogram > 0) {
      bullishFactors.push(`Histogramme MACD positif (${indicators.macd.histogram}), dynamique acheteuse à court terme.`);
    }
    if (bullishFactors.length === 0) {
      bullishFactors.push('Absence de signal haussier technique net sur les barres validées.');
    }

    if (indicators.volatilityAnnualizedPercent !== null && indicators.volatilityAnnualizedPercent > 25) {
      riskFactors.push(`Volatilité annualisée élevée (${indicators.volatilityAnnualizedPercent}%).`);
    }
    if (indicators.maxDrawdownPercent !== null && indicators.maxDrawdownPercent > 10) {
      riskFactors.push(`Drawdown maximal historique de -${indicators.maxDrawdownPercent}% sur la fenêtre analysée.`);
    }
    if (indicators.rsi14 !== null && indicators.rsi14 >= 70) {
      riskFactors.push(`RSI 14 élevé (${indicators.rsi14}) : risque de repli technique ou consolidation.`);
      contradictorySignals.push('Tendance haussière mais RSI en zone de surachat (>= 70).');
    }
    if (indicators.rsi14 !== null && indicators.rsi14 <= 30) {
      contradictorySignals.push(`RSI 14 bas (${indicators.rsi14}) : pression baissière forte pouvant générer un rebond technique.`);
    }
    if (asset.isDemo) {
      riskFactors.push('Données marché en mode DÉMO statique : inutilisables pour une décision réelle.');
    } else if (freshnessStatus === 'END_OF_DAY') {
      riskFactors.push('Flux fin de séance (END_OF_DAY) : aucun suivi intraday temps réel.');
    }
    if (indicators.insufficientIndicators.length > 0) {
      riskFactors.push(
        `Profondeur de série insuffisante pour ${indicators.insufficientIndicators.length} indicateur(s) (ex. ${indicators.insufficientIndicators[0]}).`
      );
    }

    // Fiabilité des données & score de confiance déterministe justifié
    let dataReliability: GreensIaReport['dataReliability'] = 'Modérée';
    if (asset.isDemo || assetValidation.status === 'SUSPECT' || indicators.barCount < 5) {
      dataReliability = indicators.barCount < 5 ? 'Insuffisante' : 'Faible';
    } else if (indicators.barCount >= 35 && citations.length > 0 && newsDataMode === 'live') {
      dataReliability = 'Élevée';
    } else if (indicators.barCount >= 20) {
      dataReliability = 'Modérée';
    } else {
      dataReliability = 'Faible';
    }

    let confidenceScore =
      dataReliability === 'Élevée'
        ? 76
        : dataReliability === 'Modérée'
          ? 62
          : dataReliability === 'Faible'
            ? 44
            : 28;
    if (contradictorySignals.length > 0) confidenceScore -= 6;
    if (asset.isDemo) confidenceScore = Math.min(confidenceScore, 40);
    confidenceScore = Math.max(15, Math.min(85, confidenceScore));
    const uncertaintyScore = Math.max(15, Math.min(90, 100 - confidenceScore + 6));

    const supportRef = indicators.supportLevels[0] ?? asset.dayLow;
    const resistanceRef = indicators.resistanceLevels[0] ?? asset.dayHigh;
    const scenario =
      stance === 'Constructif'
        ? `Maintien d’une dynamique constructive au-dessus du support ${supportRef} ${asset.currency} avec test potentiel de ${resistanceRef} ${asset.currency}.`
        : stance === 'Prudent'
          ? `Phase de prudence dominante sous surveillance du support ${supportRef} ${asset.currency} ; risque d’extension baissière ou de forte volatilité.`
          : `Consolidation latérale attendue entre ${supportRef} et ${resistanceRef} ${asset.currency} dans l’attente de données complémentaires.`;

    const expectedDirectionOrThreshold = `Support clé : ${supportRef} ${asset.currency} | Résistance clé : ${resistanceRef} ${asset.currency}`;
    const hasSupport = indicators.supportLevels.length > 0;
    const hasResistance = indicators.resistanceLevels.length > 0;
    const volumeClause = indicators.volumeAverage20 !== null ? ' avec volume supérieur à la moyenne 20 séances' : '';
    const invalidationConditions = [
      hasSupport
        ? `Clôture sous le support ${supportRef} ${asset.currency} (pivot récent sous le cours actuel ${asset.price}) : invalide le scénario constructif.`
        : `Aucun support identifiable sous le cours actuel sur 120 séances : repère provisoire = plus bas 5 séances ${asset.dayLow} ${asset.currency}.`,
      hasResistance
        ? `Clôture au-dessus de la résistance ${resistanceRef} ${asset.currency}${volumeClause} : invalide le scénario prudent.`
        : `Aucune résistance identifiable au-dessus du cours actuel sur 120 séances (cours proche de ses plus hauts) : repère provisoire = plus haut 5 séances ${asset.dayHigh} ${asset.currency}.`,
      'Écart de cotation significatif constaté lors d’une comparaison avec une source indépendante (ex. export TradingView).',
    ];

    const volScore =
      indicators.volatilityAnnualizedPercent !== null
        ? Math.min(95, Math.max(15, Math.round(indicators.volatilityAnnualizedPercent * 1.8)))
        : 55;
    const dataLimScore =
      dataReliability === 'Élevée'
        ? 25
        : dataReliability === 'Modérée'
          ? 45
          : dataReliability === 'Faible'
            ? 68
            : 85;
    const liquidityScore = asset.region === 'BRVM' || asset.region === 'NGX' ? 68 : 35;

    const riskIndicators: RiskIndicator[] = [
      {
        label: 'Volatilité observée',
        level: volScore >= 70 ? 'Élevé' : volScore >= 45 ? 'Modéré' : 'Faible',
        score: volScore,
        rationale:
          indicators.volatilityAnnualizedPercent !== null
            ? `Volatilité annualisée calculée à ${indicators.volatilityAnnualizedPercent}% sur ${indicators.barCount} barres.`
            : 'Série trop courte pour une volatilité annualisée robuste.',
      },
      {
        label: 'Qualité & Complétude des données',
        level: dataLimScore >= 70 ? 'Élevé' : dataLimScore >= 45 ? 'Modéré' : 'Faible',
        score: dataLimScore,
        rationale: `${dataReliability} · ${asset.isDemo ? 'Mode Démo statique' : freshnessStatus} · Fondamentaux indisponibles.`,
      },
      {
        label: 'Risque de liquidité & change',
        level: liquidityScore >= 65 ? 'Élevé' : 'Modéré',
        score: liquidityScore,
        rationale: `Place ${asset.exchange} (${asset.currency}) — exposition aux conditions locales de liquidité et FX.`,
      },
      {
        label: 'Incertitude analytique',
        level: uncertaintyScore >= 70 ? 'Élevé' : uncertaintyScore >= 45 ? 'Modéré' : 'Faible',
        score: uncertaintyScore,
        rationale: `${contradictorySignals.length} signal(aux) contradictoire(s) et ${missingData.length} élément(s) manquant(s).`,
      },
    ];

    const executiveSummary = [
      `GREENS IA (${dataReliability} fiabilité, ${freshnessStatus}) évalue ${asset.name} (${asset.symbol}) à ${asset.price} ${asset.currency} avec une posture « ${stance} ».`,
      indicators.periodReturnPercent !== null
        ? `Variation cumulée de ${indicators.periodReturnPercent >= 0 ? '+' : ''}${indicators.periodReturnPercent}% sur ${indicators.barCount} barres (${indicators.trendDirection}).`
        : `Tendance : ${indicators.trendDirection}.`,
      indicators.rsi14 !== null ? `RSI(14)=${indicators.rsi14}.` : '',
      'Les ratios fondamentaux non fournis restent explicitement marqués « Données indisponibles ».',
    ]
      .filter(Boolean)
      .join(' ');

    const greensIa: GreensIaReport = {
      agentId: 'greens_ia',
      agentLabel: 'GREENS IA (Moteur Quantitatif & Validation)',
      status: 'completed',
      generatedAt: nowIso,
      latencyMs: Date.now() - startedAt,
      stance,
      timeHorizon: HORIZON_LABELS[request.horizon],
      executiveSummary,
      quantitativeFindings,
      bullishFactors,
      riskFactors,
      contradictorySignals,
      assumptions: [
        `Horizon ${HORIZON_LABELS[request.horizon]} sous contrainte stricte de provenance ${freshnessStatus}.`,
        'Aucune donnée fondamentale externe payante n’est extrapolée.',
      ],
      missingData,
      validationChecks,
      dataReliability,
      confidenceScore,
      uncertaintyScore,
      confidenceJustification: `Score heuristique de confiance ${confidenceScore}/100 (estimation non calibrée sur des résultats historiques : ce n’est pas une probabilité), déterminé par la fiabilité des données (${dataReliability}), la profondeur (${indicators.barCount} barres) et ${contradictorySignals.length} signal(aux) contradictoire(s).`,
      scenario,
      expectedDirectionOrThreshold,
      invalidationConditions,
      riskIndicators,
      indicators,
      verifiedSourcesUsed: citations.map((c) => c.url),
    };

    return { dossierJson, greensIa, validationBlocked: false };
  }

  /**
   * ÉTAPES 3 & 4 :
   * Confronte de manière déterministe la seconde opinion Gemini face aux faits et calculs
   * de GREENS IA, rejette toute contradiction numérique ou source non vérifiée,
   * et interdit toute inflation artificielle du score de confiance.
   */
  confrontAndValidateStep3And4(
    dossierJson: MarketDossierJson,
    greensIa: GreensIaReport,
    gemini: GeminiPartnerReport
  ): ConfrontationReport {
    const validationChecks: ConfrontationReport['validationChecks'] = [
      {
        check: 'Cohérence des indicateurs & seuils',
        passed: greensIa.status === 'completed',
        detail: `Indicateurs déterministes calculés sur ${greensIa.indicators.barCount} barres (${greensIa.indicators.insufficientIndicators.length} indisponibles).`,
      },
      {
        check: 'Provenance & horodatage des séries',
        passed: dossierJson.data_quality_validation.validationStatus !== 'REJECTED',
        detail: `Statut ${dossierJson.provenance.freshnessStatus} (${dossierJson.provenance.provider}) · Validation ${dossierJson.data_quality_validation.validationStatus}.`,
      },
      {
        check: 'Politique de confiance sans inflation',
        passed: true,
        detail: 'Un accord entre GREENS IA et Gemini n’augmente jamais le score de confiance.',
      },
    ];

    if (gemini.status !== 'success') {
      return {
        step3Executed: true,
        step4Executed: true,
        geminiAvailableForConfrontation: false,
        agreements: [],
        disagreements: [],
        acceptedFromGemini: [],
        rejectedFromGemini: [],
        objectionsForGemini: [],
        requestedVerifications: [],
        validationChecks: [
          ...validationChecks,
          {
            check: 'Disponibilité partenaire Gemini',
            passed: false,
            detail:
              gemini.errorMessage ??
              `Gemini indisponible (${gemini.errorCode ?? gemini.status}) — analyse réalisée sans seconde opinion par GREENS IA.`,
          },
        ],
        confidenceInflationBlocked: false,
        confidenceAdjustmentReason:
          'Mode autonome GREENS IA (analyse réalisée sans seconde opinion Gemini) : confiance réduite de 4 pts et incertitude majorée de 10 pts par prudence.',
        finalConfidenceScore: Math.max(15, greensIa.confidenceScore - 4),
        finalUncertaintyScore: Math.min(95, greensIa.uncertaintyScore + 10),
      };
    }

    const agreements: string[] = [];
    const disagreements: ConfrontationDisagreementItem[] = [];
    const acceptedFromGemini: string[] = [];
    const rejectedFromGemini: ConfrontationRejectedClaim[] = [];

    // 1. Confrontation sur la posture analytique
    if (gemini.stance === greensIa.stance) {
      agreements.push(
        `Convergence sur la posture analytique « ${greensIa.stance} » entre GREENS IA et Gemini.`
      );
    } else if (gemini.stance) {
      disagreements.push({
        topic: 'Posture analytique globale',
        category: 'interpretation_based',
        greensPosition: `${greensIa.stance} (calcul quantitatif sur ${greensIa.indicators.barCount} barres)`,
        geminiPosition: gemini.stance,
        severity:
          (greensIa.stance === 'Constructif' && gemini.stance === 'Prudent') ||
          (greensIa.stance === 'Prudent' && gemini.stance === 'Constructif')
            ? 'Forte'
            : 'Modérée',
        resolution:
          'GREENS IA maintient la hiérarchie factuelle issue des indicateurs vérifiés tout en conservant la divergence d’interprétation.',
      });
    }

    // 2. Vérification déterministe des affirmations chiffrées (RSI, tendance, prix) de Gemini
    const geminiBlob = [
      gemini.interpretationSummary ?? '',
      gemini.scenario ?? '',
      ...(gemini.calculatedMetricsReferenced ?? []),
      ...(gemini.bullishFactors ?? []),
      ...(gemini.opposingFactors ?? []),
    ].join(' ');

    const ind = greensIa.indicators;
    if (ind.rsi14 !== null) {
      if (/\bsurachat\b/i.test(geminiBlob) && ind.rsi14 < 58) {
        const claim = `Gemini évoque un surachat alors que le RSI(14) calculé est à ${ind.rsi14}.`;
        rejectedFromGemini.push({
          claim,
          reason: `Contradiction avec le RSI(14) déterministe = ${ind.rsi14} (< 70).`,
          category: 'calculation_based',
        });
        disagreements.push({
          topic: 'Interprétation du RSI (14)',
          category: 'calculation_based',
          greensPosition: `RSI(14) calculé = ${ind.rsi14} (zone neutre/modérée)`,
          geminiPosition: 'Mention de surachat dans l’interprétation Gemini',
          severity: 'Forte',
          resolution: 'Affirmation Gemini rejetée au profit du calcul RSI déterministe GREENS IA.',
        });
      }
      if (/\bsurvente\b/i.test(geminiBlob) && ind.rsi14 > 42) {
        const claim = `Gemini évoque une survente alors que le RSI(14) calculé est à ${ind.rsi14}.`;
        rejectedFromGemini.push({
          claim,
          reason: `Contradiction avec le RSI(14) déterministe = ${ind.rsi14} (> 30).`,
          category: 'calculation_based',
        });
        disagreements.push({
          topic: 'Interprétation du RSI (14)',
          category: 'calculation_based',
          greensPosition: `RSI(14) calculé = ${ind.rsi14} (> 30)`,
          geminiPosition: 'Mention de survente dans l’interprétation Gemini',
          severity: 'Forte',
          resolution: 'Affirmation Gemini rejetée au profit du calcul RSI déterministe GREENS IA.',
        });
      }
    }

    // Vérification contradiction tendance explicite
    if (
      ind.trendDirection === 'Baissière' &&
      /\btendance haussière confirmée\b/i.test(geminiBlob)
    ) {
      const claim = 'Gemini décrit une tendance haussière confirmée malgré une tendance calculée baissière.';
      rejectedFromGemini.push({
        claim,
        reason: `Tendance calculée par GREENS IA : ${ind.trendDirection}.`,
        category: 'calculation_based',
      });
      disagreements.push({
        topic: 'Direction de tendance',
        category: 'calculation_based',
        greensPosition: ind.trendDirection,
        geminiPosition: 'Tendance haussière confirmée',
        severity: 'Forte',
        resolution: 'Tendance GREENS IA retenue (clôture sous SMA / rendement négatif).',
      });
    } else if (
      ind.trendDirection === 'Haussière' &&
      /\btendance baissière confirmée\b/i.test(geminiBlob)
    ) {
      const claim = 'Gemini décrit une tendance baissière confirmée malgré une tendance calculée haussière.';
      rejectedFromGemini.push({
        claim,
        reason: `Tendance calculée par GREENS IA : ${ind.trendDirection}.`,
        category: 'calculation_based',
      });
      disagreements.push({
        topic: 'Direction de tendance',
        category: 'calculation_based',
        greensPosition: ind.trendDirection,
        geminiPosition: 'Tendance baissière confirmée',
        severity: 'Forte',
        resolution: 'Tendance GREENS IA retenue.',
      });
    }

    // Rejet des sources non vérifiées éventuellement remontées par Gemini
    for (const unv of gemini.unverifiedSources ?? []) {
      rejectedFromGemini.push({
        claim: `Source citée non présente dans le dossier : ${unv}`,
        reason: 'Absente de dossierJson.news_sources',
        category: 'unverified_source',
      });
    }

    // Éléments acceptés de Gemini (nuances, hypothèses, risques non contradictoires)
    for (const alt of (gemini.alternativeScenarios ?? []).slice(0, 2)) {
      acceptedFromGemini.push(`Scénario alternatif Gemini : ${alt}`);
    }
    for (const rk of (gemini.risks ?? []).slice(0, 2)) {
      if (!greensIa.riskFactors.some((gr) => gr.toLowerCase().includes(rk.toLowerCase().slice(0, 18)))) {
        acceptedFromGemini.push(`Risque complémentaire relevé par Gemini : ${rk}`);
      }
    }
    if ((gemini.missingData ?? []).length > 0) {
      agreements.push('Les deux agents signalent explicitement les données manquantes sans extrapolation.');
    }

    // Étape 4 : Audit de confiance strict — jamais d'inflation par simple accord !
    let finalConfidenceScore = greensIa.confidenceScore;
    let finalUncertaintyScore = greensIa.uncertaintyScore;
    let confidenceInflationBlocked = false;
    let confidenceAdjustmentReason =
      'Confiance alignée sur la fiabilité des données GREENS IA (sans bonus d’accord LLM).';

    if (gemini.stance === greensIa.stance && typeof gemini.rawConfidence === 'number' && gemini.rawConfidence > greensIa.confidenceScore) {
      confidenceInflationBlocked = true;
      confidenceAdjustmentReason = `Inflation bloquée : Gemini proposait ${gemini.rawConfidence}/100 en accord avec GREENS IA, plafonné à ${greensIa.confidenceScore}/100 (un accord LLM ne prouve pas une fiabilité supplémentaire).`;
    }

    if (rejectedFromGemini.length > 0) {
      finalConfidenceScore = Math.max(15, finalConfidenceScore - 8);
      finalUncertaintyScore = Math.min(95, finalUncertaintyScore + 10);
      confidenceAdjustmentReason = `${rejectedFromGemini.length} affirmation(s) Gemini rejetée(s) lors de la confrontation : confiance réduite par prudence.`;
    } else if (disagreements.some((d) => d.severity === 'Forte')) {
      finalConfidenceScore = Math.max(15, finalConfidenceScore - 6);
      finalUncertaintyScore = Math.min(95, finalUncertaintyScore + 8);
      confidenceAdjustmentReason =
        'Divergence forte entre GREENS IA et Gemini : confiance ajustée à la baisse.';
    }

    validationChecks.push({
      check: 'Audit anti-hallucination & sources Gemini',
      passed: rejectedFromGemini.length === 0,
      detail:
        rejectedFromGemini.length === 0
          ? 'Aucune affirmation chiffrée contradictoire ni URL non vérifiée détectée dans la réponse Gemini.'
          : `${rejectedFromGemini.length} élément(s) Gemini écarté(s) lors de la confrontation.`,
    });

    const objectionsForGemini: string[] = [];
    const requestedVerifications: string[] = [];

    for (const rej of rejectedFromGemini) {
      objectionsForGemini.push(`${rej.claim} (${rej.reason})`);
      if (rej.category === 'unverified_source') {
        requestedVerifications.push(
          `Retirer la source non vérifiée et ne citer que les URL présentes dans dossierJson.news_sources.`
        );
      } else {
        requestedVerifications.push(
          `Recaler l’interprétation sur l’indicateur déterministe vérifié : ${rej.reason}`
        );
      }
    }

    for (const dis of disagreements) {
      if (dis.severity === 'Forte') {
        objectionsForGemini.push(
          `Divergence forte sur « ${dis.topic} » : GREENS IA retient « ${dis.greensPosition} » face à « ${dis.geminiPosition} ».`
        );
        requestedVerifications.push(
          `Justifier précisément « ${dis.topic} » à partir des chiffres bruts de dossierJson ou réviser la posture.`
        );
      } else if (dis.severity === 'Modérée') {
        requestedVerifications.push(
          `Préciser les éléments factuels expliquant l’écart modéré sur « ${dis.topic} ».`
        );
      }
    }

    if ((gemini.invalidationConditions ?? []).length === 0) {
      requestedVerifications.push(
        'Ajouter des conditions explicites d’invalidation du scénario alternatif proposé.'
      );
    }
    if (
      dossierJson.data_quality_validation.missingData.length > 0 &&
      (gemini.missingData ?? []).length === 0
    ) {
      requestedVerifications.push(
        'Mentionner explicitement les données manquantes recensées dans dossierJson (fondamentaux ou indicateurs insuffisants).'
      );
    }

    return {
      step3Executed: true,
      step4Executed: true,
      geminiAvailableForConfrontation: true,
      agreements,
      disagreements,
      acceptedFromGemini,
      rejectedFromGemini,
      objectionsForGemini: Array.from(new Set(objectionsForGemini)).slice(0, 6),
      requestedVerifications: Array.from(new Set(requestedVerifications)).slice(0, 6),
      validationChecks,
      confidenceInflationBlocked,
      confidenceAdjustmentReason,
      finalConfidenceScore,
      finalUncertaintyScore,
    };
  }

  /**
   * ÉTAPE 5 : Construit la synthèse finale collaborative.
   */
  assembleStep5Report(params: {
    pipelineId: string;
    dossierJson: MarketDossierJson;
    greensIa: GreensIaReport;
    gemini: GeminiPartnerReport;
    confrontation: ConfrontationReport;
    citations: NewsCitation[];
    analysisMode?: 'full' | 'greens_only';
    fromCache?: boolean;
    cacheKeyHash?: string;
    cachedAt?: string;
  }): CollaborativeAnalysisResult {
    const { pipelineId, dossierJson, greensIa, gemini, confrontation, citations } = params;

    const validationBlocked = greensIa.status === 'blocked_validation';
    const withoutSecondOpinion = gemini.status !== 'success';
    const withoutSecondOpinionReason = withoutSecondOpinion
      ? gemini.errorMessage ?? `Gemini indisponible (${gemini.errorCode ?? gemini.status}).`
      : undefined;

    const executionStrategy: CollaborativeAnalysisResult['executionStrategy'] = validationBlocked
      ? 'blocked_validation'
      : withoutSecondOpinion
        ? 'greens_autonomous_only'
        : 'greens_plus_gemini';

    const steps: CollaborativeAnalysisResult['steps'] = [
      {
        stepNumber: 1,
        title: 'Collecte, validation & analyse GREENS IA',
        actor: 'GREENS IA',
        status: validationBlocked ? 'blocked' : 'completed',
        detail: validationBlocked
          ? greensIa.executiveSummary
          : `Dossier 12 sections généré (${greensIa.indicators.barCount} barres, posture ${greensIa.stance}, fiabilité ${greensIa.dataReliability}).`,
      },
      {
        stepNumber: 2,
        title: 'Seconde opinion LLM partenaire (Gemini)',
        actor: 'GEMINI',
        status: validationBlocked
          ? 'blocked'
          : gemini.status === 'success'
            ? 'completed'
            : 'unavailable',
        detail: validationBlocked
          ? 'Non exécutée : données bloquées à l’étape 1.'
          : gemini.status === 'success'
            ? `${gemini.modelName} (${gemini.latencyMs} ms, 0 FCFA) — posture ${gemini.stance ?? 'N/D'}.`
            : `Analyse sans seconde opinion (Gemini indisponible : ${gemini.errorCode ?? gemini.status}).`,
      },
      {
        stepNumber: 3,
        title: 'Confrontation contradictoire GREENS IA <-> Gemini',
        actor: 'GREENS IA + GEMINI',
        status: validationBlocked ? 'blocked' : 'completed',
        detail: withoutSecondOpinion
          ? 'Mode autonome GREENS IA : aucune divergence LLM à confronter.'
          : `${confrontation.agreements.length} accord(s), ${confrontation.disagreements.length} désaccord(s), ${confrontation.rejectedFromGemini.length} élément(s) rejeté(s)${
              confrontation.revisionRound?.executed
                ? ` · Révision Gemini : ${confrontation.revisionRound.summaryOfChanges}`
                : ''
            }.`,
      },
      {
        stepNumber: 4,
        title: 'Validation finale & audit anti-inflation',
        actor: 'GREENS IA',
        status: validationBlocked ? 'blocked' : 'completed',
        detail: confrontation.confidenceAdjustmentReason,
      },
      {
        stepNumber: 5,
        title: 'Rapport final collaboratif',
        actor: 'GREENS IA + GEMINI',
        status: validationBlocked ? 'blocked' : 'completed',
        detail: withoutSecondOpinion
          ? 'Analyse sans seconde opinion (Gemini indisponible) — rapport validé par GREENS IA.'
          : 'Rapport consolidé validé avec confrontation croisée complète.',
      },
    ];

    const majorRisks = Array.from(
      new Set([
        ...greensIa.riskFactors,
        ...(gemini.status === 'success' ? gemini.risks ?? [] : []),
      ])
    ).slice(0, 7);

    const missingData = Array.from(
      new Set([
        ...greensIa.missingData,
        ...(gemini.status === 'success' ? gemini.missingData ?? [] : []),
      ])
    ).slice(0, 8);

    const alternativeScenarios = Array.from(
      new Set([
        ...(gemini.status === 'success' ? gemini.alternativeScenarios ?? [] : []),
        ...greensIa.invalidationConditions.map((inv) => `Scénario d’invalidation : ${inv}`),
      ])
    ).slice(0, 4);

    const headline = validationBlocked
      ? `Analyse bloquée — ${dossierJson.asset_identity.symbol}`
      : withoutSecondOpinion
        ? `Analyse autonome GREENS IA (${greensIa.stance}) — analyse réalisée sans seconde opinion`
        : `Rapport collaboratif GREENS IA + Gemini (${greensIa.stance}${gemini.stance && gemini.stance !== greensIa.stance ? ` / ${gemini.stance}` : ''})`;

    const executiveConclusion = validationBlocked
      ? greensIa.executiveSummary
      : withoutSecondOpinion
        ? `${greensIa.executiveSummary} [Analyse réalisée sans seconde opinion : ${gemini.errorMessage ?? `Gemini indisponible (${gemini.errorCode ?? gemini.status})`}].`
        : `${greensIa.executiveSummary} Seconde opinion Gemini (${gemini.stance}) confrontée : ${confrontation.agreements.length} convergence(s), ${confrontation.disagreements.length} divergence(s), ${confrontation.rejectedFromGemini.length} rejet(s).${
            confrontation.revisionRound?.executed
              ? ` Révision après objections : ${confrontation.revisionRound.summaryOfChanges}`
              : ''
          } ${confrontation.confidenceAdjustmentReason}`;

    return {
      protocolVersion: '2-agents-5-steps-v1',
      pipelineId,
      generatedAt: new Date().toISOString(),
      ...(params.analysisMode ? { analysisMode: params.analysisMode } : {}),
      fromCache: Boolean(params.fromCache),
      ...(params.cacheKeyHash ? { cacheKeyHash: params.cacheKeyHash } : {}),
      ...(params.cachedAt ? { cachedAt: params.cachedAt } : {}),
      executionStrategy,
      withoutSecondOpinion,
      ...(withoutSecondOpinionReason ? { withoutSecondOpinionReason } : {}),
      budgetFcfa: 0,
      totalSpentFcfa: 0,
      steps,
      dossierJson,
      greensIa,
      gemini,
      confrontation,
      finalReport: {
        headline,
        stance: greensIa.stance,
        executiveConclusion,
        mainScenario: greensIa.scenario,
        alternativeScenarios,
        expectedDirectionOrThreshold: greensIa.expectedDirectionOrThreshold,
        invalidationConditions: greensIa.invalidationConditions,
        majorRisks,
        missingData,
        dataReliability: greensIa.dataReliability,
        confidenceScore: confrontation.finalConfidenceScore,
        uncertaintyScore: confrontation.finalUncertaintyScore,
        confidenceJustification: `${greensIa.confidenceJustification} ${confrontation.confidenceAdjustmentReason}${
          confrontation.finalConfidenceScore !== greensIa.confidenceScore
            ? ` Score final retenu : ${confrontation.finalConfidenceScore}/100 (score initial GREENS IA ${greensIa.confidenceScore}/100).`
            : ''
        }`,
        verifiedSources: citations,
        disclaimer:
          'Analyse informative à budget 0 FCFA produite par GREENS IA (moteur déterministe) et, lorsqu’il est disponible, Google Gemini (partenaire LLM gratuit). Ne constitue jamais un conseil d’investissement personnalisé.',
      },
    };
  }
}

/**
 * Compare plusieurs actifs de manière strictement déterministe (GREENS IA, 0 FCFA).
 * Signale explicitement les différences de devise, d'intervalle, de fraîcheur ou le mélange Démo/Réel.
 */
export function compareAssets(
  assets: MarketAsset[],
  missingSymbols: string[] = []
): AssetComparisonResult {
  const rows: AssetComparisonRow[] = assets.map((asset) => {
    const ind = computeTechnicalIndicatorsForAsset(asset);
    return {
      symbol: asset.symbol,
      name: asset.name,
      exchange: asset.exchange,
      currency: asset.currency,
      provider: asset.provider ?? asset.dataSourceLabel ?? 'Non spécifié',
      freshnessStatus: asset.freshnessStatus ?? (asset.isDemo ? 'DEMO' : 'END_OF_DAY'),
      isDemo: asset.isDemo,
      interval: ind.interval,
      barCount: ind.barCount,
      sessionDate: asset.sessionDate ?? (ind.periodEnd ? ind.periodEnd.slice(0, 10) : null),
      price: asset.price,
      changePercent: asset.changePercent,
      periodReturnPercent: ind.periodReturnPercent,
      sma20: ind.sma20,
      sma50: ind.sma50,
      sma200: ind.sma200,
      rsi14: ind.rsi14,
      macdLine: ind.macd?.line ?? null,
      volatilityAnnualizedPercent: ind.volatilityAnnualizedPercent,
      maxDrawdownPercent: ind.maxDrawdownPercent,
      trendDirection: ind.trendDirection,
    };
  });

  const warnings: string[] = [];
  const currencies = Array.from(new Set(rows.map((r) => r.currency.toUpperCase())));
  if (currencies.length > 1) {
    warnings.push(
      `Devises multiples (${currencies.join(', ')}) : comparez les rendements relatifs et la volatilité plutôt que les prix bruts.`
    );
  }
  const intervals = Array.from(new Set(rows.map((r) => r.interval)));
  if (intervals.length > 1) {
    warnings.push(
      `Intervalles différents (${intervals.join(', ')}) : les indicateurs et la volatilité ne portent pas sur la même granularité.`
    );
  }
  const hasDemo = rows.some((r) => r.isDemo);
  const hasReal = rows.some((r) => !r.isDemo);
  if (hasDemo && hasReal) {
    warnings.push(
      'Attention : mélange d’actifs réels/importés et d’actifs de démonstration statiques.'
    );
  }
  if (rows.some((r) => r.barCount < 50)) {
    warnings.push(
      'Certains actifs disposent de moins de 50 bougies : SMA 50/200 ou MACD restent à N/D.'
    );
  }
  if (missingSymbols.length > 0) {
    warnings.push(`Symbole(s) introuvable(s) ou indisponible(s) : ${missingSymbols.join(', ')}.`);
  }

  return {
    generatedAt: new Date().toISOString(),
    rows,
    warnings,
    missingSymbols,
  };
}

/**
 * Agrège la qualité des analyses et la performance historique des hypothèses (GREENS IA).
 * Exclut strictement les analyses Démo des statistiques réelles afin d'éviter toute distorsion.
 */
export function computeHistoricalQualitySummary(
  records: HistoricalAnalysisRecord[]
): HistoricalQualitySummary {
  const realRecords = records.filter((r) => !r.isDemoAnalysis && !r.isDemoPrice);
  const demoCount = records.length - realRecords.length;

  const relevanceCounts = {
    Pertinent: 0,
    Partiel: 0,
    Invalidé: 0,
    'En attente': 0,
  };
  const indicatorCoherenceCounts = {
    Cohérent: 0,
    Partiel: 0,
    Incohérent: 0,
    nonRenseigné: 0,
  };
  const dataQualityCounts = {
    Élevée: 0,
    Modérée: 0,
    Faible: 0,
    nonRenseigné: 0,
  };

  let evaluatedRealCount = 0;
  let pendingRealCount = 0;
  let returnSum = 0;
  let returnCount = 0;
  let totalAnalysisErrorsLogged = 0;
  let withGeminiSecondOpinionCount = 0;
  let autonomousGreensOnlyCount = 0;
  let revisedConfrontationsCount = 0;

  for (const r of realRecords) {
    const fe = r.forecastEvaluation;
    if (fe.evaluationStatus === 'Évalué') {
      evaluatedRealCount += 1;
      if (typeof fe.observedReturnPercent === 'number' && Number.isFinite(fe.observedReturnPercent)) {
        returnSum += fe.observedReturnPercent;
        returnCount += 1;
      }
    } else if (fe.evaluationStatus === 'En attente') {
      pendingRealCount += 1;
    }

    const sq = fe.scenarioQuality;
    const rel = sq?.scenarioRelevance ?? 'En attente';
    if (rel in relevanceCounts) relevanceCounts[rel] += 1;

    if (sq?.indicatorCoherenceRating) {
      indicatorCoherenceCounts[sq.indicatorCoherenceRating] += 1;
    } else {
      indicatorCoherenceCounts.nonRenseigné += 1;
    }

    if (sq?.dataQualityRating) {
      dataQualityCounts[sq.dataQualityRating] += 1;
    } else {
      dataQualityCounts.nonRenseigné += 1;
    }

    totalAnalysisErrorsLogged += sq?.analysisErrors?.length ?? 0;

    if (r.collaborativeReport?.gemini.status === 'success') {
      withGeminiSecondOpinionCount += 1;
    } else {
      autonomousGreensOnlyCount += 1;
    }
    if (r.collaborativeReport?.confrontation.revisionRound?.executed) {
      revisedConfrontationsCount += 1;
    }
  }

  return {
    totalAnalyses: records.length,
    realOrImportedCount: realRecords.length,
    demoCount,
    evaluatedRealCount,
    pendingRealCount,
    relevanceCounts,
    indicatorCoherenceCounts,
    dataQualityCounts,
    averageObservedReturnPercent:
      returnCount > 0 ? Number((returnSum / returnCount).toFixed(2)) : null,
    totalAnalysisErrorsLogged,
    withGeminiSecondOpinionCount,
    autonomousGreensOnlyCount,
    revisedConfrontationsCount,
    methodologicalNote:
      evaluatedRealCount === 0
        ? 'Aucune analyse réelle/importée n’a encore atteint son échéance d’évaluation ex-post. Aucun taux de réussite n’est affiché.'
        : `Synthèse calculée exclusivement sur ${evaluatedRealCount} analyse(s) réelle(s)/importée(s) évaluée(s) après échéance (les ${demoCount} analyses Démo sont exclues). Les effectifs bruts remplacent tout pourcentage de fiabilité non calibré.`,
  };
}
