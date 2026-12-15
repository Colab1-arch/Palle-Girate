import { loginRequestSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { PageTitle } from '../components/PageTitle';
import { Button } from '../components/Button';
import { TextField } from '../components/fields';
import { useFeature } from '../features/FeaturesContext';
import { errorMessage } from '../lib/errors';
import { useTranslation } from 'react-i18next';

export function LoginPage() {
  const { t } = useTranslation('public');
  const { login } = useAuth();
  const registration = useFeature('registration');
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = loginRequestSchema.safeParse({ login: loginName, password });
    if (!parsed.success) {
      setError(t('login.missingFields'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Il reindirizzamento lo fanno le guardie appena il contesto conosce l'utente (area del ruolo o cambio password).
      await login(parsed.data.login, parsed.data.password);
    } catch (e) {
      setError(errorMessage(t, e));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageTitle title={t('login.title')} kicker={t('login.kicker')} />
      <div className="grid items-start gap-7 lg:grid-cols-[520px_1fr]">
      <section className="flex flex-col gap-4 rounded-2xl border-2 border-line bg-paper px-[22px] py-5">
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4" noValidate>
        <TextField
          label={t('login.login')}
          name="login"
          autoComplete="username"
          autoCapitalize="none"
          value={loginName}
          onChange={(event) => { setLoginName(event.target.value); }}
        />
        <TextField
          label={t('login.password')}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => { setPassword(event.target.value); }}
        />
        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" disabled={busy}>
          {busy ? t('common.wait') : t('login.submit')}
        </Button>
      </form>
      <p className="text-[15.5px] text-moss">{t('login.forgotPassword')}</p>
      {registration ? (
        <p className="text-[15.5px]">
          {t('login.noAccount')}{' '}
          <Link to="/registrati" className="inline-flex min-h-11 items-center font-semibold underline">
            {t('login.registerLink')}
          </Link>
        </p>
      ) : null}
      </section>
      <section className="rounded-2xl bg-brand px-[26px] py-6 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]">
        <h2 className="display mb-2.5 text-[26px]">{t('login.guestTitle')}</h2>
        <p className="mb-4 max-w-[52ch] text-[16.5px]">{t('login.guestText')}</p>
        <Link to="/" className="inline-flex min-h-11 items-center rounded-[10px] bg-cream px-[22px] font-bold text-brand">
          {t('login.guestCta')}
        </Link>
      </section>
      </div>
    </div>
  );
}
