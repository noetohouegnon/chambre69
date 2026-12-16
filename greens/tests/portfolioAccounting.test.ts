import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { MarketAsset } from '../src/shared/types.ts';
import { DemoMarketProvider } from '../src/server/providers/market/demoMarketProvider.ts';
import { currencyConverter } from '../src/server/services/fx/currencyConverter.ts';
import { AppStore, INITIAL_VIRTUAL_CASH_USD } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';

test('AppStore initialise le portefeuille virtuel à 10 000 USD, marque les opérations simulées et interdit la substitution démo en mode live', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-pf-'));
  try {
    const store = new AppStore(new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json')));
    const assets = await new DemoMarketProvider().getAllAssets();
    const initial = await store.getPortfolioState(assets, 'demo');

    assert.equal(INITIAL_VIRTUAL_CASH_USD, 10000);
    assert.equal(initial.initialCashUsd, 10000);
    assert.equal(initial.cashUsd, 10000);
    assert.equal(initial.totalEquityUsd, 10000);
    assert.equal(initial.isSimulationOnly, true);

    const snts = assets.find((a) => a.symbol === 'SNTS.BRVM');
    assert.ok(snts);

    // En mode réel, un actif démo ne doit jamais être accepté silencieusement
    const liveReject = await store.executeVirtualOrder(snts, 'ACHAT', 5, 'live');
    assert.ok('error' in liveReject);

    // 1er achat en mode démo : 20 unités SNTS.BRVM en XOF converties en USD
    const buy1 = await store.executeVirtualOrder(snts, 'ACHAT', 20, 'demo');
    assert.ok(!('error' in buy1));

    const fx = await currencyConverter.convertToUsd(snts.price, snts.currency);
    const expectedCostUsd = Number((fx.amountUsd * 20).toFixed(2));
    const afterBuy = await store.getPortfolioState(assets, 'demo');

    assert.equal(afterBuy.cashUsd, Number((10000 - expectedCostUsd).toFixed(2)));
    assert.equal(afterBuy.positions.length, 1);
    assert.equal(afterBuy.positions[0].quantity, 20);
    assert.equal(afterBuy.positions[0].currency, 'XOF');
    assert.equal(afterBuy.positions[0].valuationStatus, 'ok');
    assert.equal(afterBuy.positions[0].isDemoFxRate, true);
    assert.equal(afterBuy.transactions[0].isSimulated, true);
    assert.equal(afterBuy.transactions[0].executionType, 'SIMULATION_VIRTUELLE');
    assert.equal(afterBuy.transactions[0].executionPriceNative, snts.price);

    // Bascule en mode live : le portefeuille live est strictement isolé du portefeuille démo (solde intact, 0 position)
    const livePortfolio = await store.getPortfolioState([], 'live');
    assert.equal(livePortfolio.marketValuationMode, 'live');
    assert.equal(livePortfolio.cashUsd, 10000);
    assert.equal(livePortfolio.positions.length, 0);
    assert.equal(livePortfolio.reconciled, true);
    assert.equal(livePortfolio.reconciliationDeltaUsd, 0);

    // En mode démo sans prix de marché disponible pour SNTS.BRVM -> unavailable_price (jamais averageCostNative!)
    const demoUnavailable = await store.getPortfolioState([], 'demo');
    assert.equal(demoUnavailable.hasUnavailablePositions, true);
    assert.equal(demoUnavailable.positions[0].valuationStatus, 'unavailable_price');
    assert.equal(demoUnavailable.positions[0].currentPriceNative, null);
    assert.equal(demoUnavailable.positions[0].marketValueUsd, null);

    // Achat sur le portefeuille live isolé puis disparition temporaire du cours live -> unavailable_live sans altérer demo
    const spyLive: MarketAsset = {
      symbol: 'SPY',
      name: 'SPDR S&P 500 ETF',
      region: 'GLOBAL',
      exchange: 'NYSE Arca',
      category: 'ETF',
      currency: 'USD',
      price: 500,
      change: 1,
      changePercent: 0.2,
      dayHigh: 502,
      dayLow: 498,
      volumeLabel: '10M',
      isDemo: false,
      dataSourceLabel: 'Alpha Vantage Live',
      lastUpdated: '2026-12-04T00:00:00.000Z',
      history: [{ date: '2026-12-04', value: 500 }],
    };
    const liveBuy = await store.executeVirtualOrder(spyLive, 'ACHAT', 4, 'live');
    assert.ok(!('error' in liveBuy));
    const liveAfterBuy = await store.getPortfolioState([spyLive], 'live');
    assert.equal(liveAfterBuy.cashUsd, 8000);
    assert.equal(liveAfterBuy.reconciled, true);

    const liveUnavailable = await store.getPortfolioState([], 'live');
    assert.equal(liveUnavailable.hasUnavailablePositions, true);
    assert.equal(liveUnavailable.positions[0].valuationStatus, 'unavailable_live');
    assert.equal(liveUnavailable.positions[0].currentPriceNative, null);
    assert.equal(liveUnavailable.positions[0].marketValueUsd, null);

    // Rejet vente supérieure aux unités détenues
    const overSell = await store.executeVirtualOrder(snts, 'VENTE', 25, 'demo');
    assert.ok('error' in overSell);

    // Vente partielle (5 unités) sur démo
    const sell = await store.executeVirtualOrder(snts, 'VENTE', 5, 'demo');
    assert.ok(!('error' in sell));
    const afterSell = await store.getPortfolioState(assets, 'demo');
    assert.equal(afterSell.positions[0].quantity, 15);
    assert.equal(afterSell.transactions.length, 2);
    assert.equal(afterSell.reconciled, true);

    // Le portefeuille live reste intact (8000 USD) malgré les opérations démo
    const liveStillIsolated = await store.getPortfolioState([spyLive], 'live');
    assert.equal(liveStillIsolated.cashUsd, 8000);

    // Rejet achat dépassant le cash disponible
    const excessiveBuy = await store.executeVirtualOrder(snts, 'ACHAT', 50000, 'demo');
    assert.ok('error' in excessiveBuy);

    // Réinitialisation complète démo à 10 000 USD sans toucher au compte live
    await store.resetPortfolio(false, assets, 'demo');
    const resetState = await store.getPortfolioState(assets, 'demo');
    assert.equal(resetState.cashUsd, 10000);
    assert.equal(resetState.positions.length, 0);
    const liveAfterDemoReset = await store.getPortfolioState([spyLive], 'live');
    assert.equal(liveAfterDemoReset.cashUsd, 8000);
    assert.equal(liveAfterDemoReset.positions.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
