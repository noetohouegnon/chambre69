/**
 * Surveillance technique en mémoire (aucune dépendance externe) :
 * temps de réponse par route, compteurs d'erreurs, journal des erreurs serveur.
 * Les données sont remises à zéro au redémarrage (journal de fonctionnement, pas d'audit légal).
 */
export interface RouteStats {
  route: string;
  count: number;
  errors5xx: number;
  errors4xx: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  lastAt: string;
}

export interface ErrorLogEntry {
  at: string;
  route: string;
  status: number;
  message: string;
  correlationId?: string;
}

interface RouteAccumulator {
  count: number;
  errors5xx: number;
  errors4xx: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
  lastAt: string;
}

const MAX_SAMPLES = 200;
const MAX_ERRORS = 200;

export class MonitoringService {
  private readonly startedAt = Date.now();
  private readonly routes = new Map<string, RouteAccumulator>();
  private readonly errors: ErrorLogEntry[] = [];

  recordRequest(route: string, status: number, durationMs: number): void {
    const key = route.slice(0, 120);
    const acc =
      this.routes.get(key) ??
      { count: 0, errors5xx: 0, errors4xx: 0, totalMs: 0, maxMs: 0, samples: [], lastAt: '' };
    acc.count += 1;
    if (status >= 500) acc.errors5xx += 1;
    else if (status >= 400) acc.errors4xx += 1;
    acc.totalMs += durationMs;
    acc.maxMs = Math.max(acc.maxMs, durationMs);
    acc.samples.push(durationMs);
    if (acc.samples.length > MAX_SAMPLES) acc.samples.shift();
    acc.lastAt = new Date().toISOString();
    if (!this.routes.has(key) && this.routes.size >= 300) return;
    this.routes.set(key, acc);
  }

  recordError(entry: Omit<ErrorLogEntry, 'at'>): void {
    this.errors.unshift({ ...entry, message: entry.message.slice(0, 300), at: new Date().toISOString() });
    if (this.errors.length > MAX_ERRORS) this.errors.length = MAX_ERRORS;
  }

  getSnapshot() {
    const routes: RouteStats[] = [...this.routes.entries()].map(([route, a]) => {
      const sorted = [...a.samples].sort((x, y) => x - y);
      const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
      return {
        route,
        count: a.count,
        errors5xx: a.errors5xx,
        errors4xx: a.errors4xx,
        avgMs: Number((a.totalMs / a.count).toFixed(1)),
        p95Ms: Number(p95.toFixed(1)),
        maxMs: Number(a.maxMs.toFixed(1)),
        lastAt: a.lastAt,
      };
    });
    routes.sort((a, b) => b.count - a.count);
    const mem = process.memoryUsage();
    return {
      startedAt: new Date(this.startedAt).toISOString(),
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      memoryMb: {
        rss: Number((mem.rss / 1048576).toFixed(1)),
        heapUsed: Number((mem.heapUsed / 1048576).toFixed(1)),
      },
      totalRequests: routes.reduce((s, r) => s + r.count, 0),
      total5xx: routes.reduce((s, r) => s + r.errors5xx, 0),
      routes,
      recentErrors: this.errors.slice(0, 50),
    };
  }
}

export const defaultMonitoring = new MonitoringService();
