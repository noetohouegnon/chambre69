import { useState } from 'react';
import { KeyRound, UserRound } from 'lucide-react';

interface AdminAccountPanelProps {
  username?: string;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg bg-[#F7F8F7] border border-slate-200 text-slate-900 focus:outline-none focus:border-[#103025] focus:ring-2 focus:ring-[#C9F270]/60';

/** Section « Compte administrateur » des paramètres : changement du mot de passe. */
export function AdminAccountPanel({ username, onChangePassword }: AdminAccountPanelProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!currentPassword || !newPassword) {
      setFeedback({ type: 'err', text: 'Renseignez le mot de passe actuel et le nouveau mot de passe.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'err', text: 'La confirmation ne correspond pas au nouveau mot de passe.' });
      return;
    }
    setBusy(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({
        type: 'ok',
        text: 'Mot de passe modifié. Les autres sessions ont été révoquées ; cette session reste active.',
      });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Échec du changement.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl bg-white border border-slate-200/90 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
        <UserRound className="w-4 h-4 text-[#103025]" />
        <h3 className="text-base font-semibold text-slate-900">Compte administrateur</h3>
        {username && (
          <span className="ml-auto text-xs text-slate-500">
            Identifiant : <span className="font-mono font-semibold text-slate-800">{username}</span>
          </span>
        )}
      </div>
      <form onSubmit={submit} className="p-6 grid gap-4 sm:grid-cols-3" noValidate>
        <div>
          <label htmlFor="acc-current" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Mot de passe actuel
          </label>
          <input
            id="acc-current"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="acc-new" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Nouveau mot de passe
          </label>
          <input
            id="acc-new"
            type="password"
            autoComplete="new-password"
            maxLength={128}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="acc-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Confirmer
          </label>
          <input
            id="acc-confirm"
            type="password"
            autoComplete="new-password"
            maxLength={128}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            12 à 128 caractères, plusieurs types de caractères, sans l’identifiant. Haché en Argon2id.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#103025] hover:bg-[#164233] disabled:opacity-50 text-white"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {busy ? 'Modification...' : 'Changer le mot de passe'}
          </button>
        </div>
        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`sm:col-span-3 rounded-lg px-3.5 py-2.5 text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </form>
    </section>
  );
}
