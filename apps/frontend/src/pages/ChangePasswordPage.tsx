import { changePasswordRequestSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { homePathFor } from '../auth/types';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
import { PageTitle } from '../components/PageTitle';
import { Button } from '../components/Button';
import { TextField } from '../components/fields';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';

export function ChangePasswordPage() {
  const { t } = useAreaTranslation();
  const { user, refresh } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = changePasswordRequestSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setError(t('errors.INVALID_INPUT'));
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/auth/change-password', parsed.data);
      await refresh();
      setChanged(true);
    } catch (e) {
      setError(errorMessage(t, e));
      setBusy(false);
    }
  }

  // Si riparte solo quando il contesto conosce il nuovo stato dell'utente: altrimenti la guardia rimanderebbe qui.
  if (changed && user && !user.mustChangePassword) return <Navigate to={homePathFor(user.role)} replace state={{ passwordChanged: true }} />;

  return (
    <div className="flex flex-col gap-5">
      <PageTitle title={t('changePassword.title')} kicker={user?.mustChangePassword ? t('changePassword.firstAccess') : undefined} />
      <div className="grid items-start gap-7 lg:grid-cols-[520px_1fr]">
      <section className="flex flex-col gap-4 rounded-2xl border-2 border-line bg-paper px-[22px] py-5">
      {user?.mustChangePassword && user.role === 'customer' ? (
        <p className="flex gap-2" aria-hidden="true">
          <span className="rounded-full bg-brand px-3 py-1.5 text-[13px] font-bold uppercase tracking-[.07em] text-cream">{t('changePassword.stepPassword')}</span>
          <span className="rounded-full border-2 border-line px-3 py-1 text-[13px] font-bold uppercase tracking-[.07em] text-moss">{t('changePassword.stepPrivacy')}</span>
        </p>
      ) : null}
      {user?.mustChangePassword ? <Alert tone="info">{t('changePassword.required')}</Alert> : null}
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4" noValidate>
        <TextField
          label={t('changePassword.currentPassword')}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => {
            setCurrentPassword(event.target.value);
          }}
        />
        <TextField
          label={t('changePassword.newPassword')}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint={t('changePassword.newPasswordHint')}
          value={newPassword}
          onChange={(event) => {
            setNewPassword(event.target.value);
          }}
        />
        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" disabled={busy}>
          {busy ? t('common.wait') : t('changePassword.submit')}
        </Button>
      </form>
      </section>
      {user?.mustChangePassword ? (
        <section className="chosen rounded-xl border-2 px-4 py-3">
          <h2 className="display mb-1 text-xl">{t('changePassword.whyTitle')}</h2>
          <p className="text-[16.5px]">{t('changePassword.whyText')}</p>
        </section>
      ) : null}
      </div>
    </div>
  );
}
