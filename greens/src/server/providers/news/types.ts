import type { MarketRegion, NewsFeedPayload } from '../../../shared/types.ts';

export interface NewsProviderStatus {
  id: string;
  name: string;
  configured: boolean;
  isDemo: boolean;
  message: string;
}

export interface NewsProvider {
  readonly id: string;
  readonly name: string;
  readonly isDemo: boolean;
  getStatus(): NewsProviderStatus;
  getHeadlines(region?: MarketRegion | 'ALL', cacheTtlSeconds?: number): Promise<NewsFeedPayload>;
}
