import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  createSensitivePathGuardMiddleware,
  isSensitivePathRequest,
} from '../server.ts';
import {
  DistributedRateLimiter,
  validateAnalyzeBody,
  validateForecastEvaluationBody,
  validateOrderBody,
  validatePasscodeBody,
  validateSettingsPatch,
} from '../src/server/middleware/validation.ts';
import {
  AuthConfigurationError,
  AuthService,
  validateAdminPasscodeStrength,
  validateSessionSecretStrength,
} from '../src/server/services/auth/authService.ts';
import { AppStore, createInitialStore } from '../src/server/services/storage/appStore.ts';
import {
  JsonFilePersistenceAdapter,
  PersistenceError,
} from '../src/server/services/storage/persistenceAdapter.ts';
import {
  loadEnvFiles,
  verifyServerEnvBeforeBoot,
} from '../src/server/config/loadEnv.ts';
import { resolvePostgresSslConfig } from '../src/server/services/storage/postgresAdapter.ts';
import { redactSensitiveText, sanitizeExternalError } from '../src/server/utils/redact.ts';

test('Les validateurs API rejettent les entrées invalides et acceptent les charges utiles conformes', () => {
  assert.equal(validateAnalyzeBody(null).ok, false);
  assert.equal(validateAnalyzeBody({ symbol: 'INVALID SYMBOL!' }).ok, false);
  assert.equal(
    validateAnalyzeBody({ symbol: 'snts.brvm', horizon: 'court_terme', focus: 'macro' }).ok,
    true
  );

  assert.equal(validateOrderBody({ symbol: 'SPX', side: 'HOLD', quantity: 10 }).ok, false);
  assert.equal(validateOrderBody({ symbol: 'SPX', side: 'ACHAT', quantity: -5 }).ok, false);
  assert.equal(validateOrderBody({ symbol: 'SPX', side: 'ACHAT', quantity: 2 }).ok, true);

  assert.equal(validateSettingsPatch({ cacheTtlSeconds: 5 }).ok, false);
  assert.equal(validateSettingsPatch({ marketProviderMode: 'invalid' }).ok, false);
  assert.equal(validateSettingsPatch({ cacheTtlSeconds: 120 }).ok, true);

  assert.equal(validatePasscodeBody({ passcode: '123' }).ok, false);
  assert.equal(
    validatePasscodeBody({ passcode: 'secret-pass-2026', setupToken: 'tok-init-01' }).ok,
    true
  );

  assert.equal(validateForecastEvaluationBody({ observedPrice: 0 }).ok, false);
  assert.equal(
    validateForecastEvaluationBody({ observedPrice: 612.5, evaluationNote: 'Clôture réelle' }).ok,
    true
  );
});

