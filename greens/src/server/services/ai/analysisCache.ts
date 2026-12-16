import crypto from 'node:crypto';
import type { CollaborativeAnalysisResult } from '../../../shared/types.ts';
import type { AIAnalysisContext } from './types.ts';

export interface AnalysisCacheStats {
  size: number;
  maxEntries: number;
  ttlSeconds: number;
  hits: number;
  misses: number;
}

interface CacheEntry {
  key: string;
  keyHashShort: string;
  cachedAt: string;
  expiresAtMs: number;
  value: CollaborativeAnalysisResult;
}

function resolveDefaultTtlSeconds(): number {
  const raw = Number(process.env.AI_CACHE_TTL_SECONDS);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 86_400) {
    return Math.floor(raw);
  }
  return 900; // 15 minutes par défaut
}

export function computeAnalysisCacheKey(params: {
  context: AIAnalysisContext;
  executionMode: 'full' | 'quota_saver';
  modelName: string;
  geminiEnabled: boolean;
}): { key: string; shortHash: string } {
  const { context, executionMode, modelName, geminiEnabled } = params;
  const asset = context.asset;
  const candles = asset.candles ?? [];
  const history = asset.history ?? [];
  const barCount = candles.length > 0 ? candles.length : history.length;
  const lastCloses =
    candles.length > 0
      ? candles.slice(-10).map((c) => `${c.timestamp}:${c.close}`)
      : history.slice(-10).map((h) => `${h.date}:${h.value}`);
  const firstStamp =
    candles.length > 0 ? candles[0].timestamp : (history[0]?.date ?? null);
  const lastStamp =
    candles.length > 0
      ? candles[candles.length - 1].timestamp
      : (history[history.length - 1]?.date ?? null);

  const newsFingerprint = context.relatedNews
    .slice(0, 8)
    .map((n) => `${n.url}|${n.publishedAt ?? ''}|${n.title.slice(0, 80)}`);

  const fxFingerprint = (context.macroFxAssets ?? [])
    .slice(0, 12)
    .map((f) => `${f.symbol}:${f.price}:${f.sessionDate ?? ''}`)
    .sort();

  const canonical = JSON.stringify({
    v: 1,
    symbol: asset.symbol.toUpperCase(),
    horizon: context.request.horizon,
    focus: context.request.focus,
    customQuestion: (context.request.customQuestion ?? '').trim(),
    executionMode,
    modelName: modelName.trim().toLowerCase(),
    geminiEnabled,
    price: asset.price,
    currency: asset.currency,
    provider: asset.provider,
    freshnessStatus: asset.freshnessStatus ?? null,
    isDemo: asset.isDemo,
    interval: asset.interval ?? '1D',
    sessionDate: asset.sessionDate ?? null,
    sourceTimestamp: asset.sourceTimestamp ?? null,
    barCount,
    firstStamp,
    lastStamp,
    lastCloses,
    newsMode: context.newsDataMode,
    newsFingerprint,
    tvComparisonId: context.latestTradingViewComparison?.id ?? null,
    tvComparisonCreatedAt: context.latestTradingViewComparison?.createdAt ?? null,
    fxFingerprint,
  });

  const key = crypto.createHash('sha256').update(canonical).digest('hex');
  return { key, shortHash: key.slice(0, 12) };
}

/**
 * Cache LRU borné en mémoire (0 FCFA) pour éviter des appels Gemini redondants
 * lorsque les données de marché, dépêches, comparaison TradingView et paramètres n'ont pas changé.
 */
export class AnalysisCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly maxEntries: number;
  private readonly overrideTtlSeconds?: number;
  private hits = 0;
  private misses = 0;

  constructor(options: { maxEntries?: number; ttlSeconds?: number } = {}) {
    this.maxEntries = Math.max(1, Math.min(256, options.maxEntries ?? 64));
    this.overrideTtlSeconds = options.ttlSeconds;
  }

  getTtlSeconds(): number {
    if (typeof this.overrideTtlSeconds === 'number') {
      return Math.max(0, Math.floor(this.overrideTtlSeconds));
    }
    return resolveDefaultTtlSeconds();
  }

  get(key: string, nowMs = Date.now()): CollaborativeAnalysisResult | null {
    const ttl = this.getTtlSeconds();
    if (ttl <= 0) {
      this.misses += 1;
      return null;
    }
    const existing = this.entries.get(key);
    if (!existing) {
      this.misses += 1;
      return null;
    }
    if (nowMs >= existing.expiresAtMs) {
      this.entries.delete(key);
      this.misses += 1;
      return null;
    }
    // Rafraîchit la position LRU
    this.entries.delete(key);
    this.entries.set(key, existing);
    this.hits += 1;

    return {
      ...structuredClone(existing.value),
      fromCache: true,
      cacheKeyHash: existing.keyHashShort,
      cachedAt: existing.cachedAt,
    };
  }

  set(key: string, value: CollaborativeAnalysisResult, nowMs = Date.now()): void {
    const ttl = this.getTtlSeconds();
    if (ttl <= 0) return;
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
    }
    this.entries.set(key, {
      key,
      keyHashShort: key.slice(0, 12),
      cachedAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + ttl * 1000,
      value: structuredClone(value),
    });
  }

  clear(): void {
    this.entries.clear();
  }

  getStats(): AnalysisCacheStats {
    const nowMs = Date.now();
    for (const [k, v] of this.entries.entries()) {
      if (nowMs >= v.expiresAtMs) this.entries.delete(k);
    }
    return {
      size: this.entries.size,
      maxEntries: this.maxEntries,
      ttlSeconds: this.getTtlSeconds(),
      hits: this.hits,
      misses: this.misses,
    };
  }
}
