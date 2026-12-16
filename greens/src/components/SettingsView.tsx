import { useEffect, useState } from 'react';
import { CheckCircle2, Globe2, Lock, Save, Server, XCircle } from 'lucide-react';
import { AdminAccountPanel } from './AdminAccountPanel.tsx';
import { OperationsPanel } from './OperationsPanel.tsx';
import type {
  AnalysisHorizon,
  AppSettings,
  DataSourceMode,
  MarketRegion,
  ProviderCoverageStatus,
  SettingsPayload,
} from '../shared/types.ts';

interface SettingsViewProps {
  data: SettingsPayload | null;
  loading: boolean;
  error: string | null;
  authenticated?: boolean;
  sessionVersion?: number;
  onLogoutAll?: () => Promise<void>;
  username?: string;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

function getCoverageText(status: ProviderCoverageStatus): string {
  switch (status) {
    case 'live':
      return 'Connecté (EOD / Différé)';
    case 'partial_live':
      return 'Partiel (Global uniquement)';
    case 'unconnected':
      return 'Non connecté';
    default:
      return 'Démo statique';
  }
}

export function SettingsView({
  data,
  loading,
  error,
  authenticated,
  sessionVersion,
  onLogoutAll,
  username,
  onChangePassword,
  onSaveSettings,
}: SettingsViewProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (data?.settings) {
      setForm(data.settings);
    }
  }, [data]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSettings(form);
      setFeedback({ type: 'ok', text: 'Préférences enregistrées côté serveur.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  if (!data || !form) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-[#103025] shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold text-slate-900">Isolation stricte côté serveur :</span>{' '}
            aucune clé API n’est saisie, stockée ou exposée dans le navigateur. Les secrets sont lus
            exclusivement depuis les variables d’environnement serveur (
            <span className="font-mono text-slate-800">Settings &gt; Secrets</span> ou fichiers{' '}
            <span className="font-mono text-slate-800">.env.local</span> /{' '}
            <span className="font-mono text-slate-800">.env</span>).
            {typeof sessionVersion === 'number' && (
              <span className="ml-2 font-mono text-slate-500">
                (Session v{sessionVersion})
              </span>
            )}
          </div>
        </div>
        {authenticated && onLogoutAll && (
          <button
            type="button"
            disabled={revokingAll}
            onClick={async () => {
              setRevokingAll(true);
              try {
                await onLogoutAll();
                setFeedback({
                  type: 'ok',
                  text: 'Toutes les sessions actives ont été révoquées.',
                });
              } catch (err: unknown) {
                setFeedback({
                  type: 'err',
                  text:
                    err instanceof Error ? err.message : 'Échec de la révocation des sessions.',
                });
              } finally {
                setRevokingAll(false);
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap shrink-0"
          >
            {revokingAll ? 'Révocation...' : 'Révoquer toutes les sessions'}
          </button>
        )}
      </div>

      {authenticated && onChangePassword && (
        <AdminAccountPanel username={username} onChangePassword={onChangePassword} />
      )}

      {authenticated && <OperationsPanel />}

      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#103025]" />
            <h3 className="text-base font-semibold text-slate-900">
              État des fournisseurs et connecteurs serveur
            </h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Quota IA restant : {data.rateLimit.aiRequestsRemaining} /{' '}
            {data.rateLimit.aiRequestsWindowMax} req. / {data.rateLimit.windowSeconds}s
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {data.providerStatuses.map((item) => (
            <div
              key={item.id}
              className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{item.label}</span>
                  <span className="text-xs font-mono text-slate-500">({item.envVarName})</span>
                </div>
                <p className="text-xs text-slate-500 max-w-2xl">{item.description}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0 text-xs font-medium">
                {item.configured ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                ) : (
                  <XCircle className="w-4 h-4 text-slate-400" />
                )}
                <span className={item.configured ? 'text-emerald-700' : 'text-slate-500'}>
                  {item.activeMode}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {data.exchangeCoverages && data.exchangeCoverages.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-[#103025]" />
            <h3 className="text-base font-semibold text-slate-900">
              Couverture et fraîcheur par place financière
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500 bg-slate-50/70">
                  <th className="text-left font-medium px-6 py-3">Zone / Bourse</th>
                  <th className="text-left font-medium px-4 py-3">Statut</th>
                  <th className="text-left font-medium px-4 py-3">Fraîcheur</th>
                  <th className="text-right font-medium px-4 py-3">Actifs couverts</th>
                  <th className="text-left font-medium px-6 py-3">Précision technique</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.exchangeCoverages.map((cov) => (
                  <tr key={cov.exchangeOrScope}>
                    <td className="px-6 py-3 font-mono font-semibold text-slate-900">
                      {cov.exchangeOrScope}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      <span
                        className={
                          cov.connected
                            ? 'text-emerald-700'
                            : cov.coverageStatus === 'unconnected'
                              ? 'text-rose-700'
                              : 'text-slate-600'
                        }
                      >
                        {getCoverageText(cov.coverageStatus)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{cov.freshnessLabel}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                      {cov.supportedSymbolsCount} / {cov.totalTrackedCount}
                    </td>
                    <td className="px-6 py-3 text-slate-500 max-w-md">
                      <div>{cov.note}</div>
                      {cov.limitations && cov.limitations.length > 0 && (
                        <div className="mt-1 text-[11px] text-slate-400">
                          {cov.limitations.join(' · ')}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data.marketQuotas && data.marketQuotas.providers.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Quotas et restrictions API financières (Budget 0 FCFA)
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Garde-fou strict activé
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {data.marketQuotas.providers.map((quota) => (
              <div
                key={quota.providerId}
                className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{quota.displayName}</span>
                    <span className="font-mono text-[11px] text-slate-500">({quota.planName})</span>
                    {!quota.displayAllowed && (
                      <span className="px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-900 font-mono text-[11px] font-semibold">
                        AFFICHAGE PUBLIC BLOQUÉ
                      </span>
                    )}
                  </div>
                  <p className="text-slate-500 max-w-2xl">{quota.commercialRestriction}</p>
                  {quota.blockReason && (
                    <p className="text-rose-700 font-medium">{quota.blockReason}</p>
                  )}
                </div>
                <div className="font-mono tabular-nums text-right shrink-0 space-y-0.5 text-slate-700">
                  <div>
                    Jour : {quota.remainingDaily}/{quota.safetyDailyLimit} restantes (plafond officiel{' '}
                    {quota.officialDailyLimit})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Minute : {quota.remainingMinute}/{quota.safetyMinuteLimit} (officiel{' '}
                    {quota.officialMinuteLimit}/min)
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-6"
      >
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-base font-semibold text-slate-900">
            Configuration des fournisseurs et préférences d’analyse
          </h3>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-lg text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label htmlFor="cfg-market" className="block text-xs font-semibold text-slate-700 mb-2">
              Mode fournisseur de marché
            </label>
            <select
              id="cfg-market"
              value={form.marketProviderMode}
              onChange={(e) =>
                setForm({ ...form, marketProviderMode: e.target.value as DataSourceMode })
              }
              className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="demo">Mode Démo statique</option>
              <option value="live">
                Flux réels 0 FCFA (Frankfurter BCE FX + Import CSV OHLCV + Alpha Vantage EOD)
              </option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-news" className="block text-xs font-semibold text-slate-700 mb-2">
              Mode fournisseur d’actualités
            </label>
            <select
              id="cfg-news"
              value={form.newsProviderMode}
              onChange={(e) =>
                setForm({ ...form, newsProviderMode: e.target.value as DataSourceMode })
              }
              className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="demo">Mode Démo statique</option>
              <option value="live">Flux GNews Différé 12h (offre gratuite 100/jour · non commercial)</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-horizon" className="block text-xs font-semibold text-slate-700 mb-2">
              Horizon d’analyse IA par défaut
            </label>
            <select
              id="cfg-horizon"
              value={form.defaultHorizon}
              onChange={(e) =>
                setForm({ ...form, defaultHorizon: e.target.value as AnalysisHorizon })
              }
              className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="court_terme">Court terme (1–4 semaines)</option>
              <option value="moyen_terme">Moyen terme (1–6 mois)</option>
              <option value="long_terme">Long terme (6–24 mois)</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-region" className="block text-xs font-semibold text-slate-700 mb-2">
              Filtre régional initial des actualités
            </label>
            <select
              id="cfg-region"
              value={form.defaultRegionFilter}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultRegionFilter: e.target.value as MarketRegion | 'ALL',
                })
              }
              className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            >
              <option value="ALL">Toutes les zones</option>
              <option value="GLOBAL">Monde</option>
              <option value="BRVM">BRVM (UEMOA)</option>
              <option value="NGX">NGX (Nigeria)</option>
              <option value="JSE">JSE (Afrique du Sud)</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-ttl" className="block text-xs font-semibold text-slate-700 mb-2">
              Durée de cache serveur (secondes)
            </label>
            <input
              id="cfg-ttl"
              type="number"
              min={10}
              max={3600}
              value={form.cacheTtlSeconds}
              onChange={(e) =>
                setForm({ ...form, cacheTtlSeconds: Number(e.target.value) || 60 })
              }
              className="w-full px-3 py-2.5 text-sm font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
            />
          </div>

          <div className="md:col-span-2 pt-2 border-t border-slate-100">
            <label className="flex items-start gap-3 text-sm text-slate-800">
              <input
                id="cfg-gemini"
                type="checkbox"
                checked={form.enableGeminiAnalysis !== false}
                onChange={(e) =>
                  setForm({ ...form, enableGeminiAnalysis: e.target.checked })
                }
                className="h-4 w-4 mt-0.5 rounded border-slate-300 accent-[#103025]"
              />
              <span>
                <span className="font-medium block">
                  Activer l’Agent 2 : Google Gemini (offre gratuite uniquement)
                </span>
                <span className="text-xs text-slate-500">
                  Seconde opinion externe sous plafond strict CostGuard (0 FCFA). L’Agent 1 GREENS IA
                  reste toujours actif.
                </span>
              </span>
            </label>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors"
          >
            <Save className="w-4 h-4 text-[#C9F270]" />
            {saving ? 'Enregistrement...' : 'Enregistrer les paramètres'}
          </button>
        </div>
      </form>
    </div>
  );
}
