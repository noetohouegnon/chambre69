-- Schéma relationnel PostgreSQL / Supabase complet pour Greens
-- Les migrations versionnées sont définies dans src/server/services/storage/migrations/.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  market_provider_mode TEXT NOT NULL DEFAULT 'demo',
  news_provider_mode TEXT NOT NULL DEFAULT 'demo',
  cache_ttl_seconds INTEGER NOT NULL DEFAULT 60,
  default_horizon TEXT NOT NULL DEFAULT 'moyen_terme',
  default_region_filter TEXT NOT NULL DEFAULT 'ALL',
  enable_claude_comparison BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_credentials (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  passcode_hash TEXT NOT NULL,
  admin_username TEXT,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  password_updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS auth_session_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  session_version INTEGER NOT NULL DEFAULT 1,
  revoked_before_epoch BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires
  ON revoked_tokens (expires_at);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_start_ms BIGINT NOT NULL,
  hit_count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_window
  ON rate_limit_buckets (window_start_ms);

CREATE TABLE IF NOT EXISTS historical_analyses (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  symbol TEXT NOT NULL,
  asset_name TEXT NOT NULL,
  region TEXT NOT NULL,
  horizon TEXT NOT NULL,
  focus TEXT NOT NULL,
  custom_question TEXT,
  reference_price NUMERIC NOT NULL,
  currency TEXT NOT NULL,
  is_demo_price BOOLEAN NOT NULL,
  news_data_mode TEXT NOT NULL,
  is_demo_analysis BOOLEAN NOT NULL,
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_historical_analyses_symbol_created
  ON historical_analyses (symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS virtual_portfolio_accounts (
  id INTEGER PRIMARY KEY,
  portfolio_mode TEXT NOT NULL DEFAULT 'demo' UNIQUE,
  initial_cash_usd NUMERIC(14, 2) NOT NULL DEFAULT 10000.00,
  cash_usd NUMERIC(14, 2) NOT NULL DEFAULT 10000.00 CHECK (cash_usd >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reset_baseline_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS virtual_portfolio_positions (
  portfolio_mode TEXT NOT NULL DEFAULT 'demo',
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  exchange TEXT NOT NULL,
  currency TEXT NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  average_cost_native NUMERIC(18, 4) NOT NULL,
  average_cost_usd NUMERIC(18, 4) NOT NULL,
  PRIMARY KEY (portfolio_mode, symbol)
);

CREATE TABLE IF NOT EXISTS virtual_portfolio_transactions (
  id TEXT PRIMARY KEY,
  portfolio_mode TEXT NOT NULL DEFAULT 'demo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  execution_type TEXT NOT NULL DEFAULT 'SIMULATION_VIRTUELLE',
  side TEXT NOT NULL CHECK (side IN ('ACHAT', 'VENTE')),
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL,
  execution_price_native NUMERIC(18, 4) NOT NULL,
  price_source_mode TEXT NOT NULL DEFAULT 'demo',
  fx_rate_used NUMERIC(18, 8) NOT NULL,
  is_demo_fx_rate BOOLEAN NOT NULL DEFAULT TRUE,
  execution_price_usd NUMERIC(18, 4) NOT NULL,
  total_usd NUMERIC(14, 2) NOT NULL,
  note TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_virtual_portfolio_transactions_mode_created
  ON virtual_portfolio_transactions (portfolio_mode, created_at DESC);
