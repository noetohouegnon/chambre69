import type {
  AIAnalysisRequest,
  AfricanMarketsPayload,
  AiConnectivityTestResult,
  AiRoleDefinition,
  AlertSeverity,
  AlertStatus,
  AlertType,
  AnalyticalStance,
  AppSettings,
  AssetCategory,
  AssetComparisonResult,
  AuthStatusPayload,
  BacktestRequest,
  BacktestResult,
  CompanyAnalysisSheet,
  CostGuardStatusSnapshot,
  CurrencyAnalysisRow,
  FinancialCalendarEvent,
  GlobalGeographicRegion,
  GlobalMarketsDirectoryPayload,
  HistoricalAnalysisRecord,
  HistoricalQualitySummary,
  ImportedOhlcvDataset,
  MacroSnapshot,
  ManualExternalReview,
  MarketAlert,
  MarketAsset,
  MarketOverviewPayload,
  MarketRegion,
  NewsFeedPayload,
  NewsImportanceLevel,
  OhlcvInterval,
  PortfolioAnalyticsReport,
  RiskReturnComparisonRow,
  SectorAnalysisRow,
  SettingsPayload,
  SurveillanceConfig,
  SurveillanceJobRecord,
  SurveillanceStatusSnapshot,
  TechnicalIndicatorsSnapshot,
  TradingViewComparisonInput,
  TradingViewComparisonRecord,
  VirtualPortfolioState,
} from '../shared/types.ts';

export interface AiCacheStats {
  size: number;
  maxEntries: number;
  ttlSeconds: number;
  hits: number;
  misses: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ImportCsvRequestBody {
  symbol?: string;
  name?: string;
  exchange?: string;
  exchangeCode?: string;
  country?: string;
  region?: MarketRegion;
  geographicRegion?: GlobalGeographicRegion;
  category?: AssetCategory;
  currency?: string;
  interval?: OhlcvInterval;
  timezone?: string;
  sourceLabel?: string;
  fileName?: string;
  notes?: string;
  csvText: string;
}

// Jeton de session signé HMAC : conservé en mémoire et dans sessionStorage (effacé à la
// fermeture de l'onglet, jamais dans localStorage). Aucun mot de passe n'est stocké.
const SESSION_TOKEN_KEY = 'greens.session';
function readStoredToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}
function persistToken(token: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (token) window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // stockage indisponible : le jeton reste en mémoire uniquement
  }
}
export interface MonitoringApiResponse {
  generatedAt: string;
  alerts: string[];
  providers: Array<{ id: string; name: string; status: string; detail?: string; latestDataAt?: string }>;
  runtime: {
    startedAt: string;
    uptimeSeconds: number;
    memoryMb: { rss: number; heapUsed: number };
    totalRequests: number;
    total5xx: number;
    routes: Array<{ route: string; count: number; avgMs: number; p95Ms: number; errors5xx: number }>;
    recentErrors: Array<{ at: string; route: string; status: number; message: string }>;
  };
}

export interface WalkForwardApiResponse {
  generatedAt: string;
  reports: Array<{
    symbol: string;
    category: string;
    evaluations: number;
    directionalCalls: number;
    directionalAccuracyPct: number | null;
    naiveAlwaysUpAccuracyPct: number | null;
    binomialPValue: number | null;
    stabilityRangePct: number | null;
    verdict: string;
    calibration: { applicable: false; reason: string };
    limitations: string[];
  }>;
  skipped: Array<{ symbol: string; reason: string }>;
  byCategory: Record<string, { assets: number; calls: number; hits: number; accuracyPct: number | null }>;
}

