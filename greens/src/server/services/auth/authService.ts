import crypto from 'crypto';
import { promisify } from 'util';
import type { AuthStatusPayload } from '../../../shared/types.ts';
import type { AppStore } from '../storage/appStore.ts';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: crypto.ScryptOptions
) => Promise<Buffer>;

export interface TokenPayload {
  sub: 'admin';
  role: 'admin';
  jti: string;
  ver: number;
  iat: number;
  exp: number;
}

export class AuthConfigurationError extends Error {
  readonly code = 'AUTH_CONFIG_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'AuthConfigurationError';
  }
}

const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24h
const ALLOWED_TOKEN_KEYS = new Set(['sub', 'role', 'jti', 'ver', 'iat', 'exp']);
const VALID_JTI_REGEX = /^[a-f0-9]{24}$/;
const SCRYPT_OPTIONS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };

const WEAK_SECRET_PATTERNS = [
  /^my_/i,
  /^changeme/i,
  /^secret/i,
  /^password/i,
  /^default/i,
  /^test/i,
  /^admin/i,
  /^marketmind/i,
  /^greens/i,
  /^bootstrap/i,
  /^123456/,
];

export function validateSessionSecretStrength(
  envSecret: string | undefined,
  isProduction: boolean
): Buffer {
  const trimmed = envSecret?.trim() ?? '';

  if (trimmed.length === 0) {
    if (isProduction) {
      throw new AuthConfigurationError(
        'Configuration invalide : SESSION_SECRET est obligatoire en production (minimum 32 caractères aléatoires). Aucune clé temporaire n’est générée automatiquement.'
      );
    }
    return crypto.randomBytes(32);
  }

  if (trimmed.length < 32) {
    throw new AuthConfigurationError(
      'Configuration invalide : SESSION_SECRET doit contenir au moins 32 caractères.'
    );
  }

  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < 10) {
    throw new AuthConfigurationError(
      'Configuration invalide : SESSION_SECRET présente une entropie insuffisante (caractères trop répétitifs).'
    );
  }

  if (WEAK_SECRET_PATTERNS.some((re) => re.test(trimmed))) {
    throw new AuthConfigurationError(
      'Configuration invalide : SESSION_SECRET utilise un motif de démonstration ou prévisible.'
    );
  }

  return Buffer.from(trimmed, 'utf-8');
}

export function validateBootstrapSetupTokenStrength(
  rawToken: string | undefined,
  isProduction: boolean
): { ok: true; token: string } | { ok: false; error: string } {
  const trimmed = rawToken?.trim() ?? '';
  if (!trimmed) {
    return {
      ok: false,
      error:
        'Initialisation administrateur refusée : BOOTSTRAP_SETUP_TOKEN est obligatoire et doit être configuré côté serveur (Settings > Secrets ou .env.local).',
    };
  }
  if (isProduction && trimmed.length < 16) {
    return {
      ok: false,
      error:
        'Initialisation refusée : BOOTSTRAP_SETUP_TOKEN doit contenir au moins 16 caractères en production.',
    };
  }
  if (isProduction && (new Set(trimmed).size < 6 || WEAK_SECRET_PATTERNS.some((re) => re.test(trimmed)))) {
    return {
      ok: false,
      error:
        'Initialisation refusée : BOOTSTRAP_SETUP_TOKEN présente une entropie insuffisante ou un motif prévisible.',
    };
  }
  return { ok: true, token: trimmed };
}

const WEAK_PASSCODE_PATTERNS = [
  /^admin/i,
  /admin123/i,
  /^root/i,
  /^secret/i,
  /^test/i,
  /^demo/i,
  /^marketmind/i,
  /^greens/i,
  /password/i,
  /passcode/i,
  /motdepasse/i,
  /changeme/i,
  /default/i,
  /azerty/i,
  /qwerty/i,
  /letmein/i,
  /welcome/i,
  /123456/,
  /654321/,
  /000000/,
  /111111/,
  /abcdef/i,
];

