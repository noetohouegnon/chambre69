import assert from 'node:assert/strict';
import test from 'node:test';
import { compareBacktestStrategies, runBacktest } from '../src/server/services/analytics/advancedAnalyticsService.ts';
import type { MarketAsset } from '../src/shared/types.ts';

function asset(values: number[]): MarketAsset {
  return {
    symbol: 'TESTBT',
    name: 'Série test',
    region: 'GLOBAL',
    exchange: 'TEST',
    category: 'INDICE',
    currency: 'USD',
    price: values.at(-1)!,
    change: 0,
    changePercent: 0,
    dayHigh: 0,
    dayLow: 0,
    volumeLabel: '',
    isDemo: false,
    dataSourceLabel: 'test',
    lastUpdated: new Date().toISOString(),
    history: values.map((value, i) => ({ date: new Date(Date.UTC(2024, 0, 1) + i * 86400_000).toISOString().slice(0, 10), value })),
  };
}
const wave = Array.from({ length: 400 }, (_, i) => Number((100 + 15 * Math.sin(i / 20) + i * 0.05).toFixed(4)));
const base = { symbol: 'TESTBT', initialCapital: 10000, feeBps: 10, slippageBps: 5 };

test('Backtest : aucun biais d’anticipation (les transactions passées ne changent pas quand le futur est ajouté)', () => {
  const short = runBacktest(asset(wave.slice(0, 250)), { ...base, strategy: 'sma_crossover' });
  const long = runBacktest(asset(wave), { ...base, strategy: 'sma_crossover' });
  assert.ok(short.ok && long.ok);
  if (!short.ok || !long.ok) return;
  const closedBefore = short.result.trades.filter((t) => t.exitDate < short.result.periodEnd);
  for (const t of closedBefore) {
    assert.ok(long.result.trades.some((u) => u.entryDate === t.entryDate && u.exitDate === t.exitDate && u.pnl === t.pnl));
  }
  const curveShort = short.result.equityCurve.at(-2)!;
  const sameDay = long.result.equityCurve.find((c) => c.date === curveShort.date);
  if (sameDay) assert.equal(sameDay.strategyEquity, curveShort.strategyEquity);
});

test('Backtest : métriques cohérentes, frais appliqués, reproductibilité et comparaison des 3 stratégies', () => {
  const a = runBacktest(asset(wave), { ...base, strategy: 'macd_crossover' });
  const b = runBacktest(asset(wave), { ...base, strategy: 'macd_crossover' });
  const free = runBacktest(asset(wave), { ...base, feeBps: 0, slippageBps: 0, strategy: 'macd_crossover' });
  assert.ok(a.ok && b.ok && free.ok);
  if (!a.ok || !b.ok || !free.ok) return;
  assert.equal(a.result.reproducibilityKey, b.result.reproducibilityKey);
  assert.deepEqual(a.result.trades, b.result.trades);
  assert.notEqual(a.result.reproducibilityKey, free.result.reproducibilityKey);
  assert.ok(free.result.finalEquity > a.result.finalEquity, 'les frais réduisent le résultat');
  const wins = a.result.trades.filter((t) => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
  const losses = -a.result.trades.filter((t) => t.pnl < 0).reduce((s, t) => s + t.pnl, 0);
  if (losses > 0) assert.ok(Math.abs(a.result.profitFactor! - wins / losses) < 0.01);
  assert.ok(a.result.sortinoRatio !== null && a.result.historicalSharpeRatio !== null);
  assert.ok(a.result.maxDrawdownPct >= 0 && a.result.maxDrawdownPct <= 100);

  const cmp = compareBacktestStrategies(asset(wave), base);
  assert.equal(cmp.results.length, 3);
  assert.ok(cmp.results[0].totalReturnPct >= cmp.results[2].totalReturnPct);

  const tooShort = runBacktest(asset(wave.slice(0, 30)), { ...base, strategy: 'sma_crossover' });
  assert.equal(tooShort.ok, false);
});
