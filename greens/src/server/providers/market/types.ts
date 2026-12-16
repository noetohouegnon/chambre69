import type {
  AfricanExchangeOverview,
  AfricanMarketsPayload,
  MarketAsset,
  MarketOverviewPayload,
  MarketRegion,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';

export interface MarketProviderStatus {
  id: string;
  name: string;
  configured: boolean;
  isDemo: boolean;
  message: string;
}

export interface ExchangeMarketAdapter {
  readonly region: MarketRegion;
  readonly name: string;
  getCoverage(mode: 'demo' | 'live'): ProviderCoverageInfo;
  getDemoAssets(): MarketAsset[];
}

export interface AfricanExchangeAdapter extends ExchangeMarketAdapter {
  readonly exchangeCode: 'BRVM' | 'NGX' | 'JSE';
  getDemoOverview(): AfricanExchangeOverview;
  getLiveOverview(): Promise<AfricanExchangeOverview>;
}

export interface MarketDataProvider {
  readonly id: string;
  readonly name: string;
  readonly isDemo: boolean;
  getStatus(): MarketProviderStatus;
  getExchangeCoverages(): ProviderCoverageInfo[];
  getGlobalOverview(cacheTtlSeconds?: number): Promise<MarketOverviewPayload>;
  getAfricanMarkets(): Promise<AfricanMarketsPayload>;
  getAllAssets(cacheTtlSeconds?: number): Promise<MarketAsset[]>;
  getAssetBySymbol(symbol: string, cacheTtlSeconds?: number): Promise<MarketAsset | null>;
}
