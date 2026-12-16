import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Building2,
  Clock,
  FileText,
  Globe2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  ExchangeDirectoryEntry,
  GlobalGeographicRegion,
  GlobalMarketsDirectoryPayload,
  MacroSnapshot,
  MarketAsset,
  MarketDataStatus,
  TrackedInstrumentEntry,
} from '../shared/types.ts';
import { formatDateTimeFr, formatPercent, formatPrice } from '../client/formatters.ts';

interface GlobalMarketsWorkspaceProps {
  directory: GlobalMarketsDirectoryPayload | null;
  macro?: MacroSnapshot | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onAnalyzeAsset: (symbol: string) => void;
  onOpenSheet?: (symbol: string) => void;
  onOpenCsvImport?: () => void;
}

type DirectorySubTab = GlobalGeographicRegion | 'ALL' | 'PROVIDERS';

const REGION_TABS: Array<{ id: DirectorySubTab; label: string }> = [
  { id: 'ALL', label: 'Vue globale' },
  { id: 'NORTH_AMERICA', label: 'Amérique du Nord' },
  { id: 'EUROPE', label: 'Europe' },
  { id: 'ASIA_PACIFIC', label: 'Asie-Pacifique' },
  { id: 'AFRICA', label: 'Afrique' },
  { id: 'PROVIDERS', label: 'Fournisseurs & Limites' },
];

const REGION_LABELS: Record<GlobalGeographicRegion, string> = {
  NORTH_AMERICA: 'Amérique du Nord',
  EUROPE: 'Europe',
  ASIA_PACIFIC: 'Asie-Pacifique',
  AFRICA: 'Afrique',
};

