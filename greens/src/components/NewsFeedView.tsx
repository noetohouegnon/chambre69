import { useMemo, useState } from 'react';
import { ExternalLink, FileText, RefreshCw, Search, Sparkles } from 'lucide-react';
import type {
  MarketRegion,
  NewsCategory,
  NewsFeedPayload,
  NewsImportanceLevel,
} from '../shared/types.ts';
import { formatDateTimeFr, isSafeExternalUrl } from '../client/formatters.ts';

interface NewsFeedViewProps {
  data: NewsFeedPayload | null;
  loading: boolean;
  error: string | null;
  regionFilter: MarketRegion | 'ALL';
  onRegionChange: (region: MarketRegion | 'ALL') => void;
  onRetry: () => void;
  onAnalyzeAsset: (symbol: string) => void;
  onOpenSheet?: (symbol: string) => void;
}

const REGION_OPTIONS: Array<{ value: MarketRegion | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Toutes les zones' },
  { value: 'GLOBAL', label: 'Monde' },
  { value: 'BRVM', label: 'BRVM' },
  { value: 'NGX', label: 'NGX' },
  { value: 'JSE', label: 'JSE' },
];

export const NEWS_CATEGORY_LABELS: Record<NewsCategory, string> = {
  global_markets: 'Marchés mondiaux',
  african_markets: 'Marchés africains',
  company_news: 'Vie des entreprises',
  earnings_results: 'Résultats & bénéfices',
  periodic_reports: 'Rapports périodiques',
  dividends: 'Dividendes',
  mergers_acquisitions: 'Fusions & acquisitions',
  leadership_changes: 'Gouvernance & direction',
  capital_raises: 'Levées de capitaux',
  profit_warnings: 'Avertissements résultats',
  regulatory_decisions: 'Régulation & autorités',
  central_banks: 'Banques centrales',
  inflation_rates: 'Inflation & taux',
  economic_calendar: 'Calendrier économique',
  earnings_calendar: 'Calendrier résultats',
  valuation_events: 'Valorisation & notes',
};

const IMPORTANCE_OPTIONS: Array<{ value: NewsImportanceLevel | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Toute importance' },
  { value: 'Critique', label: 'Critique' },
  { value: 'Élevée', label: 'Élevée' },
  { value: 'Modérée', label: 'Modérée' },
  { value: 'Faible', label: 'Faible' },
];

function importanceClass(level?: NewsImportanceLevel): string {
  switch (level) {
    case 'Critique':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'Élevée':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'Modérée':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    default:
      return 'bg-white text-slate-500 border-slate-200';
  }
}

