/**
 * Sauvegardes GREENS en ligne de commande (sur le serveur).
 *
 *   npm run backup                          -> .data/backups/greens-backup-<date>.json(.enc)
 *   npm run backup -- --out=/chemin/fichier.json
 *   npm run backup:verify -- <fichier>
 *   npm run backup:restore -- <fichier> [--with-portfolios] [--with-settings]
 *
 * Si BACKUP_PASSPHRASE est défini, la sauvegarde est chiffrée (AES-256-GCM) et la même phrase
 * est requise pour la vérifier ou la restaurer. Avant toute restauration, une sauvegarde
 * automatique de l'état actuel est créée.
 */
import fs from 'node:fs';
import path from 'node:path';
import { verifyServerEnvBeforeBoot } from '../src/server/config/loadEnv.ts';

async function main(): Promise<void> {
  const [command = 'create', ...rest] = process.argv.slice(2);
  verifyServerEnvBeforeBoot(process.cwd());
  const [{ createAppStore }, { defaultImportedDatasetStore }, svc] = await Promise.all([
    import('../src/server/services/storage/appStore.ts'),
    import('../src/server/providers/market/importedDatasetStore.ts'),
    import('../src/server/services/backup/backupService.ts'),
  ]);
  const passphrase = process.env.BACKUP_PASSPHRASE?.trim() || undefined;
  const store = createAppStore();
  await store.init();

  const writeBackup = async (target?: string): Promise<string> => {
    const backup = await svc.createBackup(store, defaultImportedDatasetStore);
    const dir = path.resolve(process.cwd(), '.data/backups');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stamp = backup.createdAt.replace(/[:.]/g, '-');
    const file = target ?? path.join(dir, `greens-backup-${stamp}.json${passphrase ? '.enc' : ''}`);
    const payload = passphrase ? svc.encryptBackup(backup, passphrase) : backup;
    fs.writeFileSync(file, JSON.stringify(payload), { mode: 0o600 });
    const v = svc.verifyBackup(backup);
    console.log(`Sauvegarde écrite : ${file}`);
    console.log(`Empreinte SHA-256 : ${backup.integrity.hash}${passphrase ? ' (fichier chiffré AES-256-GCM)' : ' (non chiffrée : définissez BACKUP_PASSPHRASE pour chiffrer)'}`);
    if (v.ok) console.log('Contenu :', JSON.stringify(v.counts));
    return file;
  };

  const readBackup = (file: string) => {
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as { format?: string };
    if (raw.format === 'greens-backup-encrypted') {
      if (!passphrase) throw new Error('Fichier chiffré : définissez BACKUP_PASSPHRASE.');
      return svc.decryptBackup(raw as never, passphrase);
    }
    return raw;
  };

  if (command === 'create') {
    const out = rest.find((a) => a.startsWith('--out='))?.slice(6);
    await writeBackup(out ? path.resolve(out) : undefined);
  } else if (command === 'verify') {
    const file = rest.find((a) => !a.startsWith('--'));
    if (!file) throw new Error('Indiquez le fichier à vérifier.');
    const v = svc.verifyBackup(readBackup(file));
    if (!v.ok) throw new Error(v.error);
    console.log(`Intégrité vérifiée (SHA-256 conforme). Créée le ${v.backup.createdAt}. Contenu : ${JSON.stringify(v.counts)}`);
  } else if (command === 'restore') {
    const file = rest.find((a) => !a.startsWith('--'));
    if (!file) throw new Error('Indiquez le fichier à restaurer.');
    const v = svc.verifyBackup(readBackup(file));
    if (!v.ok) throw new Error(v.error);
    console.log('Sauvegarde de sécurité de l’état actuel avant restauration :');
    await writeBackup();
    const summary = await svc.restoreBackup(store, defaultImportedDatasetStore, v.backup, {
      replacePortfolios: rest.includes('--with-portfolios'),
      replaceSettings: rest.includes('--with-settings'),
    });
    console.log('Restauration terminée :', JSON.stringify(summary));
  } else {
    throw new Error(`Commande inconnue « ${command} » (create | verify | restore).`);
  }
  await store.close();
}

main().catch((err) => {
  console.error(`Échec : ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
