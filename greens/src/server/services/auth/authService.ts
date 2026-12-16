import { hash as argon2Hash, verify as argon2Verify, type Algorithm } from '@node-rs/argon2';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { AuthStatusPayload } from '../../../shared/types.ts';
import type { AppStore } from '../storage/appStore.ts';

/**
 * Authentification administrateur GREENS.
 *
 * - Un seul compte administrateur : identifiant + mot de passe.
 * - Mot de passe haché en Argon2id (jamais stocké en clair, jamais écrit dans le code).
 * - Sessions : jetons Bearer signés HMAC-SHA256, révocables (jti + version de session).
 * - Premier administrateur : créé soit depuis l'interface lorsque la requête provient
 *   directement de la machine locale (loopback, sans proxy), soit via la commande
 *   `npm run admin:create` exécutée sur le serveur. Aucun jeton de secours.
 * - Une fois l'administrateur créé, l'initialisation est définitivement fermée
 *   (insertion atomique « si absent »).
 */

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
/** Identifiant utilisé pour les anciens codes opérateur (hash scrypt sans identifiant). */
export const LEGACY_ADMIN_USERNAME = 'admin';

/** Paramètres Argon2id (au-dessus des recommandations OWASP : m ≥ 19 MiB, t ≥ 2). */
export const ARGON2_OPTIONS = {
  algorithm: 2 as Algorithm, // Argon2id
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
} as const;

const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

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

/**
 * En développement sans SESSION_SECRET, une clé aléatoire est générée UNE fois puis
 * conservée dans `.data/session-secret.key` (permissions 0600) afin que les sessions
 * survivent à un redémarrage. En production, SESSION_SECRET reste obligatoire.
 */
export function resolveSigningKey(
  envSecret: string | undefined,
  isProduction: boolean,
  dataDir = path.resolve(process.cwd(), '.data')
): { key: Buffer; source: 'env' | 'local_file' | 'ephemeral' } {
  if (envSecret?.trim() || isProduction) {
    return { key: validateSessionSecretStrength(envSecret, isProduction), source: 'env' };
  }
  // Exécution sous `node --test` : clé éphémère, aucun fichier écrit dans le projet.
  if (process.env.NODE_TEST_CONTEXT && dataDir === path.resolve(process.cwd(), '.data')) {
    return { key: crypto.randomBytes(32), source: 'ephemeral' };
  }
  const file = path.join(dataDir, 'session-secret.key');
  try {
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/.test(raw)) {
        return { key: Buffer.from(raw, 'utf-8'), source: 'local_file' };
      }
    }
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, generated, { encoding: 'utf-8', mode: 0o600 });
    return { key: Buffer.from(generated, 'utf-8'), source: 'local_file' };
  } catch {
    return { key: crypto.randomBytes(32), source: 'ephemeral' };
  }
}

const WEAK_PASSWORD_PATTERNS = [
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

export function evaluatePasswordStrength(
  password: string,
  username?: string
): { ok: true } | { ok: false; error: string } {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return {
      ok: false,
      error: 'Le mot de passe doit contenir entre 12 et 128 caractères.',
    };
  }

  const trimmed = password.trim();
  if (trimmed.length < 12) {
    return { ok: false, error: 'Le mot de passe doit contenir au moins 12 caractères utiles.' };
  }

  if (new Set(trimmed).size < 6) {
    return { ok: false, error: 'Le mot de passe manque de complexité (caractères trop répétitifs).' };
  }

  if (/(.)\1{3,}/.test(trimmed)) {
    return {
      ok: false,
      error: 'Le mot de passe ne doit pas contenir plus de 3 caractères identiques consécutifs.',
    };
  }

  if (WEAK_PASSWORD_PATTERNS.some((re) => re.test(trimmed))) {
    return { ok: false, error: 'Le mot de passe utilise un mot ou motif faible ou prévisible.' };
  }

  if (username && username.length >= 3 && trimmed.toLowerCase().includes(username.toLowerCase())) {
    return { ok: false, error: 'Le mot de passe ne doit pas contenir l’identifiant.' };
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
        'Le mot de passe doit combiner plusieurs types de caractères (majuscules, minuscules, chiffres ou symboles).',
    };
  }

  return { ok: true };
}

