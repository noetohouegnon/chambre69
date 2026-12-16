-- Migration 003 : Isolation stricte des portefeuilles virtuels Démo vs Live (non destructive)
-- Préserve toutes les lignes existantes en les rattachant au mode 'demo'.

ALTER TABLE virtual_portfolio_accounts DROP CONSTRAINT IF EXISTS virtual_portfolio_accounts_id_check;
ALTER TABLE virtual_portfolio_accounts ADD COLUMN IF NOT EXISTS portfolio_mode TEXT NOT NULL DEFAULT 'demo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_virtual_portfolio_accounts_mode' AND connamespace = current_schema()::regnamespace
  ) THEN
    ALTER TABLE virtual_portfolio_accounts ADD CONSTRAINT uq_virtual_portfolio_accounts_mode UNIQUE (portfolio_mode);
  END IF;
END $$;

ALTER TABLE virtual_portfolio_positions ADD COLUMN IF NOT EXISTS portfolio_mode TEXT NOT NULL DEFAULT 'demo';
ALTER TABLE virtual_portfolio_positions DROP CONSTRAINT IF EXISTS virtual_portfolio_positions_pkey;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'virtual_portfolio_positions_pkey' AND connamespace = current_schema()::regnamespace
  ) THEN
    ALTER TABLE virtual_portfolio_positions ADD PRIMARY KEY (portfolio_mode, symbol);
  END IF;
END $$;

ALTER TABLE virtual_portfolio_transactions ADD COLUMN IF NOT EXISTS portfolio_mode TEXT NOT NULL DEFAULT 'demo';
CREATE INDEX IF NOT EXISTS idx_virtual_portfolio_transactions_mode_created
  ON virtual_portfolio_transactions (portfolio_mode, created_at DESC);

INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at)
VALUES (2, 'live', 10000.00, 10000.00, NOW())
ON CONFLICT (portfolio_mode) DO NOTHING;
