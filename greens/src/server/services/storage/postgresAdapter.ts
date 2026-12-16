import fs from 'fs';
import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import type {
  AnalysisFocus,
  AnalysisHorizon,
  AppSettings,
  DataSourceMode,
  ForecastEvaluation,
  HistoricalAnalysisRecord,
  MarketRegion,
  PortfolioTransaction,
  TradingViewComparisonRecord,
} from '../../../shared/types.ts';
import { redactSensitiveText } from '../../utils/redact.ts';
import { POSTGRES_MIGRATIONS } from './migrations/index.ts';
import {
  buildDefaultPersistedStore,
  PersistenceError,
  toCents,
  fromCents,
  type AtomicPortfolioOrderInput,
  type PersistedAuthState,
  type PersistedStore,
  type PersistenceAdapter,
  type RawPortfolioPosition,
  type RawPortfolioSnapshot,
  type StorageDiagnosticInfo,
} from './persistenceAdapter.ts';

export interface PgQueryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>>;
}

export interface PgPoolClientLike extends PgQueryable {
  release(): void;
}

export interface PgPoolLike extends PgQueryable {
  connect(): Promise<PgPoolClientLike>;
  end(): Promise<void>;
}

export type PostgresSslOption =
  | false
  | undefined
  | {
      rejectUnauthorized: boolean;
      ca?: string;
    };

export function resolvePostgresSslConfig(databaseUrl: string): PostgresSslOption {
  const trimmed = databaseUrl.trim();
  const isProduction = process.env.NODE_ENV === 'production';
  const allowInsecureDevOnly =
    !isProduction && process.env.ALLOW_INSECURE_PG_SSL === 'true';
  const envSslMode = process.env.PGSSLMODE?.trim().toLowerCase();
  let urlSslMode: string | undefined;
  let hostname = '';

  try {
    const parsed = new URL(trimmed);
    urlSslMode = parsed.searchParams.get('sslmode')?.trim().toLowerCase();
    hostname = parsed.hostname.toLowerCase();
  } catch {
    const match = trimmed.match(/sslmode=([a-z0-9_-]+)/i);
    urlSslMode = match?.[1]?.toLowerCase();
  }

  const isLocalHost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  const effectiveMode = urlSslMode || envSslMode;

  if (effectiveMode === 'disable') {
    if (isProduction && !isLocalHost) {
      throw new PersistenceError(
        `Configuration TLS PostgreSQL refusée en production : sslmode=disable est interdit pour la base distante « ${hostname || 'hôte inconnu'} ».`
      );
    }
    if (!isLocalHost && !allowInsecureDevOnly) {
      throw new PersistenceError(
        `Configuration TLS PostgreSQL refusée : sslmode=disable est interdit pour la base distante « ${hostname || 'hôte inconnu'} » hors opt-in explicite de développement (ALLOW_INSECURE_PG_SSL=true).`
      );
    }
    return false;
  }

  if (effectiveMode === 'no-verify') {
    if (isProduction) {
      throw new PersistenceError(
        `Configuration TLS PostgreSQL refusée en production : sslmode=no-verify désactive la vérification du certificat pour « ${hostname || 'hôte inconnu'} ».`
      );
    }
    if (!isLocalHost && !allowInsecureDevOnly) {
      throw new PersistenceError(
        `Configuration TLS PostgreSQL refusée : sslmode=no-verify est interdit hors opt-in explicite de développement (ALLOW_INSECURE_PG_SSL=true).`
      );
    }
    return { rejectUnauthorized: false };
  }

  if (effectiveMode === 'allow' || effectiveMode === 'prefer') {
    if (isProduction && !isLocalHost) {
      throw new PersistenceError(
        `Configuration TLS PostgreSQL refusée en production : sslmode=${effectiveMode} autorise une connexion non chiffrée vers « ${hostname || 'hôte inconnu'} ». Utilisez require, verify-ca ou verify-full.`
      );
    }
  }

  const caInline = process.env.PGSSLROOTCERT_PEM?.trim();
  const caFile = process.env.PGSSLROOTCERT?.trim();
  let ca: string | undefined;
  if (caInline && caInline.length > 0) {
    ca = caInline.replace(/\\n/g, '\n');
  } else if (caFile && fs.existsSync(caFile)) {
    ca = fs.readFileSync(caFile, 'utf-8');
  }

  const requiresSsl =
    effectiveMode === 'require' ||
    effectiveMode === 'verify-ca' ||
    effectiveMode === 'verify-full' ||
    hostname.includes('supabase.co') ||
    hostname.includes('supabase.com') ||
    hostname.includes('neon.tech') ||
    hostname.includes('amazonaws.com') ||
    hostname.includes('render.com') ||
    hostname.includes('railway.app') ||
    hostname.includes('fly.dev') ||
    (isProduction && !isLocalHost);

  if (!requiresSsl) {
    if (!isLocalHost && (effectiveMode === 'allow' || effectiveMode === 'prefer')) {
      return {
        rejectUnauthorized: !allowInsecureDevOnly,
        ...(ca ? { ca } : {}),
      };
    }
    return undefined;
  }

  return {
    rejectUnauthorized: isProduction ? true : !allowInsecureDevOnly,
    ...(ca ? { ca } : {}),
  };
}

export function buildPoolConnectionOptions(databaseUrl: string): {
  connectionString: string;
  ssl: PostgresSslOption;
} {
  const trimmed = databaseUrl.trim();
  const ssl = resolvePostgresSslConfig(trimmed);

  try {
    const parsed = new URL(trimmed);
    // Supprimer les paramètres ssl* de la chaîne afin d'éviter que pg-connection-string
    // n'écrase l'objet `ssl` validé ci-dessus.
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('sslcert');
    parsed.searchParams.delete('sslkey');
    parsed.searchParams.delete('sslrootcert');
    return {
      connectionString: parsed.toString(),
      ssl,
    };
  } catch {
    return {
      connectionString: trimmed.replace(/([?&])ssl(mode|cert|key|rootcert)=[^&]*/gi, '$1').replace(/[?&]$/, ''),
      ssl,
    };
  }
}

const DEFAULT_RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