const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return USERNAME_REGEX.test(value) ? value : null;
}

export async function hashAdminPassword(password: string): Promise<string> {
  return argon2Hash(password, ARGON2_OPTIONS);
}

/** Vérifie un hash Argon2id (format PHC) ou un ancien hash scrypt GREENS. */
export async function verifyStoredPassword(password: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith('$argon2')) {
    try {
      return await argon2Verify(storedHash, password);
    } catch {
      return false;
    }
  }
  const parts = storedHash.split(':');
  if (parts.length === 3 && parts[0] === 'v2') {
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    const expected = Buffer.from(hexHash, 'hex');
    const actual = await scryptAsync(password, salt, 64, SCRYPT_OPTIONS);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  if (parts.length === 2) {
    const [salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    const expected = Buffer.from(hexHash, 'hex');
    const actual = await scryptAsync(password, salt, 64);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  return false;
}

/** Hash factice utilisé pour égaliser le temps de réponse quand l'identifiant est inconnu. */
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashAdminPassword(crypto.randomBytes(24).toString('hex'));
  }
  return dummyHashPromise;
}

/**
 * Contexte réseau d'une requête d'initialisation. L'initialisation par l'interface n'est
 * autorisée que si la connexion TCP provient de la machine locale ET qu'aucun proxy
 * n'est intercalé (un proxy local ferait apparaître tout visiteur comme « local »).
 */
export interface SetupRequestContext {
  remoteAddress?: string;
  hasForwardingHeaders: boolean;
  trustProxyHops: number;
}

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function evaluateLocalSetupContext(
  ctx: SetupRequestContext | undefined
): { allowed: true } | { allowed: false; reason: string } {
  if (!ctx) {
    return { allowed: false, reason: 'Contexte réseau inconnu.' };
  }
  if (process.env.DISABLE_WEB_ADMIN_SETUP === 'true') {
    return {
      allowed: false,
      reason:
        'L’initialisation par l’interface est désactivée (DISABLE_WEB_ADMIN_SETUP=true). Utilisez « npm run admin:create » sur le serveur.',
    };
  }
  if (ctx.trustProxyHops > 0 || ctx.hasForwardingHeaders) {
    return {
      allowed: false,
      reason:
        'Application servie derrière un proxy : l’initialisation par l’interface est fermée. Créez le compte avec « npm run admin:create » sur le serveur.',
    };
  }
  if (!ctx.remoteAddress || !LOOPBACK_ADDRESSES.has(ctx.remoteAddress)) {
    return {
      allowed: false,
      reason:
        'L’initialisation du premier administrateur n’est possible que depuis la machine qui exécute GREENS (http://localhost) ou via « npm run admin:create ».',
    };
  }
  return { allowed: true };
}

export type CreateAdminResult =
  | { ok: true; token: string; username: string }
  | {
      ok: false;
      error: string;
      code: 'ALREADY_INITIALIZED' | 'INVALID_USERNAME' | 'WEAK_PASSWORD' | 'SETUP_NOT_ALLOWED';
    };

export class AuthService {
  private readonly store: AppStore;
  private readonly signingKey: Buffer;
  readonly signingKeySource: 'env' | 'local_file' | 'ephemeral';
  private readonly failedAttemptsByClient = new Map<string, { count: number; firstAttemptMs: number }>();

  constructor(store: AppStore, options: { dataDir?: string } = {}) {
    this.store = store;
    const isProduction = process.env.NODE_ENV === 'production';
    const resolved = resolveSigningKey(process.env.SESSION_SECRET, isProduction, options.dataDir);
    this.signingKey = resolved.key;
    this.signingKeySource = resolved.source;
  }

  private isLockedOut(clientKey: string): boolean {
    const entry = this.failedAttemptsByClient.get(clientKey);
    if (!entry) return false;
    if (Date.now() - entry.firstAttemptMs > LOCKOUT_WINDOW_MS) {
      this.failedAttemptsByClient.delete(clientKey);
      return false;
    }
    return entry.count >= LOCKOUT_THRESHOLD;
  }

