import { changePasswordRequestSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { homePathFor } from '../auth/types';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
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
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl font-bold">{t('changePassword.title')}</h1>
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
    </div>
  );
}
