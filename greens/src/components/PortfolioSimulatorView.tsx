import { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import type {
  MarketAsset,
  PortfolioAnalyticsReport,
  VirtualPortfolioState,
} from '../shared/types.ts';
import { formatDateTimeFr, formatPercent, formatPrice, formatUsd } from '../client/formatters.ts';

interface PortfolioSimulatorViewProps {
  portfolio: VirtualPortfolioState | null;
  analytics?: PortfolioAnalyticsReport | null;
  assets: MarketAsset[];
  loading: boolean;
  error: string | null;
  onPlaceOrder: (body: { symbol: string; side: 'ACHAT' | 'VENTE'; quantity: number }) => Promise<void>;
  onReset: (seedDefaults: boolean) => Promise<void>;
}

const ALLOCATION_COLORS = ['#103025', '#84cc16', '#0284c7', '#f59e0b', '#e11d48', '#64748b'];

export function PortfolioSimulatorView({
  portfolio,
  analytics,
  assets,
  loading,
  error,
  onPlaceOrder,
  onReset,
}: PortfolioSimulatorViewProps) {
  const tradableAssets = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.category === 'ACTION' ||
          a.category === 'INDICE' ||
          a.category === 'ETF' ||
          a.category === 'MATIERE_PREMIERE'
      ),
    [assets]
  );

  const [symbol, setSymbol] = useState<string>(tradableAssets[0]?.symbol ?? 'SNTS.BRVM');
  const [side, setSide] = useState<'ACHAT' | 'VENTE'>('ACHAT');
  const [quantity, setQuantity] = useState<string>('10');
  const [submitting, setSubmitting] = useState(false);

  const allocationData = useMemo(() => {
    if (!portfolio) return [];
    const items = portfolio.positions.map((p) => ({
      name: p.symbol,
      value: p.marketValueUsd ?? 0,
    }));
    items.push({ name: 'Liquidités USD', value: portfolio.cashUsd });
    return items.filter((i) => i.value > 0);
  }, [portfolio]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return;
    setSubmitting(true);
    try {
      await onPlaceOrder({ symbol, side, quantity: qty });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !portfolio) {
    return <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  if (!portfolio) return null;

  const pnlPos = portfolio.totalPnlUsd >= 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 text-xs text-slate-600">
          <ShieldCheck className="w-5 h-5 text-[#103025] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>
              <span className="font-semibold text-slate-900">
                Simulateur pédagogique (capital virtuel de 10 000 USD · Mode{' '}
                {portfolio.marketValuationMode === 'live' ? 'Réel isolé' : 'Démo isolé'}) :
              </span>{' '}
              aucun ordre réel n’est transmis à un courtier. Toutes les opérations sont marquées{' '}
              <span className="font-mono font-semibold text-slate-800">SIMULATION_VIRTUELLE</span>.
              Les comptes Démo et Réel restent strictement séparés.
            </div>
            <div className="text-slate-500">
              {portfolio.fxNotice}{' '}
              {portfolio.fxProviderStatus && (
                <span className="font-mono text-slate-600">
                  [{portfolio.fxProviderStatus.providerName} · MAJ{' '}
                  {formatDateTimeFr(portfolio.fxProviderStatus.asOf)}
                  {portfolio.fxProviderStatus.isStale ? ' · Taux ancien' : ''}]
                </span>
              )}
              {typeof portfolio.reconciled === 'boolean' && (
                <span className="ml-2 font-mono text-slate-600">
                  · Grand-livre :{' '}
                  {portfolio.reconciled
                    ? 'Réconcilié'
                    : `Écart ${formatUsd(portfolio.reconciliationDeltaUsd ?? 0)}`}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onReset(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            10 000 USD Cash
          </button>
          <button
            type="button"
            onClick={() => onReset(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#103025] hover:bg-[#164233] text-white whitespace-nowrap"
          >
            Portefeuille démo
          </button>
        </div>
      </div>

      {portfolio.hasUnavailablePositions && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-5 py-3 text-xs text-amber-900">
          <span className="font-semibold">Mode réel strict actif :</span> une ou plusieurs positions
          détenues n’ont pas de cotation réelle vérifiée disponible et sont marquées{' '}
          <span className="font-mono font-semibold">indisponibles</span> (aucune substitution
          silencieuse par un prix de démonstration).
        </div>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[#103025] text-white">
          <div className="text-xs text-slate-300">Valorisation totale simulée</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
            {formatUsd(portfolio.totalEquityUsd)}
          </div>
          <div className="mt-1 text-xs font-mono text-slate-300">
            Base initiale : {formatUsd(portfolio.initialCashUsd)}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-white border border-slate-200/90">
          <div className="text-xs text-slate-500">Liquidités disponibles</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatUsd(portfolio.cashUsd)}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-white border border-slate-200/90">
          <div className="text-xs text-slate-500">Actifs investis</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatUsd(portfolio.totalInvestedUsd)}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-white border border-slate-200/90">
          <div className="text-xs text-slate-500">Résultat latent global</div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              pnlPos ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {pnlPos ? '+' : ''}
            {formatUsd(portfolio.totalPnlUsd)}
          </div>
          <div
            className={`mt-1 text-xs font-mono tabular-nums ${
              pnlPos ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {formatPercent(portfolio.totalPnlPercent)} vs capital initial
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">Simuler une opération</h3>
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="sim-asset" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Actif
            </label>
            <select
              id="sim-asset"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
            >
              {tradableAssets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  [{a.region}] {a.symbol} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSide('ACHAT')}
              className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                side === 'ACHAT'
                  ? 'bg-[#103025] border-[#103025] text-white'
                  : 'bg-[#F7F8F7] border-slate-200 text-slate-600'
              }`}
            >
              Achat virtuel
            </button>
            <button
              type="button"
              onClick={() => setSide('VENTE')}
              className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                side === 'VENTE'
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'bg-[#F7F8F7] border-slate-200 text-slate-600'
              }`}
            >
              Vente virtuelle
            </button>
          </div>

          <div>
            <label htmlFor="sim-qty" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Quantité d’unités
            </label>
            <input
              id="sim-qty"
              type="number"
              min="0.01"
              max="100000"
              step="any"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors"
          >
            {submitting ? 'Exécution simulée...' : 'Enregistrer l’opération simulée'}
          </button>
        </form>

        <section className="xl:col-span-2 rounded-xl bg-white border border-slate-200/90 p-6 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Répartition du portefeuille virtuel (USD équiv.)
            </h3>
            <p className="text-xs text-slate-500">
              Poids relatif des positions mondiales, africaines et des liquidités
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={allocationData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={84}
                    paddingAngle={2}
                  >
                    {allocationData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#103025',
                      borderColor: '#103025',
                      borderRadius: '0.5rem',
                      color: '#ffffff',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown) => [formatUsd(Number(value)), 'Valeur']}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2 text-xs">
              {allocationData.map((item, idx) => {
                const pct =
                  portfolio.totalEquityUsd > 0
                    ? (item.value / portfolio.totalEquityUsd) * 100
                    : 0;
                return (
                  <div
                    key={item.name}
                    className="flex items-center justify-between py-1.5 border-b border-slate-100"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{
                          backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length],
                        }}
                      />
                      <span className="font-mono text-slate-800">{item.name}</span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatUsd(item.value)} ({pct.toFixed(1)} %)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Positions ouvertes</h3>
            <span className="text-xs text-slate-500">{portfolio.positions.length} lignes</span>
          </div>
          {portfolio.positions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              Aucune position ouverte. Utilisez le formulaire ci-dessus pour simuler un achat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                    <th className="text-left font-medium px-5 py-3">Actif & Change FX</th>
                    <th className="text-right font-medium px-4 py-3">Qté</th>
                    <th className="text-right font-medium px-4 py-3">Valeur (USD)</th>
                    <th className="text-right font-medium px-5 py-3">P&L latent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {portfolio.positions.map((pos) => {
                    const unavailable =
                      pos.valuationStatus === 'unavailable_live' ||
                      pos.valuationStatus === 'unavailable_price';
                    const ok = (pos.unrealizedPnlUsd ?? 0) >= 0;
                    return (
                      <tr key={pos.symbol}>
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">{pos.name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {pos.symbol} ·{' '}
                            {unavailable || pos.currentPriceNative === null
                              ? 'Cotation réelle indisponible'
                              : `${formatPrice(pos.currentPriceNative, pos.currency)} · FX ${pos.fxRateUsed ?? 'N/D'}${pos.isDemoFxRate ? ' (statique)' : ''}`}
                          </div>
                          {unavailable && pos.valuationNote && (
                            <div className="text-[11px] text-amber-700 mt-0.5">
                              {pos.valuationNote}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                          {pos.quantity}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {unavailable || pos.marketValueUsd === null ? (
                            <span className="text-xs text-amber-700 font-semibold">N/D (réel)</span>
                          ) : (
                            formatUsd(pos.marketValueUsd)
                          )}
                        </td>
                        <td
                          className={`px-5 py-3 text-right font-mono tabular-nums font-medium ${
                            unavailable
                              ? 'text-amber-700'
                              : ok
                                ? 'text-emerald-700'
                                : 'text-rose-600'
                          }`}
                        >
                          {unavailable ||
                          pos.unrealizedPnlUsd === null ||
                          pos.unrealizedPnlPercent === null ? (
                            <span className="text-xs">Indisponible</span>
                          ) : (
                            <>
                              {ok ? '+' : ''}
                              {formatUsd(pos.unrealizedPnlUsd)} (
                              {formatPercent(pos.unrealizedPnlPercent)})
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Journal des opérations simulées
            </h3>
            <span className="text-xs text-slate-500">{portfolio.transactions.length} ordres</span>
          </div>
          {portfolio.transactions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">Aucune opération enregistrée.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {portfolio.transactions.map((tx) => (
                <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">
                      <span className="font-mono text-[10px] text-slate-500 mr-2">
                        [SIMULATION]
                      </span>
                      <span
                        className={
                          tx.side === 'ACHAT'
                            ? 'text-emerald-700 font-semibold mr-2'
                            : 'text-rose-600 font-semibold mr-2'
                        }
                      >
                        {tx.side}
                      </span>
                      {tx.symbol} · {tx.quantity} unités @{' '}
                      {formatPrice(tx.executionPriceNative, tx.currency)}
                    </div>
                    <div className="text-slate-500 font-mono mt-0.5">
                      {formatDateTimeFr(tx.timestamp)} · FX {tx.fxRateUsed} · {tx.note}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {formatUsd(tx.totalUsd)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {analytics && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Analytique avancée du portefeuille simulé
              </h3>
              <p className="text-xs text-slate-500">
                Indicateurs calculés uniquement sur les séries historiques disponibles (simulation pédagogique).
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Benchmark : {analytics.benchmarkSymbol}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Volatilité annualisée</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {analytics.annualizedVolatilityPct !== null
                  ? `${analytics.annualizedVolatilityPct.toFixed(2)} %`
                  : 'N/D'}
              </div>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Drawdown maximal</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-rose-700">
                {analytics.maxDrawdownPct !== null
                  ? `${analytics.maxDrawdownPct.toFixed(2)} %`
                  : 'N/D'}
              </div>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Concentration (HHI)</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {analytics.hhiConcentration !== null
                  ? Math.round(analytics.hhiConcentration).toLocaleString('fr-FR')
                  : 'N/D'}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {analytics.concentrationLabel}
              </div>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Score risque global</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#103025]">
                {analytics.globalRiskScore !== null ? `${analytics.globalRiskScore} / 100` : 'N/D'}
              </div>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Écart vs {analytics.benchmarkSymbol}</div>
              <div
                className={`mt-1 font-mono tabular-nums text-base font-semibold ${
                  analytics.relativeReturnPct === null
                    ? 'text-slate-500'
                    : analytics.relativeReturnPct >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-600'
                }`}
              >
                {analytics.relativeReturnPct !== null
                  ? formatPercent(analytics.relativeReturnPct)
                  : 'N/D'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {[
              { title: 'Par secteur', items: analytics.allocations.bySector },
              { title: 'Par région', items: analytics.allocations.byRegion },
              { title: 'Par devise', items: analytics.allocations.byCurrency },
            ].map((group) => (
              <div
                key={group.title}
                className="rounded-lg border border-slate-200/80 p-3.5 space-y-2"
              >
                <div className="font-semibold text-slate-800">{group.title}</div>
                {group.items.length === 0 ? (
                  <div className="text-slate-400">Aucune exposition.</div>
                ) : (
                  <div className="space-y-1">
                    {group.items.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 py-0.5"
                      >
                        <span className="text-slate-700 truncate">{row.label}</span>
                        <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {row.weightPct.toFixed(1)} %
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {analytics.correlationMatrix.symbols.length >= 2 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Matrice de corrélation des rendements
              </div>
              <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200/80 text-slate-600">
                      <th className="px-3 py-2 text-left font-semibold">Symbole</th>
                      {analytics.correlationMatrix.symbols.map((sym) => (
                        <th key={sym} className="px-3 py-2 text-right font-semibold">
                          {sym}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.correlationMatrix.symbols.map((rowSym, rIdx) => (
                      <tr key={rowSym}>
                        <td className="px-3 py-2 font-semibold text-slate-800">{rowSym}</td>
                        {analytics.correlationMatrix.values[rIdx]?.map((val, cIdx) => (
                          <td
                            key={`${rowSym}-${cIdx}`}
                            className={`px-3 py-2 text-right ${
                              val === null
                                ? 'text-slate-400'
                                : val >= 0.7 && rIdx !== cIdx
                                  ? 'text-rose-700 font-semibold'
                                  : val <= -0.3
                                    ? 'text-emerald-700'
                                    : 'text-slate-700'
                            }`}
                          >
                            {val !== null ? val.toFixed(2) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">{analytics.correlationMatrix.note}</p>
            </div>
          )}

          {analytics.notes.length > 0 && (
            <ul className="space-y-1 text-[11px] text-slate-500 border-t border-slate-100 pt-3">
              {analytics.notes.map((note, idx) => (
                <li key={idx}>· {note}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
