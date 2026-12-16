import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

export interface LoadedEnvResult {
  loadedFiles: string[];
  hasDatabaseUrl: boolean;
  hasSessionSecret: boolean;
  configuredProviders: {
    gemini: boolean;
    marketData: boolean;
    news: boolean;
    fx: boolean;
  };
}

function hardenEnvFilePermissions(filePath: string): void {
  if (process.platform === 'win32') return;
  try {
    const stat = fs.statSync(filePath);
    if ((stat.mode & 0o077) !== 0) {
      fs.chmodSync(filePath, 0o600);
    }
  } catch {
    // Ignore sur système de fichiers en lecture seule
  }
}

export function loadEnvFiles(cwd = process.cwd()): LoadedEnvResult {
  const loadedFiles: string[] = [];
  const baseEnv = path.resolve(cwd, '.env');
  const localEnv = path.resolve(cwd, '.env.local');

  // Priorité stricte :
  // 1. Variables déjà présentes dans process.env (système / hébergeur) : priorité absolue.
  // 2. Variables de .env.local : priorité sur .env.
  // 3. Variables de .env : valeurs de secours.
  const mergedFromFiles: Record<string, string> = {};

  if (fs.existsSync(baseEnv)) {
    hardenEnvFilePermissions(baseEnv);
    Object.assign(mergedFromFiles, dotenv.parse(fs.readFileSync(baseEnv, 'utf-8')));
    loadedFiles.push('.env');
  }
  if (fs.existsSync(localEnv)) {
    hardenEnvFilePermissions(localEnv);
    Object.assign(mergedFromFiles, dotenv.parse(fs.readFileSync(localEnv, 'utf-8')));
    loadedFiles.push('.env.local');
  }

  for (const [key, value] of Object.entries(mergedFromFiles)) {
    if (!Object.prototype.hasOwnProperty.call(process.env, key) || process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return inspectEnvReadiness(loadedFiles);
}

export function inspectEnvReadiness(loadedFiles: string[] = []): LoadedEnvResult {
  const geminiPrimary = process.env.GEMINI_API_KEY?.trim();
  const geminiAlias = process.env.MY_GEMINI_API_KEY?.trim();
  return {
    loadedFiles,
    hasDatabaseUrl: Boolean(process.env.DATABASE_URL?.trim()),
    hasSessionSecret: Boolean(process.env.SESSION_SECRET?.trim()),
    configuredProviders: {
      gemini: Boolean(
        (geminiPrimary && geminiPrimary !== 'MY_GEMINI_API_KEY') ||
          (geminiAlias && geminiAlias !== 'MY_GEMINI_API_KEY')
      ),
      marketData: Boolean(process.env.MARKET_DATA_API_KEY?.trim()),
      news: Boolean(process.env.NEWS_API_KEY?.trim()),
      fx: Boolean(process.env.FX_API_KEY?.trim()),
    },
  };
}

export function verifyServerEnvBeforeBoot(cwd = process.cwd()): LoadedEnvResult {
  const readiness = loadEnvFiles(cwd);
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && !readiness.hasSessionSecret) {
    throw new Error(
      'Configuration invalide : SESSION_SECRET doit être chargé avant l’initialisation des services en production.'
    );
  }
  if (isProd && !readiness.hasDatabaseUrl && process.env.ALLOW_LOCAL_JSON_STORE !== 'true') {
    throw new Error(
      'Configuration invalide : DATABASE_URL doit être chargé avant l’initialisation des services en production.'
    );
  }

  return readiness;
}