let memoryAuthToken: string | null = readStoredToken();
function setToken(token: string | null): void {
  memoryAuthToken = token;
  persistToken(token);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };

  if (memoryAuthToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const response = await fetch(url, {
    ...init,
    headers,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    code?: string;
  };

  if (!response.ok) {
    throw new ApiError(
      payload.error || payload.message || `Erreur serveur (HTTP ${response.status}).`,
      response.status,
      payload.code
    );
  }

  return payload as T;
}

export const apiClient = {
  setAuthToken: (token: string | null) => {
    setToken(token);
  },
  getAuthToken: () => memoryAuthToken,

  getAuthStatus: () => requestJson<AuthStatusPayload>('/api/auth/status'),
  setupAdmin: async (username: string, password: string) => {
    const res = await requestJson<{ token: string; status: AuthStatusPayload }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setToken(res.token);
    return res;
  },
  login: async (username: string, password: string) => {
    const res = await requestJson<{ token: string; status: AuthStatusPayload }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setToken(res.token);
    return res;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await requestJson<{ ok: boolean; token: string; status: AuthStatusPayload }>(
      '/api/auth/change-password',
      { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }
    );
    setToken(res.token);
    return res;
  },
  logout: async () => {
    try {
      await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setToken(null);
    }
  },
  logoutAll: async () => {
    try {
      return await requestJson<{ ok: boolean; sessionVersion: number }>('/api/auth/logout-all', {
        method: 'POST',
      });
    } finally {
      setToken(null);
    }
  },

  getGlobalOverview: () => requestJson<MarketOverviewPayload>('/api/markets/overview'),
  getAfricanMarkets: () => requestJson<AfricanMarketsPayload>('/api/markets/africa'),
  getMarketsDirectory: () => requestJson<GlobalMarketsDirectoryPayload>('/api/markets/directory'),
  getAllAssets: () =>
    requestJson<{ mode: string; isDemo: boolean; assets: MarketAsset[] }>('/api/markets/assets'),
  compareAssets: (symbols: string[]) =>
    requestJson<AssetComparisonResult>(
      `/api/markets/compare?symbols=${encodeURIComponent(symbols.join(','))}`
    ),
  fetchImportedDatasets: () =>
    requestJson<{ datasets: ImportedOhlcvDataset[] }>('/api/markets/imported'),
  importMarketCsv: (body: ImportCsvRequestBody) =>
    requestJson<{
      dataset: ImportedOhlcvDataset;
      asset: MarketAsset;
      indicators: TechnicalIndicatorsSnapshot;
    }>('/api/markets/import-csv', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteImportedDataset: (symbol: string) =>
    requestJson<{ ok: boolean }>(`/api/markets/imported/${encodeURIComponent(symbol)}`, {
      method: 'DELETE',
    }),
  getNews: (
    region: MarketRegion | 'ALL' = 'ALL',
    filters?: { category?: string; importance?: string; q?: string; country?: string; market?: string }
  ) => {
    const params = new URLSearchParams({ region });
    if (filters?.category && filters.category !== 'ALL') params.set('category', filters.category);
    if (filters?.importance && filters.importance !== 'ALL') params.set('importance', filters.importance);
    if (filters?.q?.trim()) params.set('q', filters.q.trim());
    if (filters?.country?.trim()) params.set('country', filters.country.trim());
    if (filters?.market?.trim()) params.set('market', filters.market.trim());
    return requestJson<NewsFeedPayload>(`/api/news?${params.toString()}`);
  },
  getMacroSnapshot: () => requestJson<MacroSnapshot>('/api/markets/macro'),
  getCompanySheet: (symbol: string) =>
    requestJson<CompanyAnalysisSheet>(`/api/markets/assets/${encodeURIComponent(symbol)}/sheet`),
  runAiAnalysis: (body: AIAnalysisRequest) =>
    requestJson<{
      record: HistoricalAnalysisRecord;
      rateLimit: SettingsPayload['rateLimit'];
      aiGovernance?: CostGuardStatusSnapshot;
    }>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runGeminiOnAnalysis: (id: string) =>
    requestJson<{
      record: HistoricalAnalysisRecord;
      rateLimit: SettingsPayload['rateLimit'];
      aiGovernance?: CostGuardStatusSnapshot;
    }>(`/api/analyses/${encodeURIComponent(id)}/run-gemini`, {
      method: 'POST',
    }),
  reviseAnalysis: (id: string) =>
    requestJson<{
      record: HistoricalAnalysisRecord;
      rateLimit: SettingsPayload['rateLimit'];
      aiGovernance?: CostGuardStatusSnapshot;
    }>(`/api/analyses/${encodeURIComponent(id)}/revise`, {
      method: 'POST',
    }),
  addManualReview: (
    analysisId: string,
    body: {
      provider: 'chatgpt_free' | 'claude_free';
      analystLabel?: string;
      stance: AnalyticalStance;
      summary: string;
      keyPoints: string[];
      risks: string[];
      sourceDate: string;
      notes?: string;
    }
  ) =>
    requestJson<{ review: ManualExternalReview; record: HistoricalAnalysisRecord }>(
      `/api/analyses/${encodeURIComponent(analysisId)}/manual-reviews`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  deleteManualReview: (analysisId: string, reviewId: string) =>
    requestJson<{ ok: boolean; record: HistoricalAnalysisRecord }>(
      `/api/analyses/${encodeURIComponent(analysisId)}/manual-reviews/${encodeURIComponent(reviewId)}`,
      { method: 'DELETE' }
    ),
  testAiConnectivity: () =>
    requestJson<AiConnectivityTestResult>('/api/ai/test', {
      method: 'POST',
    }),
  getAiStatus: () =>
    requestJson<{
      costGuard: CostGuardStatusSnapshot;
      protocol: '2-agents-5-steps-v1';
      multiAgentExecutionMode: 'quota_saver' | 'full';
      cache?: AiCacheStats;
      roleDefinitions?: AiRoleDefinition[];
      geminiVerification?: {
        configured: boolean;
        verified: boolean;
        modelName: string;
        checkedAt: string;
        reason: string;
        cached?: boolean;
      };
    }>('/api/ai/status'),
  listAnalyses: (limit = 50, offset = 0) =>
    requestJson<{
      analyses: HistoricalAnalysisRecord[];
      qualitySummary?: HistoricalQualitySummary;
      total?: number;
      limit?: number;
      offset?: number;
      hasMore?: boolean;
    }>(`/api/analyses?limit=${limit}&offset=${offset}`),
  evaluateAnalysis: (
    id: string,
    body: {
      observedPrice?: number;
      evaluationNote?: string;
      observedOutcome?: string;
      scenarioRelevance?: 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente';
      indicatorCoherenceRating?: 'Cohérent' | 'Partiel' | 'Incohérent';
      dataQualityRating?: 'Élevée' | 'Modérée' | 'Faible';
      analysisErrors?: string[];
    }
  ) =>
    requestJson<{ record: HistoricalAnalysisRecord }>(
      `/api/analyses/${encodeURIComponent(id)}/evaluate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  deleteAnalysis: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/analyses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getPortfolio: (limit = 50, offset = 0) =>
    requestJson<VirtualPortfolioState>(`/api/portfolio?limit=${limit}&offset=${offset}`),
  placeVirtualOrder: (body: { symbol: string; side: 'ACHAT' | 'VENTE'; quantity: number }) =>
    requestJson<VirtualPortfolioState>('/api/portfolio/order', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resetPortfolio: (seedDefaults = false) =>
    requestJson<VirtualPortfolioState>('/api/portfolio/reset', {
      method: 'POST',
      body: JSON.stringify({ seedDefaults }),
    }),
  getSettings: () => requestJson<SettingsPayload>('/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  listTradingViewComparisons: (limit = 50, offset = 0) =>
    requestJson<{
      comparisons: TradingViewComparisonRecord[];
      total?: number;
      limit?: number;
      offset?: number;
      hasMore?: boolean;
    }>(`/api/comparisons/tradingview?limit=${limit}&offset=${offset}`),
  createTradingViewComparison: (body: TradingViewComparisonInput) =>
    requestJson<{ record: TradingViewComparisonRecord }>('/api/comparisons/tradingview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createTradingViewComparisonFromCsv: (body: ImportCsvRequestBody) =>
    requestJson<{
      record: TradingViewComparisonRecord;
      tvIndicators: TechnicalIndicatorsSnapshot;
      tvDataset: ImportedOhlcvDataset;
    }>('/api/comparisons/tradingview/from-csv', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteTradingViewComparison: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/comparisons/tradingview/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getSurveillanceStatus: () =>
    requestJson<SurveillanceStatusSnapshot>('/api/surveillance/status'),
  runSurveillanceNow: () =>
    requestJson<{ jobs: SurveillanceJobRecord[]; status: SurveillanceStatusSnapshot }>(
      '/api/surveillance/run-now',
      { method: 'POST' }
    ),
  updateSurveillanceConfig: (patch: Partial<SurveillanceConfig>) =>
    requestJson<{ config: SurveillanceConfig; status: SurveillanceStatusSnapshot }>(
      '/api/surveillance/config',
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  getAlerts: (filters?: {
    status?: AlertStatus | 'all';
    severity?: AlertSeverity | 'all';
    type?: AlertType | 'all';
    symbol?: string;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.severity && filters.severity !== 'all') params.set('severity', filters.severity);
    if (filters?.type && filters.type !== 'all') params.set('type', filters.type);
    if (filters?.symbol) params.set('symbol', filters.symbol);
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return requestJson<{ alerts: MarketAlert[]; newAlertsCount: number; total: number }>(
      `/api/alerts${qs ? `?${qs}` : ''}`
    );
  },
  updateAlertStatus: (id: string, status: AlertStatus) =>
    requestJson<{ alert: MarketAlert }>(`/api/alerts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  resolveAllAlerts: () =>
    requestJson<{ ok: boolean; resolvedCount: number }>('/api/alerts/resolve-all', {
      method: 'POST',
    }),
  getRiskReturnTable: () =>
    requestJson<{ generatedAt: string; rows: RiskReturnComparisonRow[] }>('/api/analytics/risk-return'),
  getSectorAnalysis: () =>
    requestJson<{ generatedAt: string; sectors: SectorAnalysisRow[] }>('/api/analytics/sectors'),
  getCurrencyAnalysis: () =>
    requestJson<{ generatedAt: string; currencies: CurrencyAnalysisRow[] }>('/api/analytics/currencies'),
  getFinancialCalendar: () =>
    requestJson<{ generatedAt: string; events: FinancialCalendarEvent[]; note: string }>(
      '/api/analytics/calendar'
    ),
  addManualCalendarEvent: (body: {
    title: string;
    eventType: FinancialCalendarEvent['eventType'];
    date: string;
    symbol?: string | null;
    countryOrZone?: string;
    importance?: NewsImportanceLevel;
    source?: string;
    notes?: string;
  }) =>
    requestJson<{ event: FinancialCalendarEvent }>('/api/analytics/calendar', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteManualCalendarEvent: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/analytics/calendar/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getPortfolioAnalytics: () =>
    requestJson<PortfolioAnalyticsReport>('/api/portfolio/analytics'),
  getMonitoring: () => requestJson<MonitoringApiResponse>('/api/monitoring'),
  downloadBackup: () =>
    requestJson<{ createdAt: string; integrity: { algorithm: string; hash: string } }>('/api/admin/backup'),
  runWalkForward: (body: { symbol: string; horizonBars?: number; stepBars?: number }) =>
    requestJson<WalkForwardApiResponse>('/api/ai/walk-forward', { method: 'POST', body: JSON.stringify(body) }),
  compareBacktests: (body: Omit<BacktestRequest, 'strategy'>) =>
    requestJson<{
      symbol: string;
      dataSource: string;
      isDemo: boolean;
      results: BacktestResult[];
      errors: Array<{ strategy: string; error: string }>;
    }>('/api/analytics/backtest/compare', { method: 'POST', body: JSON.stringify(body) }),
  runBacktest: (body: BacktestRequest) =>
    requestJson<BacktestResult>('/api/analytics/backtest', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
