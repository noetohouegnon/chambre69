import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { verifyServerEnvBeforeBoot } from './src/server/config/loadEnv.ts';
import { redactSensitiveText } from './src/server/utils/redact.ts';

export function parseTrustProxyHops(): number {
  const raw = process.env.TRUST_PROXY_HOPS?.trim();
  if (!raw) return 0;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
    throw new Error(
      'TRUST_PROXY_HOPS invalide : doit être un entier compris entre 0 et 5.'
    );
  }
  return parsed;
}

export function isSameOriginMutation(req: express.Request, trustProxyHops = 0): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const fetchSite = req.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite === 'cross-site') {
    return false;
  }

  const hostHeader = (
    (trustProxyHops > 0 ? req.get('x-forwarded-host') : undefined) ||
    req.get('host') ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  let appUrlHost = '';
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      appUrlHost = new URL(appUrl).host.toLowerCase();
    } catch {
      // Ignore APP_URL invalide
    }
  }

  const matchesAllowedHost = (candidateHeader: string): boolean => {
    try {
      const candidateHost = new URL(candidateHeader).host.toLowerCase();
      if (hostHeader && candidateHost === hostHeader) return true;
      if (appUrlHost && candidateHost === appUrlHost) return true;
      return false;
    } catch {
      return false;
    }
  };

  const originHeader = req.get('origin');
  if (originHeader) {
    return matchesAllowedHost(originHeader);
  }

  const refererHeader = req.get('referer');
  if (refererHeader) {
    return matchesAllowedHost(refererHeader);
  }

  return true;
}

function resolveCorrelationId(req: express.Request): string {
  const incoming = req.get('x-request-id')?.trim();
  if (incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

const SENSITIVE_EXACT_SEGMENTS = new Set([
  'env.local',
  '.git',
  '.svn',
  '.hg',
  '.data',
  '.ssh',
  '.npmrc',
  '.pypirc',
  '.netrc',
  '.dockerenv',
  '.htaccess',
  '.htpasswd',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'metadata.json',
  '..',
]);

const SENSITIVE_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.crt', '.sqlite', '.sqlite3', '.db'];

export function isSensitivePathRequest(rawUrlOrPath: string): boolean {
  const rawPath = (rawUrlOrPath.split(/[?#]/, 1)[0] ?? '/').replace(/\\/g, '/');
  if (rawPath.includes('\0')) return true;

  let decoded = rawPath;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next.includes('\0')) return true;
      if (next === decoded) break;
      decoded = next;
    } catch {
      return true;
    }
  }

  const normalized = decoded.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  for (const segment of segments) {
    const lower = segment.toLowerCase();
    if (lower.startsWith('.env') || SENSITIVE_EXACT_SEGMENTS.has(lower)) {
      return true;
    }
    if (SENSITIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) {
      return true;
    }
  }

  return false;
}

export function createSensitivePathGuardMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    const target = req.originalUrl || req.url || req.path || '/';
    if (isSensitivePathRequest(target) || isSensitivePathRequest(req.path || '/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.status(403).json({
        error: 'Accès refusé.',
        code: 'FORBIDDEN_PATH',
      });
      return;
    }
    next();
  };
}

