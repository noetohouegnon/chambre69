import crypto from 'node:crypto';
import type {
  TradingViewComparabilityLevel,
  TradingViewComparisonInput,
  TradingViewComparisonRecord,
  TradingViewIndicatorComparisonRow,
} from '../../../shared/types.ts';

function extractIsoDate(raw: string): string | null {
  const clean = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    return clean.slice(0, 10);
  }
  const parsed = Date.parse(clean);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function buildMetricRow(
  metric: string,
  label: string,
  tvVal: number | null | undefined,
  grVal: number | null | undefined,
  tolerancePct: number,
  unit = ''
): TradingViewIndicatorComparisonRow {
  const tvValid = typeof tvVal === 'number' && Number.isFinite(tvVal);
  const grValid = typeof grVal === 'number' && Number.isFinite(grVal);

  if (!tvValid && !grValid) {
    return {
      metric,
      label,
      tradingViewValue: null,
      greensValue: null,
      absoluteDiff: null,
      relativeDiffPercent: null,
      status: 'UNAVAILABLE',
      note: 'Donnée absente des deux côtés.',
    };
  }
  if (!tvValid || !grValid) {
    return {
      metric,
      label,
      tradingViewValue: tvValid ? Number(tvVal.toFixed(4)) : null,
      greensValue: grValid ? Number(grVal.toFixed(4)) : null,
      absoluteDiff: null,
      relativeDiffPercent: null,
      status: 'UNAVAILABLE',
      note: tvValid
        ? 'Calcul GREENS indisponible (historique insuffisant ou non importé).'
        : 'Valeur TradingView non fournie pour cet indicateur.',
    };
  }

  const absDiff = Number((tvVal - grVal).toFixed(4));
  const relPct = grVal !== 0 ? Number(((absDiff / Math.abs(grVal)) * 100).toFixed(2)) : null;
  const isAligned =
    relPct !== null ? Math.abs(relPct) <= tolerancePct : Math.abs(absDiff) <= 0.05;

  return {
    metric,
    label,
    tradingViewValue: Number(tvVal.toFixed(4)),
    greensValue: Number(grVal.toFixed(4)),
    absoluteDiff: absDiff,
    relativeDiffPercent: relPct,
    status: isAligned ? 'ALIGNED' : 'DIVERGENT',
    note: isAligned
      ? `Concordant (écart ${absDiff >= 0 ? '+' : ''}${absDiff}${unit ? ` ${unit}` : ''}).`
      : `Divergence détectée (${absDiff >= 0 ? '+' : ''}${absDiff}${unit ? ` ${unit}` : ''}${relPct !== null ? ` / ${relPct >= 0 ? '+' : ''}${relPct}%` : ''}).`,
  };
}

/**
 * Moteur déterministe de comparaison « Greens vs TradingView ».
 * Ne réalise AUCUN scraping et AUCUNE requête externe vers TradingView.
 * Compare le cours et, lorsqu'ils sont fournis/calculés, SMA 20, SMA 50, RSI 14, MACD et Volatilité,
 * tout en détectant les écarts d'intervalle, de période, de devise et de fraîcheur.
 */
