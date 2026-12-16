import { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { AuthStatusPayload } from '../shared/types.ts';

interface AuthModalProps {
  open: boolean;
  authStatus: AuthStatusPayload | null;
  reasonMessage?: string | null;
  onClose: () => void;
  onSetup: (username: string, password: string) => Promise<void>;
  onLogin: (username: string, password: string) => Promise<void>;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025] focus:ring-2 focus:ring-[#C9F270]/60';

/** Vérification indicative côté client (la validation qui fait foi est côté serveur). */
function describePasswordIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 12) issues.push('au moins 12 caractères');
  const categories = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (categories < (password.length >= 16 ? 2 : 3)) {
    issues.push('mélanger majuscules, minuscules, chiffres ou symboles');
  }
  return issues;
}

export function AuthModal({ open, authStatus, reasonMessage, onClose, onSetup, onLogin }: AuthModalProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const adminConfigured = Boolean(authStatus?.adminConfigured);
  const setupMode = !adminConfigured;
  const setupAvailable = Boolean(authStatus?.setupAvailable);

  useEffect(() => {
    if (open && setupMode && !username && authStatus?.suggestedUsername) {
      setUsername(authStatus.suggestedUsername);
    }
  }, [open, setupMode, authStatus?.suggestedUsername, username]);

  if (!open) return null;

  const passwordIssues = setupMode ? describePasswordIssues(password) : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (username.trim().length < 3) {
      setError('Veuillez saisir votre identifiant administrateur.');
      return;
    }
    if (!password) {
      setError('Veuillez saisir votre mot de passe.');
      return;
    }
    if (setupMode) {
      if (passwordIssues.length > 0) {
        setError(`Mot de passe trop faible : ${passwordIssues.join(', ')}.`);
        return;
      }
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (setupMode) {
        await onSetup(username.trim(), password);
      } else {
        await onLogin(username.trim(), password);
      }
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentification refusée.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 py-5 bg-[#103025] text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl bg-[#C9F270] text-[#103025] flex items-center justify-center shrink-0">
              {setupMode ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </span>
            <div>
              <h2 id="auth-modal-title" className="text-base font-semibold text-white">
                {setupMode ? 'Créer le compte administrateur' : 'Connexion administrateur'}
              </h2>
              <p className="text-xs text-slate-200 mt-0.5">
                {setupMode
                  ? 'Première initialisation : choisissez votre identifiant et votre mot de passe.'
                  : 'Connectez-vous pour lancer les analyses, gérer le portefeuille et les paramètres.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre d'authentification"
            className="text-slate-300 hover:text-white transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
          {reasonMessage && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              {reasonMessage}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          {setupMode && !setupAvailable ? (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                Initialisation non disponible depuis cet appareil
              </div>
              <p>{authStatus?.setupBlockedReason ?? 'Aucun administrateur n’est configuré.'}</p>
              <p>
                Sur la machine qui exécute GREENS, ouvrez <span className="font-mono">http://localhost:3000</span>{' '}
                ou lancez <span className="font-mono">npm run admin:create</span>.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="auth-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Identifiant
                </label>
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {setupMode ? 'Nouveau mot de passe' : 'Mot de passe'}
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={setupMode ? 'new-password' : 'current-password'}
                  required
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={setupMode ? 'auth-password-help' : undefined}
                  className={inputClass}
                />
                {setupMode && (
                  <p id="auth-password-help" className="mt-1.5 text-[11px] text-slate-500">
                    12 à 128 caractères, en mélangeant majuscules, minuscules, chiffres ou symboles. Le
                    mot de passe ne doit pas contenir l’identifiant.
                    {password && passwordIssues.length > 0 && (
                      <span className="block text-amber-700 mt-0.5">À corriger : {passwordIssues.join(', ')}.</span>
                    )}
                  </p>
                )}
              </div>
              {setupMode && (
                <div>
                  <label htmlFor="auth-password-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirmer le mot de passe
                  </label>
                  <input
                    id="auth-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
            </>
          )}

          <div className="flex items-start gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg p-3">
            <ShieldCheck className="w-4 h-4 text-[#103025] shrink-0 mt-0.5" />
            <span>
              Mot de passe haché en Argon2id côté serveur, jamais stocké en clair. Session par jeton
              signé HMAC, valable 24 h et effacé à la fermeture de l’onglet.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Fermer
            </button>
            {(!setupMode || setupAvailable) && (
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white"
              >
                {submitting ? 'Vérification...' : setupMode ? 'Créer le compte et se connecter' : 'Se connecter'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
