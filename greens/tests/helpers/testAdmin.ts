import type { AuthService } from '../../src/server/services/auth/authService.ts';

/** Identifiants administrateur utilisés UNIQUEMENT par les tests (jamais par l'application). */
export const TEST_ADMIN = { username: 'ops-test', password: 'X9kP!mQ7#vR4tZ8@' } as const;
export const TEST_ADMIN_LOGIN_BODY = JSON.stringify(TEST_ADMIN);

/** Crée l'administrateur de test via le chemin « CLI » (contexte de confiance). */
export async function provisionTestAdmin(authService: AuthService): Promise<void> {
  const res = await authService.createInitialAdmin(TEST_ADMIN.username, TEST_ADMIN.password, 'cli');
  if (!res.ok && res.code !== 'ALREADY_INITIALIZED') {
    throw new Error(`Impossible de créer l'administrateur de test : ${res.error}`);
  }
}
