import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, AlertTriangle, RefreshCw, Sparkles } from 'lucide-react';
import type { DataFreshnessStatus, DataValidationStatus, MarketAsset, MarketOverviewPayload } from '../shared/types.ts';
import { formatDateTimeFr, formatPercent, formatPrice } from '../client/formatters.ts';

interface GlobalOverviewViewProps {
  data: MarketOverviewPayload | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAnalyzeAsset: (symbol: string) => void;
}

function getFreshnessBadge(status?: DataFreshnessStatus, isDemo?: boolean): {
  label: string;
  toneClass: string;
} {
  const effective = status ?? (isDemo ? 'DEMO' : 'END_OF_DAY');
  switch (effective) {
    case 'REALTIME':
      return { label: 'TEMPS RÉEL', toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
    case 'DELAYED':
      return { label: 'DIFFÉRÉ', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
    case 'END_OF_DAY':
      return { label: 'FIN DE SÉANCE (EOD)', toneClass: 'text-[#103025] bg-[#C9F270]/30 border-[#103025]/20' };
    case 'HISTORICAL':
      return { label: 'HISTORIQUE', toneClass: 'text-slate-700 bg-slate-100 border-slate-200' };
    case 'CACHED':
      return { label: 'EN CACHE', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
    case 'UNAVAILABLE':
      return { label: 'INDISPONIBLE', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
    case 'DEMO':
    default:
      return { label: 'DÉMO STATIQUE', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
  }
}

function getValidationBadge(status?: DataValidationStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'REJECTED':
      return { label: 'REJETÉ', toneClass: 'text-rose-800 bg-rose-50 border-rose-200' };
    case 'SUSPECT':
      return { label: 'SUSPECT', toneClass: 'text-amber-900 bg-amber-50 border-amber-200' };
    case 'VALID':
    default:
      return { label: 'VALIDE', toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
  }
}

export function GlobalOverviewView({
  data,
  loading,
  error,
  onRetry,
  onAnalyzeAsset,
}: GlobalOverviewViewProps) {
  const [selectedSymbol, setSelectedSymbol] = useState<string>('SPX');

  const allItems = useMemo(() => {
    if (!data) return [];
    return [...data.indices, ...data.commoditiesAndFx];
  }, [data]);

  const activeAsset: MarketAsset | null = useMemo(() => {
    if (allItems.length === 0) return null;
    return allItems.find((a) => a.symbol === selectedSymbol) ?? allItems[0];
  }, [allItems, selectedSymbol]);

  const alphaQuota = useMemo(
    () => data?.quotaSummary?.providers.find((p) => p.providerId === 'alpha_vantage') ?? null,
    [data]
  );

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4">
        <h2 className="text-base font-semibold text-rose-900">
          Impossible de charger la vue mondiale des marchés
        </h2>
        <p className="text-sm text-rose-700">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#103025] hover:bg-[#164233] text-white transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          Réessayer
        </button>
      </div>
    );
  }

  if (!data) return null;

  const overviewFreshness = getFreshnessBadge(data.freshnessStatus, data.isDemo);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-xl bg-white border border-slate-200/90 text-xs text-slate-600">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${overviewFreshness.toneClass}`}>
              {overviewFreshness.label}
            </span>
            <span>{data.providerName}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500">
              Couverture : {data.coverage.supportedSymbolsCount}/{data.coverage.totalTrackedCount} ({data.coverage.freshnessLabel})
            </span>
            {alphaQuota && !data.isDemo && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-600">
                  Quota Alpha Vantage : {alphaQuota.remainingDaily}/{alphaQuota.safetyDailyLimit} jour ·{' '}
                  {alphaQuota.remainingMinute}/{alphaQuota.safetyMinuteLimit} min
                </span>
              </>
            )}
          </div>
          {data.coverage.limitations && data.coverage.limitations.length > 0 && (
            <div className="text-[11px] text-slate-500">
              {data.coverage.limitations.join(' · ')}
            </div>
          )}
          {data.licenseNotice && (
            <div className="text-[11px] text-slate-500">
              {data.licenseNotice}
            </div>
          )}
        </div>
        <div className="font-mono tabular-nums text-slate-500 whitespace-nowrap text-right">
          <div>Récupéré : {formatDateTimeFr(data.fetchedAt ?? data.generatedAt)}</div>
          {typeof data.cacheAgeSeconds === 'number' && data.cacheAgeSeconds > 0 && (
            <div className="text-[11px]">Âge cache : {data.cacheAgeSeconds} s</div>
          )}
        </div>
      </div>

      {data.isStale && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <span className="font-semibold">Cache dégradé actif :</span>{' '}
          {data.staleReason ?? 'Le fournisseur distant a retourné une erreur ; les dernières données valides connues sont affichées.'}
        </div>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {data.indices.slice(0, 4).map((asset) => {
          const isPositive = asset.changePercent >= 0;
          const isSelected = activeAsset?.symbol === asset.symbol;
          return (
            <button
              key={asset.symbol}
              type="button"
              onClick={() => setSelectedSymbol(asset.symbol)}
              className={`text-left p-5 rounded-xl border transition-colors ${
                isSelected
                  ? 'bg-white border-[#103025] shadow-xs'
                  : 'bg-white border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-700">{asset.symbol}</span>
                <span>{asset.exchange}</span>
              </div>
              <div className="mt-2 text-sm font-medium text-slate-800 truncate">{asset.name}</div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatPrice(asset.price, asset.currency)}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold ${
                    isPositive ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {isPositive ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {formatPercent(asset.changePercent)}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {activeAsset && (() => {
        const assetFreshness = getFreshnessBadge(activeAsset.freshnessStatus, activeAsset.isDemo);
        const assetValidation = getValidationBadge(activeAsset.validationStatus);
        return (
          <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{activeAsset.exchange}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeAsset.sector ?? activeAsset.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${assetFreshness.toneClass}`}>
                    {assetFreshness.label}
                  </span>
                  <span className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${assetValidation.toneClass}`}>
                    {assetValidation.label}
                  </span>
                </div>
                <h2 className="mt-1 text-xl font-semibold text-slate-900">
                  {activeAsset.name}{' '}
                  <span className="font-mono text-sm font-normal text-slate-500">
                    ({activeAsset.symbol})
                  </span>
                </h2>
                <div className="mt-1 text-[11px] font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-0.5">
                  <span>
                    Séance / source : {activeAsset.sessionDate ? `${activeAsset.sessionDate} · ` : ''}
                    {formatDateTimeFr(activeAsset.sourceTimestamp ?? activeAsset.lastUpdated)}
                  </span>
                  {activeAsset.fetchedAt && (
                    <span>Récupéré : {formatDateTimeFr(activeAsset.fetchedAt)}</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="text-right">
                  <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {formatPrice(activeAsset.price, activeAsset.currency)}
                  </div>
                  <div
                    className={`text-xs font-mono tabular-nums font-medium ${
                      activeAsset.changePercent >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {activeAsset.changePercent >= 0 ? 'Hausse' : 'Baisse'} ·{' '}
                    {formatPercent(activeAsset.changePercent)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAnalyzeAsset(activeAsset.symbol)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#103025] hover:bg-[#164233] text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4 text-[#C9F270]" />
                  Analyser avec l’IA
                </button>
              </div>
            </div>

            {activeAsset.validationIssues && activeAsset.validationIssues.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Avertissement validation :</span>{' '}
                  {activeAsset.validationIssues.join(' · ')}
                </div>
              </div>
            )}

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activeAsset.history} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="globalChartFillLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#103025" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#103025" stopOpacity={0} />
                    </linearGradient>
                  </defs>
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
                      'Cours de référence',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#103025"
                    strokeWidth={2}
                    fill="url(#globalChartFillLight)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Plus haut séance</div>
                <div className="mt-1 font-mono tabular-nums text-slate-900 font-medium">
                  {formatPrice(activeAsset.dayHigh, activeAsset.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Plus bas séance</div>
                <div className="mt-1 font-mono tabular-nums text-slate-900 font-medium">
                  {formatPrice(activeAsset.dayLow, activeAsset.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Volume indicatif</div>
                <div className="mt-1 font-mono tabular-nums text-slate-900 font-medium">
                  {activeAsset.volumeLabel}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Fournisseur & type</div>
                <div className="mt-1 text-slate-900 font-medium truncate">
                  {activeAsset.isDemo ? 'Démo statique' : activeAsset.provider ?? activeAsset.dataSourceLabel}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Indices boursiers mondiaux</h3>
            <span className="text-xs text-slate-500">{data.indices.length} indices suivis</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                  <th className="text-left font-medium px-5 py-3">Indice</th>
                  <th className="text-right font-medium px-4 py-3">Niveau</th>
                  <th className="text-right font-medium px-4 py-3">Var.</th>
                  <th className="text-right font-medium px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.indices.map((item) => {
                  const pos = item.changePercent >= 0;
                  return (
                    <tr
                      key={item.symbol}
                      onClick={() => setSelectedSymbol(item.symbol)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {item.symbol} · {item.exchange}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                        {formatPrice(item.price, item.currency)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                          pos ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatPercent(item.changePercent)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyzeAsset(item.symbol);
                          }}
                          className="text-xs font-semibold text-[#103025] hover:underline whitespace-nowrap"
                        >
                          Analyser
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Matières premières & Devises clés
            </h3>
            <span className="text-xs text-slate-500">
              {data.commoditiesAndFx.length} actifs macro
            </span>
          </div>
          {data.commoditiesAndFx.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              Aucun actif matière première ou devise retourné par le fournisseur actif.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                    <th className="text-left font-medium px-5 py-3">Actif</th>
                    <th className="text-right font-medium px-4 py-3">Cours</th>
                    <th className="text-right font-medium px-4 py-3">Var.</th>
                    <th className="text-right font-medium px-5 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.commoditiesAndFx.map((item) => {
                    const pos = item.changePercent >= 0;
                    return (
                      <tr
                        key={item.symbol}
                        onClick={() => setSelectedSymbol(item.symbol)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {item.symbol} · {item.sector}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {formatPrice(item.price, item.currency)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                            pos ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {formatPercent(item.changePercent)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAnalyzeAsset(item.symbol);
                            }}
                            className="text-xs font-semibold text-[#103025] hover:underline whitespace-nowrap"
                          >
                            Analyser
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
  );
}