test('AuthService exige un SESSION_SECRET fort en production sans jamais générer de clé temporaire', () => {
  assert.throws(
    () => validateSessionSecretStrength(undefined, true),
    (err: unknown) => err instanceof AuthConfigurationError
  );
  assert.throws(
    () => validateSessionSecretStrength('too-short-secret', true),
    (err: unknown) => err instanceof AuthConfigurationError
  );
  assert.throws(
    () => validateSessionSecretStrength('changeme-changeme-changeme-changeme-1234', true),
    (err: unknown) => err instanceof AuthConfigurationError
  );
  assert.throws(
    () => validateSessionSecretStrength('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true),
    (err: unknown) => err instanceof AuthConfigurationError
  );

  const valid = validateSessionSecretStrength(
    '9f8e7d6c5b4a39281716151413121110!SecureKey#Prod',
    true
  );
  assert.ok(valid.length >= 32);
});

test('AuthService refuse tout bootstrap si BOOTSTRAP_SETUP_TOKEN est absent, trop court en prod ou incorrect', async () => {
  const prevEnvPass = process.env.ADMIN_PASSCODE;
  const prevSetupToken = process.env.BOOTSTRAP_SETUP_TOKEN;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowJson = process.env.ALLOW_LOCAL_JSON_STORE;
  delete process.env.ADMIN_PASSCODE;
  delete process.env.BOOTSTRAP_SETUP_TOKEN;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-auth-'));
  try {
    const storeFile = path.join(tmpDir, 'store.json');
    const store = new AppStore(new JsonFilePersistenceAdapter(storeFile));
    const auth = new AuthService(store);

    // 1. Hors production sans ADMIN_PASSCODE ni BOOTSTRAP_SETUP_TOKEN => claim unique autorisé sans jeton
    delete process.env.NODE_ENV;
    const statusDevUnconfigured = await auth.getAuthStatus();
    assert.equal(statusDevUnconfigured.requiresSetupToken, false);
    assert.equal(statusDevUnconfigured.canClaimWithoutToken, true);
    assert.equal(statusDevUnconfigured.bootstrapConfigured, false);

    // 2. En production sans BOOTSTRAP_SETUP_TOKEN => refus strict
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_LOCAL_JSON_STORE = 'true';
    const statusProdUnconfigured = await auth.getAuthStatus();
    assert.equal(statusProdUnconfigured.requiresSetupToken, true);
    assert.equal(statusProdUnconfigured.canClaimWithoutToken, false);

    const noServerToken = await auth.bootstrapPasscode('Operateur-BRVM-2026!', 'n-importe-quoi');
    assert.equal(noServerToken.ok, false);
    if (!noServerToken.ok) {
      assert.equal(noServerToken.code, 'BOOTSTRAP_TOKEN_UNCONFIGURED');
    }

    // 3. En production, BOOTSTRAP_SETUP_TOKEN < 16 caractères => refus strict
    process.env.BOOTSTRAP_SETUP_TOKEN = 'short-token';
    const weakToken = await auth.bootstrapPasscode('Operateur-BRVM-2026!', 'short-token');
    assert.equal(weakToken.ok, false);
    if (!weakToken.ok) {
      assert.equal(weakToken.code, 'BOOTSTRAP_TOKEN_UNCONFIGURED');
    }

    // 4. Jeton valide côté serveur
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowJson === undefined) delete process.env.ALLOW_LOCAL_JSON_STORE;
    else process.env.ALLOW_LOCAL_JSON_STORE = prevAllowJson;
    process.env.BOOTSTRAP_SETUP_TOKEN = 'setup-init-token-987654';

    const statusReady = await auth.getAuthStatus();
    assert.equal(statusReady.bootstrapConfigured, true);

    // Bootstrap sans jeton dans le corps => refusé
    const missingToken = await auth.bootstrapPasscode('Operateur-BRVM-2026!');
    assert.equal(missingToken.ok, false);
    if (!missingToken.ok) assert.equal(missingToken.code, 'INVALID_SETUP_TOKEN');

    // Bootstrap avec mauvais jeton => refusé
    const wrongToken = await auth.bootstrapPasscode('Operateur-BRVM-2026!', 'wrong-token-123');
    assert.equal(wrongToken.ok, false);
    if (!wrongToken.ok) assert.equal(wrongToken.code, 'INVALID_SETUP_TOKEN');

    // Bootstrap avec code trop court (< 12 car.) => refusé
    const shortBoot = await auth.bootstrapPasscode('Court-123', 'setup-init-token-987654');
    assert.equal(shortBoot.ok, false);
    if (!shortBoot.ok) assert.equal(shortBoot.code, 'WEAK_PASSCODE');

    // Bootstrap valide
    const boot = await auth.bootstrapPasscode('Operateur-BRVM-2026!', 'setup-init-token-987654');
    assert.equal(boot.ok, true);
    if (!boot.ok) throw new Error('Bootstrap attendu valide');

    // Un second bootstrap doit échouer
    const secondBoot = await auth.bootstrapPasscode('Autre-Code-Sec-2026!', 'setup-init-token-987654');
    assert.equal(secondBoot.ok, false);
    if (!secondBoot.ok) assert.equal(secondBoot.code, 'ALREADY_INITIALIZED');

    const status = await auth.getAuthStatus(boot.token);
    assert.equal(status.authenticated, true);
    assert.equal(status.needsBootstrap, false);
    assert.equal(status.authMode, 'claimed_hash');

    const badLogin = await auth.login('mauvais-code-long');
    assert.equal(badLogin.ok, false);

    const okLogin = await auth.login('Operateur-BRVM-2026!');
    assert.equal(okLogin.ok, true);
    if (!okLogin.ok) throw new Error('Login attendu valide');

    // Révocation unitaire persistée
    await auth.revokeToken(boot.token);
    assert.equal(await auth.verifyToken(boot.token), null);

    // Révocation globale (logout-all)
    assert.ok(await auth.verifyToken(okLogin.token));
    const newVersion = await auth.revokeAllSessions();
    assert.equal(newVersion, 2);
    assert.equal(await auth.verifyToken(okLogin.token), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevEnvPass !== undefined) process.env.ADMIN_PASSCODE = prevEnvPass;
    if (prevSetupToken === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
    else process.env.BOOTSTRAP_SETUP_TOKEN = prevSetupToken;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowJson === undefined) delete process.env.ALLOW_LOCAL_JSON_STORE;
    else process.env.ALLOW_LOCAL_JSON_STORE = prevAllowJson;
  }
});

