import crypto from 'crypto';
import type {
  AppSettings,
  DataSourceMode,
  ForecastEvaluation,
  HistoricalAnalysisRecord,
  MarketAsset,
  PortfolioPosition,
  PortfolioTransaction,
  TradingViewComparisonRecord,
  VirtualPortfolioState,
} from '../../../shared/types.ts';
import {
  currencyConverter,
  type ExchangeRateProvider,
} from '../fx/currencyConverter.ts';
import {
  buildDefaultPersistedStore,
  fromCents,
  JsonFilePersistenceAdapter,
  toCents,
  type PersistedStore,
  type PersistenceAdapter,
  type RawPortfolioSnapshot,
  type StorageDiagnosticInfo,
} from './persistenceAdapter.ts';
import { PostgresPersistenceAdapter } from './postgresAdapter.ts';

export const INITIAL_VIRTUAL_CASH_USD = 10000;

export function createInitialStore(): PersistedStore {
  return buildDefaultPersistedStore();
}

export function createPersistenceAdapter(): PersistenceAdapter {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl && dbUrl.length > 0) {
    return new PostgresPersistenceAdapter(dbUrl);
  }
  return new JsonFilePersistenceAdapter();
}

export function reconcilePortfolioCashAndLedger(
  initialCashUsd: number,
  currentCashUsd: number,
  transactions: PortfolioTransaction[],
  resetBaselineAt?: string
): { reconciled: boolean; deltaUsd: number } {
  const baselineMs = resetBaselineAt ? Date.parse(resetBaselineAt) : Number.NEGATIVE_INFINITY;
  const relevantTx = Number.isFinite(baselineMs)
    ? transactions.filter((tx) => Date.parse(tx.timestamp) >= baselineMs)
    : transactions;

  let expectedCents = toCents(initialCashUsd);
  for (const tx of relevantTx) {
    const txCents = toCents(tx.totalUsd);
    if (tx.side === 'ACHAT') {
      expectedCents -= txCents;
    } else if (tx.side === 'VENTE') {
      expectedCents += txCents;
    }
  }

  const deltaCents = toCents(currentCashUsd) - expectedCents;
  return {
    reconciled: Math.abs(deltaCents) <= 2,
    deltaUsd: fromCents(deltaCents),
  };
}

export class AppStore {
  private readonly adapter: PersistenceAdapter;
  private readonly fxProvider: ExchangeRateProvider;
  private initPromise: Promise<void> | null = null;
  private initialized = false;

