import assert from 'node:assert/strict';
import test from 'node:test';
import { DemoMarketProvider } from '../src/server/providers/market/demoMarketProvider.ts';
import { LiveMarketProvider } from '../src/server/providers/market/liveMarketProvider.ts';

test('DemoMarketProvider fournit les couvertures séparées Global, BRVM, NGX et JSE en mode démo', async () => {
  const provider = new DemoMarketProvider();
  const coverages = provider.getExchangeCoverages();

  assert.equal(coverages.length, 4);
  assert.deepEqual(
    coverages.map((c) => c.exchangeOrScope),
    ['GLOBAL', 'BRVM', 'NGX', 'JSE']
  );
  for (const cov of coverages) {
    assert.equal(cov.isDemo, true);
    assert.equal(cov.coverageStatus, 'demo');
    assert.equal(cov.connected, false);
    assert.ok(cov.supportedSymbolsCount > 0);
  }

  const africa = await provider.getAfricanMarkets();
  assert.equal(africa.isDemo, true);
  assert.equal(africa.exchanges.length, 3);
  assert.ok(africa.exchanges.some((ex) => ex.code === 'BRVM'));
  assert.ok(africa.exchanges.some((ex) => ex.code === 'NGX'));
  assert.ok(africa.exchanges.some((ex) => ex.code === 'JSE'));
});

test('LiveMarketProvider marque BRVM, NGX et JSE comme non connectés et ne fabrique pas de cotes africaines', async () => {
  const prevKey = process.env.MARKET_DATA_API_KEY;
  process.env.MARKET_DATA_API_KEY = 'demo-test-key';
  try {
    const provider = new LiveMarketProvider();
    const coverages = provider.getExchangeCoverages();

    const globalCov = coverages.find((c) => c.exchangeOrScope === 'GLOBAL');
    assert.ok(globalCov);
    assert.equal(globalCov.coverageStatus, 'partial_live');
    assert.equal(globalCov.connected, true);

    for (const code of ['BRVM', 'NGX', 'JSE'] as const) {
      const cov = coverages.find((c) => c.exchangeOrScope === code);
      assert.ok(cov, `Couverture manquante pour ${code}`);
      assert.equal(cov.connected, false);
      assert.equal(cov.coverageStatus, 'unconnected');
      assert.equal(cov.supportedSymbolsCount, 0);
    }

    await assert.rejects(
      () => provider.getAfricanMarkets(),
      /Aucune bourse africaine temps réel n’est connectée/
    );
  } finally {
    if (prevKey === undefined) delete process.env.MARKET_DATA_API_KEY;
    else process.env.MARKET_DATA_API_KEY = prevKey;
  }
});

import { GlobalMarketAdapter } from '../src/server/providers/market/globalAdapter.ts';

test('LiveMarketProvider échoue explicitement sans clé MARKET_DATA_API_KEY', async () => {
  const prevKey = process.env.MARKET_DATA_API_KEY;
  delete process.env.MARKET_DATA_API_KEY;
  try {
    const provider = new LiveMarketProvider();
    assert.equal(provider.getStatus().configured, false);
    await assert.rejects(
      () => provider.getGlobalOverview(),
      (err: Error & { code?: string }) =>
        err.code === 'PROVIDER_NOT_CONFIGURED' && /MARKET_DATA_API_KEY/.test(err.message)
    );
  } finally {
    if (prevKey !== undefined) process.env.MARKET_DATA_API_KEY = prevKey;
  }
});

test('GlobalMarketAdapter récupère TIME_SERIES_DAILY multi-jours, expose limitations et masque apikey en erreur', async () => {
  const { MarketQuotaGuard } = await import('../src/server/providers/market/marketQuotaGuard.ts');
  const origFetch = globalThis.fetch;
  const quotaGuard = new MarketQuotaGuard();
  const adapter = new GlobalMarketAdapter(quotaGuard);
  let calls = 0;

  try {
    globalThis.fetch = async (input) => {
      calls += 1;
      const urlStr = String(input);
      assert.match(urlStr, /function=TIME_SERIES_DAILY/);
      return new Response(
        JSON.stringify({
          'Time Series (Daily)': {
            '2026-12-02': {
              '2. high': '590.0',
              '3. low': '582.0',
              '4. close': '586.0',
              '5. volume': '32000000',
            },
            '2026-12-03': {
              '2. high': '594.0',
              '3. low': '585.0',
              '4. close': '592.0',
              '5. volume': '34000000',
            },
            '2026-12-04': {
              '2. high': '599.0',
              '3. low': '591.0',
              '4. close': '598.4',
              '5. volume': '35000000',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const assets = await adapter.fetchLiveAssets('av_secret_key_xyz', 60);
    assert.equal(assets.length, 3); // SPY, QQQ, DIA
    assert.equal(calls, 3);
    assert.equal(assets[0].isDemo, false);
    assert.equal(assets[0].category, 'ETF');
    assert.equal(assets[0].history.length, 3);
    assert.equal(assets[0].history[2].date, '2026-12-04');

    // Cache TTL actif : pas de nouvel appel réseau
    await adapter.fetchLiveAssets('av_secret_key_xyz', 60);
    assert.equal(calls, 3);

    const cov = adapter.getCoverage('demo');
    assert.ok(Array.isArray(cov.limitations) && cov.limitations.length > 0);

    // Rédaction de apikey en cas d'erreur réseau
    adapter.clearCache();
    quotaGuard.reset();
    globalThis.fetch = async () => {
      throw new Error('Request failed: https://www.alphavantage.co/query?apikey=av_secret_key_xyz');
    };
    await assert.rejects(
      () => adapter.fetchLiveAssets('av_secret_key_xyz', 60),
      (err: Error) => !err.message.includes('av_secret_key_xyz')
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
