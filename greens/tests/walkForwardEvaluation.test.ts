import assert from 'node:assert/strict';
import test from 'node:test';
import { runWalkForwardEvaluation } from '../src/server/services/ai/walkForwardEvaluation.ts';
import type { MarketAsset } from '../src/shared/types.ts';

function asset(values: number[]): MarketAsset {
  return {
    symbol: 'WFTEST', name: 'Série test', region: 'GLOBAL', exchange: 'TEST', category: 'INDICE', currency: 'USD',
    price: values.at(-1)!, change: 0, changePercent: 0, dayHigh: 0, dayLow: 0, volumeLabel: '', isDemo: false,
    dataSourceLabel: 'test', lastUpdated: new Date().toISOString(),
    history: values.map((value, i) => ({ date: new Date(Date.UTC(2024, 0, 1) + i * 86400_000).toISOString().slice(0, 10), value })),
  };
}

test('Walk-forward : hors échantillon, résultats inchangés quand on modifie uniquement l’avenir au-delà de l’horizon', () => {
  const base = Array.from({ length: 300 }, (_, i) => 100 + 10 * Math.sin(i / 15) + i * 0.03);
  const a = runWalkForwardEvaluation(asset(base), { horizonBars: 10, stepBars: 5 });
  assert.ok(a.ok);
  if (!a.ok) return;
  assert.ok(a.report.evaluations > 30);
  assert.equal(a.report.calibration.applicable, false);
  const sum = Object.values(a.report.stanceCounts).reduce((x, y) => x + y, 0);
  assert.equal(sum, a.report.evaluations);
  // La posture à une date t ne dépend que de [0..t] : en remplaçant la fin de série,
  // les postures des premières dates restent identiques (aucune fuite d'information future).
  const altered = [...base.slice(0, 200), ...base.slice(200).map((v) => v * 1.5)];
  const b = runWalkForwardEvaluation(asset(altered), { horizonBars: 10, stepBars: 5 });
  assert.ok(b.ok);
  if (!b.ok) return;
  assert.deepEqual(a.report.folds[0], b.report.folds[0]);
});

test('Walk-forward : refuse un historique trop court et n’affirme aucune performance sans échantillon suffisant', () => {
  const short = runWalkForwardEvaluation(asset(Array.from({ length: 80 }, (_, i) => 100 + i)));
  assert.equal(short.ok, false);
  const flat = runWalkForwardEvaluation(asset(Array.from({ length: 200 }, () => 100)), { horizonBars: 5, stepBars: 5 });
  assert.ok(flat.ok);
  if (flat.ok) assert.ok(/Trop peu|pas de supériorité/.test(flat.report.verdict));
});