export async function bootstrapRuntimeServices(cwd = process.cwd()) {
  // 1. Charger impérativement .env et .env.local AVANT toute importation/instanciation de store/auth/router
  const envReadiness = verifyServerEnvBeforeBoot(cwd);

  // 2. Imports dynamiques après injection complète de process.env
  const [
    { createAppStore },
    { AuthService },
    { createApiRouter },
    { MarketSurveillanceService },
  ] = await Promise.all([
    import('./src/server/services/storage/appStore.ts'),
    import('./src/server/services/auth/authService.ts'),
    import('./src/server/routes/api.ts'),
    import('./src/server/services/surveillance/marketSurveillanceService.ts'),
  ]);

  const store = createAppStore();
  const storageInfo = store.getStorageInfo();
  if (envReadiness.hasDatabaseUrl && storageInfo.backend !== 'postgresql_supabase') {
    throw new Error(
      'Incohérence critique : DATABASE_URL est défini mais l’adaptateur PostgreSQL n’a pas été sélectionné.'
    );
  }

  const authService = new AuthService(store);
  const surveillanceService = new MarketSurveillanceService(
    path.resolve(cwd, '.data/greens-surveillance.json')
  );
  return { envReadiness, store, authService, createApiRouter, surveillanceService };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  const { store, authService, createApiRouter, surveillanceService } =
    await bootstrapRuntimeServices();

  // Fail-fast au démarrage sur persistance PostgreSQL
  await store.init();
  const dbHealth = await store.verifyConnection();
  if (!dbHealth.ok) {
    throw new Error(
      `Échec de vérification de la base de données au démarrage : ${dbHealth.error ?? 'connexion impossible'}`
    );
  }

  const trustProxyHops = parseTrustProxyHops();
  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const correlationId = resolveCorrelationId(req);
    (req as express.Request & { correlationId?: string }).correlationId = correlationId;
    res.setHeader('X-Request-Id', correlationId);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    if (isProd) {
      const forwardedHttps =
        trustProxyHops > 0 && req.get('x-forwarded-proto') === 'https';
      if (req.secure || forwardedHttps) {
        res.setHeader(
          'Strict-Transport-Security',
          'max-age=31536000; includeSubDomains'
        );
      }
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: https:",
          "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
        ].join('; ')
      );
    }
    next();
  });

  app.use(createSensitivePathGuardMiddleware());

  // Mesure des temps de réponse et des erreurs par route API (surveillance technique)
  const { defaultMonitoring } = await import('./src/server/services/monitoring/monitoringService.ts');
  app.use('/api', (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const routePath = (req as express.Request & { route?: { path?: string } }).route?.path;
      const label = `${req.method} /api${routePath ?? req.path}`;
      defaultMonitoring.recordRequest(label, res.statusCode, ms);
      if (res.statusCode >= 500) {
        defaultMonitoring.recordError({
          route: label,
          status: res.statusCode,
          message: res.statusMessage || 'Erreur serveur',
          correlationId: (req as express.Request & { correlationId?: string }).correlationId,
        });
      }
    });
    next();
  });

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    if (!isSameOriginMutation(req, trustProxyHops)) {
      res.status(403).json({
        error: 'Origine HTTP non autorisée pour cette requête.',
        code: 'ORIGIN_MISMATCH',
      });
      return;
    }
    next();
  });

  // Import CSV OHLCV : corps jusqu'à 2 Mo (le validateur limite le CSV à 1,5 Mo) ; 256 Ko ailleurs.
  app.use('/api/markets/import-csv', express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '256kb' }));

  // Routes API strictement côté serveur
  app.use('/api', createApiRouter({ store, authService, surveillanceService }));
  surveillanceService.start();

  // Gestionnaire d'erreurs API centralisé avec rédaction et correlationId
  app.use(
    '/api',
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const correlationId =
        (req as express.Request & { correlationId?: string }).correlationId ?? resolveCorrelationId(req);
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const safeMessage = redactSensitiveText(
        err instanceof Error ? err.message : 'Erreur interne du serveur API Greens.'
      );
      if (!res.headersSent) {
        res.status(status).json({
          error: safeMessage,
          code: status === 400 ? 'BAD_REQUEST' : 'INTERNAL_SERVER_ERROR',
          correlationId,
        });
      }
    }
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  // Filet de sécurité global Express
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const correlationId =
        (req as express.Request & { correlationId?: string }).correlationId ?? resolveCorrelationId(req);
      const safeMessage = redactSensitiveText(
        err instanceof Error ? err.message : 'Erreur interne Greens.'
      );
      if (!res.headersSent) {
        res.status(500).json({ error: safeMessage, correlationId });
      }
    }
  );

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(
      `Greens démarré sur http://0.0.0.0:${port} (stockage: ${store.getStorageInfo().backend}, trustProxy=${trustProxyHops})`
    );
  });

  const shutdown = async () => {
    surveillanceService.stop();
    server.close(async () => {
      await store.close().catch(() => {});
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

const isExecutedDirectly =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(import.meta.filename ?? '').toLowerCase();

if (isExecutedDirectly) {
  startServer().catch((err) => {
    const safeMsg = redactSensitiveText(err instanceof Error ? err.message : String(err));
    console.error('Échec du démarrage du serveur Greens:', safeMsg);
    process.exit(1);
  });
}
