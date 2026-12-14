import { useState } from 'react';
import { Outlet } from 'react-router';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { PrivacyNotice } from '../pages/PrivacyPage';
import { useAuth } from './AuthContext';
import { useAreaTranslation } from './useAreaTranslation';

/** Al primo accesso il cliente legge l'informativa privacy e conferma: finché non lo fa, l'area non si apre. */
export function PrivacyGate() {
  const { user, refresh } = useAuth();
  const { t } = useAreaTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user?.privacyPending) return <Outlet />;

  async function handleRead() {
    setError(null);
    setBusy(true);
    try {
      await api.post('/api/me/privacy/read');
      await refresh();
    } catch (e) {
      setError(errorMessage(t, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <PrivacyNotice />
      {error ? <Alert>{error}</Alert> : null}
      <div>
        <Button disabled={busy} onClick={() => void handleRead()}>
          {t('privacy.read')}
        </Button>
      </div>
    </div>
  );
}
