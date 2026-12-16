import type { NextFunction, Request, Response } from 'express';
import type { AuthService } from '../services/auth/authService.ts';

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : undefined;
}

export function createRequireAuthMiddleware(authService: AuthService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error:
          'Authentification requise pour effectuer cette opération. Connectez-vous en tant qu’opérateur.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    try {
      const payload = await authService.verifyToken(token);
      if (!payload) {
        res.status(401).json({
          error: 'Session expirée, révoquée ou jeton d’authentification invalide.',
          code: 'INVALID_TOKEN',
        });
        return;
      }

      (req as Request & { authUser?: { role: 'admin' } }).authUser = {
        role: payload.role,
      };
      next();
    } catch {
      res.status(500).json({
        error: 'Erreur interne lors de la vérification de session.',
        code: 'AUTH_VERIFICATION_ERROR',
      });
    }
  };
}
