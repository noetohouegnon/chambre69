import type {
  MarketAsset,
  OhlcvCandle,
  OhlcvInterval,
  PricePoint,
  TechnicalIndicatorsSnapshot,
} from '../../../shared/types.ts';

function round4(n: number): number {
  return Number(n.toFixed(4));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function computeSma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  const sum = slice.reduce((a, b) => a + b, 0);
  return round4(sum / period);
}

function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const result = [ema];
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    result.push(ema);
  }
  return result;
}

function computeWilderRsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

function computeMacd(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): TechnicalIndicatorsSnapshot['macd'] {
  if (closes.length < slow + signalPeriod) return null;
  const emaFastAll = computeEmaSeries(closes, fast);
  const emaSlowAll = computeEmaSeries(closes, slow);
  // Align fast EMA (starts at index fast-1) with slow EMA (starts at index slow-1)
  const offset = slow - fast;
  const macdLineSeries: number[] = [];
  for (let i = 0; i < emaSlowAll.length; i += 1) {
    macdLineSeries.push(emaFastAll[i + offset] - emaSlowAll[i]);
  }
  if (macdLineSeries.length < signalPeriod) return null;
  const signalSeries = computeEmaSeries(macdLineSeries, signalPeriod);
  const line = macdLineSeries[macdLineSeries.length - 1];
  const signal = signalSeries[signalSeries.length - 1];
  const histogram = line - signal;
  return {
    line: round4(line),
    signal: round4(signal),
    histogram: round4(histogram),
  };
}

function computeBollinger(
  closes: number[],
  period = 20,
  mult = 2
): TechnicalIndicatorsSnapshot['bollinger20'] {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((acc, v) => acc + (v - middle) ** 2, 0) / period;
  const std = Math.sqrt(variance);
  const upper = middle + mult * std;
  const lower = middle - mult * std;
  const bandwidthPercent = middle > 0 ? ((upper - lower) / middle) * 100 : 0;
  return {
    upper: round4(upper),
    middle: round4(middle),
    lower: round4(lower),
    bandwidthPercent: round2(bandwidthPercent),
  };
}

function computeAtr14(candles: OhlcvCandle[]): number | null {
  if (candles.length < 15) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const curr = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trs.push(tr);
  }
  let atr = trs.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
  for (let i = 14; i < trs.length; i += 1) {
    atr = (atr * 13 + trs[i]) / 14;
  }
  return round4(atr);
}

function periodsPerYearForInterval(interval: OhlcvInterval | 'unknown'): number {
  switch (interval) {
    case '1m':
      return 252 * 390;
    case '5m':
      return 252 * 78;
    case '15m':
      return 252 * 26;
    case '1h':
      return 252 * 6.5;
    case '4h':
      return 252 * 2;
    case '1W':
      return 52;
    case '1M':
      return 12;
    case '1D':
    default:
      return 252;
  }
}

function computeAnnualizedVolatility(
  closes: number[],
  interval: OhlcvInterval | 'unknown'
): number | null {
  if (closes.length < 10) return null;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 9) return null;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  const dailyStd = Math.sqrt(variance);
  const annVol = dailyStd * Math.sqrt(periodsPerYearForInterval(interval)) * 100;
  return round2(annVol);
}

