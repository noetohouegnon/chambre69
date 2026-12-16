export type MarketRegion = 'GLOBAL' | 'BRVM' | 'NGX' | 'JSE';

export type AssetCategory = 'INDICE' | 'ETF' | 'ACTION' | 'MATIERE_PREMIERE' | 'DEVISE';

export type DataSourceMode = 'demo' | 'live';

export type ProviderCoverageStatus = 'demo' | 'partial_live' | 'live' | 'unconnected';

export type DataFreshnessStatus =
  | 'REALTIME'
  | 'REAL_TIME'
  | 'DELAYED'
  | 'END_OF_DAY'
  | 'HISTORICAL'
  | 'IMPORTED'
  | 'CACHED'
  | 'DEMO'
  | 'UNAVAILABLE';

export type DataValidationStatus = 'VALID' | 'SUSPECT' | 'REJECTED';

export type MarketDataType =
  | 'intraday_quote'
  | 'end_of_day_bar'
  | 'historical_series'
  | 'imported_ohlcv'
  | 'fx_rate'
  | 'demo_snapshot';

export type OhlcvInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W' | '1M';

export interface OhlcvCandle {
  timestamp: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface TradingViewCsvIndicatorColumns {
  sma20?: number;
  sma50?: number;
  sma200?: number;
  rsi14?: number;
  macdLine?: number;
  macdSignal?: number;
  macdHistogram?: number;
  volatilityPct?: number;
  plotValues?: Record<string, number>;
}

export interface ImportedOhlcvDataset {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  exchangeCode: string;
  country?: string;
  region: MarketRegion;
  geographicRegion: GlobalGeographicRegion;
  category: AssetCategory;
  currency: string;
  interval: OhlcvInterval;
  sourceLabel: string;
  fileName?: string;
  sourceTimezone?: string;
  missingBarsEstimate?: number;
  autoDetectedSymbol?: boolean;
  autoDetectedInterval?: boolean;
  importedAt: string;
  periodStart: string;
  periodEnd: string;
  barCount: number;
  /** Nombre de bougies du fichier d'origine si seules les plus récentes ont été conservées. */
  originalBarCount?: number;
  validationWarnings: string[];
  candles: OhlcvCandle[];
  latestTvIndicators?: TradingViewCsvIndicatorColumns;
}

export interface TechnicalIndicatorsSnapshot {
  barCount: number;
  interval: OhlcvInterval | 'unknown';
  periodStart: string | null;
  periodEnd: string | null;
  latestClose: number | null;
  periodReturnPercent: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema12: number | null;
  ema26: number | null;
  rsi14: number | null;
  macd: {
    line: number;
    signal: number;
    histogram: number;
  } | null;
  bollinger20: {
    upper: number;
    middle: number;
    lower: number;
    bandwidthPercent: number;
  } | null;
  atr14: number | null;
  volatilityAnnualizedPercent: number | null;
  maxDrawdownPercent: number | null;
  supportLevels: number[];
  resistanceLevels: number[];
  trendDirection: 'Haussière' | 'Baissière' | 'Neutre / Consolidation' | 'Données insuffisantes';
  volumeAverage20: number | null;
  latestVolume: number | null;
  volumeRatio: number | null;
  returnsByPeriod?: {
    w1: number | null;
    m1: number | null;
    m3: number | null;
    m6: number | null;
    y1: number | null;
  };
  insufficientIndicators: string[];
}

export interface ProviderQuotaInfo {
  providerId:
    | 'alpha_vantage'
    | 'twelve_data'
    | 'finnhub'
    | 'fmp'
    | 'frankfurter_ecb'
    | 'gnews';
  displayName: string;
  planName: string;
  usedToday: number;
  officialDailyLimit: number;
  safetyDailyLimit: number;
  remainingDaily: number;
  usedCurrentMinute: number;
  officialMinuteLimit: number;
  safetyMinuteLimit: number;
  remainingMinute: number;
  blockedUntil: string | null;
  blockReason: string | null;
  commercialRestriction: string;
  displayAllowed: boolean;
}

export interface MarketQuotaSnapshot {
  updatedAt: string;
  providers: ProviderQuotaInfo[];
}

export interface ProviderCoverageInfo {
  exchangeOrScope: MarketRegion;
  connected: boolean;
  isDemo: boolean;
  coverageStatus: ProviderCoverageStatus;
  freshnessStatus?: DataFreshnessStatus;
  freshnessLabel: string;
  lastSyncAt: string;
  supportedSymbolsCount: number;
  totalTrackedCount: number;
  note: string;
  licenseRestriction?: string;
  limitations?: string[];
}

export interface PricePoint {
  date: string;
  value: number;
  volume?: number;
}

export type MarketDataStatus =
  | 'LIVE'
  | 'DELAYED'
  | 'HISTORICAL'
  | 'IMPORTED'
  | 'CACHED'
  | 'UNAVAILABLE'
  | 'NOT_CONFIGURED'
  | 'QUOTA_EXHAUSTED'
  | 'ERROR'
  | 'DEMO';

export interface MarketAsset {
  symbol: string;
  name: string;
  region: MarketRegion;
  exchange: string;
  exchangeCode?: string;
  country?: string;
  geographicRegion?: GlobalGeographicRegion;
  category: AssetCategory;
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volumeLabel: string;
  marketCapLabel?: string;
  sector?: string;
  isDemo: boolean;
  dataSourceLabel: string;
  lastUpdated: string;
  sessionDate?: string;
  sourceTimestamp?: string;
  fetchedAt?: string;
  provider?: string;
  dataType?: MarketDataType;
  freshnessStatus?: DataFreshnessStatus;
  dataStatus?: MarketDataStatus;
  validationStatus?: DataValidationStatus;
  validationIssues?: string[];
  sourceUrl?: string;
  isStale?: boolean;
  staleReason?: string;
  interval?: OhlcvInterval;
  candles?: OhlcvCandle[];
  importedTvIndicators?: TradingViewCsvIndicatorColumns;
  history: PricePoint[];
}

export interface AfricanExchangeOverview {
  code: 'BRVM' | 'NGX' | 'JSE';
  fullName: string;
  countryOrZone: string;
  city: string;
  currency: string;
  benchmarkSymbol: string;
  benchmarkName: string;
  benchmarkValue: number;
  /** false : aucune série de l'indice disponible (la valeur 0 ne doit jamais être affichée). */
  benchmarkAvailable?: boolean;
  benchmarkAsOf?: string;
  benchmarkChangePercent: number;
  tradingHours: string;
  marketStatusLabel: string;
  totalMarketCapLabel: string;
  macroHighlights: string[];
  isDemo: boolean;
  dataSourceLabel: string;
  coverage: ProviderCoverageInfo;
  assets: MarketAsset[];
}

export interface MarketOverviewPayload {
  mode: DataSourceMode;
  providerName: string;
  isDemo: boolean;
  notice: string;
  generatedAt: string;
  fetchedAt?: string;
  cacheAgeSeconds?: number;
  freshnessStatus?: DataFreshnessStatus;
  quotaSummary?: MarketQuotaSnapshot;
  licenseNotice?: string;
  isStale?: boolean;
  staleReason?: string;
  coverage: ProviderCoverageInfo;
  indices: MarketAsset[];
  commoditiesAndFx: MarketAsset[];
}

export interface AfricanMarketsPayload {
  mode: DataSourceMode;
  providerName: string;
  isDemo: boolean;
  notice: string;
  generatedAt: string;
  freshnessStatus?: DataFreshnessStatus;
  exchanges: AfricanExchangeOverview[];
}

export type NewsCategory =
  | 'global_markets'
  | 'african_markets'
  | 'company_news'
  | 'earnings_results'
  | 'periodic_reports'
  | 'dividends'
  | 'mergers_acquisitions'
  | 'leadership_changes'
  | 'capital_raises'
  | 'profit_warnings'
  | 'regulatory_decisions'
  | 'central_banks'
  | 'inflation_rates'
  | 'economic_calendar'
  | 'earnings_calendar'
  | 'valuation_events';

export type NewsImportanceLevel = 'Faible' | 'Modérée' | 'Élevée' | 'Critique';

export type NewsVerificationStatus =
  | 'official_source'
  | 'verified_rss'
  | 'gnews_delayed'
  | 'demo_static';

export interface NewsSourceStatusItem {
  id: string;
  name: string;
  language: string;
  status: 'ok' | 'error' | 'cached';
  articlesCount: number;
  fetchedAt: string;
  error?: string;
}

export interface NewsArticle {
  id: string;
  title: string;
  summary: string;
  source: string;
  publishedAt: string | null;
  fetchedAt?: string;
  url: string;
  region: MarketRegion;
  relatedSymbols: string[];
  sentimentTag: 'Positif' | 'Neutre' | 'Prudent' | 'Non évalué';
  language?: string;
  isDemo: boolean;
  isAssetSpecificMatch?: boolean;
  category?: NewsCategory;
  categories?: NewsCategory[];
  companyName?: string | null;
  primarySymbol?: string | null;
  market?: string | null;
  country?: string | null;
  verificationStatus?: NewsVerificationStatus;
  importance?: NewsImportanceLevel;
}

export interface NewsFeedPayload {
  mode: DataSourceMode;
  providerName: string;
  isDemo: boolean;
  notice: string;
  generatedAt: string;
  fetchedAt?: string;
  cacheAgeSeconds?: number;
  freshnessStatus?: DataFreshnessStatus;
  licenseNotice?: string;
  quotaInfo?: ProviderQuotaInfo;
  isStale?: boolean;
  staleReason?: string;
  sourcesStatus?: NewsSourceStatusItem[];
  articles: NewsArticle[];
}

export type AnalysisHorizon = 'court_terme' | 'moyen_terme' | 'long_terme';
export type AnalysisFocus = 'macro' | 'fondamental' | 'risque' | 'technique';

export interface AIAnalysisRequest {
  symbol: string;
  customQuestion?: string;
  horizon: AnalysisHorizon;
  focus: AnalysisFocus;
  mode?: 'full' | 'greens_only';
  bypassCache?: boolean;
  allowRevisionRound?: boolean;
}

export type AnalyticalStance = 'Constructif' | 'Neutre' | 'Prudent' | 'Incertain';

export interface RiskIndicator {
  label: string;
  level: 'Faible' | 'Modéré' | 'Élevé' | 'Critique';
  score: number; // 0-100
  rationale: string;
}

export interface NewsCitation {
  title: string;
  source: string;
  publishedAt: string | null;
  url: string;
  isDemo: boolean;
  matchType?: 'asset_specific' | 'regional_macro';
}

/**
 * Architecture stricte à 2 agents intelligents :
 * 1. greens_ia : Moteur quantitatif, technique, validation & synthèse autonome GREENS
 * 2. gemini : Analyste partenaire LLM externe (offre gratuite @google/genai)
 */
export type AIProviderId = 'greens_ia' | 'gemini';

export type AIProviderProvenance =
  | 'api_verified'
  | 'deterministic_engine'
  | 'disabled'
  | 'error';

export type AIProviderStatusCode =
  | 'ACTIVE_FREE'
  | 'AUTONOMOUS_ENGINE'
  | 'DISABLED'
  | 'NOT_CONFIGURED'
  | 'QUOTA_EXHAUSTED'
  | 'PAID_BLOCKED'
  | 'ERROR'
  | 'TIMEOUT';

export interface ProviderAnalysisResult {
  provider: AIProviderId;
  modelName: string;
  status: 'success' | 'unavailable' | 'rate_limited' | 'timeout' | 'error';
  provenance?: AIProviderProvenance;
  provenanceLabel?: string;
  providerStatusCode?: AIProviderStatusCode;
  costFcfa?: number;
  errorCode?: string;
  errorMessage?: string;
  latencyMs: number;
  generatedAt: string;
  stance?: AnalyticalStance;
  timeHorizon?: string;
  confidenceScore?: number;
  uncertaintyScore?: number;
  executiveSummary?: string;
  newsSentimentSummary?: string;
  marketPerformanceSummary?: string;
  bullishFactors?: string[];
  riskFactors?: string[];
  contradictoryEvidence?: string[];
  assumptions?: string[];
  missingData?: string[];
  regionalContext?: string;
  dataLimitations?: string[];
  riskIndicators?: RiskIndicator[];
  scenario?: string;
  expectedDirectionOrThreshold?: string;
  invalidationConditions?: string[];
  citedSources?: string[];
  unverifiedSources?: string[];
}

export interface CostGuardCallLogEntry {
  id: string;
  timestamp: string;
  provider: AIProviderId;
  modelName: string;
  outcome:
    | 'allowed_free'
    | 'cached_hit'
    | 'blocked_budget'
    | 'blocked_disabled'
    | 'blocked_quota'
    | 'blocked_model'
    | 'api_error'
    | 'rate_limited';
  estimatedCostFcfa: number;
  reason?: string;
}

export type AiExecutionStatus =
  | 'gemini_live'
  | 'cached'
  | 'greens_local'
  | 'quota_blocked'
  | 'missing_key'
  | 'model_unavailable'
  | 'network_error'
  | 'config_error';

export interface AIProviderTelemetrySnapshot {
  id: AIProviderId;
  displayName: string;
  modelName: string;
  costTier: 'free_tier' | 'local_deterministic';
  enabled: boolean;
  configured: boolean;
  statusCode: AIProviderStatusCode;
  statusLabel: string;
  provenanceDefault: AIProviderProvenance;
  analysesCount: number;
  quotaLimitRpm: number | null;
  quotaLimitRpd: number | null;
  quotaRemainingRpm: number | null;
  quotaRemainingRpd: number | null;
  quotaUsedRpm?: number | null;
  quotaUsedRpd?: number | null;
  quotaExposedByProvider: boolean;
  dailyResetAt?: string | null;
  inFlightCount?: number;
  maxConcurrent?: number;
  suspendedUntil: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
  notes: string;
}

export interface CostGuardStatusSnapshot {
  budgetFcfa: number;
  strictZeroBudget: boolean;
  paidCallsBlocked: boolean;
  paidFallbackAllowed: boolean;
  paidSearchToolsAllowed: boolean;
  maxRetriesAllowed: number;
  totalSpentFcfa: number;
  totalBlockedCalls: number;
  totalAllowedFreeCalls: number;
  inFlightCount?: number;
  maxConcurrent?: number;
  dailyResetAt?: string;
  allowedFreeModels?: string[];
  averageLatencyMs?: number | null;
  lastLatencyMs?: number | null;
  lastExecutionAt?: string | null;
  lastConnectivityTest?: AiConnectivityTestResult | null;
  localQuotaDisclaimer?: string;
  providers: AIProviderTelemetrySnapshot[];
  recentLogs: CostGuardCallLogEntry[];
}

/** Dossier Marché JSON complet en 12 sections généré à l'Étape 1 par GREENS IA */
export interface MarketDossierJson {
  metadata: {
    dossierId: string;
    createdAt: string;
    horizon: AnalysisHorizon;
    focus: AnalysisFocus;
    budgetFcfa: 0;
  };
  asset_identity: {
    symbol: string;
    name: string;
    exchange: string;
    exchangeCode: string;
    region: MarketRegion;
    geographicRegion: GlobalGeographicRegion;
    category: AssetCategory;
    currency: string;
    interval: OhlcvInterval | 'daily_eod' | 'fx_daily';
  };
  quote_summary: {
    price: number;
    change: number;
    changePercent: number;
    dayHigh: number;
    dayLow: number;
    volumeLabel: string;
    sessionDate: string | null;
    sourceTimestamp: string | null;
    fetchedAt: string | null;
  };
  provenance: {
    freshnessStatus: DataFreshnessStatus;
    dataStatus: MarketDataStatus;
    dataType: MarketDataType;
    provider: string;
    dataSourceLabel: string;
    isDemo: boolean;
    sourceUrl?: string;
    licenseRestriction?: string;
  };
  historical_series_summary: {
    pointsCount: number;
    periodStart: string | null;
    periodEnd: string | null;
    minPrice: number | null;
    maxPrice: number | null;
    periodReturnPercent: number | null;
    amplitudePercent: number | null;
    hasOhlcvCandles: boolean;
  };
  technical_indicators: TechnicalIndicatorsSnapshot;
  fundamental_data: {
    available: boolean;
    statusLabel: string;
    metrics: {
      marketCapLabel: string;
      sector: string;
      peRatio: string;
      dividendYield: string;
      revenueGrowth: string;
      debtToEquity: string;
    };
    note: string;
  };
  macro_context: {
    fxRates: Array<{
      symbol: string;
      price: number;
      currency: string;
      changePercent: number;
      provider: string;
      sessionDate?: string;
    }>;
    regionalNote: string;
  };
  news_sources: Array<{
    title: string;
    source: string;
    publishedAt: string | null;
    url: string;
    sentimentTag: NewsArticle['sentimentTag'];
    isDemo: boolean;
    matchType: 'asset_specific' | 'regional_macro';
  }>;
  data_quality_validation: {
    validationStatus: DataValidationStatus;
    issues: string[];
    insufficientDataDetected: boolean;
    insufficiencyReasons: string[];
    missingData: string[];
  };
  tradingview_comparison_if_present: TradingViewComparisonRecord | null;
  request_parameters: {
    symbol: string;
    horizon: AnalysisHorizon;
    focus: AnalysisFocus;
    customQuestion?: string;
    executionMode: 'full' | 'quota_saver';
  };
}

export interface GreensIaValidationCheck {
  check: string;
  status: 'OK' | 'ALERTE' | 'BLOQUÉ';
  detail: string;
}

export interface GreensIaReport {
  agentId: 'greens_ia';
  agentLabel: string;
  status: 'completed' | 'blocked_validation';
  generatedAt: string;
  latencyMs: number;
  stance: AnalyticalStance;
  timeHorizon: string;
  executiveSummary: string;
  quantitativeFindings: string[];
  bullishFactors: string[];
  riskFactors: string[];
  contradictorySignals: string[];
  assumptions: string[];
  missingData: string[];
  validationChecks: GreensIaValidationCheck[];
  dataReliability: 'Élevée' | 'Modérée' | 'Faible' | 'Insuffisante';
  confidenceScore: number;
  uncertaintyScore: number;
  confidenceJustification: string;
  scenario: string;
  expectedDirectionOrThreshold: string;
  invalidationConditions: string[];
  riskIndicators: RiskIndicator[];
  indicators: TechnicalIndicatorsSnapshot;
  verifiedSourcesUsed: string[];
}

export interface GeminiPartnerReport {
  agentId: 'gemini';
  agentLabel: string;
  modelName: string;
  status: 'success' | 'unavailable' | 'rate_limited' | 'timeout' | 'error';
  provenance: AIProviderProvenance;
  provenanceLabel: string;
  providerStatusCode: AIProviderStatusCode;
  errorCode?: string;
  errorMessage?: string;
  generatedAt: string;
  latencyMs: number;
  costFcfa: 0;
  stance?: AnalyticalStance;
  timeHorizon?: string;
  interpretationSummary?: string;
  verifiedFactsUsed?: string[];
  calculatedMetricsReferenced?: string[];
  hypotheses?: string[];
  bullishFactors?: string[];
  opposingFactors?: string[];
  alternativeScenarios?: string[];
  risks?: string[];
  inconsistenciesDetected?: string[];
  missingData?: string[];
  citedSources?: string[];
  unverifiedSources?: string[];
  invalidationConditions?: string[];
  rawConfidence?: number;
  uncertaintyScore?: number;
  scenario?: string;
  expectedDirectionOrThreshold?: string;
  riskIndicators?: RiskIndicator[];
}

export interface ConfrontationDisagreementItem {
  topic: string;
  category: 'data_based' | 'calculation_based' | 'interpretation_based';
  greensPosition: string;
  geminiPosition: string;
  severity: 'Faible' | 'Modérée' | 'Forte';
  resolution: string;
}

export interface ConfrontationRejectedClaim {
  claim: string;
  reason: string;
  category: 'data_based' | 'calculation_based' | 'unverified_source' | 'contradiction';
}

export interface ConfrontationRevisionRound {
  executed: boolean;
  triggeredAt: string;
  objectionsSent: string[];
  verificationsRequested: string[];
  initialStance?: AnalyticalStance;
  revisedStance?: AnalyticalStance;
  summaryOfChanges: string;
  status: 'revised' | 'unchanged' | 'unavailable' | 'error';
  errorMessage?: string;
}

export interface ConfrontationReport {
  step3Executed: boolean;
  step4Executed: boolean;
  geminiAvailableForConfrontation: boolean;
  agreements: string[];
  disagreements: ConfrontationDisagreementItem[];
  acceptedFromGemini: string[];
  rejectedFromGemini: ConfrontationRejectedClaim[];
  objectionsForGemini?: string[];
  requestedVerifications?: string[];
  revisionRound?: ConfrontationRevisionRound;
  validationChecks: Array<{ check: string; passed: boolean; detail: string }>;
  confidenceInflationBlocked: boolean;
  confidenceAdjustmentReason: string;
  finalConfidenceScore: number;
  finalUncertaintyScore: number;
}

export interface CollaborativeStepTrace {
  stepNumber: 1 | 2 | 3 | 4 | 5;
  title: string;
  actor: 'GREENS IA' | 'GEMINI' | 'GREENS IA + GEMINI';
  status: 'completed' | 'unavailable' | 'blocked';
  detail: string;
}

export type AiRoleId =
  | 'macro'
  | 'fundamental'
  | 'technical'
  | 'news_events'
  | 'risk'
  | 'critique'
  | 'validator'
  | 'orchestrator';

export interface AiRoleDefinition {
  id: AiRoleId;
  title: string;
  shortTitle: string;
  responsibility: string;
  validationCriteria: string[];
  supportsDeterministic: boolean;
  supportsLlm: boolean;
}

export interface AiRoleReport {
  roleId: AiRoleId;
  title: string;
  responsibility: string;
  engineType: 'deterministic_local' | 'gemini_shared_llm';
  providerLabel: string;
  modelName: string;
  sharedModelDisclosure: string | null;
  stance: AnalyticalStance;
  observations: string[];
  facts: string[];
  sources: string[];
  assumptions: string[];
  risks: string[];
  uncertainties: string[];
  conclusion: string;
  validationChecks: string[];
  status: 'completed' | 'degraded_local';
}

export interface MultiAgentRoleAnalysisResult {
  generatedAt: string;
  totalRoles: number;
  llmEnrichedCount: number;
  deterministicCount: number;
  sharedProvider: string | null;
  sharedModelName: string | null;
  sharedModelBanner: string;
  geminiCallCount: number;
  roles: AiRoleReport[];
}

export interface ManualExternalReview {
  id: string;
  provider: 'chatgpt_free' | 'claude_free';
  analystLabel: string;
  stance: AnalyticalStance;
  summary: string;
  keyPoints: string[];
  risks: string[];
  sourceDate: string;
  importedAt: string;
  notes?: string;
  disclosure: string;
}

export interface CollaborativeAnalysisResult {
  protocolVersion: '2-agents-5-steps-v1';
  pipelineId: string;
  generatedAt: string;
  originalGeneratedAt?: string;
  analysisMode?: 'full' | 'greens_only';
  executionStatus?: AiExecutionStatus;
  fromCache?: boolean;
  cacheKeyHash?: string;
  cachedAt?: string;
  executionStrategy: 'greens_plus_gemini' | 'greens_autonomous_only' | 'blocked_validation';
  withoutSecondOpinion: boolean;
  withoutSecondOpinionReason?: string;
  budgetFcfa: 0;
  totalSpentFcfa: 0;
  steps: CollaborativeStepTrace[];
  dossierJson: MarketDossierJson;
  greensIa: GreensIaReport;
  gemini: GeminiPartnerReport;
  confrontation: ConfrontationReport;
  multiAgentRoles?: MultiAgentRoleAnalysisResult;
  finalReport: {
    headline: string;
    stance: AnalyticalStance;
    executiveConclusion: string;
    mainScenario: string;
    alternativeScenarios: string[];
    expectedDirectionOrThreshold: string;
    invalidationConditions: string[];
    majorRisks: string[];
    missingData: string[];
    dataReliability: GreensIaReport['dataReliability'];
    confidenceScore: number;
    uncertaintyScore: number;
    confidenceJustification: string;
    verifiedSources: NewsCitation[];
    disclaimer: string;
  };
}

export interface DisagreementPoint {
  dimension: string;
  greensIaPosition: string;
  geminiPosition: string;
  severity: 'Faible' | 'Modérée' | 'Forte';
}

export interface AnalysisComparison {
  comparable: boolean;
  agreementScore: number | null;
  disagreementIndex: number | null;
  stanceAligned: boolean;
  confidenceDelta: number;
  consensusSummary: string;
  disagreements: DisagreementPoint[];
  contradictorySignals: string[];
  combinedRiskScore: number | null;
  combinedUncertaintyScore: number | null;
  methodologicalNote: string;
}

export interface ScenarioQualityAssessment {
  hypothesis: string;
  interval?: OhlcvInterval | 'daily_eod' | 'fx_daily' | 'unknown';
  validationConditions: string[];
  observationHorizon: string;
  observedOutcome?: string;
  indicatorConsistencyNote?: string;
  dataQualityNote?: string;
  indicatorCoherenceRating?: 'Cohérent' | 'Partiel' | 'Incohérent';
  dataQualityRating?: 'Élevée' | 'Modérée' | 'Faible';
  scenarioRelevance?: 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente';
  analysisErrors?: string[];
}

export interface ForecastEvaluation {
  baselinePrice: number;
  baselineCurrency: string;
  baselineRecordedAt: string;
  horizonTargetDate: string;
  evaluationStatus: 'En attente' | 'Évalué' | 'Non applicable (Démo)';
  evaluatedAt?: string;
  observedPrice?: number;
  observedReturnPercent?: number;
  evaluationNote?: string;
  evaluationSource?: 'live_market_verified' | 'manual_demo_note';
  scenario?: string;
  expectedDirectionOrThreshold?: string;
  invalidationConditions?: string[];
  dataUsedSummary?: string;
  scenarioQuality?: ScenarioQualityAssessment;
}

export interface HistoricalAnalysisRecord {
  id: string;
  createdAt: string;
  symbol: string;
  assetName: string;
  region: MarketRegion;
  interval?: OhlcvInterval | 'daily_eod' | 'fx_daily' | 'unknown';
  horizon: AnalysisHorizon;
  focus: AnalysisFocus;
  customQuestion?: string;
  referencePrice: number;
  currency: string;
  isDemoPrice: boolean;
  newsDataMode: DataSourceMode;
  isDemoAnalysis: boolean;
  newsSourcesUsed: NewsCitation[];
  greensIa: ProviderAnalysisResult;
  gemini: ProviderAnalysisResult;
  comparison: AnalysisComparison;
  collaborativeReport: CollaborativeAnalysisResult;
  executionStatus?: AiExecutionStatus;
  manualReviews?: ManualExternalReview[];
  forecastEvaluation: ForecastEvaluation;
}

export interface CurrencyConversionQuote {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  source: 'static_reference' | 'live_fx';
  providerName: string;
  asOf: string;
  isDemoRate: boolean;
  isStale?: boolean;
}

export interface FxProviderStatus {
  configured: boolean;
  activeMode: 'live' | 'dev_static_fallback' | 'unavailable';
  providerName: string;
  asOf: string;
  isDemoRate: boolean;
  isStale?: boolean;
  supportedCurrencies: string[];
  parityNotes?: string[];
  message: string;
}

export interface PortfolioPosition {
  symbol: string;
  name: string;
  region: MarketRegion;
  exchange: string;
  currency: string;
  quantity: number;
  averageCostNative: number;
  averageCostUsd: number;
  valuationStatus: 'ok' | 'unavailable_live' | 'unavailable_price';
  priceSourceMode: DataSourceMode;
  valuationNote?: string;
  currentPriceNative: number | null;
  currentPriceUsd: number | null;
  fxRateUsed: number | null;
  fxTimestamp?: string;
  isDemoFxRate: boolean;
  marketValueUsd: number | null;
  unrealizedPnlUsd: number | null;
  unrealizedPnlPercent: number | null;
}

export interface PortfolioTransaction {
  id: string;
  timestamp: string;
  isSimulated: true;
  executionType: 'SIMULATION_VIRTUELLE';
  side: 'ACHAT' | 'VENTE';
  symbol: string;
  name: string;
  currency: string;
  quantity: number;
  executionPriceNative: number;
  priceSourceMode: DataSourceMode;
  fxRateUsed: number;
  isDemoFxRate: boolean;
  executionPriceUsd: number;
  totalUsd: number;
  note: string;
}

export interface VirtualPortfolioState {
  isSimulationOnly: true;
  marketValuationMode: DataSourceMode;
  hasUnavailablePositions: boolean;
  initialCashUsd: number;
  cashUsd: number;
  totalInvestedUsd: number;
  totalEquityUsd: number;
  totalPnlUsd: number;
  totalPnlPercent: number;
  reconciled?: boolean;
  reconciliationDeltaUsd?: number;
  totalTransactionsCount?: number;
  fxNotice: string;
  fxProviderStatus: FxProviderStatus;
  positions: PortfolioPosition[];
  transactions: PortfolioTransaction[];
  updatedAt: string;
}

export interface ProviderStatusItem {
  id: 'greens_ia' | 'gemini' | 'market' | 'news' | 'fx' | 'storage';
  label: string;
  envVarName: string;
  configured: boolean;
  activeMode: string;
  description: string;
}

export interface AppSettings {
  marketProviderMode: DataSourceMode;
  newsProviderMode: DataSourceMode;
  cacheTtlSeconds: number;
  defaultHorizon: AnalysisHorizon;
  defaultRegionFilter: MarketRegion | 'ALL';
  enableGeminiAnalysis: boolean;
}

export interface SettingsPayload {
  settings: AppSettings;
  providerStatuses: ProviderStatusItem[];
  exchangeCoverages: ProviderCoverageInfo[];
  rateLimit: {
    aiRequestsWindowMax: number;
    aiRequestsRemaining: number;
    windowSeconds: number;
  };
  aiGovernance?: CostGuardStatusSnapshot;
  marketQuotas?: MarketQuotaSnapshot;
}

export interface AuthStatusPayload {
  authenticated: boolean;
  /** Un compte administrateur existe (l'initialisation est alors définitivement fermée). */
  adminConfigured: boolean;
  /** L'initialisation du premier administrateur est possible pour CETTE requête (accès local). */
  setupAvailable: boolean;
  /** Raison pour laquelle l'initialisation par l'interface est fermée (si aucun admin). */
  setupBlockedReason?: string;
  /** Identifiant suggéré (INITIAL_ADMIN_USERNAME), uniquement pendant l'initialisation locale. */
  suggestedUsername?: string;
  isProduction?: boolean;
  sessionVersion: number;
  user?: {
    role: 'admin';
    username: string;
  };
}

export type TradingViewPriceType =
  | 'realtime_spot'
  | 'delayed'
  | 'end_of_day_close'
  | 'intraday';

export type TradingViewSourceStatus =
  | 'realtime'
  | 'delayed'
  | 'end_of_day'
  | 'market_closed'
  | 'unknown';

export type TradingViewComparabilityLevel =
  | 'EQUIVALENT'
  | 'PARTIAL_DIFFERENCE'
  | 'NON_COMPARABLE';

export interface TradingViewIndicatorComparisonRow {
  metric: string;
  label: string;
  tradingViewValue: number | string | null;
  greensValue: number | string | null;
  absoluteDiff: number | null;
  relativeDiffPercent: number | null;
  status: 'ALIGNED' | 'DIVERGENT' | 'UNAVAILABLE';
  note: string;
}

export interface TradingViewComparisonInput {
  symbol: string;
  exchange: string;
  currency: string;
  interval?: OhlcvInterval | 'daily_eod';
  periodLabel?: string;
  priceType: TradingViewPriceType;
  sessionDate: string;
  tradingViewPrice: number;
  tradingViewObservedAt: string;
  tradingViewStatus: TradingViewSourceStatus;
  tradingViewIndicators?: TradingViewCsvIndicatorColumns;
  greensSymbol?: string;
  greensPrice: number;
  greensProvider: string;
  greensTimestamp: string;
  greensFreshnessStatus: DataFreshnessStatus;
  greensCurrency: string;
  greensDataType?: MarketDataType;
  greensInterval?: OhlcvInterval | 'daily_eod';
  tvPeriodStart?: string;
  tvPeriodEnd?: string;
  greensPeriodStart?: string;
  greensPeriodEnd?: string;
  greensIndicators?: TechnicalIndicatorsSnapshot;
  notes?: string;
}

export interface AssetComparisonRow {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  provider: string;
  freshnessStatus: DataFreshnessStatus;
  isDemo: boolean;
  interval: OhlcvInterval | 'unknown';
  barCount: number;
  sessionDate: string | null;
  price: number;
  changePercent: number;
  periodReturnPercent: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  macdLine: number | null;
  volatilityAnnualizedPercent: number | null;
  maxDrawdownPercent: number | null;
  trendDirection: TechnicalIndicatorsSnapshot['trendDirection'];
}

export interface AssetComparisonResult {
  generatedAt: string;
  rows: AssetComparisonRow[];
  warnings: string[];
  missingSymbols: string[];
}

export interface HistoricalQualitySummary {
  totalAnalyses: number;
  realOrImportedCount: number;
  demoCount: number;
  evaluatedRealCount: number;
  pendingRealCount: number;
  relevanceCounts: {
    Pertinent: number;
    Partiel: number;
    Invalidé: number;
    'En attente': number;
  };
  indicatorCoherenceCounts: {
    Cohérent: number;
    Partiel: number;
    Incohérent: number;
    nonRenseigné: number;
  };
  dataQualityCounts: {
    Élevée: number;
    Modérée: number;
    Faible: number;
    nonRenseigné: number;
  };
  averageObservedReturnPercent: number | null;
  totalAnalysisErrorsLogged: number;
  withGeminiSecondOpinionCount: number;
  autonomousGreensOnlyCount: number;
  revisedConfrontationsCount: number;
  methodologicalNote: string;
}

export interface TradingViewComparisonRecord extends TradingViewComparisonInput {
  id: string;
  createdAt: string;
  absoluteDiff: number;
  relativeDiffPercent: number | null;
  comparable: boolean;
  comparabilityLevel: TradingViewComparabilityLevel;
  comparabilityWarnings: string[];
  explanations: string[];
  indicatorComparisons: TradingViewIndicatorComparisonRow[];
}

export type GlobalGeographicRegion =
  | 'NORTH_AMERICA'
  | 'EUROPE'
  | 'ASIA_PACIFIC'
  | 'AFRICA';

export interface ExchangeDirectoryEntry {
  code: string;
  mic: string;
  name: string;
  country: string;
  city: string;
  region: GlobalGeographicRegion;
  currency: string;
  timezone: string;
  tradingHoursLocal: string;
  isOpenNow: boolean;
  sessionStateLabel: string;
  localTimeLabel: string;
  benchmarkSymbol: string;
  benchmarkName: string;
  primaryProviderId: string;
  primaryProviderName: string;
  dataStatus: MarketDataStatus;
  statusDetail: string;
  trackedCount: number;
}

export interface ProviderAuditEntry {
  providerId: string;
  displayName: string;
  scope: string;
  tier: 'FREE_ZERO_KEY' | 'FREE_QUOTA' | 'COMMERCIAL_GATED' | 'EXCLUDED';
  dataStatus: MarketDataStatus | 'EXCLUDED';
  configured: boolean;
  displayAllowed: boolean;
  officialLimit: string;
  safetyLimit: string;
  legalNote: string;
  reason: string;
}

export interface TrackedInstrumentEntry {
  symbol: string;
  name: string;
  country: string;
  exchangeCode: string;
  exchangeName: string;
  geographicRegion: GlobalGeographicRegion;
  category: AssetCategory;
  currency: string;
  dataStatus: MarketDataStatus;
  provider: string;
  price: number | null;
  changePercent: number | null;
  sourceTimestamp: string | null;
  fetchedAt: string | null;
  asset?: MarketAsset;
  unavailableReason?: string;
}

export interface GlobalMarketsDirectoryPayload {
  generatedAt: string;
  budgetFcfa: 0;
  exchanges: ExchangeDirectoryEntry[];
  providers: ProviderAuditEntry[];
  instruments: TrackedInstrumentEntry[];
  liveFxAssets: MarketAsset[];
  quotas: MarketQuotaSnapshot;
  summary: {
    totalExchanges: number;
    connectedExchangesCount?: number;
    northAmericaCount: number;
    europeCount: number;
    asiaPacificCount: number;
    africaCount: number;
    liveProvidersCount: number;
    liveFxCount: number;
    realInstrumentsCount?: number;
    importedInstrumentsCount?: number;
    demoInstrumentsCount?: number;
    trackedInstrumentsCount: number;
  };
}

export interface AiDiagnosticProviderItem {
  id: 'greens_ia' | 'gemini';
  label: string;
  providerType: 'greens_quantitative_engine' | 'gemini_partner';
  configured: boolean;
  enabled: boolean;
  modelName: string;
  status: 'operational' | 'disabled' | 'not_configured' | 'quota_exhausted' | 'error';
  errorCode?: string;
  message: string;
  latencyMs: number;
  checkedAt: string;
  costFcfa: number;
}

export type GeminiConnectionStatus =
  | 'connected'
  | 'not_configured'
  | 'disabled'
  | 'quota_exhausted'
  | 'model_unavailable'
  | 'network_error'
  | 'config_error'
  | 'error';

export interface AiConnectivityTestResult {
  testedAt: string;
  provider?: string;
  requestedModel?: string;
  actualModel?: string;
  attemptedModels?: string[];
  connectionStatus?: GeminiConnectionStatus;
  executionStatus?: AiExecutionStatus;
  freeTierVerified?: boolean;
  overallStatus: 'operational' | 'unavailable' | 'error';
  geminiLiveCallExecuted: boolean;
  geminiSucceeded: boolean;
  modelName: string;
  responsePreview?: string;
  errorCode?: string;
  message: string;
  latencyMs: number;
  budgetFcfa: number;
  providers: AiDiagnosticProviderItem[];
}

export interface FundamentalMetricValue {
  label: string;
  value: number | null;
  unit: string;
  currency: string | null;
  period: string | null;
  filedAt: string | null;
  source: string;
  formatted: string;
}

export interface FundamentalMetricsSnapshot {
  symbol: string;
  entityName: string | null;
  cik: string | null;
  available: boolean;
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE' | 'ERROR';
  provider: string;
  currency: string | null;
  fiscalPeriod: string | null;
  filedAt: string | null;
  fetchedAt: string;
  sourceUrl: string | null;
  note: string;
  metrics: {
    revenue: FundamentalMetricValue;
    revenueGrowthYoY: FundamentalMetricValue;
    netIncome: FundamentalMetricValue;
    netMarginPct: FundamentalMetricValue;
    operatingIncome: FundamentalMetricValue;
    longTermDebt: FundamentalMetricValue;
    cashAndEquivalents: FundamentalMetricValue;
    operatingCashFlow: FundamentalMetricValue;
    freeCashFlow: FundamentalMetricValue;
    stockholdersEquity: FundamentalMetricValue;
    totalAssets: FundamentalMetricValue;
    debtToEquity: FundamentalMetricValue;
    roePct: FundamentalMetricValue;
    roaPct: FundamentalMetricValue;
    epsDiluted: FundamentalMetricValue;
    dividendsPaid: FundamentalMetricValue;
  };
}

export interface MacroIndicatorEntry {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  asOf: string | null;
  previousValue: number | null;
  change: number | null;
  provider: string;
  sourceUrl: string;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  note?: string;
}

export interface MacroSnapshot {
  fetchedAt: string;
  cached: boolean;
  indicators: MacroIndicatorEntry[];
  keyFxRates: Array<{
    symbol: string;
    price: number;
    changePercent: number;
    currency: string;
    provider: string;
    asOf: string | null;
  }>;
  disclaimer: string;
}

export interface RiskFactorContribution {
  id: string;
  label: string;
  weight: number;
  rawScore: number | null;
  weightedScore: number;
  available: boolean;
  evidence: string;
}

export interface RiskScoreReport {
  overallScore: number;
  level: 'Faible' | 'Modéré' | 'Élevé' | 'Très élevé';
  dataCoveragePct: number;
  isIncomplete: boolean;
  factors: RiskFactorContribution[];
  disclaimer: string;
}

export interface ReturnScenario {
  case: 'bullish' | 'central' | 'bearish';
  label: string;
  minReturnPct: number;
  expectedReturnPct: number;
  maxReturnPct: number;
  hypotheses: string[];
  favorableFactors: string[];
  invalidationRisks: string[];
}

export interface HorizonReturnScenarios {
  horizon: AnalysisHorizon;
  label: string;
  tradingDays: number;
  scenarios: ReturnScenario[];
}

export interface ReturnScenariosReport {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
  barsUsed: number;
  minimumBarsRequired: number;
  referencePeriodStart: string | null;
  referencePeriodEnd: string | null;
  currency: string;
  annualizedDriftPct: number | null;
  annualizedVolatilityPct: number | null;
  horizons: HorizonReturnScenarios[];
  reason?: string;
  disclaimer: string;
}

export interface RiskReturnComparisonRow {
  symbol: string;
  name: string;
  exchangeCode: string;
  sector: string;
  currency: string;
  dataStatus: MarketDataStatus;
  price: number | null;
  historicalReturnPct: number | null;
  volatilityPct: number | null;
  maxDrawdownPct: number | null;
  riskScore: number | null;
  riskLevel: RiskScoreReport['level'] | null;
  centralMediumTermReturnPct: number | null;
  relativeToBenchmarkPct: number | null;
  benchmarkSymbol: string;
  barsUsed: number;
}

export interface CompanyAnalysisSheet {
  symbol: string;
  name: string;
  exchangeCode: string;
  exchangeName: string;
  country: string;
  region: MarketRegion;
  geographicRegion: GlobalGeographicRegion;
  sector: string;
  currency: string;
  category: AssetCategory;
  generatedAt: string;
  dataStatus: MarketDataStatus;
  isDemo: boolean;
  quote: MarketAsset | null;
  unavailableReason?: string;
  technical: TechnicalIndicatorsSnapshot;
  fundamentals: FundamentalMetricsSnapshot;
  macro: MacroSnapshot;
  riskScore: RiskScoreReport;
  returnScenarios: ReturnScenariosReport;
  linkedNews: NewsArticle[];
  relatedAlerts: MarketAlert[];
  pastAnalyses: Array<{
    id: string;
    createdAt: string;
    horizon: AnalysisHorizon;
    stance: AnalyticalStance;
    confidenceScore: number;
    executionStatus?: AiExecutionStatus;
  }>;
  disclaimer: string;
}

export type AlertType =
  | 'price_anomaly'
  | 'volume_spike'
  | 'volatility_regime'
  | 'trend_break'
  | 'sma_deviation'
  | 'benchmark_divergence'
  | 'unusual_move'
  | 'correlation_shift'
  | 'major_news'
  | 'fundamental_event'
  | 'stale_data'
  | 'provider_unavailable';

export type AlertSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type AlertStatus = 'new' | 'acknowledged' | 'resolved';

export interface MarketAlert {
  id: string;
  dedupeKey: string;
  type: AlertType;
  severity: AlertSeverity;
  symbol: string | null;
  assetName: string | null;
  origin: string;
  createdAt: string;
  updatedAt: string;
  triggerData: Record<string, string | number | boolean | null>;
  explanation: string;
  linkedAnalysisId: string | null;
  status: AlertStatus;
  occurrenceCount: number;
}

export interface SurveillanceConfig {
  enabled: boolean;
  marketIntervalMinutes: number;
  newsIntervalMinutes: number;
  macroIntervalMinutes: number;
  scanIntervalMinutes: number;
  zScoreThreshold: number;
  volatilityRatioThreshold: number;
  volumeSpikeRatioThreshold: number;
  benchmarkDivThresholdPct: number;
  correlationShiftThreshold: number;
  staleDataMaxHours: number;
  autoAnalyzeHighSeverity: boolean;
  autoGeminiOnCritical: boolean;
}

export interface SurveillanceJobRecord {
  id: string;
  jobType: 'markets_sync' | 'news_sync' | 'macro_sync' | 'anomaly_scan';
  status: 'completed' | 'failed' | 'interrupted' | 'running' | 'skipped';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  itemsProcessed: number;
  alertsGenerated: number;
  analysesTriggered: number;
  error?: string;
}

export interface SurveillanceStatusSnapshot {
  health: 'healthy' | 'degraded' | 'paused';
  schedulerRunning: boolean;
  config: SurveillanceConfig;
  inFlightJobs: string[];
  lastRunByJob: Record<string, string | null>;
  nextRunByJob: Record<string, string | null>;
  missedJobsOnStartup: string[];
  recoveredInterruptedCount: number;
  totalAnalysesTriggered: number;
  newAlertsCount: number;
  totalAlertsCount: number;
  recentJobs: SurveillanceJobRecord[];
}

export interface FinancialCalendarEvent {
  id: string;
  title: string;
  eventType: 'earnings' | 'central_bank' | 'economic' | 'dividend' | 'corporate' | 'manual';
  date: string;
  symbol: string | null;
  countryOrZone: string;
  importance: NewsImportanceLevel;
  source: string;
  url: string | null;
  isManual: boolean;
  notes?: string;
}

export interface SectorAnalysisRow {
  sector: string;
  assetsCount: number;
  realAssetsCount: number;
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
  averageReturnPct: number | null;
  averageVolatilityPct: number | null;
  averageRiskScore: number | null;
  symbols: string[];
  note: string;
}

export interface CurrencyAnalysisRow {
  symbol: string;
  label: string;
  base: string;
  quote: string;
  rate: number | null;
  changePercent: number | null;
  return1mPct: number | null;
  volatilityPct: number | null;
  provider: string;
  asOf: string | null;
  status: MarketDataStatus;
  impactNote: string;
  isDerived?: boolean;
}

export interface PortfolioAnalyticsReport {
  generatedAt: string;
  isSimulationOnly: true;
  totalEquityUsd: number;
  cashWeightPct: number;
  investedWeightPct: number;
  totalReturnPct: number;
  annualizedVolatilityPct: number | null;
  maxDrawdownPct: number | null;
  hhiConcentration: number | null;
  concentrationLabel: string;
  globalRiskScore: number | null;
  benchmarkSymbol: string;
  benchmarkReturnPct: number | null;
  relativeReturnPct: number | null;
  allocations: {
    bySector: Array<{ label: string; weightPct: number; valueUsd: number }>;
    byRegion: Array<{ label: string; weightPct: number; valueUsd: number }>;
    byCurrency: Array<{ label: string; weightPct: number; valueUsd: number }>;
  };
  correlationMatrix: {
    symbols: string[];
    values: Array<Array<number | null>>;
    note: string;
  };
  notes: string[];
}

export type BacktestStrategyId = 'sma_crossover' | 'rsi_mean_reversion' | 'macd_crossover';

export interface BacktestRequest {
  symbol: string;
  strategy: BacktestStrategyId;
  initialCapital: number;
  feeBps: number;
  slippageBps: number;
}

export interface BacktestTrade {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  returnPct: number;
  pnl: number;
  signalReason: string;
}

export interface BacktestResult {
  symbol: string;
  strategy: BacktestStrategyId;
  strategyLabel: string;
  currency: string;
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  cagrPct: number | null;
  maxDrawdownPct: number;
  historicalSharpeRatio: number | null;
  sortinoRatio: number | null;
  profitFactor: number | null;
  profitFactorNote?: string;
  openPositionAtEnd: boolean;
  reproducibilityKey: string;
  winRatePct: number | null;
  tradesCount: number;
  feeBps: number;
  slippageBps: number;
  barsTested: number;
  periodStart: string;
  periodEnd: string;
  executionModel: string;
  benchmark: {
    label: string;
    finalEquity: number;
    totalReturnPct: number;
    maxDrawdownPct: number;
  };
  equityCurve: Array<{
    date: string;
    strategyEquity: number;
    benchmarkEquity: number;
  }>;
  trades: BacktestTrade[];
  disclaimer: string;
}