export function evaluateTradingViewComparison(
  input: TradingViewComparisonInput
): TradingViewComparisonRecord {
  const tvCurrency = input.currency.trim().toUpperCase();
  const greensCurrency = input.greensCurrency.trim().toUpperCase();
  const absoluteDiff = Number((input.tradingViewPrice - input.greensPrice).toFixed(4));
  const relativeDiffPercent =
    input.greensPrice > 0
      ? Number(((absoluteDiff / input.greensPrice) * 100).toFixed(4))
      : null;

  const warnings: string[] = [];
  const explanations: string[] = [];
  let comparable = true;
  let comparabilityLevel: TradingViewComparabilityLevel = 'EQUIVALENT';

  const tvSymbolNorm = input.symbol.trim().toUpperCase();
  const greensSymbolNorm = input.greensSymbol?.trim().toUpperCase();
  if (greensSymbolNorm && greensSymbolNorm !== tvSymbolNorm) {
    comparable = false;
    comparabilityLevel = 'NON_COMPARABLE';
    warnings.push(
      `Actifs distincts : TradingView (${tvSymbolNorm}) vs GREENS (${greensSymbolNorm}). Deux instruments différents ne peuvent pas être comparés directement.`
    );
    explanations.push(
      `Les deux séries concernent des actifs différents (${tvSymbolNorm} vs ${greensSymbolNorm}) : sélectionnez le même symbole avant comparaison.`
    );
  }

  if (tvCurrency !== greensCurrency) {
    comparable = false;
    comparabilityLevel = 'NON_COMPARABLE';
    warnings.push(
      `Devises incompatibles : TradingView en ${tvCurrency} vs GREENS en ${greensCurrency}. Conversion FX requise avant comparaison.`
    );
    explanations.push(
      `Les cours ne sont pas exprimés dans la même devise (${tvCurrency} vs ${greensCurrency}) : l’écart brut n’est pas directement interprétable.`
    );
  }

  if (input.greensFreshnessStatus === 'DEMO') {
    comparable = false;
    comparabilityLevel = 'NON_COMPARABLE';
    warnings.push(
      'GREENS est actuellement en mode DEMO (jeu statique) : non comparable à une cotation TradingView réelle.'
    );
    explanations.push(
      'Le cours GREENS provient du jeu de démonstration statique et ne reflète pas le marché réel observé sur TradingView.'
    );
  } else if (input.greensFreshnessStatus === 'UNAVAILABLE') {
    comparable = false;
    comparabilityLevel = 'NON_COMPARABLE';
    warnings.push('Cotation GREENS indisponible : comparaison directe impossible.');
  }

  if (
    input.interval &&
    input.greensInterval &&
    input.interval !== input.greensInterval
  ) {
    comparable = false;
    comparabilityLevel = 'NON_COMPARABLE';
    warnings.push(
      `Intervalles distincts : TradingView (${input.interval}) vs GREENS (${input.greensInterval}). Comparaison directe bloquée.`
    );
    explanations.push(
      `Les indicateurs techniques (SMA, RSI, MACD, volatilité) dépendent strictement de l’unité de temps (${input.interval} vs ${input.greensInterval}) : exportez et comparez deux séries sur le même intervalle.`
    );
  }

  if (
    input.tvPeriodStart &&
    input.tvPeriodEnd &&
    input.greensPeriodStart &&
    input.greensPeriodEnd
  ) {
    const tvS = Date.parse(input.tvPeriodStart);
    const tvE = Date.parse(input.tvPeriodEnd);
    const grS = Date.parse(input.greensPeriodStart);
    const grE = Date.parse(input.greensPeriodEnd);
    if (Number.isFinite(tvS) && Number.isFinite(tvE) && Number.isFinite(grS) && Number.isFinite(grE)) {
      if (tvE < grS || grE < tvS) {
        comparable = false;
        comparabilityLevel = 'NON_COMPARABLE';
        warnings.push(
          `Périodes disjointes : TradingView (${input.tvPeriodStart.slice(0, 10)} → ${input.tvPeriodEnd.slice(0, 10)}) vs GREENS (${input.greensPeriodStart.slice(0, 10)} → ${input.greensPeriodEnd.slice(0, 10)}).`
        );
        explanations.push(
          'Les deux fenêtres historiques ne se recouvrent pas : impossible de comparer leurs moyennes mobiles ou volatilités.'
        );
      } else {
        const endDiffDays = Math.abs(tvE - grE) / (24 * 3_600_000);
        if (comparable && endDiffDays > 5) {
          if (comparabilityLevel === 'EQUIVALENT') {
            comparabilityLevel = 'PARTIAL_DIFFERENCE';
          }
          warnings.push(
            `Décalage de fin de période (${Math.round(endDiffDays)} jours entre les dernières bougies TradingView et GREENS).`
          );
        }
      }
    }
  }

  const greensDate = extractIsoDate(input.greensTimestamp);
  const tvSessionDate = extractIsoDate(input.sessionDate) ?? input.sessionDate.trim();
  if (comparable && greensDate && tvSessionDate && greensDate !== tvSessionDate) {
    comparabilityLevel = 'PARTIAL_DIFFERENCE';
    warnings.push(
      `Séances distinctes : TradingView daté du ${tvSessionDate} vs GREENS du ${greensDate}.`
    );
    explanations.push(
      `Les deux relevés portent sur des séances différentes (${tvSessionDate} vs ${greensDate}), ce qui explique naturellement un écart de cours.`
    );
  }

  if (
    comparable &&
    input.greensFreshnessStatus === 'END_OF_DAY' &&
    (input.priceType === 'realtime_spot' ||
      input.priceType === 'intraday' ||
      input.tradingViewStatus === 'realtime')
  ) {
    comparabilityLevel = 'PARTIAL_DIFFERENCE';
    warnings.push(
      'Nature de prix différente : GREENS affiche une clôture fin de séance (END_OF_DAY) contre un relevé TradingView intraday / temps réel.'
    );
    explanations.push(
      `GREENS repose sur une clôture fin de séance journalière alors que TradingView reflète un cours ${input.priceType === 'realtime_spot' ? 'temps réel' : 'intraday'} : la différence traduit l’évolution intervenue depuis la dernière clôture.`
    );
  } else if (
    comparable &&
    (input.greensFreshnessStatus === 'CACHED' || input.greensFreshnessStatus === 'DELAYED')
  ) {
    if (comparabilityLevel === 'EQUIVALENT') {
      comparabilityLevel = 'PARTIAL_DIFFERENCE';
    }
    warnings.push(
      `Cotation GREENS en statut ${input.greensFreshnessStatus} : décalage temporel possible par rapport à TradingView.`
    );
    explanations.push(
      `La donnée GREENS provient d’un cache serveur ou d’un flux différé (${input.greensFreshnessStatus}), pouvant créer un décalage d’horodatage.`
    );
  } else if (comparable && input.greensFreshnessStatus === 'IMPORTED') {
    explanations.push(
      `La série GREENS provient d’un export CSV OHLCV importé (${input.greensInterval ?? input.interval ?? '1D'}) : comparaison directe possible sur la même fenêtre de barres.`
    );
  }

  if (comparable && input.tradingViewStatus === 'delayed' && input.greensFreshnessStatus === 'END_OF_DAY') {
    if (comparabilityLevel === 'EQUIVALENT') {
      comparabilityLevel = 'PARTIAL_DIFFERENCE';
    }
    explanations.push(
      'TradingView est en flux différé et GREENS est en clôture journalière (EOD) : les références temporelles ne coïncident pas exactement.'
    );
  }

  const tvObsMs = Date.parse(input.tradingViewObservedAt);
  const grObsMs = Date.parse(input.greensTimestamp);
  if (comparable && Number.isFinite(tvObsMs) && Number.isFinite(grObsMs)) {
    const diffHours = Math.abs(tvObsMs - grObsMs) / 3_600_000;
    if (diffHours > 2) {
      if (comparabilityLevel === 'EQUIVALENT') {
        comparabilityLevel = 'PARTIAL_DIFFERENCE';
      }
      explanations.push(
        `Décalage horaire constaté d’environ ${diffHours.toFixed(1)} h entre l’horodatage TradingView et l’horodatage source GREENS.`
      );
    }
  }

  if (comparable && relativeDiffPercent !== null) {
    const absPct = Math.abs(relativeDiffPercent);
    if (comparabilityLevel === 'EQUIVALENT' && absPct > 1.5) {
      comparabilityLevel = 'PARTIAL_DIFFERENCE';
      explanations.push(
        `Écart notable (${relativeDiffPercent >= 0 ? '+' : ''}${relativeDiffPercent.toFixed(2)}%) malgré des caractéristiques proches : vérifiez les ajustements dividendes/splits ou la place de cotation exacte sur TradingView.`
      );
    } else if (absPct <= 0.25 && warnings.length === 0) {
      explanations.push(
        `Concordance élevée entre TradingView et GREENS (écart de ${relativeDiffPercent >= 0 ? '+' : ''}${relativeDiffPercent.toFixed(2)}%) sur la même devise (${tvCurrency}).`
      );
    } else if (explanations.length === 0) {
      explanations.push(
        `Écart mesuré de ${absoluteDiff >= 0 ? '+' : ''}${absoluteDiff} ${tvCurrency} (${relativeDiffPercent >= 0 ? '+' : ''}${relativeDiffPercent.toFixed(2)}%) entre l’observation TradingView et la valeur affichée par GREENS.`
      );
    }
  }

  const tvInd = input.tradingViewIndicators;
  const grInd = input.greensIndicators;

  const indicatorComparisons: TradingViewIndicatorComparisonRow[] = [
    buildMetricRow('price', 'Cours de référence', input.tradingViewPrice, input.greensPrice, 0.5, tvCurrency),
    buildMetricRow('sma20', 'SMA 20', tvInd?.sma20, grInd?.sma20, 0.8, tvCurrency),
    buildMetricRow('sma50', 'SMA 50', tvInd?.sma50, grInd?.sma50, 0.8, tvCurrency),
    buildMetricRow('sma200', 'SMA 200', tvInd?.sma200, grInd?.sma200, 0.8, tvCurrency),
    buildMetricRow('rsi14', 'RSI 14', tvInd?.rsi14, grInd?.rsi14, 3.0, 'pts'),
    buildMetricRow('macd', 'MACD (Ligne)', tvInd?.macdLine, grInd?.macd?.line, 5.0),
    buildMetricRow(
      'volatility',
      'Volatilité annualisée',
      tvInd?.volatilityPct,
      grInd?.volatilityAnnualizedPercent,
      5.0,
      '%'
    ),
  ];

  const divergentMetrics = indicatorComparisons.filter((r) => r.status === 'DIVERGENT');
  if (comparable && divergentMetrics.length > 0) {
    if (comparabilityLevel === 'EQUIVALENT') {
      comparabilityLevel = 'PARTIAL_DIFFERENCE';
    }
    explanations.push(
      `Écart détecté sur indicateur(s) (${divergentMetrics.map((m) => m.label).join(', ')}) : vérifiez le nombre de barres et la méthode de lissage.`
    );
  }

  return {
    ...input,
    symbol: input.symbol.trim().toUpperCase(),
    currency: tvCurrency,
    greensCurrency,
    id: `tv-cmp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    absoluteDiff,
    relativeDiffPercent,
    comparable,
    comparabilityLevel,
    comparabilityWarnings: warnings,
    explanations,
    indicatorComparisons,
  };
}
