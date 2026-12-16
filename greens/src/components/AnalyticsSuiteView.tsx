import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  Calendar,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  BacktestResult,
  BacktestStrategyId,
  CurrencyAnalysisRow,
  FinancialCalendarEvent,
  NewsImportanceLevel,
  RiskReturnComparisonRow,
  SectorAnalysisRow,
} from '../shared/types.ts';
import { WalkForwardPanel } from './WalkForwardPanel.tsx';
import { apiClient } from '../client/api.ts';
import { formatDateTimeFr, formatPercent, isSafeExternalUrl } from '../client/formatters.ts';

type SubTab = 'risk_return' | 'sectors' | 'currencies' | 'calendar' | 'backtest' | 'reliability';

interface AnalyticsSuiteViewProps {
  authenticated: boolean;
  onRequestAuth: (reason: string) => void;
  onOpenSheet: (symbol: string) => void;
  availableSymbols: string[];
}

export function AnalyticsSuiteView({
  authenticated,
  onRequestAuth,
  onOpenSheet,
  availableSymbols,
}: AnalyticsSuiteViewProps) {
  const [tab, setTab] = useState<SubTab>('risk_return');
  const [riskRows, setRiskRows] = useState<RiskReturnComparisonRow[]>([]);
  const [sectors, setSectors] = useState<SectorAnalysisRow[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyAnalysisRow[]>([]);
  const [events, setEvents] = useState<FinancialCalendarEvent[]>([]);
  const [calendarNote, setCalendarNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Formulaire événement manuel
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(new Date().toISOString().slice(0, 10));
  const [evSymbol, setEvSymbol] = useState('');
  const [evType, setEvType] = useState<FinancialCalendarEvent['eventType']>('manual');
  const [evImportance, setEvImportance] = useState<NewsImportanceLevel>('Modérée');

  // Formulaire backtest
  const [btSymbol, setBtSymbol] = useState('EURUSD');
  const [btStrategy, setBtStrategy] = useState<BacktestStrategyId>('sma_crossover');
  const [btCapital, setBtCapital] = useState(10000);
  const [btFeeBps, setBtFeeBps] = useState(10);
  const [btSlipBps, setBtSlipBps] = useState(5);
  const [btLoading, setBtLoading] = useState(false);
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);
  const [btComparison, setBtComparison] = useState<BacktestResult[] | null>(null);

  useEffect(() => {
    let active = true;
    const loadTab = async () => {
      if (tab === 'backtest' || tab === 'reliability') return;
      setLoading(true);
      setError(null);
      try {
        if (tab === 'risk_return') {
          const res = await apiClient.getRiskReturnTable();
          if (active) setRiskRows(res.rows);
        } else if (tab === 'sectors') {
          const res = await apiClient.getSectorAnalysis();
          if (active) setSectors(res.sectors);
        } else if (tab === 'currencies') {
          const res = await apiClient.getCurrencyAnalysis();
          if (active) setCurrencies(res.currencies);
        } else if (tab === 'calendar') {
          const res = await apiClient.getFinancialCalendar();
          if (active) {
            setEvents(res.events);
            setCalendarNote(res.note);
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Erreur chargement analytique.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadTab();
    return () => {
      active = false;
    };
  }, [tab]);

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour ajouter un événement au calendrier.');
      return;
    }
    if (evTitle.trim().length < 3) return;
    setError(null);
    try {
      const res = await apiClient.addManualCalendarEvent({
        title: evTitle.trim(),
        date: evDate,
        eventType: evType,
        symbol: evSymbol.trim().toUpperCase() || null,
        importance: evImportance,
      });
      setEvents((prev) => [res.event, ...prev].sort((a, b) => b.date.localeCompare(a.date)));
      setEvTitle('');
      setEvSymbol('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ajouter l’événement.');
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!authenticated) return;
    try {
      await apiClient.deleteManualCalendarEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer l’événement.');
    }
  };

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour lancer un backtest historique.');
      return;
    }
    setBtLoading(true);
    setError(null);
    try {
      const res = await apiClient.runBacktest({
        symbol: btSymbol.trim().toUpperCase(),
        strategy: btStrategy,
        initialCapital: btCapital,
        feeBps: btFeeBps,
        slippageBps: btSlipBps,
      });
      setBtResult(res);
    } catch (err) {
      setBtResult(null);
      setError(err instanceof Error ? err.message : 'Échec du backtest.');
    } finally {
      setBtLoading(false);
    }
  };

  const handleCompareBacktests = async () => {
    if (!authenticated) {
      onRequestAuth('Connectez-vous pour comparer les stratégies.');
      return;
    }
    setBtLoading(true);
    setError(null);
    try {
      const res = await apiClient.compareBacktests({
        symbol: btSymbol.trim().toUpperCase(),
        initialCapital: btCapital,
        feeBps: btFeeBps,
        slippageBps: btSlipBps,
      });
      setBtComparison(res.results);
      if (res.errors.length) setError(res.errors.map((e) => e.error).join(' | '));
    } catch (err) {
      setBtComparison(null);
      setError(err instanceof Error ? err.message : 'Échec de la comparaison.');
    } finally {
      setBtLoading(false);
    }
  };

  const scatterData = riskRows
    .filter((r) => r.volatilityPct !== null && r.historicalReturnPct !== null)
    .map((r) => ({
      symbol: r.symbol,
      x: r.volatilityPct as number,
      y: r.historicalReturnPct as number,
      z: r.riskScore ?? 50,
    }));

  const tabs: Array<{ id: SubTab; label: string }> = [
    { id: 'risk_return', label: 'Risque / Rendement' },
    { id: 'sectors', label: 'Secteurs (8)' },
    { id: 'currencies', label: 'Devises (XOF/NGN/ZAR)' },
    { id: 'calendar', label: 'Calendrier financier' },
    { id: 'backtest', label: 'Backtesting' },
    { id: 'reliability', label: 'Fiabilité GREENS IA' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90 w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === t.id ? 'bg-[#103025] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      {loading && (
        <div className="h-56 rounded-xl bg-white border border-slate-200 animate-pulse" />
      )}

      {/* 1. Risque / Rendement */}
      {!loading && tab === 'risk_return' && (
        <div className="space-y-6">
          {scatterData.length > 0 && (
            <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Carte Volatilité annualisée vs Rendement observé (actifs réels / importés)
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" dataKey="x" name="Volatilité" unit="%" tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name="Rendement" unit="%" tick={{ fontSize: 11 }} />
                    <ZAxis type="number" dataKey="z" range={[60, 260]} name="Risque" />
                    <Tooltip
                      cursor={{ strokeDasharray: '3 3' }}
                      formatter={(val: unknown, name: unknown) => [
                        typeof val === 'number' ? `${val.toFixed(2)}` : String(val),
                        String(name),
                      ]}
                      labelFormatter={(_l, payload) =>
                        payload?.[0]?.payload?.symbol ? String(payload[0].payload.symbol) : ''
                      }
                    />
                    <Scatter data={scatterData} fill="#103025" />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          <section className="rounded-xl bg-white border border-slate-200/90 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Actif</th>
                  <th className="text-left px-3 py-2.5 font-medium">Statut</th>
                  <th className="text-right px-3 py-2.5 font-medium">Rend. hist.</th>
                  <th className="text-right px-3 py-2.5 font-medium">Volatilité/an</th>
                  <th className="text-right px-3 py-2.5 font-medium">Drawdown</th>
                  <th className="text-right px-3 py-2.5 font-medium">Risque /100</th>
                  <th className="text-right px-4 py-2.5 font-medium">Scén. central 6m</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {riskRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      Aucun actif réel ou importé disponible pour le classement.
                    </td>
                  </tr>
                ) : (
                  riskRows.map((r) => (
                    <tr key={r.symbol} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenSheet(r.symbol)}
                          className="font-mono font-semibold text-[#103025] hover:underline"
                        >
                          {r.symbol}
                        </button>
                        <div className="text-[11px] text-slate-500">{r.name}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">{r.dataStatus}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.historicalReturnPct !== null ? formatPercent(r.historicalReturnPct) : 'N/D'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.volatilityPct !== null ? `${r.volatilityPct.toFixed(1)} %` : 'N/D'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.maxDrawdownPct !== null ? `${r.maxDrawdownPct.toFixed(1)} %` : 'N/D'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {r.riskScore ?? 'N/D'} ({r.riskLevel ?? '—'})
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {r.centralMediumTermReturnPct !== null
                          ? formatPercent(r.centralMediumTermReturnPct)
                          : 'INSUFFICIENT_DATA'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* 2. Secteurs */}
      {!loading && tab === 'sectors' && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {sectors.map((s) => (
            <div
              key={s.sector}
              className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{s.sector}</h3>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-200 bg-[#F7F8F7]">
                  {s.realAssetsCount}/{s.assetsCount} réels
                </span>
              </div>
              {s.status === 'AVAILABLE' ? (
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-400">Rend. moy.</div>
                    <div className="font-semibold">
                      {s.averageReturnPct !== null ? formatPercent(s.averageReturnPct) : 'N/D'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Vol. moy.</div>
                    <div className="font-semibold">
                      {s.averageVolatilityPct !== null ? `${s.averageVolatilityPct.toFixed(1)}%` : 'N/D'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Risque</div>
                    <div className="font-semibold">{s.averageRiskScore ?? 'N/D'}</div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] font-mono text-slate-500">INSUFFICIENT_DATA</div>
              )}
              <p className="text-[11px] text-slate-500">{s.note}</p>
              {s.symbols.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {s.symbols.slice(0, 6).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onOpenSheet(sym)}
                      className="px-1.5 py-0.5 rounded bg-[#F7F8F7] border border-slate-200 font-mono text-[10px] hover:border-[#103025]"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* 3. Devises */}
      {!loading && tab === 'currencies' && (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {currencies.map((c) => (
            <div
              key={c.symbol}
              className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onOpenSheet(c.symbol)}
                  className="font-mono font-bold text-sm text-[#103025] hover:underline"
                >
                  {c.label}
                </button>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-200 bg-[#F7F8F7]">
                  {c.status}
                </span>
              </div>
              <div className="text-2xl font-mono font-bold tabular-nums text-slate-900">
                {c.rate !== null ? c.rate.toFixed(4) : 'Indisponible'}{' '}
                <span className="text-xs font-normal text-slate-500">{c.quote}</span>
              </div>
              <div className="flex gap-4 font-mono text-[11px] text-slate-600 tabular-nums">
                <span>1m : {c.return1mPct !== null ? formatPercent(c.return1mPct) : 'N/D'}</span>
                <span>Vol. : {c.volatilityPct !== null ? `${c.volatilityPct.toFixed(1)}%` : 'N/D'}</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">{c.impactNote}</p>
              <div className="text-[10px] font-mono text-slate-400">
                {c.provider} {c.asOf ? `· ${formatDateTimeFr(c.asOf)}` : ''}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4. Calendrier financier */}
      {!loading && tab === 'calendar' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddEvent}
            className="rounded-xl bg-white border border-slate-200/90 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label className="lg:col-span-2 space-y-1">
              <span className="text-slate-600">Ajouter un événement manuel</span>
              <input
                type="text"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="Ex. Publication résultats annuels…"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">Date</span>
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">Symbole (opt.)</span>
              <input
                type="text"
                value={evSymbol}
                onChange={(e) => setEvSymbol(e.target.value.toUpperCase())}
                placeholder="AAPL"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={evType}
                onChange={(e) => setEvType(e.target.value as FinancialCalendarEvent['eventType'])}
                className="px-2 py-1.5 rounded-lg border border-slate-200"
              >
                <option value="manual">Manuel</option>
                <option value="earnings">Résultats</option>
                <option value="central_bank">Banque centr.</option>
                <option value="economic">Éco</option>
                <option value="dividend">Dividende</option>
              </select>
              <select
                value={evImportance}
                onChange={(e) => setEvImportance(e.target.value as NewsImportanceLevel)}
                className="px-2 py-1.5 rounded-lg border border-slate-200"
              >
                <option value="Faible">Faible</option>
                <option value="Modérée">Modérée</option>
                <option value="Élevée">Élevée</option>
                <option value="Critique">Critique</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#103025] text-white font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter
            </button>
          </form>

          {calendarNote && <p className="text-xs text-slate-500">{calendarNote}</p>}

          <section className="rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100">
            {events.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                Aucun événement daté pour le moment.
              </div>
            ) : (
              events.slice(0, 60).map((ev) => (
                <div
                  key={ev.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                      <Calendar className="w-3.5 h-3.5 text-[#103025]" />
                      <span className="font-semibold text-slate-800">{ev.date}</span>
                      <span>· {ev.eventType}</span>
                      <span>· {ev.importance}</span>
                      <span>· {ev.source}</span>
                      {ev.symbol && (
                        <button
                          type="button"
                          onClick={() => onOpenSheet(ev.symbol as string)}
                          className="text-[#103025] font-semibold underline"
                        >
                          {ev.symbol}
                        </button>
                      )}
                    </div>
                    <div className="font-medium text-slate-900">{ev.title}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {ev.url && isSafeExternalUrl(ev.url) && (
                      <a
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#103025] underline"
                      >
                        Source <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {ev.isManual && authenticated && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteEvent(ev.id)}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                        aria-label="Supprimer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* 5. Backtesting */}
      {tab === 'reliability' && (
        <WalkForwardPanel authenticated={Boolean(authenticated)} onRequestAuth={onRequestAuth} />
      )}

      {tab === 'backtest' && (
        <div className="space-y-6">
          <form
            onSubmit={handleRunBacktest}
            className="rounded-xl bg-white border border-slate-200/90 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs items-end"
          >
            <label className="space-y-1">
              <span className="text-slate-600">Actif (avec historique)</span>
              <input
                list="bt-symbols"
                value={btSymbol}
                onChange={(e) => setBtSymbol(e.target.value.toUpperCase())}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono"
              />
              <datalist id="bt-symbols">
                {Array.from(new Set(['EURUSD', 'USDJPY', 'GBPUSD', 'USDCHF', 'USDZAR', ...availableSymbols])).map(
                  (s) => (
                    <option key={s} value={s} />
                  )
                )}
              </datalist>
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="text-slate-600">Stratégie (exécution barre i+1)</span>
              <select
                value={btStrategy}
                onChange={(e) => setBtStrategy(e.target.value as BacktestStrategyId)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200"
              >
                <option value="sma_crossover">Croisement SMA 20 / 50</option>
                <option value="rsi_mean_reversion">Retour moyenne RSI 14 (30/70)</option>
                <option value="macd_crossover">Croisement MACD (12/26/9)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">Capital initial</span>
              <input
                type="number"
                min={100}
                value={btCapital}
                onChange={(e) => setBtCapital(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-600">Frais bps</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={btFeeBps}
                  onChange={(e) => setBtFeeBps(Number(e.target.value))}
                  className="w-full px-2 py-2 rounded-lg border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Slip bps</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={btSlipBps}
                  onChange={(e) => setBtSlipBps(Number(e.target.value))}
                  className="w-full px-2 py-2 rounded-lg border border-slate-200 font-mono"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={btLoading}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#103025] text-white font-semibold disabled:opacity-60"
            >
              {btLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-[#C9F270]" />}
              Simuler
            </button>
            <button
              type="button"
              disabled={btLoading}
              onClick={() => void handleCompareBacktests()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold disabled:opacity-60"
            >
              Comparer les 3 stratégies
            </button>
          </form>

          {btComparison && btComparison.length > 0 && (
            <section className="rounded-xl bg-white border border-slate-200/90 overflow-x-auto">
              <table className="w-full text-xs">
                <caption className="text-left px-4 pt-3 pb-2 font-semibold text-slate-900">
                  Comparaison sur la même série et les mêmes frais (classée par rendement total)
                </caption>
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {['Stratégie', 'Rendement', 'Annualisé', 'Drawdown max', 'Sharpe', 'Sortino', 'Réussite', 'Transactions', 'Profit factor', 'Buy & Hold'].map((h) => (
                      <th key={h} scope="col" className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {btComparison.map((r) => (
                    <tr key={r.strategy} className="border-t border-slate-100">
                      <th scope="row" className="px-3 py-2 text-left font-sans font-semibold text-slate-900">{r.strategyLabel}</th>
                      <td className="px-3 py-2">{formatPercent(r.totalReturnPct)}</td>
                      <td className="px-3 py-2">{r.cagrPct !== null ? formatPercent(r.cagrPct) : 'N/D'}</td>
                      <td className="px-3 py-2">{r.maxDrawdownPct.toFixed(2)} %</td>
                      <td className="px-3 py-2">{r.historicalSharpeRatio?.toFixed(2) ?? 'N/D'}</td>
                      <td className="px-3 py-2">{r.sortinoRatio?.toFixed(2) ?? 'N/D'}</td>
                      <td className="px-3 py-2">{r.winRatePct !== null ? `${r.winRatePct.toFixed(0)} %` : '—'}</td>
                      <td className="px-3 py-2">{r.tradesCount}</td>
                      <td className="px-3 py-2" title={r.profitFactorNote}>{r.profitFactor?.toFixed(2) ?? 'N/D'}</td>
                      <td className="px-3 py-2">{formatPercent(r.benchmark.totalReturnPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {btResult && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                {[
                  ['Rendement strat.', formatPercent(btResult.totalReturnPct)],
                  ['Buy & Hold', formatPercent(btResult.benchmark.totalReturnPct)],
                  ['CAGR', btResult.cagrPct !== null ? formatPercent(btResult.cagrPct) : 'N/D (<60j)'],
                  ['Drawdown max', `${btResult.maxDrawdownPct.toFixed(2)} %`],
                  ['Sharpe historique', btResult.historicalSharpeRatio !== null ? btResult.historicalSharpeRatio.toFixed(2) : 'N/D'],
                  ['Sortino', btResult.sortinoRatio !== null ? btResult.sortinoRatio.toFixed(2) : 'N/D'],
                  ['Profit factor', btResult.profitFactor !== null ? btResult.profitFactor.toFixed(2) : 'N/D'],
                  ['Réussite / Transactions', `${btResult.winRatePct !== null ? `${btResult.winRatePct.toFixed(0)}%` : '—'} (${btResult.tradesCount})`],
                  ['Clé de reproductibilité', btResult.reproducibilityKey],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-xl bg-white border border-slate-200/90 p-4">
                    <div className="text-slate-500 text-[11px]">{label}</div>
                    <div className="mt-1 font-mono font-bold text-slate-900 tabular-nums">{val}</div>
                  </div>
                ))}
              </div>

              <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    Courbe de capital : {btResult.strategyLabel} ({btResult.periodStart} →{' '}
                    {btResult.periodEnd})
                  </span>
                  <span className="font-mono text-slate-500">{btResult.barsTested} barres</span>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={btResult.equityCurve}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={30} />
                      <YAxis tick={{ fontSize: 11 }} domain={['auto', 'auto']} />
                      <Tooltip />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="strategyEquity"
                        name="Stratégie"
                        stroke="#103025"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="benchmarkEquity"
                        name="Buy & Hold"
                        stroke="#94a3b8"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500">{btResult.executionModel}</p>
                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  {btResult.disclaimer}
                </p>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
