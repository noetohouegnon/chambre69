import { useMemo, useState } from 'react';
import { Eye, History, Search, Sparkles, Trash2 } from 'lucide-react';
import type { HistoricalAnalysisRecord, HistoricalQualitySummary } from '../shared/types.ts';
import { formatDateTimeFr, formatPercent, formatPrice } from '../client/formatters.ts';

interface HistoryViewProps {
  records: HistoricalAnalysisRecord[];
  qualitySummary?: HistoricalQualitySummary | null;
  loading: boolean;
  onSelectRecord: (record: HistoricalAnalysisRecord) => void;
  onDeleteRecord: (id: string) => Promise<void>;
  onGoToAnalyze: () => void;
}

export function HistoryView({
  records,
  qualitySummary,
  loading,
  onSelectRecord,
  onDeleteRecord,
  onGoToAnalyze,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.symbol.toLowerCase().includes(q) ||
        r.assetName.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q)
    );
  }, [records, search]);

  if (loading && records.length === 0) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-xl bg-white border border-slate-200 animate-pulse" />
        ))}
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="rounded-xl bg-white border border-slate-200/90 p-10 text-center space-y-4">
        <History className="w-8 h-8 text-slate-400 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900">
            Aucune analyse enregistrée pour le moment
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Chaque analyse collaborative exécutée entre GREENS IA et Google Gemini est archivée ici
            avec son dossier JSON, sa confrontation et son suivi de pertinence ex-post.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToAnalyze}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#103025] hover:bg-[#164233] text-white"
        >
          <Sparkles className="w-4 h-4 text-[#C9F270]" />
          Lancer une première analyse
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {qualitySummary && (
        <section className="rounded-xl bg-white border border-slate-200/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Suivi qualité & performance historique des hypothèses (hors Démo)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{qualitySummary.methodologicalNote}</p>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              Total : {qualitySummary.totalAnalyses} ({qualitySummary.realOrImportedCount} réelles /
              importées · {qualitySummary.demoCount} Démo exclues)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Évaluées / En attente</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {qualitySummary.evaluatedRealCount} / {qualitySummary.pendingRealCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {qualitySummary.withGeminiSecondOpinionCount} avec Gemini ·{' '}
                {qualitySummary.autonomousGreensOnlyCount} autonome
              </div>
            </div>

            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Pertinence des scénarios</div>
              <div className="mt-1 font-mono tabular-nums text-xs text-slate-900 space-y-0.5">
                <div>Pertinent : {qualitySummary.relevanceCounts.Pertinent}</div>
                <div>Partiel : {qualitySummary.relevanceCounts.Partiel}</div>
                <div>
                  Invalidé : {qualitySummary.relevanceCounts.Invalidé} · Attente :{' '}
                  {qualitySummary.relevanceCounts['En attente']}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Cohérence & Qualité données</div>
              <div className="mt-1 font-mono tabular-nums text-[11px] text-slate-800 space-y-0.5">
                <div>
                  Indic. : {qualitySummary.indicatorCoherenceCounts.Cohérent} coh. ·{' '}
                  {qualitySummary.indicatorCoherenceCounts.Partiel} part. ·{' '}
                  {qualitySummary.indicatorCoherenceCounts.Incohérent} incoh.
                </div>
                <div>
                  Données : {qualitySummary.dataQualityCounts.Élevée} él. ·{' '}
                  {qualitySummary.dataQualityCounts.Modérée} mod. ·{' '}
                  {qualitySummary.dataQualityCounts.Faible} fai.
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-[#F7F8F7] border border-slate-200/80 p-3">
              <div className="text-slate-500">Rendement moyen observé</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-slate-900">
                {qualitySummary.evaluatedRealCount > 0 &&
                qualitySummary.averageObservedReturnPercent !== null
                  ? formatPercent(qualitySummary.averageObservedReturnPercent)
                  : 'N/D'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {qualitySummary.revisedConfrontationsCount} révision(s) ·{' '}
                {qualitySummary.totalAnalysisErrorsLogged} erreur(s) consignée(s)
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-sm text-slate-600">
          Suivi chronologique des analyses GREENS IA + Gemini ({records.length} archivées)
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un symbole ou région..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white border border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#103025]"
          />
        </div>
      </div>

      <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                <th className="text-left font-medium px-5 py-3">Date & Sources</th>
                <th className="text-left font-medium px-4 py-3">Actif</th>
                <th className="text-left font-medium px-4 py-3">GREENS IA</th>
                <th className="text-left font-medium px-4 py-3">Google Gemini</th>
                <th className="text-right font-medium px-4 py-3">Désaccord</th>
                <th className="text-left font-medium px-4 py-3">Suivi & Qualité</th>
                <th className="text-right font-medium px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((rec) => {
                const collab = rec.collaborativeReport;
                const relevance = rec.forecastEvaluation?.scenarioQuality?.scenarioRelevance;
                const interval =
                  rec.interval ?? collab?.dossierJson.asset_identity.interval ?? '1D';
                const agreementsCount = collab?.confrontation.agreements.length ?? 0;
                const disagreementsCount = collab?.confrontation.disagreements.length ?? 0;
                const rejectedCount = collab?.confrontation.rejectedFromGemini.length ?? 0;
                const wasRevised = Boolean(collab?.confrontation.revisionRound?.executed);
                return (
                  <tr key={rec.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-500">
                        {formatDateTimeFr(rec.createdAt)}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                        {rec.isDemoAnalysis ? 'Inclut Démo' : 'Données vérifiées'} · Actu:{' '}
                        {rec.newsDataMode === 'live' ? 'Réel' : 'Démo'}
                        {collab?.fromCache ? ' · Cache local' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">{rec.assetName}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {rec.symbol} · {interval} · {rec.region} ·{' '}
                        {formatPrice(rec.referencePrice, rec.currency)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs space-y-0.5">
                      {rec.greensIa?.status === 'success' ? (
                        <div className="text-slate-900 font-medium">
                          {rec.greensIa.stance} · indice {rec.greensIa.confidenceScore ?? 0}/100
                        </div>
                      ) : (
                        <div className="text-amber-700">
                          {rec.greensIa?.errorCode ?? 'Bloqué'}
                        </div>
                      )}
                      {collab && (
                        <div className="text-[11px] font-mono text-[#103025]">
                          {agreementsCount} accord(s) · {disagreementsCount} désaccord(s) ·{' '}
                          {rejectedCount} rejet(s)
                          {wasRevised ? ' · Révisé' : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs space-y-0.5">
                      {rec.gemini?.status === 'success' ? (
                        <div className="text-slate-900 font-medium">
                          {rec.gemini.stance} · indice {rec.gemini.confidenceScore ?? 0}/100
                        </div>
                      ) : (
                        <div className="text-amber-800">
                          Sans seconde opinion (
                          {rec.gemini?.status === 'timeout'
                            ? 'Délai dépassé'
                            : collab?.analysisMode === 'greens_only'
                              ? 'Mode autonome'
                              : rec.gemini?.errorCode ?? 'Indisponible'}
                          )
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs font-semibold text-[#103025]">
                      {rec.comparison.comparable && rec.comparison.disagreementIndex !== null
                        ? `${rec.comparison.disagreementIndex} / 100`
                        : 'N/D'}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-mono text-slate-600 whitespace-nowrap">
                      <div>{rec.forecastEvaluation?.evaluationStatus ?? 'En attente'}</div>
                      {relevance && relevance !== 'En attente' && (
                        <div className="text-[11px] text-[#103025]">Qualité : {relevance}</div>
                      )}
                      {rec.forecastEvaluation?.observedReturnPercent !== undefined && (
                        <div
                          className={
                            rec.forecastEvaluation.observedReturnPercent >= 0
                              ? 'text-emerald-700 font-semibold'
                              : 'text-rose-600 font-semibold'
                          }
                        >
                          {formatPercent(rec.forecastEvaluation.observedReturnPercent)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onSelectRecord(rec)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#103025] hover:underline"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ouvrir
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec.id)}
                          aria-label="Supprimer l'analyse"
                          className="text-slate-400 hover:text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
