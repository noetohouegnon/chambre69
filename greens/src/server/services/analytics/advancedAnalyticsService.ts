import crypto from 'crypto';
import type {
  BacktestRequest,
  BacktestResult,
  BacktestStrategyId,
  BacktestTrade,
  CurrencyAnalysisRow,
  FinancialCalendarEvent,
  MarketAsset,
  NewsArticle,
  NewsCategory,
  PortfolioAnalyticsReport,
  PricePoint,
  SectorAnalysisRow,
  TrackedInstrumentEntry,
  VirtualPortfolioState,
} from '../../../shared/types.ts';
import { US_EQUITY_CIK_MAP } from '../../providers/market/fundamentalAndMacroService.ts';
import {
  computeSeriesCorrelation,
  computeTechnicalIndicatorsForAsset,
} from '../ai/technicalIndicators.ts';
import { buildRiskReturnComparisonTable } from '../market/riskReturnEngine.ts';

function r2(v: number): number {
  return Number(v.toFixed(2));
}

function r4(v: number): number {
  return Number(v.toFixed(4));
}

const CANONICAL_SECTORS = [
  'Technologie',
  'Finance',
  'Énergie',
  'Santé',
  'Industrie',
  'Consommation',
  'Télécommunications',
  'Matières premières',
] as const;

const SYMBOL_SECTOR_FALLBACK: Record<string, string> = {
  ...Object.fromEntries(Object.entries(US_EQUITY_CIK_MAP).map(([k, v]) => [k, v.sector])),
  'SNTS.BRVM': 'Télécommunications',
  'ONTBF.BRVM': 'Télécommunications',
  'MTNN.NGX': 'Télécommunications',
  'MTNGH.GH': 'Télécommunications',
  'IAM.CS': 'Télécommunications',
  'SCOM.NR': 'Télécommunications',
  'ETIT.BRVM': 'Finance',
  'SGBC.BRVM': 'Finance',
  'ZENITHBANK.NGX': 'Finance',
  'GTCO.NGX': 'Finance',
  'DANGCEM.NGX': 'Industrie',
  'ASML.AS': 'Technologie',
  'SAP.DE': 'Technologie',
  'SHOP.TO': 'Technologie',
  '0700.HK': 'Technologie',
  '005930.KS': 'Technologie',
  'NPN.JSE': 'Technologie',
  'NESN.SW': 'Consommation',
  '600519.SS': 'Consommation',
  'ENI.MI': 'Énergie',
  'RELIANCE.NS': 'Énergie',
  'BHP.AX': 'Matières premières',
  '300750.SZ': 'Industrie',
};

export function inferAssetSector(symbol: string, explicitSector?: string): string {
  if (explicitSector) {
    const low = explicitSector.toLowerCase();
    for (const s of CANONICAL_SECTORS) {
      if (low.includes(s.toLowerCase().slice(0, 5))) return s;
    }
    if (low.includes('banq') || low.includes('assur')) return 'Finance';
    if (low.includes('télé') || low.includes('tele')) return 'Télécommunications';
    if (low.includes('mine') || low.includes('or ') || low.includes('pétrol')) return 'Matières premières';
    if (low.includes('devise') || low.includes('fx')) return 'Devises / FX';
    if (low.includes('indice') || low.includes('etf')) return 'Indices / ETF';
  }
  const sym = symbol.toUpperCase();
  if (SYMBOL_SECTOR_FALLBACK[sym]) return SYMBOL_SECTOR_FALLBACK[sym];
  if (/^(EUR|USD|GBP|AUD)[A-Z]{3}$/.test(sym)) return 'Devises / FX';
  return 'Non classifié';
}

const CALENDAR_CATEGORY_MAP: Partial<Record<NewsCategory, FinancialCalendarEvent['eventType']>> = {
  earnings_results: 'earnings',
  earnings_calendar: 'earnings',
  central_banks: 'central_bank',
  economic_calendar: 'economic',
  inflation_rates: 'economic',
  dividends: 'dividend',
  mergers_acquisitions: 'corporate',
  capital_raises: 'corporate',
};

/**
 * Calendrier financier basé uniquement sur les dépêches RSS datées réelles et les saisies manuelles.
 * Aucune date future n'est jamais inventée.
 */
