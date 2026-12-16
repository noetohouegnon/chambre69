import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Compass } from 'lucide-react';
import type { HistoricalAnalysisRecord, MarketAsset } from '../shared/types.ts';

interface TradingViewTestGuideProps {
  selectedSymbol: string;
  selectedAsset?: MarketAsset;
  currentRecord: HistoricalAnalysisRecord | null;
  comparisonsCountForSymbol: number;
  disabled?: boolean;
  onOpenTradingView?: () => void;
  onOpenHistory?: () => void;
  onRunGreensOnly?: () => void;
  onRunGeminiStep?: () => void;
}

interface GuideStep {
  number: number;
  title: string;
  detail: string;
  done: boolean;
  onClick?: () => void;
}

export function TradingViewTestGuide({
  selectedSymbol,
  selectedAsset,
  currentRecord,
  comparisonsCountForSymbol,
  disabled,
  onOpenTradingView,
  onOpenHistory,
  onRunGreensOnly,
  onRunGeminiStep,
}: TradingViewTestGuideProps) {
  const [expanded, setExpanded] = useState(true);

  const hasAsset = Boolean(selectedSymbol && selectedAsset);
  const intervalLabel = selectedAsset?.interval ?? '1D';
  const isRealOrImported = Boolean(
    selectedAsset &&
      !selectedAsset.isDemo &&
      selectedAsset.freshnessStatus !== 'UNAVAILABLE' &&
      selectedAsset.freshnessStatus !== 'DEMO'
  );
  const recordMatchesSymbol = Boolean(
    currentRecord &&
      selectedSymbol &&
      currentRecord.symbol.toUpperCase() === selectedSymbol.toUpperCase()
  );
  const collab = recordMatchesSymbol ? currentRecord?.collaborativeReport : undefined;
  const hasGreens = Boolean(recordMatchesSymbol && currentRecord?.greensIa.status === 'success');
  const hasGemini = Boolean(recordMatchesSymbol && currentRecord?.gemini.status === 'success');
  const hasConfrontation = Boolean(collab && collab.confrontation.step3Executed);
  const objectionsCount =
    (collab?.confrontation.objectionsForGemini?.length ?? 0) +
    (collab?.confrontation.requestedVerifications?.length ?? 0);
  const revised = Boolean(collab?.confrontation.revisionRound?.executed);
  const hasComparison = comparisonsCountForSymbol > 0;
  const hasSaved = Boolean(recordMatchesSymbol && currentRecord?.id);

  const focusConfrontation = () => {
    const el = document.getElementById('confrontation-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const steps: GuideStep[] = [
    {
      number: 1,
      title: 'Choisir un actif',
      detail: hasAsset ? selectedAsset!.symbol : 'À sélectionner',
      done: hasAsset,
      onClick: () => document.getElementById('ai-asset-select')?.focus(),
    },
    {
      number: 2,
      title: 'Choisir l’intervalle',
      detail: hasAsset ? intervalLabel : 'Ex. 1D',
      done: hasAsset && Boolean(intervalLabel),
      onClick: onOpenTradingView,
    },
    {
      number: 3,
      title: 'Données réelles ou CSV',
      detail: isRealOrImported
        ? selectedAsset?.freshnessStatus === 'IMPORTED'
          ? 'CSV importé'
          : 'Flux réel / BCE'
        : 'Importer CSV',
      done: isRealOrImported,
      onClick: onOpenTradingView,
    },
    {
      number: 4,
      title: 'Analyse GREENS IA',
      detail: hasGreens ? 'Calculée (0 appel)' : 'Lancer seul',
      done: hasGreens,
      onClick: onRunGreensOnly,
    },
    {
      number: 5,
      title: 'Analyse Gemini',
      detail: hasGemini ? 'Seconde opinion OK' : hasGreens ? 'Compléter' : 'En attente',
      done: hasGemini,
      onClick: onRunGeminiStep,
    },
    {
      number: 6,
      title: 'Confrontation',
      detail: revised
        ? 'Révisée'
        : hasConfrontation
          ? objectionsCount > 0
            ? `${objectionsCount} objection(s)`
            : 'Vérifiée'
          : 'Étapes 3–4',
      done: hasConfrontation && hasGemini,
      onClick: hasConfrontation ? focusConfrontation : undefined,
    },
    {
      number: 7,
      title: 'Greens vs TradingView',
      detail: hasComparison ? `${comparisonsCountForSymbol} relevé(s)` : 'Ouvrir',
      done: hasComparison,
      onClick: onOpenTradingView,
    },
    {
      number: 8,
      title: 'Enregistrer le test',
      detail: hasSaved ? 'Archivé en historique' : 'Automatique',
      done: hasSaved,
      onClick: onOpenHistory,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <section className="rounded-xl bg-white border border-slate-200/90 px-5 py-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-left text-xs font-semibold text-slate-900"
        >
          <Compass className="w-4 h-4 text-[#103025] shrink-0" />
          <span>Parcours guidé de test parallèle · Greens vs TradingView</span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>
        <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500">
          <span>
            Progression :{' '}
            <strong className="text-[#103025]">
              {completedCount} / {steps.length}
            </strong>
          </span>
          {onOpenTradingView && (
            <button
              type="button"
              onClick={onOpenTradingView}
              className="font-sans font-semibold text-[#103025] hover:underline whitespace-nowrap"
            >
              Greens vs TradingView →
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <ol className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-1">
          {steps.map((step) => {
            const clickable = Boolean(step.onClick) && !disabled;
            return (
              <li key={step.number}>
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={step.onClick}
                  className={`w-full h-full text-left rounded-lg border px-2.5 py-2 transition-colors flex flex-col justify-between gap-1 ${
                    step.done
                      ? 'border-emerald-200 bg-emerald-50/50 text-slate-900'
                      : 'border-slate-200/80 bg-[#F7F8F7] text-slate-700'
                  } ${clickable ? 'hover:border-[#103025] cursor-pointer' : 'cursor-default opacity-80'}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-mono font-semibold text-slate-500">
                      0{step.number}
                    </span>
                    {step.done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                  </div>
                  <div className="text-[11px] font-semibold leading-tight text-slate-900">
                    {step.title}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">{step.detail}</div>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
