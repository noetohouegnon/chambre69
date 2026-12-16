import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  FileJson,
  GitCompare,
  Loader2,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AiExecutionStatus,
  AiRoleReport,
  AnalyticalStance,
  CollaborativeAnalysisResult,
  CollaborativeStepTrace,
  ConfrontationDisagreementItem,
} from '../shared/types.ts';
import { formatDateTimeFr, formatPrice, isSafeExternalUrl } from '../client/formatters.ts';

interface MultiAgentBoardProps {
  collaborativeReport?: CollaborativeAnalysisResult;
  loading: boolean;
  onRunGemini?: () => Promise<void>;
  runningGemini?: boolean;
  onReviseWithObjections?: () => Promise<void>;
  revising?: boolean;
  onOpenTradingView?: () => void;
}

function stanceToneClass(stance?: AnalyticalStance): string {
  switch (stance) {
    case 'Constructif':
      return 'text-emerald-700';
    case 'Prudent':
      return 'text-rose-700';
    case 'Incertain':
      return 'text-amber-700';
    case 'Neutre':
    default:
      return 'text-slate-700';
  }
}

function stepStatusClass(status: CollaborativeStepTrace['status']): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-200 bg-emerald-50/70 text-emerald-900';
    case 'unavailable':
      return 'border-amber-200 bg-amber-50/70 text-amber-900';
    case 'blocked':
    default:
      return 'border-rose-200 bg-rose-50/70 text-rose-900';
  }
}

function categoryLabel(cat: ConfrontationDisagreementItem['category']): string {
  switch (cat) {
    case 'data_based':
      return 'Données';
    case 'calculation_based':
      return 'Calcul / Indicateur';
    case 'interpretation_based':
    default:
      return 'Interprétation';
  }
}

function fmtNum(val: number | null | undefined, digits = 2, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/D';
  return `${val.toFixed(digits)}${suffix}`;
}

