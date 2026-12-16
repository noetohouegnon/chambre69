import crypto from 'crypto';
import type { ImportedOhlcvDataset } from '../../../shared/types.ts';
import type { ImportedDatasetStore } from '../../providers/market/importedDatasetStore.ts';
import type { AppStore } from '../storage/appStore.ts';
import type { PersistedStore } from '../storage/persistenceAdapter.ts';

/**
 * Sauvegarde / restauration GREENS.
 * - Contenu : paramètres, analyses, comparaisons TradingView, portefeuilles virtuels (démo + réel)
 *   et séries CSV importées.
 * - Exclu volontairement : hash du mot de passe administrateur, jetons révoqués, clés API.
 * - Intégrité : empreinte SHA-256 du contenu, vérifiée avant toute restauration.
 * - Protection : chiffrement AES-256-GCM facultatif (clé dérivée par scrypt d'une phrase secrète).
 */

export const BACKUP_FORMAT = 'greens-backup';
export const BACKUP_VERSION = 1;

export interface BackupContents {
  settings: PersistedStore['settings'];
  analyses: PersistedStore['analyses'];
  tradingViewComparisons: NonNullable<PersistedStore['tradingViewComparisons']>;
  portfolios: NonNullable<PersistedStore['portfolios']>;
  importedDatasets: ImportedOhlcvDataset[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  storageBackend: string;
  integrity: { algorithm: 'sha256'; hash: string };
  contents: BackupContents;
}

export interface EncryptedBackupFile {
  format: 'greens-backup-encrypted';
  version: number;
  kdf: { algorithm: 'scrypt'; salt: string; N: number; r: number; p: number };
  cipher: { algorithm: 'aes-256-gcm'; iv: string; tag: string };
  data: string;
}

/** JSON canonique (clés triées) pour une empreinte stable. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashContents(contents: BackupContents): string {
  return crypto.createHash('sha256').update(canonical(contents), 'utf-8').digest('hex');
}

export async function createBackup(store: AppStore, datasets: ImportedDatasetStore): Promise<BackupFile> {
  const state = await store.loadFullState();
  const contents: BackupContents = {
    settings: state.settings,
    analyses: state.analyses,
    tradingViewComparisons: state.tradingViewComparisons ?? [],
    portfolios: state.portfolios ?? { demo: state.portfolio, live: state.portfolio },
    importedDatasets: datasets.listDatasets(),
  };
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    storageBackend: store.getStorageInfo().backend,
    integrity: { algorithm: 'sha256', hash: hashContents(contents) },
    contents,
  };
}

export function verifyBackup(raw: unknown):
  | { ok: true; backup: BackupFile; counts: Record<string, number> }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Fichier de sauvegarde illisible.' };
  const b = raw as Partial<BackupFile>;
  if (b.format !== BACKUP_FORMAT) return { ok: false, error: 'Format non reconnu (fichier GREENS attendu ou fichier chiffré sans phrase secrète).' };
  if (b.version !== BACKUP_VERSION) return { ok: false, error: `Version de sauvegarde ${b.version} non prise en charge.` };
  const c = b.contents;
  if (
    !c ||
    !Array.isArray(c.analyses) ||
    !Array.isArray(c.tradingViewComparisons) ||
    !Array.isArray(c.importedDatasets) ||
    !c.portfolios?.demo ||
    !c.portfolios?.live ||
    !c.settings
  ) {
    return { ok: false, error: 'Structure de sauvegarde incomplète.' };
  }
  const expected = b.integrity?.hash;
  if (!expected || hashContents(c) !== expected) {
    return { ok: false, error: 'Empreinte SHA-256 invalide : le fichier a été modifié ou est corrompu.' };
  }
  return {
    ok: true,
    backup: b as BackupFile,
    counts: {
      analyses: c.analyses.length,
      comparaisons: c.tradingViewComparisons.length,
      transactionsDemo: c.portfolios.demo.transactions.length,
      transactionsReel: c.portfolios.live.transactions.length,
      seriesCsv: c.importedDatasets.length,
    },
  };
}

export function encryptBackup(backup: BackupFile, passphrase: string): EncryptedBackupFile {
  if (passphrase.length < 12) throw new Error('Phrase secrète trop courte (12 caractères minimum).');
  const salt = crypto.randomBytes(16);
  const params = { N: 32768, r: 8, p: 1 };
  const key = crypto.scryptSync(passphrase, salt, 32, { ...params, maxmem: 128 * 1024 * 1024 });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(backup), 'utf-8'), cipher.final()]);
  return {
    format: 'greens-backup-encrypted',
    version: BACKUP_VERSION,
    kdf: { algorithm: 'scrypt', salt: salt.toString('base64'), ...params },
    cipher: { algorithm: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') },
    data: data.toString('base64'),
  };
}

export function decryptBackup(enc: EncryptedBackupFile, passphrase: string): unknown {
  const key = crypto.scryptSync(passphrase, Buffer.from(enc.kdf.salt, 'base64'), 32, {
    N: enc.kdf.N,
    r: enc.kdf.r,
    p: enc.kdf.p,
    maxmem: 128 * 1024 * 1024,
  });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(enc.cipher.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(enc.cipher.tag, 'base64'));
  try {
    const plain = Buffer.concat([decipher.update(Buffer.from(enc.data, 'base64')), decipher.final()]);
    return JSON.parse(plain.toString('utf-8'));
  } catch {
    throw new Error('Déchiffrement impossible : phrase secrète incorrecte ou fichier altéré.');
  }
}

export interface RestoreSummary {
  analysesAdded: number;
  comparisonsAdded: number;
  datasetsAdded: number;
  portfoliosRestored: boolean;
  settingsRestored: boolean;
}

/**
 * Restauration NON destructive par défaut : ajoute les analyses, comparaisons et séries absentes.
 * Les portefeuilles et paramètres ne sont remplacés que sur demande explicite.
 * Le compte administrateur et les sessions ne sont jamais modifiés.
 */
export async function restoreBackup(
  store: AppStore,
  datasets: ImportedDatasetStore,
  backup: BackupFile,
  options: { replacePortfolios?: boolean; replaceSettings?: boolean } = {}
): Promise<RestoreSummary> {
  const verdict = verifyBackup(backup);
  if (!verdict.ok) throw new Error(verdict.error);
  const current = await store.loadFullState();
  const c = backup.contents;

  const analysisIds = new Set(current.analyses.map((a) => a.id));
  const newAnalyses = c.analyses.filter((a) => !analysisIds.has(a.id));
  const cmpIds = new Set((current.tradingViewComparisons ?? []).map((x) => x.id));
  const newCmps = c.tradingViewComparisons.filter((x) => !cmpIds.has(x.id));

  const next: PersistedStore = {
    ...current,
    settings: options.replaceSettings ? { ...current.settings, ...c.settings } : current.settings,
    analyses: [...current.analyses, ...newAnalyses],
    tradingViewComparisons: [...(current.tradingViewComparisons ?? []), ...newCmps],
    portfolio: options.replacePortfolios ? c.portfolios.demo : current.portfolio,
    portfolios: options.replacePortfolios ? c.portfolios : current.portfolios,
    auth: current.auth,
  };
  await store.saveFullState(next);

  let datasetsAdded = 0;
  for (const ds of c.importedDatasets) {
    if (!datasets.getDataset(ds.symbol)) {
      datasets.upsertDataset(ds);
      datasetsAdded += 1;
    }
  }
  return {
    analysesAdded: newAnalyses.length,
    comparisonsAdded: newCmps.length,
    datasetsAdded,
    portfoliosRestored: Boolean(options.replacePortfolios),
    settingsRestored: Boolean(options.replaceSettings),
  };
}
