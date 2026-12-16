import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileSpreadsheet,
  GitCompare,
  HelpCircle,
  Layers,
  Loader2,
  Lock,
  PlusCircle,
  Scale,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  AssetComparisonResult,
  DataFreshnessStatus,
  GlobalGeographicRegion,
  ImportedOhlcvDataset,
  MarketAsset,
  MarketRegion,
  OhlcvInterval,
  TradingViewComparabilityLevel,
  TradingViewComparisonInput,
  TradingViewComparisonRecord,
  TradingViewPriceType,
  TradingViewSourceStatus,
} from '../shared/types.ts';
import { apiClient, type ImportCsvRequestBody } from '../client/api.ts';
import { formatDateTimeFr, formatPercent, formatPrice } from '../client/formatters.ts';
import { extractMetadataFromTradingViewFilename } from '../shared/tradingViewFilename.ts';

interface TradingViewComparisonPanelProps {
  assets: MarketAsset[];
  importedDatasets: ImportedOhlcvDataset[];
  selectedSymbol: string;
  authenticated: boolean;
  needsBootstrap?: boolean;
  comparisons: TradingViewComparisonRecord[];
  loading: boolean;
  error: string | null;
  onSelectSymbol: (symbol: string) => void;
  onImportCsv: (input: ImportCsvRequestBody) => Promise<{
    dataset: ImportedOhlcvDataset;
    asset: MarketAsset;
  }>;
  onDeleteImportedDataset: (symbol: string) => Promise<void>;
  onCreateComparison: (input: TradingViewComparisonInput) => Promise<void>;
  onCreateComparisonFromCsv: (input: ImportCsvRequestBody) => Promise<void>;
  onDeleteComparison: (id: string) => Promise<void>;
  onRequestAuth: (reason: string) => void;
  onAnalyzeAsset?: (symbol: string) => void;
}

type LeftMode = 'import_csv' | 'compare_csv' | 'compare_manual';

const PRICE_TYPE_OPTIONS: Array<{ value: TradingViewPriceType; label: string }> = [
  { value: 'end_of_day_close', label: 'Clôture fin de séance (EOD)' },
  { value: 'delayed', label: 'Cotation différée (15 min / autre)' },
  { value: 'intraday', label: 'Intrajournalier (séance en cours)' },
  { value: 'realtime_spot', label: 'Spot temps réel (TradingView)' },
];

const TV_STATUS_OPTIONS: Array<{ value: TradingViewSourceStatus; label: string }> = [
  { value: 'end_of_day', label: 'Fin de séance (EOD)' },
  { value: 'delayed', label: 'Différé' },
  { value: 'realtime', label: 'Temps réel' },
  { value: 'market_closed', label: 'Marché fermé' },
  { value: 'unknown', label: 'Inconnu / Non précisé' },
];

const INTERVAL_OPTIONS: OhlcvInterval[] = ['1m', '5m', '15m', '1h', '4h', '1D', '1W', '1M'];

