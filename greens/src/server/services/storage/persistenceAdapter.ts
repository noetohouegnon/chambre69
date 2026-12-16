import fs from 'fs';
import path from 'path';
import type {
  AppSettings,
  DataSourceMode,
  ForecastEvaluation,
  HistoricalAnalysisRecord,
  MarketAsset,
  PortfolioTransaction,
  TradingViewComparisonRecord,
} from '../../../shared/types.ts';
import { redactSensitiveText } from '../../utils/redact.ts';

export interface RawPortfolioPosition {
  symbol: string;
  name: string;
  region: MarketAsset['region'];
  exchange: string;
  currency: string;
  quantity: number;
  averageCostNative: number;
  averageCostUsd: number;
}

export interface RawPortfolioSnapshot {
  portfolioMode?: DataSourceMode;
  initialCashUsd: number;
  cashUsd: number;
  positions: RawPortfolioPosition[];
  transactions: PortfolioTransaction[];
  updatedAt: string;
  resetBaselineAt?: string;
}

export interface AtomicPortfolioOrderInput {
  txId: string;
  timestamp: string;
  side: 'ACHAT' | 'VENTE';
  symbol: string;
  name: string;
  region: MarketAsset['region'];
  exchange: string;
  currency: string;
  quantity: number;
  executionPriceNative: number;
  priceSourceMode: DataSourceMode;
  fxRateUsed: number;
  isDemoFxRate: boolean;
  executionPriceUsd: number;
  totalOrderUsd: number;
  note: string;
}

export interface RevokedTokenEntry {
  jti: string;
  expiresAt: string;
}

export interface PersistedAuthState {
  /** Hash Argon2id du mot de passe administrateur (ou ancien hash scrypt). */
  claimedPasscodeHash?: string;
  /** Identifiant administrateur (absent pour un ancien code opérateur). */
  adminUsername?: string;
  claimedAt?: string;
  passwordUpdatedAt?: string;
  sessionVersion: number;
  revokedBeforeEpoch: number;
  revokedTokens: RevokedTokenEntry[];
}

export interface PersistedStore {
  settings: AppSettings;
  auth: PersistedAuthState;
  analyses: HistoricalAnalysisRecord[];
  tradingViewComparisons?: TradingViewComparisonRecord[];
  portfolio: RawPortfolioSnapshot;
  portfolios?: {
    demo: RawPortfolioSnapshot;
    live: RawPortfolioSnapshot;
  };
}

export interface StorageDiagnosticInfo {
  backend: 'local_json_dev' | 'postgresql_supabase';
  isDevOnly: boolean;
  configured: boolean;
  connected: boolean;
  locationLabel: string;
  lastVerifiedAt?: string;
  lastLatencyMs?: number;
  lastError?: string;
}