test('resolvePostgresSslConfig impose rejectUnauthorized=true sur hôtes distants/Supabase et supporte PGSSLROOTCERT_PEM', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevPem = process.env.PGSSLROOTCERT_PEM;
  const prevInsecure = process.env.ALLOW_INSECURE_PG_SSL;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_INSECURE_PG_SSL;
    process.env.PGSSLROOTCERT_PEM = '-----BEGIN CERTIFICATE-----\\nTESTCA\\n-----END CERTIFICATE-----';

    const supaSsl = resolvePostgresSslConfig('postgresql://user:pass@db.proj.supabase.co:5432/postgres');
    assert.equal(typeof supaSsl, 'object');
    if (supaSsl && typeof supaSsl === 'object') {
      assert.equal(supaSsl.rejectUnauthorized, true);
      assert.ok(supaSsl.ca?.includes('\nTESTCA\n'));
    }

    // Même si ALLOW_INSECURE_PG_SSL=true est présent en production, rejectUnauthorized reste true
    process.env.ALLOW_INSECURE_PG_SSL = 'true';
    const prodEnforced = resolvePostgresSslConfig('postgresql://user:pass@db.neon.tech:5432/app');
    assert.equal(typeof prodEnforced, 'object');
    if (prodEnforced && typeof prodEnforced === 'object') {
      assert.equal(prodEnforced.rejectUnauthorized, true);
    }

    delete process.env.PGSSLROOTCERT_PEM;
    const localNonSsl = resolvePostgresSslConfig('postgresql://user:pass@127.0.0.1:5432/app');
    assert.equal(localNonSsl, undefined);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevPem === undefined) delete process.env.PGSSLROOTCERT_PEM;
    else process.env.PGSSLROOTCERT_PEM = prevPem;
    if (prevInsecure === undefined) delete process.env.ALLOW_INSECURE_PG_SSL;
    else process.env.ALLOW_INSECURE_PG_SSL = prevInsecure;
  }
});

test('DistributedRateLimiter fail-closed (HTTP 503) en production si PostgreSQL est indisponible', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevLocal = process.env.ALLOW_LOCAL_JSON_STORE;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_LOCAL_JSON_STORE;

    const fakeStore = {
      consumeRateLimit: async () => null,
      getStorageInfo: () => ({ backend: 'json_dev_only' }),
    } as unknown as AppStore;

    const limiter = new DistributedRateLimiter('ai', 60, 10, 'Trop de requêtes', fakeStore);
    const req = { ip: '203.0.113.10', socket: { remoteAddress: '203.0.113.10' } } as Request;
    let statusCode = 0;
    let payload: unknown = null;
    let nextCalled = false;

    const res = {
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: (body: unknown) => {
        payload = body;
        return res;
      },
    } as unknown as Response;
    const next: NextFunction = () => {
      nextCalled = true;
    };

    await limiter.middleware(req, res, next);
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 503);
    assert.equal((payload as { code?: string }).code, 'RATE_LIMITER_UNAVAILABLE');
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevLocal === undefined) delete process.env.ALLOW_LOCAL_JSON_STORE;
    else process.env.ALLOW_LOCAL_JSON_STORE = prevLocal;
  }
});

test('JsonFilePersistenceAdapter refuse la persistance JSON en production sans opt-in explicite', async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevAllow = process.env.ALLOW_LOCAL_JSON_STORE;
  process.env.NODE_ENV = 'production';
  delete process.env.ALLOW_LOCAL_JSON_STORE;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-prod-'));
  try {
    const adapter = new JsonFilePersistenceAdapter(path.join(tmpDir, 'store.json'));
    await assert.rejects(
      () => adapter.load(createInitialStore),
      (err: unknown) => err instanceof PersistenceError
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevAllow !== undefined) process.env.ALLOW_LOCAL_JSON_STORE = prevAllow;
  }
});