export function buildFinancialCalendar(
  articles: NewsArticle[],
  manualEvents: FinancialCalendarEvent[] = []
): FinancialCalendarEvent[] {
  const events: FinancialCalendarEvent[] = [...manualEvents];
  const seenTitles = new Set(manualEvents.map((e) => `${e.date}:${e.title.toLowerCase()}`));

  for (const art of articles) {
    if (art.isDemo || !art.publishedAt) continue;
    const mappedType = art.category ? CALENDAR_CATEGORY_MAP[art.category] : undefined;
    if (!mappedType) continue;
    const parsedMs = Date.parse(art.publishedAt);
    if (!Number.isFinite(parsedMs)) continue;
    const dateStr = new Date(parsedMs).toISOString().slice(0, 10);
    const key = `${dateStr}:${art.title.toLowerCase().slice(0, 80)}`;
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);

    events.push({
      id: `cal-rss-${art.id}`,
      title: art.title,
      eventType: mappedType,
      date: dateStr,
      symbol: art.primarySymbol ?? art.relatedSymbols[0] ?? null,
      countryOrZone: art.country ?? (art.region === 'GLOBAL' ? 'International' : art.region),
      importance: art.importance ?? 'Modérée',
      source: art.source,
      url: art.url,
      isManual: false,
    });
  }

  return events.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120);
}

