import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AlertSeverity,
  AlertStatus,
  AlertType,
  FinancialCalendarEvent,
  MarketAlert,
  MarketAsset,
  NewsArticle,
  PricePoint,
  SurveillanceConfig,
  SurveillanceJobRecord,
  SurveillanceStatusSnapshot,
} from '../../../shared/types.ts';
import {
  computeSeriesCorrelation,
  computeTechnicalIndicatorsForAsset,
} from '../ai/technicalIndicators.ts';
import { redactSensitiveText } from '../../utils/redact.ts';

export type SurveillanceJobType = SurveillanceJobRecord['jobType'];

export interface DetectedAnomalyInput {
  dedupeKey: string;
  type: AlertType;
  severity: AlertSeverity;
  symbol: string | null;
  assetName: string | null;
  origin: string;
  triggerData: Record<string, string | number | boolean | null>;
  explanation: string;
}

interface PersistedSurveillanceState {
  version: 1;
  config: SurveillanceConfig;
  alerts: MarketAlert[];
  recentJobs: SurveillanceJobRecord[];
  lastRunByJob: Record<string, string | null>;
  totalAnalysesTriggered: number;
  manualCalendarEvents: FinancialCalendarEvent[];
}

export interface SurveillanceCallbacks {
  syncMarkets?: () => Promise<{ assets: MarketAsset[]; benchmark: MarketAsset | null; providerErrors?: string[] }>;
  syncNews?: () => Promise<{ articles: NewsArticle[]; failedSources?: string[] }>;
  syncMacro?: () => Promise<{ availableCount: number; totalCount: number }>;
  onTriggerAnalysis?: (params: {
    symbol: string;
    severity: AlertSeverity;
    alertId: string;
    useGemini: boolean;
  }) => Promise<string | null>;
}

export const DEFAULT_SURVEILLANCE_CONFIG: SurveillanceConfig = {
  enabled: true,
  marketIntervalMinutes: 30,
  newsIntervalMinutes: 15,
  macroIntervalMinutes: 360,
  scanIntervalMinutes: 30,
  zScoreThreshold: 2.5,
  volatilityRatioThreshold: 1.6,
  volumeSpikeRatioThreshold: 2.2,
  benchmarkDivThresholdPct: 4,
  correlationShiftThreshold: 0.45,
  staleDataMaxHours: 96,
  autoAnalyzeHighSeverity: true,
  autoGeminiOnCritical: false,
};

const MAX_RECENT_JOBS = 50;
const MAX_ALERTS = 300;
const JOB_TYPES: SurveillanceJobType[] = [
  'markets_sync',
  'news_sync',
  'macro_sync',
  'anomaly_scan',
];

function r2(v: number): number {
  return Number(v.toFixed(2));
}

function getSeriesFromAsset(asset: MarketAsset): {
  closes: number[];
  dates: string[];
  volumes: number[];
  points: PricePoint[];
} {
  if (asset.candles && asset.candles.length > 0) {
    const closes: number[] = [];
    const dates: string[] = [];
    const volumes: number[] = [];
    const points: PricePoint[] = [];
    for (const c of asset.candles) {
      if (Number.isFinite(c.close) && c.close > 0) {
        closes.push(c.close);
        dates.push(c.date);
        volumes.push(typeof c.volume === 'number' && Number.isFinite(c.volume) ? c.volume : 0);
        points.push({ date: c.date, value: c.close, volume: c.volume });
      }
    }
    return { closes, dates, volumes, points };
  }
  const closes: number[] = [];
  const dates: string[] = [];
  const volumes: number[] = [];
  const points: PricePoint[] = [];
  for (const p of asset.history ?? []) {
    if (Number.isFinite(p.value) && p.value > 0) {
      closes.push(p.value);
      dates.push(p.date);
      volumes.push(typeof p.volume === 'number' && Number.isFinite(p.volume) ? p.volume : 0);
      points.push(p);
    }
  }
  return { closes, dates, volumes, points };
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(Math.max(0, variance));
}

function simpleMean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function severityRank(s: AlertSeverity): number {
  switch (s) {
    case 'critical':
      return 5;
    case 'high':
      return 4;
    case 'medium':
      return 3;
    case 'low':
      return 2;
    default:
      return 1;
  }
}

/**
 * Moteur pur de détection d'anomalies adapté à la volatilité propre de chaque actif.
 * Ne génère jamais d'alertes sur des données fictives (DEMO).
 */