export interface PostgresAdapterOptions {
  customPool?: PgPoolLike;
  schemaName?: string;
}

function isPgPoolLike(value: unknown): value is PgPoolLike {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'query' in value &&
      'connect' in value &&
      'end' in value
  );
}

const PROTECTED_SYSTEM_SCHEMAS = new Set([
  'public',
  'auth',
  'storage',
  'extensions',
  'realtime',
  'vault',
  'pg_catalog',
  'information_schema',
]);

const ISOLATED_TEST_SCHEMA_REGEX = /^mm_test_[a-z0-9_]{2,55}$/;

export function assertValidIsolatedTestSchemaName(schemaName: string): string {
  const cleanSchema = schemaName.trim();
  if (
    !cleanSchema ||
    PROTECTED_SYSTEM_SCHEMAS.has(cleanSchema.toLowerCase()) ||
    !ISOLATED_TEST_SCHEMA_REGEX.test(cleanSchema)
  ) {
    throw new PersistenceError(
      `Nom de schéma isolé refusé : « ${cleanSchema || '(vide)'} ». Seuls les schémas de test préfixés par « mm_test_ » (alphanumériques minuscules/underscore) sont autorisés.`
    );
  }
  return cleanSchema;
}

export class PostgresPersistenceAdapter implements PersistenceAdapter {
  private readonly pool: PgPoolLike;
  private readonly databaseUrlConfigured: boolean;
  private readonly sslConfig: PostgresSslOption;
  private readonly sanitizedConnectionString?: string;
  private readonly schemaName?: string;
  private connected = false;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private lastVerifiedAt?: string;
  private lastLatencyMs?: number;
  private lastError?: string;
  private lastRateLimitCleanupMs = 0;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(databaseUrl: string, customPoolOrOptions?: PgPoolLike | PostgresAdapterOptions) {
    const trimmed = databaseUrl.trim();
    const opts: PostgresAdapterOptions = isPgPoolLike(customPoolOrOptions)
      ? { customPool: customPoolOrOptions }
      : (customPoolOrOptions ?? {});

    if (!trimmed && !opts.customPool) {
      throw new PersistenceError('DATABASE_URL vide : connexion PostgreSQL impossible.');
    }

    if (opts.schemaName !== undefined) {
      this.schemaName = assertValidIsolatedTestSchemaName(opts.schemaName);
    }

    this.databaseUrlConfigured = Boolean(trimmed || opts.customPool);
    const connOpts = trimmed ? buildPoolConnectionOptions(trimmed) : undefined;
    this.sslConfig = connOpts?.ssl;
    this.sanitizedConnectionString = connOpts?.connectionString;

    this.pool =
      opts.customPool ??
      (new Pool({
        connectionString: connOpts?.connectionString ?? trimmed,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 8_000,
        ssl: this.sslConfig,
      }) as unknown as PgPoolLike);
  }

  getSslConfigSummary(): PostgresSslOption {
    return this.sslConfig;
  }

  getConnectionStringForPool(): string | undefined {
    return this.sanitizedConnectionString;
  }

  getSchemaName(): string | undefined {
    return this.schemaName;
  }

  async dropIsolatedSchema(): Promise<void> {
    if (!this.schemaName) {
      throw new PersistenceError(
        'Suppression refusée : aucun schéma de test isolé n’est actif sur cet adaptateur.'
      );
    }
    const validatedSchema = assertValidIsolatedTestSchemaName(this.schemaName);
    await this.pool.query(`DROP SCHEMA IF EXISTS "${validatedSchema}" CASCADE`);
    this.initialized = false;
  }

  private async queryScoped<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>> {
    if (!this.schemaName) {
      return this.pool.query<R>(text, values);
    }
    return this.withTransaction((client) => client.query<R>(text, values));
  }

  private async withTransaction<T>(fn: (client: PgPoolClientLike) => Promise<T>): Promise<T> {
    let client: PgPoolClientLike;
    try {
      client = await this.pool.connect();
    } catch (err) {
      this.connected = false;
      const msg = redactSensitiveText(
        err instanceof Error ? err.message : 'Connexion PostgreSQL refusée'
      );
      this.lastError = msg;
      throw new PersistenceError(`Impossible d’obtenir une connexion PostgreSQL : ${msg}`, err);
    }

    try {
      await client.query('BEGIN');
      if (this.schemaName) {
        await client.query(`SET LOCAL search_path TO "${this.schemaName}"`);
      }
      const result = await fn(client);
      await client.query('COMMIT');
      this.connected = true;
      this.lastError = undefined;
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      const msg = redactSensitiveText(
        err instanceof Error ? err.message : 'Échec transactionnel PostgreSQL'
      );
      this.lastError = msg;
      if (err instanceof PersistenceError) throw err;
      throw new PersistenceError(`Échec de transaction PostgreSQL : ${msg}`, err);
    } finally {
      client.release();
    }
  }

