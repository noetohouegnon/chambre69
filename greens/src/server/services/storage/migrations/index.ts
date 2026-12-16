import crypto from 'crypto';

export interface SqlMigration {
  version: string;
  description: string;
  checksum: string;
  /** Sommes de contrôle d'anciennes versions équivalentes déjà appliquées (correctifs non destructifs). */
  acceptedLegacyChecksums?: string[];
  sql: string;
}

const SQL_001_INITIAL_SCHEMA = `-- Migration 001 : Schéma initial Greens PostgreSQL / Supabase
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
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  id INTEGER PRIMARY KEY CHECK (id = 1),
  initial_cash_usd NUMERIC(14, 2) NOT NULL DEFAULT 10000.00,
  cash_usd NUMERIC(14, 2) NOT NULL DEFAULT 10000.00 CHECK (cash_usd >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS virtual_portfolio_positions (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  exchange TEXT NOT NULL,
  currency TEXT NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  average_cost_native NUMERIC(18, 4) NOT NULL,
  average_cost_usd NUMERIC(18, 4) NOT NULL
);

CREATE TABLE IF NOT EXISTS virtual_portfolio_transactions (
  id TEXT PRIMARY KEY,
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

ALTER TABLE virtual_portfolio_transactions ADD COLUMN IF NOT EXISTS price_source_mode TEXT NOT NULL DEFAULT 'demo';
ALTER TABLE virtual_portfolio_transactions ADD COLUMN IF NOT EXISTS is_demo_fx_rate BOOLEAN NOT NULL DEFAULT TRUE;`;

const SQL_002_RLS_AND_PERMISSIONS = `-- Migration 002 : RLS et révocation des droits publics / PostgREST
REVOKE ALL ON TABLE schema_migrations FROM PUBLIC;
REVOKE ALL ON TABLE app_settings FROM PUBLIC;
REVOKE ALL ON TABLE auth_credentials FROM PUBLIC;
REVOKE ALL ON TABLE auth_session_state FROM PUBLIC;
REVOKE ALL ON TABLE revoked_tokens FROM PUBLIC;
REVOKE ALL ON TABLE rate_limit_buckets FROM PUBLIC;
REVOKE ALL ON TABLE historical_analyses FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_accounts FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_positions FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_transactions FROM PUBLIC;

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE revoked_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE historical_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_transactions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r_name TEXT;
  t_name TEXT;
  tbls TEXT[] := ARRAY[
    'schema_migrations',
    'app_settings',
    'auth_credentials',
    'auth_session_state',
    'revoked_tokens',
    'rate_limit_buckets',
    'historical_analyses',
    'virtual_portfolio_accounts',
    'virtual_portfolio_positions',
    'virtual_portfolio_transactions'
  ];
BEGIN
  FOREACH r_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r_name) THEN
      FOREACH t_name IN ARRAY tbls LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', t_name, r_name);
        EXECUTE format('DROP POLICY IF EXISTS deny_%s_%s ON %I', t_name, r_name, t_name);
        EXECUTE format(
          'CREATE POLICY deny_%s_%s ON %I FOR ALL TO %I USING (false) WITH CHECK (false)',
          t_name, r_name, t_name, r_name
        );
      END LOOP;
    END IF;
  END LOOP;
END $$;`;

const SQL_003_PORTFOLIO_MODE = `-- Migration 003 : Isolation des portefeuilles virtuels demo vs live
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
ON CONFLICT (portfolio_mode) DO NOTHING;`;

const SQL_004_TRADINGVIEW_COMPARISONS = `-- Migration 004 : Comparaisons manuelles TradingView Desktop vs GREENS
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
END $$;`;

const SQL_005_ADMIN_USERNAME = `-- Migration 005 : Compte administrateur identifiant + mot de passe (Argon2id)
ALTER TABLE auth_credentials ADD COLUMN IF NOT EXISTS admin_username TEXT;
ALTER TABLE auth_credentials ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ;`;

const SQL_006_PORTFOLIO_RESET_BASELINE = `-- Migration 006 : Date de réinitialisation du portefeuille virtuel (réconciliation exacte du journal)
ALTER TABLE virtual_portfolio_accounts ADD COLUMN IF NOT EXISTS reset_baseline_at TIMESTAMPTZ;`;

function computeChecksum(sql: string): string {
  return crypto.createHash('sha256').update(sql.trim(), 'utf-8').digest('hex').slice(0, 16);
}

export const POSTGRES_MIGRATIONS: SqlMigration[] = [
  {
    version: '001_initial_schema',
    description: 'Schéma initial Greens PostgreSQL / Supabase',
    checksum: computeChecksum(SQL_001_INITIAL_SCHEMA),
    sql: SQL_001_INITIAL_SCHEMA,
  },
  {
    version: '002_rls_and_permissions',
    description: 'Activation RLS et révocation des droits anon/authenticated/PUBLIC',
    checksum: computeChecksum(SQL_002_RLS_AND_PERMISSIONS),
    sql: SQL_002_RLS_AND_PERMISSIONS,
  },
  {
    version: '003_portfolio_mode_and_eval_columns',
    description: 'Isolation non destructive des portefeuilles virtuels demo et live',
    checksum: computeChecksum(SQL_003_PORTFOLIO_MODE),
    // Version initiale : vérification de contrainte non limitée au schéma courant (corrigée).
    acceptedLegacyChecksums: ['e58f5178190d416b'],
    sql: SQL_003_PORTFOLIO_MODE,
  },
  {
    version: '004_tradingview_comparisons',
    description: 'Table protégée RLS pour comparaisons manuelles TradingView vs GREENS',
    checksum: computeChecksum(SQL_004_TRADINGVIEW_COMPARISONS),
    sql: SQL_004_TRADINGVIEW_COMPARISONS,
  },
  {
    version: '005_admin_username',
    description: 'Identifiant administrateur et date de changement du mot de passe',
    checksum: computeChecksum(SQL_005_ADMIN_USERNAME),
    sql: SQL_005_ADMIN_USERNAME,
  },
  {
    version: '006_portfolio_reset_baseline',
    description: 'Date de réinitialisation du portefeuille pour une réconciliation exacte',
    checksum: computeChecksum(SQL_006_PORTFOLIO_RESET_BASELINE),
    sql: SQL_006_PORTFOLIO_RESET_BASELINE,
  },
];