export function evaluatePasscodeStrength(passcode: string): { ok: true } | { ok: false; error: string } {
  if (passcode.length < 12 || passcode.length > 128) {
    return {
      ok: false,
      error: 'Le code d’accès opérateur doit contenir entre 12 et 128 caractères.',
    };
  }

  const trimmed = passcode.trim();
  if (trimmed.length < 12) {
    return {
      ok: false,
      error: 'Le code d’accès opérateur doit contenir au moins 12 caractères utiles.',
    };
  }

  if (new Set(trimmed).size < 6) {
    return {
      ok: false,
      error: 'Le code d’accès manque de complexité (caractères trop répétitifs).',
    };
  }

  if (/(.)\1{3,}/.test(trimmed)) {
    return {
      ok: false,
      error: 'Le code d’accès ne doit pas contenir plus de 3 caractères identiques consécutifs.',
    };
  }

  if (WEAK_PASSCODE_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      ok: false,
      error: 'Le code d’accès utilise un mot ou motif faible ou prévisible.',
    };
  }

  const categories = [
    /[a-z]/.test(trimmed),
    /[A-Z]/.test(trimmed),
    /[0-9]/.test(trimmed),
    /[^A-Za-z0-9]/.test(trimmed),
  ].filter(Boolean).length;

  const minCategories = trimmed.length >= 16 ? 2 : 3;
  if (categories < minCategories) {
    return {
      ok: false,
      error:
        'Le code d’accès doit combiner plusieurs types de caractères (majuscules, minuscules, chiffres ou symboles).',
    };
  }

  return { ok: true };
}

export function validateAdminPasscodeStrength(envPasscode: string | undefined): string | undefined {
  const trimmed = envPasscode?.trim();
  if (!trimmed) return undefined;

  const verdict = evaluatePasscodeStrength(trimmed);
  if (!verdict.ok) {
    throw new AuthConfigurationError(
      `Configuration invalide : ADMIN_PASSCODE refusé (${verdict.error})`
    );
  }
  return trimmed;
}

export class AuthService {
  private readonly store: AppStore;
  private readonly signingKey: Buffer;
  private readonly startupPasscode?: string;
  private readonly failedAttemptsByClient = new Map<string, { count: number; lastAttemptMs: number }>();

  constructor(store: AppStore) {
    this.store = store;
    const isProduction = process.env.NODE_ENV === 'production';
    this.signingKey = validateSessionSecretStrength(process.env.SESSION_SECRET, isProduction);
    this.startupPasscode = validateAdminPasscodeStrength(process.env.ADMIN_PASSCODE);
  }

  private getEnvPasscode(): string | undefined {
    const validated = validateAdminPasscodeStrength(process.env.ADMIN_PASSCODE);
    return validated ?? (process.env.ADMIN_PASSCODE === undefined ? undefined : this.startupPasscode);
  }

  private getRequiredBootstrapSetupToken(): string | undefined {
    const val = process.env.BOOTSTRAP_SETUP_TOKEN?.trim();
    return val && val.length > 0 ? val : undefined;
  }

  private async hashPasscode(passcode: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = await scryptAsync(passcode, salt, 64, SCRYPT_OPTIONS);
    return `v2:${salt}:${derived.toString('hex')}`;
  }

  private async verifyScryptHash(passcode: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split(':');
    if (parts.length === 3 && parts[0] === 'v2') {
      const [, salt, hexHash] = parts;
      if (!salt || !hexHash) return false;
      const expected = Buffer.from(hexHash, 'hex');
      const actual = await scryptAsync(passcode, salt, 64, SCRYPT_OPTIONS);
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    }
    if (parts.length === 2) {
      const [salt, hexHash] = parts;
      if (!salt || !hexHash) return false;
      const expected = Buffer.from(hexHash, 'hex');
      const actual = await scryptAsync(passcode, salt, 64);
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    }
    return false;
  }

  private verifyConstantTimeText(input: string, target: string): boolean {
    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(target).digest();
    return crypto.timingSafeEqual(a, b);
  }

