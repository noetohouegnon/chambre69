import { useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { apiClient } from '../client/api.ts';
import type { WalkForwardApiResponse } from '../client/api.ts';

interface WalkForwardPanelProps {
  authenticated: boolean;
  onRequestAuth: (reason: string) => void;
}

/** Évaluation hors échantillon de la posture GREENS IA (walk-forward). */
export function WalkForwardPanel({ authenticated, onRequestAuth }: WalkForwardPanelProps) {
  const [symbol, setSymbol] = useState('ALL');
  const [horizon, setHorizon] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WalkForwardApiResponse | null>(null);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequestAuth('Connectez-vous pour lancer l’évaluation de fiabilité.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setData(await apiClient.runWalkForward({ symbol: symbol.trim().toUpperCase(), horizonBars: horizon, stepBars: 5 }));
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Évaluation impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={run} className="rounded-xl bg-white border border-slate-200/90 p-5 grid gap-3 sm:grid-cols-4 items-end text-xs">
        <p className="sm:col-span-4 text-slate-600 leading-relaxed">
          À chaque date passée, GREENS IA ne voit que les cours disponibles à cette date ; sa posture est ensuite
          confrontée au rendement réellement observé à l’horizon choisi. Aucun réglage n’est ajusté sur ces résultats.
        </p>
        <label className="space-y-1">
          <span className="text-slate-500">Symbole (ALL = tous les actifs réels)</span>
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-200 font-mono" />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">Horizon (séances)</span>
          <input type="number" min={1} max={60} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="w-full px-2 py-2 rounded-lg border border-slate-200 font-mono" />
        </label>
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#103025] text-white font-semibold disabled:opacity-60">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-[#C9F270]" />}
          Évaluer
        </button>
      </form>

      {error && <div role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">{error}</div>}

      {data && (
        <>
          <section className="rounded-xl bg-white border border-slate-200/90 overflow-x-auto">
            <table className="w-full text-xs">
              <caption className="text-left px-4 pt-3 pb-2 font-semibold text-slate-900">Par actif</caption>
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {['Actif', 'Classe', 'Dates', 'Appels directionnels', 'Précision', 'Référence naïve', 'p-valeur', 'Écart entre périodes'].map((h) => (
                    <th key={h} scope="col" className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {data.reports.map((r) => (
                  <tr key={r.symbol} className="border-t border-slate-100" title={r.verdict}>
                    <th scope="row" className="px-3 py-2 text-left font-sans font-semibold">{r.symbol}</th>
                    <td className="px-3 py-2 font-sans">{r.category}</td>
                    <td className="px-3 py-2">{r.evaluations}</td>
                    <td className="px-3 py-2">{r.directionalCalls}</td>
                    <td className="px-3 py-2">{r.directionalAccuracyPct !== null ? `${r.directionalAccuracyPct} %` : 'N/D'}</td>
                    <td className="px-3 py-2">{r.naiveAlwaysUpAccuracyPct !== null ? `${r.naiveAlwaysUpAccuracyPct} %` : 'N/D'}</td>
                    <td className="px-3 py-2">{r.binomialPValue ?? 'N/D (< 20 appels)'}</td>
                    <td className="px-3 py-2">{r.stabilityRangePct !== null ? `${r.stabilityRangePct} pts` : 'N/D'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="rounded-xl bg-white border border-slate-200/90 p-5 text-xs space-y-2">
            <h4 className="font-semibold text-slate-900">Par classe d’actifs</h4>
            <ul className="space-y-1">
              {Object.entries(data.byCategory).map(([cat, c]) => (
                <li key={cat} className="font-mono">{cat} : {c.assets} actif(s), {c.calls} appels, précision {c.accuracyPct ?? 'N/D'} %</li>
              ))}
            </ul>
            {data.reports[0] && (
              <>
                <p className="text-slate-600">{data.reports[0].calibration.reason}</p>
                <ul className="list-disc pl-5 text-amber-900 bg-amber-50 border border-amber-200 rounded-lg py-2 pr-3">
                  {data.reports[0].limitations.map((l) => <li key={l}>{l}</li>)}
                </ul>
              </>
            )}
            {data.skipped.length > 0 && (
              <p className="text-slate-500">Non évalués : {data.skipped.map((s) => `${s.symbol} (${s.reason})`).join(' · ')}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
