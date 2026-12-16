import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  Compass,
  Eye,
  EyeOff,
  LayoutGrid,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  AfricanMarketsPayload,
  AiConnectivityTestResult,
  AiRoleDefinition,
  AnalysisFocus,
  AnalysisHorizon,
  AnalyticalStance,
  AppSettings,
  AuthStatusPayload,
  CostGuardStatusSnapshot,
  GlobalMarketsDirectoryPayload,
  HistoricalAnalysisRecord,
  HistoricalQualitySummary,
  ImportedOhlcvDataset,
  MacroSnapshot,
  MarketAsset,
  MarketOverviewPayload,
  MarketRegion,
  NewsFeedPayload,
  PortfolioAnalyticsReport,
  SettingsPayload,
  TradingViewComparisonInput,
  TradingViewComparisonRecord,
  VirtualPortfolioState,
} from './shared/types.ts';
import {
  ApiError,
  apiClient,
  type AiCacheStats,
  type ImportCsvRequestBody,
} from './client/api.ts';
import { formatPercent, formatPrice, formatUsd } from './client/formatters.ts';
import { GlobalOverviewView } from './components/GlobalOverviewView.tsx';
import { GlobalMarketsWorkspace } from './components/GlobalMarketsWorkspace.tsx';
import { AfricanMarketsView } from './components/AfricanMarketsView.tsx';
import { CompanyAnalysisSheet } from './components/CompanyAnalysisSheet.tsx';
import { AnalyticsSuiteView } from './components/AnalyticsSuiteView.tsx';
import { SurveillanceAndAlertsView } from './components/SurveillanceAndAlertsView.tsx';
import { NewsFeedView } from './components/NewsFeedView.tsx';
import { AiWorkspaceView } from './components/AiWorkspaceView.tsx';
import { AiGovernancePanel } from './components/AiGovernancePanel.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { PortfolioSimulatorView } from './components/PortfolioSimulatorView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { TradingViewComparisonPanel } from './components/TradingViewComparisonPanel.tsx';

type MainTab = 'vue' | 'marches' | 'portefeuille' | 'ia' | 'decouvrir';
type MarketsSubTab = 'global' | 'africa' | 'sheet' | 'analytics' | 'tradingview';
type AiSubTab = 'workspace' | 'governance' | 'history';
type DiscoverSubTab = 'news' | 'surveillance' | 'settings';

const BOTTOM_TABS: Array<{ id: MainTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'vue', label: 'Vue', icon: LayoutGrid },
  { id: 'marches', label: 'Marchés', icon: TrendingUp },
  { id: 'portefeuille', label: 'Portefeuille', icon: Wallet },
  { id: 'ia', label: 'Intelligence IA', icon: Sparkles },
  { id: 'decouvrir', label: 'Découvrir', icon: Compass },
];

