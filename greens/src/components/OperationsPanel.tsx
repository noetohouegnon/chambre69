import { useState } from 'react';
import { Activity, Download, Loader2 } from 'lucide-react';
import { apiClient, type MonitoringApiResponse } from '../client/api.ts';

const STATUS_STYLE: Record<string, string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  stale: 'bg-amber-50 text-amber-900 border-amber-200',
  down: 'bg-rose-50 text-rose-800 border-rose-200',
  configured: 'bg-sky-50 text-sky-800 border-sky-200',
  not_configured: 'bg-slate-50 text-slate-600 border-slate-200',
  disabled: 'bg-slate-50 text-slate-600 border-slate-200',
};
const STATUS_LABEL: Record<string, string> = {
  ok: 'Opérationnel',
  stale: 'Données périmées',
  down: 'Indisponible',
  configured: 'Clé présente (non vérifiée)',
  not_configured: 'Non configuré',
  disabled: 'Désactivé',
};

/** État des services, journal technique et export de sauvegarde (administrateur). */
export function OperationsPanel() {
  const [data, setData] = useState<MonitoringApiResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refresh = async () => {
    setBusy(true);
    setMessage(null);
    try {
      setData(await apiClient.getMonitoring());
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'État indisponible.' });
    } finally {
      setBusy(false);
    }
  };

  const exportBackup = async () => {
    setExporting(true);
    setMessage(null);
    try {
      const backup = await apiClient.downloadBackup();
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `greens-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage({
        type: 'ok',
        text: `Sauvegarde téléchargée (empreinte SHA-256 ${backup.integrity.hash.slice(0, 16)}…). Conservez-la en lieu sûr : elle contient vos analyses et portefeuilles, mais aucun mot de passe.`,
      });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Export impossible.' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center gap-2">
        <Activity className="w-4 h-4 text-[#103025]" />
        <h3 className="text-base font-semibold text-slate-900">Exploitation : état des services et sauvegardes</h3>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white disabled:opacity-50">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Vérifier les services
          </button>
          <button type="button" onClick={() => void exportBackup()} disabled={exporting} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#103025] text-white disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> Exporter une sauvegarde
          </button>
        </div>
      </div>
      <div className="p-6 space-y-4 text-xs">
        {message && (
          <div role={message.type === 'err' ? 'alert' : 'status'} className={`rounded-lg border px-3.5 py-2.5 ${message.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
            {message.text}
          </div>
        )}
        {!data && <p className="text-slate-500">Cliquez sur « Vérifier les services » pour tester réellement chaque source.</p>}
        {data && (
          <>
            {data.alerts.length > 0 && (
              <ul className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-amber-900 list-disc pl-6">
                {data.alerts.map((a) => <li key={a}>{a}</li>)}
              </ul>
            )}
            <ul className="grid gap-2 sm:grid-cols-2">
              {data.providers.map((p) => (
                <li key={p.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    <span className={`px-2 py-0.5 rounded-full border text-[11px] ${STATUS_STYLE[p.status] ?? STATUS_STYLE.not_configured}`}>
                      {STATUS_LABEL[p.status] ?? p.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 break-words">{p.detail}</p>
                  {p.latestDataAt && <p className="mt-0.5 text-slate-500">Dernière donnée : {p.latestDataAt}</p>}
                </li>
              ))}
            </ul>
            <p className="text-slate-500">
              Serveur démarré le {new Date(data.runtime.startedAt).toLocaleString('fr-FR')} · mémoire {data.runtime.memoryMb.rss} Mo ·{' '}
              {data.runtime.totalRequests} requêtes API · {data.runtime.total5xx} erreur(s) serveur
            </p>
            {data.runtime.routes.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <caption className="text-left font-semibold text-slate-900 pb-1">Temps de réponse par route</caption>
                  <thead className="text-slate-500"><tr>{['Route', 'Appels', 'Moy. (ms)', 'p95 (ms)', 'Erreurs 5xx'].map((h) => <th key={h} scope="col" className="text-left py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
                  <tbody className="font-mono tabular-nums">
                    {data.runtime.routes.slice(0, 15).map((r) => (
                      <tr key={r.route} className="border-t border-slate-100"><td className="py-1 pr-3">{r.route}</td><td className="pr-3">{r.count}</td><td className="pr-3">{r.avgMs}</td><td className="pr-3">{r.p95Ms}</td><td>{r.errors5xx}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.runtime.recentErrors.length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-900">Journal des erreurs récentes</h4>
                <ul className="font-mono text-[11px] text-rose-800 space-y-0.5">
                  {data.runtime.recentErrors.slice(0, 10).map((e) => <li key={`${e.at}-${e.route}`}>{e.at} · {e.status} · {e.route} · {e.message}</li>)}
                </ul>
              </div>
            )}
            <p className="text-slate-500">
              Restauration : sur le serveur, <span className="font-mono">npm run backup:restore -- fichier.json</span> (une sauvegarde de l’état actuel est créée automatiquement avant).
            </p>
          </>
        )}
      </div>
    </section>
  );
}