export class PersistenceError extends Error {
  readonly code = 'PERSISTENCE_ERROR';
  constructor(message: string, cause?: unknown) {
    super(redactSensitiveText(message));
    this.name = 'PersistenceError';
    if (cause) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

export function buildEmptyPortfolioSnapshot(mode: DataSourceMode = 'demo'): RawPortfolioSnapshot {
  return {
    portfolioMode: mode,
    initialCashUsd: 10000,
    cashUsd: 10000,
    positions: [],
    transactions: [],
    updatedAt: new Date().toISOString(),
  };
}

export function buildDefaultPersistedStore(): PersistedStore {
  const demoPortfolio = buildEmptyPortfolioSnapshot('demo');
  const livePortfolio = buildEmptyPortfolioSnapshot('live');
  return {
    settings: {
      marketProviderMode: 'live',
      newsProviderMode: 'live',
      cacheTtlSeconds: 60,
      defaultHorizon: 'moyen_terme',
      defaultRegionFilter: 'ALL',
      enableGeminiAnalysis: true,
    },
    auth: {
      sessionVersion: 1,
      revokedBeforeEpoch: 0,
      revokedTokens: [],
    },
    analyses: [],
    tradingViewComparisons: [],
    portfolio: demoPortfolio,
    portfolios: {
      demo: demoPortfolio,
      live: livePortfolio,
    },
  };
}

export function toCents(amountUsd: number): number {
  return Math.round(amountUsd * 100);
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export interface PersistenceAdapter {
  init(): Promise<void>;
  verifyConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }>;
  load(createDefault: () => PersistedStore): Promise<PersistedStore>;
  save(state: PersistedStore): Promise<void>;

  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;

  getAuthState(): Promise<PersistedAuthState>;
  claimAdminCredentialIfUnset(username: string, hash: string, claimedAt: string): Promise<boolean>;
  updateAdminPasswordHash(expectedHash: string, newHash: string, username: string): Promise<boolean>;
  revokeToken(jti: string, expiresAtIso: string): Promise<void>;
  revokeAllSessions(newVersion: number, revokedBeforeEpoch: number): Promise<number>;

  listAnalyses(): Promise<HistoricalAnalysisRecord[]>;
  getAnalysisById(id: string): Promise<HistoricalAnalysisRecord | undefined>;
  insertAnalysis(record: HistoricalAnalysisRecord): Promise<HistoricalAnalysisRecord>;
  updateAnalysisEvaluation(
    id: string,
    evaluation: ForecastEvaluation
  ): Promise<HistoricalAnalysisRecord | null>;
  deleteAnalysis(id: string): Promise<boolean>;

  listTradingViewComparisons(): Promise<TradingViewComparisonRecord[]>;
  insertTradingViewComparison(
    record: TradingViewComparisonRecord
  ): Promise<TradingViewComparisonRecord>;
  deleteTradingViewComparison(id: string): Promise<boolean>;

  getRawPortfolio(mode?: DataSourceMode): Promise<RawPortfolioSnapshot>;
  executePortfolioOrderAtomic(
    order: AtomicPortfolioOrderInput,
    mode?: DataSourceMode
  ): Promise<{ ok: true; portfolio: RawPortfolioSnapshot } | { ok: false; error: string }>;
  resetPortfolioAtomic(
    initialCashUsd: number,
    mode?: DataSourceMode
  ): Promise<RawPortfolioSnapshot>;

  consumeRateLimit(
    bucketKey: string,
    windowSeconds: number,
    maxRequests: number
  ): Promise<{ allowed: boolean; remaining: number } | null>;
  cleanupExpiredRateLimits(maxAgeMs?: number): Promise<number>;

  getInfo(): StorageDiagnosticInfo;
  close(): Promise<void>;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
// Nom de fichier historique préservé pour éviter toute perte des données locales existantes
const DEFAULT_STORE_FILE = path.resolve(DEFAULT_DATA_DIR, 'marketmind-store.json');

export class JsonFilePersistenceAdapter implements PersistenceAdapter {
  private readonly filePath: string;
  private readonly dataDir: string;
  private lastError?: string;
  private mutexQueue: Promise<unknown> = Promise.resolve();

  constructor(filePath = DEFAULT_STORE_FILE) {
    const resolved = path.resolve(filePath);
    const parent = path.dirname(resolved);
    if (!resolved.startsWith(parent + path.sep)) {
      throw new PersistenceError('Chemin de stockage JSON invalide.');
    }
    this.filePath = resolved;
    this.dataDir = parent;
  }

  private withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.mutexQueue.then(() => fn());
    this.mutexQueue = next.catch(() => undefined);
    return next;
  }

  private assertAllowedInCurrentEnv(): void {
    const isProd = process.env.NODE_ENV === 'production';
    const explicitAllow = process.env.ALLOW_LOCAL_JSON_STORE === 'true';
    if (isProd && !explicitAllow) {
      throw new PersistenceError(
        'Le stockage JSON local est désactivé en production. Configurez DATABASE_URL (PostgreSQL/Supabase) ou définissez ALLOW_LOCAL_JSON_STORE=true pour un usage démo explicite.'
      );
    }
  }

  async init(): Promise<void> {
    this.assertAllowedInCurrentEnv();
  }

  async verifyConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    try {
      this.assertAllowedInCurrentEnv();
      return { ok: true, latencyMs: 0 };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stockage JSON indisponible.';
      this.lastError = msg;
      return { ok: false, latencyMs: 0, error: msg };
    }
  }

  private normalizePortfolios(
    parsed: Partial<PersistedStore>,
    defaults: PersistedStore
  ): { demo: RawPortfolioSnapshot; live: RawPortfolioSnapshot; primary: RawPortfolioSnapshot } {
    const legacyDemo = parsed.portfolio
      ? { ...parsed.portfolio, portfolioMode: 'demo' as const }
      : defaults.portfolio;
    const demo: RawPortfolioSnapshot = parsed.portfolios?.demo
      ? { ...parsed.portfolios.demo, portfolioMode: 'demo' }
      : legacyDemo;
    const live: RawPortfolioSnapshot = parsed.portfolios?.live
      ? { ...parsed.portfolios.live, portfolioMode: 'live' }
      : buildEmptyPortfolioSnapshot('live');

    return { demo, live, primary: demo };
  }

  private loadSync(createDefault: () => PersistedStore = buildDefaultPersistedStore): PersistedStore {
    this.assertAllowedInCurrentEnv();
    try {
      if (!fs.existsSync(this.filePath)) {
        return createDefault();
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      const defaults = createDefault();
      const { demo, live, primary } = this.normalizePortfolios(parsed, defaults);
      return {
        settings: { ...defaults.settings, ...(parsed.settings ?? {}) },
        auth: {
          ...defaults.auth,
          ...(parsed.auth ?? {}),
          revokedTokens: Array.isArray(parsed.auth?.revokedTokens)
            ? parsed.auth.revokedTokens
            : [],
        },
        analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
        tradingViewComparisons: Array.isArray(parsed.tradingViewComparisons)
          ? parsed.tradingViewComparisons
          : [],
        portfolio: primary,
        portfolios: { demo, live },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur de lecture du fichier JSON';
      this.lastError = msg;
      throw new PersistenceError(`Échec de lecture de la persistance locale : ${msg}`, err);
    }
  }

  private saveSync(state: PersistedStore): void {
    this.assertAllowedInCurrentEnv();
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      try {
        fs.chmodSync(this.dataDir, 0o700);
      } catch {
        // Ignoré sur plateformes sans permissions POSIX (ex. Windows)
      }

      const normalizedDemo = state.portfolios?.demo ?? { ...state.portfolio, portfolioMode: 'demo' as const };
      const normalizedLive = state.portfolios?.live ?? buildEmptyPortfolioSnapshot('live');
      const payloadToSave: PersistedStore = {
        ...state,
        portfolio: normalizedDemo,
        portfolios: {
          demo: normalizedDemo,
          live: normalizedLive,
        },
      };

      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payloadToSave, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmpPath, this.filePath);
      try {
        fs.chmodSync(this.filePath, 0o600);
      } catch {
        // Ignoré sur plateformes sans permissions POSIX
      }
      this.lastError = undefined;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur d’écriture disque';
      this.lastError = msg;
      throw new PersistenceError(`Échec d’enregistrement de la persistance locale : ${msg}`, err);
    }
  }

  async load(createDefault: () => PersistedStore): Promise<PersistedStore> {
    return this.withLock(() => this.loadSync(createDefault));
  }

  async save(state: PersistedStore): Promise<void> {
    return this.withLock(() => this.saveSync(state));
  }

  async getSettings(): Promise<AppSettings> {
    return this.withLock(() => ({ ...this.loadSync().settings }));
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return this.withLock(() => {
      const current = this.loadSync();
      current.settings = { ...current.settings, ...patch };
      this.saveSync(current);
      return { ...current.settings };
    });
  }

  async getAuthState(): Promise<PersistedAuthState> {
    return this.withLock(() => {
      const current = this.loadSync();
      const now = Date.now();
      const activeTokens = current.auth.revokedTokens.filter(
        (entry) => new Date(entry.expiresAt).getTime() > now
      );
      if (activeTokens.length !== current.auth.revokedTokens.length) {
        current.auth.revokedTokens = activeTokens;
        this.saveSync(current);
      }
      return {
        ...current.auth,
        revokedTokens: [...current.auth.revokedTokens],
      };
    });
  }

  async claimAdminCredentialIfUnset(username: string, hash: string, claimedAt: string): Promise<boolean> {
    return this.withLock(() => {
      const current = this.loadSync();
      if (current.auth.claimedPasscodeHash) {
        return false;
      }
      current.auth.claimedPasscodeHash = hash;
      current.auth.adminUsername = username;
      current.auth.claimedAt = claimedAt;
      current.auth.passwordUpdatedAt = claimedAt;
      this.saveSync(current);
      return true;
    });
  }

  async updateAdminPasswordHash(expectedHash: string, newHash: string, username: string): Promise<boolean> {
    return this.withLock(() => {
      const current = this.loadSync();
      if (!current.auth.claimedPasscodeHash || current.auth.claimedPasscodeHash !== expectedHash) {
        return false;
      }
      current.auth.claimedPasscodeHash = newHash;
      current.auth.adminUsername = username;
      current.auth.passwordUpdatedAt = new Date().toISOString();
      this.saveSync(current);
      return true;
    });
  }

  async revokeToken(jti: string, expiresAtIso: string): Promise<void> {
    return this.withLock(() => {
      const current = this.loadSync();
      const now = Date.now();
      current.auth.revokedTokens = current.auth.revokedTokens.filter(
        (entry) => new Date(entry.expiresAt).getTime() > now
      );
      if (!current.auth.revokedTokens.some((t) => t.jti === jti)) {
        current.auth.revokedTokens.push({ jti, expiresAt: expiresAtIso });
      }
      this.saveSync(current);
    });
  }

  async revokeAllSessions(_newVersion: number, revokedBeforeEpoch: number): Promise<number> {
    return this.withLock(() => {
      const current = this.loadSync();
      const nextVersion = (current.auth.sessionVersion ?? 1) + 1;
      current.auth.sessionVersion = nextVersion;
      current.auth.revokedBeforeEpoch = revokedBeforeEpoch;
      this.saveSync(current);
      return nextVersion;
    });
  }

  async listAnalyses(): Promise<HistoricalAnalysisRecord[]> {
    return this.withLock(() =>
      [...this.loadSync().analyses].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
    );
  }

  async getAnalysisById(id: string): Promise<HistoricalAnalysisRecord | undefined> {
    return this.withLock(() => this.loadSync().analyses.find((item) => item.id === id));
  }

  async insertAnalysis(record: HistoricalAnalysisRecord): Promise<HistoricalAnalysisRecord> {
    return this.withLock(() => {
      const current = this.loadSync();
      const idx = current.analyses.findIndex((item) => item.id === record.id);
      if (idx >= 0) {
        current.analyses[idx] = record;
      } else {
        current.analyses.unshift(record);
      }
      this.saveSync(current);
      return record;
    });
  }

  async updateAnalysisEvaluation(
    id: string,
    evaluation: ForecastEvaluation
  ): Promise<HistoricalAnalysisRecord | null> {
    return this.withLock(() => {
      const current = this.loadSync();
      const index = current.analyses.findIndex((item) => item.id === id);
      if (index === -1) return null;
      const updated: HistoricalAnalysisRecord = {
        ...current.analyses[index],
        forecastEvaluation: evaluation,
      };
      current.analyses[index] = updated;
      this.saveSync(current);
      return updated;
    });
  }

  async deleteAnalysis(id: string): Promise<boolean> {
    return this.withLock(() => {
      const current = this.loadSync();
      const prevLen = current.analyses.length;
      current.analyses = current.analyses.filter((item) => item.id !== id);
      if (current.analyses.length === prevLen) return false;
      this.saveSync(current);
      return true;
    });
  }

  async listTradingViewComparisons(): Promise<TradingViewComparisonRecord[]> {
    return this.withLock(() =>
      [...(this.loadSync().tradingViewComparisons ?? [])].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
    );
  }

  async insertTradingViewComparison(
    record: TradingViewComparisonRecord
  ): Promise<TradingViewComparisonRecord> {
    return this.withLock(() => {
      const current = this.loadSync();
      const existing = current.tradingViewComparisons ?? [];
      const idx = existing.findIndex((item) => item.id === record.id);
      if (idx >= 0) {
        existing[idx] = record;
      } else {
        existing.unshift(record);
      }
      current.tradingViewComparisons = existing;
      this.saveSync(current);
      return record;
    });
  }

  async deleteTradingViewComparison(id: string): Promise<boolean> {
    return this.withLock(() => {
      const current = this.loadSync();
      const existing = current.tradingViewComparisons ?? [];
      const next = existing.filter((item) => item.id !== id);
      if (next.length === existing.length) return false;
      current.tradingViewComparisons = next;
      this.saveSync(current);
      return true;
    });
  }

  private getTargetPortfolio(current: PersistedStore, mode: DataSourceMode): RawPortfolioSnapshot {
    if (!current.portfolios) {
      current.portfolios = {
        demo: current.portfolio ?? buildEmptyPortfolioSnapshot('demo'),
        live: buildEmptyPortfolioSnapshot('live'),
      };
    }
    return mode === 'live' ? current.portfolios.live : current.portfolios.demo;
  }

  async getRawPortfolio(mode: DataSourceMode = 'demo'): Promise<RawPortfolioSnapshot> {
    return this.withLock(() => {
      const current = this.loadSync();
      const pf = this.getTargetPortfolio(current, mode);
      return {
        ...pf,
        portfolioMode: mode,
        positions: [...pf.positions],
        transactions: [...pf.transactions],
      };
    });
  }

  async executePortfolioOrderAtomic(
    order: AtomicPortfolioOrderInput,
    mode: DataSourceMode = 'demo'
  ): Promise<{ ok: true; portfolio: RawPortfolioSnapshot } | { ok: false; error: string }> {
    return this.withLock(() => {
      const current = this.loadSync();
      const pf = this.getTargetPortfolio(current, mode);
      const existingIndex = pf.positions.findIndex(
        (p) => p.symbol.toUpperCase() === order.symbol.toUpperCase()
      );

      const cashCents = toCents(pf.cashUsd);
      const orderCents = toCents(order.totalOrderUsd);

      if (order.side === 'ACHAT') {
        if (orderCents > cashCents) {
          return {
            ok: false,
            error: `Solde virtuel insuffisant : coût estimé ${fromCents(orderCents).toFixed(2)} USD pour ${fromCents(cashCents).toFixed(2)} USD disponibles.`,
          };
        }
        pf.cashUsd = fromCents(cashCents - orderCents);

        if (existingIndex >= 0) {
          const prev = pf.positions[existingIndex];
          const newQty = Number((prev.quantity + order.quantity).toFixed(4));
          const newAvgUsd =
            (prev.quantity * prev.averageCostUsd + order.quantity * order.executionPriceUsd) /
            newQty;
          const prevNative = prev.averageCostNative ?? prev.averageCostUsd;
          const newAvgNative =
            (prev.quantity * prevNative + order.quantity * order.executionPriceNative) / newQty;

          pf.positions[existingIndex] = {
            ...prev,
            quantity: newQty,
            averageCostNative: Number(newAvgNative.toFixed(4)),
            averageCostUsd: Number(newAvgUsd.toFixed(4)),
          };
        } else {
          pf.positions.push({
            symbol: order.symbol,
            name: order.name,
            region: order.region,
            exchange: order.exchange,
            currency: order.currency,
            quantity: order.quantity,
            averageCostNative: Number(order.executionPriceNative.toFixed(4)),
            averageCostUsd: Number(order.executionPriceUsd.toFixed(4)),
          });
        }
      } else {
        if (existingIndex === -1) {
          return { ok: false, error: `Aucune position virtuelle détenue sur ${order.symbol}.` };
        }
        const prev = pf.positions[existingIndex];
        if (order.quantity > prev.quantity) {
          return {
            ok: false,
            error: `Quantité insuffisante : vous détenez ${prev.quantity} unités virtuelles de ${order.symbol}.`,
          };
        }

        pf.cashUsd = fromCents(cashCents + orderCents);
        const remaining = Number((prev.quantity - order.quantity).toFixed(4));
        if (remaining <= 0) {
          pf.positions.splice(existingIndex, 1);
        } else {
          pf.positions[existingIndex] = {
            ...prev,
            quantity: remaining,
          };
        }
      }

      pf.transactions.unshift({
        id: order.txId,
        timestamp: order.timestamp,
        isSimulated: true,
        executionType: 'SIMULATION_VIRTUELLE',
        side: order.side,
        symbol: order.symbol,
        name: order.name,
        currency: order.currency,
        quantity: order.quantity,
        executionPriceNative: Number(order.executionPriceNative.toFixed(4)),
        priceSourceMode: order.priceSourceMode,
        fxRateUsed: order.fxRateUsed,
        isDemoFxRate: order.isDemoFxRate,
        executionPriceUsd: Number(order.executionPriceUsd.toFixed(4)),
        totalUsd: fromCents(orderCents),
        note: order.note,
      });
      pf.updatedAt = order.timestamp;
      pf.portfolioMode = mode;

      if (mode === 'demo') {
        current.portfolio = pf;
      }

      this.saveSync(current);
      return {
        ok: true,
        portfolio: {
          ...pf,
          portfolioMode: mode,
          positions: [...pf.positions],
          transactions: [...pf.transactions],
        },
      };
    });
  }

  async resetPortfolioAtomic(
    initialCashUsd: number,
    mode: DataSourceMode = 'demo'
  ): Promise<RawPortfolioSnapshot> {
    return this.withLock(() => {
      const current = this.loadSync();
      const prev = this.getTargetPortfolio(current, mode);
      const now = new Date().toISOString();
      const next: RawPortfolioSnapshot = {
        portfolioMode: mode,
        initialCashUsd,
        cashUsd: initialCashUsd,
        positions: [],
        // Préserver les transactions historiques existantes dans le journal tout en traçant la date de réinitialisation
        transactions: [...prev.transactions],
        updatedAt: now,
        resetBaselineAt: now,
      };
      if (!current.portfolios) {
        current.portfolios = {
          demo: buildEmptyPortfolioSnapshot('demo'),
          live: buildEmptyPortfolioSnapshot('live'),
        };
      }
      current.portfolios[mode] = next;
      if (mode === 'demo') {
        current.portfolio = next;
      }
      this.saveSync(current);
      return {
        ...next,
        positions: [],
        transactions: [...next.transactions],
      };
    });
  }

  async consumeRateLimit(): Promise<null> {
    return null;
  }

  async cleanupExpiredRateLimits(): Promise<number> {
    return 0;
  }

  getInfo(): StorageDiagnosticInfo {
    const allowed =
      process.env.NODE_ENV !== 'production' || process.env.ALLOW_LOCAL_JSON_STORE === 'true';
    return {
      backend: 'local_json_dev',
      isDevOnly: true,
      configured: allowed,
      connected: allowed && !this.lastError,
      locationLabel:
        'Stockage JSON local (développement uniquement — configurez DATABASE_URL pour PostgreSQL/Supabase)',
      lastError: this.lastError,
    };
  }

  async close(): Promise<void> {
    // Aucun pool à fermer
  }
}