test('redactSensitiveText et sanitizeExternalError masquent les clés API (Anthropic, Google, Alpha, FX) et identifiants PostgreSQL', () => {
  const raw =
    'GET https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=SPY&apikey=ALPHA_SECRET_999 failed ' +
    'and https://v6.exchangerate-api.com/v6/fx_live_token_abc123/latest/USD ' +
    'and sk-ant-api03-secret1234567890abcdef and AIzaSyDummyGoogleApiKey1234567890123 ' +
    'and x-api-key: secretHeaderVal999 ' +
    'and postgres://admin:SuperDbPass!@db.example.com:5432/marketmind Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig';

  const sanitized = sanitizeExternalError(new Error(raw), 'fallback', ['ALPHA_SECRET_999']);
  assert.ok(!sanitized.message.includes('ALPHA_SECRET_999'));
  assert.ok(!sanitized.message.includes('fx_live_token_abc123'));
  assert.ok(!sanitized.message.includes('sk-ant-api03-secret'));
  assert.ok(!sanitized.message.includes('AIzaSyDummyGoogleApiKey'));
  assert.ok(!sanitized.message.includes('secretHeaderVal999'));
  assert.ok(!sanitized.message.includes('SuperDbPass!'));
  assert.ok(!sanitized.message.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(redactSensitiveText(raw).includes('[REDACTED]'));
});

test('bootstrapRuntimeServices charge .env et .env.local AVANT d instancier AppStore et sélectionne PostgresPersistenceAdapter en local', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevSessionSecret = process.env.SESSION_SECRET;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevNodeEnv = process.env.NODE_ENV;

  delete process.env.DATABASE_URL;
  delete process.env.SESSION_SECRET;
  delete process.env.GEMINI_API_KEY;
  process.env.NODE_ENV = 'development';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-envlocal-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'GEMINI_API_KEY="from_base_env"\n',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'DATABASE_URL="postgres://devuser:devpass@127.0.0.1:5432/marketmind_dev"',
        'SESSION_SECRET="8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d!LocalDevKey"',
        'GEMINI_API_KEY="AIzaSyLocalOverrideKey1234567890123"',
      ].join('\n'),
      'utf-8'
    );

    const { bootstrapRuntimeServices } = await import('../server.ts');
    const { envReadiness, store, authService } = await bootstrapRuntimeServices(tmpDir);

    assert.deepEqual(envReadiness.loadedFiles, ['.env', '.env.local']);
    assert.equal(envReadiness.hasDatabaseUrl, true);
    assert.equal(envReadiness.hasSessionSecret, true);
    assert.equal(envReadiness.configuredProviders.gemini, true);
    assert.equal(process.env.GEMINI_API_KEY, 'AIzaSyLocalOverrideKey1234567890123');
    assert.equal(store.getStorageInfo().backend, 'postgresql_supabase');
    assert.ok(authService);

    await store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSessionSecret;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('loadEnvFiles et verifyServerEnvBeforeBoot respectent la priorité process.env > .env.local > .env (y compris en production)', () => {
  const keys = [
    'DATABASE_URL',
    'SESSION_SECRET',
    'GEMINI_API_KEY',
    'NEWS_API_KEY',
    'ANTHROPIC_API_KEY',
    'NODE_ENV',
    'ALLOW_LOCAL_JSON_STORE',
  ] as const;

  const backup = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-env-prio-'));

  const resetKeys = () => {
    for (const k of keys) delete process.env[k];
  };

  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      [
        'NEWS_API_KEY="news_only_in_env"',
        'GEMINI_API_KEY="gemini_from_env"',
        'DATABASE_URL="postgres://env:env@127.0.0.1:5432/from_env"',
        'SESSION_SECRET="session_from_env_minimum_32_characters_ok"',
      ].join('\n'),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'GEMINI_API_KEY="gemini_from_local"',
        'DATABASE_URL="postgres://local:local@127.0.0.1:5432/from_local"',
        'ANTHROPIC_API_KEY="sk-ant-from-local"',
      ].join('\n'),
      'utf-8'
    );

    // Cas 1, 2 et 3 en développement : process.env > .env.local > .env
    resetKeys();
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_URL = 'postgres://host:pass@127.0.0.1:5432/from_process_env';

    const devResult = loadEnvFiles(tmpDir);
    assert.deepEqual(devResult.loadedFiles, ['.env', '.env.local']);
    // 1. Présente uniquement dans .env
    assert.equal(process.env.NEWS_API_KEY, 'news_only_in_env');
    // 2. Présente dans .env et .env.local -> .env.local gagne
    assert.equal(process.env.GEMINI_API_KEY, 'gemini_from_local');
    // 3. Injectée dans process.env et présente dans .env + .env.local -> process.env gagne
    assert.equal(
      process.env.DATABASE_URL,
      'postgres://host:pass@127.0.0.1:5432/from_process_env'
    );

    // Cas 4a : Comportement en production avec secrets injectés par l'hébergeur dans process.env
    resetKeys();
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgres://prod:secret@db.prod.example.com:5432/prod_db';
    process.env.SESSION_SECRET = 'prod_host_secret_minimum_32_characters_123456';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-from-prod-host';

    const prodResult = verifyServerEnvBeforeBoot(tmpDir);
    assert.equal(prodResult.hasDatabaseUrl, true);
    assert.equal(prodResult.hasSessionSecret, true);
    assert.equal(
      process.env.DATABASE_URL,
      'postgres://prod:secret@db.prod.example.com:5432/prod_db'
    );
    assert.equal(
      process.env.SESSION_SECRET,
      'prod_host_secret_minimum_32_characters_123456'
    );
    assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-from-prod-host');
    assert.equal(process.env.NEWS_API_KEY, 'news_only_in_env');

    // Cas 4b : En production, verifyServerEnvBeforeBoot échoue si SESSION_SECRET ou DATABASE_URL manque
    const emptyProdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketmind-env-prod-empty-'));
    try {
      resetKeys();
      process.env.NODE_ENV = 'production';
      assert.throws(
        () => verifyServerEnvBeforeBoot(emptyProdDir),
        /SESSION_SECRET doit être chargé/i
      );

      process.env.SESSION_SECRET = 'prod_host_secret_minimum_32_characters_123456';
      assert.throws(
        () => verifyServerEnvBeforeBoot(emptyProdDir),
        /DATABASE_URL doit être chargé/i
      );
    } finally {
      fs.rmSync(emptyProdDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const k of keys) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  }
});

