export class UnsafeTestDatabaseError extends Error {
  readonly code = 'UNSAFE_TEST_DATABASE';

  constructor(message: string) {
    super(message);
    this.name = 'UnsafeTestDatabaseError';
  }
}

export interface SafeTestDbContext {
  url: string;
  schemaName: string;
  databaseName: string;
  hostname: string;
}

const REMOTE_HOSTED_DB_PATTERNS = [
  /\.supabase\.co$/i,
  /\.supabase\.com$/i,
  /\.rds\.amazonaws\.com$/i,
  /\.neon\.tech$/i,
  /\.render\.com$/i,
  /\.railway\.app$/i,
  /\.fly\.dev$/i,
  /\.cockroachlabs\.cloud$/i,
];

function extractTargetIdentity(rawUrl: string): {
  hostname: string;
  port: string;
  databaseName: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UnsafeTestDatabaseError(
      'TEST_DATABASE_URL invalide : format d’URL PostgreSQL non reconnu.'
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new UnsafeTestDatabaseError(
      'TEST_DATABASE_URL invalide : le protocole doit être postgres:// ou postgresql://.'
    );
  }

  return {
    hostname: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    databaseName: parsed.pathname.replace(/^\/+/, '').toLowerCase(),
  };
}

/**
 * Empêche formellement toute exécution des tests d'intégration PostgreSQL contre
 * la base applicative (DATABASE_URL), en environnement NODE_ENV=production, via
 * un tunnel local pointant vers une base non dédiée aux tests, ou sur une base
 * distante non explicitement autorisée.
 *
 * Risques liés à `ALLOW_REMOTE_TEST_DATABASE=true` :
 * - Autorise uniquement les tests à se connecter à un hôte PostgreSQL non local
 *   (ex. branche de test cloud ou instance de pré-validation dédiée).
 * - Ne doit JAMAIS être activé dans un environnement contenant des données
 *   utilisateurs réelles, car la suite crée et supprime un schéma temporaire
 *   `mm_test_*` sur la base cible.
 * - Même avec `ALLOW_REMOTE_TEST_DATABASE=true`, les garde-fous suivants
 *   restent strictement impossibles à contourner :
 *   1. Refus absolu si `NODE_ENV=production`.
 *   2. Refus absolu si `TEST_DATABASE_URL` correspond à `DATABASE_URL`.
 *   3. Refus absolu si le nom de base contient un terme de production (`prod`, `production`, `live`, `staging`).
 *   4. Obligation absolue d'un nom de base contenant explicitement le jeton `test`.
 */
export function assertSafeTestDatabaseUrl(
  testDatabaseUrl: string | undefined,
  options?: {
    productionDatabaseUrl?: string;
    nodeEnv?: string;
    allowRemoteTestDatabase?: string;
    schemaPrefix?: string;
  }
): SafeTestDbContext {
  const trimmedTestUrl = testDatabaseUrl?.trim();
  if (!trimmedTestUrl) {
    throw new UnsafeTestDatabaseError(
      'TEST_DATABASE_URL absent : les tests d’intégration PostgreSQL exigent une base dédiée via TEST_DATABASE_URL (aucun fallback vers DATABASE_URL).'
    );
  }

  const effectiveNodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  if (effectiveNodeEnv === 'production') {
    throw new UnsafeTestDatabaseError(
      'Exécution bloquée : les tests d’intégration PostgreSQL ne peuvent jamais s’exécuter lorsque NODE_ENV=production.'
    );
  }

  const testTarget = extractTargetIdentity(trimmedTestUrl);

  const prodUrl = (options?.productionDatabaseUrl ?? process.env.DATABASE_URL)?.trim();
  if (prodUrl) {
    let prodTarget: ReturnType<typeof extractTargetIdentity> | null = null;
    try {
      prodTarget = extractTargetIdentity(prodUrl);
    } catch {
      prodTarget = null;
    }

    if (
      trimmedTestUrl === prodUrl ||
      (prodTarget &&
        prodTarget.hostname === testTarget.hostname &&
        prodTarget.port === testTarget.port &&
        prodTarget.databaseName === testTarget.databaseName)
    ) {
      throw new UnsafeTestDatabaseError(
        'Exécution bloquée : TEST_DATABASE_URL pointe vers la même base que DATABASE_URL. Utilisez une base ou instance de test distincte.'
      );
    }
  }

  if (
    !testTarget.databaseName ||
    /(^|[_-])(prod|production|live|staging|main|master)([_-]|\d|$)/i.test(testTarget.databaseName)
  ) {
    throw new UnsafeTestDatabaseError(
      `Exécution bloquée : le nom de base « ${testTarget.databaseName || '(vide)'} » est interdit (base de production ou non dédiée).`
    );
  }

  const isLocalHost =
    testTarget.hostname === 'localhost' ||
    testTarget.hostname === '127.0.0.1' ||
    testTarget.hostname === '::1';

  const isManagedProdHost =
    !isLocalHost && REMOTE_HOSTED_DB_PATTERNS.some((re) => re.test(testTarget.hostname));

  const allowRemote =
    (options?.allowRemoteTestDatabase ?? process.env.ALLOW_REMOTE_TEST_DATABASE) === 'true';

  if (isManagedProdHost && !allowRemote) {
    throw new UnsafeTestDatabaseError(
      `Exécution bloquée par sécurité : l’hôte distant « ${testTarget.hostname} » ressemble à une base managée/production. Utilisez un PostgreSQL local dédié aux tests ou activez explicitement ALLOW_REMOTE_TEST_DATABASE=true sur une base *_test isolée.`
    );
  }

  if (!isLocalHost && !allowRemote) {
    throw new UnsafeTestDatabaseError(
      `Exécution bloquée par sécurité : l’hôte distant « ${testTarget.hostname} » n’est pas local. Les tests distants requièrent ALLOW_REMOTE_TEST_DATABASE=true et une base nommée *_test.`
    );
  }

  // Exige explicitement le jeton « test » dans le nom de la base cible (y compris en local / tunnel SSH)
  // afin d'empêcher qu'un tunnel vers `/postgres` ou `/greens` ne passe pour une base de test locale.
  const explicitlyTestNamedDb = /(^|[_-])test([_-]|\d|$)/i.test(testTarget.databaseName);
  if (!explicitlyTestNamedDb) {
    throw new UnsafeTestDatabaseError(
      `Exécution bloquée : le nom de base « ${testTarget.databaseName} » doit contenir explicitement « test » (ex. greens_test) pour éviter toute exécution via tunnel local ou base partagée.`
    );
  }

  const prefix = (options?.schemaPrefix ?? 'mm_test').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  const safePrefix = prefix.startsWith('mm_test') ? prefix : `mm_test_${prefix}`;
  const suffix = `${Date.now()}_${process.pid}_${Math.random().toString(36).slice(2, 6)}`;
  const schemaName = `${safePrefix}_${suffix}`.slice(0, 48);

  return {
    url: trimmedTestUrl,
    schemaName,
    databaseName: testTarget.databaseName,
    hostname: testTarget.hostname,
  };
}
