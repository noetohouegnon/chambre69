-- Migration 004 : Comparaisons manuelles TradingView Desktop vs GREENS
CREATE TABLE IF NOT EXISTS tradingview_comparisons (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  symbol TEXT NOT NULL,
  exchange TEXT NOT NULL,
  currency TEXT NOT NULL,
  price_type TEXT NOT NULL,
  session_date TEXT NOT NULL,
  tradingview_price NUMERIC(18, 6) NOT NULL,
  tradingview_observed_at TEXT NOT NULL,
  tradingview_status TEXT NOT NULL,
  greens_price NUMERIC(18, 6) NOT NULL,
  greens_provider TEXT NOT NULL,
  greens_timestamp TEXT NOT NULL,
  greens_freshness_status TEXT NOT NULL,
  greens_currency TEXT NOT NULL,
  absolute_diff NUMERIC(18, 6) NOT NULL,
  relative_diff_percent NUMERIC(18, 6),
  comparable BOOLEAN NOT NULL,
  comparability_level TEXT NOT NULL,
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tradingview_comparisons_symbol_created
  ON tradingview_comparisons (symbol, created_at DESC);

REVOKE ALL ON TABLE tradingview_comparisons FROM PUBLIC;
ALTER TABLE tradingview_comparisons ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r_name TEXT;
BEGIN
  FOREACH r_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE tradingview_comparisons FROM %I', r_name);
      EXECUTE format('DROP POLICY IF EXISTS deny_tradingview_comparisons_%s ON tradingview_comparisons', r_name);
      EXECUTE format(
        'CREATE POLICY deny_tradingview_comparisons_%s ON tradingview_comparisons FOR ALL TO %I USING (false) WITH CHECK (false)',
        r_name, r_name
      );
    END IF;
  END LOOP;
END $$;
