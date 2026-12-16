import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  Loader2,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AIProviderStatusCode,
  AIProviderTelemetrySnapshot,
  AiConnectivityTestResult,
  AiRoleDefinition,
  CostGuardStatusSnapshot,
} from '../shared/types.ts';
import { formatDateTimeFr } from '../client/formatters.ts';
import type { AiCacheStats } from '../client/api.ts';

interface AiGovernancePanelProps {
  costGuard: CostGuardStatusSnapshot | null;
  cacheStats?: AiCacheStats | null;
  roleDefinitions?: AiRoleDefinition[];
  multiAgentExecutionMode?: 'quota_saver' | 'full';
  loading?: boolean;
  authenticated: boolean;
  geminiEnabledSetting: boolean;
  togglingGemini?: boolean;
  testingGemini?: boolean;
  runningMultiAgent?: boolean;
  lastTestResult?: AiConnectivityTestResult | null;
  onToggleGemini: (enabled: boolean) => Promise<void>;
  onTestGemini?: () => Promise<void>;
  onRunMultiAgent?: () => Promise<void>;
  onRequestAuth: () => void;
}

function getStatusDisplay(statusCode: AIProviderStatusCode): {
  text: string;
  toneClass: string;
  icon: 'ok' | 'warn' | 'off';
} {
  switch (statusCode) {
    case 'AUTONOMOUS_ENGINE':
      return {
        text: 'Moteur autonome actif (0 FCFA)',
        toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
        icon: 'ok',
      };
    case 'ACTIVE_FREE':
      return {
        text: 'Actif (Offre gratuite)',
        toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
        icon: 'ok',
      };
    case 'QUOTA_EXHAUSTED':
      return {
        text: 'Quota gratuit épuisé / Bloqué',
        toneClass: 'text-rose-800 bg-rose-50 border-rose-200',
        icon: 'warn',
      };
    case 'PAID_BLOCKED':
      return {
        text: 'Bloqué (Budget 0 FCFA)',
        toneClass: 'text-amber-900 bg-amber-50 border-amber-200',
        icon: 'off',
      };
    case 'NOT_CONFIGURED':
      return {
        text: 'Clé absente (non configuré)',
        toneClass: 'text-slate-700 bg-slate-100 border-slate-200',
        icon: 'off',
      };
    case 'ERROR':
    case 'TIMEOUT':
      return {
        text: statusCode === 'TIMEOUT' ? 'Délai dépassé' : 'Erreur récente',
        toneClass: 'text-rose-800 bg-rose-50 border-rose-200',
        icon: 'warn',
      };
    case 'DISABLED':
    default:
      return {
        text: 'Désactivé',
        toneClass: 'text-slate-700 bg-slate-100 border-slate-200',
        icon: 'off',
      };
  }
}

function getProvenanceLabel(provider: AIProviderTelemetrySnapshot): string {
  if (provider.provenanceDefault === 'deterministic_engine') {
    return 'Moteur quantitatif & validation local GREENS (0 appel LLM · déterministe)';
  }
  if (provider.provenanceDefault === 'api_verified') {
    return 'API Google Gemini (offre gratuite uniquement · 0 FCFA)';
  }
  return 'Désactivé';
}

