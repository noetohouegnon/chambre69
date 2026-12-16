import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Globe2, RefreshCw, Sparkles } from 'lucide-react';
import type { AfricanMarketsPayload, ProviderCoverageStatus } from '../shared/types.ts';
import { formatDateTimeFr, formatPercent, formatPrice } from '../client/formatters.ts';

interface AfricanMarketsViewProps {
  data: AfricanMarketsPayload | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAnalyzeAsset: (symbol: string) => void;
  onOpenCsvImport?: () => void;
}

function getCoverageLabel(status: ProviderCoverageStatus): string {
  switch (status) {
    case 'live':
      return 'Connecté (Fin de séance / Différé)';
    case 'partial_live':
      return 'Import CSV actif';
    case 'unconnected':
      return 'Non connecté';
    default:
      return 'Démo statique';
  }
}

export function AfricanMarketsView({
  data,
  loading,
  error,
  onRetry,
  onAnalyzeAsset,
  onOpenCsvImport,
}: AfricanMarketsViewProps) {
  const [selectedExchange, setSelectedExchange] = useState<'BRVM' | 'NGX' | 'JSE'>('BRVM');
  const [selectedAssetSymbol, setSelectedAssetSymbol] = useState<string>('BRVM-C');

  const activeExchange = useMemo(() => {
    if (!data) return null;
    return data.exchanges.find((e) => e.code === selectedExchange) ?? data.exchanges[0] ?? null;
  }, [data, selectedExchange]);

  const activeAsset = useMemo(() => {
    if (!activeExchange) return null;
    return (
      activeExchange.assets.find((a) => a.symbol === selectedAssetSymbol) ??
      activeExchange.assets[0] ??
      null
    );
  }, [activeExchange, selectedAssetSymbol]);

  const exchangeComparisonBars = useMemo(() => {
    if (!data) return [];
    return data.exchanges.map((ex) => ({
      name: ex.code,
      variation: ex.benchmarkChangePercent,
      benchmark: ex.benchmarkName,
    }));
  }, [data]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
        <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4">
        <h2 className="text-base font-semibold text-rose-900">
          Erreur lors du chargement des places africaines
        </h2>
        <p className="text-sm text-rose-700">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#103025] hover:bg-[#164233] text-white"
        >
          <RefreshCw className="w-4 h-4" />
          Réessayer
        </button>
      </div>
    );
  }

  if (!data || !activeExchange) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-xl bg-white border border-slate-200/90 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#103025]">
            {data.isDemo ? 'DONNÉES DÉMO AFRIQUE' : 'AUDIT COUVERTURE AFRIQUE'}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{data.notice}</span>
        </div>
        <span className="text-slate-500 whitespace-nowrap font-mono">
          {activeExchange.coverage.freshnessLabel} · {activeExchange.coverage.supportedSymbolsCount}/
          {activeExchange.coverage.totalTrackedCount} actifs
        </span>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {data.exchanges.map((ex) => {
          const isSelected = ex.code === activeExchange.code;
          const pos = ex.benchmarkChangePercent >= 0;
          return (
            <button
              key={ex.code}
              type="button"
              onClick={() => {
                setSelectedExchange(ex.code);
                setSelectedAssetSymbol(ex.benchmarkSymbol);
              }}
              className={`text-left p-5 rounded-xl border transition-colors ${
                isSelected
                  ? 'bg-[#103025] border-[#103025] text-white'
                  : 'bg-white border-slate-200/90 hover:border-slate-300 text-slate-900'
              }`}
            >
              <div
                className={`flex items-center justify-between text-xs ${
                  isSelected ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                <span
                  className={`font-mono font-semibold ${
                    isSelected ? 'text-[#C9F270]' : 'text-[#103025]'
                  }`}
                >
                  {ex.code}
                </span>
                <span>{getCoverageLabel(ex.coverage.coverageStatus)}</span>
              </div>
              <div className="mt-1.5 text-sm font-semibold truncate">{ex.fullName}</div>
              <div className={`mt-1 text-xs ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                {ex.countryOrZone} · {ex.city}
              </div>
              <div
                className={`mt-4 flex items-baseline justify-between gap-2 pt-3 border-t ${
                  isSelected ? 'border-white/15' : 'border-slate-100'
                }`}
              >
                <div>
                  <div className={`text-xs ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                    {ex.benchmarkName}
                  </div>
                  <div className="font-mono tabular-nums text-lg font-semibold">
                    {ex.coverage.coverageStatus === 'unconnected'
                      ? 'Non connecté'
                      : ex.benchmarkAvailable === false
                        ? 'Indice non importé'
                        : formatPrice(ex.benchmarkValue, ex.currency)}
                  </div>
                </div>
                {ex.coverage.coverageStatus !== 'unconnected' && ex.benchmarkAvailable !== false && (
                  <span
                    className={`font-mono tabular-nums text-xs font-semibold ${
                      isSelected
                        ? pos
                          ? 'text-[#C9F270]'
                          : 'text-rose-300'
                        : pos
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                    }`}
                  >
                    {formatPercent(ex.benchmarkChangePercent)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </section>

      <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-5 py-3 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div>
            <span className="font-semibold text-slate-800">
              Statut connecteur {activeExchange.code} :
            </span>{' '}
            {activeExchange.coverage.note}
          </div>
          {activeExchange.coverage.limitations &&
            activeExchange.coverage.limitations.length > 0 && (
              <div className="text-[11px] text-slate-500">
                Limites : {activeExchange.coverage.limitations.join(' · ')}
              </div>
            )}
        </div>
        <span className="font-mono text-slate-500 shrink-0">
          Fraîcheur : {activeExchange.coverage.freshnessLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{activeExchange.code}</span>
                <span aria-hidden="true">·</span>
                <span>Devise : {activeExchange.currency}</span>
                <span aria-hidden="true">·</span>
                <span>Séance : {activeExchange.tradingHours}</span>
                {activeAsset && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] font-semibold text-[#103025]">
                      {activeAsset.freshnessStatus ?? (activeAsset.isDemo ? 'DEMO' : 'END_OF_DAY')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-slate-600">
                      {activeAsset.validationStatus ?? 'VALID'}
                    </span>
                  </>
                )}
              </div>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">
                {activeAsset ? `${activeAsset.name} (${activeAsset.symbol})` : activeExchange.fullName}
              </h2>
              {activeAsset && (
                <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                  Source : {formatDateTimeFr(activeAsset.sourceTimestamp ?? activeAsset.lastUpdated)}
                  {activeAsset.fetchedAt ? ` · Récupéré : ${formatDateTimeFr(activeAsset.fetchedAt)}` : ''}
                </div>
              )}
            </div>

            {activeAsset && (
              <button
                type="button"
                onClick={() => onAnalyzeAsset(activeAsset.symbol)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#103025] hover:bg-[#164233] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-4 h-4 text-[#C9F270]" />
                Analyser {activeAsset.symbol}
              </button>
            )}
          </div>

          {activeAsset ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activeAsset.history} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={['auto', 'auto']}
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={72}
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
                      formatPrice(Number(value), activeAsset.currency),
                      activeAsset.name,
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#103025"
                    strokeWidth={2.2}
                    dot={{ r: 3, fill: '#103025' }}
                    activeDot={{ r: 5, fill: '#65a30d' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-10 text-center space-y-3 text-sm text-slate-500">
              <p>
                Aucun connecteur officiel gratuit connecté pour {activeExchange.code} en mode réel.
                Aucune cote fictive n’est affichée.
              </p>
              {onOpenCsvImport && (
                <button
                  type="button"
                  onClick={onOpenCsvImport}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white"
                >
                  Importer un fichier CSV OHLCV {activeExchange.code} (0 FCFA)
                </button>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              Repères macroéconomiques · {activeExchange.code} (Cap. totale :{' '}
              {activeExchange.totalMarketCapLabel})
            </div>
            <ul className="space-y-1.5 text-sm text-slate-600">
              {activeExchange.macroHighlights.map((point, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[#103025] font-mono text-xs font-semibold mt-1">
                    0{idx + 1}.
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="rounded-xl bg-white border border-slate-200/90 p-6 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Globe2 className="w-4 h-4 text-[#103025]" />
              <span>Dynamique comparée ({activeExchange.coverage.freshnessLabel})</span>
            </div>
            <h3 className="mt-1 text-base font-semibold text-slate-900">
              Variation des indices africains
            </h3>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={exchangeComparisonBars} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="#94a3b8"
                  tick={{ fill: '#334155', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  stroke="#94a3b8"
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  unit="%"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#103025',
                    borderColor: '#103025',
                    borderRadius: '0.5rem',
                    color: '#ffffff',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown) => [formatPercent(Number(value)), 'Variation']}
                />
                <Bar dataKey="variation" fill="#103025" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Les performances affichées sont exprimées en devise locale ({activeExchange.currency}) et
            reflètent uniquement le connecteur explicitement actif.
          </p>
        </section>
      </div>

      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">
            Valeurs et indices suivis · {activeExchange.fullName}
          </h3>
          <span className="text-xs text-slate-500">
            {activeExchange.assets.length > 0
              ? 'Cliquez sur une ligne pour inspecter la courbe ou lancer une analyse IA'
              : 'Aucun titre retourné (connecteur non raccordé en mode réel)'}
          </span>
        </div>

        {activeExchange.assets.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                  <th className="text-left font-medium px-5 py-3">Titre / Symbole</th>
                  <th className="text-left font-medium px-4 py-3">Secteur</th>
                  <th className="text-right font-medium px-4 py-3">
                    Cours ({activeExchange.currency})
                  </th>
                  <th className="text-right font-medium px-4 py-3">Variation</th>
                  <th className="text-right font-medium px-4 py-3">Volume / Cap.</th>
                  <th className="text-right font-medium px-5 py-3">Analyse</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeExchange.assets.map((asset) => {
                  const pos = asset.changePercent >= 0;
                  const isSelected = activeAsset?.symbol === asset.symbol;
                  return (
                    <tr
                      key={asset.symbol}
                      onClick={() => setSelectedAssetSymbol(asset.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#C9F270]/20' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">{asset.name}</div>
                        <div className="text-xs font-mono text-slate-500">{asset.symbol}</div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">{asset.sector ?? asset.category}</td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-900">
                        {formatPrice(asset.price, asset.currency)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono tabular-nums font-medium ${
                          pos ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatPercent(asset.changePercent)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs font-mono tabular-nums text-slate-500">
                        <div>{asset.volumeLabel}</div>
                        {asset.marketCapLabel && <div>{asset.marketCapLabel}</div>}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyzeAsset(asset.symbol);
                          }}
                          className="text-xs font-semibold text-[#103025] hover:underline whitespace-nowrap"
                        >
                          Analyser avec l’IA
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
  );
}
