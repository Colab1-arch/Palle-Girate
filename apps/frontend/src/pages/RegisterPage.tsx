import { registerRequestSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from '../components/Alert';
import { offeredLocales, useFeature } from '../features/FeaturesContext';
import { Button, buttonClasses } from '../components/Button';
import { SelectField, TextField } from '../components/fields';
import { api } from '../lib/api';
import { errorMessage, invalidFields } from '../lib/errors';

interface RegisterResponse {
  customerId: string;
  cardNumber: string;
}

type FormValues = Record<'firstName' | 'lastName' | 'birthDate' | 'email' | 'phone' | 'password' | 'locale', string>;

export function RegisterPage() {
  const { t, i18n } = useTranslation('public');
  const extraLanguages = useFeature('extra_languages');
  const [values, setValues] = useState<FormValues>({
    firstName: '',
    lastName: '',
    birthDate: '',
    email: '',
    phone: '',
    password: '',
    locale: i18n.resolvedLanguage ?? 'it',
  });
  const [badFields, setBadFields] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cardNumber, setCardNumber] = useState<string | null>(null);

  function bind(name: keyof FormValues) {
    return {
      name,
      value: values[name],
      error: badFields.has(name) ? t('fields.invalid') : undefined,
      onChange: (event: { target: { value: string } }) => {
        setValues((current) => ({ ...current, [name]: event.target.value }));
      },
    };
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = registerRequestSchema.safeParse(values);
    if (!parsed.success) {
      setBadFields(new Set(parsed.error.issues.map((issue) => String(issue.path[0]))));
      return;
    }
    setBadFields(new Set());
    setBusy(true);
    try {
      const result = await api.post<RegisterResponse>('/api/auth/register', parsed.data);
      setCardNumber(result.cardNumber);
    } catch (e) {
      setBadFields(new Set(invalidFields(e)));
      setError(errorMessage(t, e));
      setBusy(false);
    }
  }

  if (cardNumber !== null) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <h1 className="text-3xl font-bold">{t('register.successTitle')}</h1>
        <p>{t('register.cardNumber')}</p>
        <p className="rounded-lg border-2 border-brand bg-white p-4 text-center text-3xl font-bold tracking-widest">{cardNumber}</p>
        <Alert tone="info">{t('register.successMessage')}</Alert>
        <Link to="/accedi" className={buttonClasses()}>
          {t('register.goToLogin')}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl font-bold">{t('register.title')}</h1>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4" noValidate>
        <TextField label={t('register.firstName')} autoComplete="given-name" {...bind('firstName')} />
        <TextField label={t('register.lastName')} autoComplete="family-name" {...bind('lastName')} />
        <TextField label={t('register.birthDate')} type="date" autoComplete="bday" {...bind('birthDate')} />
        <TextField label={t('register.email')} type="email" autoComplete="email" autoCapitalize="none" {...bind('email')} />
        <TextField label={t('register.phone')} type="tel" autoComplete="tel" {...bind('phone')} />
        <TextField
          label={t('register.password')}
          type="password"
          autoComplete="new-password"
          hint={t('register.passwordHint')}
          {...bind('password')}
        />
        <SelectField label={t('register.locale')} {...bind('locale')}>
          {offeredLocales(extraLanguages).map((lng) => (
            <option key={lng} value={lng}>
              {t(`languages.${lng}`)}
            </option>
          ))}
        </SelectField>
        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" disabled={busy}>
          {busy ? t('common.wait') : t('register.submit')}
        </Button>
      </form>
      <p>
        {t('register.haveAccount')}{' '}
        <Link to="/accedi" className="inline-flex min-h-11 items-center font-semibold underline">
          {t('register.loginLink')}
        </Link>
      </p>
    </div>
  );
}