function getTodayFrenchLabel(): string {
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('vue');
  const [marketsSubTab, setMarketsSubTab] = useState<MarketsSubTab>('global');
  const [aiSubTab, setAiSubTab] = useState<AiSubTab>('workspace');
  const [discoverSubTab, setDiscoverSubTab] = useState<DiscoverSubTab>('news');

  const [hideBalance, setHideBalance] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [overview, setOverview] = useState<MarketOverviewPayload | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [africa, setAfrica] = useState<AfricanMarketsPayload | null>(null);
  const [africaLoading, setAfricaLoading] = useState(true);
  const [africaError, setAfricaError] = useState<string | null>(null);

  const [directory, setDirectory] = useState<GlobalMarketsDirectoryPayload | null>(null);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  const [allAssets, setAllAssets] = useState<MarketAsset[]>([]);

  const [newsRegion, setNewsRegion] = useState<MarketRegion | 'ALL'>('ALL');
  const [news, setNews] = useState<NewsFeedPayload | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState<string | null>(null);

  const [selectedSymbol, setSelectedSymbol] = useState<string>('EURUSD');
  const [currentAnalysis, setCurrentAnalysis] = useState<HistoricalAnalysisRecord | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [runningGeminiStep, setRunningGeminiStep] = useState(false);
  const [revisingAnalysis, setRevisingAnalysis] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [connectivityTest, setConnectivityTest] = useState<AiConnectivityTestResult | null>(null);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestError, setAiTestError] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoricalAnalysisRecord[]>([]);
  const [qualitySummary, setQualitySummary] = useState<HistoricalQualitySummary | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [portfolio, setPortfolio] = useState<VirtualPortfolioState | null>(null);
  const [portfolioLoading, setPortfolioLoading] = useState(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);

  const [settingsData, setSettingsData] = useState<SettingsPayload | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [aiGovernance, setAiGovernance] = useState<CostGuardStatusSnapshot | null>(null);
  const [aiCacheStats, setAiCacheStats] = useState<AiCacheStats | null>(null);
  const [aiRoleDefinitions, setAiRoleDefinitions] = useState<AiRoleDefinition[]>([]);
  const [multiAgentExecutionMode, setMultiAgentExecutionMode] = useState<'quota_saver' | 'full'>(
    'quota_saver'
  );
  const [aiGovernanceLoading, setAiGovernanceLoading] = useState(false);
  const [togglingGemini, setTogglingGemini] = useState(false);

  const [macroSnapshot, setMacroSnapshot] = useState<MacroSnapshot | null>(null);
  const [portfolioAnalytics, setPortfolioAnalytics] = useState<PortfolioAnalyticsReport | null>(
    null
  );
  const [newAlertsCount, setNewAlertsCount] = useState<number>(0);
  const [sheetSymbol, setSheetSymbol] = useState<string>('EURUSD');

  const [importedDatasets, setImportedDatasets] = useState<ImportedOhlcvDataset[]>([]);
  const [comparisons, setComparisons] = useState<TradingViewComparisonRecord[]>([]);
  const [comparisonsLoading, setComparisonsLoading] = useState(false);
  const [comparisonsError, setComparisonsError] = useState<string | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const pendingActionRef = useRef<{
    action: () => Promise<void>;
    resolve: () => void;
    reject: (err: unknown) => void;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const payload = await apiClient.getGlobalOverview();
      setOverview(payload);
    } catch (err: unknown) {
      setOverviewError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadAfrica = useCallback(async () => {
    setAfricaLoading(true);
    setAfricaError(null);
    try {
      const payload = await apiClient.getAfricanMarkets();
      setAfrica(payload);
    } catch (err: unknown) {
      setAfricaError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setAfricaLoading(false);
    }
  }, []);

  const loadAssets = useCallback(async () => {
    try {
      const res = await apiClient.getAllAssets();
      setAllAssets(res.assets);
    } catch {
      // Garde les actifs en cache si erreur temporaire
    }
  }, []);

  const loadImportedDatasets = useCallback(async () => {
    try {
      const res = await apiClient.fetchImportedDatasets();
      setImportedDatasets(res.datasets);
    } catch {
      // Silencieux si aucune série importée
    }
  }, []);

  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    setDirectoryError(null);
    try {
      const payload = await apiClient.getMarketsDirectory();
      setDirectory(payload);
    } catch (err: unknown) {
      setDirectoryError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setDirectoryLoading(false);
    }
  }, []);

  const loadNews = useCallback(async (region: MarketRegion | 'ALL') => {
    setNewsLoading(true);
    setNewsError(null);
    try {
      const payload = await apiClient.getNews(region);
      setNews(payload);
    } catch (err: unknown) {
      setNewsError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setNewsLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiClient.listAnalyses();
      setHistory(res.analyses);
      setQualitySummary(res.qualitySummary ?? null);
      if (res.analyses.length > 0 && !currentAnalysis) {
        setCurrentAnalysis(res.analyses[0]);
      }
    } catch {
      // Silencieux si aucune archive
    } finally {
      setHistoryLoading(false);
    }
  }, [currentAnalysis]);

  const loadMacro = useCallback(async () => {
    try {
      const snap = await apiClient.getMacroSnapshot();
      setMacroSnapshot(snap);
    } catch {
      // Conserve l'état macro précédent en cas d'indisponibilité réseau
    }
  }, []);

  const loadSurveillanceBadge = useCallback(async () => {
    try {
      const st = await apiClient.getSurveillanceStatus();
      setNewAlertsCount(st.newAlertsCount ?? 0);
    } catch {
      // Silencieux si indisponible
    }
  }, []);

  const loadPortfolio = useCallback(async () => {
    setPortfolioLoading(true);
    setPortfolioError(null);
    try {
      const res = await apiClient.getPortfolio();
      setPortfolio(res);
      apiClient
        .getPortfolioAnalytics()
        .then(setPortfolioAnalytics)
        .catch(() => {});
    } catch (err: unknown) {
      setPortfolioError(err instanceof Error ? err.message : 'Erreur portefeuille');
    } finally {
      setPortfolioLoading(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const res = await apiClient.getSettings();
      setSettingsData(res);
      if (res.aiGovernance) {
        setAiGovernance(res.aiGovernance);
      }
      setNewsRegion(res.settings.defaultRegionFilter);
    } catch (err: unknown) {
      setSettingsError(err instanceof Error ? err.message : 'Erreur paramètres');
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  const loadAiStatus = useCallback(async () => {
    setAiGovernanceLoading(true);
    try {
      const res = await apiClient.getAiStatus();
      setAiGovernance(res.costGuard);
      setAiCacheStats(res.cache ?? null);
      setAiRoleDefinitions(res.roleDefinitions ?? []);
      setMultiAgentExecutionMode(res.multiAgentExecutionMode);
    } catch {
      // Silencieux si non authentifié
    } finally {
      setAiGovernanceLoading(false);
    }
  }, []);

  const loadComparisons = useCallback(async () => {
    setComparisonsLoading(true);
    setComparisonsError(null);
    try {
      const res = await apiClient.listTradingViewComparisons();
      setComparisons(res.comparisons);
    } catch (err: unknown) {
      setComparisonsError(err instanceof Error ? err.message : 'Erreur chargement comparaisons.');
    } finally {
      setComparisonsLoading(false);
    }
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiClient.getAuthStatus();
      setAuthStatus(status);
    } catch {
      // Conserve l'état précédent
    }
  }, []);

  const loadPrivateWorkspaceData = useCallback(async () => {
    await Promise.all([
      loadHistory(),
      loadPortfolio(),
      loadSettings(),
      loadAiStatus(),
      loadComparisons(),
    ]);
  }, [loadHistory, loadPortfolio, loadSettings, loadAiStatus, loadComparisons]);

  const clearPrivateWorkspaceData = useCallback(() => {
    setHistory([]);
    setQualitySummary(null);
    setPortfolio(null);
    setPortfolioAnalytics(null);
    setPortfolioError(null);
    setSettingsData(null);
    setSettingsError(null);
    setAiGovernance(null);
    setAiCacheStats(null);
    setAiRoleDefinitions([]);
    setCurrentAnalysis(null);
    setComparisons([]);
    setComparisonsError(null);
  }, []);

  useEffect(() => {
    loadAuthStatus();
    loadOverview();
    loadAfrica();
    loadDirectory();
    loadAssets();
    loadImportedDatasets();
    loadMacro();
    loadSurveillanceBadge();
  }, [
    loadAuthStatus,
    loadOverview,
    loadAfrica,
    loadDirectory,
    loadAssets,
    loadImportedDatasets,
    loadMacro,
    loadSurveillanceBadge,
  ]);

  useEffect(() => {
    if (authStatus?.authenticated) {
      loadPrivateWorkspaceData();
    } else if (authStatus && !authStatus.authenticated) {
      clearPrivateWorkspaceData();
    }
  }, [authStatus, loadPrivateWorkspaceData, clearPrivateWorkspaceData]);

  useEffect(() => {
    loadNews(newsRegion);
  }, [newsRegion, loadNews]);

  // Raccourci Cmd+K / Ctrl+K pour la barre de recherche centrale
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectableAiAssets = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    for (const item of allAssets) {
      map.set(item.symbol.toUpperCase(), item);
    }
    for (const fx of directory?.liveFxAssets ?? []) {
      const key = fx.symbol.toUpperCase();
      const existing = map.get(key);
      if (!existing || existing.isDemo) {
        map.set(key, fx);
      }
    }
    return Array.from(map.values());
  }, [allAssets, directory]);

  useEffect(() => {
    if (
      selectableAiAssets.length > 0 &&
      !selectableAiAssets.some((a) => a.symbol === selectedSymbol)
    ) {
      setSelectedSymbol(selectableAiAssets[0].symbol);
    }
  }, [selectableAiAssets, selectedSymbol]);

  const availableSheetSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const a of selectableAiAssets) set.add(a.symbol.toUpperCase());
    for (const inst of directory?.instruments ?? []) set.add(inst.symbol.toUpperCase());
    return Array.from(set).sort();
  }, [selectableAiAssets, directory]);

  const openTradingViewPage = () => {
    setActiveTab('marches');
    setMarketsSubTab('tradingview');
  };

  const openCompanySheet = useCallback((symbol: string) => {
    setSheetSymbol(symbol.toUpperCase());
    setActiveTab('marches');
    setMarketsSubTab('sheet');
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return selectableAiAssets.slice(0, 6);
    return selectableAiAssets
      .filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.region.toLowerCase().includes(q) ||
          a.exchange.toLowerCase().includes(q)
      )
      .slice(0, 7);
  }, [selectableAiAssets, searchQuery]);

  const handleRefreshAll = () => {
    loadOverview();
    loadAfrica();
    loadDirectory();
    loadAssets();
    loadImportedDatasets();
    loadMacro();
    loadSurveillanceBadge();
    loadNews(newsRegion);
    if (authStatus?.authenticated) {
      loadPrivateWorkspaceData();
    }
  };

  const handleTriggerAnalyzeForSymbol = (symbol: string) => {
    setSelectedSymbol(symbol);
    setActiveTab('ia');
    setAiSubTab('workspace');
    setSearchFocused(false);
    setSearchQuery('');
  };

  const promptAuth = useCallback((reason: string, action?: () => Promise<void>): Promise<void> => {
    setAuthReason(reason);
    setAuthModalOpen(true);
    if (!action) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      pendingActionRef.current = { action, resolve, reject };
    });
  }, []);

  const executeProtected = useCallback(
    async (reason: string, action: () => Promise<void>) => {
      if (!apiClient.getAuthToken()) {
        await promptAuth(reason, action);
        return;
      }
      try {
        await action();
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 401) {
          apiClient.setAuthToken(null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
          await promptAuth('Session expirée ou invalide. Veuillez vous reconnecter.', action);
          return;
        }
        throw err;
      }
    },
    [promptAuth]
  );

  const runPendingAction = async () => {
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    if (!pending) return;
    try {
      await pending.action();
      pending.resolve();
    } catch (err) {
      pending.reject(err);
    }
  };

  const handleSetupAdmin = async (username: string, password: string) => {
    const res = await apiClient.setupAdmin(username, password);
    setAuthStatus(res.status);
    await loadPrivateWorkspaceData();
    await runPendingAction();
  };

  const handleLogin = async (username: string, password: string) => {
    const res = await apiClient.login(username, password);
    setAuthStatus(res.status);
    await loadPrivateWorkspaceData();
    await runPendingAction();
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    const res = await apiClient.changePassword(currentPassword, newPassword);
    setAuthStatus(res.status);
  };

  const handleLogout = async () => {
    await apiClient.logout();
    clearPrivateWorkspaceData();
    await loadAuthStatus();
  };

  const handleLogoutAll = async () => {
    await apiClient.logoutAll();
    clearPrivateWorkspaceData();
    await loadAuthStatus();
  };

  const handleRunAnalysis = async (params: {
    symbol: string;
    horizon: AnalysisHorizon;
    focus: AnalysisFocus;
    customQuestion?: string;
    mode?: 'full' | 'greens_only';
    bypassCache?: boolean;
    allowRevisionRound?: boolean;
  }) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour exécuter une analyse IA.',
        async () => {
          setAnalyzing(true);
          setAiError(null);
          try {
            const res = await apiClient.runAiAnalysis(params);
            setCurrentAnalysis(res.record);
            setHistory((prev) => [res.record, ...prev]);
            if (res.aiGovernance) {
              setAiGovernance(res.aiGovernance);
            }
            void loadAiStatus();
            void loadSettings();
            void loadHistory();
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setAiError(err instanceof Error ? err.message : 'Erreur lors de l’analyse IA.');
          } finally {
            setAnalyzing(false);
          }
        }
      );
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleRunGeminiOnAnalysis = async (id: string) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour solliciter la seconde opinion Gemini.',
        async () => {
          setRunningGeminiStep(true);
          setAiError(null);
          try {
            const res = await apiClient.runGeminiOnAnalysis(id);
            setCurrentAnalysis(res.record);
            setHistory((prev) => prev.map((item) => (item.id === id ? res.record : item)));
            if (res.aiGovernance) {
              setAiGovernance(res.aiGovernance);
            }
            void loadAiStatus();
            void loadHistory();
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setAiError(err instanceof Error ? err.message : 'Erreur lors de la seconde opinion Gemini.');
          } finally {
            setRunningGeminiStep(false);
          }
        }
      );
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleReviseAnalysis = async (id: string) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour soumettre les objections à Gemini.',
        async () => {
          setRevisingAnalysis(true);
          setAiError(null);
          try {
            const res = await apiClient.reviseAnalysis(id);
            setCurrentAnalysis(res.record);
            setHistory((prev) => prev.map((item) => (item.id === id ? res.record : item)));
            if (res.aiGovernance) {
              setAiGovernance(res.aiGovernance);
            }
            void loadAiStatus();
            void loadHistory();
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setAiError(err instanceof Error ? err.message : 'Erreur lors de la révision Gemini.');
          } finally {
            setRevisingAnalysis(false);
          }
        }
      );
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleTestAiConnectivity = async () => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour tester les agents IA.',
        async () => {
          setTestingAi(true);
          setAiTestError(null);
          try {
            const res = await apiClient.testAiConnectivity();
            setConnectivityTest(res);
            void loadAiStatus();
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setAiTestError(
              err instanceof Error ? err.message : 'Erreur lors du test de connectivité IA.'
            );
          } finally {
            setTestingAi(false);
          }
        }
      );
    } catch (err: unknown) {
      setAiTestError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleRunMultiAgentFromDiag = async () => {
    setAiSubTab('workspace');
    await handleRunAnalysis({
      symbol: selectedSymbol,
      horizon: settingsData?.settings.defaultHorizon ?? 'moyen_terme',
      focus: 'macro',
      mode: 'full',
    });
  };

  const handleToggleGemini = async (enabled: boolean) => {
    setTogglingGemini(true);
    try {
      await executeProtected(
        'Authentification opérateur requise pour activer ou désactiver Gemini.',
        async () => {
          await apiClient.updateSettings({ enableGeminiAnalysis: enabled });
          await Promise.all([loadSettings(), loadAiStatus()]);
        }
      );
    } finally {
      setTogglingGemini(false);
    }
  };

  const handleEvaluateAnalysis = async (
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
  ) => {
    await executeProtected(
      'Authentification opérateur requise pour enregistrer une évaluation ex-post.',
      async () => {
        const res = await apiClient.evaluateAnalysis(id, body);
        setCurrentAnalysis(res.record);
        setHistory((prev) => prev.map((item) => (item.id === id ? res.record : item)));
        void loadHistory();
      }
    );
  };

  const handleDeleteAnalysis = async (id: string) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour supprimer une archive.',
        async () => {
          await apiClient.deleteAnalysis(id);
          setHistory((prev) => prev.filter((item) => item.id !== id));
          if (currentAnalysis?.id === id) {
            setCurrentAnalysis(null);
          }
          void loadHistory();
        }
      );
    } catch {
      // Annulé par l'opérateur
    }
  };

  const handleAddManualReview = async (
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
  ) => {
    await executeProtected(
      'Authentification opérateur requise pour archiver un avis externe manuel.',
      async () => {
        const res = await apiClient.addManualReview(analysisId, body);
        setCurrentAnalysis(res.record);
        setHistory((prev) => prev.map((item) => (item.id === analysisId ? res.record : item)));
      }
    );
  };

  const handleDeleteManualReview = async (analysisId: string, reviewId: string) => {
    await executeProtected(
      'Authentification opérateur requise pour supprimer un avis externe manuel.',
      async () => {
        const res = await apiClient.deleteManualReview(analysisId, reviewId);
        setCurrentAnalysis(res.record);
        setHistory((prev) => prev.map((item) => (item.id === analysisId ? res.record : item)));
      }
    );
  };

  const handlePlaceOrder = async (body: {
    symbol: string;
    side: 'ACHAT' | 'VENTE';
    quantity: number;
  }) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour exécuter un ordre virtuel.',
        async () => {
          setPortfolioError(null);
          try {
            const updated = await apiClient.placeVirtualOrder(body);
            setPortfolio(updated);
            apiClient
              .getPortfolioAnalytics()
              .then(setPortfolioAnalytics)
              .catch(() => {});
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setPortfolioError(err instanceof Error ? err.message : 'Ordre virtuel refusé.');
          }
        }
      );
    } catch (err: unknown) {
      setPortfolioError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleResetPortfolio = async (seedDefaults: boolean) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour réinitialiser le portefeuille virtuel.',
        async () => {
          setPortfolioError(null);
          try {
            const updated = await apiClient.resetPortfolio(seedDefaults);
            setPortfolio(updated);
            apiClient
              .getPortfolioAnalytics()
              .then(setPortfolioAnalytics)
              .catch(() => {});
          } catch (err: unknown) {
            if (err instanceof ApiError && err.status === 401) {
              throw err;
            }
            setPortfolioError(err instanceof Error ? err.message : 'Erreur de réinitialisation.');
          }
        }
      );
    } catch (err: unknown) {
      setPortfolioError(err instanceof Error ? err.message : 'Action annulée.');
    }
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    await executeProtected(
      'Authentification opérateur requise pour modifier les paramètres serveur.',
      async () => {
        await apiClient.updateSettings(patch);
        await loadSettings();
        await loadOverview();
        await loadAfrica();
        await loadDirectory();
        await loadAssets();
        await loadPortfolio();
        await loadNews(newsRegion);
      }
    );
  };

  const handleImportMarketCsv = async (
    input: ImportCsvRequestBody
  ): Promise<{ dataset: ImportedOhlcvDataset; asset: MarketAsset }> => {
    let result: { dataset: ImportedOhlcvDataset; asset: MarketAsset } | null = null;
    await executeProtected(
      'Authentification opérateur requise pour importer une série CSV OHLCV.',
      async () => {
        const res = await apiClient.importMarketCsv(input);
        result = { dataset: res.dataset, asset: res.asset };
        await Promise.all([
          loadImportedDatasets(),
          loadAssets(),
          loadOverview(),
          loadAfrica(),
          loadDirectory(),
        ]);
      }
    );
    if (!result) {
      throw new Error('Import CSV annulé.');
    }
    return result;
  };

  const handleDeleteImportedDataset = async (symbol: string) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour supprimer une série CSV.',
        async () => {
          await apiClient.deleteImportedDataset(symbol);
          await Promise.all([
            loadImportedDatasets(),
            loadAssets(),
            loadOverview(),
            loadAfrica(),
            loadDirectory(),
          ]);
        }
      );
    } catch {
      // Annulé par l'opérateur
    }
  };

  const handleCreateComparison = async (input: TradingViewComparisonInput) => {
    await executeProtected(
      'Authentification opérateur requise pour enregistrer une comparaison TradingView.',
      async () => {
        setComparisonsError(null);
        const res = await apiClient.createTradingViewComparison(input);
        setComparisons((prev) => [res.record, ...prev]);
      }
    );
  };

  const handleCreateComparisonFromCsv = async (input: ImportCsvRequestBody) => {
    await executeProtected(
      'Authentification opérateur requise pour comparer un export CSV TradingView.',
      async () => {
        setComparisonsError(null);
        const res = await apiClient.createTradingViewComparisonFromCsv(input);
        setComparisons((prev) => [res.record, ...prev]);
      }
    );
  };

  const handleDeleteComparison = async (id: string) => {
    try {
      await executeProtected(
        'Authentification opérateur requise pour supprimer une comparaison TradingView.',
        async () => {
          await apiClient.deleteTradingViewComparison(id);
          setComparisons((prev) => prev.filter((item) => item.id !== id));
        }
      );
    } catch {
      // Annulé par l'opérateur
    }
  };

  const todayLabel = getTodayFrenchLabel();
  const equityPositive = (portfolio?.totalPnlUsd ?? 0) >= 0;

  return (
    <div className="min-h-screen bg-[#F7F8F7] text-slate-900 flex flex-col">
      {/* En-tête supérieur inspiré du modèle */}
      <header className="sticky top-0 z-40 bg-[#F7F8F7]/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          {/* Zone 1 : Icône lime + mot-symbole */}
          <button
            type="button"
            onClick={() => setActiveTab('vue')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
          >
            <span className="w-9 h-9 rounded-xl bg-[#C9F270] flex items-center justify-center shrink-0">
              <BarChart2 className="w-5 h-5 text-[#103025]" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              Greens
            </span>
          </button>

          {/* Zone 2 : Barre de recherche centrale avec raccourci ⌘K */}
          <div className="relative flex-1 max-w-md hidden sm:block">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher une action, un indice, BRVM..."
                className="w-full pl-10 pr-14 py-2 text-sm rounded-full bg-white border border-slate-200/90 text-slate-900 placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#103025]"
              />
              <span className="absolute right-3 px-1.5 py-0.5 text-[11px] font-mono text-slate-400 bg-slate-100 rounded border border-slate-200 pointer-events-none">
                ⌘ K
              </span>
            </div>

            {searchFocused && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 mt-2 rounded-xl bg-white border border-slate-200 shadow-lg overflow-hidden z-50">
                <div className="px-3.5 py-2 text-[11px] font-medium text-slate-400 border-b border-slate-100">
                  Accès rapide · Analyse IA ou cotation de référence
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {searchResults.map((asset) => (
                    <button
                      key={asset.symbol}
                      type="button"
                      onMouseDown={() => handleTriggerAnalyzeForSymbol(asset.symbol)}
                      className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900">{asset.name}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {asset.symbol} · {asset.exchange} ({asset.region})
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs">
                        <div className="font-semibold text-slate-900">
                          {formatPrice(asset.price, asset.currency)}
                        </div>
                        <div
                          className={
                            asset.changePercent >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }
                        >
                          {formatPercent(asset.changePercent)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zone 3 : Session opérateur / Paramètres / Actualiser + Action principale forêt */}
          <div className="flex items-center gap-2 shrink-0">
            {authStatus?.authenticated ? (
              <button
                type="button"
                onClick={handleLogout}
                title="Se déconnecter"
                aria-label={`Se déconnecter (${authStatus.user?.username ?? 'administrateur'})`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span className="hidden md:inline">{authStatus.user?.username ?? 'Administrateur'}</span>
                <LogOut className="w-3 h-3 text-emerald-700" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthReason(null);
                  pendingActionRef.current = null;
                  setAuthModalOpen(true);
                }}
                title={authStatus && !authStatus.adminConfigured ? 'Créer le compte administrateur' : 'Se connecter'}
                aria-label={authStatus && !authStatus.adminConfigured ? 'Créer le compte administrateur' : 'Se connecter'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-slate-200/90 text-slate-700 hover:border-slate-300 transition-colors whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5 text-slate-600" />
                <span className="hidden md:inline">
                  {authStatus && !authStatus.adminConfigured ? 'Créer le compte' : 'Se connecter'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRefreshAll}
              title="Actualiser les données"
              aria-label="Actualiser les données"
              className="w-9 h-9 rounded-full bg-white border border-slate-200/90 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('decouvrir');
                setDiscoverSubTab('settings');
              }}
              title="Fournisseurs et paramètres"
              aria-label="Fournisseurs et paramètres"
              className="w-9 h-9 rounded-full bg-white border border-slate-200/90 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('portefeuille')}
              aria-label="Simuler un ordre virtuel"
              className="inline-flex items-center gap-1.5 w-9 h-9 sm:w-auto sm:h-auto justify-center sm:px-4 sm:py-2 rounded-full text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Simuler un ordre</span>
            </button>
          </div>
        </div>
      </header>

      {/* Contenu principal */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 pt-6 pb-24 space-y-6">
        {activeTab === 'vue' && (
          <div className="space-y-8">
            {/* Section d'accueil éditoriale fidèle à l'image */}
            <section className="space-y-5">
              <div className="space-y-1">
                <div className="text-sm text-slate-500">{todayLabel}</div>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
                  Bonjour sur Greens
                </h1>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <p className="text-sm text-slate-600">
                    Voici l’état de votre portefeuille virtuel et des marchés mondiaux & africains.
                  </p>
                  <div className="text-xs font-medium text-slate-600">
                    {overview?.isDemo
                      ? 'Mode Démo · Cours de référence statiques'
                      : overview?.freshnessStatus === 'CACHED' || overview?.isStale
                        ? 'Données en cache · Fin de séance (EOD)'
                        : 'Flux marché fin de séance (EOD) · Non temps réel'}
                  </div>
                </div>
              </div>

              {/* Carte Hero Vert Forêt profonds inspirée de l'image */}
              <div className="rounded-2xl bg-[#103025] text-white p-6 sm:p-8 shadow-sm">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 text-sm text-slate-200">
                    <span>Valeur du portefeuille virtuel</span>
                    <button
                      type="button"
                      onClick={() => setHideBalance((v) => !v)}
                      aria-label={hideBalance ? 'Afficher la valeur' : 'Masquer la valeur'}
                      className="text-slate-300 hover:text-white transition-colors p-1 rounded-md"
                    >
                      {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <span className="text-xs text-slate-300 font-mono">
                    Simulation fictive · Sans exécution réelle
                  </span>
                </div>

                <div className="mt-3 text-4xl sm:text-5xl font-display font-bold font-mono tabular-nums tracking-tight">
                  {hideBalance
                    ? '••••••••'
                    : portfolio
                      ? formatUsd(portfolio.totalEquityUsd)
                      : authStatus?.authenticated
                        ? '10 000,00 USD'
                        : 'Portefeuille protégé'}
                </div>

                <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-white/10">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="px-2.5 py-1 rounded-md bg-[#C9F270] text-[#103025] text-xs font-mono tabular-nums font-bold">
                      {portfolio
                        ? formatPercent(portfolio.totalPnlPercent)
                        : authStatus?.authenticated
                          ? '+0,00 %'
                          : 'Session verrouillée'}
                    </span>
                    <span className="text-sm font-mono tabular-nums text-slate-200">
                      {hideBalance
                        ? '••••••'
                        : portfolio
                          ? `${equityPositive ? '+' : ''}${formatUsd(portfolio.totalPnlUsd)} latent`
                          : authStatus?.authenticated
                            ? 'Capital initial de référence'
                            : 'Déverrouillez la session opérateur pour consulter vos positions'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveTab('portefeuille')}
                      className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium transition-colors whitespace-nowrap"
                    >
                      Gérer le portefeuille
                    </button>
                    <button
                      type="button"
                      onClick={openTradingViewPage}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium transition-colors whitespace-nowrap"
                    >
                      <Scale className="w-3.5 h-3.5 text-[#C9F270]" />
                      Greens vs TradingView
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ia')}
                      className="px-3.5 py-2 rounded-lg bg-[#C9F270] hover:bg-[#d6f68c] text-[#103025] font-semibold transition-colors whitespace-nowrap"
                    >
                      Analyser avec GREENS IA
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Aperçu rapide des 3 bourses africaines */}
            {africa && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    Places africaines suivies (BRVM · NGX · JSE)
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('marches');
                      setMarketsSubTab('africa');
                    }}
                    className="text-xs font-semibold text-[#103025] hover:underline"
                  >
                    Explorer les bourses africaines →
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {africa.exchanges.map((ex) => {
                    const pos = ex.benchmarkChangePercent >= 0;
                    return (
                      <button
                        key={ex.code}
                        type="button"
                        onClick={() => {
                          setActiveTab('marches');
                          setMarketsSubTab('africa');
                        }}
                        className="text-left p-5 rounded-xl bg-white border border-slate-200/90 hover:border-[#103025] transition-colors"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-mono font-semibold text-[#103025]">{ex.code}</span>
                          <span>{ex.city}</span>
                        </div>
                        <div className="mt-1.5 text-sm font-semibold text-slate-900">
                          {ex.benchmarkName}
                        </div>
                        <div className="mt-3 flex items-baseline justify-between gap-2">
                          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                            {ex.coverage.coverageStatus === 'unconnected'
                              ? 'Non connecté'
                              : ex.benchmarkAvailable === false
                                ? 'Indice non importé'
                                : formatPrice(ex.benchmarkValue, ex.currency)}
                          </span>
                          {ex.coverage.coverageStatus !== 'unconnected' && ex.benchmarkAvailable !== false && (
                            <span
                              className={`text-xs font-mono tabular-nums font-semibold ${
                                pos ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {formatPercent(ex.benchmarkChangePercent)}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Vue mondiale détaillée */}
            <GlobalOverviewView
              data={overview}
              loading={overviewLoading}
              error={overviewError}
              onRetry={loadOverview}
              onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
            />
          </div>
        )}

        {activeTab === 'marches' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Marchés Mondiaux & Africains
                </h1>
                <p className="text-sm text-slate-500">
                  Suivi structuré des grands indices mondiaux et des bourses BRVM, NGX et JSE.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90 self-start">
                <button
                  type="button"
                  onClick={() => setMarketsSubTab('global')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    marketsSubTab === 'global'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Marchés Mondiaux
                </button>
                <button
                  type="button"
                  onClick={() => setMarketsSubTab('africa')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    marketsSubTab === 'africa'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Afrique (BRVM · NGX · JSE)
                </button>
                <button
                  type="button"
                  onClick={() => setMarketsSubTab('sheet')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    marketsSubTab === 'sheet'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Fiche actif
                </button>
                <button
                  type="button"
                  onClick={() => setMarketsSubTab('analytics')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    marketsSubTab === 'analytics'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Analytique
                </button>
                <button
                  type="button"
                  onClick={() => setMarketsSubTab('tradingview')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    marketsSubTab === 'tradingview'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Greens vs TradingView
                </button>
              </div>
            </div>

            {marketsSubTab === 'africa' ? (
              <AfricanMarketsView
                data={africa}
                loading={africaLoading}
                error={africaError}
                onRetry={loadAfrica}
                onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
                onOpenCsvImport={() => setMarketsSubTab('tradingview')}
              />
            ) : marketsSubTab === 'sheet' ? (
              <CompanyAnalysisSheet
                symbol={sheetSymbol}
                availableSymbols={availableSheetSymbols}
                onChangeSymbol={setSheetSymbol}
                onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
                onOpenCsvImport={() => setMarketsSubTab('tradingview')}
              />
            ) : marketsSubTab === 'analytics' ? (
              <AnalyticsSuiteView
                authenticated={Boolean(authStatus?.authenticated)}
                onRequestAuth={(reason) => void promptAuth(reason)}
                onOpenSheet={openCompanySheet}
                availableSymbols={availableSheetSymbols}
              />
            ) : marketsSubTab === 'tradingview' ? (
              <TradingViewComparisonPanel
                assets={selectableAiAssets}
                importedDatasets={importedDatasets}
                selectedSymbol={selectedSymbol}
                authenticated={Boolean(authStatus?.authenticated)}
                needsBootstrap={Boolean(authStatus && !authStatus.adminConfigured)}
                comparisons={comparisons}
                loading={comparisonsLoading}
                error={comparisonsError}
                onSelectSymbol={setSelectedSymbol}
                onImportCsv={handleImportMarketCsv}
                onDeleteImportedDataset={handleDeleteImportedDataset}
                onCreateComparison={handleCreateComparison}
                onCreateComparisonFromCsv={handleCreateComparisonFromCsv}
                onDeleteComparison={handleDeleteComparison}
                onRequestAuth={(reason) => promptAuth(reason)}
                onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
              />
            ) : (
              <GlobalMarketsWorkspace
                directory={directory}
                macro={macroSnapshot}
                loading={directoryLoading}
                error={directoryError}
                onRefresh={loadDirectory}
                onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
                onOpenSheet={openCompanySheet}
                onOpenCsvImport={() => setMarketsSubTab('tradingview')}
              />
            )}
          </div>
        )}

        {activeTab === 'portefeuille' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Simulateur de Portefeuille Virtuel
              </h1>
              <p className="text-sm text-slate-500">
                Testez vos allocations mondiales et africaines en capital fictif sans risque réel.
              </p>
            </div>
            {!authStatus?.authenticated ? (
              <div className="rounded-xl bg-white border border-slate-200/90 p-8 text-center space-y-4">
                <Lock className="w-8 h-8 text-[#103025] mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900">
                    Session opérateur requise pour consulter le portefeuille
                  </h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    Les soldes, positions et ordres simulés sont protégés par authentification côté serveur.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    promptAuth(
                      'Déverrouillez votre session opérateur pour accéder au portefeuille virtuel.'
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors"
                >
                  <Lock className="w-4 h-4 text-[#C9F270]" />
                  {authStatus && !authStatus.adminConfigured ? 'Créer le compte administrateur' : 'Se connecter'}
                </button>
              </div>
            ) : (
              <PortfolioSimulatorView
                portfolio={portfolio}
                analytics={portfolioAnalytics}
                assets={allAssets}
                loading={portfolioLoading}
                error={portfolioError}
                onPlaceOrder={handlePlaceOrder}
                onReset={handleResetPortfolio}
              />
            )}
          </div>
        )}

        {activeTab === 'ia' && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Intelligence artificielle · GREENS IA autonome (Gemini facultatif, 0 FCFA)
                </h1>
                <p className="text-sm text-slate-500">
                  Protocole collaboratif à 2 agents en 5 étapes : indicateurs déterministes,
                  dossier JSON 12 sections, seconde opinion Gemini et confrontation stricte.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90 self-start">
                <button
                  type="button"
                  onClick={() => setAiSubTab('workspace')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    aiSubTab === 'workspace'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Espace d’analyse
                </button>
                <button
                  type="button"
                  onClick={() => setAiSubTab('governance')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    aiSubTab === 'governance'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Diagnostic & Quotas
                </button>
                <button
                  type="button"
                  onClick={() => setAiSubTab('history')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    aiSubTab === 'history'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Historique ({history.length})
                </button>
                <button
                  type="button"
                  onClick={openTradingViewPage}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg text-[#103025] hover:bg-[#C9F270]/30 transition-colors whitespace-nowrap"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Greens vs TradingView
                </button>
              </div>
            </div>

            {aiSubTab === 'workspace' ? (
              <AiWorkspaceView
                assets={selectableAiAssets}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                defaultHorizon={settingsData?.settings.defaultHorizon ?? 'moyen_terme'}
                currentRecord={currentAnalysis}
                analyzing={analyzing}
                runningGemini={runningGeminiStep}
                revising={revisingAnalysis}
                error={aiError}
                aiGovernance={aiGovernance}
                aiCacheStats={aiCacheStats}
                comparisonsCountForSymbol={
                  comparisons.filter(
                    (c) => c.symbol.toUpperCase() === selectedSymbol.toUpperCase()
                  ).length
                }
                connectivityTest={connectivityTest}
                testingAi={testingAi}
                aiTestError={aiTestError}
                onOpenGovernance={() => setAiSubTab('governance')}
                onOpenTradingView={openTradingViewPage}
                onOpenHistory={() => setAiSubTab('history')}
                onTestAi={handleTestAiConnectivity}
                onRunAnalysis={handleRunAnalysis}
                onRunGeminiOnCurrent={
                  currentAnalysis
                    ? () => handleRunGeminiOnAnalysis(currentAnalysis.id)
                    : undefined
                }
                onReviseCurrent={
                  currentAnalysis ? () => handleReviseAnalysis(currentAnalysis.id) : undefined
                }
                onEvaluateForecast={handleEvaluateAnalysis}
                onAddManualReview={handleAddManualReview}
                onDeleteManualReview={handleDeleteManualReview}
              />
            ) : aiSubTab === 'governance' ? (
              <AiGovernancePanel
                costGuard={aiGovernance}
                cacheStats={aiCacheStats}
                roleDefinitions={aiRoleDefinitions}
                multiAgentExecutionMode={multiAgentExecutionMode}
                loading={aiGovernanceLoading}
                authenticated={Boolean(authStatus?.authenticated)}
                geminiEnabledSetting={settingsData?.settings.enableGeminiAnalysis !== false}
                togglingGemini={togglingGemini}
                testingGemini={testingAi}
                runningMultiAgent={analyzing}
                lastTestResult={connectivityTest}
                onToggleGemini={handleToggleGemini}
                onTestGemini={handleTestAiConnectivity}
                onRunMultiAgent={handleRunMultiAgentFromDiag}
                onRequestAuth={() =>
                  promptAuth(
                    'Déverrouillez votre session opérateur pour consulter le diagnostic IA et les quotas.'
                  )
                }
              />
            ) : !authStatus?.authenticated ? (
              <div className="rounded-xl bg-white border border-slate-200/90 p-8 text-center space-y-4">
                <Lock className="w-8 h-8 text-[#103025] mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900">
                    Historique des analyses protégé
                  </h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    Connectez votre session opérateur pour consulter les archives multi-IA et les suivis ex-post.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    promptAuth(
                      'Déverrouillez votre session opérateur pour consulter l’historique des analyses.'
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors"
                >
                  <Lock className="w-4 h-4 text-[#C9F270]" />
                  {authStatus && !authStatus.adminConfigured ? 'Créer le compte administrateur' : 'Se connecter'}
                </button>
              </div>
            ) : (
              <HistoryView
                records={history}
                qualitySummary={qualitySummary}
                loading={historyLoading}
                onSelectRecord={(rec) => {
                  setCurrentAnalysis(rec);
                  setSelectedSymbol(rec.symbol);
                  setAiSubTab('workspace');
                }}
                onDeleteRecord={handleDeleteAnalysis}
                onGoToAnalyze={() => setAiSubTab('workspace')}
              />
            )}
          </div>
        )}

        {activeTab === 'decouvrir' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Découvrir · Actualités & Fournisseurs
                </h1>
                <p className="text-sm text-slate-500">
                  Dépêches financières vérifiées et configuration des connecteurs serveur.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90 self-start">
                <button
                  type="button"
                  onClick={() => setDiscoverSubTab('news')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    discoverSubTab === 'news'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Actualités financières
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoverSubTab('surveillance')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    discoverSubTab === 'surveillance'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Surveillance &amp; Alertes</span>
                  {newAlertsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-bold ${
                        discoverSubTab === 'surveillance'
                          ? 'bg-[#C9F270] text-[#103025]'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {newAlertsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoverSubTab('settings')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    discoverSubTab === 'settings'
                      ? 'bg-[#103025] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Paramètres & API
                </button>
              </div>
            </div>

            {discoverSubTab === 'news' ? (
              <NewsFeedView
                data={news}
                loading={newsLoading}
                error={newsError}
                regionFilter={newsRegion}
                onRegionChange={setNewsRegion}
                onRetry={() => loadNews(newsRegion)}
                onAnalyzeAsset={handleTriggerAnalyzeForSymbol}
                onOpenSheet={openCompanySheet}
              />
            ) : discoverSubTab === 'surveillance' ? (
              <SurveillanceAndAlertsView
                authenticated={Boolean(authStatus?.authenticated)}
                onRequestAuth={(reason) => void promptAuth(reason)}
                onOpenSheet={openCompanySheet}
                onAlertsCountChange={setNewAlertsCount}
              />
            ) : !authStatus?.authenticated ? (
              <div className="rounded-xl bg-white border border-slate-200/90 p-8 text-center space-y-4">
                <Lock className="w-8 h-8 text-[#103025] mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900">
                    Paramètres serveur et diagnostics API protégés
                  </h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    L’état des connecteurs, les métriques de base de données et les préférences globales nécessitent une session opérateur.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    promptAuth(
                      'Déverrouillez votre session opérateur pour consulter ou modifier les paramètres serveur.'
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors"
                >
                  <Lock className="w-4 h-4 text-[#C9F270]" />
                  {authStatus && !authStatus.adminConfigured ? 'Créer le compte administrateur' : 'Se connecter'}
                </button>
              </div>
            ) : (
              <SettingsView
                data={settingsData}
                loading={settingsLoading}
                error={settingsError}
                authenticated={Boolean(authStatus?.authenticated)}
                sessionVersion={authStatus?.sessionVersion}
                onLogoutAll={handleLogoutAll}
                username={authStatus?.user?.username}
                onChangePassword={handleChangePassword}
                onSaveSettings={handleSaveSettings}
              />
            )}
          </div>
        )}
      </main>

      {/* Barre de navigation inférieure fixe inspirée de la capture */}
      <nav
        aria-label="Navigation principale"
        className="fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 backdrop-blur border-t border-slate-200/90"
      >
        <div className="max-w-[1000px] mx-auto h-full px-2 sm:px-6 grid grid-cols-5 items-center">
          {BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  active ? 'text-[#103025]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.2]' : 'stroke-[1.75]'}`} />
                <span className={`text-[11px] ${active ? 'font-semibold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        authStatus={authStatus}
        reasonMessage={authReason}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthReason(null);
          const pending = pendingActionRef.current;
          pendingActionRef.current = null;
          if (pending) {
            pending.reject(new Error('Authentification annulée par l’opérateur.'));
          }
        }}
        onSetup={handleSetupAdmin}
        onLogin={handleLogin}
      />
    </div>
  );
}