export function detectAnomaliesForAssets(
  assets: MarketAsset[],
  benchmark: MarketAsset | null,
  news: NewsArticle[],
  config: SurveillanceConfig = DEFAULT_SURVEILLANCE_CONFIG,
  options?: { nowMs?: number; providerErrors?: string[] }
): DetectedAnomalyInput[] {
  const nowMs = options?.nowMs ?? Date.now();
  const todayKey = new Date(nowMs).toISOString().slice(0, 10);
  const anomalies: DetectedAnomalyInput[] = [];

  const realAssets = assets.filter((a) => !a.isDemo && a.dataStatus !== 'DEMO');
  const benchSeries = benchmark ? getSeriesFromAsset(benchmark) : null;
  const benchLast5Ret =
    benchSeries && benchSeries.closes.length >= 6
      ? ((benchSeries.closes[benchSeries.closes.length - 1] -
          benchSeries.closes[benchSeries.closes.length - 6]) /
          benchSeries.closes[benchSeries.closes.length - 6]) *
        100
      : null;

  for (const asset of realAssets) {
    const sym = asset.symbol.toUpperCase();
    const { closes, dates, volumes, points } = getSeriesFromAsset(asset);
    const ind = computeTechnicalIndicatorsForAsset(asset);
    const lastDate = dates[dates.length - 1] ?? asset.sourceTimestamp ?? asset.lastUpdated;

    // 1. Données périmées (stale_data)
    const parsedTs = Date.parse(asset.sourceTimestamp ?? asset.lastUpdated ?? '');
    if (Number.isFinite(parsedTs)) {
      const ageHours = (nowMs - parsedTs) / 3_600_000;
      if (ageHours > config.staleDataMaxHours) {
        anomalies.push({
          dedupeKey: `stale_data:${sym}`,
          type: 'stale_data',
          severity: ageHours > config.staleDataMaxHours * 2 ? 'medium' : 'low',
          symbol: sym,
          assetName: asset.name,
          origin: asset.provider ?? asset.dataSourceLabel,
          triggerData: {
            ageHours: r2(ageHours),
            thresholdHours: config.staleDataMaxHours,
            lastTimestamp: asset.sourceTimestamp ?? asset.lastUpdated,
          },
          explanation: `Horodatage ${sym} ancien de ${Math.round(ageHours)} h (seuil configuré : ${config.staleDataMaxHours} h). Vérifier si le marché est fermé ou si le flux est interrompu.`,
        });
      }
    }

    if (closes.length >= 22) {
      const returns: number[] = [];
      for (let i = 1; i < closes.length; i += 1) {
        returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
      }
      const latestRet = returns[returns.length - 1];
      const window20 = returns.slice(-21, -1);
      const mean20 = simpleMean(window20);
      const sd20 = stdDev(window20);

      // 2. Anomalie de prix (z-score adapté à la volatilité 20 séances)
      if (sd20 > 1e-6) {
        const zScore = (latestRet - mean20) / sd20;
        if (Math.abs(zScore) >= config.zScoreThreshold) {
          const absZ = Math.abs(zScore);
          const severity: AlertSeverity =
            absZ >= config.zScoreThreshold + 1.5
              ? 'critical'
              : absZ >= config.zScoreThreshold + 0.7
                ? 'high'
                : 'medium';
          anomalies.push({
            dedupeKey: `price_anomaly:${sym}:${lastDate.slice(0, 10)}`,
            type: 'price_anomaly',
            severity,
            symbol: sym,
            assetName: asset.name,
            origin: 'Surveillance quantitative (z-score 20 séances)',
            triggerData: {
              zScore: r2(zScore),
              latestReturnPct: r2(latestRet * 100),
              rollingStdPct: r2(sd20 * 100),
              threshold: config.zScoreThreshold,
              price: asset.price,
            },
            explanation: `Variation journalière atypique de ${r2(latestRet * 100)} % sur ${sym} (z-score ${r2(zScore)} vs volatilité locale 20 séances de ${r2(sd20 * 100)} %).`,
          });

          // 3. Mouvement exceptionnel multi-sigma (>= 4 sigma)
          if (absZ >= 4) {
            anomalies.push({
              dedupeKey: `unusual_move:${sym}:${lastDate.slice(0, 10)}`,
              type: 'unusual_move',
              severity: 'critical',
              symbol: sym,
              assetName: asset.name,
              origin: 'Surveillance quantitative (écart extrême)',
              triggerData: { zScore: r2(zScore), latestReturnPct: r2(latestRet * 100) },
              explanation: `Choc extrême détecté sur ${sym} (${r2(absZ)} écarts-types). Vérification immédiate des annonces et de l'intégrité du cours recommandée.`,
            });
          }
        }
      }

      // 4. Changement de régime de volatilité (10j vs 60j)
      if (returns.length >= 60) {
        const vol10 = stdDev(returns.slice(-10)) * Math.sqrt(252);
        const vol60 = stdDev(returns.slice(-60)) * Math.sqrt(252);
        if (vol60 > 1e-6) {
          const ratio = vol10 / vol60;
          if (ratio >= config.volatilityRatioThreshold) {
            anomalies.push({
              dedupeKey: `volatility_regime:${sym}:${lastDate.slice(0, 10)}`,
              type: 'volatility_regime',
              severity: ratio >= config.volatilityRatioThreshold + 0.6 ? 'high' : 'medium',
              symbol: sym,
              assetName: asset.name,
              origin: 'Surveillance quantitative (régime de volatilité)',
              triggerData: {
                ratio: r2(ratio),
                vol10Pct: r2(vol10 * 100),
                vol60Pct: r2(vol60 * 100),
                threshold: config.volatilityRatioThreshold,
              },
              explanation: `Accélération de la volatilité sur ${sym} : 10j annualisée à ${r2(vol10 * 100)} % contre ${r2(vol60 * 100)} % sur 60j (ratio ${r2(ratio)}x).`,
            });
          }
        }
      }

      // 5. Écart excessif à la SMA 20 (bande de Bollinger élargie)
      const sma20Window = closes.slice(-20);
      const sma20 = simpleMean(sma20Window);
      const priceStd20 = stdDev(sma20Window);
      const latestClose = closes[closes.length - 1];
      if (priceStd20 > 1e-6 && sma20 > 0) {
        const distSigma = (latestClose - sma20) / priceStd20;
        if (Math.abs(distSigma) >= 2.3) {
          anomalies.push({
            dedupeKey: `sma_deviation:${sym}:${lastDate.slice(0, 10)}`,
            type: 'sma_deviation',
            severity: Math.abs(distSigma) >= 3 ? 'high' : 'low',
            symbol: sym,
            assetName: asset.name,
            origin: 'Surveillance technique (SMA 20 / Bollinger)',
            triggerData: {
              distSigma: r2(distSigma),
              price: latestClose,
              sma20: r2(sma20),
              pctFromSma20: r2(((latestClose - sma20) / sma20) * 100),
            },
            explanation: `${sym} s'écarte de ${r2(distSigma)} écarts-types de sa SMA 20 (${r2(sma20)} ${asset.currency}, soit ${r2(((latestClose - sma20) / sma20) * 100)} %).`,
          });
        }
      }
    }

    // 6. Pic de volume (vs moyenne 20 séances)
    const positiveVols = volumes.slice(-21, -1).filter((v) => v > 0);
    const latestVol = volumes[volumes.length - 1] ?? 0;
    if (positiveVols.length >= 10 && latestVol > 0) {
      const avgVol = simpleMean(positiveVols);
      if (avgVol > 0) {
        const volRatio = latestVol / avgVol;
        if (volRatio >= config.volumeSpikeRatioThreshold) {
          anomalies.push({
            dedupeKey: `volume_spike:${sym}:${lastDate.slice(0, 10)}`,
            type: 'volume_spike',
            severity: volRatio >= config.volumeSpikeRatioThreshold * 1.8 ? 'high' : 'medium',
            symbol: sym,
            assetName: asset.name,
            origin: 'Surveillance liquidité (volume 20 séances)',
            triggerData: {
              volumeRatio: r2(volRatio),
              latestVolume: latestVol,
              avgVolume20: Math.round(avgVol),
            },
            explanation: `Pic de volume de ${r2(volRatio)}x la moyenne 20 séances sur ${sym}.`,
          });
        }
      }
    }

    // 7. Rupture de tendance (croisement SMA 20/50 ou franchissement SMA 200)
    if (closes.length >= 51) {
      const prevSma20 = simpleMean(closes.slice(-21, -1));
      const currSma20 = simpleMean(closes.slice(-20));
      const prevSma50 = simpleMean(closes.slice(-51, -1));
      const currSma50 = simpleMean(closes.slice(-50));
      const crossedUp = prevSma20 <= prevSma50 && currSma20 > currSma50;
      const crossedDown = prevSma20 >= prevSma50 && currSma20 < currSma50;
      if (crossedUp || crossedDown) {
        anomalies.push({
          dedupeKey: `trend_break:${sym}:${crossedUp ? 'up' : 'down'}:${lastDate.slice(0, 10)}`,
          type: 'trend_break',
          severity: 'medium',
          symbol: sym,
          assetName: asset.name,
          origin: 'Surveillance technique (croisement SMA 20/50)',
          triggerData: {
            direction: crossedUp ? 'bullish_cross' : 'bearish_cross',
            sma20: r2(currSma20),
            sma50: r2(currSma50),
          },
          explanation: `Croisement technique ${crossedUp ? 'haussier (SMA 20 > SMA 50)' : 'baissier (SMA 20 < SMA 50)'} détecté sur ${sym}.`,
        });
      }
    }

    // 8. Drawdown profond (>= 15 %)
    if (ind.maxDrawdownPercent !== null && ind.maxDrawdownPercent >= 15 && closes.length >= 20) {
      const peak = Math.max(...closes);
      const curr = closes[closes.length - 1];
      const currentDdPct = peak > 0 ? ((peak - curr) / peak) * 100 : 0;
      if (currentDdPct >= 15) {
        anomalies.push({
          dedupeKey: `unusual_move:dd:${sym}:${todayKey}`,
          type: 'unusual_move',
          severity: currentDdPct >= 25 ? 'high' : 'medium',
          symbol: sym,
          assetName: asset.name,
          origin: 'Surveillance quantitative (drawdown actif)',
          triggerData: { currentDrawdownPct: r2(currentDdPct), peak: r2(peak), current: curr },
          explanation: `${sym} évolue actuellement à -${r2(currentDdPct)} % de son plus haut observé sur la série (${r2(peak)} ${asset.currency}).`,
        });
      }
    }

    // 9. Divergence vs benchmark (5 séances) & rupture de corrélation (20j vs 60j)
    if (
      benchmark &&
      benchSeries &&
      sym !== benchmark.symbol.toUpperCase() &&
      closes.length >= 6 &&
      benchLast5Ret !== null
    ) {
      const asset5Ret =
        ((closes[closes.length - 1] - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;
      const diff = asset5Ret - benchLast5Ret;
      if (Math.abs(diff) >= config.benchmarkDivThresholdPct) {
        anomalies.push({
          dedupeKey: `benchmark_divergence:${sym}:${benchmark.symbol}:${lastDate.slice(0, 10)}`,
          type: 'benchmark_divergence',
          severity: Math.abs(diff) >= config.benchmarkDivThresholdPct * 1.7 ? 'high' : 'low',
          symbol: sym,
          assetName: asset.name,
          origin: `Surveillance relative vs ${benchmark.symbol}`,
          triggerData: {
            assetReturn5dPct: r2(asset5Ret),
            benchmarkReturn5dPct: r2(benchLast5Ret),
            spreadPct: r2(diff),
            benchmark: benchmark.symbol,
          },
          explanation: `Divergence de ${r2(diff)} pts sur 5 séances entre ${sym} (${r2(asset5Ret)} %) et la référence ${benchmark.symbol} (${r2(benchLast5Ret)} %).`,
        });
      }

      if (points.length >= 60 && benchSeries.points.length >= 60) {
        const c20 = computeSeriesCorrelation(points.slice(-20), benchSeries.points.slice(-20));
        const c60 = computeSeriesCorrelation(points.slice(-60), benchSeries.points.slice(-60));
        if (c20.correlation !== null && c60.correlation !== null) {
          const shift = c20.correlation - c60.correlation;
          if (Math.abs(shift) >= config.correlationShiftThreshold) {
            anomalies.push({
              dedupeKey: `correlation_shift:${sym}:${benchmark.symbol}:${todayKey}`,
              type: 'correlation_shift',
              severity: Math.abs(shift) >= 0.75 ? 'medium' : 'low',
              symbol: sym,
              assetName: asset.name,
              origin: `Surveillance corrélation vs ${benchmark.symbol}`,
              triggerData: {
                corr20: r2(c20.correlation),
                corr60: r2(c60.correlation),
                shift: r2(shift),
              },
              explanation: `Rupture de corrélation sur ${sym} vs ${benchmark.symbol} : ${r2(c20.correlation)} sur 20j contre ${r2(c60.correlation)} sur 60j (écart ${r2(shift)}).`,
            });
          }
        }
      }
    }
  }

  // 10. Actualités majeures / événements fondamentaux
  const fundamentalCategories = new Set([
    'earnings_results',
    'profit_warnings',
    'mergers_acquisitions',
    'dividends',
    'capital_raises',
    'central_banks',
    'regulatory_decisions',
  ]);
  for (const art of news.filter((n) => !n.isDemo)) {
    if (art.importance !== 'Élevée' && art.importance !== 'Critique') continue;
    const isFund = Boolean(art.category && fundamentalCategories.has(art.category));
    const sym = art.primarySymbol ?? art.relatedSymbols[0] ?? null;
    anomalies.push({
      dedupeKey: `news:${art.id}`,
      type: isFund ? 'fundamental_event' : 'major_news',
      severity: art.importance === 'Critique' ? 'high' : 'medium',
      symbol: sym,
      assetName: art.companyName ?? null,
      origin: art.source,
      triggerData: {
        category: art.category ?? 'global_markets',
        importance: art.importance,
        publishedAt: art.publishedAt,
        country: art.country ?? null,
      },
      explanation: `${art.title} (${art.source})`,
    });
  }

  // 11. Fournisseurs indisponibles
  for (const errMsg of options?.providerErrors ?? []) {
    const clean = redactSensitiveText(errMsg).slice(0, 220);
    anomalies.push({
      dedupeKey: `provider_unavailable:${clean.slice(0, 60)}`,
      type: 'provider_unavailable',
      severity: 'medium',
      symbol: null,
      assetName: null,
      origin: 'Surveillance infrastructure',
      triggerData: { detail: clean },
      explanation: `Indisponibilité partielle d'un fournisseur externe : ${clean}`,
    });
  }

  return anomalies;
}

export class MarketSurveillanceService {
  private readonly filePath: string;
  private readonly isMemory: boolean;
  private state: PersistedSurveillanceState;
  private callbacks: SurveillanceCallbacks;
  private readonly inFlightJobs = new Set<SurveillanceJobType>();
  private timer: NodeJS.Timeout | null = null;
  private recoveredInterruptedCount = 0;
  private missedJobsOnStartup: string[] = [];
  private latestAssets: MarketAsset[] = [];
  private latestBenchmark: MarketAsset | null = null;
  private latestNews: NewsArticle[] = [];
  private latestProviderErrors: string[] = [];

  constructor(
    filePath = path.resolve(process.cwd(), '.data/greens-surveillance.json'),
    callbacks: SurveillanceCallbacks = {}
  ) {
    this.filePath = filePath;
    this.isMemory = filePath === ':memory:';
    this.callbacks = callbacks;
    this.state = this.loadState();
    this.recoverOnStartup();
  }

  setCallbacks(callbacks: SurveillanceCallbacks): void {
    this.callbacks = callbacks;
  }

  private createDefaultState(): PersistedSurveillanceState {
    return {
      version: 1,
      config: { ...DEFAULT_SURVEILLANCE_CONFIG },
      alerts: [],
      recentJobs: [],
      lastRunByJob: {
        markets_sync: null,
        news_sync: null,
        macro_sync: null,
        anomaly_scan: null,
      },
      totalAnalysesTriggered: 0,
      manualCalendarEvents: [],
    };
  }

  private loadState(): PersistedSurveillanceState {
    if (this.isMemory || !fs.existsSync(this.filePath)) {
      return this.createDefaultState();
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedSurveillanceState>;
      return {
        version: 1,
        config: { ...DEFAULT_SURVEILLANCE_CONFIG, ...(parsed.config ?? {}) },
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, MAX_ALERTS) : [],
        recentJobs: Array.isArray(parsed.recentJobs)
          ? parsed.recentJobs.slice(0, MAX_RECENT_JOBS)
          : [],
        lastRunByJob: {
          markets_sync: null,
          news_sync: null,
          macro_sync: null,
          anomaly_scan: null,
          ...(parsed.lastRunByJob ?? {}),
        },
        totalAnalysesTriggered:
          typeof parsed.totalAnalysesTriggered === 'number' ? parsed.totalAnalysesTriggered : 0,
        manualCalendarEvents: Array.isArray(parsed.manualCalendarEvents)
          ? parsed.manualCalendarEvents
          : [],
      };
    } catch {
      return this.createDefaultState();
    }
  }

  private saveState(): void {
    if (this.isMemory) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Ignore write failures in read-only sandboxes without crashing server
    }
  }

  private getIntervalMinutes(jobType: SurveillanceJobType): number {
    switch (jobType) {
      case 'markets_sync':
        return this.state.config.marketIntervalMinutes;
      case 'news_sync':
        return this.state.config.newsIntervalMinutes;
      case 'macro_sync':
        return this.state.config.macroIntervalMinutes;
      case 'anomaly_scan':
        return this.state.config.scanIntervalMinutes;
    }
  }

  private recoverOnStartup(): void {
    const nowIso = new Date().toISOString();
    let changed = false;
    for (const job of this.state.recentJobs) {
      if (job.status === 'running') {
        job.status = 'interrupted';
        job.finishedAt = nowIso;
        job.error = 'Interrompu lors d’un arrêt précédent du serveur (reprise automatique).';
        this.recoveredInterruptedCount += 1;
        changed = true;
      }
    }

    const nowMs = Date.now();
    this.missedJobsOnStartup = [];
    for (const jt of JOB_TYPES) {
      const last = this.state.lastRunByJob[jt];
      if (!last) continue;
      const lastMs = Date.parse(last);
      const intervalMs = this.getIntervalMinutes(jt) * 60_000;
      if (Number.isFinite(lastMs) && nowMs - lastMs > intervalMs * 1.25) {
        this.missedJobsOnStartup.push(jt);
      }
    }

    if (changed) this.saveState();
  }

  start(): void {
    if (this.timer) return;
    if (process.env.ENABLE_SURVEILLANCE_SCHEDULER === 'false') return;
    if (this.isMemory) return;

    this.timer = setInterval(() => {
      if (!this.state.config.enabled) return;
      void this.tickDueJobs();
    }, 60_000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tickDueJobs(): Promise<void> {
    const nowMs = Date.now();
    const due: SurveillanceJobType[] = [];
    for (const jt of JOB_TYPES) {
      const last = this.state.lastRunByJob[jt];
      const intervalMs = this.getIntervalMinutes(jt) * 60_000;
      const lastMs = last ? Date.parse(last) : 0;
      if (!last || !Number.isFinite(lastMs) || nowMs - lastMs >= intervalMs) {
        due.push(jt);
      }
    }
    for (const jt of due) {
      await this.executeJob(jt).catch(() => {});
    }
  }

  upsertAlert(input: DetectedAnomalyInput): { alert: MarketAlert; created: boolean } {
    const nowIso = new Date().toISOString();
    const existing = this.state.alerts.find(
      (a) => a.dedupeKey === input.dedupeKey && a.status !== 'resolved'
    );
    if (existing) {
      existing.updatedAt = nowIso;
      existing.occurrenceCount += 1;
      existing.triggerData = input.triggerData;
      if (severityRank(input.severity) > severityRank(existing.severity)) {
        existing.severity = input.severity;
      }
      return { alert: existing, created: false };
    }

    const alert: MarketAlert = {
      id: `al-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      dedupeKey: input.dedupeKey,
      type: input.type,
      severity: input.severity,
      symbol: input.symbol,
      assetName: input.assetName,
      origin: input.origin,
      createdAt: nowIso,
      updatedAt: nowIso,
      triggerData: input.triggerData,
      explanation: input.explanation,
      linkedAnalysisId: null,
      status: 'new',
      occurrenceCount: 1,
    };
    this.state.alerts.unshift(alert);
    if (this.state.alerts.length > MAX_ALERTS) {
      this.state.alerts = this.state.alerts.slice(0, MAX_ALERTS);
    }
    return { alert, created: true };
  }

  async executeJob(jobType: SurveillanceJobType, maxRetries = 1): Promise<SurveillanceJobRecord> {
    const nowIso = new Date().toISOString();
    if (this.inFlightJobs.has(jobType)) {
      return {
        id: `job-skip-${Date.now()}`,
        jobType,
        status: 'skipped',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        itemsProcessed: 0,
        alertsGenerated: 0,
        analysesTriggered: 0,
        error: 'Exécution déjà en cours (verrou anti-doublon actif).',
      };
    }

    this.inFlightJobs.add(jobType);
    const startMs = Date.now();
    const record: SurveillanceJobRecord = {
      id: `job-${startMs}-${crypto.randomBytes(2).toString('hex')}`,
      jobType,
      status: 'running',
      startedAt: nowIso,
      finishedAt: null,
      durationMs: null,
      itemsProcessed: 0,
      alertsGenerated: 0,
      analysesTriggered: 0,
    };
    this.state.recentJobs.unshift(record);
    if (this.state.recentJobs.length > MAX_RECENT_JOBS) {
      this.state.recentJobs = this.state.recentJobs.slice(0, MAX_RECENT_JOBS);
    }
    this.saveState();

    let attempt = 0;
    let lastError: string | undefined;

    try {
      while (attempt <= maxRetries) {
        try {
          if (jobType === 'markets_sync' && this.callbacks.syncMarkets) {
            const res = await this.callbacks.syncMarkets();
            this.latestAssets = res.assets;
            this.latestBenchmark = res.benchmark;
            this.latestProviderErrors = [
              ...(res.providerErrors ?? []),
            ];
            record.itemsProcessed = res.assets.length;
          } else if (jobType === 'news_sync' && this.callbacks.syncNews) {
            const res = await this.callbacks.syncNews();
            this.latestNews = res.articles;
            record.itemsProcessed = res.articles.length;
            if (res.failedSources && res.failedSources.length >= 5) {
              this.latestProviderErrors.push(
                `${res.failedSources.length} flux RSS indisponibles : ${res.failedSources.slice(0, 3).join(', ')}`
              );
            }
          } else if (jobType === 'macro_sync' && this.callbacks.syncMacro) {
            const res = await this.callbacks.syncMacro();
            record.itemsProcessed = res.availableCount;
          } else if (jobType === 'anomaly_scan') {
            const detected = detectAnomaliesForAssets(
              this.latestAssets,
              this.latestBenchmark,
              this.latestNews,
              this.state.config,
              { providerErrors: this.latestProviderErrors }
            );
            record.itemsProcessed = this.latestAssets.length + this.latestNews.length;
            let newCount = 0;
            const triggeredSymbols = new Set<string>();
            for (const item of detected) {
              const { alert, created } = this.upsertAlert(item);
              if (created) newCount += 1;
              if (
                created &&
                this.state.config.autoAnalyzeHighSeverity &&
                (alert.severity === 'high' || alert.severity === 'critical') &&
                alert.symbol &&
                !triggeredSymbols.has(alert.symbol) &&
                this.callbacks.onTriggerAnalysis &&
                triggeredSymbols.size < 2
              ) {
                triggeredSymbols.add(alert.symbol);
                const useGemini =
                  this.state.config.autoGeminiOnCritical && alert.severity === 'critical';
                const analysisId = await this.callbacks
                  .onTriggerAnalysis({
                    symbol: alert.symbol,
                    severity: alert.severity,
                    alertId: alert.id,
                    useGemini,
                  })
                  .catch(() => null);
                if (analysisId) {
                  alert.linkedAnalysisId = analysisId;
                  record.analysesTriggered += 1;
                  this.state.totalAnalysesTriggered += 1;
                }
              }
            }
            record.alertsGenerated = newCount;
            this.latestProviderErrors = [];
          }

          record.status = 'completed';
          record.finishedAt = new Date().toISOString();
          record.durationMs = Date.now() - startMs;
          this.state.lastRunByJob[jobType] = record.finishedAt;
          this.missedJobsOnStartup = this.missedJobsOnStartup.filter((m) => m !== jobType);
          lastError = undefined;
          break;
        } catch (err) {
          attempt += 1;
          lastError = redactSensitiveText(err instanceof Error ? err.message : String(err));
          if (attempt <= maxRetries) {
            await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
          }
        }
      }

      if (lastError !== undefined) {
        record.status = 'failed';
        record.error = lastError;
        record.finishedAt = new Date().toISOString();
        record.durationMs = Date.now() - startMs;
      }
    } finally {
      this.inFlightJobs.delete(jobType);
      this.saveState();
    }

    return record;
  }

  async runCycleNow(options?: {
    assets?: MarketAsset[];
    benchmark?: MarketAsset | null;
    news?: NewsArticle[];
    skipMacro?: boolean;
  }): Promise<{ jobs: SurveillanceJobRecord[]; status: SurveillanceStatusSnapshot }> {
    const jobs: SurveillanceJobRecord[] = [];
    if (options?.assets) {
      this.latestAssets = options.assets;
      this.latestBenchmark = options.benchmark ?? null;
    } else if (this.callbacks.syncMarkets) {
      jobs.push(await this.executeJob('markets_sync'));
    }

    if (options?.news) {
      this.latestNews = options.news;
    } else if (this.callbacks.syncNews) {
      jobs.push(await this.executeJob('news_sync'));
    }

    if (!options?.skipMacro && this.callbacks.syncMacro) {
      jobs.push(await this.executeJob('macro_sync'));
    }

    jobs.push(await this.executeJob('anomaly_scan', 0));
    return { jobs, status: this.getStatus() };
  }

  getStatus(): SurveillanceStatusSnapshot {
    const nextRunByJob: Record<string, string | null> = {};
    for (const jt of JOB_TYPES) {
      const last = this.state.lastRunByJob[jt];
      const intervalMs = this.getIntervalMinutes(jt) * 60_000;
      if (!this.state.config.enabled) {
        nextRunByJob[jt] = null;
      } else if (last && Number.isFinite(Date.parse(last))) {
        nextRunByJob[jt] = new Date(Date.parse(last) + intervalMs).toISOString();
      } else {
        nextRunByJob[jt] = new Date(Date.now() + 60_000).toISOString();
      }
    }

    const recentSlice = this.state.recentJobs.slice(0, 6);
    const hasRecentFailure = recentSlice.some((j) => j.status === 'failed');
    const health: SurveillanceStatusSnapshot['health'] = !this.state.config.enabled
      ? 'paused'
      : hasRecentFailure || this.missedJobsOnStartup.length > 0
        ? 'degraded'
        : 'healthy';

    return {
      health,
      schedulerRunning: Boolean(this.timer),
      config: { ...this.state.config },
      inFlightJobs: Array.from(this.inFlightJobs),
      lastRunByJob: { ...this.state.lastRunByJob },
      nextRunByJob,
      missedJobsOnStartup: [...this.missedJobsOnStartup],
      recoveredInterruptedCount: this.recoveredInterruptedCount,
      totalAnalysesTriggered: this.state.totalAnalysesTriggered,
      newAlertsCount: this.state.alerts.filter((a) => a.status === 'new').length,
      totalAlertsCount: this.state.alerts.length,
      recentJobs: this.state.recentJobs.slice(0, MAX_RECENT_JOBS),
    };
  }

  updateConfig(patch: Partial<SurveillanceConfig>): SurveillanceConfig {
    this.state.config = { ...this.state.config, ...patch };
    this.saveState();
    return { ...this.state.config };
  }

  listAlerts(filters?: {
    status?: AlertStatus | 'all';
    severity?: AlertSeverity | 'all';
    type?: AlertType | 'all';
    symbol?: string;
    limit?: number;
  }): MarketAlert[] {
    let out = this.state.alerts;
    if (filters?.status && filters.status !== 'all') {
      out = out.filter((a) => a.status === filters.status);
    }
    if (filters?.severity && filters.severity !== 'all') {
      out = out.filter((a) => a.severity === filters.severity);
    }
    if (filters?.type && filters.type !== 'all') {
      out = out.filter((a) => a.type === filters.type);
    }
    if (filters?.symbol) {
      const s = filters.symbol.trim().toUpperCase();
      out = out.filter((a) => a.symbol?.toUpperCase() === s);
    }
    const limit = filters?.limit && filters.limit > 0 ? Math.min(filters.limit, 200) : 100;
    return out.slice(0, limit);
  }

  updateAlertStatus(id: string, status: AlertStatus): MarketAlert | null {
    const alert = this.state.alerts.find((a) => a.id === id);
    if (!alert) return null;
    alert.status = status;
    alert.updatedAt = new Date().toISOString();
    this.saveState();
    return { ...alert };
  }

  resolveAllAlerts(): number {
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const a of this.state.alerts) {
      if (a.status !== 'resolved') {
        a.status = 'resolved';
        a.updatedAt = nowIso;
        count += 1;
      }
    }
    if (count > 0) this.saveState();
    return count;
  }

  listManualCalendarEvents(): FinancialCalendarEvent[] {
    return [...this.state.manualCalendarEvents];
  }

  addManualCalendarEvent(
    input: Omit<FinancialCalendarEvent, 'id' | 'isManual' | 'url'>
  ): FinancialCalendarEvent {
    const ev: FinancialCalendarEvent = {
      ...input,
      id: `cal-man-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      url: null,
      isManual: true,
    };
    this.state.manualCalendarEvents.unshift(ev);
    if (this.state.manualCalendarEvents.length > 200) {
      this.state.manualCalendarEvents = this.state.manualCalendarEvents.slice(0, 200);
    }
    this.saveState();
    return ev;
  }

  deleteManualCalendarEvent(id: string): boolean {
    const before = this.state.manualCalendarEvents.length;
    this.state.manualCalendarEvents = this.state.manualCalendarEvents.filter((e) => e.id !== id);
    if (this.state.manualCalendarEvents.length !== before) {
      this.saveState();
      return true;
    }
    return false;
  }
}
