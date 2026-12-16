import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcilePortfolioCashAndLedger } from '../src/server/services/storage/appStore.ts';
import { PostgresPersistenceAdapter } from '../src/server/services/storage/postgresAdapter.ts';
import { assertSafeTestDatabaseUrl } from '../src/server/services/storage/testDbGuard.ts';

const TEST_DB = process.env.TEST_DATABASE_URL?.trim();

test(
  'PostgreSQL réel : 250 ordres virtuels, journal complet, réinitialisation et réconciliation exacte',
  { skip: TEST_DB ? false : 'TEST_DATABASE_URL absent : test PostgreSQL réel ignoré.' },
  async () => {
    const ctx = assertSafeTestDatabaseUrl(TEST_DB);
    const adapter = new PostgresPersistenceAdapter(ctx.url, { schemaName: ctx.schemaName });
    try {
      await adapter.init();
      await adapter.resetPortfolioAtomic(10000, 'live');
      for (let i = 0; i < 250; i++) {
        const side = i % 2 === 0 ? 'ACHAT' : 'VENTE';
        const r = await adapter.executePortfolioOrderAtomic(
          {
            txId: `tx-rec-${i}`,
            timestamp: new Date(Date.now() - 5000 + i).toISOString(),
            side,
            symbol: 'SP500',
            name: 'S&P 500',
            region: 'GLOBAL',
            exchange: 'NYSE',
            currency: 'USD',
            quantity: 0.01,
            executionPriceNative: 6893.46,
            priceSourceMode: 'live',
            fxRateUsed: 1,
            isDemoFxRate: false,
            executionPriceUsd: 6893.46,
            totalOrderUsd: 68.93,
            note: 'Transaction simulée (test)',
          },
          'live'
        );
        assert.equal(r.ok, true, r.ok ? '' : r.error);
      }
      const raw = await adapter.getRawPortfolio('live');
      assert.equal(raw.transactions.length, 250, 'journal complet (plus de limite à 200)');
      assert.equal(raw.cashUsd, 10000 - 125 * 68.93 + 125 * 68.93);
      const rec = reconcilePortfolioCashAndLedger(raw.initialCashUsd, raw.cashUsd, raw.transactions, raw.resetBaselineAt);
      assert.equal(rec.reconciled, true, `écart ${rec.deltaUsd}`);

      await new Promise((r) => setTimeout(r, 20));
      const afterReset = await adapter.resetPortfolioAtomic(10000, 'live');
      assert.ok(afterReset.resetBaselineAt, 'date de réinitialisation persistée');
      assert.equal(afterReset.transactions.length, 250, 'historique conservé');
      const rec2 = reconcilePortfolioCashAndLedger(
        afterReset.initialCashUsd,
        afterReset.cashUsd,
        afterReset.transactions,
        afterReset.resetBaselineAt
      );
      assert.equal(rec2.reconciled, true, `écart après réinitialisation ${rec2.deltaUsd}`);
    } finally {
      await adapter.dropIsolatedSchema().catch(() => {});
      await adapter.close();
    }
  }
);
