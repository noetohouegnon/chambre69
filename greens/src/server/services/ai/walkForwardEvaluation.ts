import type { AnalyticalStance, MarketAsset } from '../../../shared/types.ts';
import { GreensIaEngine } from './GreensIaEngine.ts';

/**
 * Évaluation chronologique HORS ÉCHANTILLON (walk-forward) de la posture GREENS IA.
 *
 * À chaque date d'origine t, GREENS IA ne reçoit que les cours [0..t] (aucune donnée future),
 * puis sa posture est confrontée au rendement réellement observé entre t et t + horizon.
 * Aucun paramètre n'est ajusté sur ces résultats : il n'y a donc pas de surapprentissage,
 * mais le score reste un simple constat historique, sans garantie pour l'avenir.
 */

export interface WalkForwardOptions {
  horizonBars: number;
  stepBars: number;
  minTrainBars: number;
}

export interface WalkForwardFold {
  label: string;
  periodStart: string;
  periodEnd: string;
  evaluations: number;
  directionalCalls: number;
  hits: number;
  directionalAccuracyPct: number | null;
}

export interface WalkForwardReport {
  symbol: string;
  category: MarketAsset['category'];
  dataSource: string;
  isDemo: boolean;
  options: WalkForwardOptions;
  evaluations: number;
  stanceCounts: Record<AnalyticalStance, number>;
  directionalCalls: number;
  hits: number;
  directionalAccuracyPct: number | null;
  /** Précision d'une prévision naïve « toujours haussier » sur les mêmes dates. */
  naiveAlwaysUpAccuracyPct: number | null;
  excessVsNaivePct: number | null;
  /** p-valeur binomiale bilatérale (H0 : précision = 50 %). */
  binomialPValue: number | null;
  meanReturnWhenConstructifPct: number | null;
  meanReturnWhenPrudentPct: number | null;
  /** Erreur absolue moyenne d'une prévision « rendement nul » (référence d'amplitude). */
  meanAbsoluteRealizedMovePct: number | null;
  folds: WalkForwardFold[];
  stabilityRangePct: number | null;
  calibration: { applicable: false; reason: string };
  verdict: string;
  limitations: string[];
}

const r2 = (n: number) => Number(n.toFixed(2));

function binomialTwoSidedPValue(k: number, n: number): number {
  if (n === 0) return 1;
  // Approximation normale avec correction de continuité (n ≥ 20 en pratique).
  const mean = n / 2;
  const sd = Math.sqrt(n) / 2;
  const z = (Math.abs(k - mean) - 0.5) / sd;
  if (z <= 0) return 1;
  // erfc via approximation d'Abramowitz & Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2));
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-((z / Math.SQRT2) ** 2));
  return Math.min(1, r2(erfc * 10000) / 10000);
}

