import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTechnicalIndicatorsFromSeries } from '../src/server/services/ai/technicalIndicators.ts';
import type { OhlcvCandle, PricePoint } from '../src/shared/types.ts';

const day = (i: number) => new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString().slice(0, 10);
const series = (values: number[]): PricePoint[] => values.map((value, i) => ({ date: day(i), value }));
const close = (a: number, b: number, eps = 1e-4) => Math.abs(a - b) <= eps;

/* ---------- Implémentations de référence indépendantes (forme récursive « manuel ») ---------- */
function refEma(values: number[], n: number): number[] {
  const out: number[] = [];
  const k = 2 / (n + 1);
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) out.push(NaN);
    else if (i === n - 1) out.push(values.slice(0, n).reduce((a, b) => a + b) / n);
    else out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}
function refRsi(values: number[], n = 14): number {
  const d = values.slice(1).map((v, i) => v - values[i]);
  let g = d.slice(0, n).filter((x) => x > 0).reduce((a, b) => a + b, 0) / n;
  let l = -d.slice(0, n).filter((x) => x < 0).reduce((a, b) => a + b, 0) / n;
  for (const x of d.slice(n)) {
    g = (g * (n - 1) + Math.max(x, 0)) / n;
    l = (l * (n - 1) + Math.max(-x, 0)) / n;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function refMacd(values: number[]) {
  const f = refEma(values, 12);
  const s = refEma(values, 26);
  const line = values.map((_, i) => f[i] - s[i]).filter((x) => Number.isFinite(x));
  const sig = refEma(line, 9);
  return { line: line.at(-1)!, signal: sig.at(-1)!, hist: line.at(-1)! - sig.at(-1)! };
}

// Série déterministe non triviale (tendance + cycle + bruit pseudo-aléatoire LCG)
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
const values = Array.from({ length: 260 }, (_, i) => Number((100 + i * 0.15 + 6 * Math.sin(i / 9) + rnd() * 2).toFixed(4)));

test('Référence : SMA, EMA, RSI (Wilder), MACD (12,26,9) et Bollinger (20,2) = implémentations indépendantes', () => {
  const snap = computeTechnicalIndicatorsFromSeries({ history: series(values), interval: '1D' });
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(close(snap.sma20!, mean(values.slice(-20))));
  assert.ok(close(snap.sma50!, mean(values.slice(-50))));
  assert.ok(close(snap.sma200!, mean(values.slice(-200))));
  assert.ok(close(snap.ema12!, refEma(values, 12).at(-1)!));
  assert.ok(close(snap.ema26!, refEma(values, 26).at(-1)!));
  assert.ok(close(snap.rsi14!, refRsi(values), 0.01), `RSI ${snap.rsi14} vs ${refRsi(values)}`);
  const m = refMacd(values);
  assert.ok(close(snap.macd!.line, m.line) && close(snap.macd!.signal, m.signal) && close(snap.macd!.histogram, m.hist, 2e-4));
  const last20 = values.slice(-20);
  const mu = mean(last20);
  const sd = Math.sqrt(mean(last20.map((v) => (v - mu) ** 2)));
  assert.ok(close(snap.bollinger20!.upper, mu + 2 * sd) && close(snap.bollinger20!.lower, mu - 2 * sd));
});

test('Référence analytique : rampe linéaire => MACD = 7 exactement, RSI = 100, Bollinger symétrique', () => {
  const ramp = Array.from({ length: 300 }, (_, i) => 100 + i);
  const snap = computeTechnicalIndicatorsFromSeries({ history: series(ramp), interval: '1D' });
  // En régime établi, l'EMA_n d'une rampe de pente 1 retarde de (n-1)/2 : (26-1)/2 - (12-1)/2 = 7.
  assert.ok(close(snap.macd!.line, 7, 1e-3), `MACD ${snap.macd!.line}`);
  assert.ok(close(snap.macd!.signal, 7, 1e-3));
  assert.ok(close(snap.macd!.histogram, 0, 1e-3));
  assert.equal(snap.rsi14, 100);
  assert.equal(snap.sma20, 389.5);
  assert.equal(snap.trendDirection, 'Haussière');
  assert.equal(snap.maxDrawdownPercent, 0);
});

test('Référence : ATR 14 (Wilder) sur bougies OHLC, drawdown maximal et volatilité annualisée', () => {
  // Bougies d'amplitude constante 2 sans écart d'ouverture => ATR = 2 exactement.
  const candles: OhlcvCandle[] = Array.from({ length: 40 }, (_, i) => ({
    timestamp: day(i),
    date: day(i),
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000,
  }));
  const snapAtr = computeTechnicalIndicatorsFromSeries({ candles, interval: '1D' });
  assert.equal(snapAtr.atr14, 2);
  assert.equal(snapAtr.volumeAverage20, 1000);

  const dd = computeTechnicalIndicatorsFromSeries({ history: series([100, 120, 90, 130, 117]), interval: '1D' });
  assert.equal(dd.maxDrawdownPercent, 25); // (120-90)/120

  // Rendements log alternés ±a : écart-type échantillon = a·sqrt(n/(n-1)), annualisé × sqrt(252).
  const a = 0.01;
  const alt = [100];
  for (let i = 0; i < 40; i++) alt.push(alt[i] * Math.exp(i % 2 === 0 ? a : -a));
  const vol = computeTechnicalIndicatorsFromSeries({ history: series(alt), interval: '1D' });
  const expected = a * Math.sqrt(40 / 39) * Math.sqrt(252) * 100;
  assert.ok(close(vol.volatilityAnnualizedPercent!, expected, 0.01), `${vol.volatilityAnnualizedPercent} vs ${expected}`);
});

test('Données insuffisantes : aucun indicateur produit sans le nombre de séances requis, ATR absent sans OHLC', () => {
  const short = computeTechnicalIndicatorsFromSeries({ history: series([1, 2, 3, 4, 5, 6, 7, 8]), interval: '1D' });
  for (const k of ['sma20', 'sma50', 'sma200', 'ema12', 'ema26', 'rsi14', 'macd', 'bollinger20', 'atr14', 'volatilityAnnualizedPercent'] as const) {
    assert.equal(short[k], null, `${k} ne doit pas être calculé sur 8 séances`);
  }
  assert.deepEqual(short.supportLevels, []);
  assert.deepEqual(short.resistanceLevels, []);
  assert.equal(short.trendDirection, 'Données insuffisantes');
  assert.ok(short.insufficientIndicators.length >= 8);

  const closesOnly = computeTechnicalIndicatorsFromSeries({ history: series(values), interval: '1D' });
  assert.equal(closesOnly.atr14, null);
  assert.ok(closesOnly.insufficientIndicators.some((m) => m.includes('ATR 14 indisponible')));
  const empty = computeTechnicalIndicatorsFromSeries({ history: [], interval: '1D' });
  assert.equal(empty.latestClose, null);
});

test('Supports sous le cours actuel et résistances au-dessus, plus proches d’abord', () => {
  // Série qui a beaucoup baissé : les anciens pivots élevés ne doivent pas devenir des « supports ».
  const vals = [
    ...Array.from({ length: 150 }, (_, i) => 200 + 10 * Math.sin(i / 4)),
    ...Array.from({ length: 120 }, (_, i) => 120 - i * 0.3 + 4 * Math.sin(i / 3)),
  ];
  const snap = computeTechnicalIndicatorsFromSeries({ history: series(vals), interval: '1D' });
  const last = vals.at(-1)!;
  assert.ok(snap.supportLevels.every((v) => v < last), `supports ${snap.supportLevels} / cours ${last}`);
  assert.ok(snap.resistanceLevels.every((v) => v > last), `résistances ${snap.resistanceLevels} / cours ${last}`);
  assert.ok(snap.resistanceLevels.every((v) => v < 150), 'pas de résistance issue du régime ancien (> 120 séances)');
  for (let i = 1; i < snap.supportLevels.length; i++) assert.ok(snap.supportLevels[i] < snap.supportLevels[i - 1]);
  for (let i = 1; i < snap.resistanceLevels.length; i++) assert.ok(snap.resistanceLevels[i] > snap.resistanceLevels[i - 1]);
});