function getComparabilityDisplay(level: TradingViewComparabilityLevel): {
  label: string;
  toneClass: string;
} {
  switch (level) {
    case 'EQUIVALENT':
      return {
        label: 'ÉQUIVALENT / COHÉRENT',
        toneClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    case 'PARTIAL_DIFFERENCE':
      return {
        label: 'DIFFÉRENCE PARTIELLE',
        toneClass: 'border-amber-200 bg-amber-50 text-amber-900',
      };
    case 'NON_COMPARABLE':
    default:
      return {
        label: 'NON COMPARABLE',
        toneClass: 'border-rose-200 bg-rose-50 text-rose-800',
      };
  }
}

function getFreshnessLabel(status?: DataFreshnessStatus): string {
  switch (status) {
    case 'REALTIME':
    case 'REAL_TIME':
      return 'TEMPS RÉEL';
    case 'DELAYED':
      return 'DIFFÉRÉ';
    case 'END_OF_DAY':
      return 'FIN DE SÉANCE (EOD)';
    case 'HISTORICAL':
      return 'HISTORIQUE';
    case 'IMPORTED':
      return 'IMPORTÉ (CSV)';
    case 'CACHED':
      return 'EN CACHE';
    case 'UNAVAILABLE':
      return 'INDISPONIBLE';
    case 'DEMO':
    default:
      return 'DÉMO STATIQUE';
  }
}

function toLocalDateTimeInputDefault(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

const TIMEZONE_OPTIONS = [
  { value: '', label: 'Auto (CSV / UTC)' },
  { value: 'UTC', label: 'UTC' },
  { value: 'Europe/Paris', label: 'Europe/Paris' },
  { value: 'America/New_York', label: 'America/New_York' },
  { value: 'Africa/Abidjan', label: 'Africa/Abidjan (BRVM)' },
  { value: 'Africa/Lagos', label: 'Africa/Lagos (NGX)' },
  { value: 'Africa/Johannesburg', label: 'Africa/Johannesburg (JSE)' },
];

function inferMarketRegionFromExchangeCode(code?: string): MarketRegion | undefined {
  if (!code) return undefined;
  if (code === 'BRVM') return 'BRVM';
  if (code === 'NGX') return 'NGX';
  if (code === 'JSE') return 'JSE';
  return 'GLOBAL';
}

function inferGeoRegion(region: MarketRegion): GlobalGeographicRegion {
  if (region === 'BRVM' || region === 'NGX' || region === 'JSE') return 'AFRICA';
  return 'NORTH_AMERICA';
}

function fmtOpt(val: number | null | undefined, digits = 2, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/D';
  return `${val.toFixed(digits)}${suffix}`;
}

export function TradingViewComparisonPanel({
  assets,
  importedDatasets,
  selectedSymbol,
  authenticated,
  needsBootstrap,
  comparisons,
  loading,
  error,
  onSelectSymbol,
  onImportCsv,
  onDeleteImportedDataset,
  onCreateComparison,
  onCreateComparisonFromCsv,
  onDeleteComparison,
  onRequestAuth,
  onAnalyzeAsset,
}: TradingViewComparisonPanelProps) {
  const selectedAsset = useMemo(
    () => assets.find((a) => a.symbol === selectedSymbol) ?? assets[0] ?? null,
    [assets, selectedSymbol]
  );

  const [leftMode, setLeftMode] = useState<LeftMode>('import_csv');
  const [guideOpen, setGuideOpen] = useState<boolean>(false);

  // Import CSV OHLCV state
  const [importSymbol, setImportSymbol] = useState<string>('');
  const [importName, setImportName] = useState<string>('');
  const [importExchange, setImportExchange] = useState<string>('');
  const [importRegion, setImportRegion] = useState<MarketRegion>('GLOBAL');
  const [importCurrency, setImportCurrency] = useState<string>('');
  const [importInterval, setImportInterval] = useState<OhlcvInterval>('1D');
  const [importTimezone, setImportTimezone] = useState<string>('');
  const [importFileName, setImportFileName] = useState<string>('');
  const [importAutoHint, setImportAutoHint] = useState<string | null>(null);
  const [importCsvText, setImportCsvText] = useState<string>('');
  const [importingCsv, setImportingCsv] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Compare via TradingView CSV state
  const [tvCsvSymbol, setTvCsvSymbol] = useState<string>(selectedSymbol || 'EURUSD');
  const [tvCsvCurrency, setTvCsvCurrency] = useState<string>('USD');
  const [tvCsvInterval, setTvCsvInterval] = useState<OhlcvInterval>('1D');
  const [tvCsvTimezone, setTvCsvTimezone] = useState<string>('');
  const [tvCsvText, setTvCsvText] = useState<string>('');
  const [tvCsvNotes, setTvCsvNotes] = useState<string>('');
  const [tvCsvFileName, setTvCsvFileName] = useState<string>('');
  const [tvCsvAutoHint, setTvCsvAutoHint] = useState<string | null>(null);

  // Manual spot/EOD + indicators state
  const [tvPriceInput, setTvPriceInput] = useState<string>('');
  const [tvCurrency, setTvCurrency] = useState<string>('USD');
  const [priceType, setPriceType] = useState<TradingViewPriceType>('end_of_day_close');
  const [tvStatus, setTvStatus] = useState<TradingViewSourceStatus>('end_of_day');
  const [manualInterval, setManualInterval] = useState<OhlcvInterval>('1D');
  const [sessionDate, setSessionDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [observedAt, setObservedAt] = useState<string>(() => toLocalDateTimeInputDefault());
  const [tvSma20, setTvSma20] = useState<string>('');
  const [tvSma50, setTvSma50] = useState<string>('');
  const [tvSma200, setTvSma200] = useState<string>('');
  const [tvRsi14, setTvRsi14] = useState<string>('');
  const [tvMacdLine, setTvMacdLine] = useState<string>('');
  const [tvVolatility, setTvVolatility] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // Comparateur multi-actifs GREENS IA
  const [compareSymbols, setCompareSymbols] = useState<string[]>([]);
  const [compareResult, setCompareResult] = useState<AssetComparisonResult | null>(null);
  const [comparingAssets, setComparingAssets] = useState<boolean>(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAsset) return;
    setTvCurrency(selectedAsset.currency);
    setTvCsvSymbol(selectedAsset.symbol);
    setTvCsvCurrency(selectedAsset.currency);
    if (selectedAsset.interval) {
      setTvCsvInterval(selectedAsset.interval);
      setManualInterval(selectedAsset.interval);
    }
    setSessionDate(selectedAsset.sessionDate ?? new Date().toISOString().slice(0, 10));
  }, [selectedAsset]);

  useEffect(() => {
    if (compareSymbols.length === 0 && assets.length >= 2) {
      setCompareSymbols(assets.slice(0, Math.min(2, assets.length)).map((a) => a.symbol));
    }
  }, [assets, compareSymbols.length]);

  const highlightedRecord = useMemo(() => {
    if (comparisons.length === 0) return null;
    return comparisons.find((c) => c.id === highlightedId) ?? comparisons[0];
  }, [comparisons, highlightedId]);

  const handleReadCsvFile = async (
    file: File | undefined,
    target: 'import' | 'compare_tv'
  ) => {
    if (!file) return;
    const text = await file.text();
    const meta = extractMetadataFromTradingViewFilename(file.name);
    const detectedParts = [
      meta.symbol ? `symbole ${meta.symbol}` : null,
      meta.exchange ? `bourse ${meta.exchange}` : null,
      meta.currency ? `devise ${meta.currency}` : null,
      meta.interval ? `intervalle ${meta.interval}` : null,
    ].filter(Boolean);

    if (target === 'import') {
      setImportFileName(file.name);
      setImportCsvText(text);
      if (meta.symbol && !importSymbol.trim()) setImportSymbol(meta.symbol);
      if (meta.exchange && !importExchange.trim()) setImportExchange(meta.exchange);
      if (meta.currency && !importCurrency.trim()) setImportCurrency(meta.currency);
      if (meta.interval) setImportInterval(meta.interval);
      const inferredReg = inferMarketRegionFromExchangeCode(meta.exchangeCode);
      if (inferredReg) setImportRegion(inferredReg);
      setImportAutoHint(
        detectedParts.length > 0
          ? `Détecté depuis « ${file.name} » : ${detectedParts.join(' · ')}`
          : `Fichier « ${file.name} » chargé (vérifiez le symbole et l’intervalle ci-dessus).`
      );
    } else {
      setTvCsvFileName(file.name);
      setTvCsvText(text);
      if (meta.symbol && !tvCsvSymbol.trim()) setTvCsvSymbol(meta.symbol);
      if (meta.currency) setTvCsvCurrency(meta.currency);
      if (meta.interval) setTvCsvInterval(meta.interval);
      setTvCsvAutoHint(
        detectedParts.length > 0
          ? `Détecté depuis « ${file.name} » : ${detectedParts.join(' · ')}`
          : `Fichier « ${file.name} » chargé.`
      );
    }
  };

  const handleImportCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportFeedback(null);
    if (!importCsvText.trim()) {
      setImportFeedback({
        type: 'err',
        text: 'Fournissez un fichier ou un contenu CSV OHLCV valide.',
      });
      return;
    }
    if (!importSymbol.trim() && !importFileName.trim()) {
      setImportFeedback({
        type: 'err',
        text: 'Renseignez le symbole ou importez un fichier nommé au format TradingView (ex. NASDAQ_AAPL, 1D.csv).',
      });
      return;
    }

    setImportingCsv(true);
    try {
      const res = await onImportCsv({
        ...(importSymbol.trim() ? { symbol: importSymbol.trim().toUpperCase() } : {}),
        ...(importName.trim() ? { name: importName.trim() } : {}),
        ...(importExchange.trim() ? { exchange: importExchange.trim() } : {}),
        region: importRegion,
        geographicRegion: inferGeoRegion(importRegion),
        ...(importCurrency.trim() ? { currency: importCurrency.trim().toUpperCase() } : {}),
        interval: importInterval,
        ...(importTimezone ? { timezone: importTimezone } : {}),
        sourceLabel: 'Import CSV OHLCV (TradingView / Officiel)',
        ...(importFileName ? { fileName: importFileName } : {}),
        csvText: importCsvText.trim(),
      });
      const gapInfo =
        res.dataset.missingBarsEstimate && res.dataset.missingBarsEstimate > 0
          ? ` · ${res.dataset.missingBarsEstimate} bougie(s) manquante(s) estimée(s)`
          : '';
      const tzInfo = res.dataset.sourceTimezone ? ` · ${res.dataset.sourceTimezone}` : '';
      setImportFeedback({
        type: 'ok',
        text: `Série ${res.dataset.symbol} importée (${res.dataset.barCount} bougies, ${res.dataset.interval}${tzInfo}${gapInfo}). Disponible immédiatement pour GREENS IA + Gemini.`,
      });
      setImportCsvText('');
      setImportFileName('');
      setImportAutoHint(null);
      onSelectSymbol(res.dataset.symbol);
    } catch (err: unknown) {
      setImportFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Échec de l’import CSV.',
      });
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCompareCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!tvCsvText.trim()) {
      setFormError('Sélectionnez un fichier ou collez le contenu CSV TradingView.');
      return;
    }
    if (!tvCsvSymbol.trim() && !tvCsvFileName.trim()) {
      setFormError('Saisissez un symbole ou sélectionnez un fichier exporté de TradingView.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateComparisonFromCsv({
        ...(tvCsvSymbol.trim() ? { symbol: tvCsvSymbol.trim().toUpperCase() } : {}),
        ...(tvCsvCurrency.trim() ? { currency: tvCsvCurrency.trim().toUpperCase() } : {}),
        interval: tvCsvInterval,
        ...(tvCsvTimezone ? { timezone: tvCsvTimezone } : {}),
        ...(tvCsvFileName ? { fileName: tvCsvFileName } : {}),
        ...(tvCsvNotes.trim() ? { notes: tvCsvNotes.trim() } : {}),
        csvText: tvCsvText.trim(),
      });
      setTvCsvText('');
      setTvCsvNotes('');
      setTvCsvFileName('');
      setTvCsvAutoHint(null);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la comparaison CSV.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCompareSymbol = (symbol: string) => {
    setCompareSymbols((prev) => {
      if (prev.includes(symbol)) return prev.filter((s) => s !== symbol);
      if (prev.length >= 4) return [...prev.slice(1), symbol];
      return [...prev, symbol];
    });
  };

  const handleRunAssetComparison = async () => {
    if (compareSymbols.length < 2) {
      setCompareError('Sélectionnez entre 2 et 4 actifs à comparer.');
      return;
    }
    setComparingAssets(true);
    setCompareError(null);
    try {
      const res = await apiClient.compareAssets(compareSymbols);
      setCompareResult(res);
    } catch (err: unknown) {
      setCompareError(err instanceof Error ? err.message : 'Erreur lors de la comparaison multi-actifs.');
    } finally {
      setComparingAssets(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAsset) {
      setFormError('Aucun actif GREENS disponible à comparer.');
      return;
    }

    const parsedTvPrice = Number(tvPriceInput);
    if (!Number.isFinite(parsedTvPrice) || parsedTvPrice <= 0) {
      setFormError('Saisissez un cours TradingView Desktop strictement positif.');
      return;
    }

    const optionalNum = (raw: string): number | undefined => {
      const clean = raw.trim();
      if (!clean) return undefined;
      const n = Number(clean);
      return Number.isFinite(n) ? n : undefined;
    };

    const tvInd = {
      ...(optionalNum(tvSma20) !== undefined ? { sma20: optionalNum(tvSma20) } : {}),
      ...(optionalNum(tvSma50) !== undefined ? { sma50: optionalNum(tvSma50) } : {}),
      ...(optionalNum(tvSma200) !== undefined ? { sma200: optionalNum(tvSma200) } : {}),
      ...(optionalNum(tvRsi14) !== undefined ? { rsi14: optionalNum(tvRsi14) } : {}),
      ...(optionalNum(tvMacdLine) !== undefined ? { macdLine: optionalNum(tvMacdLine) } : {}),
      ...(optionalNum(tvVolatility) !== undefined
        ? { volatilityPct: optionalNum(tvVolatility) }
        : {}),
    };

    const isoObservedAt = observedAt ? new Date(observedAt).toISOString() : new Date().toISOString();
    const greensFreshness: DataFreshnessStatus =
      selectedAsset.freshnessStatus ?? (selectedAsset.isDemo ? 'DEMO' : 'END_OF_DAY');

    setSubmitting(true);
    setFormError(null);
    try {
      await onCreateComparison({
        symbol: selectedAsset.symbol,
        greensSymbol: selectedAsset.symbol,
        exchange: selectedAsset.exchange,
        currency: tvCurrency.trim().toUpperCase() || selectedAsset.currency,
        interval: manualInterval,
        greensInterval: selectedAsset.interval ?? '1D',
        priceType,
        sessionDate: sessionDate.trim(),
        tradingViewPrice: parsedTvPrice,
        tradingViewObservedAt: isoObservedAt,
        tradingViewStatus: tvStatus,
        ...(Object.keys(tvInd).length > 0 ? { tradingViewIndicators: tvInd } : {}),
        greensPrice: selectedAsset.price,
        greensProvider: selectedAsset.provider ?? selectedAsset.dataSourceLabel,
        greensTimestamp: selectedAsset.sourceTimestamp ?? selectedAsset.lastUpdated,
        greensFreshnessStatus: greensFreshness,
        greensCurrency: selectedAsset.currency,
        greensDataType:
          selectedAsset.dataType ?? (selectedAsset.isDemo ? 'demo_snapshot' : 'end_of_day_bar'),
        notes: notes.trim() || undefined,
      });
      setTvPriceInput('');
      setNotes('');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la comparaison.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 space-y-3 text-xs text-slate-600">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-lg font-bold text-[#103025] flex items-center gap-2">
              <Scale className="w-5 h-5" />
              Greens vs TradingView
            </h2>
            <p className="text-slate-500">
              Import CSV OHLCV officiel ou exporté de TradingView (0 FCFA, 0 scraping) et audit
              côte-à-côte des prix, SMA 20/50/200, RSI 14, MACD et volatilité.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="font-mono text-[11px] text-slate-500">
              {importedDatasets.length} série(s) CSV active(s)
            </span>
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-[#103025] text-xs font-semibold text-[#103025]"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Comment exporter un CSV depuis TradingView
              {guideOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {guideOpen && (
          <ol className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[11px] text-slate-700 list-decimal list-inside">
            <li>Ouvrez le graphique dans TradingView (ex. <code className="font-mono">FX:EURUSD</code> ou <code className="font-mono">NASDAQ:AAPL</code>).</li>
            <li>Choisissez l’intervalle voulu (ex. <code className="font-mono">1D</code>) et affichez vos indicateurs (SMA 20/50/200, RSI, MACD) si souhaité.</li>
            <li>Dézoomez légèrement pour charger au moins 60 à 260 bougies (200+ pour SMA 200).</li>
            <li>Cliquez sur la flèche à côté du nom du graphique (menu mise en page) → <strong>Exporter les données du graphique…</strong>.</li>
            <li>Conservez le format d’heure <strong>ISO</strong> (ou Unix) et enregistrez le fichier (ex. <code className="font-mono">NASDAQ_AAPL, 1D.csv</code>).</li>
            <li>Importez le fichier ci-dessous : Greens détecte automatiquement symbole, bourse, devise, intervalle et fuseau horaire.</li>
          </ol>
        )}
      </section>

      {!authenticated && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#103025] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                Session opérateur requise pour importer un CSV ou archiver une comparaison
              </h3>
              <p className="text-xs text-slate-500">
                Les jeux CSV importés et les relevés TradingView sont protégés côté serveur.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onRequestAuth(
                'Déverrouillez votre session opérateur pour importer un CSV ou comparer TradingView.'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5 text-[#C9F270]" />
            {needsBootstrap ? 'Initialiser l’accès opérateur' : 'Déverrouiller la session'}
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Colonne gauche : Import CSV / Comparaison CSV / Comparaison manuelle */}
        <div className="xl:col-span-5 space-y-5">
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white border border-slate-200/90">
            <button
              type="button"
              onClick={() => setLeftMode('import_csv')}
              className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                leftMode === 'import_csv'
                  ? 'bg-[#103025] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              1. Importer CSV OHLCV
            </button>
            <button
              type="button"
              onClick={() => setLeftMode('compare_csv')}
              className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                leftMode === 'compare_csv'
                  ? 'bg-[#103025] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2. Comparer CSV TV
            </button>
            <button
              type="button"
              onClick={() => setLeftMode('compare_manual')}
              className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                leftMode === 'compare_manual'
                  ? 'bg-[#103025] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              3. Relevé manuel
            </button>
          </div>

          {leftMode === 'import_csv' && (
            <form
              onSubmit={handleImportCsvSubmit}
              className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Upload className="w-4 h-4 text-[#103025]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Importer une série CSV OHLCV
                </h3>
              </div>

              {importFeedback && (
                <div
                  className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                    importFeedback.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {importFeedback.text}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="csv-symbol" className="block text-xs font-semibold text-slate-700 mb-1">
                    Symbole (auto si fichier TV)
                  </label>
                  <input
                    id="csv-symbol"
                    type="text"
                    value={importSymbol}
                    onChange={(e) => setImportSymbol(e.target.value.toUpperCase())}
                    placeholder="Auto · ex. AAPL, SNTS.BRVM"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="csv-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Nom (optionnel)
                  </label>
                  <input
                    id="csv-name"
                    type="text"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    placeholder="Ex. Sonatel"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="csv-region" className="block text-xs font-semibold text-slate-700 mb-1">
                    Zone
                  </label>
                  <select
                    id="csv-region"
                    value={importRegion}
                    onChange={(e) => setImportRegion(e.target.value as MarketRegion)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    <option value="BRVM">BRVM</option>
                    <option value="NGX">NGX</option>
                    <option value="JSE">JSE</option>
                    <option value="GLOBAL">GLOBAL</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="csv-exchange" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bourse
                  </label>
                  <input
                    id="csv-exchange"
                    type="text"
                    value={importExchange}
                    onChange={(e) => setImportExchange(e.target.value)}
                    placeholder="BRVM / NASDAQ"
                    className="w-full px-2.5 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="csv-currency" className="block text-xs font-semibold text-slate-700 mb-1">
                    Devise
                  </label>
                  <input
                    id="csv-currency"
                    type="text"
                    maxLength={3}
                    value={importCurrency}
                    onChange={(e) => setImportCurrency(e.target.value.toUpperCase())}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="csv-interval" className="block text-xs font-semibold text-slate-700 mb-1">
                    Unité
                  </label>
                  <select
                    id="csv-interval"
                    value={importInterval}
                    onChange={(e) => setImportInterval(e.target.value as OhlcvInterval)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    {INTERVAL_OPTIONS.map((iv) => (
                      <option key={iv} value={iv}>
                        {iv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="csv-timezone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Fuseau horaire source (optionnel)
                </label>
                <select
                  id="csv-timezone"
                  value={importTimezone}
                  onChange={(e) => setImportTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value || 'auto'} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="csv-file-upload" className="block text-xs font-semibold text-slate-700 mb-1">
                  Fichier CSV (.csv)
                </label>
                <input
                  id="csv-file-upload"
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  onChange={(e) => void handleReadCsvFile(e.target.files?.[0], 'import')}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-[#F7F8F7] file:text-[#103025] hover:file:bg-slate-100"
                />
                {importAutoHint && (
                  <p className="mt-1 text-[11px] font-mono text-emerald-800">{importAutoHint}</p>
                )}
              </div>

              <div>
                <label htmlFor="csv-paste-area" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ou coller le contenu CSV OHLCV (time,open,high,low,close,volume)
                </label>
                <textarea
                  id="csv-paste-area"
                  rows={5}
                  value={importCsvText}
                  onChange={(e) => setImportCsvText(e.target.value)}
                  placeholder={'time,open,high,low,close,volume\n2026-01-02,18500,18700,18400,18650,4200'}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={importingCsv || !authenticated}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#C9F270]" />
                {importingCsv ? 'Validation et import...' : 'Importer la série dans GREENS'}
              </button>
            </form>
          )}

          {leftMode === 'compare_csv' && (
            <form
              onSubmit={handleCompareCsvSubmit}
              className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <GitCompare className="w-4 h-4 text-[#103025]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Comparer un export CSV TradingView vs GREENS
                </h3>
              </div>

              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="tvc-symbol" className="block text-xs font-semibold text-slate-700 mb-1">
                    Symbole (auto TV)
                  </label>
                  <input
                    id="tvc-symbol"
                    type="text"
                    value={tvCsvSymbol}
                    onChange={(e) => setTvCsvSymbol(e.target.value.toUpperCase())}
                    placeholder="Auto · EURUSD"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="tvc-currency" className="block text-xs font-semibold text-slate-700 mb-1">
                    Devise TV
                  </label>
                  <input
                    id="tvc-currency"
                    type="text"
                    maxLength={3}
                    value={tvCsvCurrency}
                    onChange={(e) => setTvCsvCurrency(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="tvc-interval" className="block text-xs font-semibold text-slate-700 mb-1">
                    Unité TV
                  </label>
                  <select
                    id="tvc-interval"
                    value={tvCsvInterval}
                    onChange={(e) => setTvCsvInterval(e.target.value as OhlcvInterval)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    {INTERVAL_OPTIONS.map((iv) => (
                      <option key={iv} value={iv}>
                        {iv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="tvc-timezone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Fuseau horaire TV (optionnel)
                </label>
                <select
                  id="tvc-timezone"
                  value={tvCsvTimezone}
                  onChange={(e) => setTvCsvTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value || 'auto'} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tvc-file" className="block text-xs font-semibold text-slate-700 mb-1">
                  Export CSV TradingView (.csv)
                </label>
                <input
                  id="tvc-file"
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  onChange={(e) => void handleReadCsvFile(e.target.files?.[0], 'compare_tv')}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-[#F7F8F7] file:text-[#103025] hover:file:bg-slate-100"
                />
                {tvCsvAutoHint && (
                  <p className="mt-1 text-[11px] font-mono text-emerald-800">{tvCsvAutoHint}</p>
                )}
              </div>

              <div>
                <label htmlFor="tvc-text" className="block text-xs font-semibold text-slate-700 mb-1">
                  Contenu CSV TradingView (avec colonnes SMA/RSI/MACD optionnelles)
                </label>
                <textarea
                  id="tvc-text"
                  rows={5}
                  value={tvCsvText}
                  onChange={(e) => setTvCsvText(e.target.value)}
                  placeholder={'time,open,high,low,close,RSI,MA\n2026-01-02,100,102,99,101,58.4,99.5'}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="tvc-notes" className="block text-xs font-semibold text-slate-700 mb-1">
                  Notes (optionnel)
                </label>
                <input
                  id="tvc-notes"
                  type="text"
                  maxLength={400}
                  value={tvCsvNotes}
                  onChange={(e) => setTvCsvNotes(e.target.value)}
                  placeholder="Ex. : Export TradingView graphique 1D ajusté dividendes..."
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !authenticated}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors"
              >
                <GitCompare className="w-4 h-4 text-[#C9F270]" />
                {submitting ? 'Comparaison en cours...' : 'Comparer CSV TradingView vs GREENS'}
              </button>
            </form>
          )}

          {leftMode === 'compare_manual' && (
            <form
              onSubmit={handleManualSubmit}
              className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <PlusCircle className="w-4 h-4 text-[#103025]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Nouveau relevé manuel TradingView Desktop
                </h3>
              </div>

              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="tv-symbol" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Actif GREENS de référence
                </label>
                <select
                  id="tv-symbol"
                  value={selectedAsset?.symbol ?? ''}
                  onChange={(e) => onSelectSymbol(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                >
                  {assets.map((asset) => (
                    <option key={asset.symbol} value={asset.symbol}>
                      [{asset.region}] {asset.symbol} — {asset.name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedAsset && (
                <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Référence GREENS capturée</span>
                    <span className="font-mono text-[11px] font-semibold text-[#103025]">
                      {getFreshnessLabel(
                        selectedAsset.freshnessStatus ??
                          (selectedAsset.isDemo ? 'DEMO' : 'END_OF_DAY')
                      )}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between font-mono tabular-nums">
                    <span className="text-base font-bold text-slate-900">
                      {formatPrice(selectedAsset.price, selectedAsset.currency)}
                    </span>
                    <span className="text-slate-500">
                      {selectedAsset.exchange} · {selectedAsset.currency}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {selectedAsset.provider ?? selectedAsset.dataSourceLabel} ·{' '}
                    {formatDateTimeFr(selectedAsset.sourceTimestamp ?? selectedAsset.lastUpdated)}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="tv-price" className="block text-xs font-semibold text-slate-700 mb-1">
                    Prix TradingView
                  </label>
                  <input
                    id="tv-price"
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={tvPriceInput}
                    onChange={(e) => setTvPriceInput(e.target.value)}
                    placeholder={selectedAsset ? String(selectedAsset.price) : 'Ex. 585.25'}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="tv-currency" className="block text-xs font-semibold text-slate-700 mb-1">
                    Devise TV
                  </label>
                  <input
                    id="tv-currency"
                    type="text"
                    maxLength={10}
                    required
                    value={tvCurrency}
                    onChange={(e) => setTvCurrency(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="tv-interval" className="block text-xs font-semibold text-slate-700 mb-1">
                    Unité
                  </label>
                  <select
                    id="tv-interval"
                    value={manualInterval}
                    onChange={(e) => setManualInterval(e.target.value as OhlcvInterval)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    {INTERVAL_OPTIONS.map((iv) => (
                      <option key={iv} value={iv}>
                        {iv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tv-type" className="block text-xs font-semibold text-slate-700 mb-1">
                    Type de prix
                  </label>
                  <select
                    id="tv-type"
                    value={priceType}
                    onChange={(e) => setPriceType(e.target.value as TradingViewPriceType)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    {PRICE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="tv-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Statut affiché TV
                  </label>
                  <select
                    id="tv-status"
                    value={tvStatus}
                    onChange={(e) => setTvStatus(e.target.value as TradingViewSourceStatus)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  >
                    {TV_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tv-session" className="block text-xs font-semibold text-slate-700 mb-1">
                    Date de séance
                  </label>
                  <input
                    id="tv-session"
                    type="date"
                    required
                    value={sessionDate}
                    onChange={(e) => setSessionDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="tv-observed-at" className="block text-xs font-semibold text-slate-700 mb-1">
                    Heure locale
                  </label>
                  <input
                    id="tv-observed-at"
                    type="datetime-local"
                    required
                    value={observedAt}
                    onChange={(e) => setObservedAt(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-700">
                  Indicateurs TradingView optionnels (audit multi-métriques)
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  <input
                    type="number"
                    step="any"
                    placeholder="SMA 20"
                    value={tvSma20}
                    onChange={(e) => setTvSma20(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="SMA 50"
                    value={tvSma50}
                    onChange={(e) => setTvSma50(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="SMA 200"
                    value={tvSma200}
                    onChange={(e) => setTvSma200(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="RSI 14"
                    value={tvRsi14}
                    onChange={(e) => setTvRsi14(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="MACD"
                    value={tvMacdLine}
                    onChange={(e) => setTvMacdLine(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Vol %"
                    value={tvVolatility}
                    onChange={(e) => setTvVolatility(e.target.value)}
                    className="px-2 py-1.5 text-[11px] font-mono rounded bg-[#F7F8F7] border border-slate-200"
                  />
                </div>
              </div>

              <textarea
                id="tv-notes"
                rows={2}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes d’observation (optionnel)..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
              />

              <button
                type="submit"
                disabled={submitting || !authenticated || !selectedAsset}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors"
              >
                <GitCompare className="w-4 h-4 text-[#C9F270]" />
                {submitting ? 'Évaluation et sauvegarde...' : 'Comparer et archiver'}
              </button>
            </form>
          )}

          {/* Liste des séries CSV importées */}
          <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#103025]" />
                <h4 className="text-xs font-semibold text-slate-900">
                  Séries CSV importées ({importedDatasets.length})
                </h4>
              </div>
              <span className="text-[11px] font-mono text-slate-500">0 FCFA</span>
            </div>
            {importedDatasets.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                Aucune série importée. Importez un CSV pour analyser n’importe quelle action BRVM,
                NGX, JSE, Europe ou US.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {importedDatasets.map((ds) => (
                  <div
                    key={ds.symbol}
                    className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold text-slate-900">
                        {ds.symbol} · {ds.currency} ({ds.interval})
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ds.barCount} bougies · {ds.periodStart.slice(0, 10)} →{' '}
                        {ds.periodEnd.slice(0, 10)}
                        {ds.sourceTimezone ? ` · ${ds.sourceTimezone}` : ''}
                      </div>
                      {ds.missingBarsEstimate !== undefined && ds.missingBarsEstimate > 0 && (
                        <div className="text-[10px] font-mono text-amber-700">
                          {ds.missingBarsEstimate} trou(s) / bougie(s) manquante(s) estimée(s)
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onAnalyzeAsset && (
                        <button
                          type="button"
                          onClick={() => onAnalyzeAsset(ds.symbol)}
                          className="text-[11px] font-semibold text-[#103025] hover:underline"
                        >
                          Analyser
                        </button>
                      )}
                      {authenticated && (
                        <button
                          type="button"
                          onClick={() => onDeleteImportedDataset(ds.symbol)}
                          title="Supprimer cette série CSV"
                          className="p-1 text-slate-400 hover:text-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Colonne droite : Détail comparaison multi-indicateurs + Historique */}
        <div className="xl:col-span-7 space-y-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              {error}
            </div>
          )}

          {highlightedRecord ? (
            <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {highlightedRecord.symbol}
                    </span>
                    <span className="text-xs text-slate-500">
                      ({highlightedRecord.exchange}) · Séance {highlightedRecord.sessionDate}
                      {highlightedRecord.interval ? ` · ${highlightedRecord.interval}` : ''}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-1">
                    Comparé le {formatDateTimeFr(highlightedRecord.createdAt)}
                    {highlightedRecord.periodLabel ? ` · ${highlightedRecord.periodLabel}` : ''}
                  </div>
                </div>

                {(() => {
                  const badge = getComparabilityDisplay(highlightedRecord.comparabilityLevel);
                  return (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono font-semibold ${badge.toneClass}`}
                    >
                      {highlightedRecord.comparabilityLevel === 'EQUIVALENT' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : highlightedRecord.comparabilityLevel === 'PARTIAL_DIFFERENCE' ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      {badge.label}
                    </span>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-4 text-xs">
                <div>
                  <div className="text-slate-500">TradingView</div>
                  <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                    {formatPrice(highlightedRecord.tradingViewPrice, highlightedRecord.currency)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {highlightedRecord.priceType}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">GREENS</div>
                  <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                    {highlightedRecord.greensPrice > 0
                      ? formatPrice(highlightedRecord.greensPrice, highlightedRecord.greensCurrency)
                      : 'Indisponible'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {getFreshnessLabel(highlightedRecord.greensFreshnessStatus)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Écart absolu</div>
                  <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                    {highlightedRecord.comparable
                      ? formatPrice(highlightedRecord.absoluteDiff, highlightedRecord.currency)
                      : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Écart relatif</div>
                  <div
                    className={`mt-1 font-mono tabular-nums font-semibold ${
                      highlightedRecord.relativeDiffPercent === null
                        ? 'text-slate-500'
                        : Math.abs(highlightedRecord.relativeDiffPercent) < 0.2
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {highlightedRecord.relativeDiffPercent === null
                      ? 'N/A'
                      : formatPercent(highlightedRecord.relativeDiffPercent)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-500">
                      <th className="text-left font-medium px-3 py-2">Élément</th>
                      <th className="text-right font-medium px-3 py-2">GREENS</th>
                      <th className="text-right font-medium px-3 py-2">TradingView</th>
                      <th className="text-right font-medium px-3 py-2">Écart absolu</th>
                      <th className="text-right font-medium px-3 py-2">Écart relatif</th>
                      <th className="text-left font-medium px-3 py-2">Statut & Détail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-slate-50/40">
                      <td className="px-3 py-2 font-medium text-slate-900">Actif (Symbole)</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {highlightedRecord.greensSymbol ?? highlightedRecord.symbol}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{highlightedRecord.symbol}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">—</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">—</td>
                      <td className="px-3 py-2">
                        {!highlightedRecord.greensSymbol ||
                        highlightedRecord.greensSymbol.toUpperCase() ===
                          highlightedRecord.symbol.toUpperCase() ? (
                          <span className="font-mono text-[10px] font-semibold text-emerald-700">
                            IDENTIQUE
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-semibold text-rose-700">
                            ACTIF DIFFÉRENT
                          </span>
                        )}
                      </td>
                    </tr>
                    <tr className="bg-slate-50/40">
                      <td className="px-3 py-2 font-medium text-slate-900">Intervalle (Période)</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {highlightedRecord.greensInterval ?? 'N/D'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {highlightedRecord.interval ?? 'N/D'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">—</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">—</td>
                      <td className="px-3 py-2 text-[11px] text-slate-600">
                        {highlightedRecord.periodLabel ?? `Séance ${highlightedRecord.sessionDate}`}
                      </td>
                    </tr>
                    {(highlightedRecord.indicatorComparisons ?? []).map((row) => (
                      <tr key={row.metric}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.label}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.greensValue !== null && row.greensValue !== undefined
                            ? row.greensValue
                            : 'N/D'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.tradingViewValue !== null && row.tradingViewValue !== undefined
                            ? row.tradingViewValue
                            : 'N/D'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.absoluteDiff !== null && row.absoluteDiff !== undefined
                            ? row.absoluteDiff.toFixed(4).replace(/\.?0+$/, '') || '0'
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.relativeDiffPercent !== null &&
                          row.relativeDiffPercent !== undefined
                            ? formatPercent(row.relativeDiffPercent)
                            : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`font-mono text-[10px] font-semibold mr-1.5 ${
                              row.status === 'ALIGNED'
                                ? 'text-emerald-700'
                                : row.status === 'DIVERGENT'
                                  ? 'text-amber-800'
                                  : 'text-slate-500'
                            }`}
                          >
                            {row.status}
                          </span>
                          <span className="text-[11px] text-slate-500">{row.note}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {highlightedRecord.comparabilityWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 space-y-1 text-xs text-amber-900">
                  <div className="font-semibold">Avertissements de comparabilité</div>
                  <ul className="space-y-1">
                    {highlightedRecord.comparabilityWarnings.map((w, idx) => (
                      <li key={idx}>· {w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">Explication contextuelle</div>
                <ul className="space-y-1 text-slate-600 leading-relaxed">
                  {highlightedRecord.explanations.map((exp, idx) => (
                    <li key={idx}>· {exp}</li>
                  ))}
                </ul>
              </div>
            </section>
          ) : (
            <section className="rounded-xl bg-white border border-slate-200/90 p-8 text-center text-sm text-slate-500">
              {loading
                ? 'Chargement de l’historique des comparaisons...'
                : 'Aucune comparaison TradingView enregistrée pour le moment.'}
            </section>
          )}

          <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Historique des comparaisons ({comparisons.length})
              </h3>
              <span className="text-xs text-slate-500">Cliquez sur une ligne pour inspecter</span>
            </div>
            {comparisons.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                Les comparaisons archivées apparaîtront ici avec leur statut de comparabilité.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-500">
                      <th className="text-left font-medium px-4 py-2.5">Actif / Séance</th>
                      <th className="text-right font-medium px-3 py-2.5">TradingView</th>
                      <th className="text-right font-medium px-3 py-2.5">GREENS</th>
                      <th className="text-right font-medium px-3 py-2.5">Écart</th>
                      <th className="text-left font-medium px-3 py-2.5">Statut</th>
                      <th className="text-right font-medium px-4 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparisons.map((rec) => {
                      const active = highlightedRecord?.id === rec.id;
                      const badge = getComparabilityDisplay(rec.comparabilityLevel);
                      return (
                        <tr
                          key={rec.id}
                          onClick={() => setHighlightedId(rec.id)}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#C9F270]/15' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-2.5">
                            <div className="font-mono font-semibold text-slate-900">{rec.symbol}</div>
                            <div className="text-[11px] text-slate-500">{rec.sessionDate}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800">
                            {formatPrice(rec.tradingViewPrice, rec.currency)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800">
                            {rec.greensPrice > 0
                              ? formatPrice(rec.greensPrice, rec.greensCurrency)
                              : 'Indisp.'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {rec.relativeDiffPercent === null
                              ? 'N/A'
                              : formatPercent(rec.relativeDiffPercent)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badge.toneClass}`}
                            >
                              {rec.comparabilityLevel}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              title="Supprimer cette comparaison"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteComparison(rec.id);
                              }}
                              className="p-1 text-slate-400 hover:text-rose-700 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Comparateur multi-actifs déterministe GREENS IA (2 à 4 actifs) */}
      <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#103025]" />
              Comparateur multi-actifs GREENS IA (déterministe · 0 FCFA)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sélectionnez 2 à 4 actifs disponibles (flux réel BCE, Alpha Vantage ou CSV importés)
              pour comparer leurs indicateurs calculés localement.
            </p>
          </div>
          <button
            type="button"
            disabled={comparingAssets || compareSymbols.length < 2}
            onClick={() => void handleRunAssetComparison()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
          >
            {comparingAssets ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C9F270]" />
                Calcul...
              </>
            ) : (
              <>
                <GitCompare className="w-3.5 h-3.5 text-[#C9F270]" />
                Comparer les actifs ({compareSymbols.length})
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {assets.slice(0, 24).map((asset) => {
            const checked = compareSymbols.includes(asset.symbol);
            return (
              <label
                key={asset.symbol}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono cursor-pointer transition-colors ${
                  checked
                    ? 'border-[#103025] bg-[#103025] text-white'
                    : 'border-slate-200 bg-[#F7F8F7] text-slate-700 hover:border-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleCompareSymbol(asset.symbol)}
                  className="sr-only"
                />
                <span>{asset.symbol}</span>
              </label>
            );
          })}
        </div>

        {compareError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
            {compareError}
          </div>
        )}

        {compareResult && (
          <div className="space-y-3">
            {compareResult.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] text-amber-900 space-y-0.5">
                {compareResult.warnings.map((w, idx) => (
                  <div key={idx}>· {w}</div>
                ))}
              </div>
            )}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-500">
                    <th className="text-left font-medium px-3 py-2">Actif</th>
                    <th className="text-left font-medium px-2.5 py-2">Dev.</th>
                    <th className="text-left font-medium px-2.5 py-2">Unité</th>
                    <th className="text-right font-medium px-2.5 py-2">Bougies</th>
                    <th className="text-right font-medium px-2.5 py-2">Cours</th>
                    <th className="text-right font-medium px-2.5 py-2">Var. période</th>
                    <th className="text-right font-medium px-2.5 py-2">SMA 20/50/200</th>
                    <th className="text-right font-medium px-2.5 py-2">RSI 14</th>
                    <th className="text-right font-medium px-2.5 py-2">MACD</th>
                    <th className="text-right font-medium px-2.5 py-2">Vol. ann.</th>
                    <th className="text-right font-medium px-2.5 py-2">DD max</th>
                    <th className="text-left font-medium px-3 py-2">Tendance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {compareResult.rows.map((row) => (
                    <tr key={row.symbol}>
                      <td className="px-3 py-2 font-sans">
                        <div className="font-mono font-semibold text-slate-900">{row.symbol}</div>
                        <div className="text-[10px] text-slate-500">{row.provider}</div>
                      </td>
                      <td className="px-2.5 py-2 text-slate-700">{row.currency}</td>
                      <td className="px-2.5 py-2 text-slate-700">{row.interval}</td>
                      <td className="px-2.5 py-2 text-right text-slate-700">{row.barCount}</td>
                      <td className="px-2.5 py-2 text-right font-semibold text-slate-900">
                        {formatPrice(row.price, row.currency)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {row.periodReturnPercent !== null
                          ? formatPercent(row.periodReturnPercent)
                          : 'N/D'}
                      </td>
                      <td className="px-2.5 py-2 text-right text-[11px]">
                        {fmtOpt(row.sma20, 2)} / {fmtOpt(row.sma50, 2)} / {fmtOpt(row.sma200, 2)}
                      </td>
                      <td className="px-2.5 py-2 text-right">{fmtOpt(row.rsi14, 1)}</td>
                      <td className="px-2.5 py-2 text-right">{fmtOpt(row.macdLine, 3)}</td>
                      <td className="px-2.5 py-2 text-right">
                        {fmtOpt(row.volatilityAnnualizedPercent, 1, '%')}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {fmtOpt(row.maxDrawdownPercent, 1, '%')}
                      </td>
                      <td className="px-3 py-2 font-sans text-slate-700">{row.trendDirection}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