function getDataStatusBadge(status: MarketDataStatus | 'EXCLUDED'): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'LIVE':
      return { label: 'TEMPS RÉEL', toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
    case 'DELAYED':
      return { label: 'DIFFÉRÉ', toneClass: 'text-[#103025] bg-[#C9F270]/35 border-[#103025]/20' };
    case 'HISTORICAL':
      return { label: 'HISTORIQUE (EOD)', toneClass: 'text-slate-700 bg-slate-100 border-slate-200' };
    case 'IMPORTED':
      return { label: 'IMPORTÉ (CSV)', toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
    case 'CACHED':
      return { label: 'EN CACHE', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
    case 'DEMO':
      return { label: 'DÉMO STATIQUE', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
    case 'QUOTA_EXHAUSTED':
      return { label: 'QUOTA ÉPUISÉ', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
    case 'NOT_CONFIGURED':
      return { label: 'NON CONFIGURÉ', toneClass: 'text-slate-600 bg-slate-100 border-slate-200' };
    case 'EXCLUDED':
      return { label: 'EXCLU', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
    case 'ERROR':
      return { label: 'ERREUR', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
    case 'UNAVAILABLE':
    default:
      return { label: 'INDISPONIBLE', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
  }
}

function getTierLabel(tier: 'FREE_ZERO_KEY' | 'FREE_QUOTA' | 'COMMERCIAL_GATED' | 'EXCLUDED'): string {
  switch (tier) {
    case 'FREE_ZERO_KEY':
      return 'Gratuit sans clé';
    case 'FREE_QUOTA':
      return 'Quota gratuit';
    case 'COMMERCIAL_GATED':
      return 'Bloqué affichage public';
    case 'EXCLUDED':
      return 'Exclu conformité';
  }
}

export function GlobalMarketsWorkspace({
  directory,
  macro,
  loading,
  error,
  onRefresh,
  onAnalyzeAsset,
  onOpenSheet,
  onOpenCsvImport,
}: GlobalMarketsWorkspaceProps) {
  const [regionTab, setRegionTab] = useState<DirectorySubTab>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [exchangeFilter, setExchangeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MarketDataStatus>('ALL');
  const [selectedInstrumentSymbol, setSelectedInstrumentSymbol] = useState<string>('EURUSD');

  const exchangesForTab = useMemo(() => {
    if (!directory) return [];
    if (regionTab === 'ALL' || regionTab === 'PROVIDERS') return directory.exchanges;
    return directory.exchanges.filter((e) => e.region === regionTab);
  }, [directory, regionTab]);

  const countries = useMemo(() => {
    if (!directory) return [];
    const set = new Set<string>();
    for (const ex of directory.exchanges) {
      if (regionTab === 'ALL' || regionTab === 'PROVIDERS' || ex.region === regionTab) {
        set.add(ex.country);
      }
    }
    for (const inst of directory.instruments) {
      if (regionTab === 'ALL' || regionTab === 'PROVIDERS' || inst.geographicRegion === regionTab) {
        set.add(inst.country);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [directory, regionTab]);

  const filteredExchanges = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return exchangesForTab.filter((ex) => {
      if (countryFilter !== 'ALL' && ex.country !== countryFilter) return false;
      if (statusFilter !== 'ALL' && ex.dataStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        ex.code.toLowerCase().includes(q) ||
        ex.name.toLowerCase().includes(q) ||
        ex.country.toLowerCase().includes(q) ||
        ex.city.toLowerCase().includes(q) ||
        ex.benchmarkSymbol.toLowerCase().includes(q)
      );
    });
  }, [exchangesForTab, countryFilter, statusFilter, searchTerm]);

  const filteredInstruments = useMemo(() => {
    if (!directory) return [];
    const q = searchTerm.trim().toLowerCase();
    return directory.instruments.filter((inst) => {
      if (regionTab !== 'ALL' && regionTab !== 'PROVIDERS' && inst.geographicRegion !== regionTab) {
        return false;
      }
      if (countryFilter !== 'ALL' && inst.country !== countryFilter) return false;
      if (exchangeFilter !== 'ALL' && inst.exchangeCode !== exchangeFilter) return false;
      if (statusFilter !== 'ALL' && inst.dataStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        inst.symbol.toLowerCase().includes(q) ||
        inst.name.toLowerCase().includes(q) ||
        inst.exchangeCode.toLowerCase().includes(q) ||
        inst.exchangeName.toLowerCase().includes(q) ||
        inst.country.toLowerCase().includes(q)
      );
    });
  }, [directory, regionTab, countryFilter, exchangeFilter, statusFilter, searchTerm]);

  useEffect(() => {
    if (filteredInstruments.length === 0) return;
    const stillVisible = filteredInstruments.some((i) => i.symbol === selectedInstrumentSymbol);
    if (!stillVisible) {
      const preferred =
        filteredInstruments.find((i) => i.asset && i.asset.history.length >= 2) ??
        filteredInstruments[0];
      setSelectedInstrumentSymbol(preferred.symbol);
    }
  }, [filteredInstruments, selectedInstrumentSymbol]);

  const selectedEntry: TrackedInstrumentEntry | null = useMemo(() => {
    if (!directory) return null;
    return (
      filteredInstruments.find((i) => i.symbol === selectedInstrumentSymbol) ??
      directory.instruments.find((i) => i.symbol === selectedInstrumentSymbol) ??
      filteredInstruments[0] ??
      null
    );
  }, [directory, filteredInstruments, selectedInstrumentSymbol]);

  const selectedAsset: MarketAsset | null = useMemo(() => {
    if (selectedEntry?.asset) return selectedEntry.asset;
    if (!directory || !selectedEntry) return null;
    return directory.liveFxAssets.find((fx) => fx.symbol === selectedEntry.symbol) ?? null;
  }, [directory, selectedEntry]);

  if (loading && !directory) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error && !directory) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-3">
        <h3 className="text-base font-semibold text-rose-900">
          Impossible de charger l’annuaire des bourses mondiales
        </h3>
        <p className="text-sm text-rose-700">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] text-white"
        >
          <RefreshCw className="w-4 h-4" />
          Réessayer
        </button>
      </div>
    );
  }

  if (!directory) return null;

  const connectedExchangesCount = directory.exchanges.filter(
    (e) =>
      e.dataStatus === 'LIVE' ||
      e.dataStatus === 'DELAYED' ||
      e.dataStatus === 'HISTORICAL' ||
      e.dataStatus === 'IMPORTED' ||
      e.dataStatus === 'CACHED'
  ).length;

  return (
    <div className="space-y-6">
      {/* Synthèse exécutive */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-1">
          <div className="text-xs text-slate-500">Bourses répertoriées</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {directory.summary.totalExchanges}
          </div>
          <div className="text-[11px] text-slate-500">
            {directory.summary.northAmericaCount} Am. Nord · {directory.summary.europeCount} Europe ·{' '}
            {directory.summary.asiaPacificCount} Asie · {directory.summary.africaCount} Afrique
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-1">
          <div className="text-xs text-slate-500">Devises FX actives (0 FCFA)</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#103025]">
            {directory.summary.liveFxCount}
          </div>
          <div className="text-[11px] text-slate-500">
            BCE (Frankfurter) &amp; Open ER-API · Sans clé requise
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-1">
          <div className="text-xs text-slate-500">Instruments suivis</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {directory.summary.trackedInstrumentsCount}
          </div>
          <div className="text-[11px] text-slate-500">
            {directory.summary.connectedExchangesCount ?? connectedExchangesCount} place(s) ·{' '}
            {directory.summary.realInstrumentsCount ?? directory.summary.liveFxCount} réels ·{' '}
            {directory.summary.importedInstrumentsCount ?? 0} CSV ·{' '}
            {directory.summary.demoInstrumentsCount ?? 0} démo
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-1">
          <div className="text-xs text-slate-500">Fournisseurs opérationnels</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {directory.summary.liveProvidersCount} / {directory.providers.length}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Maj : {formatDateTimeFr(directory.generatedAt)}
          </div>
        </div>
      </section>

      {/* Repères macroéconomiques officiels (FRED / BCE) */}
      {macro && macro.indicators.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          {macro.indicators.slice(0, 3).map((ind) => (
            <div
              key={ind.id}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#F7F8F7] border border-slate-200/70 px-3 py-2"
            >
              <div className="min-w-0">
                <div className="font-semibold text-slate-800 truncate">{ind.label}</div>
                <div className="text-[11px] text-slate-500 truncate">
                  {ind.provider}
                  {ind.asOf ? ` · ${ind.asOf}` : ''}
                </div>
              </div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#103025] whitespace-nowrap shrink-0">
                {ind.value !== null && Number.isFinite(ind.value)
                  ? `${ind.value.toFixed(2)} ${ind.unit}`
                  : 'N/D'}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Navigation géographique & Fournisseurs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90">
          {REGION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setRegionTab(tab.id);
                setCountryFilter('ALL');
                setExchangeFilter('ALL');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                regionTab === tab.id
                  ? 'bg-[#103025] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200/90 hover:border-[#103025] text-slate-700 whitespace-nowrap self-start lg:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualiser l’annuaire
        </button>
      </div>

      {/* Onglet Fournisseurs & Limites légales */}
      {regionTab === 'PROVIDERS' ? (
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#103025]" />
              <h3 className="text-base font-semibold text-slate-900">
                Audit des connecteurs financiers & limites légales (0 FCFA)
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-500">
              {directory.providers.length} fournisseurs évalués
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-500">
                  <th className="text-left font-semibold px-5 py-3">Fournisseur & Portée</th>
                  <th className="text-left font-semibold px-4 py-3">Offre / Palier</th>
                  <th className="text-left font-semibold px-4 py-3">Statut réel</th>
                  <th className="text-left font-semibold px-4 py-3">Plafond & Garde-fou</th>
                  <th className="text-left font-semibold px-5 py-3">Justification & Conformité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {directory.providers.map((prov) => {
                  const badge = getDataStatusBadge(prov.dataStatus);
                  return (
                    <tr key={prov.providerId} className="align-top">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{prov.displayName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{prov.scope}</div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{getTierLabel(prov.tier)}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {prov.displayAllowed ? 'Affichage autorisé' : 'Affichage restreint'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${badge.toneClass}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-slate-700">
                        <div>Officiel : {prov.officialLimit}</div>
                        <div className="text-slate-500">Garde-fou : {prov.safetyLimit}</div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 max-w-md space-y-1">
                        <div>{prov.reason}</div>
                        <div className="text-[11px] text-slate-400">{prov.legalNote}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <>
          {/* Taux de référence BCE (0 FCFA, quotidien) */}
          {directory.liveFxAssets.length > 0 && (
            <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe2 className="w-4 h-4 text-[#103025]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Devises clés & taux de référence BCE du dernier jour ouvré (Frankfurter · 0 FCFA · non temps réel)
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Parité fixe EUR/XOF 655,957 incluse · Aucune clé requise
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {directory.liveFxAssets.slice(0, 6).map((fx) => {
                  const pos = fx.changePercent >= 0;
                  const active = selectedInstrumentSymbol === fx.symbol;
                  return (
                    <button
                      key={fx.symbol}
                      type="button"
                      onClick={() => setSelectedInstrumentSymbol(fx.symbol)}
                      className={`text-left p-3 rounded-lg border transition-colors ${
                        active
                          ? 'border-[#103025] bg-[#F7F8F7]'
                          : 'border-slate-200/80 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-slate-500">
                        <span className="font-semibold text-slate-900">{fx.symbol}</span>
                        <span>{fx.freshnessStatus ?? 'DELAYED'}</span>
                      </div>
                      <div className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatPrice(fx.price, fx.currency)}
                      </div>
                      <div
                        className={`mt-0.5 text-[11px] font-mono tabular-nums font-medium ${
                          pos ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatPercent(fx.changePercent)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Barre de recherche & filtres */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Société, symbole, bourse..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#103025]"
              />
            </div>

            <select
              aria-label="Filtrer par pays"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="ALL">Tous les pays ({countries.length})</option>
              {countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrer par place boursière"
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="ALL">Toutes les places ({exchangesForTab.length})</option>
              {exchangesForTab.map((ex) => (
                <option key={ex.code} value={ex.code}>
                  {ex.code} — {ex.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrer par statut de données"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MarketDataStatus)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="IMPORTED">IMPORTED (Import CSV OHLCV)</option>
              <option value="DELAYED">DELAYED (Différé BCE)</option>
              <option value="HISTORICAL">HISTORICAL (Fin de séance EOD)</option>
              <option value="CACHED">CACHED (En cache)</option>
              <option value="DEMO">DEMO (Statique)</option>
              <option value="NOT_CONFIGURED">NOT_CONFIGURED (Non connecté)</option>
            </select>
          </section>

          {/* Fiche détaillée de l'instrument sélectionné */}
          {selectedEntry && (
            <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#103025]">
                      {selectedEntry.exchangeCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedEntry.exchangeName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedEntry.country}</span>
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${
                        getDataStatusBadge(selectedEntry.dataStatus).toneClass
                      }`}
                    >
                      {getDataStatusBadge(selectedEntry.dataStatus).label}
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold text-slate-900">
                    {selectedEntry.name}{' '}
                    <span className="font-mono text-sm font-normal text-slate-500">
                      ({selectedEntry.symbol})
                    </span>
                  </h3>
                  <div className="text-[11px] font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-0.5">
                    <span>Fournisseur : {selectedEntry.provider}</span>
                    {selectedEntry.sourceTimestamp && (
                      <span>Source : {formatDateTimeFr(selectedEntry.sourceTimestamp)}</span>
                    )}
                    {selectedEntry.fetchedAt && (
                      <span>Récupéré : {formatDateTimeFr(selectedEntry.fetchedAt)}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                      {selectedEntry.price !== null
                        ? formatPrice(selectedEntry.price, selectedEntry.currency)
                        : 'Non disponible'}
                    </div>
                    {selectedEntry.changePercent !== null && (
                      <div
                        className={`text-xs font-mono tabular-nums font-medium ${
                          selectedEntry.changePercent >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatPercent(selectedEntry.changePercent)}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenSheet && (
                      <button
                        type="button"
                        onClick={() => onOpenSheet(selectedEntry.symbol)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold border border-slate-300 bg-white hover:border-[#103025] text-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <FileText className="w-4 h-4 text-[#103025]" />
                        Fiche complète
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!selectedAsset}
                      onClick={() => onAnalyzeAsset(selectedEntry.symbol)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-45 text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-4 h-4 text-[#C9F270]" />
                      Analyser avec GREENS IA
                    </button>
                  </div>
                </div>
              </div>

              {selectedEntry.unavailableReason && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>{selectedEntry.unavailableReason}</div>
                  </div>
                  {onOpenCsvImport && (
                    <button
                      type="button"
                      onClick={onOpenCsvImport}
                      className="text-xs font-semibold text-[#103025] hover:underline whitespace-nowrap"
                    >
                      Importer un CSV OHLCV →
                    </button>
                  )}
                </div>
              )}

              {selectedAsset && selectedAsset.history.length >= 2 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={selectedAsset.history}
                      margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="directoryChartFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#103025" stopOpacity={0.18} />
                          <stop offset="95%" stopColor="#103025" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        stroke="#94a3b8"
                        tick={{ fill: '#64748b', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#94a3b8"
                        tick={{ fill: '#64748b', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={70}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#103025',
                          borderColor: '#103025',
                          borderRadius: '0.5rem',
                          color: '#ffffff',
                          fontSize: '12px',
                        }}
                        formatter={(value: unknown) => [
                          formatPrice(Number(value), selectedAsset.currency),
                          'Cours de référence',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke="#103025"
                        strokeWidth={2}
                        fill="url(#directoryChartFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 px-4 py-6 text-xs text-slate-500 text-center">
                  Historique graphique indisponible pour cet instrument sans flux connecté.
                </div>
              )}

              {selectedAsset && (() => {
                const prevHistoryPoint =
                  selectedAsset.history.length >= 2
                    ? selectedAsset.history[selectedAsset.history.length - 2]?.value ?? null
                    : null;
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 text-xs">
                    <div>
                      <div className="text-slate-500">Clôture précédente</div>
                      <div className="mt-1 font-mono tabular-nums font-medium text-slate-900">
                        {prevHistoryPoint !== null
                          ? formatPrice(prevHistoryPoint, selectedAsset.currency)
                          : 'N/D'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Plus haut séance</div>
                      <div className="mt-1 font-mono tabular-nums font-medium text-slate-900">
                        {formatPrice(selectedAsset.dayHigh, selectedAsset.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Plus bas séance</div>
                      <div className="mt-1 font-mono tabular-nums font-medium text-slate-900">
                        {formatPrice(selectedAsset.dayLow, selectedAsset.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Catégorie & Devise</div>
                      <div className="mt-1 font-medium text-slate-900">
                        {selectedAsset.category} · {selectedAsset.currency}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </section>
          )}

          {/* Annuaire des places boursières (23 bourses) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#103025]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Places boursières suivies ({filteredExchanges.length})
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                Horaires locaux calculés en temps réel
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredExchanges.map((ex: ExchangeDirectoryEntry) => {
                const badge = getDataStatusBadge(ex.dataStatus);
                return (
                  <article
                    key={ex.code}
                    className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#103025]">{ex.code}</span>
                          <span className="text-slate-400">MIC {ex.mic}</span>
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{ex.name}</h4>
                        <div className="text-xs text-slate-500">
                          {ex.city}, {ex.country} · {REGION_LABELS[ex.region]}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold whitespace-nowrap shrink-0 ${badge.toneClass}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                        <Clock className="w-3.5 h-3.5 text-[#103025]" />
                        {ex.sessionStateLabel}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {ex.localTimeLabel} ({ex.tradingHoursLocal})
                      </span>
                    </div>

                    <div className="text-xs space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Indice : {ex.benchmarkName}</span>
                        <span className="font-mono">{ex.currency}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Source : {ex.primaryProviderName}
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">{ex.statusDetail}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Tableau des instruments filtrés */}
          <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Instruments & Actifs filtrés ({filteredInstruments.length})
              </h3>
              <span className="text-xs text-slate-500">
                Cliquez sur une ligne pour afficher les détails et le graphique
              </span>
            </div>

            {filteredInstruments.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                Aucun instrument ne correspond aux filtres sélectionnés.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-500">
                      <th className="text-left font-semibold px-5 py-3">Instrument</th>
                      <th className="text-left font-semibold px-4 py-3">Place & Pays</th>
                      <th className="text-right font-semibold px-4 py-3">Cours</th>
                      <th className="text-right font-semibold px-4 py-3">Var.</th>
                      <th className="text-left font-semibold px-4 py-3">Statut & Source</th>
                      <th className="text-right font-semibold px-5 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInstruments.map((inst) => {
                      const badge = getDataStatusBadge(inst.dataStatus);
                      const selected = selectedEntry?.symbol === inst.symbol;
                      const pos = (inst.changePercent ?? 0) >= 0;
                      return (
                        <tr
                          key={`${inst.exchangeCode}-${inst.symbol}`}
                          onClick={() => setSelectedInstrumentSymbol(inst.symbol)}
                          className={`cursor-pointer transition-colors ${
                            selected ? 'bg-[#F7F8F7]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-5 py-3">
                            <div className="font-semibold text-slate-900">{inst.name}</div>
                            <div className="font-mono text-[11px] text-slate-500">{inst.symbol}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="font-mono font-medium">{inst.exchangeCode}</div>
                            <div className="text-[11px] text-slate-500">{inst.country}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {inst.price !== null ? formatPrice(inst.price, inst.currency) : '—'}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                              inst.changePercent === null
                                ? 'text-slate-400'
                                : pos
                                  ? 'text-emerald-700'
                                  : 'text-rose-600'
                            }`}
                          >
                            {inst.changePercent !== null ? formatPercent(inst.changePercent) : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${badge.toneClass}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[220px]">
                              {inst.provider}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-3">
                              {onOpenSheet && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenSheet(inst.symbol);
                                  }}
                                  className="text-xs font-semibold text-slate-700 hover:text-[#103025] hover:underline whitespace-nowrap"
                                >
                                  Fiche
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={!inst.asset}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAnalyzeAsset(inst.symbol);
                                }}
                                className="text-xs font-semibold text-[#103025] hover:underline disabled:text-slate-300 disabled:no-underline whitespace-nowrap"
                              >
                                Analyser
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