export function NewsFeedView({
  data,
  loading,
  error,
  regionFilter,
  onRegionChange,
  onRetry,
  onAnalyzeAsset,
  onOpenSheet,
}: NewsFeedViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<NewsCategory | 'ALL'>('ALL');
  const [importanceFilter, setImportanceFilter] = useState<NewsImportanceLevel | 'ALL'>('ALL');
  const [countryFilter, setCountryFilter] = useState('');

  const filteredArticles = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const c = countryFilter.trim().toLowerCase();
    return data.articles.filter((a) => {
      if (
        categoryFilter !== 'ALL' &&
        a.category !== categoryFilter &&
        !(a.categories ?? []).includes(categoryFilter)
      ) {
        return false;
      }
      if (importanceFilter !== 'ALL' && a.importance !== importanceFilter) {
        return false;
      }
      if (c && !(a.country ?? '').toLowerCase().includes(c)) {
        return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q) ||
        (a.companyName ?? '').toLowerCase().includes(q) ||
        a.relatedSymbols.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [data, query, categoryFilter, importanceFilter, countryFilter]);

  const sourceStats = useMemo(() => {
    const list = data?.sourcesStatus ?? [];
    return {
      total: list.length,
      ok: list.filter((s) => s.status === 'ok' || s.status === 'cached').length,
      error: list.filter((s) => s.status === 'error').length,
      list,
    };
  }, [data]);

  return (
    <div className="space-y-5">
      {/* Barre de filtres */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90">
            {REGION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onRegionChange(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  regionFilter === opt.value
                    ? 'bg-[#103025] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Titre, entreprise, symbole, source…"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white border border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#103025]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as NewsCategory | 'ALL')}
            className="px-3 py-2 text-xs rounded-xl bg-white border border-slate-200/90 text-slate-800 focus:outline-none focus:border-[#103025]"
          >
            <option value="ALL">Toutes les catégories (16)</option>
            {(Object.entries(NEWS_CATEGORY_LABELS) as Array<[NewsCategory, string]>).map(
              ([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              )
            )}
          </select>

          <select
            value={importanceFilter}
            onChange={(e) => setImportanceFilter(e.target.value as NewsImportanceLevel | 'ALL')}
            className="px-3 py-2 text-xs rounded-xl bg-white border border-slate-200/90 text-slate-800 focus:outline-none focus:border-[#103025]"
          >
            {IMPORTANCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            placeholder="Filtrer par pays / zone (ex. France, Nigeria)…"
            className="px-3 py-2 text-xs rounded-xl bg-white border border-slate-200/90 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#103025]"
          />
        </div>
      </div>

      {/* Bandeau fournisseur & état des sources RSS */}
      {data && (
        <div className="space-y-2">
          <div className="px-4 py-3 rounded-xl bg-white border border-slate-200/90 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <div>
                <span className="font-semibold text-[#103025]">
                  {data.isDemo
                    ? 'FLUX ACTUALITÉS DÉMO (FICTIF)'
                    : `${data.providerName.toUpperCase()}`}
                </span>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-slate-500">{data.notice}</span>
              </div>
              {sourceStats.total > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                  <span className="text-emerald-700 font-semibold">
                    {sourceStats.ok}/{sourceStats.total} flux actifs
                  </span>
                  {sourceStats.error > 0 && (
                    <span className="text-amber-700">· {sourceStats.error} en erreur</span>
                  )}
                  <span className="text-slate-300">|</span>
                  {sourceStats.list.map((s) => (
                    <span
                      key={s.id}
                      className={`px-1.5 py-0.5 rounded border ${
                        s.status === 'error'
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-[#F7F8F7] text-slate-700'
                      }`}
                      title={s.error ?? `${s.articlesCount} articles`}
                    >
                      {s.name} ({s.articlesCount})
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="font-mono text-slate-500 text-right shrink-0">
              <div>{filteredArticles.length} dépêches</div>
              <div className="text-[11px]">
                Récupéré : {formatDateTimeFr(data.fetchedAt ?? data.generatedAt)}
              </div>
            </div>
          </div>
          {data.isStale && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <span className="font-semibold">Cache actualités dégradé :</span>{' '}
              {data.staleReason ?? 'Erreur temporaire sur certains flux ; le cache récent est affiché.'}
            </div>
          )}
        </div>
      )}

      {loading && !data && (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-3">
          <h3 className="text-base font-semibold text-rose-900">
            Erreur de chargement du fil d’actualités
          </h3>
          <p className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#103025] hover:bg-[#164233] text-white"
          >
            <RefreshCw className="w-4 h-4" />
            Réessayer
          </button>
        </div>
      )}

      {!loading && !error && filteredArticles.length === 0 && (
        <div className="rounded-xl bg-white border border-slate-200/90 p-8 text-center space-y-3">
          <p className="text-sm text-slate-600">
            Aucune actualité ne correspond à vos critères actuels.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategoryFilter('ALL');
              setImportanceFilter('ALL');
              setCountryFilter('');
              onRegionChange('ALL');
            }}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#103025] text-white"
          >
            Réinitialiser les filtres
          </button>
        </div>
      )}

      <div className="divide-y divide-slate-100 rounded-xl bg-white border border-slate-200/90">
        {filteredArticles.map((article) => {
          const safeUrl = isSafeExternalUrl(article.url);
          const primarySym = article.primarySymbol ?? article.relatedSymbols[0] ?? null;
          return (
            <article key={article.id} className="p-5 sm:p-6 space-y-3 hover:bg-slate-50/70 transition-colors">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-900">{article.source}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={article.publishedAt ?? undefined} className="font-mono tabular-nums">
                  {formatDateTimeFr(article.publishedAt)}
                </time>
                {article.category && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="px-2 py-0.5 rounded bg-[#F7F8F7] border border-slate-200 text-[11px] text-slate-700">
                      {NEWS_CATEGORY_LABELS[article.category] ?? article.category}
                    </span>
                  </>
                )}
                {article.importance && (
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium ${importanceClass(
                      article.importance
                    )}`}
                  >
                    {article.importance}
                  </span>
                )}
                {article.country && (
                  <span className="text-[11px] text-slate-600">{article.country}</span>
                )}
                {article.companyName && (
                  <span className="text-[11px] font-medium text-[#103025]">
                    {article.companyName}
                  </span>
                )}
                {article.isDemo && (
                  <span className="text-amber-700 font-medium">Fictif (Démo)</span>
                )}
              </div>

              <h3 className="text-base font-semibold text-slate-900 leading-snug">
                {article.title}
              </h3>

              <p className="text-sm text-slate-600 leading-relaxed max-w-4xl">
                {article.summary}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {primarySym && onOpenSheet && (
                    <button
                      type="button"
                      onClick={() => onOpenSheet(primarySym)}
                      className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#103025] font-medium underline underline-offset-4"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Fiche {primarySym}
                    </button>
                  )}
                  {article.relatedSymbols.slice(0, 3).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onAnalyzeAsset(sym)}
                      className="inline-flex items-center gap-1.5 text-[#103025] hover:underline font-mono font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Analyser {sym}
                    </button>
                  ))}
                  {article.fetchedAt && !article.isDemo && (
                    <span className="text-[11px] font-mono text-slate-400">
                      Collecté {formatDateTimeFr(article.fetchedAt)}
                    </span>
                  )}
                </div>

                {article.isDemo ? (
                  <span className="text-[11px] font-mono text-slate-400">
                    Source pédagogique fictive (Greens Démo)
                  </span>
                ) : (
                  safeUrl && (
                    <a
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 underline underline-offset-4"
                    >
                      Consulter la source
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
