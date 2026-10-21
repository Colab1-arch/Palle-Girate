import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { buttonClasses } from '../components/Button';
import { LoginForm } from './LoginPage';
import { RegisterForm } from './RegisterPage';

function LoginContent() {
  const { t } = useTranslation('public');
  return (
    <>
      <h1 className="text-3xl font-bold">{t('login.title')}</h1>
      <LoginForm />
      <p className="font-semibold">{t('login.firstTime')}</p>
      <Link to="/registrati" className={buttonClasses('secondary')}>
        {t('login.createAccount')}
      </Link>
    </>
  );
}

function RegisterContent() {
  const { t } = useTranslation('public');
  // A registrazione finita il modulo mostra il proprio titolo e il link verso l'accesso: qui si toglie il resto.
  const [done, setDone] = useState(false);
  return (
    <>
      {done ? null : <h1 className="text-3xl font-bold">{t('register.title')}</h1>}
      <RegisterForm onDone={setDone} />
      {done ? null : (
        <>
          <p className="font-semibold">{t('register.haveAccount')}</p>
          <Link to="/accedi" className={buttonClasses('secondary')}>
            {t('register.loginLink')}
          </Link>
        </>
      )}
    </>
  );
}

/** Accesso e registrazione in una sola scheda centrata: il link in fondo passa dall'uno all'altra. */
export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  return (
    <section className="mx-auto max-w-md rounded-2xl bg-surface p-6 shadow-card">
      {/* key={mode}: a ogni passaggio il contenuto riparte da zero, con la dissolvenza */}
      <div key={mode} className="flex animate-fade-up flex-col gap-4">
        {mode === 'login' ? <LoginContent /> : <RegisterContent />}
      </div>
    </section>
  );
}