export function runWalkForwardEvaluation(
  asset: MarketAsset,
  partial: Partial<WalkForwardOptions> = {}
): { ok: true; report: WalkForwardReport } | { ok: false; error: string } {
  const options: WalkForwardOptions = {
    horizonBars: Math.min(60, Math.max(1, Math.round(partial.horizonBars ?? 20))),
    stepBars: Math.min(20, Math.max(1, Math.round(partial.stepBars ?? 5))),
    minTrainBars: Math.min(250, Math.max(60, Math.round(partial.minTrainBars ?? 60))),
  };
  const history = [...asset.history]
    .filter((p) => Number.isFinite(p.value) && p.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const needed = options.minTrainBars + options.horizonBars + options.stepBars * 10;
  if (history.length < needed) {
    return {
      ok: false,
      error: `Historique insuffisant pour ${asset.symbol} : ${history.length} séances, ${needed} requises (apprentissage ${options.minTrainBars} + horizon ${options.horizonBars} + au moins 10 dates d’évaluation).`,
    };
  }

  const engine = new GreensIaEngine();
  const stanceCounts: Record<AnalyticalStance, number> = {
    Constructif: 0,
    Prudent: 0,
    Neutre: 0,
    Incertain: 0,
  } as Record<AnalyticalStance, number>;
  const points: Array<{ date: string; stance: AnalyticalStance; realized: number }> = [];

  const asOfIso = new Date().toISOString();
  for (let t = options.minTrainBars - 1; t + options.horizonBars < history.length; t += options.stepBars) {
    const past = history.slice(0, t + 1);
    const last = past[past.length - 1];
    const prev = past[past.length - 2];
    const truncated: MarketAsset = {
      ...asset,
      price: last.value,
      change: r2(last.value - prev.value),
      changePercent: r2(((last.value - prev.value) / prev.value) * 100),
      dayHigh: Math.max(...past.slice(-5).map((p) => p.value)),
      dayLow: Math.min(...past.slice(-5).map((p) => p.value)),
      history: past,
      candles: asset.candles?.filter((c) => c.date.slice(0, 10) <= last.date.slice(0, 10)),
      sessionDate: last.date,
      // Simulation « à la date t » : la fraîcheur est jugée comme si l'analyse avait lieu à t.
      lastUpdated: asOfIso,
      sourceTimestamp: asOfIso,
      fetchedAt: asOfIso,
    };
    const step = engine.runStep1({
      request: { symbol: asset.symbol, horizon: 'court_terme', focus: 'technique' },
      asset: truncated,
      relatedNews: [],
      newsDataMode: 'live',
    });
    const stance = step.greensIa.stance;
    stanceCounts[stance] = (stanceCounts[stance] ?? 0) + 1;
    const future = history[t + options.horizonBars].value;
    points.push({ date: last.date, stance, realized: (future - last.value) / last.value });
  }

  const evaluate = (subset: typeof points) => {
    const calls = subset.filter((p) => p.stance === 'Constructif' || p.stance === 'Prudent');
    const hits = calls.filter(
      (p) => (p.stance === 'Constructif' && p.realized > 0) || (p.stance === 'Prudent' && p.realized < 0)
    ).length;
    return { calls: calls.length, hits, acc: calls.length ? r2((hits / calls.length) * 100) : null };
  };

  const all = evaluate(points);
  const directionalPoints = points.filter((p) => p.stance === 'Constructif' || p.stance === 'Prudent');
  const naiveHits = directionalPoints.filter((p) => p.realized > 0).length;
  const naive = directionalPoints.length ? r2((naiveHits / directionalPoints.length) * 100) : null;
  const mean = (xs: number[]) => (xs.length ? r2((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) : null);

  const foldCount = 4;
  const foldSize = Math.ceil(points.length / foldCount);
  const folds: WalkForwardFold[] = [];
  for (let f = 0; f < foldCount; f++) {
    const sub = points.slice(f * foldSize, (f + 1) * foldSize);
    if (sub.length === 0) continue;
    const ev = evaluate(sub);
    folds.push({
      label: `Période ${f + 1}`,
      periodStart: sub[0].date,
      periodEnd: sub[sub.length - 1].date,
      evaluations: sub.length,
      directionalCalls: ev.calls,
      hits: ev.hits,
      directionalAccuracyPct: ev.acc,
    });
  }
  const foldAcc = folds.map((f) => f.directionalAccuracyPct).filter((v): v is number => v !== null);
  const stabilityRangePct = foldAcc.length >= 2 ? r2(Math.max(...foldAcc) - Math.min(...foldAcc)) : null;
  const pValue = all.calls >= 20 ? binomialTwoSidedPValue(all.hits, all.calls) : null;

  let verdict: string;
  if (all.calls < 20) {
    verdict = `Trop peu de prises de position directionnelles (${all.calls}) pour conclure : aucune performance ne peut être revendiquée.`;
  } else if (pValue !== null && pValue < 0.05 && all.acc !== null && naive !== null && all.acc > naive) {
    verdict = `Précision directionnelle ${all.acc} % sur ${all.calls} appels, statistiquement différente du hasard (p ≈ ${pValue}) et supérieure à la référence naïve (${naive} %). Résultat historique, non garanti.`;
  } else {
    verdict = `Précision directionnelle ${all.acc ?? 'N/D'} % sur ${all.calls} appels : pas de supériorité démontrée face au hasard (p ≈ ${pValue ?? 'N/D'}) ou à la référence naïve « toujours haussier » (${naive ?? 'N/D'} %). La posture GREENS IA doit être lue comme une description du contexte, pas comme une prévision fiable.`;
  }

  return {
    ok: true,
    report: {
      symbol: asset.symbol,
      category: asset.category,
      dataSource: asset.dataSourceLabel,
      isDemo: asset.isDemo,
      options,
      evaluations: points.length,
      stanceCounts,
      directionalCalls: all.calls,
      hits: all.hits,
      directionalAccuracyPct: all.acc,
      naiveAlwaysUpAccuracyPct: naive,
      excessVsNaivePct: all.acc !== null && naive !== null ? r2(all.acc - naive) : null,
      binomialPValue: pValue,
      meanReturnWhenConstructifPct: mean(points.filter((p) => p.stance === 'Constructif').map((p) => p.realized)),
      meanReturnWhenPrudentPct: mean(points.filter((p) => p.stance === 'Prudent').map((p) => p.realized)),
      meanAbsoluteRealizedMovePct: mean(points.map((p) => Math.abs(p.realized))),
      folds,
      stabilityRangePct,
      calibration: {
        applicable: false,
        reason:
          'GREENS IA ne produit pas de probabilité directionnelle : son score de confiance mesure la qualité des données, il ne peut donc pas être calibré comme une probabilité.',
      },
      verdict,
      limitations: [
        'Les dates d’évaluation se chevauchent lorsque le pas est inférieur à l’horizon : les observations ne sont pas indépendantes et la p-valeur est optimiste.',
        '« Prudent » regroupe les contextes baissiers et très volatils ; il est compté ici comme un appel baissier.',
        'Les actualités ne sont pas rejouées historiquement : seule la composante quantitative est évaluée.',
        'Les frais de transaction ne sont pas pris en compte (voir le backtest pour une évaluation économique).',
        'Comparaisons multiples : sur 20 actifs testés, environ 1 obtiendra p < 0,05 par pur hasard. Un résultat isolé n’est pas une preuve.',
        'Un actif dont les données sont jugées suspectes par le validateur reçoit systématiquement la posture « Prudent ».',
      ],
    },
  };
}
