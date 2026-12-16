import { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import type { AuthStatusPayload } from '../shared/types.ts';

interface AuthModalProps {
  open: boolean;
  authStatus: AuthStatusPayload | null;
  reasonMessage?: string | null;
  onClose: () => void;
  onBootstrap: (passcode: string, setupToken?: string) => Promise<void>;
  onLogin: (passcode: string) => Promise<void>;
}

export function AuthModal({
  open,
  authStatus,
  reasonMessage,
  onClose,
  onBootstrap,
  onLogin,
}: AuthModalProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [rescueOpen, setRescueOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const needsBootstrap = Boolean(authStatus?.needsBootstrap);
  const requiresSetupToken = Boolean(authStatus?.requiresSetupToken);
  const canClaimWithoutToken = Boolean(authStatus?.canClaimWithoutToken);
  const bootstrapConfigured = Boolean(authStatus?.bootstrapConfigured);
  const isEnvPasscode = authStatus?.authMode === 'env_passcode';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsBootstrap && passcode.length < 12) {
      setError('Lors de la création initiale, le code d’accès doit contenir au moins 12 caractères.');
      return;
    }

    if (!needsBootstrap && passcode.trim().length < 4) {
      setError('Veuillez saisir votre code d’accès opérateur.');
      return;
    }

    if (needsBootstrap && passcode !== confirmPasscode) {
      setError('Les deux codes saisis ne correspondent pas.');
      return;
    }

    if (needsBootstrap && requiresSetupToken && !setupToken.trim()) {
      setError('Le jeton de secours (BOOTSTRAP_SETUP_TOKEN) est requis pour cette initialisation.');
      return;
    }

    setSubmitting(true);
    try {
      if (needsBootstrap) {
        await onBootstrap(passcode, requiresSetupToken ? setupToken.trim() : undefined);
      } else {
        await onLogin(passcode);
      }
      setPasscode('');
      setConfirmPasscode('');
      setSetupToken('');
      setRescueOpen(false);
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
              {needsBootstrap ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </span>
            <div>
              <h2 id="auth-modal-title" className="text-base font-semibold text-white">
                {!needsBootstrap
                  ? 'Connexion opérateur'
                  : canClaimWithoutToken
                    ? 'Créer votre code opérateur'
                    : 'Configurer l’accès opérateur'}
              </h2>
              <p className="text-xs text-slate-200 mt-0.5">
                {!needsBootstrap
                  ? isEnvPasscode
                    ? 'Saisissez votre code ADMIN_PASSCODE pour déverrouiller la session.'
                    : 'Saisissez votre code opérateur pour lancer les analyses, gérer le portefeuille ou les paramètres.'
                  : canClaimWithoutToken
                    ? 'Premier accès : choisissez un code robuste (aucun second jeton requis).'
                    : 'Définissez ADMIN_PASSCODE côté serveur ou utilisez la procédure de secours.'}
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {reasonMessage && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              {reasonMessage}
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Parcours normal : connexion directe (ADMIN_PASSCODE ou code déjà enregistré) */}
          {!needsBootstrap && (
            <div>
              <label htmlFor="auth-passcode" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Code d’accès opérateur
              </label>
              <input
                id="auth-passcode"
                type="password"
                autoFocus
                required
                minLength={4}
                maxLength={128}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Saisissez votre code opérateur..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
              />
            </div>
          )}

          {/* Premier accès sans jeton requis (développement / prévisualisation sans BOOTSTRAP_SETUP_TOKEN) */}
          {needsBootstrap && canClaimWithoutToken && (
            <>
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 leading-relaxed">
                Définissez directement votre code d’accès unique ci-dessous (min. 12 caractères,
                chiffres + majuscules/minuscules). Pour une connexion permanente sans réinitialisation,
                ajoutez <span className="font-mono font-semibold">ADMIN_PASSCODE</span> dans{' '}
                <span className="font-mono">Google AI Studio &gt; Settings &gt; Secrets</span>.
              </div>
              <div>
                <label htmlFor="auth-passcode" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nouveau code d’accès (12 à 128 car.)
                </label>
                <input
                  id="auth-passcode"
                  type="password"
                  autoFocus
                  required
                  minLength={12}
                  maxLength={128}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Ex. phrase robuste d’au moins 12 caractères..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
                />
              </div>
              <div>
                <label
                  htmlFor="auth-passcode-confirm"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Confirmer le code d’accès
                </label>
                <input
                  id="auth-passcode-confirm"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Confirmez le code..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
                />
              </div>
            </>
          )}

          {/* Aucun ADMIN_PASSCODE et jeton de secours exigé (production ou BOOTSTRAP_SETUP_TOKEN présent) */}
          {needsBootstrap && requiresSetupToken && (
            <div className="space-y-3">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs text-emerald-950 space-y-1.5">
                <div className="font-semibold">Méthode recommandée (sans jeton) :</div>
                <p className="leading-relaxed">
                  Ajoutez la variable <span className="font-mono font-semibold">ADMIN_PASSCODE</span>{' '}
                  (12+ caractères robustes) dans{' '}
                  <span className="font-mono">Google AI Studio &gt; Settings &gt; Secrets</span>,
                  puis redémarrez l’application. Vous vous connecterez ensuite directement avec ce
                  seul code.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#F7F8F7] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setRescueOpen((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  <span>Procédure de secours (initialisation par jeton)</span>
                  {rescueOpen ? (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                {rescueOpen && (
                  <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-slate-200 bg-white">
                    {!bootstrapConfigured && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-2">
                        Aucun <span className="font-mono">BOOTSTRAP_SETUP_TOKEN</span> n’est défini
                        côté serveur. Définissez plutôt{' '}
                        <span className="font-mono font-semibold">ADMIN_PASSCODE</span> dans les
                        secrets serveur.
                      </p>
                    )}
                    <div>
                      <label
                        htmlFor="auth-setup-token"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Jeton de secours (BOOTSTRAP_SETUP_TOKEN)
                      </label>
                      <input
                        id="auth-setup-token"
                        type="password"
                        required={rescueOpen}
                        value={setupToken}
                        onChange={(e) => setSetupToken(e.target.value)}
                        placeholder="Jeton serveur..."
                        className="w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-passcode-rescue"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Nouveau code d’accès (12 à 128 car.)
                      </label>
                      <input
                        id="auth-passcode-rescue"
                        type="password"
                        required={rescueOpen}
                        minLength={12}
                        maxLength={128}
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="Saisissez le nouveau code..."
                        className="w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-passcode-confirm-rescue"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Confirmer le code d’accès
                      </label>
                      <input
                        id="auth-passcode-confirm-rescue"
                        type="password"
                        required={rescueOpen}
                        minLength={12}
                        maxLength={128}
                        value={confirmPasscode}
                        onChange={(e) => setConfirmPasscode(e.target.value)}
                        placeholder="Confirmez le code..."
                        className="w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg p-3">
            <ShieldCheck className="w-4 h-4 text-[#103025] shrink-0 mt-0.5" />
            <span>
              Session sécurisée par jeton Bearer HMAC conservé uniquement en mémoire vive (aucun
              secret enregistré dans le navigateur).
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
            {(!needsBootstrap || canClaimWithoutToken || rescueOpen) && (
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white"
              >
                {submitting
                  ? 'Vérification...'
                  : needsBootstrap
                    ? 'Enregistrer et se connecter'
                    : 'Se connecter'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
