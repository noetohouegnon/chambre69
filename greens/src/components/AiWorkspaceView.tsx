import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  ExternalLink,
  FilePlus2,
  GitCompare,
  Loader2,
  Newspaper,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AiConnectivityTestResult,
  AnalysisFocus,
  AnalysisHorizon,
  AnalyticalStance,
  CostGuardStatusSnapshot,
  HistoricalAnalysisRecord,
  ManualExternalReview,
  MarketAsset,
  ProviderAnalysisResult,
} from '../shared/types.ts';
import {
  formatDateFr,
  formatDateTimeFr,
  formatPercent,
  formatPrice,
  isSafeExternalUrl,
} from '../client/formatters.ts';
import type { AiCacheStats } from '../client/api.ts';
import { MultiAgentBoard } from './MultiAgentBoard.tsx';
import { TradingViewTestGuide } from './TradingViewTestGuide.tsx';

interface AiWorkspaceViewProps {
  assets: MarketAsset[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  defaultHorizon: AnalysisHorizon;
  currentRecord: HistoricalAnalysisRecord | null;
  analyzing: boolean;
  runningGemini?: boolean;
  revising?: boolean;
  error: string | null;
  aiGovernance?: CostGuardStatusSnapshot | null;
  aiCacheStats?: AiCacheStats | null;
  comparisonsCountForSymbol?: number;
  connectivityTest?: AiConnectivityTestResult | null;
  testingAi?: boolean;
  aiTestError?: string | null;
  onOpenGovernance?: () => void;
  onOpenTradingView?: () => void;
  onOpenHistory?: () => void;
  onTestAi?: () => Promise<void>;
  onRunAnalysis: (params: {
    symbol: string;
    horizon: AnalysisHorizon;
    focus: AnalysisFocus;
    customQuestion?: string;
    mode?: 'full' | 'greens_only';
    bypassCache?: boolean;
    allowRevisionRound?: boolean;
  }) => Promise<void>;
  onRunGeminiOnCurrent?: () => Promise<void>;
  onReviseCurrent?: () => Promise<void>;
  onEvaluateForecast?: (
    id: string,
    body: {
      observedPrice?: number;
      evaluationNote?: string;
      observedOutcome?: string;
      scenarioRelevance?: 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente';
      indicatorCoherenceRating?: 'Cohérent' | 'Partiel' | 'Incohérent';
      dataQualityRating?: 'Élevée' | 'Modérée' | 'Faible';
      analysisErrors?: string[];
    }
  ) => Promise<void>;
  onAddManualReview?: (
    analysisId: string,
    body: {
      provider: 'chatgpt_free' | 'claude_free';
      analystLabel?: string;
      stance: AnalyticalStance;
      summary: string;
      keyPoints: string[];
      risks: string[];
      sourceDate: string;
      notes?: string;
    }
  ) => Promise<void>;
  onDeleteManualReview?: (analysisId: string, reviewId: string) => Promise<void>;
}

const HORIZONS: Array<{ value: AnalysisHorizon; label: string }> = [
  { value: 'court_terme', label: 'Court terme (1–4 sem.)' },
  { value: 'moyen_terme', label: 'Moyen terme (1–6 mois)' },
  { value: 'long_terme', label: 'Long terme (6–24 mois)' },
];

const FOCUSES: Array<{ value: AnalysisFocus; label: string }> = [
  { value: 'macro', label: 'Macro & Devises' },
  { value: 'fondamental', label: 'Fondamental' },
  { value: 'risque', label: 'Gestion des risques' },
  { value: 'technique', label: 'Indicateurs techniques' },
];

function ProviderPanel({
  title,
  subtitle,
  result,
  loading,
}: {
  title: string;
  subtitle: string;
  result?: ProviderAnalysisResult;
  loading: boolean;
}) {
  const provenanceBadge = (() => {
    if (!result) return null;
    if (result.provenance === 'deterministic_engine') {
      return (
        <span className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-mono">
          {result.provenanceLabel ?? 'Moteur local déterministe'}
        </span>
      );
    }
    if (result.provenance === 'api_verified') {
      return (
        <span className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-mono">
          {result.provenanceLabel ?? 'API Gemini vérifiée'}
        </span>
      );
    }
    if (result.provenance === 'disabled') {
      return (
        <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-700 text-[11px] font-mono">
          {result.provenanceLabel ?? 'Désactivé (0 FCFA)'}
        </span>
      );
    }
    return null;
  })();

  return (
    <section className="rounded-xl bg-white border border-slate-200/90 p-6 flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {provenanceBadge}
          </div>
          <div className="text-xs text-slate-500 font-mono">{subtitle}</div>
        </div>
        {result && result.status === 'success' && (
          <div className="text-right shrink-0">
            <div className="text-xs text-slate-500">Posture analytique</div>
            <div className="text-sm font-semibold text-[#103025]">{result.stance}</div>
          </div>
        )}
      </div>

      {loading && (
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#103025]" />
          <p className="text-sm">Exécution du protocole côté serveur en cours...</p>
        </div>
      )}

      {!loading && !result && (
        <div className="py-8 text-sm text-slate-500">
          Sélectionnez un actif et lancez l’analyse pour afficher le rapport de cet agent.
        </div>
      )}

      {!loading && result && result.status !== 'success' && (
        <div
          className={`rounded-lg border p-4 space-y-2 ${
            result.provenance === 'disabled'
              ? 'border-slate-200 bg-[#F7F8F7]'
              : 'border-amber-200 bg-amber-50'
          }`}
        >
          <div
            className={`flex items-center gap-2 text-sm font-semibold ${
              result.provenance === 'disabled' ? 'text-slate-900' : 'text-amber-900'
            }`}
          >
            <XCircle
              className={`w-4 h-4 shrink-0 ${
                result.provenance === 'disabled' ? 'text-slate-500' : 'text-amber-700'
              }`}
            />
            <span>
              {result.status === 'unavailable'
                ? result.providerStatusCode === 'PAID_BLOCKED'
                  ? 'Bloqué par CostGuard (budget 0 FCFA)'
                  : 'Agent désactivé ou non configuré'
                : result.status === 'rate_limited'
                  ? 'Quota gratuit atteint'
                  : result.status === 'timeout'
                    ? 'Délai maximal de réponse dépassé'
                    : 'Erreur du fournisseur IA'}
            </span>
          </div>
          <p
            className={`text-xs leading-relaxed ${
              result.provenance === 'disabled' ? 'text-slate-600' : 'text-amber-800'
            }`}
          >
            {result.errorMessage}
          </p>
          <div
            className={`text-xs font-mono ${
              result.provenance === 'disabled' ? 'text-slate-500' : 'text-amber-700'
            }`}
          >
            Code : {result.errorCode ?? 'UNKNOWN'} · Coût : {result.costFcfa ?? 0} FCFA · Latence :{' '}
            {result.latencyMs} ms
          </div>
        </div>
      )}

      {!loading && result && result.status === 'success' && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 py-3 px-4 rounded-lg bg-[#F7F8F7] border border-slate-200/80 text-xs">
            <div>
              <div className="text-slate-500">Confiance</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {result.confidenceScore ?? 0} / 100
              </div>
            </div>
            <div>
              <div className="text-slate-500">Incertitude</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-amber-700">
                {result.uncertaintyScore ?? 0} / 100
              </div>
            </div>
            <div>
              <div className="text-slate-500">Latence serveur</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-800">
                {result.latencyMs} ms
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold text-slate-700">Synthèse analytique</h4>
            <p className="text-sm text-slate-700 leading-relaxed">{result.executiveSummary}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-emerald-700">Facteurs de soutien</h4>
              <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                {(result.bullishFactors ?? []).map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-emerald-700 font-mono font-semibold">+</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-rose-700">Facteurs de risque</h4>
              <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                {(result.riskFactors ?? []).map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-rose-700 font-mono font-semibold">-</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {result.contradictoryEvidence && result.contradictoryEvidence.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <h4 className="text-xs font-semibold text-amber-800">
                Signaux contradictoires & contre-arguments
              </h4>
              <ul className="space-y-1 text-xs text-slate-600 leading-relaxed">
                {result.contradictoryEvidence.map((item, idx) => (
                  <li key={idx}>· {item}</li>
                ))}
              </ul>
            </div>
          )}

          {(result.scenario ||
            result.expectedDirectionOrThreshold ||
            (result.invalidationConditions && result.invalidationConditions.length > 0)) && (
            <div className="pt-3 border-t border-slate-100 space-y-2 rounded-lg bg-slate-50 border border-slate-200/70 p-3">
              <h4 className="text-xs font-semibold text-[#103025]">
                Scénario vérifiable & Conditions d’invalidation
              </h4>
              {result.scenario && (
                <p className="text-xs text-slate-700 leading-relaxed">{result.scenario}</p>
              )}
              {result.expectedDirectionOrThreshold && (
                <div className="text-xs font-mono text-slate-800">
                  Direction / Seuil : {result.expectedDirectionOrThreshold}
                </div>
              )}
              {result.invalidationConditions && result.invalidationConditions.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-600">
                  {result.invalidationConditions.map((cond, idx) => (
                    <li key={idx}>· Invalidation : {cond}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {(result.assumptions && result.assumptions.length > 0) ||
          (result.missingData && result.missingData.length > 0) ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              {result.assumptions && result.assumptions.length > 0 && (
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold text-slate-700">Hypothèses formulées</h4>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {result.assumptions.map((item, idx) => (
                      <li key={idx}>· {item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.missingData && result.missingData.length > 0 && (
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold text-slate-700">Données manquantes</h4>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {result.missingData.map((item, idx) => (
                      <li key={idx}>· {item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function ManualExternalReviewPanel({
  analysisId,
  reviews,
  onAdd,
  onDelete,
}: {
  analysisId: string;
  reviews: ManualExternalReview[];
  onAdd?: AiWorkspaceViewProps['onAddManualReview'];
  onDelete?: AiWorkspaceViewProps['onDeleteManualReview'];
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [provider, setProvider] = useState<'chatgpt_free' | 'claude_free'>('chatgpt_free');
  const [analystLabel, setAnalystLabel] = useState('');
  const [stance, setStance] = useState<AnalyticalStance>('Neutre');
  const [sourceDate, setSourceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState('');
  const [keyPointsText, setKeyPointsText] = useState('');
  const [risksText, setRisksText] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAdd) return;
    if (summary.trim().length < 10) {
      setFeedback('Veuillez saisir une synthèse d’au moins 10 caractères.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onAdd(analysisId, {
        provider,
        analystLabel: analystLabel.trim() || undefined,
        stance,
        sourceDate,
        summary: summary.trim(),
        keyPoints: keyPointsText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        risks: risksText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        notes: notes.trim() || undefined,
      });
      setSummary('');
      setKeyPointsText('');
      setRisksText('');
      setNotes('');
      setAnalystLabel('');
      setFormOpen(false);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Erreur lors de l’import manuel.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-[#103025]" />
            <h3 className="text-base font-semibold text-slate-900">
              Avis externes importés manuellement ({reviews.length})
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Import manuel externe — aucune connexion API OpenAI/Anthropic ni appel sortant (0 FCFA).
          </p>
        </div>
        {onAdd && (
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:border-[#103025] text-slate-800 whitespace-nowrap"
          >
            {formOpen ? 'Fermer le formulaire' : 'Importer un avis (ChatGPT Free / Claude Free)'}
          </button>
        )}
      </div>

      {formOpen && onAdd && (
        <form
          onSubmit={handleSubmit}
          className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Source copiée</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as 'chatgpt_free' | 'claude_free')}
                className="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
              >
                <option value="chatgpt_free">ChatGPT Free (copier-coller)</option>
                <option value="claude_free">Claude Free (copier-coller)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Posture</label>
              <select
                value={stance}
                onChange={(e) => setStance(e.target.value as AnalyticalStance)}
                className="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
              >
                <option value="Constructif">Constructif</option>
                <option value="Neutre">Neutre</option>
                <option value="Prudent">Prudent</option>
                <option value="Incertain">Incertain</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Date source</label>
              <input
                type="date"
                value={sourceDate}
                onChange={(e) => setSourceDate(e.target.value)}
                required
                className="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Libellé (optionnel)</label>
              <input
                type="text"
                maxLength={80}
                value={analystLabel}
                onChange={(e) => setAnalystLabel(e.target.value)}
                placeholder="Ex. : Session web gratuite"
                className="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Synthèse copiée *</label>
            <textarea
              rows={3}
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Collez ici le résumé obtenu manuellement sur l’interface web gratuite..."
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Points clés (un par ligne)
              </label>
              <textarea
                rows={3}
                value={keyPointsText}
                onChange={(e) => setKeyPointsText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Risques relevés (un par ligne)
              </label>
              <textarea
                rows={3}
                value={risksText}
                onChange={(e) => setRisksText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes personnelles</label>
            <input
              type="text"
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900"
            />
          </div>

          {feedback && (
            <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
              {feedback}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white font-semibold"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer l’avis manuel'}
            </button>
          </div>
        </form>
      )}

      {reviews.length === 0 ? (
        <p className="text-xs text-slate-500">
          Aucun avis externe importé pour cette analyse. Vous pouvez archiver manuellement un second
          regard copié depuis ChatGPT Free ou Claude Free pour le comparer à GREENS IA et Gemini.
        </p>
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-lg border border-slate-200/80 bg-[#F7F8F7] p-4 space-y-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded border border-slate-300 bg-white font-mono text-[11px] font-semibold text-slate-800">
                    {rev.provider === 'chatgpt_free' ? 'ChatGPT Free' : 'Claude Free'} · Import manuel
                  </span>
                  {rev.analystLabel && (
                    <span className="font-semibold text-slate-800">{rev.analystLabel}</span>
                  )}
                  <span className="font-semibold text-[#103025]">Posture : {rev.stance}</span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500">
                  <span>Source : {rev.sourceDate}</span>
                  <span>Importé : {formatDateTimeFr(rev.importedAt)}</span>
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => void onDelete(analysisId, rev.id)}
                      aria-label="Supprimer cet avis manuel"
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-slate-700 leading-relaxed">{rev.summary}</p>
              {(rev.keyPoints.length > 0 || rev.risks.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {rev.keyPoints.length > 0 && (
                    <ul className="space-y-0.5 text-slate-600">
                      {rev.keyPoints.map((pt, i) => (
                        <li key={i}>+ {pt}</li>
                      ))}
                    </ul>
                  )}
                  {rev.risks.length > 0 && (
                    <ul className="space-y-0.5 text-rose-800">
                      {rev.risks.map((rk, i) => (
                        <li key={i}>- {rk}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {rev.notes && <div className="text-[11px] text-slate-500">Note : {rev.notes}</div>}
              <div className="text-[10px] text-slate-400">{rev.disclosure}</div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function AiWorkspaceView({
  assets,
  selectedSymbol,
  onSelectSymbol,
  defaultHorizon,
  currentRecord,
  analyzing,
  runningGemini,
  revising,
  error,
  aiGovernance,
  aiCacheStats,
  comparisonsCountForSymbol = 0,
  connectivityTest,
  testingAi,
  aiTestError,
  onOpenGovernance,
  onOpenTradingView,
  onOpenHistory,
  onTestAi,
  onRunAnalysis,
  onRunGeminiOnCurrent,
  onReviseCurrent,
  onEvaluateForecast,
  onAddManualReview,
  onDeleteManualReview,
}: AiWorkspaceViewProps) {
  const [horizon, setHorizon] = useState<AnalysisHorizon>(defaultHorizon);
  const [focus, setFocus] = useState<AnalysisFocus>('technique');
  const [customQuestion, setCustomQuestion] = useState('');
  const [bypassCache, setBypassCache] = useState(false);

  const [observedPriceInput, setObservedPriceInput] = useState('');
  const [evaluationNoteInput, setEvaluationNoteInput] = useState('');
  const [observedOutcomeInput, setObservedOutcomeInput] = useState('');
  const [scenarioRelevanceInput, setScenarioRelevanceInput] = useState<
    'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente'
  >('Pertinent');
  const [indicatorCoherenceInput, setIndicatorCoherenceInput] = useState<
    '' | 'Cohérent' | 'Partiel' | 'Incohérent'
  >('');
  const [dataQualityInput, setDataQualityInput] = useState<'' | 'Élevée' | 'Modérée' | 'Faible'>('');
  const [analysisErrorsInput, setAnalysisErrorsInput] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evalMessage, setEvalMessage] = useState<string | null>(null);

  const selectedAsset = assets.find((a) => a.symbol === selectedSymbol) ?? assets[0];

  const riskChartData = (() => {
    if (!currentRecord) return [];
    const grRisks = currentRecord.greensIa.riskIndicators ?? [];
    const gmRisks = currentRecord.gemini.riskIndicators ?? [];
    const baseList = grRisks.length > 0 ? grRisks : gmRisks;
    return baseList.map((item, idx) => ({
      dimension: item.label,
      greensIa: grRisks[idx]?.score ?? 0,
      gemini: gmRisks[idx]?.score ?? 0,
    }));
  })();

  const triggerAnalysis = async (mode: 'full' | 'greens_only') => {
    if (!selectedSymbol) return;
    await onRunAnalysis({
      symbol: selectedSymbol,
      horizon,
      focus,
      customQuestion: customQuestion.trim() || undefined,
      mode,
      ...(bypassCache ? { bypassCache: true } : {}),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerAnalysis('full');
  };

  const handleEvaluateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentRecord || !onEvaluateForecast) return;
    const isDemoRecord = currentRecord.isDemoPrice;
    const rawPrice = observedPriceInput.trim();
    let parsedPrice: number | undefined;
    if (isDemoRecord || rawPrice.length > 0) {
      const price = Number(rawPrice);
      if (!Number.isFinite(price) || price <= 0) {
        setEvalMessage('Veuillez saisir un cours observé strictement positif.');
        return;
      }
      parsedPrice = price;
    }
    setEvaluating(true);
    setEvalMessage(null);
    try {
      const parsedErrors = analysisErrorsInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await onEvaluateForecast(currentRecord.id, {
        ...(parsedPrice !== undefined ? { observedPrice: parsedPrice } : {}),
        evaluationNote: evaluationNoteInput.trim() || undefined,
        observedOutcome: observedOutcomeInput.trim() || undefined,
        scenarioRelevance: scenarioRelevanceInput,
        ...(indicatorCoherenceInput ? { indicatorCoherenceRating: indicatorCoherenceInput } : {}),
        ...(dataQualityInput ? { dataQualityRating: dataQualityInput } : {}),
        ...(parsedErrors.length > 0 ? { analysisErrors: parsedErrors } : {}),
      });
      setEvalMessage(
        isDemoRecord
          ? 'Note de suivi enregistrée (marquée Non applicable Démo).'
          : 'Évaluation ex-post vérifiée auprès du flux de marché réel / importé.'
      );
      setObservedPriceInput('');
      setEvaluationNoteInput('');
      setObservedOutcomeInput('');
      setIndicatorCoherenceInput('');
      setDataQualityInput('');
      setAnalysisErrorsInput('');
    } catch (err: unknown) {
      setEvalMessage(err instanceof Error ? err.message : 'Erreur lors de l’évaluation.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      <TradingViewTestGuide
        selectedSymbol={selectedSymbol}
        selectedAsset={selectedAsset}
        currentRecord={currentRecord}
        comparisonsCountForSymbol={comparisonsCountForSymbol}
        disabled={analyzing || runningGemini}
        onOpenTradingView={onOpenTradingView}
        onOpenHistory={onOpenHistory}
        onRunGreensOnly={() => void triggerAnalysis('greens_only')}
        onRunGeminiStep={() => {
          if (
            currentRecord &&
            currentRecord.symbol.toUpperCase() === selectedSymbol.toUpperCase() &&
            currentRecord.greensIa.status === 'success' &&
            currentRecord.gemini.status !== 'success' &&
            onRunGeminiOnCurrent
          ) {
            void onRunGeminiOnCurrent();
          } else {
            void triggerAnalysis('full');
          }
        }}
      />

      {/* Bandeau statut 2 agents + Test Gemini */}
      <section className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums text-slate-700">
            <span className="font-semibold text-[#103025]">
              Budget API : {aiGovernance?.budgetFcfa ?? 0} FCFA (Dépensé :{' '}
              {aiGovernance?.totalSpentFcfa ?? 0} FCFA)
            </span>
            {aiGovernance?.providers.map((p) => (
              <span key={p.id}>
                {p.id === 'greens_ia' ? 'GREENS IA' : 'Google Gemini'} :{' '}
                <span className="font-semibold text-slate-900">{p.statusLabel}</span>
                {p.id === 'gemini' && p.quotaRemainingRpm !== null && p.quotaLimitRpm !== null
                  ? ` (${p.quotaRemainingRpm}/${p.quotaLimitRpm} RPM)`
                  : ''}
              </span>
            ))}
            {aiCacheStats && (
              <span className="text-slate-500">
                Cache : {aiCacheStats.hits} succès · {aiCacheStats.size} entrée(s)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
            {onTestAi && (
              <button
                type="button"
                disabled={testingAi}
                onClick={onTestAi}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors whitespace-nowrap"
              >
                {testingAi ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C9F270]" />
                    Test en cours...
                  </>
                ) : (
                  <>
                    <Activity className="w-3.5 h-3.5 text-[#C9F270]" />
                    Tester GREENS IA & Gemini
                  </>
                )}
              </button>
            )}
            {onOpenGovernance && (
              <button
                type="button"
                onClick={onOpenGovernance}
                className="text-xs font-semibold text-[#103025] hover:underline whitespace-nowrap"
              >
                Gouvernance & Quotas →
              </button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-slate-500">
          Les compteurs RPM/RPD sont des garde-fous locaux : ils ne constituent pas une garantie de
          gratuité du fournisseur Google Gemini.
        </p>

        {aiTestError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            Échec de la requête de test : {aiTestError}
          </div>
        )}

        {connectivityTest && (
          <div className="rounded-lg border border-slate-200/90 bg-[#F7F8F7] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${
                    connectivityTest.overallStatus === 'operational'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : connectivityTest.overallStatus === 'unavailable'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {connectivityTest.overallStatus === 'operational'
                    ? 'OPÉRATIONNEL'
                    : connectivityTest.overallStatus === 'unavailable'
                      ? 'AUTONOME (GEMINI INDISPONIBLE)'
                      : 'ERREUR'}
                </span>
                <span className="font-semibold text-slate-900">{connectivityTest.message}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                Appel live Gemini : {connectivityTest.geminiLiveCallExecuted ? 'Oui' : 'Non'} ·{' '}
                {connectivityTest.latencyMs} ms · {formatDateTimeFr(connectivityTest.testedAt)}
              </span>
            </div>

            {connectivityTest.responsePreview && (
              <div className="font-mono text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-1.5 break-all">
                Réponse Gemini : {connectivityTest.responsePreview}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {connectivityTest.providers.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg bg-white border border-slate-200/80 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{item.label}</span>
                    <span
                      className={`font-mono text-[10px] font-semibold ${
                        item.status === 'operational'
                          ? 'text-emerald-700'
                          : item.status === 'disabled'
                            ? 'text-slate-500'
                            : 'text-rose-700'
                      }`}
                    >
                      {item.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {item.modelName} · {item.latencyMs} ms
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{item.message}</p>
                  {item.errorCode && (
                    <div className="font-mono text-[10px] text-rose-700">
                      Code : {item.errorCode}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#103025] shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 leading-relaxed">
          <span className="font-semibold text-slate-900">
            Architecture stricte à 2 Agents · 5 Étapes (0 FCFA) :
          </span>{' '}
          l’Agent 1 <strong>GREENS IA</strong> vérifie la qualité des données, calcule les indicateurs
          techniques déterministes et génère le dossier JSON en 12 sections. L’Agent 2{' '}
          <strong>Google Gemini</strong> (offre gratuite) apporte une seconde opinion critique.
          L’accord entre agents n’augmente jamais la confiance au-delà des preuves réelles.
        </div>
      </div>

      {/* Formulaire de lancement d'analyse */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div>
            <label htmlFor="ai-asset-select" className="block text-xs font-semibold text-slate-700 mb-2">
              Actif, devise ou série CSV importée
            </label>
            <select
              id="ai-asset-select"
              value={selectedSymbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
            >
              {assets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  [{a.region}] {a.symbol} — {a.name}
                </option>
              ))}
            </select>
            {selectedAsset && (
              <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                Référence : {formatPrice(selectedAsset.price, selectedAsset.currency)}{' '}
                {selectedAsset.isDemo
                  ? '(Démo)'
                  : `(${selectedAsset.freshnessStatus ?? 'EOD'})`}{' '}
                · Intervalle : {selectedAsset.interval ?? '1D'}
              </div>
            )}
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              Horizon d’observation
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {HORIZONS.map((h) => (
                <button
                  key={h.value}
                  type="button"
                  onClick={() => setHorizon(h.value)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg text-left border transition-colors whitespace-nowrap ${
                    horizon === h.value
                      ? 'bg-[#103025] border-[#103025] text-white'
                      : 'bg-[#F7F8F7] border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">Angle d’analyse</span>
            <div className="grid grid-cols-2 gap-1.5">
              {FOCUSES.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setFocus(f.value)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg text-left border transition-colors whitespace-nowrap truncate ${
                    focus === f.value
                      ? 'bg-[#103025] border-[#103025] text-white'
                      : 'bg-[#F7F8F7] border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-100">
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-end">
            <div className="flex-1">
              <label htmlFor="ai-question" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Question analytique complémentaire (optionnelle)
              </label>
              <input
                id="ai-question"
                type="text"
                maxLength={400}
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="Ex. : Le momentum RSI/MACD et le contexte FX confirment-ils la tendance ?"
                className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#103025]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={analyzing || !selectedSymbol}
                onClick={() => void triggerAnalysis('greens_only')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:border-[#103025] disabled:opacity-50 text-slate-900 transition-colors whitespace-nowrap"
              >
                <Cpu className="w-4 h-4 text-[#103025]" />
                Lancer GREENS IA seul (0 appel API)
              </button>

              <button
                type="submit"
                disabled={analyzing || !selectedSymbol}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white transition-colors whitespace-nowrap"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#C9F270]" />
                    Analyse en cours...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#C9F270]" />
                    Lancer GREENS IA + Gemini (si configuré)
                  </>
                )}
              </button>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={bypassCache}
              onChange={(e) => setBypassCache(e.target.checked)}
              className="rounded border-slate-300 text-[#103025] focus:ring-[#103025]"
            />
            <span>Ignorer le cache local (forcer un nouvel appel Gemini si les données sont inchangées)</span>
          </label>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {currentRecord && !analyzing && (
        <div
          className={`rounded-xl border px-5 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            currentRecord.isDemoAnalysis
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="font-medium">
            {currentRecord.isDemoAnalysis
              ? 'ANALYSE INCLUANT DES DONNÉES DÉMO — Au moins une source (cours ou actualités) provient du jeu de démonstration.'
              : 'ANALYSE SUR DONNÉES VÉRIFIÉES — Série réelle / CSV importée et dépêches horodatées.'}
          </div>
          <div className="font-mono text-xs shrink-0">
            Marché :{' '}
            {currentRecord.isDemoPrice
              ? 'Démo'
              : currentRecord.collaborativeReport?.dossierJson.provenance.freshnessStatus ?? 'Réel'}{' '}
            · Actualités : {currentRecord.newsDataMode === 'live' ? 'Flux RSS publics / GNews' : 'Démo'}
          </div>
        </div>
      )}

      {(analyzing || currentRecord?.collaborativeReport) && (
        <MultiAgentBoard
          collaborativeReport={currentRecord?.collaborativeReport}
          loading={analyzing}
          onRunGemini={onRunGeminiOnCurrent}
          runningGemini={runningGemini}
          onReviseWithObjections={onReviseCurrent}
          revising={revising}
          onOpenTradingView={onOpenTradingView}
        />
      )}

      {/* Comparaison croisée synthétique GREENS IA vs Gemini */}
      {currentRecord && !analyzing && (
        <section className="rounded-xl bg-[#103025] text-white p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/15 pb-4">
            <div className="flex items-center gap-3">
              <GitCompare className="w-5 h-5 text-[#C9F270] shrink-0" />
              <div>
                <h3 className="text-base font-semibold text-white">
                  Comparaison croisée GREENS IA vs Google Gemini
                </h3>
                <div className="text-xs text-slate-300">
                  {currentRecord.assetName} ({currentRecord.symbol}) ·{' '}
                  {formatDateTimeFr(currentRecord.createdAt)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-300 block">Convergence (heuristique)</span>
                <span className="text-base font-semibold text-[#C9F270]">
                  {currentRecord.comparison.comparable &&
                  currentRecord.comparison.agreementScore !== null
                    ? `${currentRecord.comparison.agreementScore} / 100`
                    : 'N/D'}
                </span>
              </div>
              <div>
                <span className="text-slate-300 block">Indice de désaccord</span>
                <span className="text-base font-semibold text-amber-300">
                  {currentRecord.comparison.comparable &&
                  currentRecord.comparison.disagreementIndex !== null
                    ? `${currentRecord.comparison.disagreementIndex} / 100`
                    : 'N/D'}
                </span>
              </div>
              <div>
                <span className="text-slate-300 block">Risque combiné</span>
                <span className="text-base font-semibold text-white">
                  {currentRecord.comparison.combinedRiskScore !== null
                    ? `${currentRecord.comparison.combinedRiskScore} / 100`
                    : 'N/D'}
                </span>
              </div>
              <div>
                <span className="text-slate-300 block">Incertitude combinée</span>
                <span className="text-base font-semibold text-rose-300">
                  {currentRecord.comparison.combinedUncertaintyScore !== null
                    ? `${currentRecord.comparison.combinedUncertaintyScore} / 100`
                    : 'N/D'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-sm text-slate-100">
            {currentRecord.comparison.stanceAligned ? (
              <CheckCircle2 className="w-4 h-4 text-[#C9F270] shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <p>{currentRecord.comparison.consensusSummary}</p>
              <p className="text-xs text-slate-300">{currentRecord.comparison.methodologicalNote}</p>
              <p className="text-[11px] text-slate-400">
                Indices internes non calibrés — ne représentent pas un pourcentage de fiabilité ni
                une probabilité de réussite.
              </p>
            </div>
          </div>

          {currentRecord.comparison.disagreements.length > 0 && (
            <div className="overflow-x-auto border border-white/15 rounded-lg bg-black/20">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/15 text-slate-300">
                    <th className="text-left font-medium px-4 py-2.5">Dimension comparée</th>
                    <th className="text-left font-medium px-4 py-2.5">Position GREENS IA</th>
                    <th className="text-left font-medium px-4 py-2.5">Position Gemini</th>
                    <th className="text-right font-medium px-4 py-2.5">Divergence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {currentRecord.comparison.disagreements.map((d, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2.5 font-medium text-white">{d.dimension}</td>
                      <td className="px-4 py-2.5 text-slate-200">{d.greensIaPosition}</td>
                      <td className="px-4 py-2.5 text-slate-200">{d.geminiPosition}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          d.severity === 'Forte'
                            ? 'text-rose-300'
                            : d.severity === 'Modérée'
                              ? 'text-[#C9F270]'
                              : 'text-slate-200'
                        }`}
                      >
                        {d.severity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Import manuel d'avis externes (ChatGPT Free / Claude Free — sans API) */}
      {currentRecord && !analyzing && (
        <ManualExternalReviewPanel
          analysisId={currentRecord.id}
          reviews={currentRecord.manualReviews ?? []}
          onAdd={onAddManualReview}
          onDelete={onDeleteManualReview}
        />
      )}

      {/* Dépêches transmises */}
      {currentRecord && !analyzing && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-[#103025]" />
              <h3 className="text-base font-semibold text-slate-900">
                Dépêches transmises aux agents ({currentRecord.newsSourcesUsed?.length ?? 0})
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Provenance : {currentRecord.newsDataMode === 'live' ? 'Flux RSS publics / GNews' : 'Jeu démo'}
            </span>
          </div>

          {!currentRecord.newsSourcesUsed || currentRecord.newsSourcesUsed.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucune dépêche n’a été fournie pour cette analyse.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {currentRecord.newsSourcesUsed.map((src, idx) => {
                const safe = isSafeExternalUrl(src.url);
                return (
                  <div
                    key={`${src.url}-${idx}`}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-slate-900">{src.title}</div>
                      <div className="text-slate-500">
                        <span className="font-semibold text-slate-700">{src.source}</span> ·{' '}
                        <span className="font-mono">{formatDateTimeFr(src.publishedAt)}</span> ·{' '}
                        <span>{src.isDemo ? 'Démo fictive' : 'Réel'}</span>
                        {src.matchType && (
                          <>
                            {' · '}
                            <span className="font-medium text-[#103025]">
                              {src.matchType === 'asset_specific'
                                ? 'Spécifique actif'
                                : 'Contexte régional'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    {src.isDemo ? (
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        Source fictive (Démo)
                      </span>
                    ) : (
                      safe && (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#103025] font-medium hover:underline shrink-0"
                        >
                          Source <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2 panneaux de synthèse détaillés (GREENS IA + Google Gemini) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ProviderPanel
          title="Agent 1 · GREENS IA"
          subtitle={currentRecord?.greensIa.modelName ?? 'greens-ia-quant-v1 · Local déterministe'}
          result={currentRecord?.greensIa}
          loading={analyzing}
        />
        <ProviderPanel
          title="Agent 2 · Google Gemini (Offre gratuite)"
          subtitle={currentRecord?.gemini.modelName ?? 'Google Gemini · offre gratuite'}
          result={currentRecord?.gemini}
          loading={analyzing}
        />
      </div>

      {/* Graphique risques */}
      {currentRecord && !analyzing && riskChartData.length > 0 && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-semibold text-slate-900">
              Indicateurs de risque et d’incertitude
            </h3>
            <p className="text-xs text-slate-500">
              Décomposition comparée entre GREENS IA et Google Gemini
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
            <div className="space-y-4">
              {(
                currentRecord.greensIa.riskIndicators ??
                currentRecord.gemini.riskIndicators ??
                []
              ).map((ind, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{ind.label}</span>
                    <span className="font-mono tabular-nums text-slate-700 font-semibold">
                      {ind.level} · {ind.score} / 100
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        ind.score >= 70
                          ? 'bg-rose-500'
                          : ind.score >= 45
                            ? 'bg-amber-500'
                            : 'bg-[#103025]'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(4, ind.score))}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500">{ind.rationale}</p>
                </div>
              ))}
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={riskChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="dimension"
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#103025',
                      borderColor: '#103025',
                      borderRadius: '0.5rem',
                      color: '#ffffff',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="greensIa" name="GREENS IA" fill="#103025" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="gemini" name="Gemini" fill="#84cc16" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      {/* Suivi historique & Qualité des scénarios */}
      {currentRecord && !analyzing && currentRecord.forecastEvaluation && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#103025]" />
              <h3 className="text-base font-semibold text-slate-900">
                Suivi historique & Qualité des scénarios (ex-post)
              </h3>
            </div>
            <span className="text-xs font-mono font-semibold text-[#103025]">
              Statut : {currentRecord.forecastEvaluation.evaluationStatus}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Cours de référence (T0)</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                {formatPrice(
                  currentRecord.forecastEvaluation.baselinePrice,
                  currentRecord.forecastEvaluation.baselineCurrency
                )}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Échéance d’évaluation</div>
              <div className="mt-1 font-mono text-slate-900">
                {formatDateFr(currentRecord.forecastEvaluation.horizonTargetDate)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Cours observé ex-post</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                {currentRecord.forecastEvaluation.observedPrice !== undefined
                  ? formatPrice(
                      currentRecord.forecastEvaluation.observedPrice,
                      currentRecord.forecastEvaluation.baselineCurrency
                    )
                  : 'Non enregistré'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Variation constatée</div>
              <div
                className={`mt-1 font-mono tabular-nums font-semibold ${
                  (currentRecord.forecastEvaluation.observedReturnPercent ?? 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-600'
                }`}
              >
                {currentRecord.forecastEvaluation.observedReturnPercent !== undefined
                  ? formatPercent(currentRecord.forecastEvaluation.observedReturnPercent)
                  : 'En attente'}
              </div>
            </div>
          </div>

          {currentRecord.forecastEvaluation.scenarioQuality && (
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Évaluation qualitative du scénario
                  {currentRecord.forecastEvaluation.scenarioQuality.interval
                    ? ` · ${currentRecord.forecastEvaluation.scenarioQuality.interval}`
                    : currentRecord.interval
                      ? ` · ${currentRecord.interval}`
                      : ''}
                </span>
                <span className="font-mono font-semibold text-[#103025]">
                  Pertinence :{' '}
                  {currentRecord.forecastEvaluation.scenarioQuality.scenarioRelevance ?? 'En attente'}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-600">
                {currentRecord.forecastEvaluation.scenarioQuality.indicatorCoherenceRating && (
                  <span>
                    Cohérence indicateurs :{' '}
                    <strong className="text-slate-900">
                      {currentRecord.forecastEvaluation.scenarioQuality.indicatorCoherenceRating}
                    </strong>
                  </span>
                )}
                {currentRecord.forecastEvaluation.scenarioQuality.dataQualityRating && (
                  <span>
                    Qualité des données :{' '}
                    <strong className="text-slate-900">
                      {currentRecord.forecastEvaluation.scenarioQuality.dataQualityRating}
                    </strong>
                  </span>
                )}
              </div>
              <div className="text-slate-700">
                <span className="font-semibold">Hypothèse :</span>{' '}
                {currentRecord.forecastEvaluation.scenarioQuality.hypothesis}
              </div>
              {currentRecord.forecastEvaluation.scenarioQuality.observedOutcome && (
                <div className="text-slate-700">
                  <span className="font-semibold">Résultat observé :</span>{' '}
                  {currentRecord.forecastEvaluation.scenarioQuality.observedOutcome}
                </div>
              )}
              {currentRecord.forecastEvaluation.scenarioQuality.indicatorConsistencyNote && (
                <div className="text-slate-600">
                  <span className="font-semibold">Cohérence technique :</span>{' '}
                  {currentRecord.forecastEvaluation.scenarioQuality.indicatorConsistencyNote}
                </div>
              )}
              {currentRecord.forecastEvaluation.scenarioQuality.dataQualityNote && (
                <div className="text-slate-600">
                  <span className="font-semibold">Qualité des données :</span>{' '}
                  {currentRecord.forecastEvaluation.scenarioQuality.dataQualityNote}
                </div>
              )}
              {currentRecord.forecastEvaluation.scenarioQuality.analysisErrors &&
                currentRecord.forecastEvaluation.scenarioQuality.analysisErrors.length > 0 && (
                  <div className="text-rose-700">
                    <span className="font-semibold">Erreurs d’analyse identifiées :</span>{' '}
                    {currentRecord.forecastEvaluation.scenarioQuality.analysisErrors.join(' · ')}
                  </div>
                )}
              <p className="text-[11px] text-slate-500 pt-1">
                Une analyse reste une hypothèse datée, jamais une certitude.
              </p>
            </div>
          )}

          {currentRecord.forecastEvaluation.evaluationNote && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5">
              {currentRecord.forecastEvaluation.evaluationNote}
            </p>
          )}

          {onEvaluateForecast && (() => {
            const evalStatus = currentRecord.forecastEvaluation.evaluationStatus;
            const targetTimeMs = Date.parse(currentRecord.forecastEvaluation.horizonTargetDate);
            const horizonPending = Number.isFinite(targetTimeMs) && Date.now() < targetTimeMs;
            const finalized = evalStatus === 'Évalué';

            if (finalized) {
              return (
                <div className="pt-3 border-t border-slate-100 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                  Évaluation ex-post finalisée et verrouillée (
                  {currentRecord.forecastEvaluation.evaluationSource === 'live_market_verified'
                    ? 'vérifiée par flux de marché réel / importé'
                    : 'note enregistrée'}
                  ).
                </div>
              );
            }

            if (horizonPending) {
              return (
                <div className="pt-3 border-t border-slate-100 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                  Évaluation verrouillée avant échéance (
                  {formatDateFr(currentRecord.forecastEvaluation.horizonTargetDate)}). Une analyse ne
                  peut pas être finalisée avant l’expiration de son horizon.
                </div>
              );
            }

            return (
              <form
                onSubmit={handleEvaluateSubmit}
                className="pt-3 border-t border-slate-100 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                  {currentRecord.isDemoPrice ? (
                    <div>
                      <label
                        htmlFor="eval-observed-price"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Cours observé démo ({currentRecord.currency})
                      </label>
                      <input
                        id="eval-observed-price"
                        type="number"
                        step="any"
                        min="0.0001"
                        value={observedPriceInput}
                        onChange={(e) => setObservedPriceInput(e.target.value)}
                        placeholder={String(currentRecord.referencePrice)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                      />
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 bg-[#F7F8F7] border border-slate-200 rounded-lg px-3 py-2">
                      Cours réel vérifié automatiquement auprès du flux actif.
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="eval-relevance"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Pertinence du scénario
                    </label>
                    <select
                      id="eval-relevance"
                      value={scenarioRelevanceInput}
                      onChange={(e) =>
                        setScenarioRelevanceInput(
                          e.target.value as 'Pertinent' | 'Partiel' | 'Invalidé' | 'En attente'
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    >
                      <option value="Pertinent">Pertinent</option>
                      <option value="Partiel">Partiel</option>
                      <option value="Invalidé">Invalidé</option>
                      <option value="En attente">En attente</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="eval-indicator-coherence"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Cohérence des indicateurs
                    </label>
                    <select
                      id="eval-indicator-coherence"
                      value={indicatorCoherenceInput}
                      onChange={(e) =>
                        setIndicatorCoherenceInput(
                          e.target.value as '' | 'Cohérent' | 'Partiel' | 'Incohérent'
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    >
                      <option value="">Non renseigné</option>
                      <option value="Cohérent">Cohérent</option>
                      <option value="Partiel">Partiel</option>
                      <option value="Incohérent">Incohérent</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="eval-data-quality"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Qualité des données
                    </label>
                    <select
                      id="eval-data-quality"
                      value={dataQualityInput}
                      onChange={(e) =>
                        setDataQualityInput(
                          e.target.value as '' | 'Élevée' | 'Modérée' | 'Faible'
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    >
                      <option value="">Non renseigné</option>
                      <option value="Élevée">Élevée</option>
                      <option value="Modérée">Modérée</option>
                      <option value="Faible">Faible</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="eval-note"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Note d’observation
                    </label>
                    <input
                      id="eval-note"
                      type="text"
                      maxLength={300}
                      value={evaluationNoteInput}
                      onChange={(e) => setEvaluationNoteInput(e.target.value)}
                      placeholder="Ex. : Clôture réelle à l’échéance..."
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="eval-outcome"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Résultat observé (optionnel)
                    </label>
                    <input
                      id="eval-outcome"
                      type="text"
                      maxLength={500}
                      value={observedOutcomeInput}
                      onChange={(e) => setObservedOutcomeInput(e.target.value)}
                      placeholder="Ex. : Maintien au-dessus du support avec volume modéré..."
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="eval-errors"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Erreurs d’analyse identifiées (1 par ligne, optionnel)
                    </label>
                    <input
                      id="eval-errors"
                      type="text"
                      value={analysisErrorsInput}
                      onChange={(e) => setAnalysisErrorsInput(e.target.value)}
                      placeholder="Ex. : Sous-estimation de la volatilité FX..."
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={evaluating}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white"
                  >
                    {evaluating
                      ? 'Vérification...'
                      : currentRecord.isDemoPrice
                        ? 'Consigner note Démo'
                        : 'Vérifier sur flux réel'}
                  </button>
                </div>
              </form>
            );
          })()}
          {evalMessage && <div className="text-xs text-slate-600">{evalMessage}</div>}
        </section>
      )}
    </div>
  );
}