test('AuthService valide la robustesse de ADMIN_PASSCODE au démarrage et en production sans jamais exposer le secret', async () => {
  const prevPass = process.env.ADMIN_PASSCODE;
  const prevSession = process.env.SESSION_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevLocal = process.env.ALLOW_LOCAL_JSON_STORE;
  const prevDb = process.env.DATABASE_URL;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-admin-pass-'));
  try {
    // 1. Absence ou chaîne vide autorisée (repli vers bootstrap)
    assert.equal(validateAdminPasscodeStrength(undefined), undefined);
    assert.equal(validateAdminPasscodeStrength('   '), undefined);

    // 2. Codes faibles, trop courts, répétitifs ou prévisibles refusés sans jamais fuiter le secret
    const weakCandidates = [
      '1234',
      'Court-123!',
      'aaaaaaaaaaaa',
      'abcdefghijkl',
      '123456789012',
      'Abcdefghijkl',
      'Password2026!',
      'AdminSecure2026!',
      'MarketMind2026!',
      'GreensAdmin2026!',
      'Xy9999Zz8888!',
      'azerty123456!',
      'motdepasse2026!',
    ];

    for (const weak of weakCandidates) {
      assert.throws(
        () => validateAdminPasscodeStrength(weak),
        (err: unknown) =>
          err instanceof AuthConfigurationError && !err.message.includes(weak),
        `ADMIN_PASSCODE faible aurait dû être refusé sans fuite : ${weak}`
      );
    }

    // 3. Codes valides acceptés
    for (const strong of [
      'Ops-Brvm-Jse-2026!',
      'Virements-Securises-Afrique-2026',
      'Xy9#Pq2!Lm8$Rt4',
    ]) {
      assert.equal(validateAdminPasscodeStrength(strong), strong);
    }

    // 4. Démarrage en production avec ADMIN_PASSCODE faible -> refus immédiat via bootstrapRuntimeServices
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_LOCAL_JSON_STORE = 'true';
    process.env.SESSION_SECRET = '9f8e7d6c5b4a39281716151413121110!ProdSecKey';
    process.env.ADMIN_PASSCODE = 'admin12345678';

    const { bootstrapRuntimeServices } = await import('../server.ts');
    await assert.rejects(
      () => bootstrapRuntimeServices(tmpDir),
      (err: unknown) =>
        err instanceof AuthConfigurationError && !err.message.includes('admin12345678')
    );

    // 5. Démarrage en production avec ADMIN_PASSCODE robuste -> succès et connexion fonctionnelle
    process.env.ADMIN_PASSCODE = 'Ops-Brvm-Jse-2026!';
    const booted = await bootstrapRuntimeServices(tmpDir);
    const status = await booted.authService.getAuthStatus();
    assert.equal(status.authMode, 'env_passcode');
    assert.equal(status.needsBootstrap, false);

    const badLogin = await booted.authService.login('Mauvais-Code-Robuste-2026!');
    assert.equal(badLogin.ok, false);

    const okLogin = await booted.authService.login('Ops-Brvm-Jse-2026!');
    assert.equal(okLogin.ok, true);
    if (okLogin.ok) {
      const verified = await booted.authService.verifyToken(okLogin.token);
      assert.equal(verified?.role, 'admin');
    }
    await booted.store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevPass === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPass;
    if (prevSession === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSession;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevLocal === undefined) delete process.env.ALLOW_LOCAL_JSON_STORE;
    else process.env.ALLOW_LOCAL_JSON_STORE = prevLocal;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }
});