  private async registerFailure(clientKey: string): Promise<void> {
    const now = Date.now();
    const prev = this.failedAttemptsByClient.get(clientKey);
    const fresh = !prev || now - prev.firstAttemptMs > LOCKOUT_WINDOW_MS;
    if (this.failedAttemptsByClient.size >= 1000) {
      const oldestKey = this.failedAttemptsByClient.keys().next().value;
      if (oldestKey) this.failedAttemptsByClient.delete(oldestKey);
    }
    const entry = fresh ? { count: 1, firstAttemptMs: now } : { ...prev!, count: prev!.count + 1 };
    this.failedAttemptsByClient.set(clientKey, entry);
    if (entry.count >= 3) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(1500, (entry.count - 2) * 300)));
    }
  }

  private clearFailures(clientKey: string): void {
    this.failedAttemptsByClient.delete(clientKey);
  }

  private async getAdminAccount(): Promise<{ username: string; hash: string; legacy: boolean } | null> {
    const credential = await this.store.getAdminCredential();
    if (!credential) return null;
    return {
      username: credential.username ?? LEGACY_ADMIN_USERNAME,
      hash: credential.hash,
      legacy: !credential.username,
    };
  }

  async isAdminConfigured(): Promise<boolean> {
    return Boolean(await this.store.getAdminCredential());
  }

  async getAuthStatus(token?: string, setupContext?: SetupRequestContext): Promise<AuthStatusPayload> {
    const isProduction = process.env.NODE_ENV === 'production';
    const [account, sessionControl] = await Promise.all([
      this.getAdminAccount(),
      this.store.getSessionControl(),
    ]);
    const verified = token ? await this.verifyToken(token) : null;
    const adminConfigured = Boolean(account);
    const setupVerdict = adminConfigured ? null : evaluateLocalSetupContext(setupContext);
    const setupAvailable = Boolean(setupVerdict && setupVerdict.allowed);
    const suggested = normalizeUsername(process.env.INITIAL_ADMIN_USERNAME ?? '');

    return {
      authenticated: Boolean(verified),
      adminConfigured,
      setupAvailable,
      ...(setupVerdict && !setupVerdict.allowed ? { setupBlockedReason: setupVerdict.reason } : {}),
      ...(setupAvailable && suggested ? { suggestedUsername: suggested } : {}),
      isProduction,
      sessionVersion: sessionControl.sessionVersion,
      ...(verified && account ? { user: { role: 'admin' as const, username: account.username } } : {}),
    };
  }

  /**
   * Crée le premier (et unique) administrateur. `setupContext` = undefined signifie
   * un appel de confiance (commande CLI exécutée sur le serveur).
   */
  async createInitialAdmin(
    rawUsername: string,
    password: string,
    setupContext?: SetupRequestContext | 'cli'
  ): Promise<CreateAdminResult> {
    if (setupContext !== 'cli') {
      const verdict = evaluateLocalSetupContext(setupContext);
      if (!verdict.allowed) {
        return { ok: false, code: 'SETUP_NOT_ALLOWED', error: verdict.reason };
      }
    }
    if (await this.isAdminConfigured()) {
      return {
        ok: false,
        code: 'ALREADY_INITIALIZED',
        error: 'Un administrateur est déjà configuré. L’initialisation est définitivement fermée.',
      };
    }
    const username = normalizeUsername(rawUsername);
    if (!username) {
      return {
        ok: false,
        code: 'INVALID_USERNAME',
        error:
          'Identifiant invalide : 3 à 32 caractères (lettres minuscules, chiffres, point, tiret, souligné), commençant par une lettre ou un chiffre.',
      };
    }
    const strength = evaluatePasswordStrength(password, username);
    if (!strength.ok) {
      return { ok: false, code: 'WEAK_PASSWORD', error: strength.error };
    }

    const hash = await hashAdminPassword(password);
    const claimed = await this.store.claimAdminCredentialIfUnset(username, hash, new Date().toISOString());
    if (!claimed) {
      return {
        ok: false,
        code: 'ALREADY_INITIALIZED',
        error: 'Un administrateur est déjà configuré. L’initialisation est définitivement fermée.',
      };
    }
    const sessionControl = await this.store.getSessionControl();
    return { ok: true, username, token: this.issueToken(sessionControl.sessionVersion) };
  }

  async login(
    rawUsername: string,
    password: string,
    clientKey = 'default'
  ): Promise<{ ok: true; token: string } | { ok: false; error: string; code: string; status: number }> {
    if (this.isLockedOut(clientKey)) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_ATTEMPTS',
        error: 'Trop de tentatives échouées. Réessayez dans 15 minutes.',
      };
    }

    const account = await this.getAdminAccount();
    if (!account) {
      return {
        ok: false,
        status: 409,
        code: 'ADMIN_NOT_CONFIGURED',
        error:
          'Aucun administrateur n’est encore configuré. Créez le compte depuis http://localhost (machine du serveur) ou avec « npm run admin:create ».',
      };
    }

    const username = normalizeUsername(rawUsername);
    const usernameMatches =
      username !== null &&
      crypto.timingSafeEqual(
        crypto.createHash('sha256').update(username).digest(),
        crypto.createHash('sha256').update(account.username).digest()
      );
    // Toujours exécuter une vérification de hash pour ne pas révéler l'existence de l'identifiant.
    const passwordValid = usernameMatches
      ? await verifyStoredPassword(password, account.hash)
      : (await verifyStoredPassword(password, await getDummyHash()), false);

    if (!usernameMatches || !passwordValid) {
      await this.registerFailure(clientKey);
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        error: 'Identifiant ou mot de passe incorrect.',
      };
    }

    this.clearFailures(clientKey);
    // Migration transparente des anciens hash scrypt vers Argon2id.
    if (!account.hash.startsWith('$argon2')) {
      const upgraded = await hashAdminPassword(password);
      await this.store.updateAdminPasswordHash(account.hash, upgraded, account.username, false);
    }
    const sessionControl = await this.store.getSessionControl();
    return { ok: true, token: this.issueToken(sessionControl.sessionVersion) };
  }

  async changePassword(
    currentPassword: string,
    newPassword: string,
    clientKey = 'default'
  ): Promise<{ ok: true; token: string } | { ok: false; error: string; code: string; status: number }> {
    if (this.isLockedOut(`pwd:${clientKey}`)) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_ATTEMPTS',
        error: 'Trop de tentatives échouées. Réessayez dans 15 minutes.',
      };
    }
    const account = await this.getAdminAccount();
    if (!account) {
      return { ok: false, status: 409, code: 'ADMIN_NOT_CONFIGURED', error: 'Aucun administrateur configuré.' };
    }
    if (!(await verifyStoredPassword(currentPassword, account.hash))) {
      await this.registerFailure(`pwd:${clientKey}`);
      return { ok: false, status: 401, code: 'INVALID_CREDENTIALS', error: 'Mot de passe actuel incorrect.' };
    }
    this.clearFailures(`pwd:${clientKey}`);
    if (currentPassword === newPassword) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_PASSWORD',
        error: 'Le nouveau mot de passe doit être différent de l’actuel.',
      };
    }
    const strength = evaluatePasswordStrength(newPassword, account.username);
    if (!strength.ok) {
      return { ok: false, status: 400, code: 'WEAK_PASSWORD', error: strength.error };
    }
    const newHash = await hashAdminPassword(newPassword);
    // Compare-and-swap + révocation de toutes les sessions existantes.
    const updated = await this.store.updateAdminPasswordHash(account.hash, newHash, account.username, true);
    if (!updated) {
      return {
        ok: false,
        status: 409,
        code: 'CONCURRENT_UPDATE',
        error: 'Le mot de passe a été modifié entre-temps. Reconnectez-vous puis réessayez.',
      };
    }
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

    // Un jeton n'a de valeur que si un administrateur existe.
    if (!(await this.store.getAdminCredential())) return null;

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