  constructor(
    adapter: PersistenceAdapter = createPersistenceAdapter(),
    fxProvider: ExchangeRateProvider = currencyConverter
  ) {
    this.adapter = adapter;
    this.fxProvider = fxProvider;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await this.adapter.init();
        this.initialized = true;
      })().finally(() => {
        this.initPromise = null;
      });
    }
    return this.initPromise;
  }

  async verifyConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    return this.adapter.verifyConnection();
  }

  getStorageInfo(): StorageDiagnosticInfo {
    return this.adapter.getInfo();
  }

  async getAdminCredential(): Promise<{ username?: string; hash: string } | null> {
    await this.init();
    const auth = await this.adapter.getAuthState();
    if (!auth.claimedPasscodeHash) return null;
    return {
      hash: auth.claimedPasscodeHash,
      ...(auth.adminUsername ? { username: auth.adminUsername } : {}),
    };
  }

  /** Insertion atomique : ne réussit que si aucun administrateur n'existe. */
  async claimAdminCredentialIfUnset(username: string, hash: string, claimedAt: string): Promise<boolean> {
    await this.init();
    return this.adapter.claimAdminCredentialIfUnset(username, hash, claimedAt);
  }

  /**
   * Remplace le hash du mot de passe administrateur (compare-and-swap sur l'ancien hash).
   * Si `revokeSessions` est vrai, toutes les sessions existantes sont révoquées.
   */
  async updateAdminPasswordHash(
    expectedHash: string,
    newHash: string,
    username: string,
    revokeSessions: boolean
  ): Promise<boolean> {
    await this.init();
    const updated = await this.adapter.updateAdminPasswordHash(expectedHash, newHash, username);
    if (updated && revokeSessions) {
      await this.revokeAllSessions();
    }
    return updated;
  }

  async getSessionControl(): Promise<{
    sessionVersion: number;
    revokedBeforeEpoch: number;
    revokedJtis: Set<string>;
  }> {
    await this.init();
    const auth = await this.adapter.getAuthState();
    const now = Date.now();
    const activeRevoked = auth.revokedTokens.filter(
      (entry) => new Date(entry.expiresAt).getTime() > now
    );
    return {
      sessionVersion: auth.sessionVersion ?? 1,
      revokedBeforeEpoch: auth.revokedBeforeEpoch ?? 0,
      revokedJtis: new Set(activeRevoked.map((t) => t.jti)),
    };
  }

  async revokeToken(jti: string, expiresAtIso: string): Promise<void> {
    await this.init();
    await this.adapter.revokeToken(jti, expiresAtIso);
  }

  async revokeAllSessions(): Promise<number> {
    await this.init();
    const auth = await this.adapter.getAuthState();
    const nextVersion = (auth.sessionVersion ?? 1) + 1;
    const revokedBeforeEpoch = Math.floor(Date.now() / 1000);
    return this.adapter.revokeAllSessions(nextVersion, revokedBeforeEpoch);
  }

  async consumeRateLimit(
    bucketKey: string,
    windowSeconds: number,
    maxRequests: number
  ): Promise<{ allowed: boolean; remaining: number } | null> {
    await this.init();
    return this.adapter.consumeRateLimit(bucketKey, windowSeconds, maxRequests);
  }

  async cleanupExpiredRateLimits(maxAgeMs?: number): Promise<number> {
    await this.init();
    return this.adapter.cleanupExpiredRateLimits(maxAgeMs);
  }

  private geminiRuntimeOverride?: boolean;

  async getSettings(): Promise<AppSettings> {
    await this.init();
    const stored = await this.adapter.getSettings();
    const envGeminiDefault = process.env.GEMINI_ENABLED?.trim().toLowerCase() !== 'false';
    return {
      marketProviderMode: stored.marketProviderMode,
      newsProviderMode: stored.newsProviderMode,
      cacheTtlSeconds: stored.cacheTtlSeconds,
      defaultHorizon: stored.defaultHorizon,
      defaultRegionFilter: stored.defaultRegionFilter,
      enableGeminiAnalysis:
        this.geminiRuntimeOverride ?? stored.enableGeminiAnalysis ?? envGeminiDefault,
    };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    await this.init();
    if (typeof patch.enableGeminiAnalysis === 'boolean') {
      this.geminiRuntimeOverride = patch.enableGeminiAnalysis;
    }
    const updated = await this.adapter.updateSettings(patch);
    return {
      marketProviderMode: updated.marketProviderMode,
      newsProviderMode: updated.newsProviderMode,
      cacheTtlSeconds: updated.cacheTtlSeconds,
      defaultHorizon: updated.defaultHorizon,
      defaultRegionFilter: updated.defaultRegionFilter,
      enableGeminiAnalysis:
        this.geminiRuntimeOverride ??
        updated.enableGeminiAnalysis ??
        process.env.GEMINI_ENABLED?.trim().toLowerCase() !== 'false',
    };
  }

  async listAnalyses(): Promise<HistoricalAnalysisRecord[]> {
    await this.init();
    return this.adapter.listAnalyses();
  }

  async getAnalysisById(id: string): Promise<HistoricalAnalysisRecord | undefined> {
    await this.init();
    return this.adapter.getAnalysisById(id);
  }

  async addAnalysis(record: HistoricalAnalysisRecord): Promise<HistoricalAnalysisRecord> {
    await this.init();
    return this.adapter.insertAnalysis(record);
  }

  async updateAnalysis(
    record: HistoricalAnalysisRecord
  ): Promise<HistoricalAnalysisRecord | null> {
    await this.init();
    const existing = await this.adapter.getAnalysisById(record.id);
    if (!existing) return null;
    return this.adapter.insertAnalysis(record);
  }

  async updateForecastEvaluation(
    id: string,
    evaluation: ForecastEvaluation
  ): Promise<HistoricalAnalysisRecord | null> {
    await this.init();
    return this.adapter.updateAnalysisEvaluation(id, evaluation);
  }

  async deleteAnalysis(id: string): Promise<boolean> {
    await this.init();
    return this.adapter.deleteAnalysis(id);
  }

  async listTradingViewComparisons(): Promise<TradingViewComparisonRecord[]> {
    await this.init();
    return this.adapter.listTradingViewComparisons();
  }

  async addTradingViewComparison(
    record: TradingViewComparisonRecord
  ): Promise<TradingViewComparisonRecord> {
    await this.init();
    return this.adapter.insertTradingViewComparison(record);
  }

  async deleteTradingViewComparison(id: string): Promise<boolean> {
    await this.init();
    return this.adapter.deleteTradingViewComparison(id);
  }

  private async buildPortfolioView(
    raw: RawPortfolioSnapshot,
    assets: MarketAsset[],
    marketValuationMode: DataSourceMode
  ): Promise<VirtualPortfolioState> {
    const assetMap = new Map(assets.map((a) => [a.symbol.toUpperCase(), a]));
    const requireLiveFx =
      marketValuationMode === 'live' &&
      process.env.NODE_ENV === 'production' &&
      process.env.ALLOW_DEMO_FX_RATES !== 'true';

    const currencies = Array.from(new Set(raw.positions.map((p) => p.currency)));
    let quotesByCurrency: Record<string, Awaited<ReturnType<ExchangeRateProvider['getQuoteToUsd']>>> = {};
    let fxErrorMessage: string | undefined;

    if (currencies.length > 0) {
      try {
        quotesByCurrency = await this.fxProvider.getQuotesToUsd(currencies, {
          requireLive: requireLiveFx,
        });
      } catch (err) {
        fxErrorMessage =
          err instanceof Error ? err.message : 'Taux de change indisponibles.';
      }
    }

    const positions: PortfolioPosition[] = raw.positions.map((pos) => {
      const liveAsset = assetMap.get(pos.symbol.toUpperCase());

      if (marketValuationMode === 'live' && (!liveAsset || liveAsset.isDemo)) {
        return {
          symbol: pos.symbol,
          name: pos.name,
          region: pos.region,
          exchange: pos.exchange,
          currency: pos.currency,
          quantity: pos.quantity,
          averageCostNative: Number((pos.averageCostNative ?? pos.averageCostUsd).toFixed(4)),
          averageCostUsd: Number(pos.averageCostUsd.toFixed(4)),
          valuationStatus: 'unavailable_live',
          priceSourceMode: 'live',
          valuationNote:
            'Cotation temps réel indisponible pour cet actif. Aucune substitution par un cours de démonstration.',
          currentPriceNative: null,
          currentPriceUsd: null,
          fxRateUsed: null,
          isDemoFxRate: false,
          marketValueUsd: null,
          unrealizedPnlUsd: null,
          unrealizedPnlPercent: null,
        };
      }

      if (!liveAsset) {
        return {
          symbol: pos.symbol,
          name: pos.name,
          region: pos.region,
          exchange: pos.exchange,
          currency: pos.currency,
          quantity: pos.quantity,
          averageCostNative: Number((pos.averageCostNative ?? pos.averageCostUsd).toFixed(4)),
          averageCostUsd: Number(pos.averageCostUsd.toFixed(4)),
          valuationStatus: 'unavailable_price',
          priceSourceMode: marketValuationMode,
          valuationNote:
            'Cours de marché indisponible pour cet actif. Aucun repli silencieux vers le prix de revient moyen.',
          currentPriceNative: null,
          currentPriceUsd: null,
          fxRateUsed: null,
          isDemoFxRate: false,
          marketValueUsd: null,
          unrealizedPnlUsd: null,
          unrealizedPnlPercent: null,
        };
      }

      const quote = quotesByCurrency[pos.currency.toUpperCase()];
      if (!quote) {
        return {
          symbol: pos.symbol,
          name: pos.name,
          region: pos.region,
          exchange: pos.exchange,
          currency: pos.currency,
          quantity: pos.quantity,
          averageCostNative: Number((pos.averageCostNative ?? pos.averageCostUsd).toFixed(4)),
          averageCostUsd: Number(pos.averageCostUsd.toFixed(4)),
          valuationStatus: marketValuationMode === 'live' ? 'unavailable_live' : 'unavailable_price',
          priceSourceMode: marketValuationMode,
          valuationNote: fxErrorMessage ?? `Taux FX indisponible pour ${pos.currency}.`,
          currentPriceNative: Number(liveAsset.price.toFixed(4)),
          currentPriceUsd: null,
          fxRateUsed: null,
          isDemoFxRate: false,
          marketValueUsd: null,
          unrealizedPnlUsd: null,
          unrealizedPnlPercent: null,
        };
      }

      const currentPriceNative = liveAsset.price;
      const currentPriceUsd = Number((currentPriceNative * quote.rate).toFixed(4));
      const marketValueCents = toCents(pos.quantity * currentPriceUsd);
      const marketValueUsd = fromCents(marketValueCents);
      const costBasisCents = toCents(pos.quantity * pos.averageCostUsd);
      const unrealizedPnlUsd = fromCents(marketValueCents - costBasisCents);
      const unrealizedPnlPercent =
        costBasisCents > 0 ? Number(((unrealizedPnlUsd / fromCents(costBasisCents)) * 100).toFixed(2)) : 0;

      return {
        symbol: pos.symbol,
        name: pos.name,
        region: pos.region,
        exchange: pos.exchange,
        currency: pos.currency,
        quantity: pos.quantity,
        averageCostNative: Number((pos.averageCostNative ?? pos.averageCostUsd).toFixed(4)),
        averageCostUsd: Number(pos.averageCostUsd.toFixed(4)),
        valuationStatus: 'ok',
        priceSourceMode: liveAsset.isDemo ? 'demo' : marketValuationMode,
        currentPriceNative: Number(currentPriceNative.toFixed(4)),
        currentPriceUsd,
        fxRateUsed: quote.rate,
        fxTimestamp: quote.asOf,
        isDemoFxRate: quote.isDemoRate,
        marketValueUsd,
        unrealizedPnlUsd,
        unrealizedPnlPercent,
      };
    });

    const hasUnavailablePositions = positions.some(
      (p) => p.valuationStatus === 'unavailable_live' || p.valuationStatus === 'unavailable_price'
    );
    const totalInvestedCents = positions.reduce(
      (sum, p) => sum + toCents(p.marketValueUsd ?? 0),
      0
    );
    const totalInvestedUsd = fromCents(totalInvestedCents);
    const cashCents = toCents(raw.cashUsd);
    const cashUsd = fromCents(cashCents);
    const totalEquityCents = cashCents + totalInvestedCents;
    const totalEquityUsd = fromCents(totalEquityCents);
    const initialCents = toCents(raw.initialCashUsd);
    const totalPnlUsd = fromCents(totalEquityCents - initialCents);
    const totalPnlPercent =
      initialCents > 0 ? Number(((totalPnlUsd / raw.initialCashUsd) * 100).toFixed(2)) : 0;

    const sortedTx = [...raw.transactions].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    const reconciliation = reconcilePortfolioCashAndLedger(
      raw.initialCashUsd,
      cashUsd,
      sortedTx,
      raw.resetBaselineAt
    );

    const fxStatus = this.fxProvider.getStatus();

    return {
      isSimulationOnly: true,
      marketValuationMode,
      hasUnavailablePositions,
      initialCashUsd: raw.initialCashUsd,
      cashUsd,
      totalInvestedUsd,
      totalEquityUsd,
      totalPnlUsd,
      totalPnlPercent,
      reconciled: reconciliation.reconciled,
      reconciliationDeltaUsd: reconciliation.deltaUsd,
      totalTransactionsCount: sortedTx.length,
      fxNotice: fxStatus.isDemoRate
        ? `Portefeuille ${marketValuationMode === 'live' ? 'Live' : 'Démo'} isolé (10 000 USD initiaux). Taux FX statiques de secours actifs (aucun fournisseur FX réel joignable) : valorisation indicative.`
        : fxStatus.configured
          ? `Portefeuille ${marketValuationMode === 'live' ? 'Live' : 'Démo'} isolé (10 000 USD initiaux). Taux FX de référence : ${fxStatus.providerName} (au ${fxStatus.asOf.slice(0, 10)}).`
          : fxStatus.message,
      fxProviderStatus: fxStatus,
      positions,
      transactions: sortedTx,
      updatedAt: raw.updatedAt,
    };
  }

  async getPortfolioState(
    assets: MarketAsset[],
    marketValuationMode: DataSourceMode = 'demo'
  ): Promise<VirtualPortfolioState> {
    await this.init();
    const raw = await this.adapter.getRawPortfolio(marketValuationMode);
    return this.buildPortfolioView(raw, assets, marketValuationMode);
  }

  async executeVirtualOrder(
    asset: MarketAsset,
    side: 'ACHAT' | 'VENTE',
    quantity: number,
    marketMode: DataSourceMode = asset.isDemo ? 'demo' : 'live'
  ): Promise<VirtualPortfolioState | { error: string }> {
    await this.init();

    if (marketMode === 'live' && asset.isDemo) {
      return {
        error:
          'Ordre refusé : mode marché réel actif mais cotation de démonstration détectée. Aucune substitution démo autorisée.',
      };
    }

    if (!Number.isFinite(asset.price) || asset.price <= 0) {
      return { error: 'Prix de référence invalide pour cet actif.' };
    }

    const requireLiveFx =
      marketMode === 'live' &&
      process.env.NODE_ENV === 'production' &&
      process.env.ALLOW_DEMO_FX_RATES !== 'true';

    let conversion: Awaited<ReturnType<ExchangeRateProvider['convertToUsd']>>;
    try {
      conversion = await this.fxProvider.convertToUsd(asset.price, asset.currency, {
        requireLive: requireLiveFx,
      });
    } catch (err) {
      return {
        error:
          err instanceof Error
            ? err.message
            : 'Conversion FX impossible pour cet actif.',
      };
    }

    const unitPriceUsd = conversion.amountUsd;
    const totalOrderCents = toCents(unitPriceUsd * quantity);
    const totalOrderUsd = fromCents(totalOrderCents);

    if (totalOrderCents <= 0) {
      return { error: 'Montant d’ordre nul après conversion USD.' };
    }

    const now = new Date().toISOString();
    const outcome = await this.adapter.executePortfolioOrderAtomic(
      {
        txId: `tx-sim-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: now,
        side,
        symbol: asset.symbol,
        name: asset.name,
        region: asset.region,
        exchange: asset.exchange,
        currency: asset.currency,
        quantity,
        executionPriceNative: asset.price,
        priceSourceMode: asset.isDemo ? 'demo' : 'live',
        fxRateUsed: conversion.quote.rate,
        isDemoFxRate: conversion.quote.isDemoRate,
        executionPriceUsd: unitPriceUsd,
        totalOrderUsd,
        note: asset.isDemo
          ? `Transaction simulée (cours démo & FX ${conversion.quote.isDemoRate ? 'statique' : 'de référence'}) — aucun ordre transmis à une bourse`
          : `Transaction simulée (cours réel ${
              asset.freshnessStatus === 'END_OF_DAY' || asset.dataType === 'end_of_day_bar'
                ? `de clôture du ${asset.sessionDate ?? 'dernier jour'}`
                : asset.dataType === 'imported_ohlcv'
                  ? 'importé (CSV)'
                  : asset.dataType === 'fx_rate'
                    ? 'de référence BCE'
                    : 'différé'
            } · ${asset.provider ?? asset.dataSourceLabel} · FX ${
              conversion.quote.isDemoRate ? 'statique' : conversion.quote.providerName
            }) — aucun ordre transmis à une bourse`,
      },
      marketMode
    );

    if ('error' in outcome) {
      return { error: outcome.error };
    }

    return this.buildPortfolioView(outcome.portfolio, [asset], marketMode);
  }

  async resetPortfolio(
    seedDefaultPositions = false,
    referenceAssets: MarketAsset[] = [],
    marketMode: DataSourceMode = 'demo'
  ): Promise<void> {
    await this.init();
    await this.adapter.resetPortfolioAtomic(INITIAL_VIRTUAL_CASH_USD, marketMode);

    if (seedDefaultPositions && referenceAssets.length > 0 && marketMode === 'demo') {
      const snts = referenceAssets.find((a) => a.symbol === 'SNTS.BRVM');
      const npn = referenceAssets.find((a) => a.symbol === 'NPN.JSE');
      if (snts) await this.executeVirtualOrder(snts, 'ACHAT', 40, 'demo');
      if (npn) await this.executeVirtualOrder(npn, 'ACHAT', 6, 'demo');
    } else if (seedDefaultPositions && marketMode === 'live') {
      // Position d'exemple sur une cotation réelle disponible (SPY via Alpha Vantage, sinon S&P 500 FRED).
      const ref =
        referenceAssets.find((a) => a.symbol === 'SPY' && !a.isDemo) ??
        referenceAssets.find((a) => a.symbol === 'SP500' && !a.isDemo);
      if (ref) await this.executeVirtualOrder(ref, 'ACHAT', ref.symbol === 'SPY' ? 5 : 0.5, 'live');
    }
  }

  /** État complet (sauvegarde). */
  async loadFullState(): Promise<PersistedStore> {
    await this.init();
    return this.adapter.load(buildDefaultPersistedStore);
  }

  /** Écriture transactionnelle de l'état complet (restauration). */
  async saveFullState(state: PersistedStore): Promise<void> {
    await this.init();
    await this.adapter.save(state);
  }

  async close(): Promise<void> {
    await this.adapter.close();
  }
}

let lazyAppStore: AppStore | null = null;

export function createAppStore(
  adapter: PersistenceAdapter = createPersistenceAdapter(),
  fxProvider: ExchangeRateProvider = currencyConverter
): AppStore {
  return new AppStore(adapter, fxProvider);
}

export function getAppStore(): AppStore {
  if (!lazyAppStore) {
    lazyAppStore = createAppStore();
  }
  return lazyAppStore;
}