test('validateOrderBody rejette les quantités inférieures à 0,01 et redactSensitiveText masque password=/sk-', () => {
  assert.equal(validateOrderBody({ symbol: 'SPY', side: 'ACHAT', quantity: 0.00001 }).ok, false);
  assert.equal(validateOrderBody({ symbol: 'SPY', side: 'ACHAT', quantity: 0.01 }).ok, true);

  const sample =
    'Error calling https://api.example.com?password=SuperSecretPwd99&apikey=MYKEY123456 with sk-proj-abcdef1234567890abcdef ' +
    'and BOOTSTRAP_SETUP_TOKEN=TokenSecretExample123456 OPENAI_API_KEY=OpenAiFakeKey987654';
  const cleaned = redactSensitiveText(sample);
  assert.ok(!cleaned.includes('SuperSecretPwd99'));
  assert.ok(!cleaned.includes('MYKEY123456'));
  assert.ok(!cleaned.includes('sk-proj-abcdef'));
  assert.ok(!cleaned.includes('TokenSecretExample123456'));
  assert.ok(!cleaned.includes('OpenAiFakeKey987654'));
});

test('createSensitivePathGuardMiddleware bloque /.env*, /env.local, .git, .data et durcit les permissions POSIX 0600 de .env.local', async () => {
  // 1. Détection des chemins sensibles (y compris encodage %2e et traversée)
  for (const blocked of [
    '/.env',
    '/.env.local',
    '/env.local',
    '/.env.production',
    '/%2eenv.local',
    '/%252eenv.local',
    '/sub/.env.local',
    '/.git/config',
    '/.data/marketmind-store.json',
    '/package.json',
    '/private/cert.pem',
    '/foo/../.env.local',
  ]) {
    assert.equal(
      isSensitivePathRequest(blocked),
      true,
      `Le chemin sensible ${blocked} doit être bloqué`
    );
  }

  for (const allowed of [
    '/',
    '/api/auth/status',
    '/api/health',
    '/src/App.tsx',
    '/node_modules/.vite/deps/react.js',
  ]) {
    assert.equal(
      isSensitivePathRequest(allowed),
      false,
      `Le chemin applicatif ${allowed} ne doit pas être bloqué`
    );
  }

  // 2. Vérification HTTP réelle du middleware Express
  const app = express();
  app.use(createSensitivePathGuardMiddleware());
  app.get('*', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    for (const p of ['/.env.local', '/.env', '/env.local', '/%2eenv.local', '/.git/config']) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 403, `GET ${p} doit retourner HTTP 403`);
      assert.ok((res.headers.get('cache-control') ?? '').includes('no-store'));
    }

    const okRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(okRes.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }

  // 3. Durcissement automatique des permissions POSIX de .env.local -> 0600
  if (process.platform !== 'win32') {
    const prevBoot = process.env.BOOTSTRAP_SETUP_TOKEN;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-perm-'));
    try {
      const localEnvPath = path.join(tmpDir, '.env.local');
      fs.writeFileSync(localEnvPath, 'BOOTSTRAP_SETUP_TOKEN="TempPermCheckToken998877"\n', 'utf-8');
      fs.chmodSync(localEnvPath, 0o644);
      delete process.env.BOOTSTRAP_SETUP_TOKEN;

      loadEnvFiles(tmpDir);
      const modeAfter = fs.statSync(localEnvPath).mode & 0o777;
      assert.equal(modeAfter, 0o600);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevBoot === undefined) delete process.env.BOOTSTRAP_SETUP_TOKEN;
      else process.env.BOOTSTRAP_SETUP_TOKEN = prevBoot;
    }
  }
});

