/**
 * Gestion du compte administrateur GREENS en ligne de commande (contexte contrôlé :
 * exécution sur le serveur, avec accès au fichier .env / à DATABASE_URL).
 *
 *   npm run admin:create                   -> crée le premier administrateur
 *   npm run admin:reset-password           -> redéfinit le mot de passe (mot de passe oublié)
 *
 * Le mot de passe est saisi de façon masquée (ou lu sur l'entrée standard si elle n'est pas
 * un terminal). Il n'est jamais affiché, journalisé ni écrit ailleurs que sous forme de
 * hash Argon2id dans la base.
 */
import readline from 'node:readline';
import { verifyServerEnvBeforeBoot } from '../src/server/config/loadEnv.ts';

type Mode = 'create' | 'reset';

function parseArgs(argv: string[]): { mode: Mode; username?: string } {
  const mode: Mode = argv.includes('--reset') ? 'reset' : 'create';
  const userFlag = argv.find((a) => a.startsWith('--username='));
  return { mode, ...(userFlag ? { username: userFlag.slice('--username='.length) } : {}) };
}

async function readLinesFromStdin(): Promise<string[]> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf-8').split(/\r?\n/);
}

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const rlAny = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
      rlAny._writeToOutput = (s: string) => {
        if (s.includes(question)) rlAny.output.write(s);
        else if (s === '\r\n' || s === '\n') rlAny.output.write(s);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  const { mode, username: argUsername } = parseArgs(process.argv.slice(2));
  verifyServerEnvBeforeBoot(process.cwd());
  const [{ createAppStore }, auth] = await Promise.all([
    import('../src/server/services/storage/appStore.ts'),
    import('../src/server/services/auth/authService.ts'),
  ]);
  const store = createAppStore();
  await store.init();
  const service = new auth.AuthService(store);

  const interactive = Boolean(process.stdin.isTTY);
  let username = argUsername ?? '';
  let password = '';
  let confirm = '';
  if (interactive) {
    if (mode === 'create' && !username) {
      const suggested = process.env.INITIAL_ADMIN_USERNAME?.trim() ?? '';
      username = (await ask(`Identifiant administrateur${suggested ? ` [${suggested}]` : ''} : `)).trim() || suggested;
    }
    password = await ask('Nouveau mot de passe : ', true);
    confirm = await ask('Confirmer le mot de passe : ', true);
  } else {
    const lines = await readLinesFromStdin();
    password = lines[0] ?? '';
    confirm = lines[1] ?? password;
    if (mode === 'create' && !username) username = process.env.INITIAL_ADMIN_USERNAME?.trim() ?? '';
  }

  if (password !== confirm) {
    throw new Error('Les deux mots de passe ne correspondent pas.');
  }

  if (mode === 'create') {
    const result = await service.createInitialAdmin(username, password, 'cli');
    if (!result.ok) throw new Error(result.error);
    console.log(`Compte administrateur « ${result.username} » créé. L’initialisation est désormais fermée.`);
  } else {
    const current = await store.getAdminCredential();
    if (!current) throw new Error('Aucun administrateur à réinitialiser. Utilisez « npm run admin:create ».');
    const name = current.username ?? auth.LEGACY_ADMIN_USERNAME;
    const strength = auth.evaluatePasswordStrength(password, name);
    if (!strength.ok) throw new Error(strength.error);
    const hash = await auth.hashAdminPassword(password);
    const ok = await store.updateAdminPasswordHash(current.hash, hash, name, true);
    if (!ok) throw new Error('Modification concurrente détectée, relancez la commande.');
    console.log(`Mot de passe de « ${name} » redéfini. Toutes les sessions existantes ont été révoquées.`);
  }
  await store.close();
}

main().catch((err) => {
  console.error(`Échec : ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
