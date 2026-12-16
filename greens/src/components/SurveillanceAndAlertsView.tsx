import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCheck,
  CheckCircle2,
  FileText,
  Loader2,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  AlertSeverity,
  AlertStatus,
  MarketAlert,
  SurveillanceConfig,
  SurveillanceStatusSnapshot,
} from '../shared/types.ts';
import { apiClient } from '../client/api.ts';
import { formatDateTimeFr } from '../client/formatters.ts';

interface SurveillanceAndAlertsViewProps {
  authenticated: boolean;
  onRequestAuth: (reason: string) => void;
  onOpenSheet: (symbol: string) => void;
  onAlertsCountChange?: (count: number) => void;
}

function severityBadge(sev: AlertSeverity): string {
  switch (sev) {
    case 'critical':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 'high':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'medium':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'low':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    default:
      return 'bg-white text-slate-600 border-slate-200';
  }
}

export function SurveillanceAndAlertsView({
  authenticated,
  onRequestAuth,
  onOpenSheet,
  onAlertsCountChange,
}: SurveillanceAndAlertsViewProps) {
  const [status, setStatus] = useState<SurveillanceStatusSnapshot | null>(null);
  const [alerts, setAlerts] = useState<MarketAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | 'all'>('all');
  const [draftConfig, setDraftConfig] = useState<SurveillanceConfig | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, a] = await Promise.all([
        apiClient.getSurveillanceStatus(),
        apiClient.getAlerts({ status: statusFilter, severity: severityFilter, limit: 100 }),
      ]);
      setStatus(s);
      setDraftConfig(s.config);
      setAlerts(a.alerts);
      onAlertsCountChange?.(a.newAlertsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement surveillance.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, onAlertsCountChange]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRunNow = async () => {
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour lancer un cycle de surveillance.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await apiClient.runSurveillanceNow();
      setStatus(res.status);
      const a = await apiClient.getAlerts({ status: statusFilter, severity: severityFilter });
      setAlerts(a.alerts);
      onAlertsCountChange?.(a.newAlertsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du cycle de surveillance.');
    } finally {
      setRunning(false);
    }
  };

  const handleToggleEnabled = async () => {
    if (!status) return;
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour modifier la surveillance.');
      return;
    }
    setSavingConfig(true);
    try {
      const res = await apiClient.updateSurveillanceConfig({ enabled: !status.config.enabled });
      setStatus(res.status);
      setDraftConfig(res.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftConfig) return;
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour enregistrer les seuils.');
      return;
    }
    setSavingConfig(true);
    setError(null);
    try {
      const res = await apiClient.updateSurveillanceConfig({
        zScoreThreshold: draftConfig.zScoreThreshold,
        volatilityRatioThreshold: draftConfig.volatilityRatioThreshold,
        volumeSpikeRatioThreshold: draftConfig.volumeSpikeRatioThreshold,
        staleDataMaxHours: draftConfig.staleDataMaxHours,
        autoAnalyzeHighSeverity: draftConfig.autoAnalyzeHighSeverity,
        autoGeminiOnCritical: draftConfig.autoGeminiOnCritical,
      });
      setStatus(res.status);
      setDraftConfig(res.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec enregistrement des seuils.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAlertStatus = async (id: string, next: AlertStatus) => {
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour gérer les alertes.');
      return;
    }
    try {
      await apiClient.updateAlertStatus(id, next);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour alerte.');
    }
  };

  const handleResolveAll = async () => {
    if (!authenticated) {
      onRequestAuth('Déverrouillez votre session opérateur pour résoudre toutes les alertes.');
      return;
    }
    try {
      await apiClient.resolveAllAlerts();
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur résolution massive.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Santé du planificateur */}
      <section className="rounded-xl bg-white border border-slate-200/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="w-5 h-5 text-[#103025]" />
            <h2 className="text-base font-semibold text-slate-900">
              Surveillance autonome des marchés & actualités
            </h2>
            {status && (
              <span
                className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold uppercase ${
                  status.health === 'healthy'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : status.health === 'paused'
                      ? 'bg-slate-100 text-slate-700 border-slate-200'
                      : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                {status.health}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Synchronise les flux réels 0 FCFA, détecte les anomalies adaptées à la volatilité et
            déclenche GREENS IA sur les alertes critiques/élevées (sans consommer Gemini par
            défaut).
          </p>
          {status && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px] font-mono text-slate-500 tabular-nums">
              <span>Nouvelles alertes : {status.newAlertsCount}</span>
              <span>Total alertes : {status.totalAlertsCount}</span>
              <span>Analyses auto : {status.totalAnalysesTriggered}</span>
              {status.recoveredInterruptedCount > 0 && (
                <span className="text-amber-700">
                  Jobs interrompus repris : {status.recoveredInterruptedCount}
                </span>
              )}
              {status.missedJobsOnStartup.length > 0 && (
                <span className="text-amber-700">
                  En retard au démarrage : {status.missedJobsOnStartup.join(', ')}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {status && (
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleToggleEnabled()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              {status.config.enabled ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Mettre en pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Reprendre
                </>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunNow()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white disabled:opacity-60"
          >
            {running ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-[#C9F270]" />
            )}
            {running ? 'Cycle en cours…' : 'Exécuter un cycle maintenant'}
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Centre d'alertes */}
      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#103025]" />
            <h3 className="text-sm font-semibold text-slate-900">
              Centre d’alertes ({alerts.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as AlertStatus | 'all')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="all">Tous les statuts</option>
              <option value="new">Nouvelles</option>
              <option value="acknowledged">Acquittées</option>
              <option value="resolved">Résolues</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as AlertSeverity | 'all')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="all">Toute sévérité</option>
              <option value="critical">Critique</option>
              <option value="high">Élevée</option>
              <option value="medium">Modérée</option>
              <option value="low">Faible</option>
              <option value="info">Info</option>
            </select>
            {alerts.some((a) => a.status !== 'resolved') && (
              <button
                type="button"
                onClick={() => void handleResolveAll()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Tout résoudre
              </button>
            )}
          </div>
        </div>

        {loading && !status ? (
          <div className="p-6 text-xs text-slate-500">Chargement des alertes…</div>
        ) : alerts.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            Aucune alerte pour ces filtres. Exécutez un cycle de surveillance pour scanner les flux
            actifs.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {alerts.map((a) => (
              <div
                key={a.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold uppercase ${severityBadge(
                        a.severity
                      )}`}
                    >
                      {a.severity}
                    </span>
                    <span className="font-mono font-semibold text-slate-800">{a.type}</span>
                    {a.symbol && (
                      <span className="px-1.5 py-0.5 rounded bg-[#103025] text-white font-mono text-[10px]">
                        {a.symbol}
                      </span>
                    )}
                    <span className="text-slate-400 font-mono text-[11px]">
                      {formatDateTimeFr(a.updatedAt)}
                      {a.occurrenceCount > 1 ? ` · ×${a.occurrenceCount}` : ''}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">({a.status})</span>
                  </div>
                  <p className="text-slate-800 leading-snug">{a.explanation}</p>
                  <div className="text-[11px] text-slate-500">
                    Origine : {a.origin}
                    {a.linkedAnalysisId ? ` · Analyse auto : ${a.linkedAnalysisId}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  {a.symbol && (
                    <button
                      type="button"
                      onClick={() => onOpenSheet(a.symbol as string)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-[#103025]"
                    >
                      <FileText className="w-3 h-3" />
                      Fiche
                    </button>
                  )}
                  {a.status === 'new' && (
                    <button
                      type="button"
                      onClick={() => void handleAlertStatus(a.id, 'acknowledged')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                    >
                      Acquitter
                    </button>
                  )}
                  {a.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() => void handleAlertStatus(a.id, 'resolved')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#103025] text-white hover:bg-[#164233]"
                    >
                      <CheckCircle2 className="w-3 h-3 text-[#C9F270]" />
                      Résoudre
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Seuils configurables & historique des jobs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {draftConfig && (
          <form
            onSubmit={handleSaveThresholds}
            className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Seuils de détection configurables
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600">Z-score prix (σ)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1.2"
                  max="6"
                  value={draftConfig.zScoreThreshold}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, zScoreThreshold: Number(e.target.value) })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Ratio volatilité (10j/60j)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1.1"
                  max="5"
                  value={draftConfig.volatilityRatioThreshold}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      volatilityRatioThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Pic de volume (×moy. 20j)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1.2"
                  max="10"
                  value={draftConfig.volumeSpikeRatioThreshold}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      volumeSpikeRatioThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Fraîcheur max (heures)</span>
                <input
                  type="number"
                  step="1"
                  min="4"
                  max="720"
                  value={draftConfig.staleDataMaxHours}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, staleDataMaxHours: Number(e.target.value) })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
            </div>
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={draftConfig.autoAnalyzeHighSeverity}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, autoAnalyzeHighSeverity: e.target.checked })
                  }
                />
                Lancer GREENS IA localement sur alertes élevées / critiques (0 appel Gemini)
              </label>
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={draftConfig.autoGeminiOnCritical}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, autoGeminiOnCritical: e.target.checked })
                  }
                />
                Autoriser Gemini sur alertes critiques uniquement (soumis à CostGuard)
              </label>
            </div>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 rounded-lg font-semibold bg-[#103025] text-white hover:bg-[#164233] disabled:opacity-60"
            >
              {savingConfig ? 'Enregistrement…' : 'Enregistrer les seuils'}
            </button>
          </form>
        )}

        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              Historique des tâches ({status?.recentJobs.length ?? 0})
            </h3>
          </div>
          {!status || status.recentJobs.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">Aucune tâche exécutée pour l’instant.</div>
          ) : (
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                    <th className="text-left px-4 py-2 font-medium">Tâche</th>
                    <th className="text-left px-3 py-2 font-medium">Statut</th>
                    <th className="text-right px-3 py-2 font-medium">Alertes</th>
                    <th className="text-right px-4 py-2 font-medium">Durée</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {status.recentJobs.slice(0, 15).map((j) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2 font-mono text-slate-800">
                        <div>{j.jobType}</div>
                        <div className="text-[10px] text-slate-400">
                          {formatDateTimeFr(j.startedAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">{j.status}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {j.alertsGenerated}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-500">
                        {j.durationMs !== null ? `${j.durationMs} ms` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