  async verifyConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      await this.pool.query('SELECT 1 AS ok');
      const latencyMs = Date.now() - start;
      this.connected = true;
      this.lastVerifiedAt = new Date().toISOString();
      this.lastLatencyMs = latencyMs;
      this.lastError = undefined;
      return { ok: true, latencyMs };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = redactSensitiveText(
        err instanceof Error ? err.message : 'Échec du ping PostgreSQL'
      );
      this.connected = false;
      this.lastVerifiedAt = new Date().toISOString();
      this.lastLatencyMs = latencyMs;
      this.lastError = msg;
      return { ok: false, latencyMs, error: msg };
    }
  }

  async init(): Promise<void> {
    if (this.initialized && this.connected) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const ping = await this.verifyConnection();
        if (!ping.ok) {
          throw new PersistenceError(
            `Vérification DATABASE_URL échouée : ${ping.error ?? 'PostgreSQL injoignable.'}`
          );
        }

        const defaults = buildDefaultPersistedStore();
        if (this.schemaName) {
          await this.pool.query(`CREATE SCHEMA IF NOT EXISTS "${this.schemaName}"`);
        }

        await this.withTransaction(async (client) => {
          await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
              version TEXT PRIMARY KEY,
              description TEXT NOT NULL,
              checksum TEXT NOT NULL,
              applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
          `);

          const appliedRes = await client.query<{ version: string; checksum: string }>(
            `SELECT version, checksum FROM schema_migrations`
          );
          const appliedMap = new Map(appliedRes.rows.map((r) => [r.version, r.checksum]));

          for (const migration of POSTGRES_MIGRATIONS) {
            const existingChecksum = appliedMap.get(migration.version);
            if (existingChecksum) {
              if (
                existingChecksum !== migration.checksum &&
                !migration.acceptedLegacyChecksums?.includes(existingChecksum)
              ) {
                throw new PersistenceError(
                  `Incohérence de migration SQL détectée pour « ${migration.version} » (checksum différent).`
                );
              }
              continue;
            }
            await client.query(migration.sql);
            await client.query(
              `INSERT INTO schema_migrations (version, description, checksum)
               VALUES ($1, $2, $3)
               ON CONFLICT (version) DO NOTHING`,
              [migration.version, migration.description, migration.checksum]
            );
          }

          await client.query(
            `INSERT INTO auth_session_state (id, session_version, revoked_before_epoch)
             VALUES (1, 1, 0)
             ON CONFLICT (id) DO NOTHING`
          );
          await client.query(
            `INSERT INTO app_settings (
              id, market_provider_mode, news_provider_mode, cache_ttl_seconds,
              default_horizon, default_region_filter, enable_claude_comparison
            ) VALUES (1, $1, $2, $3, $4, $5, $6)
            ON CONFLICT (id) DO NOTHING`,
            [
              defaults.settings.marketProviderMode,
              defaults.settings.newsProviderMode,
              defaults.settings.cacheTtlSeconds,
              defaults.settings.defaultHorizon,
              defaults.settings.defaultRegionFilter,
              false,
            ]
          );
          await client.query(
            `INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at)
             VALUES (1, 'demo', $1, $2, $3)
             ON CONFLICT (portfolio_mode) DO NOTHING`,
            [
              defaults.portfolio.initialCashUsd,
              defaults.portfolio.cashUsd,
              defaults.portfolio.updatedAt,
            ]
          );
          await client.query(
            `INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at)
             VALUES (2, 'live', $1, $2, $3)
             ON CONFLICT (portfolio_mode) DO NOTHING`,
            [
              defaults.portfolio.initialCashUsd,
              defaults.portfolio.cashUsd,
              defaults.portfolio.updatedAt,
            ]
          );
        });

        if (!this.cleanupTimer) {
          this.cleanupTimer = setInterval(() => {
            this.cleanupExpiredRateLimits().catch(() => {});
          }, RATE_LIMIT_CLEANUP_INTERVAL_MS);
          this.cleanupTimer.unref();
        }
        this.initialized = true;
      })().finally(() => {
        this.initPromise = null;
      });
    }
    return this.initPromise;
  }

  private mapTransactions(
    rows: Array<{
      id: string;
      created_at: Date | string;
      is_simulated: boolean;
      execution_type: 'SIMULATION_VIRTUELLE';
      side: 'ACHAT' | 'VENTE';
      symbol: string;
      name: string;
      currency: string;
      quantity: string | number;
      execution_price_native: string | number;
      price_source_mode?: DataSourceMode;
      fx_rate_used: string | number;
      is_demo_fx_rate?: boolean;
      execution_price_usd: string | number;
      total_usd: string | number;
      note: string;
    }>
  ): PortfolioTransaction[] {
    return rows.map((row) => ({
      id: row.id,
      timestamp:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      isSimulated: true,
      executionType: 'SIMULATION_VIRTUELLE',
      side: row.side,
      symbol: row.symbol,
      name: row.name,
      currency: row.currency,
      quantity: Number(row.quantity),
      executionPriceNative: Number(row.execution_price_native),
      priceSourceMode:
        row.price_source_mode === 'live' || row.price_source_mode === 'demo'
          ? row.price_source_mode
          : row.note.includes('cours réel')
            ? 'live'
            : 'demo',
      fxRateUsed: Number(row.fx_rate_used),
      isDemoFxRate:
        typeof row.is_demo_fx_rate === 'boolean'
          ? row.is_demo_fx_rate
          : !row.note.includes('FX temps réel'),
      executionPriceUsd: Number(row.execution_price_usd),
      totalUsd: Number(row.total_usd),
      note: row.note,
    }));
  }

  private async readPortfolioWithClient(
    client: PgQueryable,
    mode: DataSourceMode = 'demo'
  ): Promise<RawPortfolioSnapshot> {
    const accountRes = await client.query<{
      initial_cash_usd: string | number;
      cash_usd: string | number;
      updated_at: Date | string;
      reset_baseline_at?: Date | string | null;
    }>(
      `SELECT initial_cash_usd, cash_usd, updated_at, reset_baseline_at
       FROM virtual_portfolio_accounts
       WHERE portfolio_mode = $1`,
      [mode]
    );

    const positionsRes = await client.query<{
      symbol: string;
      name: string;
      region: MarketRegion;
      exchange: string;
      currency: string;
      quantity: string | number;
      average_cost_native: string | number;
      average_cost_usd: string | number;
    }>(
      `SELECT symbol, name, region, exchange, currency, quantity,
              average_cost_native, average_cost_usd
       FROM virtual_portfolio_positions
       WHERE portfolio_mode = $1
       ORDER BY symbol ASC`,
      [mode]
    );

    const txRes = await client.query<{
      id: string;
      created_at: Date | string;
      is_simulated: boolean;
      execution_type: 'SIMULATION_VIRTUELLE';
      side: 'ACHAT' | 'VENTE';
      symbol: string;
      name: string;
      currency: string;
      quantity: string | number;
      execution_price_native: string | number;
      price_source_mode?: DataSourceMode;
      fx_rate_used: string | number;
      is_demo_fx_rate?: boolean;
      execution_price_usd: string | number;
      total_usd: string | number;
      note: string;
    }>(
      `SELECT id, created_at, is_simulated, execution_type, side, symbol, name,
              currency, quantity, execution_price_native, price_source_mode, fx_rate_used,
              is_demo_fx_rate, execution_price_usd, total_usd, note
       FROM virtual_portfolio_transactions
       WHERE portfolio_mode = $1
       ORDER BY created_at DESC`,
      [mode]
    );

    const accountRow = accountRes.rows[0];
    const positions: RawPortfolioPosition[] = positionsRes.rows.map((row) => ({
      symbol: row.symbol,
      name: row.name,
      region: row.region,
      exchange: row.exchange,
      currency: row.currency,
      quantity: Number(row.quantity),
      averageCostNative: Number(row.average_cost_native),
      averageCostUsd: Number(row.average_cost_usd),
    }));

    return {
      portfolioMode: mode,
      initialCashUsd: accountRow ? Number(accountRow.initial_cash_usd) : 10000,
      cashUsd: accountRow ? Number(accountRow.cash_usd) : 10000,
      positions,
      transactions: this.mapTransactions(txRes.rows),
      ...(accountRow?.reset_baseline_at
        ? {
            resetBaselineAt:
              accountRow.reset_baseline_at instanceof Date
                ? accountRow.reset_baseline_at.toISOString()
                : String(accountRow.reset_baseline_at),
          }
        : {}),
      updatedAt: accountRow?.updated_at
        ? accountRow.updated_at instanceof Date
          ? accountRow.updated_at.toISOString()
          : String(accountRow.updated_at)
        : new Date().toISOString(),
    };
  }

  async getSettings(): Promise<AppSettings> {
    await this.init();
    const defaults = buildDefaultPersistedStore().settings;
    const res = await this.queryScoped<{
      market_provider_mode: DataSourceMode;
      news_provider_mode: DataSourceMode;
      cache_ttl_seconds: number;
      default_horizon: AnalysisHorizon;
      default_region_filter: MarketRegion | 'ALL';
    }>(`SELECT market_provider_mode, news_provider_mode, cache_ttl_seconds,
               default_horizon, default_region_filter
        FROM app_settings WHERE id = 1`);

    const row = res.rows[0];
    if (!row) return defaults;
    return {
      marketProviderMode: row.market_provider_mode,
      newsProviderMode: row.news_provider_mode,
      cacheTtlSeconds: Number(row.cache_ttl_seconds),
      defaultHorizon: row.default_horizon,
      defaultRegionFilter: row.default_region_filter,
      enableGeminiAnalysis: true,
    };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    await this.init();
    return this.withTransaction(async (client) => {
      const currentRes = await client.query<{
        market_provider_mode: DataSourceMode;
        news_provider_mode: DataSourceMode;
        cache_ttl_seconds: number;
        default_horizon: AnalysisHorizon;
        default_region_filter: MarketRegion | 'ALL';
      }>(`SELECT market_provider_mode, news_provider_mode, cache_ttl_seconds,
                 default_horizon, default_region_filter
          FROM app_settings WHERE id = 1 FOR UPDATE`);

      const cur = currentRes.rows[0];
      const defaults = buildDefaultPersistedStore().settings;
      const merged: AppSettings = {
        marketProviderMode: patch.marketProviderMode ?? cur?.market_provider_mode ?? defaults.marketProviderMode,
        newsProviderMode: patch.newsProviderMode ?? cur?.news_provider_mode ?? defaults.newsProviderMode,
        cacheTtlSeconds:
          patch.cacheTtlSeconds ??
          (cur ? Number(cur.cache_ttl_seconds) : defaults.cacheTtlSeconds),
        defaultHorizon: patch.defaultHorizon ?? cur?.default_horizon ?? defaults.defaultHorizon,
        defaultRegionFilter:
          patch.defaultRegionFilter ?? cur?.default_region_filter ?? defaults.defaultRegionFilter,
        enableGeminiAnalysis: patch.enableGeminiAnalysis ?? defaults.enableGeminiAnalysis,
      };

      await client.query(
        `INSERT INTO app_settings (
          id, market_provider_mode, news_provider_mode, cache_ttl_seconds,
          default_horizon, default_region_filter, enable_claude_comparison, updated_at
        ) VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
        ON CONFLICT (id) DO UPDATE SET
          market_provider_mode = EXCLUDED.market_provider_mode,
          news_provider_mode = EXCLUDED.news_provider_mode,
          cache_ttl_seconds = EXCLUDED.cache_ttl_seconds,
          default_horizon = EXCLUDED.default_horizon,
          default_region_filter = EXCLUDED.default_region_filter,
          enable_claude_comparison = EXCLUDED.enable_claude_comparison,
          updated_at = NOW()`,
        [
          merged.marketProviderMode,
          merged.newsProviderMode,
          merged.cacheTtlSeconds,
          merged.defaultHorizon,
          merged.defaultRegionFilter,
          false,
        ]
      );

      return merged;
    });
  }

  async getAuthState(): Promise<PersistedAuthState> {
    await this.init();
    return this.withTransaction(async (client) => {
      const authRes = await client.query<{
        passcode_hash: string;
        admin_username: string | null;
        claimed_at: Date | string;
      }>(`SELECT passcode_hash, admin_username, claimed_at FROM auth_credentials WHERE id = 1`);

      const sessionRes = await client.query<{
        session_version: number;
        revoked_before_epoch: string | number;
      }>(`SELECT session_version, revoked_before_epoch FROM auth_session_state WHERE id = 1`);

      await client.query(`DELETE FROM revoked_tokens WHERE expires_at <= NOW()`);

      const revokedRes = await client.query<{
        jti: string;
        expires_at: Date | string;
      }>(`SELECT jti, expires_at FROM revoked_tokens WHERE expires_at > NOW()`);

      const authRow = authRes.rows[0];
      const sessionRow = sessionRes.rows[0];
      return {
        claimedPasscodeHash: authRow?.passcode_hash,
        ...(authRow?.admin_username ? { adminUsername: authRow.admin_username } : {}),
        claimedAt: authRow?.claimed_at
          ? authRow.claimed_at instanceof Date
            ? authRow.claimed_at.toISOString()
            : String(authRow.claimed_at)
          : undefined,
        sessionVersion: sessionRow ? Number(sessionRow.session_version) : 1,
        revokedBeforeEpoch: sessionRow ? Number(sessionRow.revoked_before_epoch) : 0,
        revokedTokens: revokedRes.rows.map((r) => ({
          jti: r.jti,
          expiresAt:
            r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
        })),
      };
    });
  }

  async listAnalyses(): Promise<HistoricalAnalysisRecord[]> {
    await this.init();
    const res = await this.queryScoped<{
      payload: HistoricalAnalysisRecord | string;
    }>(`SELECT payload FROM historical_analyses ORDER BY created_at DESC LIMIT 5000`);
    return res.rows.map((row) =>
      typeof row.payload === 'string'
        ? (JSON.parse(row.payload) as HistoricalAnalysisRecord)
        : row.payload
    );
  }

  async getAnalysisById(id: string): Promise<HistoricalAnalysisRecord | undefined> {
    await this.init();
    const res = await this.queryScoped<{
      payload: HistoricalAnalysisRecord | string;
    }>(`SELECT payload FROM historical_analyses WHERE id = $1`, [id]);
    const row = res.rows[0];
    if (!row) return undefined;
    return typeof row.payload === 'string'
      ? (JSON.parse(row.payload) as HistoricalAnalysisRecord)
      : row.payload;
  }

  async insertAnalysis(record: HistoricalAnalysisRecord): Promise<HistoricalAnalysisRecord> {
    await this.init();
    await this.queryScoped(
      `INSERT INTO historical_analyses (
        id, created_at, symbol, asset_name, region, horizon, focus,
        custom_question, reference_price, currency, is_demo_price,
        news_data_mode, is_demo_analysis, payload
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
      ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`,
      [
        record.id,
        record.createdAt,
        record.symbol,
        record.assetName,
        record.region,
        record.horizon as AnalysisHorizon,
        record.focus as AnalysisFocus,
        record.customQuestion ?? null,
        record.referencePrice,
        record.currency,
        record.isDemoPrice,
        record.newsDataMode,
        record.isDemoAnalysis,
        JSON.stringify(record),
      ]
    );
    return record;
  }

  async updateAnalysisEvaluation(
    id: string,
    evaluation: ForecastEvaluation
  ): Promise<HistoricalAnalysisRecord | null> {
    await this.init();
    return this.withTransaction(async (client) => {
      const res = await client.query<{
        payload: HistoricalAnalysisRecord | string;
      }>(`SELECT payload FROM historical_analyses WHERE id = $1 FOR UPDATE`, [id]);

      const row = res.rows[0];
      if (!row) return null;
      const existing =
        typeof row.payload === 'string'
          ? (JSON.parse(row.payload) as HistoricalAnalysisRecord)
          : row.payload;
      const updated: HistoricalAnalysisRecord = {
        ...existing,
        forecastEvaluation: evaluation,
      };
      await client.query(
        `UPDATE historical_analyses SET payload = $1::jsonb WHERE id = $2`,
        [JSON.stringify(updated), id]
      );
      return updated;
    });
  }

  async deleteAnalysis(id: string): Promise<boolean> {
    await this.init();
    const res = await this.queryScoped(`DELETE FROM historical_analyses WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async listTradingViewComparisons(): Promise<TradingViewComparisonRecord[]> {
    await this.init();
    const res = await this.queryScoped<{
      payload: TradingViewComparisonRecord | string;
    }>(`SELECT payload FROM tradingview_comparisons ORDER BY created_at DESC LIMIT 5000`);
    return res.rows.map((row) =>
      typeof row.payload === 'string'
        ? (JSON.parse(row.payload) as TradingViewComparisonRecord)
        : row.payload
    );
  }

  async insertTradingViewComparison(
    record: TradingViewComparisonRecord
  ): Promise<TradingViewComparisonRecord> {
    await this.init();
    await this.queryScoped(
      `INSERT INTO tradingview_comparisons (
        id, created_at, symbol, exchange, currency, price_type, session_date,
        tradingview_price, tradingview_observed_at, tradingview_status,
        greens_price, greens_provider, greens_timestamp, greens_freshness_status,
        greens_currency, absolute_diff, relative_diff_percent, comparable,
        comparability_level, payload
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20::jsonb)
      ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`,
      [
        record.id,
        record.createdAt,
        record.symbol,
        record.exchange,
        record.currency,
        record.priceType,
        record.sessionDate,
        record.tradingViewPrice,
        record.tradingViewObservedAt,
        record.tradingViewStatus,
        record.greensPrice,
        record.greensProvider,
        record.greensTimestamp,
        record.greensFreshnessStatus,
        record.greensCurrency,
        record.absoluteDiff,
        record.relativeDiffPercent,
        record.comparable,
        record.comparabilityLevel,
        JSON.stringify(record),
      ]
    );
    return record;
  }

  async deleteTradingViewComparison(id: string): Promise<boolean> {
    await this.init();
    const res = await this.queryScoped(`DELETE FROM tradingview_comparisons WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async getRawPortfolio(mode: DataSourceMode = 'demo'): Promise<RawPortfolioSnapshot> {
    await this.init();
    return this.withTransaction(async (client) => this.readPortfolioWithClient(client, mode));
  }

  async executePortfolioOrderAtomic(
    order: AtomicPortfolioOrderInput,
    mode: DataSourceMode = 'demo'
  ): Promise<{ ok: true; portfolio: RawPortfolioSnapshot } | { ok: false; error: string }> {
    await this.init();

    let domainRejection: string | null = null;
    try {
      const snapshot = await this.withTransaction(async (client) => {
        const accountId = mode === 'live' ? 2 : 1;
        await client.query(
          `INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at)
           VALUES ($1, $2, 10000.00, 10000.00, NOW())
           ON CONFLICT (portfolio_mode) DO NOTHING`,
          [accountId, mode]
        );

        const accountRes = await client.query<{
          initial_cash_usd: string | number;
          cash_usd: string | number;
        }>(
          `SELECT initial_cash_usd, cash_usd
           FROM virtual_portfolio_accounts
           WHERE portfolio_mode = $1
           FOR UPDATE`,
          [mode]
        );
        const currentCashUsd = Number(accountRes.rows[0]?.cash_usd ?? 0);
        const currentCashCents = toCents(currentCashUsd);
        const totalOrderCents = toCents(order.totalOrderUsd);
        const exactOrderUsd = fromCents(totalOrderCents);

        const posRes = await client.query<{
          symbol: string;
          name: string;
          region: MarketRegion;
          exchange: string;
          currency: string;
          quantity: string | number;
          average_cost_native: string | number;
          average_cost_usd: string | number;
        }>(
          `SELECT symbol, name, region, exchange, currency, quantity,
                  average_cost_native, average_cost_usd
           FROM virtual_portfolio_positions
           WHERE portfolio_mode = $1 AND UPPER(symbol) = UPPER($2)
           FOR UPDATE`,
          [mode, order.symbol]
        );
        const existingPos = posRes.rows[0];

        if (order.side === 'ACHAT') {
          if (totalOrderCents > currentCashCents) {
            domainRejection = `Solde virtuel insuffisant : coût estimé ${exactOrderUsd.toFixed(2)} USD pour ${fromCents(currentCashCents).toFixed(2)} USD disponibles.`;
            throw new Error(domainRejection);
          }

          const debitRes = await client.query<{ cash_usd: string | number }>(
            `UPDATE virtual_portfolio_accounts
             SET cash_usd = ROUND((cash_usd - $1)::numeric, 2),
                 updated_at = $2
             WHERE portfolio_mode = $3 AND cash_usd >= $1
             RETURNING cash_usd`,
            [exactOrderUsd, order.timestamp, mode]
          );
          if ((debitRes.rowCount ?? debitRes.rows.length) === 0) {
            domainRejection = `Solde virtuel insuffisant lors de la validation atomique de l’ordre (${exactOrderUsd.toFixed(2)} USD requis).`;
            throw new Error(domainRejection);
          }

          if (existingPos) {
            const prevQty = Number(existingPos.quantity);
            const prevAvgUsd = Number(existingPos.average_cost_usd);
            const prevAvgNative = Number(existingPos.average_cost_native);
            const newQty = Number((prevQty + order.quantity).toFixed(4));
            const newAvgUsd = Number(
              ((prevQty * prevAvgUsd + order.quantity * order.executionPriceUsd) / newQty).toFixed(
                4
              )
            );
            const newAvgNative = Number(
              (
                (prevQty * prevAvgNative + order.quantity * order.executionPriceNative) /
                newQty
              ).toFixed(4)
            );
            await client.query(
              `UPDATE virtual_portfolio_positions
               SET quantity = $1,
                   average_cost_native = $2,
                   average_cost_usd = $3
               WHERE portfolio_mode = $4 AND symbol = $5`,
              [newQty, newAvgNative, newAvgUsd, mode, existingPos.symbol]
            );
          } else {
            await client.query(
              `INSERT INTO virtual_portfolio_positions (
                portfolio_mode, symbol, name, region, exchange, currency, quantity,
                average_cost_native, average_cost_usd
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [
                mode,
                order.symbol,
                order.name,
                order.region,
                order.exchange,
                order.currency,
                order.quantity,
                Number(order.executionPriceNative.toFixed(4)),
                Number(order.executionPriceUsd.toFixed(4)),
              ]
            );
          }
        } else {
          if (!existingPos) {
            domainRejection = `Aucune position virtuelle détenue sur ${order.symbol}.`;
            throw new Error(domainRejection);
          }
          const prevQty = Number(existingPos.quantity);
          if (order.quantity > prevQty) {
            domainRejection = `Quantité insuffisante : vous détenez ${prevQty} unités virtuelles de ${order.symbol}.`;
            throw new Error(domainRejection);
          }

          await client.query(
            `UPDATE virtual_portfolio_accounts
             SET cash_usd = ROUND((cash_usd + $1)::numeric, 2),
                 updated_at = $2
             WHERE portfolio_mode = $3`,
            [exactOrderUsd, order.timestamp, mode]
          );

          const remaining = Number((prevQty - order.quantity).toFixed(4));
          if (remaining <= 0) {
            await client.query(
              `DELETE FROM virtual_portfolio_positions WHERE portfolio_mode = $1 AND symbol = $2`,
              [mode, existingPos.symbol]
            );
          } else {
            await client.query(
              `UPDATE virtual_portfolio_positions
               SET quantity = $1
               WHERE portfolio_mode = $2 AND symbol = $3`,
              [remaining, mode, existingPos.symbol]
            );
          }
        }

        await client.query(
          `INSERT INTO virtual_portfolio_transactions (
            id, portfolio_mode, created_at, is_simulated, execution_type, side, symbol, name,
            currency, quantity, execution_price_native, price_source_mode,
            fx_rate_used, is_demo_fx_rate, execution_price_usd, total_usd, note
          ) VALUES ($1, $2, $3, TRUE, 'SIMULATION_VIRTUELLE', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            order.txId,
            mode,
            order.timestamp,
            order.side,
            order.symbol,
            order.name,
            order.currency,
            order.quantity,
            Number(order.executionPriceNative.toFixed(4)),
            order.priceSourceMode,
            order.fxRateUsed,
            order.isDemoFxRate,
            Number(order.executionPriceUsd.toFixed(4)),
            exactOrderUsd,
            order.note,
          ]
        );

        return this.readPortfolioWithClient(client, mode);
      });

      return { ok: true, portfolio: snapshot };
    } catch (err) {
      if (domainRejection) {
        return { ok: false, error: domainRejection };
      }
      throw err;
    }
  }

  async resetPortfolioAtomic(
    initialCashUsd: number,
    mode: DataSourceMode = 'demo'
  ): Promise<RawPortfolioSnapshot> {
    await this.init();
    const now = new Date().toISOString();
    const accountId = mode === 'live' ? 2 : 1;
    return this.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at, reset_baseline_at)
         VALUES ($1, $2, $3, $3, $4, $4)
         ON CONFLICT (portfolio_mode) DO UPDATE SET
           initial_cash_usd = EXCLUDED.initial_cash_usd,
           cash_usd = EXCLUDED.cash_usd,
           updated_at = EXCLUDED.updated_at,
           reset_baseline_at = EXCLUDED.reset_baseline_at`,
        [accountId, mode, initialCashUsd, now]
      );
      await client.query(`DELETE FROM virtual_portfolio_positions WHERE portfolio_mode = $1`, [mode]);
      return this.readPortfolioWithClient(client, mode);
    });
  }

  async load(createDefault: () => PersistedStore): Promise<PersistedStore> {
    await this.init();
    const defaults = createDefault();
    const [settings, auth, analyses, tradingViewComparisons, demoPortfolio, livePortfolio] =
      await Promise.all([
        this.getSettings(),
        this.getAuthState(),
        this.listAnalyses(),
        this.listTradingViewComparisons(),
        this.getRawPortfolio('demo'),
        this.getRawPortfolio('live'),
      ]);

    return {
      settings: settings ?? defaults.settings,
      auth: auth ?? defaults.auth,
      analyses: analyses ?? defaults.analyses,
      tradingViewComparisons: tradingViewComparisons ?? defaults.tradingViewComparisons ?? [],
      portfolio: demoPortfolio ?? defaults.portfolio,
      portfolios: {
        demo: demoPortfolio ?? defaults.portfolio,
        live: livePortfolio ?? defaults.portfolios!.live,
      },
    };
  }

  async save(state: PersistedStore): Promise<void> {
    await this.init();
    await this.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO app_settings (
          id, market_provider_mode, news_provider_mode, cache_ttl_seconds,
          default_horizon, default_region_filter, enable_claude_comparison, updated_at
        ) VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
        ON CONFLICT (id) DO UPDATE SET
          market_provider_mode = EXCLUDED.market_provider_mode,
          news_provider_mode = EXCLUDED.news_provider_mode,
          cache_ttl_seconds = EXCLUDED.cache_ttl_seconds,
          default_horizon = EXCLUDED.default_horizon,
          default_region_filter = EXCLUDED.default_region_filter,
          enable_claude_comparison = EXCLUDED.enable_claude_comparison,
          updated_at = NOW()`,
        [
          state.settings.marketProviderMode,
          state.settings.newsProviderMode,
          state.settings.cacheTtlSeconds,
          state.settings.defaultHorizon,
          state.settings.defaultRegionFilter,
          false,
        ]
      );

      await client.query(
        `INSERT INTO auth_session_state (id, session_version, revoked_before_epoch, updated_at)
         VALUES (1, $1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET
           session_version = EXCLUDED.session_version,
           revoked_before_epoch = EXCLUDED.revoked_before_epoch,
           updated_at = NOW()`,
        [state.auth.sessionVersion, state.auth.revokedBeforeEpoch]
      );

      for (const tok of state.auth.revokedTokens) {
        await client.query(
          `INSERT INTO revoked_tokens (jti, expires_at)
           VALUES ($1, $2)
           ON CONFLICT (jti) DO NOTHING`,
          [tok.jti, tok.expiresAt]
        );
      }
      await client.query(`DELETE FROM revoked_tokens WHERE expires_at <= NOW()`);

      for (const rec of state.analyses) {
        await client.query(
          `INSERT INTO historical_analyses (
            id, created_at, symbol, asset_name, region, horizon, focus,
            custom_question, reference_price, currency, is_demo_price,
            news_data_mode, is_demo_analysis, payload
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
          ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`,
          [
            rec.id,
            rec.createdAt,
            rec.symbol,
            rec.assetName,
            rec.region,
            rec.horizon as AnalysisHorizon,
            rec.focus as AnalysisFocus,
            rec.customQuestion ?? null,
            rec.referencePrice,
            rec.currency,
            rec.isDemoPrice,
            rec.newsDataMode,
            rec.isDemoAnalysis,
            JSON.stringify(rec),
          ]
        );
      }

      for (const cmp of state.tradingViewComparisons ?? []) {
        await client.query(
          `INSERT INTO tradingview_comparisons (
            id, created_at, symbol, exchange, currency, price_type, session_date,
            tradingview_price, tradingview_observed_at, tradingview_status,
            greens_price, greens_provider, greens_timestamp, greens_freshness_status,
            greens_currency, absolute_diff, relative_diff_percent, comparable,
            comparability_level, payload
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20::jsonb)
          ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`,
          [
            cmp.id,
            cmp.createdAt,
            cmp.symbol,
            cmp.exchange,
            cmp.currency,
            cmp.priceType,
            cmp.sessionDate,
            cmp.tradingViewPrice,
            cmp.tradingViewObservedAt,
            cmp.tradingViewStatus,
            cmp.greensPrice,
            cmp.greensProvider,
            cmp.greensTimestamp,
            cmp.greensFreshnessStatus,
            cmp.greensCurrency,
            cmp.absoluteDiff,
            cmp.relativeDiffPercent,
            cmp.comparable,
            cmp.comparabilityLevel,
            JSON.stringify(cmp),
          ]
        );
      }

      const demoPf = state.portfolios?.demo ?? state.portfolio;
      const livePf = state.portfolios?.live;
      const entries: Array<{ mode: DataSourceMode; id: number; pf: RawPortfolioSnapshot }> = [
        { mode: 'demo', id: 1, pf: demoPf },
        ...(livePf ? [{ mode: 'live' as const, id: 2, pf: livePf }] : []),
      ];

      for (const entry of entries) {
        await client.query(
          `INSERT INTO virtual_portfolio_accounts (id, portfolio_mode, initial_cash_usd, cash_usd, updated_at, reset_baseline_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (portfolio_mode) DO UPDATE SET
             initial_cash_usd = EXCLUDED.initial_cash_usd,
             cash_usd = EXCLUDED.cash_usd,
             updated_at = EXCLUDED.updated_at,
             reset_baseline_at = EXCLUDED.reset_baseline_at`,
          [entry.id, entry.mode, entry.pf.initialCashUsd, entry.pf.cashUsd, entry.pf.updatedAt, entry.pf.resetBaselineAt ?? null]
        );

        await client.query(`DELETE FROM virtual_portfolio_positions WHERE portfolio_mode = $1`, [
          entry.mode,
        ]);
        for (const pos of entry.pf.positions) {
          await client.query(
            `INSERT INTO virtual_portfolio_positions (
              portfolio_mode, symbol, name, region, exchange, currency, quantity,
              average_cost_native, average_cost_usd
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              entry.mode,
              pos.symbol,
              pos.name,
              pos.region,
              pos.exchange,
              pos.currency,
              pos.quantity,
              pos.averageCostNative,
              pos.averageCostUsd,
            ]
          );
        }

        for (const tx of entry.pf.transactions) {
          await client.query(
            `INSERT INTO virtual_portfolio_transactions (
              id, portfolio_mode, created_at, is_simulated, execution_type, side, symbol, name,
              currency, quantity, execution_price_native, price_source_mode,
              fx_rate_used, is_demo_fx_rate, execution_price_usd, total_usd, note
            ) VALUES ($1, $2, $3, TRUE, 'SIMULATION_VIRTUELLE', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            ON CONFLICT (id) DO NOTHING`,
            [
              tx.id,
              entry.mode,
              tx.timestamp,
              tx.side,
              tx.symbol,
              tx.name,
              tx.currency,
              tx.quantity,
              tx.executionPriceNative,
              tx.priceSourceMode,
              tx.fxRateUsed,
              tx.isDemoFxRate,
              tx.executionPriceUsd,
              tx.totalUsd,
              tx.note,
            ]
          );
        }
      }
    });
  }

  async claimAdminCredentialIfUnset(username: string, hash: string, claimedAt: string): Promise<boolean> {
    await this.init();
    return this.withTransaction(async (client) => {
      const res = await client.query<{ id: number }>(
        `INSERT INTO auth_credentials (id, passcode_hash, admin_username, claimed_at, password_updated_at)
         VALUES (1, $1, $2, $3, $3)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [hash, username, claimedAt]
      );
      return (res.rowCount ?? res.rows.length) === 1;
    });
  }

  async updateAdminPasswordHash(expectedHash: string, newHash: string, username: string): Promise<boolean> {
    await this.init();
    return this.withTransaction(async (client) => {
      const res = await client.query<{ id: number }>(
        `UPDATE auth_credentials
            SET passcode_hash = $1, admin_username = $2, password_updated_at = NOW()
          WHERE id = 1 AND passcode_hash = $3
          RETURNING id`,
        [newHash, username, expectedHash]
      );
      return (res.rowCount ?? res.rows.length) === 1;
    });
  }

  async revokeToken(jti: string, expiresAtIso: string): Promise<void> {
    await this.init();
    await this.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO revoked_tokens (jti, expires_at)
         VALUES ($1, $2)
         ON CONFLICT (jti) DO NOTHING`,
        [jti, expiresAtIso]
      );
      await client.query(`DELETE FROM revoked_tokens WHERE expires_at <= NOW()`);
    });
  }

  async revokeAllSessions(_newVersion: number, revokedBeforeEpoch: number): Promise<number> {
    await this.init();
    return this.withTransaction(async (client) => {
      const res = await client.query<{ session_version: number }>(
        `INSERT INTO auth_session_state (id, session_version, revoked_before_epoch, updated_at)
         VALUES (1, 2, $1, NOW())
         ON CONFLICT (id) DO UPDATE SET
           session_version = auth_session_state.session_version + 1,
           revoked_before_epoch = GREATEST(auth_session_state.revoked_before_epoch, EXCLUDED.revoked_before_epoch),
           updated_at = NOW()
         RETURNING session_version`,
        [revokedBeforeEpoch]
      );
      return Number(res.rows[0]?.session_version ?? 2);
    });
  }

  async cleanupExpiredRateLimits(maxAgeMs = DEFAULT_RATE_LIMIT_RETENTION_MS): Promise<number> {
    await this.init();
    const nowMs = Date.now();
    const res = await this.queryScoped(
      `DELETE FROM rate_limit_buckets WHERE ($1 - window_start_ms) >= $2`,
      [nowMs, maxAgeMs]
    );
    this.lastRateLimitCleanupMs = nowMs;
    return res.rowCount ?? 0;
  }

  async consumeRateLimit(
    bucketKey: string,
    windowSeconds: number,
    maxRequests: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    await this.init();
    const nowMs = Date.now();
    const windowMs = windowSeconds * 1000;

    if (nowMs - this.lastRateLimitCleanupMs >= RATE_LIMIT_CLEANUP_INTERVAL_MS) {
      this.cleanupExpiredRateLimits(Math.max(windowMs * 4, DEFAULT_RATE_LIMIT_RETENTION_MS)).catch(
        () => {}
      );
    }

    return this.withTransaction(async (client) => {
      const res = await client.query<{
        window_start_ms: string | number;
        hit_count: number;
      }>(
        `INSERT INTO rate_limit_buckets (bucket_key, window_start_ms, hit_count)
         VALUES ($1, $2, 1)
         ON CONFLICT (bucket_key) DO UPDATE SET
           window_start_ms = CASE
             WHEN ($2 - rate_limit_buckets.window_start_ms) >= $3 THEN $2
             ELSE rate_limit_buckets.window_start_ms
           END,
           hit_count = CASE
             WHEN ($2 - rate_limit_buckets.window_start_ms) >= $3 THEN 1
             ELSE rate_limit_buckets.hit_count + 1
           END
         RETURNING window_start_ms, hit_count`,
        [bucketKey, nowMs, windowMs]
      );

      const row = res.rows[0];
      const count = Number(row?.hit_count ?? 1);
      const allowed = count <= maxRequests;
      const remaining = Math.max(0, maxRequests - count);
      return { allowed, remaining };
    });
  }

  getInfo(): StorageDiagnosticInfo {
    return {
      backend: 'postgresql_supabase',
      isDevOnly: false,
      configured: this.databaseUrlConfigured,
      connected: this.connected,
      locationLabel: this.connected
        ? `PostgreSQL / Supabase connecté (${this.lastLatencyMs ?? 0} ms)`
        : 'PostgreSQL / Supabase (connexion non vérifiée ou en erreur)',
      lastVerifiedAt: this.lastVerifiedAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
    };
  }

  async close(): Promise<void> {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    await this.pool.end();
    this.connected = false;
  }
}