export function AiGovernancePanel({
  costGuard,
  cacheStats,
  roleDefinitions = [],
  multiAgentExecutionMode = 'quota_saver',
  loading,
  authenticated,
  geminiEnabledSetting,
  togglingGemini,
  testingGemini,
  runningMultiAgent,
  lastTestResult,
  onToggleGemini,
  onTestGemini,
  onRunMultiAgent,
  onRequestAuth,
}: AiGovernancePanelProps) {
  if (!authenticated) {
    return (
      <section className="rounded-xl bg-white border border-slate-200/90 p-8 text-center space-y-4">
        <Lock className="w-8 h-8 text-[#103025] mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900">
            Centre de Diagnostic IA & Budget 0 FCFA protégé
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Déverrouillez la session opérateur pour vérifier la connectivité réelle de Gemini,
            surveiller les quotas gratuits et consulter les 8 rôles spécialisés.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequestAuth}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors"
        >
          <Lock className="w-4 h-4 text-[#C9F270]" />
          Déverrouiller la session
        </button>
      </section>
    );
  }

  if (loading && !costGuard) {
    return <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  if (!costGuard) {
    return (
      <div className="rounded-xl bg-white border border-slate-200/90 p-6 text-sm text-slate-600">
        Télémétrie IA indisponible pour le moment.
      </div>
    );
  }

  const effectiveTest = lastTestResult ?? costGuard.lastConnectivityTest ?? null;
  const geminiProvider = costGuard.providers.find((p) => p.id === 'gemini');
  const geminiVerifiedLive = Boolean(effectiveTest?.geminiSucceeded);

  return (
    <div className="space-y-6">
      {/* En-tête Centre de Diagnostic + 2 actions principales */}
      <section className="rounded-xl bg-white border border-slate-200/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#103025]" />
            <h2 className="text-base font-semibold text-slate-900">
              Centre de Diagnostic IA (GREENS IA + Google Gemini · 8 rôles)
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            La simple présence d’une clé n’est jamais affichée comme « connecté ». Exécutez un test
            en direct pour confirmer qu’un modèle gratuit répond réellement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onTestGemini && (
            <button
              type="button"
              disabled={testingGemini}
              onClick={() => void onTestGemini()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold border border-[#103025] text-[#103025] bg-white hover:bg-slate-50 transition-colors disabled:opacity-60"
            >
              {testingGemini ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {testingGemini ? 'Test Gemini en cours…' : 'Tester Gemini'}
            </button>
          )}
          {onRunMultiAgent && (
            <button
              type="button"
              disabled={runningMultiAgent}
              onClick={() => void onRunMultiAgent()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] text-white transition-colors disabled:opacity-60"
            >
              {runningMultiAgent ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 text-[#C9F270]" />
              )}
              {runningMultiAgent ? 'Analyse en cours…' : 'Lancer une analyse multi-agents'}
            </button>
          )}
        </div>
      </section>

      {/* Résultat du dernier test réel Gemini */}
      {effectiveTest && (
        <section
          className={`rounded-xl border p-4 text-xs space-y-2 ${
            effectiveTest.geminiSucceeded
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : 'border-amber-200 bg-amber-50/80 text-amber-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {effectiveTest.geminiSucceeded ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700" />
              )}
              <span>
                Dernier test réel Gemini :{' '}
                {effectiveTest.geminiSucceeded
                  ? 'Connecté et vérifié'
                  : effectiveTest.connectionStatus ?? effectiveTest.overallStatus}
              </span>
            </div>
            <span className="font-mono text-[11px] tabular-nums">
              {formatDateTimeFr(effectiveTest.testedAt)} · {effectiveTest.latencyMs} ms
            </span>
          </div>
          <p className="leading-relaxed">{effectiveTest.message}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] tabular-nums">
            <span>Modèle demandé : {effectiveTest.requestedModel ?? effectiveTest.modelName}</span>
            <span>Modèle effectif : {effectiveTest.actualModel ?? effectiveTest.modelName}</span>
            {effectiveTest.attemptedModels && effectiveTest.attemptedModels.length > 0 && (
              <span>Tentés : {effectiveTest.attemptedModels.join(' → ')}</span>
            )}
            <span>
              Offre gratuite vérifiée : {effectiveTest.freeTierVerified ? 'Oui (0 FCFA)' : 'Non'}
            </span>
            {effectiveTest.errorCode && <span>Code : {effectiveTest.errorCode}</span>}
          </div>
        </section>
      )}

      {/* Synthèse stricte Budget 0 FCFA & Latence */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#103025] text-white p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Budget API autorisé</span>
            <Coins className="w-4 h-4 text-[#C9F270]" />
          </div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {costGuard.budgetFcfa} FCFA
          </div>
          <div className="text-xs font-mono text-[#C9F270] tabular-nums">
            Dépensé : {costGuard.totalSpentFcfa} FCFA ·{' '}
            {costGuard.strictZeroBudget ? 'Plafond strict actif' : 'Budget personnalisé'}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-1.5">
          <div className="text-xs text-slate-500">Appels gratuits / Bloqués</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {costGuard.totalAllowedFreeCalls}{' '}
            <span className="text-sm font-normal text-amber-700">
              / {costGuard.totalBlockedCalls} bloqués
            </span>
          </div>
          <div className="text-xs font-mono text-slate-500 tabular-nums">
            Slots simultanés : {costGuard.inFlightCount ?? 0} / {costGuard.maxConcurrent ?? 2}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Latence Gemini (moy. / dern.)</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {typeof costGuard.averageLatencyMs === 'number'
              ? `${Math.round(costGuard.averageLatencyMs)} ms`
              : 'N/D'}
          </div>
          <div className="text-xs font-mono text-slate-500 tabular-nums">
            Dernière :{' '}
            {typeof costGuard.lastLatencyMs === 'number'
              ? `${Math.round(costGuard.lastLatencyMs)} ms`
              : '—'}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Architecture active</span>
            <Cpu className="w-4 h-4 text-[#103025]" />
          </div>
          <div className="text-lg font-display font-bold text-[#103025]">
            2 Moteurs · 8 Rôles
          </div>
          <div className="text-xs text-slate-500">
            Mode : {multiAgentExecutionMode === 'quota_saver' ? 'Économie de quota (1 appel)' : 'Complet'}
          </div>
        </div>
      </section>

      {/* Avertissement explicite : compteurs locaux ≠ garantie de facturation fournisseur */}
      <section className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5 flex items-start gap-2.5 text-xs text-amber-950">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {costGuard.localQuotaDisclaimer ??
            'Les compteurs RPM/RPD affichés sont des garde-fous locaux approximatifs et ne constituent pas une garantie de gratuité ni de facturation du fournisseur Google Gemini. Vérifiez toujours votre console Google AI Studio.'}
        </p>
      </section>

      {/* Règles de garde-fou actives, modèles autorisés & cache local */}
      <section className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 space-y-2.5 text-xs text-slate-600">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-[#103025]" />
            Garde-fous CostGuard & modèles gratuits autorisés
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums text-[11px] text-slate-600">
            <span>Appels payants : {costGuard.paidCallsBlocked ? 'Bloqués' : 'Autorisés'}</span>
            <span>Repli payant : {costGuard.paidFallbackAllowed ? 'Autorisé' : 'Interdit'}</span>
            <span>Retries max : {costGuard.maxRetriesAllowed}</span>
            {costGuard.dailyResetAt && (
              <span>Reset UTC : {formatDateTimeFr(costGuard.dailyResetAt)}</span>
            )}
          </div>
        </div>
        {costGuard.allowedFreeModels && costGuard.allowedFreeModels.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-semibold text-slate-700">Modèles gratuits autorisés :</span>
            {costGuard.allowedFreeModels.map((m) => (
              <span
                key={m}
                className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-slate-800"
              >
                {m}
              </span>
            ))}
          </div>
        )}
        {cacheStats && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums text-[11px] text-slate-600">
            <span className="font-sans font-semibold text-slate-800">Cache local par empreinte :</span>
            <span>
              Entrées : {cacheStats.size} / {cacheStats.maxEntries}
            </span>
            <span>TTL : {cacheStats.ttlSeconds} s</span>
            <span className="text-emerald-700 font-semibold">
              Succès cache (0 appel API) : {cacheStats.hits}
            </span>
            <span>Manqués : {cacheStats.misses}</span>
          </div>
        )}
      </section>

      {/* Détail des 2 moteurs officiels */}
      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              État réel des 2 moteurs & quotas locaux
            </h3>
            <p className="text-xs text-slate-500">
              Si Gemini est indisponible ou désactivé, GREENS IA produit une analyse autonome sans
              seconde opinion ni donnée simulée.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {costGuard.lastExecutionAt
              ? `Dernière exécution : ${formatDateTimeFr(costGuard.lastExecutionAt)}`
              : 'Aucune exécution récente'}
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {costGuard.providers.map((provider) => {
            const statusUi = getStatusDisplay(provider.statusCode);
            const isGemini = provider.id === 'gemini';
            return (
              <div key={provider.id} className="p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-semibold text-slate-900">
                        {provider.displayName}
                      </span>
                      <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700">
                        {provider.modelName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${statusUi.toneClass}`}
                      >
                        {statusUi.icon === 'ok' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : statusUi.icon === 'warn' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {provider.statusLabel || statusUi.text}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">{provider.notes}</div>
                    <div className="text-[11px] font-mono text-slate-600">
                      Provenance : {getProvenanceLabel(provider)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isGemini ? (
                      <button
                        type="button"
                        disabled={togglingGemini}
                        onClick={() => void onToggleGemini(!geminiEnabledSetting)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                          geminiEnabledSetting
                            ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                            : 'bg-[#103025] border-[#103025] text-white hover:bg-[#164233]'
                        }`}
                      >
                        {togglingGemini
                          ? 'Mise à jour…'
                          : geminiEnabledSetting
                            ? 'Désactiver Gemini'
                            : 'Activer Gemini (gratuit)'}
                      </button>
                    ) : (
                      <span className="px-3 py-1.5 rounded-lg text-xs font-mono border border-emerald-200 bg-emerald-50 text-emerald-900">
                        Toujours actif (local)
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3.5 text-xs">
                  <div>
                    <div className="text-slate-500">Analyses exécutées</div>
                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                      {provider.analysesCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Quota local RPM / RPD</div>
                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                      {provider.quotaLimitRpm !== null && provider.quotaLimitRpd !== null
                        ? `${provider.quotaRemainingRpm ?? 0}/${provider.quotaLimitRpm} min · ${provider.quotaRemainingRpd ?? 0}/${provider.quotaLimitRpd} j`
                        : 'Illimité (calcul local)'}
                    </div>
                    {isGemini && (
                      <div className="text-[10px] text-slate-400">
                        Conso : {provider.quotaUsedRpm ?? 0} RPM · {provider.quotaUsedRpd ?? 0} RPD
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-slate-500">Dernière utilisation</div>
                    <div className="mt-0.5 font-mono text-slate-800">
                      {provider.lastUsedAt ? formatDateTimeFr(provider.lastUsedAt) : 'Jamais'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Dernière erreur / suspension</div>
                    <div className="mt-0.5 text-slate-700 truncate" title={provider.lastError ?? undefined}>
                      {provider.suspendedUntil
                        ? `Suspendu jusqu’à ${formatDateTimeFr(provider.suspendedUntil)}`
                        : provider.lastError ?? 'Aucune'}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Matrice des 8 rôles spécialisés */}
      {roleDefinitions.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              Matrice des 8 rôles analytiques spécialisés
            </h3>
            <p className="text-xs text-slate-500">
              Transparence d’architecture : chaque rôle produit une base déterministe locale GREENS
              IA. Lorsque Gemini est actif, les rôles enrichis partagent le même modèle{' '}
              <span className="font-mono text-slate-700">
                {effectiveTest?.actualModel ?? geminiProvider?.modelName ?? 'Gemini'}
              </span>{' '}
              en un seul appel groupé (mode économie de quota) — ce ne sont pas 8 LLM indépendants.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 p-5">
            {roleDefinitions.map((role) => {
              const usesGemini = role.supportsLlm && geminiEnabledSetting && geminiVerifiedLive;
              return (
                <div
                  key={role.id}
                  className="rounded-lg border border-slate-200 bg-[#F7F8F7] p-3.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{role.title}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                        usesGemini
                          ? 'bg-[#C9F270]/35 border-[#103025]/20 text-[#103025]'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {usesGemini ? 'Local + Gemini partagé' : 'Local déterministe'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">{role.responsibility}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Journal récent CostGuard (expurgé) */}
      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Journal récent CostGuard ({costGuard.recentLogs.length})
          </h3>
          <span className="text-[11px] font-mono text-slate-400">
            Données sensibles expurgées
          </span>
        </div>
        {costGuard.recentLogs.length === 0 ? (
          <div className="px-6 py-5 text-xs text-slate-500">
            Aucun appel API IA enregistré durant cette session serveur.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500 bg-slate-50/70">
                  <th className="text-left font-medium px-5 py-2.5">Horodatage</th>
                  <th className="text-left font-medium px-4 py-2.5">Agent</th>
                  <th className="text-left font-medium px-4 py-2.5">Modèle</th>
                  <th className="text-left font-medium px-4 py-2.5">Décision</th>
                  <th className="text-right font-medium px-4 py-2.5">Coût</th>
                  <th className="text-left font-medium px-5 py-2.5">Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {costGuard.recentLogs.slice(0, 15).map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {formatDateTimeFr(log.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-800 uppercase">
                      {log.provider}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{log.modelName}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800">
                      {log.outcome === 'cached_hit' ? (
                        <span className="text-emerald-700 font-semibold">cached_hit (0 appel)</span>
                      ) : (
                        log.outcome
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {log.estimatedCostFcfa} FCFA
                    </td>
                    <td className="px-5 py-2.5 text-slate-600 max-w-md">{log.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
