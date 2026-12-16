import type {
  AIAnalysisRequest,
  DataSourceMode,
  MarketAsset,
  NewsArticle,
  ProviderAnalysisResult,
  TradingViewComparisonRecord,
} from '../../../shared/types.ts';

export interface AIAnalysisContext {
  request: AIAnalysisRequest;
  asset: MarketAsset;
  relatedNews: NewsArticle[];
  newsDataMode: DataSourceMode;
  macroFxAssets?: MarketAsset[];
  latestTradingViewComparison?: TradingViewComparisonRecord | null;
}

export interface AIProviderService {
  readonly providerId: 'greens_ia' | 'gemini';
  isConfigured(): boolean;
  analyze(context: AIAnalysisContext): Promise<ProviderAnalysisResult>;
}