export function buildSectorAnalysis(
  instruments: TrackedInstrumentEntry[],
  benchmarkAsset: MarketAsset | null = null,
  allNews: NewsArticle[] = []
): SectorAnalysisRow[] {
  const riskRows = buildRiskReturnComparisonTable(instruments, benchmarkAsset, allNews);
  const riskBySym = new Map(riskRows.map((r) => [r.symbol.toUpperCase(), r]));

  return CANONICAL_SECTORS.map((sector) => {
    const matched = instruments.filter(
      (i) => inferAssetSector(i.symbol, i.asset?.sector) === sector
    );
    const real = matched.filter(
      (i) =>
        i.asset &&
        i.dataStatus !== 'DEMO' &&
        i.dataStatus !== 'NOT_CONFIGURED' &&
        i.dataStatus !== 'UNAVAILABLE'
    );
    const returns = real
      .map((i) => riskBySym.get(i.symbol.toUpperCase())?.historicalReturnPct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const vols = real
      .map((i) => riskBySym.get(i.symbol.toUpperCase())?.volatilityPct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const risks = real
      .map((i) => riskBySym.get(i.symbol.toUpperCase())?.riskScore)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    const avg = (arr: number[]) =>
      arr.length > 0 ? r2(arr.reduce((s, v) => s + v, 0) / arr.length) : null;

    const available = real.length > 0 && (returns.length > 0 || vols.length > 0);
    return {
      sector,
      assetsCount: matched.length,
      realAssetsCount: real.length,
      status: available ? 'AVAILABLE' : 'INSUFFICIENT_DATA',
      averageReturnPct: avg(returns),
      averageVolatilityPct: avg(vols),
      averageRiskScore: avg(risks),
      symbols: matched.map((m) => m.symbol).slice(0, 10),
      note: available
        ? `Agrégat calculé sur ${real.length} actif(s) réel(s) ou importé(s) CSV.`
        : matched.length > 0
          ? `${matched.length} titre(s) référencé(s) mais aucune série de prix réelle/importée disponible (importez un CSV OHLCV).`
          : 'Aucun titre réel ou importé dans ce secteur.',
    };
  });
}

export function buildCurrencyAnalysis(fxAssets: MarketAsset[]): CurrencyAnalysisRow[] {
  const bySym = new Map(fxAssets.map((a) => [a.symbol.toUpperCase(), a]));
  const eurUsd = bySym.get('EURUSD');
  const usdXof = bySym.get('USDXOF');
  const eurXof = bySym.get('EURXOF');
  const usdNgn = bySym.get('USDNGN');
  const usdZar = bySym.get('USDZAR');

  const makeRow = (
    spec: { symbol: string; label: string; base: string; quote: string; impactNote: string },
    asset?: MarketAsset,
    derived?: { rate: number; changePercent: number | null; provider: string; asOf: string | null }
  ): CurrencyAnalysisRow => {
    if (asset && !asset.isDemo) {
      const ind = computeTechnicalIndicatorsForAsset(asset);
      return {
        ...spec,
        rate: r4(asset.price),
        changePercent: r2(asset.changePercent),
        return1mPct: ind.returnsByPeriod?.m1 ?? null,
        volatilityPct: ind.volatilityAnnualizedPercent,
        provider: asset.provider ?? asset.dataSourceLabel,
        asOf: asset.sourceTimestamp ?? asset.lastUpdated ?? null,
        status: asset.dataStatus ?? 'DELAYED',
      };
    }
    if (derived) {
      return {
        ...spec,
        rate: r4(derived.rate),
        changePercent: derived.changePercent !== null ? r2(derived.changePercent) : null,
        return1mPct: null,
        volatilityPct: null,
        provider: derived.provider,
        asOf: derived.asOf,
        status: 'DELAYED',
        isDerived: true,
      };
    }
    return {
      ...spec,
      rate: null,
      changePercent: null,
      return1mPct: null,
      volatilityPct: null,
      provider: 'Indisponible',
      asOf: null,
      status: 'UNAVAILABLE',
    };
  };

  return [
    makeRow(
      {
        symbol: 'EURXOF',
        label: 'EUR / XOF (Franc CFA UEMOA)',
        base: 'EUR',
        quote: 'XOF',
        impactNote:
          'Ancrage fixe officiel à 655,957 FCFA pour 1 EUR (BCEAO). Neutralise le risque de change entre zone euro et zone UEMOA.',
      },
      eurXof,
      {
        rate: 655.957,
        changePercent: 0,
        provider: 'Parité fixe officielle BCEAO (655,957)',
        asOf: eurUsd?.sourceTimestamp ?? new Date().toISOString(),
      }
    ),
    makeRow(
      {
        symbol: 'USDXOF',
        label: 'USD / XOF (Dollar / Franc CFA)',
        base: 'USD',
        quote: 'XOF',
        impactNote:
          'Impact direct sur le coût des importations libellées en USD, la dette souveraine en dollars et la valorisation en XOF des actions américaines.',
      },
      usdXof,
      eurUsd && eurUsd.price > 0
        ? {
            rate: 655.957 / eurUsd.price,
            changePercent: eurUsd.changePercent !== 0 ? -eurUsd.changePercent : 0,
            provider: 'Dérivé 655,957 / EURUSD (Frankfurter BCE)',
            asOf: eurUsd.sourceTimestamp ?? eurUsd.lastUpdated,
          }
        : undefined
    ),
    makeRow(
      {
        symbol: 'USDEUR',
        label: 'USD / EUR (Dollar / Euro)',
        base: 'USD',
        quote: 'EUR',
        impactNote:
          'Paire pivot mondiale gouvernée par l’écart de taux directeurs Fed / BCE et la prime de risque transatlantique.',
      },
      bySym.get('USDEUR'),
      eurUsd && eurUsd.price > 0
        ? {
            rate: 1 / eurUsd.price,
            changePercent:
              Number.isFinite(eurUsd.changePercent) ? -eurUsd.changePercent : null,
            provider: 'Inversion 1 / EURUSD (Frankfurter BCE)',
            asOf: eurUsd.sourceTimestamp ?? eurUsd.lastUpdated,
          }
        : undefined
    ),
    makeRow(
      {
        symbol: 'USDNGN',
        label: 'USD / NGN (Dollar / Naira nigérian)',
        base: 'USD',
        quote: 'NGN',
        impactNote:
          'Déterminant majeur pour convertir la performance des actions NGX en USD/XOF et suivre les pressions inflationnistes au Nigeria.',
      },
      usdNgn
    ),
    makeRow(
      {
        symbol: 'USDZAR',
        label: 'USD / ZAR (Dollar / Rand sud-africain)',
        base: 'USD',
        quote: 'ZAR',
        impactNote:
          'Devise cyclique très sensible aux matières premières et aux flux émergents ; affecte fortement les revenus des exportateurs cotés à la JSE.',
      },
      usdZar
    ),
  ];
}

export function computePortfolioAnalytics(
  portfolio: VirtualPortfolioState,
  assets: MarketAsset[],
  benchmarkAsset: MarketAsset | null = null
): PortfolioAnalyticsReport {
  const generatedAt = new Date().toISOString();
  const equity = Math.max(0.01, portfolio.totalEquityUsd);
  const cashWeightPct = r2((portfolio.cashUsd / equity) * 100);
  const investedPositions = portfolio.positions.filter(
    (p) => p.valuationStatus === 'ok' && typeof p.marketValueUsd === 'number' && p.marketValueUsd > 0
  );
  const investedTotal = investedPositions.reduce((s, p) => s + (p.marketValueUsd ?? 0), 0);
  const investedWeightPct = r2((investedTotal / equity) * 100);
  const assetBySym = new Map(assets.map((a) => [a.symbol.toUpperCase(), a]));

  const groupSum = (keyFn: (p: (typeof investedPositions)[number]) => string, includeCashLabel?: string) => {
    const map = new Map<string, number>();
    for (const p of investedPositions) {
      const k = keyFn(p);
      map.set(k, (map.get(k) ?? 0) + (p.marketValueUsd ?? 0));
    }
    if (includeCashLabel && portfolio.cashUsd > 0) {
      map.set(includeCashLabel, (map.get(includeCashLabel) ?? 0) + portfolio.cashUsd);
    }
    return Array.from(map.entries())
      .map(([label, valueUsd]) => ({
        label,
        valueUsd: r2(valueUsd),
        weightPct: r2((valueUsd / equity) * 100),
      }))
      .sort((a, b) => b.valueUsd - a.valueUsd);
  };

  // HHI sur l'ensemble du portefeuille investi
  let hhi: number | null = null;
  let concentrationLabel = 'Portefeuille en liquidités (aucune position valorisée)';
  if (investedTotal > 0) {
    hhi = Math.round(
      investedPositions.reduce((s, p) => {
        const w = (p.marketValueUsd ?? 0) / investedTotal;
        return s + w * w * 10000;
      }, 0)
    );
    concentrationLabel =
      hhi >= 5000
        ? 'Très concentré (HHI ≥ 5000)'
        : hhi >= 2500
          ? 'Concentré (HHI 2500–4999)'
          : hhi >= 1500
            ? 'Modérément diversifié (HHI 1500–2499)'
            : 'Diversifié (HHI < 1500)';
  }

  // Matrice de corrélation et volatilité pondérée approximative sur dates communes
  const topPositions = [...investedPositions]
    .sort((a, b) => (b.marketValueUsd ?? 0) - (a.marketValueUsd ?? 0))
    .slice(0, 6);
  const symbols = topPositions.map((p) => p.symbol);
  const getPoints = (sym: string): PricePoint[] => {
    const a = assetBySym.get(sym.toUpperCase());
    if (!a) return [];
    if (a.candles && a.candles.length > 0) {
      return a.candles.map((c) => ({ date: c.date, value: c.close }));
    }
    return a.history ?? [];
  };

  const values: Array<Array<number | null>> = symbols.map((sA, i) =>
    symbols.map((sB, j) => {
      if (i === j) return 1;
      const res = computeSeriesCorrelation(getPoints(sA), getPoints(sB));
      return res.correlation !== null ? r2(res.correlation) : null;
    })
  );

  // Série agrégée journalière pondérée (approximation de la volatilité & drawdown du portefeuille actuel)
  let annualizedVolatilityPct: number | null = null;
  let maxDrawdownPct: number | null = null;
  let globalRiskScore: number | null = null;
  const notes: string[] = [
    'Simulation virtuelle uniquement : aucune exécution boursière réelle.',
  ];

  const posSeries = investedPositions
    .map((p) => ({
      weight: (p.marketValueUsd ?? 0) / equity,
      map: new Map(getPoints(p.symbol).map((pt) => [pt.date.slice(0, 10), pt.value])),
    }))
    .filter((ps) => ps.map.size >= 10);

  if (posSeries.length > 0) {
    const dateCounts = new Map<string, number>();
    for (const ps of posSeries) {
      for (const d of ps.map.keys()) {
        dateCounts.set(d, (dateCounts.get(d) ?? 0) + 1);
      }
    }
    const commonDates = Array.from(dateCounts.entries())
      .filter(([, count]) => count === posSeries.length)
      .map(([d]) => d)
      .sort();

    if (commonDates.length >= 10) {
      const cashW = Math.max(0, 1 - posSeries.reduce((s, ps) => s + ps.weight, 0));
      const baseVals = posSeries.map((ps) => ps.map.get(commonDates[0]) ?? 1);
      const navs = commonDates.map((d) => {
        let v = cashW;
        for (let k = 0; k < posSeries.length; k += 1) {
          const cur = posSeries[k].map.get(d) ?? baseVals[k];
          v += posSeries[k].weight * (cur / baseVals[k]);
        }
        return v;
      });
      const rets: number[] = [];
      let peak = navs[0];
      let maxDd = 0;
      for (let i = 0; i < navs.length; i += 1) {
        if (navs[i] > peak) peak = navs[i];
        const dd = peak > 0 ? ((peak - navs[i]) / peak) * 100 : 0;
        if (dd > maxDd) maxDd = dd;
        if (i > 0 && navs[i - 1] > 0) {
          rets.push((navs[i] - navs[i - 1]) / navs[i - 1]);
        }
      }
      const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
      const variance =
        rets.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1);
      annualizedVolatilityPct = r2(Math.sqrt(variance) * Math.sqrt(252) * 100);
      maxDrawdownPct = r2(maxDd);
      const volComp = Math.min(100, (annualizedVolatilityPct / 40) * 100);
      const ddComp = Math.min(100, (maxDrawdownPct / 35) * 100);
      const hhiComp = hhi !== null ? Math.min(100, hhi / 100) : 20;
      globalRiskScore = Math.round(volComp * 0.45 + ddComp * 0.35 + hhiComp * 0.2);
      notes.push(
        `Volatilité et drawdown estimés rétrospectivement sur ${commonDates.length} dates communes avec les poids actuels (le cash est supposé à volatilité nulle).`
      );
    } else {
      notes.push('Dates historiques communes insuffisantes (< 10) pour calculer la volatilité agrégée.');
    }
  }

  const benchmarkSymbol = benchmarkAsset?.symbol ?? 'EURUSD';
  const benchInd = benchmarkAsset ? computeTechnicalIndicatorsForAsset(benchmarkAsset) : null;
  const benchmarkReturnPct = benchInd?.periodReturnPercent ?? null;

  return {
    generatedAt,
    isSimulationOnly: true,
    totalEquityUsd: r2(portfolio.totalEquityUsd),
    cashWeightPct,
    investedWeightPct,
    totalReturnPct: r2(portfolio.totalPnlPercent),
    annualizedVolatilityPct,
    maxDrawdownPct,
    hhiConcentration: hhi,
    concentrationLabel,
    globalRiskScore,
    benchmarkSymbol,
    benchmarkReturnPct,
    relativeReturnPct:
      benchmarkReturnPct !== null ? r2(portfolio.totalPnlPercent - benchmarkReturnPct) : null,
    allocations: {
      bySector: groupSum(
        (p) => inferAssetSector(p.symbol, assetBySym.get(p.symbol.toUpperCase())?.sector),
        'Liquidités (USD)'
      ),
      byRegion: groupSum((p) => p.region, 'Liquidités (USD)'),
      byCurrency: groupSum((p) => p.currency, 'USD (Cash)'),
    },
    correlationMatrix: {
      symbols,
      values,
      note:
        symbols.length >= 2
          ? 'Corrélation de Pearson sur les rendements journaliers des dates communes (calcul local).'
          : 'Ajoutez au moins 2 positions valorisées pour afficher la matrice de corrélation.',
    },
    notes,
  };
}

function computeEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeRsiSeries(values: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i += 1) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

const STRATEGY_LABELS: Record<BacktestStrategyId, string> = {
  sma_crossover: 'Croisement SMA 20 / SMA 50 (Long only)',
  rsi_mean_reversion: 'Retour à la moyenne RSI 14 (< 30 achat, > 70 vente)',
  macd_crossover: 'Croisement MACD (12/26/9) (Long only)',
};

/**
 * Moteur de backtesting chronologique STRICTEMENT SANS BIAIS D'ANTICIPATION (zero look-ahead bias).
 * - À la clôture de la barre i, l'indicateur utilise uniquement [0..i].
 * - Tout ordre déclenché à la barre i est exécuté à la barre i + 1 (open si OHLCV, sinon close)
 *   en appliquant frais + slippage (bps).
 */
export function runBacktest(
  asset: MarketAsset,
  request: BacktestRequest
): { ok: true; result: BacktestResult } | { ok: false; error: string } {
  const hasCandles = Boolean(asset.candles && asset.candles.length > 0);
  const bars = hasCandles
    ? asset
        .candles!.filter((c) => Number.isFinite(c.close) && c.close > 0)
        .map((c) => ({
          date: c.date.slice(0, 10),
          open: Number.isFinite(c.open) && c.open > 0 ? c.open : c.close,
          close: c.close,
        }))
    : (asset.history ?? [])
        .filter((p) => Number.isFinite(p.value) && p.value > 0)
        .map((p) => ({
          date: p.date.slice(0, 10),
          open: p.value,
          close: p.value,
        }));

  // Tri chronologique strict
  bars.sort((a, b) => a.date.localeCompare(b.date));

  const minBars = request.strategy === 'rsi_mean_reversion' ? 25 : 55;
  if (bars.length < minBars) {
    return {
      ok: false,
      error: `Historique insuffisant pour ${asset.symbol} : ${bars.length} barres disponibles (${minBars} requises pour ${STRATEGY_LABELS[request.strategy]}).`,
    };
  }

  const closes = bars.map((b) => b.close);
  const rsi = request.strategy === 'rsi_mean_reversion' ? computeRsiSeries(closes, 14) : [];
  const ema12 = request.strategy === 'macd_crossover' ? computeEmaSeries(closes, 12) : [];
  const ema26 = request.strategy === 'macd_crossover' ? computeEmaSeries(closes, 26) : [];
  const macdLine: Array<number | null> =
    request.strategy === 'macd_crossover'
      ? closes.map((_, i) =>
          ema12[i] !== null && ema26[i] !== null ? (ema12[i] as number) - (ema26[i] as number) : null
        )
      : [];
  const macdSignal: Array<number | null> = new Array(closes.length).fill(null);
  if (request.strategy === 'macd_crossover') {
    const validMacd: number[] = [];
    const validIdx: number[] = [];
    macdLine.forEach((v, idx) => {
      if (v !== null) {
        validMacd.push(v);
        validIdx.push(idx);
      }
    });
    const sig = computeEmaSeries(validMacd, 9);
    sig.forEach((v, k) => {
      macdSignal[validIdx[k]] = v;
    });
  }

  const smaAt = (idx: number, period: number): number | null => {
    if (idx < period - 1) return null;
    let sum = 0;
    for (let j = idx - period + 1; j <= idx; j += 1) sum += closes[j];
    return sum / period;
  };

  const startIdx =
    request.strategy === 'sma_crossover'
      ? 50
      : request.strategy === 'macd_crossover'
        ? 35
        : 15;

  const costRate = (request.feeBps + request.slippageBps) / 10_000;
  let cash = request.initialCapital;
  let shares = 0;
  let pendingAction: 'BUY' | 'SELL' | null = null;
  let pendingReason = '';
  let openTrade: { entryDate: string; entryPrice: number; entryCost: number; reason: string } | null =
    null;
  const trades: BacktestTrade[] = [];

  const benchEntryPrice = bars[startIdx].open * (1 + costRate);
  const benchShares = request.initialCapital / benchEntryPrice;

  const fullCurve: Array<{ date: string; strategyEquity: number; benchmarkEquity: number }> = [];

  for (let i = startIdx; i < bars.length; i += 1) {
    const bar = bars[i];

    // 1. Exécution des ordres décidés sur la barre précédente (i - 1) -> zéro look-ahead
    if (pendingAction === 'BUY' && shares === 0 && cash > 0) {
      const execPrice = bar.open * (1 + costRate);
      shares = cash / execPrice;
      openTrade = {
        entryDate: bar.date,
        entryPrice: execPrice,
        entryCost: cash,
        reason: pendingReason,
      };
      cash = 0;
    } else if (pendingAction === 'SELL' && shares > 0 && openTrade) {
      const execPrice = bar.open * (1 - costRate);
      const proceeds = shares * execPrice;
      const pnl = proceeds - openTrade.entryCost;
      const returnPct = (pnl / openTrade.entryCost) * 100;
      trades.push({
        entryDate: openTrade.entryDate,
        entryPrice: r4(openTrade.entryPrice),
        exitDate: bar.date,
        exitPrice: r4(execPrice),
        returnPct: r2(returnPct),
        pnl: r2(pnl),
        signalReason: openTrade.reason,
      });
      cash = proceeds;
      shares = 0;
      openTrade = null;
    }
    pendingAction = null;
    pendingReason = '';

    // 2. Valorisation mark-to-market en clôture
    const stratEq = cash + shares * bar.close;
    const benchEq = benchShares * bar.close;
    fullCurve.push({
      date: bar.date,
      strategyEquity: r2(stratEq),
      benchmarkEquity: r2(benchEq),
    });

    // 3. Décision de signal pour exécution à la barre i + 1 (uniquement avec données <= i)
    if (i < bars.length - 1) {
      if (request.strategy === 'sma_crossover') {
        const s20 = smaAt(i, 20);
        const s50 = smaAt(i, 50);
        if (s20 !== null && s50 !== null) {
          if (s20 > s50 && shares === 0) {
            pendingAction = 'BUY';
            pendingReason = 'SMA 20 > SMA 50';
          } else if (s20 < s50 && shares > 0) {
            pendingAction = 'SELL';
            pendingReason = 'SMA 20 < SMA 50';
          }
        }
      } else if (request.strategy === 'rsi_mean_reversion') {
        const r = rsi[i];
        if (r !== null) {
          if (r < 30 && shares === 0) {
            pendingAction = 'BUY';
            pendingReason = `RSI 14 = ${r2(r)} (< 30)`;
          } else if (r > 70 && shares > 0) {
            pendingAction = 'SELL';
            pendingReason = `RSI 14 = ${r2(r)} (> 70)`;
          }
        }
      } else if (request.strategy === 'macd_crossover') {
        const m = macdLine[i];
        const s = macdSignal[i];
        if (m !== null && s !== null) {
          if (m > s && shares === 0) {
            pendingAction = 'BUY';
            pendingReason = 'MACD > Signal';
          } else if (m < s && shares > 0) {
            pendingAction = 'SELL';
            pendingReason = 'MACD < Signal';
          }
        }
      }
    }
  }

  const finalEquity = fullCurve[fullCurve.length - 1]?.strategyEquity ?? request.initialCapital;
  const benchFinalEquity = fullCurve[fullCurve.length - 1]?.benchmarkEquity ?? request.initialCapital;
  const totalReturnPct = ((finalEquity - request.initialCapital) / request.initialCapital) * 100;
  const benchReturnPct = ((benchFinalEquity - request.initialCapital) / request.initialCapital) * 100;

  const calcMaxDd = (vals: number[]): number => {
    let peak = vals[0] ?? 1;
    let maxDd = 0;
    for (const v of vals) {
      if (v > peak) peak = v;
      if (peak > 0) {
        const dd = ((peak - v) / peak) * 100;
        if (dd > maxDd) maxDd = dd;
      }
    }
    return r2(maxDd);
  };

  const stratVals = fullCurve.map((c) => c.strategyEquity);
  const benchVals = fullCurve.map((c) => c.benchmarkEquity);
  const maxDrawdownPct = calcMaxDd(stratVals);
  const benchMaxDdPct = calcMaxDd(benchVals);

  const stratRets: number[] = [];
  for (let i = 1; i < stratVals.length; i += 1) {
    if (stratVals[i - 1] > 0) {
      stratRets.push((stratVals[i] - stratVals[i - 1]) / stratVals[i - 1]);
    }
  }
  let historicalSharpeRatio: number | null = null;
  if (stratRets.length >= 20) {
    const mean = stratRets.reduce((s, v) => s + v, 0) / stratRets.length;
    const sd = Math.sqrt(
      stratRets.reduce((s, v) => s + (v - mean) ** 2, 0) / (stratRets.length - 1)
    );
    if (sd > 1e-8) {
      historicalSharpeRatio = r2((mean / sd) * Math.sqrt(252));
    }
  }

  const barsTested = fullCurve.length;
  const cagrPct =
    barsTested >= 60 && finalEquity > 0
      ? r2((Math.pow(finalEquity / request.initialCapital, 252 / barsTested) - 1) * 100)
      : null;

  const wins = trades.filter((t) => t.pnl > 0).length;
  const winRatePct = trades.length > 0 ? r2((wins / trades.length) * 100) : null;

  // Sortino : écart-type des seuls rendements négatifs (cible 0 %), annualisé sur 252 séances.
  let sortinoRatio: number | null = null;
  if (stratRets.length >= 20) {
    const mean = stratRets.reduce((sum, v) => sum + v, 0) / stratRets.length;
    const downside = Math.sqrt(stratRets.reduce((sum, v) => sum + Math.min(0, v) ** 2, 0) / stratRets.length);
    if (downside > 1e-8) sortinoRatio = r2((mean / downside) * Math.sqrt(252));
  }
  // Profit factor : gains bruts / pertes brutes des transactions clôturées.
  const grossProfit = trades.filter((t) => t.pnl > 0).reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = -trades.filter((t) => t.pnl < 0).reduce((sum, t) => sum + t.pnl, 0);
  const profitFactor = trades.length === 0 || grossLoss === 0 ? null : r2(grossProfit / grossLoss);
  const reproducibilityKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        symbol: asset.symbol,
        strategy: request.strategy,
        feeBps: request.feeBps,
        slippageBps: request.slippageBps,
        initialCapital: request.initialCapital,
        bars: bars.map((b) => [b.date, b.open, b.close]),
      })
    )
    .digest('hex')
    .slice(0, 16);

  // Sous-échantillonnage propre à <= 250 points pour le graphique
  const step = Math.max(1, Math.ceil(fullCurve.length / 250));
  const equityCurve = fullCurve.filter((_, idx) => idx % step === 0 || idx === fullCurve.length - 1);

  return {
    ok: true,
    result: {
      symbol: asset.symbol,
      strategy: request.strategy,
      strategyLabel: STRATEGY_LABELS[request.strategy],
      currency: asset.currency,
      initialCapital: r2(request.initialCapital),
      finalEquity: r2(finalEquity),
      totalReturnPct: r2(totalReturnPct),
      cagrPct,
      maxDrawdownPct,
      historicalSharpeRatio,
      sortinoRatio,
      profitFactor,
      profitFactorNote:
        trades.length === 0
          ? 'Aucune transaction clôturée.'
          : grossLoss === 0
            ? 'Aucune transaction perdante : profit factor non défini (division par zéro).'
            : undefined,
      openPositionAtEnd: openTrade !== null,
      reproducibilityKey,
      winRatePct,
      tradesCount: trades.length,
      feeBps: request.feeBps,
      slippageBps: request.slippageBps,
      barsTested,
      periodStart: fullCurve[0].date,
      periodEnd: fullCurve[fullCurve.length - 1].date,
      executionModel: hasCandles
        ? 'Signal clôture barre i -> exécution ouverture barre i+1 (frais + slippage inclus, zéro biais d’anticipation).'
        : 'Signal clôture barre i -> exécution clôture barre i+1 (série sans OHLC, frais + slippage inclus, zéro biais d’anticipation).',
      benchmark: {
        label: `Buy & Hold (${asset.symbol})`,
        finalEquity: r2(benchFinalEquity),
        totalReturnPct: r2(benchReturnPct),
        maxDrawdownPct: benchMaxDdPct,
      },
      equityCurve,
      trades: trades.slice(-80),
      disclaimer:
        'Simulation historique rétrospective (Sharpe et Sortino historiques, taux sans risque 0 % ; une position encore ouverte en fin de période est valorisée mais exclue du taux de réussite et du profit factor). Même série + mêmes paramètres = même clé de reproductibilité. Les performances passées ne préjugent pas des performances futures ; ceci ne constitue pas un conseil en investissement.',
    },
  };
}

/** Exécute les trois stratégies sur la même série et les mêmes frais pour comparaison directe. */
export function compareBacktestStrategies(
  asset: MarketAsset,
  base: Omit<BacktestRequest, 'strategy'>
): { results: BacktestResult[]; errors: Array<{ strategy: BacktestStrategyId; error: string }> } {
  const results: BacktestResult[] = [];
  const errors: Array<{ strategy: BacktestStrategyId; error: string }> = [];
  for (const strategy of Object.keys(STRATEGY_LABELS) as BacktestStrategyId[]) {
    const run = runBacktest(asset, { ...base, strategy } as BacktestRequest);
    if (run.ok) results.push(run.result);
    else errors.push({ strategy, error: run.error });
  }
  results.sort((a, b) => b.totalReturnPct - a.totalReturnPct);
  return { results, errors };
}
