import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { CompanyAnalysisSheet as CompanySheetType } from '../shared/types.ts';
import { apiClient } from '../client/api.ts';
import {
  formatDateTimeFr,
  formatPercent,
  formatPrice,
  isSafeExternalUrl,
} from '../client/formatters.ts';

interface CompanyAnalysisSheetProps {
  symbol: string;
  availableSymbols: string[];
  onChangeSymbol: (symbol: string) => void;
  onAnalyzeAsset: (symbol: string) => void;
  onOpenCsvImport?: () => void;
}

const QUICK_SYMBOLS = [
  'EURUSD',
  'USDXOF',
  'USDNGN',
  'USDZAR',
  'AAPL',
  'MSFT',
  'NVDA',
  'JPM',
  'XOM',
  'SNTS.BRVM',
  'DANGCEM.NGX',
  'NPN.JSE',
];

function fmt(val: number | null | undefined, digits = 2, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/D';
  return `${val.toFixed(digits)}${suffix}`;
}

export function CompanyAnalysisSheet({
  symbol,
  availableSymbols,
  onChangeSymbol,
  onAnalyzeAsset,
  onOpenCsvImport,
}: CompanyAnalysisSheetProps) {
  const [inputSymbol, setInputSymbol] = useState(symbol);
  const [sheet, setSheet] = useState<CompanySheetType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInputSymbol(symbol);
  }, [symbol]);

  const load = async (target: string) => {
    const clean = target.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getCompanySheet(clean);
      setSheet(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger la fiche actif.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(symbol);
  }, [symbol]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputSymbol.trim().toUpperCase();
    if (!clean) return;
    if (clean !== symbol.toUpperCase()) onChangeSymbol(clean);
    else void load(clean);
  };

  const quickList = Array.from(new Set([...QUICK_SYMBOLS, ...availableSymbols.slice(0, 12)])).slice(
    0,
    14
  );

  return (
    <div className="space-y-6">
      {/* Sélecteur d'actif */}
      <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-3">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={inputSymbol}
              onChange={(e) => setInputSymbol(e.target.value.toUpperCase())}
              placeholder="Entrer un symbole (ex. AAPL, MSFT, EURUSD, USDNGN, SNTS.BRVM)…"
              className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-200 focus:outline-none focus:border-[#103025]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white"
          >
            Ouvrir la fiche
          </button>
          <button
            type="button"
            onClick={() => void load(symbol)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </form>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {quickList.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChangeSymbol(s)}
              className={`px-2 py-1 rounded border font-mono transition-colors ${
                s.toUpperCase() === symbol.toUpperCase()
                  ? 'bg-[#103025] text-white border-[#103025]'
                  : 'bg-[#F7F8F7] text-slate-700 border-slate-200 hover:border-[#103025]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      {loading && !sheet && (
        <div className="space-y-4">
          <div className="h-32 rounded-xl bg-white border border-slate-200 animate-pulse" />
          <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {sheet && (
        <>
          {/* Identité & Cotation */}
          <section className="rounded-xl bg-[#103025] text-white p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#C9F270]">
                <span>{sheet.symbol}</span>
                <span>·</span>
                <span>{sheet.exchangeCode}</span>
                <span>·</span>
                <span>{sheet.sector}</span>
                <span>·</span>
                <span>{sheet.dataStatus}</span>
              </div>
              <h2 className="font-display text-2xl font-bold">{sheet.name}</h2>
              <p className="text-xs text-slate-300">
                {sheet.exchangeName} · {sheet.country} · Devise {sheet.currency}
                {sheet.quote
                  ? ` · Source : ${sheet.quote.provider ?? sheet.quote.dataSourceLabel}`
                  : ''}
              </p>
              {sheet.unavailableReason && !sheet.quote && (
                <p className="text-xs text-amber-200 max-w-2xl pt-1">{sheet.unavailableReason}</p>
              )}
            </div>

            <div className="flex flex-col sm:items-end gap-2 shrink-0">
              {sheet.quote ? (
                <>
                  <div className="text-3xl font-mono font-bold tabular-nums">
                    {formatPrice(sheet.quote.price, sheet.currency)}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#C9F270]">
                    {formatPercent(sheet.quote.changePercent)} ·{' '}
                    {formatDateTimeFr(sheet.quote.sourceTimestamp ?? sheet.quote.lastUpdated)}
                  </div>
                  <button
                    type="button"
                    onClick={() => onAnalyzeAsset(sheet.symbol)}
                    className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C9F270] text-[#103025] hover:bg-[#d6f68c]"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Lancer analyse multi-agents
                  </button>
                </>
              ) : (
                <>
                  <div className="text-lg font-mono font-semibold text-amber-200">
                    Cotation non connectée
                  </div>
                  {onOpenCsvImport && (
                    <button
                      type="button"
                      onClick={onOpenCsvImport}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white"
                    >
                      Importer un CSV OHLCV TradingView
                    </button>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Indicateurs techniques & rendements multi-périodes */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#103025]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Indicateurs techniques calculés localement ({sheet.technical.barCount} barres)
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500">
                Tendance : {sheet.technical.trendDirection}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              {[
                ['SMA 20', fmt(sheet.technical.sma20, 4)],
                ['SMA 50', fmt(sheet.technical.sma50, 4)],
                ['SMA 200', fmt(sheet.technical.sma200, 4)],
                ['RSI 14', fmt(sheet.technical.rsi14, 1)],
                ['MACD', sheet.technical.macd ? fmt(sheet.technical.macd.line, 4) : 'N/D'],
                ['ATR 14', fmt(sheet.technical.atr14, 4)],
                ['Volatilité/an', fmt(sheet.technical.volatilityAnnualizedPercent, 1, ' %')],
                ['Drawdown max', fmt(sheet.technical.maxDrawdownPercent, 1, ' %')],
                ['Rend. 1 sem.', fmt(sheet.technical.returnsByPeriod?.w1, 2, ' %')],
                ['Rend. 1 mois', fmt(sheet.technical.returnsByPeriod?.m1, 2, ' %')],
                ['Rend. 3 mois', fmt(sheet.technical.returnsByPeriod?.m3, 2, ' %')],
                ['Rend. 6 mois', fmt(sheet.technical.returnsByPeriod?.m6, 2, ' %')],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
                  <div className="text-slate-500 text-[11px]">{label}</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                    {value}
                  </div>
                </div>
              ))}
            </div>

            {(sheet.technical.supportLevels.length > 0 ||
              sheet.technical.resistanceLevels.length > 0) && (
              <div className="flex flex-wrap gap-6 text-xs font-mono text-slate-600 pt-1">
                <span>
                  Supports :{' '}
                  {sheet.technical.supportLevels.map((v) => v.toFixed(4)).join(', ') || 'N/D'}
                </span>
                <span>
                  Résistances :{' '}
                  {sheet.technical.resistanceLevels.map((v) => v.toFixed(4)).join(', ') || 'N/D'}
                </span>
              </div>
            )}
          </section>

          {/* Fondamentaux SEC EDGAR (16 métriques) */}
          <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Données fondamentales ({sheet.fundamentals.provider})
                </h3>
                <p className="text-xs text-slate-500">{sheet.fundamentals.note}</p>
              </div>
              {sheet.fundamentals.sourceUrl && isSafeExternalUrl(sheet.fundamentals.sourceUrl) && (
                <a
                  href={sheet.fundamentals.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#103025] underline"
                >
                  Source SEC EDGAR
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            {sheet.fundamentals.available ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                      <th className="text-left px-5 py-2.5 font-medium">Indicateur</th>
                      <th className="text-right px-4 py-2.5 font-medium">Valeur</th>
                      <th className="text-left px-4 py-2.5 font-medium">Période</th>
                      <th className="text-left px-4 py-2.5 font-medium">Dépôt officiel</th>
                      <th className="text-left px-5 py-2.5 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {Object.entries(sheet.fundamentals.metrics).map(([key, m]) => (
                      <tr key={key}>
                        <td className="px-5 py-2.5 font-medium text-slate-800">{m.label || key}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {m.formatted}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{m.period ?? '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{m.filedAt ?? '—'}</td>
                        <td className="px-5 py-2.5 text-slate-500">{m.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-5 py-5 text-xs text-slate-600">
                Statut : <span className="font-mono font-semibold">{sheet.fundamentals.status}</span>{' '}
                — Données indisponibles (aucun ratio financier n’est inventé).
              </div>
            )}
          </section>

          {/* Score de risque 0-100 */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#103025]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Score de risque pondéré (0 à 100)
                </h3>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="text-xl font-bold text-[#103025]">
                  {sheet.riskScore.overallScore} / 100
                </span>
                <span className="px-2 py-0.5 rounded border border-slate-200 bg-[#F7F8F7] text-xs font-semibold">
                  {sheet.riskScore.level}
                </span>
                <span className="text-xs text-slate-500">
                  Couverture : {sheet.riskScore.dataCoveragePct} %
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {sheet.riskScore.factors.map((f) => {
                const pct = f.rawScore ?? 55;
                return (
                  <div key={f.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800">
                        {f.label}{' '}
                        <span className="text-slate-400 font-mono">({f.weight} %)</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {f.available ? `${f.rawScore}/100` : 'Manquant (neutre 55)'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          !f.available
                            ? 'bg-slate-300'
                            : pct >= 70
                              ? 'bg-rose-500'
                              : pct >= 45
                                ? 'bg-amber-500'
                                : 'bg-[#103025]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500">{f.evidence}</div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {sheet.riskScore.disclaimer}
            </p>
          </section>

          {/* Scénarios empiriques 3 horizons × 3 cas */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Estimation de scénarios empiriques (3 horizons × 3 cas)
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {sheet.returnScenarios.barsUsed} barres (min.{' '}
                {sheet.returnScenarios.minimumBarsRequired})
              </span>
            </div>

            {sheet.returnScenarios.status === 'INSUFFICIENT_DATA' ? (
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200 p-4 text-xs text-slate-600">
                <span className="font-mono font-semibold">INSUFFICIENT_DATA</span> —{' '}
                {sheet.returnScenarios.reason ??
                  'Au moins 30 barres historiques réelles ou importées sont nécessaires.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {sheet.returnScenarios.horizons.map((h) => (
                  <div
                    key={h.horizon}
                    className="rounded-xl border border-slate-200 bg-[#F7F8F7] p-4 space-y-3"
                  >
                    <div className="text-xs font-semibold text-[#103025]">{h.label}</div>
                    <div className="space-y-2">
                      {h.scenarios.map((s) => (
                        <div
                          key={s.case}
                          className="rounded-lg bg-white border border-slate-200/80 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold">
                            <span className="text-slate-800">{s.label}</span>
                            <span
                              className={`font-mono tabular-nums ${
                                s.expectedReturnPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {formatPercent(s.expectedReturnPct)}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            Fourchette : {formatPercent(s.minReturnPct)} à{' '}
                            {formatPercent(s.maxReturnPct)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[11px] text-slate-500">{sheet.returnScenarios.disclaimer}</p>
          </section>

          {/* Contexte macro, actualités liées, alertes et analyses passées */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#103025]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Actualités liées ({sheet.linkedNews.length})
                </h3>
              </div>
              {sheet.linkedNews.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Aucune dépêche RSS récente directement associée à {sheet.symbol}.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {sheet.linkedNews.map((n) => (
                    <li key={n.id} className="py-2.5 space-y-1">
                      <div className="font-semibold text-slate-800">{n.title}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {n.source} · {formatDateTimeFr(n.publishedAt)}
                        </span>
                        {isSafeExternalUrl(n.url) && (
                          <a
                            href={n.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#103025] underline"
                          >
                            Lire
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#103025]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Alertes actives / récentes ({sheet.relatedAlerts.length})
                  </h3>
                </div>
                {sheet.relatedAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune alerte enregistrée pour cet actif.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {sheet.relatedAlerts.map((a) => (
                      <li
                        key={a.id}
                        className="rounded-lg bg-[#F7F8F7] border border-slate-200 p-2.5 space-y-0.5"
                      >
                        <div className="flex justify-between font-mono text-[11px]">
                          <span className="font-semibold uppercase text-slate-800">
                            {a.severity} · {a.type}
                          </span>
                          <span className="text-slate-500">{a.status}</span>
                        </div>
                        <p className="text-slate-700">{a.explanation}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Repères macroéconomiques (FRED / BCE)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {sheet.macro.indicators.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5"
                    >
                      <div className="text-[11px] text-slate-500 truncate">{m.label}</div>
                      <div className="font-mono font-semibold text-slate-900 tabular-nums">
                        {m.value !== null ? `${m.value.toFixed(2)} ${m.unit}` : 'Indisponible'}
                      </div>
                      <div className="text-[10px] text-slate-400">{m.asOf ?? m.provider}</div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