function executionStatusBadge(status?: AiExecutionStatus): { label: string; cls: string } {
  switch (status) {
    case 'gemini_live':
      return { label: 'GEMINI EN DIRECT', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'cached':
      return { label: 'CACHE (0 APPEL)', cls: 'bg-[#C9F270]/35 text-[#103025] border-[#103025]/20' };
    case 'greens_local':
      return { label: 'GREENS LOCAL', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    case 'quota_blocked':
      return { label: 'QUOTA BLOQUÉ', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    case 'missing_key':
      return { label: 'CLÉ ABSENTE', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
    case 'model_unavailable':
      return { label: 'MODÈLE INDISPONIBLE', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
    case 'network_error':
      return { label: 'ERREUR RÉSEAU', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    case 'config_error':
      return { label: 'ERREUR CONFIG', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    default:
      return { label: 'ANALYSE', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

export function MultiAgentBoard({
  collaborativeReport,
  loading,
  onRunGemini,
  runningGemini,
  onReviseWithObjections,
  revising,
  onOpenTradingView,
}: MultiAgentBoardProps) {
  const [dossierOpen, setDossierOpen] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [expandedRoleId, setExpandedRoleId] = useState<string | null>(null);

  if (loading) {
    return (
      <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900">
              Protocole collaboratif GREENS IA + Google Gemini (2 Agents · 5 Étapes)
            </h3>
            <p className="text-xs text-slate-500">
              Étape 1 (Indicateurs & Dossier 12 sections) → Étape 2 (Seconde opinion Gemini) →
              Étapes 3–4 (Confrontation & Contrôle) → Étape 5 (Synthèse finale)...
            </p>
          </div>
          <Loader2 className="w-5 h-5 animate-spin text-[#103025]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          {[
            '1. Validation & Dossier',
            '2. Seconde opinion Gemini',
            '3. Confrontation croisée',
            '4. Contrôle & Cohérence',
            '5. Synthèse consolidée',
          ].map((label) => (
            <div
              key={label}
              className="rounded-xl border border-slate-200 bg-[#F7F8F7] p-4 space-y-1.5"
            >
              <div className="text-xs font-semibold text-slate-800">{label}</div>
              <div className="text-[11px] font-mono text-slate-500">En cours...</div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (!collaborativeReport) {
    return null;
  }

  const { dossierJson, greensIa, gemini, confrontation, finalReport, steps } = collaborativeReport;
  const ind = greensIa.indicators;
  const currency = dossierJson.asset_identity.currency;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(dossierJson, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Ignore clipboard refusal in restricted iframes
    }
  };

  return (
    <section className="space-y-6">
      {/* En-tête protocole 2 Agents · 5 Étapes */}
      <div className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-2.5">
            <Cpu className="w-5 h-5 text-[#103025] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Protocole collaboratif à 2 Agents · 5 Étapes
              </h3>
              <p className="text-xs text-slate-500">
                Dossier {dossierJson.metadata.dossierId} · Horizon {dossierJson.metadata.horizon} ·
                Intervalle {dossierJson.asset_identity.interval ?? '1D'} · Mode{' '}
                {dossierJson.request_parameters.executionMode} · Budget{' '}
                {collaborativeReport.budgetFcfa} FCFA
              </p>
              {collaborativeReport.fromCache && (
                <p className="text-[11px] font-mono text-[#103025] mt-1">
                  Issu du cache local (données inchangées · 0 appel Gemini · clé{' '}
                  {collaborativeReport.cacheKeyHash ?? 'locale'})
                  {collaborativeReport.originalGeneratedAt
                    ? ` · généré initialement le ${formatDateTimeFr(collaborativeReport.originalGeneratedAt)}`
                    : collaborativeReport.cachedAt
                      ? ` · mis en cache le ${formatDateTimeFr(collaborativeReport.cachedAt)}`
                      : ''}
                </p>
              )}
            </div>
          </div>
          <div className="text-xs font-mono text-slate-700 space-y-1 lg:text-right">
            {collaborativeReport.executionStatus && (() => {
              const badge = executionStatusBadge(collaborativeReport.executionStatus);
              return (
                <div>
                  <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })()}
            <div>
              Stratégie :{' '}
              <span className="font-semibold text-[#103025]">
                {collaborativeReport.executionStrategy === 'greens_plus_gemini'
                  ? 'GREENS IA + Gemini'
                  : collaborativeReport.executionStrategy === 'greens_autonomous_only'
                    ? 'GREENS IA autonome'
                    : 'Bloqué en validation'}
              </span>
            </div>
            <div>Dépense API : {collaborativeReport.totalSpentFcfa} FCFA</div>
          </div>
        </div>

        {/* Bannière explicite si analyse réalisée sans seconde opinion */}
        {collaborativeReport.withoutSecondOpinion && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {collaborativeReport.analysisMode === 'greens_only'
                    ? 'Analyse réalisée sans seconde opinion (mode GREENS IA seul)'
                    : 'Analyse réalisée sans seconde opinion (Gemini indisponible)'}
                </div>
                <div className="text-amber-900">
                  {collaborativeReport.withoutSecondOpinionReason ??
                    gemini.errorMessage ??
                    'L’Agent 1 GREENS IA a exécuté l’analyse quantitative complète de façon autonome sans inventer d’opinion externe.'}
                </div>
              </div>
            </div>
            {onRunGemini && collaborativeReport.executionStrategy !== 'blocked_validation' && (
              <button
                type="button"
                disabled={runningGemini}
                onClick={() => void onRunGemini()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                {runningGemini ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C9F270]" />
                    Appel Gemini...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-[#C9F270]" />
                    Lancer l’analyse Gemini sur ce dossier
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* Trace des 5 étapes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {steps.map((step) => (
            <div
              key={step.stepNumber}
              className={`rounded-xl border p-3.5 space-y-1.5 text-xs ${stepStatusClass(step.status)}`}
            >
              <div className="flex items-center justify-between gap-1 font-mono text-[11px] font-semibold">
                <span>ÉTAPE {step.stepNumber}</span>
                <span>{step.status.toUpperCase()}</span>
              </div>
              <div className="font-semibold leading-snug">{step.title}</div>
              <div className="text-[11px] opacity-80">{step.actor}</div>
              <p className="text-[11px] leading-relaxed opacity-90">{step.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Panneaux côte-à-côte Agent 1 (GREENS IA) & Agent 2 (Google Gemini) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Agent 1 : GREENS IA */}
        <article className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-semibold text-slate-900">
                  Agent 1 : {greensIa.agentLabel}
                </h4>
                <span className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-mono">
                  Moteur autonome local (0 FCFA)
                </span>
              </div>
              <div className="text-xs font-mono text-slate-500">
                Fiabilité dossier : {greensIa.dataReliability} · {greensIa.latencyMs} ms
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xs text-slate-500">Posture</div>
              <div className={`text-sm font-semibold ${stanceToneClass(greensIa.stance)}`}>
                {greensIa.stance}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3.5 text-xs">
            <div>
              <div className="text-slate-500">Confiance justifiée</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {greensIa.confidenceScore} / 100
              </div>
            </div>
            <div>
              <div className="text-slate-500">Incertitude</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-amber-700">
                {greensIa.uncertaintyScore} / 100
              </div>
            </div>
            <div>
              <div className="text-slate-500">Tendance calculée</div>
              <div className="mt-1 text-xs font-semibold text-[#103025]">
                {ind.trendDirection}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed">{greensIa.executiveSummary}</p>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Justification confiance : {greensIa.confidenceJustification}
          </p>

          {/* Grille d'indicateurs techniques déterministes */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                Indicateurs techniques déterministes ({ind.barCount} bougies · {ind.interval})
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                Rendement période : {fmtNum(ind.periodReturnPercent, 2, ' %')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">SMA 20 / 50 / 200</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {ind.sma20 !== null ? formatPrice(ind.sma20, currency) : 'N/D'} ·{' '}
                  {ind.sma50 !== null ? formatPrice(ind.sma50, currency) : 'N/D'} ·{' '}
                  {ind.sma200 !== null ? formatPrice(ind.sma200, currency) : 'N/D'}
                </div>
              </div>
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">EMA 12 / EMA 26</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {ind.ema12 !== null ? formatPrice(ind.ema12, currency) : 'N/D'} ·{' '}
                  {ind.ema26 !== null ? formatPrice(ind.ema26, currency) : 'N/D'}
                </div>
              </div>
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">RSI (14)</div>
                <div
                  className={`font-mono tabular-nums font-semibold mt-0.5 ${
                    ind.rsi14 === null
                      ? 'text-slate-400'
                      : ind.rsi14 >= 70
                        ? 'text-rose-700'
                        : ind.rsi14 <= 30
                          ? 'text-emerald-700'
                          : 'text-slate-900'
                  }`}
                >
                  {fmtNum(ind.rsi14, 2)}
                </div>
              </div>
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">MACD (12, 26, 9)</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {ind.macd
                    ? `${fmtNum(ind.macd.line, 2)} / sig ${fmtNum(ind.macd.signal, 2)}`
                    : 'N/D'}
                </div>
              </div>
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">Bollinger (20, 2)</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {ind.bollinger20
                    ? `${fmtNum(ind.bollinger20.lower, 2)} – ${fmtNum(ind.bollinger20.upper, 2)}`
                    : 'N/D'}
                </div>
              </div>
              <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-2.5">
                <div className="text-[11px] text-slate-500">ATR 14 · Volatilité · Drawdown</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {fmtNum(ind.atr14, 2)} · {fmtNum(ind.volatilityAnnualizedPercent, 1, '%')} ·{' '}
                  {fmtNum(ind.maxDrawdownPercent, 1, '%')}
                </div>
              </div>
            </div>

            {ind.insufficientIndicators.length > 0 && (
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Indicateurs non calculés : </span>
                {ind.insufficientIndicators.join(' · ')}
              </div>
            )}
          </div>

          {/* Données fondamentales (honnêteté stricte) */}
          <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">Données fondamentales</span>
              <span className="font-mono text-[11px] text-slate-600">
                {dossierJson.fundamental_data.statusLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">{dossierJson.fundamental_data.note}</p>
          </div>

          {/* Contrôles de validation GREENS IA */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100 text-xs">
            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#103025]" />
              Contrôles d’intégrité des données ({greensIa.validationChecks.length})
            </div>
            <div className="space-y-1">
              {greensIa.validationChecks.map((chk, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-2 text-[11px] rounded bg-slate-50 px-2.5 py-1.5"
                >
                  <span className="text-slate-700">
                    <span className="font-semibold">{chk.check} :</span> {chk.detail}
                  </span>
                  <span
                    className={`font-mono font-semibold shrink-0 ${
                      chk.status === 'OK'
                        ? 'text-emerald-700'
                        : chk.status === 'ALERTE'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {chk.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </article>

        {/* Agent 2 : Google Gemini */}
        <article className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-semibold text-slate-900">
                  Agent 2 : {gemini.agentLabel}
                </h4>
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                    gemini.status === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  {gemini.provenanceLabel}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-500">
                {gemini.modelName} · Coût {gemini.costFcfa} FCFA · {gemini.latencyMs} ms
              </div>
            </div>
            {gemini.status === 'success' && (
              <div className="text-right shrink-0">
                <div className="text-xs text-slate-500">Posture</div>
                <div className={`text-sm font-semibold ${stanceToneClass(gemini.stance)}`}>
                  {gemini.stance ?? 'Neutre'}
                </div>
              </div>
            )}
          </div>

          {gemini.status !== 'success' ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-amber-950">
                <XCircle className="w-4 h-4 shrink-0 text-amber-700" />
                <span>Seconde opinion Gemini indisponible ({gemini.providerStatusCode})</span>
              </div>
              <p className="text-amber-900 leading-relaxed">
                {gemini.errorMessage ??
                  'Aucun appel LLM réussi. Aucun résultat fictif n’a été substitué.'}
              </p>
              {gemini.errorCode && (
                <div className="font-mono text-[11px] text-amber-800">
                  Code : {gemini.errorCode}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3.5">
                <div>
                  <div className="text-slate-500">Confiance brute Gemini</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                    {gemini.rawConfidence ?? 0} / 100
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Incertitude déclarée</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-amber-700">
                    {gemini.uncertaintyScore ?? 0} / 100
                  </div>
                </div>
              </div>

              {gemini.interpretationSummary && (
                <div className="space-y-1">
                  <div className="font-semibold text-slate-800">Interprétation & seconde opinion</div>
                  <p className="text-slate-700 leading-relaxed">{gemini.interpretationSummary}</p>
                </div>
              )}

              {gemini.verifiedFactsUsed && gemini.verifiedFactsUsed.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-800">Faits vérifiés cités</div>
                  <ul className="space-y-1 text-slate-600">
                    {gemini.verifiedFactsUsed.map((f, idx) => (
                      <li key={idx}>· {f}</li>
                    ))}
                  </ul>
                </div>
              )}

              {gemini.calculatedMetricsReferenced &&
                gemini.calculatedMetricsReferenced.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <div className="font-semibold text-[#103025]">
                      Métriques du dossier reprises
                    </div>
                    <ul className="space-y-1 font-mono text-[11px] text-slate-600">
                      {gemini.calculatedMetricsReferenced.map((m, idx) => (
                        <li key={idx}>· {m}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {gemini.hypotheses && gemini.hypotheses.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-800">Hypothèses formulées</div>
                  <ul className="space-y-1 text-slate-600">
                    {gemini.hypotheses.map((h, idx) => (
                      <li key={idx}>· {h}</li>
                    ))}
                  </ul>
                </div>
              )}

              {gemini.alternativeScenarios && gemini.alternativeScenarios.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-800">Scénarios alternatifs</div>
                  <ul className="space-y-1 text-slate-600">
                    {gemini.alternativeScenarios.map((sc, idx) => (
                      <li key={idx}>· {sc}</li>
                    ))}
                  </ul>
                </div>
              )}

              {gemini.risks && gemini.risks.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-rose-700">Risques relevés par Gemini</div>
                  <ul className="space-y-1 text-slate-600">
                    {gemini.risks.map((r, idx) => (
                      <li key={idx}>- {r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {gemini.inconsistenciesDetected && gemini.inconsistenciesDetected.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-amber-800">
                    Incohérences ou manques détectés dans le dossier
                  </div>
                  <ul className="space-y-1 text-slate-600">
                    {gemini.inconsistenciesDetected.map((inc, idx) => (
                      <li key={idx}>! {inc}</li>
                    ))}
                  </ul>
                </div>
              )}

              {gemini.missingData && gemini.missingData.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-700">Données manquantes signalées</div>
                  <ul className="space-y-1 text-slate-500">
                    {gemini.missingData.map((m, idx) => (
                      <li key={idx}>· {m}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </article>
      </div>

      {/* Étapes 3 & 4 : Confrontation & Validation Finale */}
      <section id="confrontation-section" className="rounded-xl bg-[#103025] text-white p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/15 pb-4">
          <div className="flex items-start gap-3">
            <GitCompare className="w-5 h-5 text-[#C9F270] shrink-0 mt-0.5" />
            <div>
              <h4 className="text-base font-semibold text-white">
                Étapes 3 & 4 · Confrontation croisée & Contrôle anti-inflation de confiance
              </h4>
              <p className="text-xs text-slate-300 mt-0.5">
                {confrontation.confidenceAdjustmentReason}
              </p>
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#C9F270] shrink-0 md:text-right space-y-0.5">
            <div>Indice de preuve interne : {confrontation.finalConfidenceScore} / 100 · non calibré</div>
            <div>Incertitude interne : {confrontation.finalUncertaintyScore} / 100</div>
          </div>
        </div>

        {confrontation.confidenceInflationBlocked && (
          <div className="rounded-lg bg-white/10 border border-[#C9F270]/40 px-4 py-2.5 text-xs text-[#C9F270] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Plafond anti-inflation appliqué : l’accord éventuel de Gemini n’augmente jamais la
              confiance au-delà de ce que justifient les données réelles du dossier.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg bg-white/5 border border-white/15 p-4 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#C9F270]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Points d’accord ({confrontation.agreements.length})</span>
            </div>
            {confrontation.agreements.length === 0 ? (
              <p className="text-slate-300">Aucun point d’accord croisé (mode autonome ou divergence).</p>
            ) : (
              <ul className="space-y-1 text-slate-200">
                {confrontation.agreements.map((a, idx) => (
                  <li key={idx}>· {a}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg bg-white/5 border border-white/15 p-4 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Scale className="w-4 h-4" />
              <span>Retenus de Gemini ({confrontation.acceptedFromGemini.length})</span>
            </div>
            {confrontation.acceptedFromGemini.length === 0 ? (
              <p className="text-slate-300">Aucun apport externe retenu.</p>
            ) : (
              <ul className="space-y-1 text-slate-200">
                {confrontation.acceptedFromGemini.map((item, idx) => (
                  <li key={idx}>+ {item}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg bg-white/5 border border-white/15 p-4 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-rose-300">
              <XCircle className="w-4 h-4" />
              <span>Rejetés en validation ({confrontation.rejectedFromGemini.length})</span>
            </div>
            {confrontation.rejectedFromGemini.length === 0 ? (
              <p className="text-slate-300">Aucune affirmation rejetée.</p>
            ) : (
              <ul className="space-y-1.5 text-rose-200">
                {confrontation.rejectedFromGemini.map((rej, idx) => (
                  <li key={idx}>
                    <span className="font-mono text-[10px] uppercase">[{rej.category}]</span>{' '}
                    {rej.claim} — <span className="text-slate-300">{rej.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {confrontation.disagreements.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-white/15 bg-black/20">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/15 text-slate-300">
                  <th className="text-left font-medium px-4 py-2.5">Sujet</th>
                  <th className="text-left font-medium px-4 py-2.5">Nature</th>
                  <th className="text-left font-medium px-4 py-2.5">GREENS IA</th>
                  <th className="text-left font-medium px-4 py-2.5">Gemini</th>
                  <th className="text-left font-medium px-4 py-2.5">Arbitrage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {confrontation.disagreements.map((d, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="px-4 py-2.5 font-medium text-white">
                      <div>{d.topic}</div>
                      <div className="text-[11px] font-mono text-amber-300">{d.severity}</div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[11px] text-[#C9F270]">
                      {categoryLabel(d.category)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-200">{d.greensPosition}</td>
                    <td className="px-4 py-2.5 text-slate-200">{d.geminiPosition}</td>
                    <td className="px-4 py-2.5 text-slate-300">{d.resolution}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Objections & vérifications à soumettre à Gemini (Étape 3b) */}
        {((confrontation.objectionsForGemini && confrontation.objectionsForGemini.length > 0) ||
          (confrontation.requestedVerifications &&
            confrontation.requestedVerifications.length > 0)) && (
          <div className="rounded-lg bg-white/5 border border-white/15 p-4 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="font-semibold text-[#C9F270]">
                Objections & vérifications adressées à Gemini (Étape 3b)
              </div>
              {onReviseWithObjections && gemini.status === 'success' && (
                <button
                  type="button"
                  disabled={revising}
                  onClick={() => void onReviseWithObjections()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C9F270] hover:bg-[#d6f68c] disabled:opacity-50 text-[#103025] transition-colors whitespace-nowrap shrink-0"
                >
                  {revising ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Révision Gemini en cours...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      Soumettre les objections à Gemini (révision)
                    </>
                  )}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {confrontation.objectionsForGemini && confrontation.objectionsForGemini.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-amber-200">
                    Objections formulées ({confrontation.objectionsForGemini.length})
                  </div>
                  <ul className="space-y-1 text-slate-200">
                    {confrontation.objectionsForGemini.map((obj, idx) => (
                      <li key={idx}>· {obj}</li>
                    ))}
                  </ul>
                </div>
              )}
              {confrontation.requestedVerifications &&
                confrontation.requestedVerifications.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-200">
                      Vérifications demandées ({confrontation.requestedVerifications.length})
                    </div>
                    <ul className="space-y-1 text-slate-300">
                      {confrontation.requestedVerifications.map((ver, idx) => (
                        <li key={idx}>· {ver}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Trace du tour de révision Gemini */}
        {confrontation.revisionRound && (
          <div className="rounded-lg bg-black/25 border border-[#C9F270]/40 px-4 py-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#C9F270]">
                Tour de révision Gemini ({confrontation.revisionRound.status})
              </span>
              <span className="font-mono text-[11px] text-slate-300">
                {confrontation.revisionRound.initialStance ?? 'N/D'} →{' '}
                {confrontation.revisionRound.revisedStance ??
                  confrontation.revisionRound.initialStance ??
                  'N/D'}{' '}
                · {formatDateTimeFr(confrontation.revisionRound.triggeredAt)}
              </span>
            </div>
            <p className="text-slate-200 leading-relaxed">
              {confrontation.revisionRound.summaryOfChanges}
            </p>
            {confrontation.revisionRound.errorMessage && (
              <p className="text-amber-300 text-[11px]">
                Détail : {confrontation.revisionRound.errorMessage}
              </p>
            )}
          </div>
        )}

        {/* Contrôles de validation finale (Étape 4) */}
        {confrontation.validationChecks.length > 0 && (
          <div className="pt-3 border-t border-white/15 space-y-2 text-xs">
            <div className="font-semibold text-slate-200">
              Contrôles de validation finale (Étape 4 · {confrontation.validationChecks.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {confrontation.validationChecks.map((chk, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded bg-white/5 px-3 py-2 text-[11px]"
                >
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#C9F270] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                  )}
                  <span className="text-slate-200">
                    <span className="font-semibold text-white">{chk.check} :</span> {chk.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Étape 5 : Synthèse consolidée + Dossier JSON 12 sections */}
      <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-base font-semibold text-slate-900">
              Étape 5 · {finalReport.headline}
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">{finalReport.confidenceJustification}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-mono tabular-nums font-semibold text-[#103025]">
              Fiabilité : {finalReport.dataReliability} · Indice {finalReport.confidenceScore}/100
            </span>
            {onOpenTradingView && (
              <button
                type="button"
                onClick={onOpenTradingView}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 hover:border-[#103025] text-[#103025] transition-colors whitespace-nowrap"
              >
                <Scale className="w-3.5 h-3.5" />
                Ouvrir Greens vs TradingView
              </button>
            )}
          </div>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">{finalReport.executiveConclusion}</p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-4 space-y-2">
            <div className="font-semibold text-[#103025]">Scénario principal & seuil attendu</div>
            <p className="text-slate-700 leading-relaxed">{finalReport.mainScenario}</p>
            <div className="font-mono text-slate-800 pt-1">
              Direction / Seuil : {finalReport.expectedDirectionOrThreshold}
            </div>
            {finalReport.alternativeScenarios.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 space-y-1">
                <div className="font-semibold text-slate-800">Scénarios alternatifs</div>
                <ul className="space-y-1 text-slate-600">
                  {finalReport.alternativeScenarios.map((sc, idx) => (
                    <li key={idx}>· {sc}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-4 space-y-2">
            <div className="font-semibold text-slate-900">
              Risques majeurs & Conditions d’invalidation
            </div>
            {finalReport.majorRisks.length > 0 && (
              <ul className="space-y-1 text-rose-800">
                {finalReport.majorRisks.map((r, idx) => (
                  <li key={idx}>- {r}</li>
                ))}
              </ul>
            )}
            {finalReport.invalidationConditions.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 space-y-1">
                <div className="font-semibold text-slate-800">Conditions d’invalidation</div>
                <ul className="space-y-1 text-slate-700">
                  {finalReport.invalidationConditions.map((c, idx) => (
                    <li key={idx}>· {c}</li>
                  ))}
                </ul>
              </div>
            )}
            {finalReport.missingData.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 space-y-1">
                <div className="font-semibold text-slate-800">Données manquantes</div>
                <ul className="space-y-1 text-slate-600">
                  {finalReport.missingData.map((m, idx) => (
                    <li key={idx}>· {m}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Sources vérifiées */}
        <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
          <div className="font-semibold text-slate-800">
            Sources vérifiées & horodatées ({finalReport.verifiedSources.length})
          </div>
          {finalReport.verifiedSources.length === 0 ? (
            <p className="text-slate-500">Aucune dépêche externe transmise.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {finalReport.verifiedSources.map((src, idx) => {
                const safe = isSafeExternalUrl(src.url);
                return (
                  <div
                    key={`${src.url}-${idx}`}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{src.title}</div>
                      <div className="text-slate-500">
                        <span className="font-semibold text-slate-700">{src.source}</span> ·{' '}
                        <span className="font-mono">{formatDateTimeFr(src.publishedAt)}</span> ·{' '}
                        {src.isDemo ? 'Démo statique' : 'Source vérifiée'}
                      </div>
                    </div>
                    {!src.isDemo && safe && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#103025] font-medium hover:underline shrink-0"
                      >
                        Lien source <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
          {finalReport.disclaimer}
        </p>

        {/* Inspecteur repliable Dossier JSON 12 sections */}
        <div className="pt-2 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDossierOpen((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#103025] hover:underline"
            >
              <FileJson className="w-4 h-4" />
              <span>Dossier Marché JSON (12 sections · source de vérité partagée)</span>
              {dossierOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {dossierOpen && (
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border border-slate-200 hover:border-[#103025] text-slate-700"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedJson ? 'JSON copié' : 'Copier JSON'}
              </button>
            )}
          </div>

          {dossierOpen && (
            <pre className="max-h-96 overflow-auto rounded-lg bg-[#F7F8F7] border border-slate-200 p-4 text-[11px] font-mono text-slate-800">
              {JSON.stringify(dossierJson, null, 2)}
            </pre>
          )}
        </div>
      </section>

      {/* Grille des 8 rôles spécialisés */}
      {collaborativeReport.multiAgentRoles && collaborativeReport.multiAgentRoles.roles.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Analyse décomposée en {collaborativeReport.multiAgentRoles.totalRoles} rôles spécialisés
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {collaborativeReport.multiAgentRoles.llmEnrichedCount} enrichis Gemini ·{' '}
                {collaborativeReport.multiAgentRoles.deterministicCount} locaux ·{' '}
                {collaborativeReport.multiAgentRoles.geminiCallCount} appel(s) API
              </span>
            </div>
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {collaborativeReport.multiAgentRoles.sharedModelBanner}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {collaborativeReport.multiAgentRoles.roles.map((role: AiRoleReport) => {
              const isOpen = expandedRoleId === role.roleId;
              return (
                <div
                  key={role.roleId}
                  className="rounded-xl border border-slate-200 bg-[#F7F8F7] p-4 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">{role.title}</div>
                      <div className="text-[11px] text-slate-500">{role.responsibility}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                          role.engineType === 'gemini_shared_llm'
                            ? 'bg-[#C9F270]/35 border-[#103025]/20 text-[#103025]'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {role.engineType === 'gemini_shared_llm'
                          ? `Gemini (modèle partagé)`
                          : 'GREENS IA (local)'}
                      </span>
                      <span className={`font-semibold ${stanceToneClass(role.stance)}`}>
                        {role.stance}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-700 leading-relaxed">{role.conclusion}</p>
                  <button
                    type="button"
                    onClick={() => setExpandedRoleId(isOpen ? null : role.roleId)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#103025] hover:underline"
                  >
                    {isOpen ? 'Masquer les détails' : 'Voir faits, risques & vérifications'}
                    {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                  {isOpen && (
                    <div className="pt-2 border-t border-slate-200 space-y-2 text-[11px] text-slate-700">
                      {role.observations.length > 0 && (
                        <div>
                          <span className="font-semibold">Observations :</span>{' '}
                          {role.observations.join(' · ')}
                        </div>
                      )}
                      {role.facts.length > 0 && (
                        <div>
                          <span className="font-semibold">Faits :</span> {role.facts.join(' · ')}
                        </div>
                      )}
                      {role.assumptions.length > 0 && (
                        <div>
                          <span className="font-semibold">Hypothèses :</span>{' '}
                          {role.assumptions.join(' · ')}
                        </div>
                      )}
                      {role.risks.length > 0 && (
                        <div>
                          <span className="font-semibold text-rose-800">Risques :</span>{' '}
                          {role.risks.join(' · ')}
                        </div>
                      )}
                      {role.uncertainties.length > 0 && (
                        <div>
                          <span className="font-semibold">Incertitudes :</span>{' '}
                          {role.uncertainties.join(' · ')}
                        </div>
                      )}
                      {role.sources.length > 0 && (
                        <div className="font-mono text-[10px] text-slate-500">
                          Sources : {role.sources.join(' · ')}
                        </div>
                      )}
                      {role.sharedModelDisclosure && (
                        <div className="text-[10px] italic text-amber-800">
                          {role.sharedModelDisclosure}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </section>
  );
}