function computeMaxDrawdownPercent(closes: number[]): number | null {
  if (closes.length < 2) return null;
  let peak = closes[0];
  let maxDd = 0;
  for (const c of closes) {
    if (c > peak) peak = c;
    if (peak > 0) {
      const dd = ((peak - c) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
  }
  return round2(maxDd);
}

function detectSupportResistance(
  highs: number[],
  lows: number[],
  closes: number[]
): { supportLevels: number[]; resistanceLevels: number[] } {
  // Niveaux non justifiés sur moins de 20 séances : aucun support/résistance publié.
  if (closes.length < 20) {
    return { supportLevels: [], resistanceLevels: [] };
  }
  // Pivots (fractales 5 barres) sur les 120 dernières séances, situés par rapport au cours actuel :
  // un support est SOUS la dernière clôture, une résistance AU-DESSUS. Les plus proches d'abord.
  const latest = closes[closes.length - 1];
  const from = Math.max(2, closes.length - 120);
  const swingLows: number[] = [];
  const swingHighs: number[] = [];
  for (let i = from; i < closes.length - 2; i += 1) {
    if (lows[i] <= lows[i - 1] && lows[i] <= lows[i - 2] && lows[i] <= lows[i + 1] && lows[i] <= lows[i + 2]) {
      swingLows.push(round4(lows[i]));
    }
    if (highs[i] >= highs[i - 1] && highs[i] >= highs[i - 2] && highs[i] >= highs[i + 1] && highs[i] >= highs[i + 2]) {
      swingHighs.push(round4(highs[i]));
    }
  }
  const uniqueSupports = Array.from(new Set(swingLows.filter((v) => v < latest)))
    .sort((a, b) => b - a)
    .slice(0, 3);
  const uniqueResistances = Array.from(new Set(swingHighs.filter((v) => v > latest)))
    .sort((a, b) => a - b)
    .slice(0, 3);
  return { supportLevels: uniqueSupports, resistanceLevels: uniqueResistances };
}

export function computeTechnicalIndicatorsFromSeries(options: {
  candles?: OhlcvCandle[];
  history?: PricePoint[];
  interval?: OhlcvInterval | 'unknown';
}): TechnicalIndicatorsSnapshot {
  const interval = options.interval ?? '1D';
  const candles = options.candles && options.candles.length > 0 ? options.candles : null;
  const history = options.history ?? [];

  const closes = candles ? candles.map((c) => c.close) : history.map((h) => h.value);
  const highs = candles ? candles.map((c) => c.high) : closes;
  const lows = candles ? candles.map((c) => c.low) : closes;
  const volumes = candles
    ? candles.map((c) => c.volume).filter((v): v is number => typeof v === 'number' && v >= 0)
    : history.map((h) => h.volume).filter((v): v is number => typeof v === 'number' && v >= 0);

  const dates = candles ? candles.map((c) => c.timestamp) : history.map((h) => h.date);
  const barCount = closes.length;
  const insufficientIndicators: string[] = [];

  if (barCount === 0) {
    return {
      barCount: 0,
      interval,
      periodStart: null,
      periodEnd: null,
      latestClose: null,
      periodReturnPercent: null,
      sma20: null,
      sma50: null,
      sma200: null,
      ema12: null,
      ema26: null,
      rsi14: null,
      macd: null,
      bollinger20: null,
      atr14: null,
      volatilityAnnualizedPercent: null,
      maxDrawdownPercent: null,
      supportLevels: [],
      resistanceLevels: [],
      trendDirection: 'Données insuffisantes',
      volumeAverage20: null,
      latestVolume: null,
      volumeRatio: null,
      insufficientIndicators: ['Série historique vide : aucun indicateur calculable'],
    };
  }

  const latestClose = round4(closes[closes.length - 1]);
  const firstClose = closes[0];
  const periodReturnPercent =
    closes.length >= 2 && firstClose > 0
      ? round2(((latestClose - firstClose) / firstClose) * 100)
      : null;

  const sma20 = computeSma(closes, 20);
  if (sma20 === null) insufficientIndicators.push(`SMA 20 requiert >= 20 bougies (${barCount} reçues)`);

  const sma50 = computeSma(closes, 50);
  if (sma50 === null) insufficientIndicators.push(`SMA 50 requiert >= 50 bougies (${barCount} reçues)`);

  const sma200 = computeSma(closes, 200);
  if (sma200 === null) insufficientIndicators.push(`SMA 200 requiert >= 200 bougies (${barCount} reçues)`);

  const ema12Series = computeEmaSeries(closes, 12);
  const ema12 = ema12Series.length > 0 ? round4(ema12Series[ema12Series.length - 1]) : null;
  if (ema12 === null) insufficientIndicators.push(`EMA 12 requiert >= 12 bougies (${barCount} reçues)`);

  const ema26Series = computeEmaSeries(closes, 26);
  const ema26 = ema26Series.length > 0 ? round4(ema26Series[ema26Series.length - 1]) : null;
  if (ema26 === null) insufficientIndicators.push(`EMA 26 requiert >= 26 bougies (${barCount} reçues)`);

  const rsi14 = computeWilderRsi(closes, 14);
  if (rsi14 === null) insufficientIndicators.push(`RSI 14 requiert >= 15 bougies (${barCount} reçues)`);

  const macd = computeMacd(closes, 12, 26, 9);
  if (macd === null) insufficientIndicators.push(`MACD (12,26,9) requiert >= 35 bougies (${barCount} reçues)`);

  const bollinger20 = computeBollinger(closes, 20, 2);
  if (bollinger20 === null) insufficientIndicators.push(`Bollinger (20,2) requiert >= 20 bougies (${barCount} reçues)`);

  const atr14 = candles ? computeAtr14(candles) : null;
  if (atr14 === null) {
    insufficientIndicators.push(
      candles
        ? `ATR 14 requiert >= 15 bougies OHLC (${barCount} reçues)`
        : 'ATR 14 indisponible sans bougies OHLC (Haut/Bas/Clôture)'
    );
  }

  const volatilityAnnualizedPercent = computeAnnualizedVolatility(closes, interval);
  if (volatilityAnnualizedPercent === null) {
    insufficientIndicators.push(`Volatilité annualisée requiert >= 10 bougies (${barCount} reçues)`);
  }

  const maxDrawdownPercent = computeMaxDrawdownPercent(closes);
  if (maxDrawdownPercent === null) {
    insufficientIndicators.push('Drawdown maximal requiert >= 2 bougies');
  }

  const { supportLevels, resistanceLevels } = detectSupportResistance(highs, lows, closes);
  if (barCount < 20) {
    insufficientIndicators.push(`Supports/résistances requièrent >= 20 bougies (${barCount} reçues)`);
  } else if (!candles) {
    insufficientIndicators.push('Supports/résistances estimés sur clôtures uniquement (pas de Haut/Bas disponibles)');
  }

  let trendDirection: TechnicalIndicatorsSnapshot['trendDirection'] = 'Données insuffisantes';
  if (barCount >= 10) {
    const refSma = sma50 ?? sma20;
    if (refSma !== null && periodReturnPercent !== null) {
      if (latestClose > refSma * 1.005 && periodReturnPercent > 0.5) {
        trendDirection = 'Haussière';
      } else if (latestClose < refSma * 0.995 && periodReturnPercent < -0.5) {
        trendDirection = 'Baissière';
      } else {
        trendDirection = 'Neutre / Consolidation';
      }
    } else if (periodReturnPercent !== null) {
      trendDirection =
        periodReturnPercent > 1
          ? 'Haussière'
          : periodReturnPercent < -1
            ? 'Baissière'
            : 'Neutre / Consolidation';
    }
  } else {
    insufficientIndicators.push(`Direction de tendance requiert >= 10 bougies (${barCount} reçues)`);
  }

  let volumeAverage20: number | null = null;
  let latestVolume: number | null = null;
  let volumeRatio: number | null = null;
  if (volumes.length >= 20) {
    const slice = volumes.slice(-20);
    volumeAverage20 = round2(slice.reduce((a, b) => a + b, 0) / slice.length);
    latestVolume = volumes[volumes.length - 1];
    volumeRatio = volumeAverage20 > 0 ? round2(latestVolume / volumeAverage20) : null;
  } else {
    insufficientIndicators.push(`Volume moyen 20 indisponible (${volumes.length} bougie(s) avec volume, 20 requises)`);
  }

  const returnOverBars = (lookback: number): number | null => {
    if (interval !== '1D' && interval !== 'unknown') return null;
    if (closes.length <= lookback) return null;
    const prev = closes[closes.length - 1 - lookback];
    if (!Number.isFinite(prev) || prev <= 0) return null;
    return round2(((latestClose - prev) / prev) * 100);
  };

  const returnsByPeriod = {
    w1: returnOverBars(5),
    m1: returnOverBars(21),
    m3: returnOverBars(63),
    m6: returnOverBars(126),
    y1: returnOverBars(252),
  };

  return {
    barCount,
    interval,
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    latestClose,
    periodReturnPercent,
    sma20,
    sma50,
    sma200,
    ema12,
    ema26,
    rsi14,
    macd,
    bollinger20,
    atr14,
    volatilityAnnualizedPercent,
    maxDrawdownPercent,
    supportLevels,
    resistanceLevels,
    trendDirection,
    volumeAverage20,
    latestVolume,
    volumeRatio,
    returnsByPeriod,
    insufficientIndicators,
  };
}

export function computeTechnicalIndicatorsForAsset(
  asset: MarketAsset
): TechnicalIndicatorsSnapshot {
  return computeTechnicalIndicatorsFromSeries({
    candles: asset.candles,
    history: asset.history,
    interval: asset.interval ?? (asset.dataType === 'fx_rate' ? '1D' : '1D'),
  });
}

export function computeSeriesCorrelation(
  seriesA: PricePoint[],
  seriesB: PricePoint[]
): { correlation: number | null; overlappingPoints: number; note: string } {
  const mapA = new Map(seriesA.map((p) => [p.date.slice(0, 10), p.value]));
  const aligned: Array<{ a: number; b: number }> = [];
  for (const p of seriesB) {
    const valA = mapA.get(p.date.slice(0, 10));
    if (typeof valA === 'number' && valA > 0 && p.value > 0) {
      aligned.push({ a: valA, b: p.value });
    }
  }
  if (aligned.length < 6) {
    return {
      correlation: null,
      overlappingPoints: aligned.length,
      note: 'Corrélation non calculable (< 6 dates communes).',
    };
  }
  const retA: number[] = [];
  const retB: number[] = [];
  for (let i = 1; i < aligned.length; i += 1) {
    retA.push((aligned[i].a - aligned[i - 1].a) / aligned[i - 1].a);
    retB.push((aligned[i].b - aligned[i - 1].b) / aligned[i - 1].b);
  }
  const meanA = retA.reduce((s, v) => s + v, 0) / retA.length;
  const meanB = retB.reduce((s, v) => s + v, 0) / retB.length;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < retA.length; i += 1) {
    const da = retA[i] - meanA;
    const db = retB[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  if (denom === 0) {
    return { correlation: null, overlappingPoints: aligned.length, note: 'Variance nulle.' };
  }
  return {
    correlation: round4(num / denom),
    overlappingPoints: aligned.length,
    note: `Corrélation des rendements calculée sur ${aligned.length} points communs.`,
  };
}
