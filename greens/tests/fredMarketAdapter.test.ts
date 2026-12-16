import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FRED_TRACKED_SERIES,
  FredMarketAdapter,
  parseFredCsv,
} from '../src/server/providers/market/fredMarketAdapter.ts';

function buildCsv(seriesId: string, values: Array<number | '.'>): string {
  const start = Date.UTC(2026, 10, 1);
  const lines = values.map((v, i) => `${new Date(start + i * 86400_000).toISOString().slice(0, 10)},${v}`);
  return [`observation_date,${seriesId}`, ...lines].join('\n');
}

test('parseFredCsv ignore les valeurs manquantes, trie et rejette un en-tête inattendu', () => {
  const pts = parseFredCsv(buildCsv('SP500', [100, '.', 102, 0, 103]), 'SP500');
  assert.deepEqual(pts.map((p) => p.value), [100, 102, 103]);
  assert.throws(() => parseFredCsv('date,AUTRE\n2026-01-01,1', 'SP500'), /En-tête CSV FRED/);
});

test('FredMarketAdapter : clôtures marquées END_OF_DAY, variation exacte, cache et repli sur copie périmée', async () => {
  let calls = 0;
  let fail = false;
  const fetchImpl = (async (input: string | URL | Request) => {
    calls += 1;
    if (fail) throw new Error('réseau coupé');
    const url = String(input);
    const id = new URL(url).searchParams.get('id') ?? '';
    const values = Array.from({ length: 40 }, (_, i) => 100 + i);
    return new Response(buildCsv(id, values), { status: 200 });
  }) as typeof fetch;

  const prev = process.env.FRED_ENABLED;
  process.env.FRED_ENABLED = 'true';
  try {
    const adapter = new FredMarketAdapter(fetchImpl, 2000);
    const res = await adapter.fetchAssets();
    assert.equal(res.status, 'HISTORICAL');
    assert.equal(res.assets.length, FRED_TRACKED_SERIES.length);
    const spx = res.assets.find((a) => a.symbol === 'SP500');
    assert.ok(spx);
    assert.equal(spx.price, 139);
    assert.equal(spx.change, 1);
    assert.equal(spx.changePercent, Number(((1 / 138) * 100).toFixed(2)));
    assert.equal(spx.freshnessStatus, 'END_OF_DAY');
    assert.equal(spx.dataType, 'end_of_day_bar');
    assert.equal(spx.isDemo, false);
    assert.ok(spx.dataSourceLabel.includes('clôture'));
    assert.equal(res.assets.find((a) => a.symbol === 'WTI')?.category, 'MATIERE_PREMIERE');

    const callsAfterFirst = calls;
    await adapter.fetchAssets();
    assert.equal(calls, callsAfterFirst, 'deuxième appel servi par le cache');

    // Expiration forcée + panne réseau => dernière copie valide marquée périmée
    (adapter as unknown as { cache: null }).cache = null;
    fail = true;
    const degraded = await adapter.fetchAssets();
    assert.equal(degraded.status, 'CACHED');
    assert.ok(degraded.assets.every((a) => a.isStale && a.freshnessStatus === 'CACHED'));

    const empty = new FredMarketAdapter(fetchImpl, 2000);
    const none = await empty.fetchAssets();
    assert.equal(none.status, 'ERROR');
    assert.equal(none.assets.length, 0, 'jamais de cotation inventée');
  } finally {
    if (prev === undefined) delete process.env.FRED_ENABLED;
    else process.env.FRED_ENABLED = prev;
  }
});

test('FredMarketAdapter désactivable (FRED_ENABLED=false)', async () => {
  const prev = process.env.FRED_ENABLED;
  process.env.FRED_ENABLED = 'false';
  try {
    const res = await new FredMarketAdapter().fetchAssets();
    assert.equal(res.status, 'DISABLED');
  } finally {
    if (prev === undefined) delete process.env.FRED_ENABLED;
    else process.env.FRED_ENABLED = prev;
  }
});
