import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTradingViewOhlcvCsv } from '../src/server/providers/market/tradingViewCsvParser.ts';

test('Import CSV volumineux : 6 000 bougies -> 5 000 conservées, période et nombre réels, avertissement explicite', () => {
  const rows = ['time,open,high,low,close,Volume'];
  for (let i = 0; i < 6000; i++) {
    const d = new Date(Date.UTC(2000, 0, 1) + i * 86400_000).toISOString().slice(0, 10);
    const c = 100 + Math.sin(i / 10) * 5;
    rows.push(`${d},${c},${c + 1},${c - 1},${c},${1000 + i}`);
  }
  const res = parseTradingViewOhlcvCsv(rows.join('\n'), { symbol: 'BIGTEST', currency: 'XOF', exchange: 'BRVM' });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.dataset.barCount, 5000);
  assert.equal(res.dataset.originalBarCount, 6000);
  assert.equal(res.dataset.candles.length, 5000);
  assert.equal(res.dataset.periodStart.slice(0, 10), new Date(Date.UTC(2000, 0, 1) + 1000 * 86400_000).toISOString().slice(0, 10));
  assert.ok(res.dataset.validationWarnings.some((w) => w.includes('5000 plus récentes')));
  assert.equal(res.asset.history.length, 5000);
});