  private async applyFailureBackoff(clientKey: string): Promise<void> {
    const now = Date.now();
    const prev = this.failedAttemptsByClient.get(clientKey);
    const activeCount = prev && now - prev.lastAttemptMs < 15 * 60 * 1000 ? prev.count + 1 : 1;
    if (this.failedAttemptsByClient.size >= 500) {
      const oldestKey = this.failedAttemptsByClient.keys().next().value;
      if (oldestKey) this.failedAttemptsByClient.delete(oldestKey);
    }
    this.failedAttemptsByClient.set(clientKey, { count: activeCount, lastAttemptMs: now });
    if (activeCount >= 3) {
      const delayMs = Math.min(1000, (activeCount - 2) * 150);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  private clearFailureBackoff(clientKey: string): void {
    this.failedAttemptsByClient.delete(clientKey);
  }

  async getAuthStatus(token?: string): Promise<AuthStatusPayload> {
    const envPasscode = this.getEnvPasscode();
    const bootstrapToken = this.getRequiredBootstrapSetupToken();
    const isProduction = process.env.NODE_ENV === 'production';
    const [claimedHash, sessionControl] = await Promise.all([
      this.store.getClaimedPasscodeHash(),
      this.store.getSessionControl(),
    ]);

    const authMode: AuthStatusPayload['authMode'] = envPasscode
      ? 'env_passcode'
      : claimedHash
        ? 'claimed_hash'
        : 'unconfigured';

    const needsBootstrap = authMode === 'unconfigured';
    const requiresSetupToken = needsBootstrap && (Boolean(bootstrapToken) || isProduction);
    const canClaimWithoutToken = needsBootstrap && !bootstrapToken && !isProduction;

    const verified = token ? await this.verifyToken(token) : null;

    return {
      authenticated: Boolean(verified),
      needsBootstrap,
      requiresSetupToken,
      bootstrapConfigured: Boolean(bootstrapToken),
      adminPasscodeConfigured: Boolean(envPasscode),
      canClaimWithoutToken,
      isProduction,
      authMode,
      sessionVersion: sessionControl.sessionVersion,
      ...(verified ? { user: { role: 'admin' as const } } : {}),
    };
  }

  async bootstrapPasscode(
    passcode: string,
    setupToken?: string,
    clientKey = 'default'
  ): Promise<
    | { ok: true; token: string }
    | {
        ok: false;
        error: string;
        code:
          | 'ENV_PASSCODE_SET'
          | 'BOOTSTRAP_TOKEN_UNCONFIGURED'
          | 'INVALID_SETUP_TOKEN'
          | 'WEAK_PASSCODE'
          | 'ALREADY_INITIALIZED';
      }
  > {
    if (this.getEnvPasscode()) {
      return {
        ok: false,
        code: 'ENV_PASSCODE_SET',
        error:
          'Configuration initiale désactivée : ADMIN_PASSCODE est déjà défini côté serveur. Connectez-vous directement avec ce code.',
      };
    }

    const isProduction = process.env.NODE_ENV === 'production';
    const configuredSetupToken = this.getRequiredBootstrapSetupToken();
    const mustVerifyToken = isProduction || Boolean(configuredSetupToken);

    if (mustVerifyToken) {
      const tokenCheck = validateBootstrapSetupTokenStrength(
        process.env.BOOTSTRAP_SETUP_TOKEN,
        isProduction
      );
      if (!tokenCheck.ok) {
        return {
          ok: false,
          code: 'BOOTSTRAP_TOKEN_UNCONFIGURED',
          error: tokenCheck.error,
        };
      }

      if (!setupToken || !this.verifyConstantTimeText(setupToken.trim(), tokenCheck.token)) {
        await this.applyFailureBackoff(`bootstrap:${clientKey}`);
        return {
          ok: false,
          code: 'INVALID_SETUP_TOKEN',
          error: 'Jeton d’initialisation de secours (BOOTSTRAP_SETUP_TOKEN) manquant ou incorrect.',
        };
      }
      this.clearFailureBackoff(`bootstrap:${clientKey}`);
    }

    const strength = evaluatePasscodeStrength(passcode);
    if (!strength.ok) {
      return {
        ok: false,
        code: 'WEAK_PASSCODE',
        error: strength.error,
      };
    }

    const hash = await this.hashPasscode(passcode);
    const claimed = await this.store.claimPasscodeHashIfUnset(hash, new Date().toISOString());
    if (!claimed) {
      return {
        ok: false,
        code: 'ALREADY_INITIALIZED',
        error: 'Le code d’accès administrateur a déjà été initialisé.',
      };
    }

    const sessionControl = await this.store.getSessionControl();
    return { ok: true, token: this.issueToken(sessionControl.sessionVersion) };
  }

  async login(
    passcode: string,
    clientKey = 'default'
  ): Promise<{ ok: true; token: string } | { ok: false; error: string; code: string }> {
    const envPasscode = this.getEnvPasscode();
    if (envPasscode) {
      if (!this.verifyConstantTimeText(passcode, envPasscode)) {
        await this.applyFailureBackoff(clientKey);
        return {
          ok: false,
          error: 'Code d’accès invalide.',
          code: 'INVALID_CREDENTIALS',
        };
      }
      this.clearFailureBackoff(clientKey);
      const sessionControl = await this.store.getSessionControl();
      return { ok: true, token: this.issueToken(sessionControl.sessionVersion) };
    }

    const claimedHash = await this.store.getClaimedPasscodeHash();
    if (!claimedHash) {
      return {
        ok: false,
        error:
          'Aucun code d’accès configuré. Veuillez d’abord initialiser le code opérateur.',
        code: 'BOOTSTRAP_REQUIRED',
      };
    }

    const valid = await this.verifyScryptHash(passcode, claimedHash);
    if (!valid) {
      await this.applyFailureBackoff(clientKey);
      return {
        ok: false,
        error: 'Code d’accès invalide.',
        code: 'INVALID_CREDENTIALS',
      };
    }

    this.clearFailureBackoff(clientKey);
    const sessionControl = await this.store.getSessionControl();
    return { ok: true, token: this.issueToken(sessionControl.sessionVersion) };
  }

  issueToken(sessionVersion = 1): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: TokenPayload = {
      sub: 'admin',
      role: 'admin',
      jti: crypto.randomBytes(12).toString('hex'),
      ver: sessionVersion,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    };
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const signature = crypto
      .createHmac('sha256', this.signingKey)
      .update(encodedPayload)
      .digest('base64url');
    return `${encodedPayload}.${signature}`;
  }

  private parseVerifiedPayload(token: string): TokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, signature] = parts;
    if (!encodedPayload || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', this.signingKey)
      .update(encodedPayload)
      .digest();
    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(signature, 'base64url');
    } catch {
      return null;
    }
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    try {
      const decoded: unknown = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf-8')
      );
      if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
        return null;
      }
      const keys = Object.keys(decoded);
      if (keys.length !== ALLOWED_TOKEN_KEYS.size || keys.some((k) => !ALLOWED_TOKEN_KEYS.has(k))) {
        return null;
      }

      const payload = decoded as TokenPayload;
      const now = Math.floor(Date.now() / 1000);
      if (payload.sub !== 'admin' || payload.role !== 'admin') return null;
      if (!Number.isInteger(payload.exp) || !Number.isInteger(payload.iat)) return null;
      if (payload.exp <= now || payload.iat > now + 60) return null;
      if (payload.exp <= payload.iat || payload.exp - payload.iat > SESSION_TTL_SECONDS + 5) {
        return null;
      }
      if (!Number.isInteger(payload.ver) || payload.ver < 1) return null;
      if (typeof payload.jti !== 'string' || !VALID_JTI_REGEX.test(payload.jti)) return null;
      return payload;
    } catch {
      return null;
    }
  }

  async verifyToken(token: string): Promise<TokenPayload | null> {
    const payload = this.parseVerifiedPayload(token);
    if (!payload) return null;

    const control = await this.store.getSessionControl();
    if (control.revokedJtis.has(payload.jti)) return null;
    if ((payload.ver ?? 1) < control.sessionVersion) return null;
    if (control.revokedBeforeEpoch > 0 && payload.iat < control.revokedBeforeEpoch) {
      return null;
    }

    return payload;
  }

  async revokeToken(token: string): Promise<void> {
    const payload = this.parseVerifiedPayload(token);
    if (payload) {
      await this.store.revokeToken(payload.jti, new Date(payload.exp * 1000).toISOString());
    }
  }

  async revokeAllSessions(): Promise<number> {
    return this.store.revokeAllSessions();
  }
}
