import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ImportedDatasetStore } from '../src/server/providers/market/importedDatasetStore.ts';
import {
  createBackup,
  decryptBackup,
  encryptBackup,
  restoreBackup,
  verifyBackup,
} from '../src/server/services/backup/backupService.ts';
import { AppStore } from '../src/server/services/storage/appStore.ts';
import { JsonFilePersistenceAdapter } from '../src/server/services/storage/persistenceAdapter.ts';
import { AuthService } from '../src/server/services/auth/authService.ts';

test('Sauvegarde : aller-retour complet, intégrité SHA-256, chiffrement, aucun secret, restauration idempotente', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'greens-backup-'));
  try {
    const src = new AppStore(new JsonFilePersistenceAdapter(path.join(dir, 'src.json')));
    const auth = new AuthService(src);
    await auth.createInitialAdmin('eyram', 'Backup-Test#2026x', 'cli');
    const srcDatasets = new ImportedDatasetStore(':memory:');
    const state = await src.loadFullState();
    state.analyses.push({ id: 'an-1', createdAt: new Date().toISOString(), symbol: 'SP500' } as never);
    state.portfolios!.live = { ...state.portfolios!.live, cashUsd: 9000 };
    await src.saveFullState(state);

    const backup = await createBackup(src, srcDatasets);
    const raw = JSON.stringify(backup);
    assert.ok(!raw.includes('$argon2'), 'aucun hash de mot de passe exporté');
    assert.ok(!raw.includes('eyram'), 'aucun identifiant exporté');
    assert.equal(verifyBackup(backup).ok, true);

    const tampered = JSON.parse(raw);
    tampered.contents.portfolios.live.cashUsd = 1_000_000;
    assert.equal(verifyBackup(tampered).ok, false);

    const enc = encryptBackup(backup, 'phrase-secrete-longue');
    assert.ok(!JSON.stringify(enc).includes('SP500'));
    assert.deepEqual(decryptBackup(enc, 'phrase-secrete-longue'), JSON.parse(raw));
    assert.throws(() => decryptBackup(enc, 'mauvaise-phrase-xx'));

    const dst = new AppStore(new JsonFilePersistenceAdapter(path.join(dir, 'dst.json')));
    const dstDatasets = new ImportedDatasetStore(':memory:');
    const s1 = await restoreBackup(dst, dstDatasets, backup, { replacePortfolios: true });
    assert.equal(s1.analysesAdded, 1);
    const after = await dst.loadFullState();
    assert.equal(after.portfolios!.live.cashUsd, 9000);
    assert.equal(await dst.getAdminCredential(), null, 'le compte admin n’est jamais restauré');
    const s2 = await restoreBackup(dst, dstDatasets, backup);
    assert.equal(s2.analysesAdded, 0, 'restauration idempotente');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
