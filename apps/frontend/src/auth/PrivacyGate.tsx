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
    <div className="grid items-start gap-7 lg:grid-cols-[760px_1fr]">
      <PrivacyNotice />
      <aside className="flex flex-col gap-3 lg:sticky lg:top-4">
        <p className="flex gap-2" aria-hidden="true">
          <span className="rounded-full border-2 border-line px-3 py-1 text-[13px] font-bold uppercase tracking-[.07em] text-moss">{t('changePassword.stepPassword')}</span>
          <span className="rounded-full bg-brand px-3 py-1.5 text-[13px] font-bold uppercase tracking-[.07em] text-cream">{t('changePassword.stepPrivacy')}</span>
        </p>
        <section className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-paper px-[22px] py-[18px]">
          <h2 className="display text-[22px]">{t('privacy.lastStep')}</h2>
          <p className="text-[16.5px]">{t('privacy.lastStepText')}</p>
          {error ? <Alert>{error}</Alert> : null}
          <Button disabled={busy} onClick={() => void handleRead()}>
            {t('privacy.read')}
          </Button>
        </section>
        <p className="text-[15.5px] text-moss">{t('privacy.always')}</p>
      </aside>
    </div>
  );
}
