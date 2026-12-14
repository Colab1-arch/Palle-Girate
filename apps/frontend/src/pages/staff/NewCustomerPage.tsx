import { staffCreateCustomerSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { offeredLocales, useFeature } from '../../features/FeaturesContext';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { SelectField, TextField } from '../../components/fields';
import { api } from '../../lib/api';
import { invalidFields } from '../../lib/errors';
import { useRefreshStaff } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

type FormValues = Record<'firstName' | 'lastName' | 'birthDate' | 'email' | 'phone' | 'locale', string>;

const EMPTY: FormValues = { firstName: '', lastName: '', birthDate: '', email: '', phone: '', locale: 'it' };

interface Created {
  customerId: string;
  cardNumber: string;
  cardValidUntil: string;
  temporaryPassword: string;
}

/** Nuovo cliente in presenza: la tessera nasce già attiva e si consegna una password temporanea. */
export function NewCustomerPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const refresh = useRefreshStaff();
  const extraLanguages = useFeature('extra_languages');
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [badFields, setBadFields] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // La password temporanea vive solo qui, nello stato del componente: non va in cache né nel browser.
  const [created, setCreated] = useState<Created | null>(null);

  function bind(name: keyof FormValues) {
    return {
      name,
      value: values[name],
      error: badFields.has(name) ? t('form.invalid') : undefined,
      onChange: (event: { target: { value: string } }) => {
        setValues((current) => ({ ...current, [name]: event.target.value }));
      },
    };
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = staffCreateCustomerSchema.safeParse(values);
    if (!parsed.success) {
      setBadFields(new Set(parsed.error.issues.map((issue) => String(issue.path[0]))));
      return;
    }
    setBadFields(new Set());
    setBusy(true);
    try {
      setCreated(await api.post<Created>('/api/staff/customers', parsed.data));
      void refresh();
    } catch (e) {
      setBadFields(new Set(invalidFields(e)));
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <>
        <h2 className="text-2xl font-bold">{t('newCustomer.doneTitle')}</h2>
        <section className="flex flex-col gap-2">
          <p>{t('newCustomer.cardNumber')}</p>
          <p className="rounded-lg border-2 border-brand bg-white p-4 text-center text-3xl font-bold tracking-widest">{created.cardNumber}</p>
          <p>{t('newCustomer.validUntil', { date: format.shortDate(created.cardValidUntil) })}</p>
        </section>
        <section className="flex flex-col gap-2">
          <p>{t('newCustomer.password')}</p>
          <p className="select-all rounded-lg border-2 border-brand bg-white p-4 text-center font-mono text-4xl font-bold tracking-widest">
            {created.temporaryPassword}
          </p>
          <Alert tone="info">{t('newCustomer.passwordOnlyOnce')}</Alert>
        </section>
        <div className="flex flex-wrap gap-2">
          <Link to={`/gestionale/tessera/${created.customerId}`} target="_blank" rel="noopener" className={buttonClasses()}>
            {t('customer.printCard')}
          </Link>
          <Link to={`/gestionale/clienti/${created.customerId}`} className={buttonClasses('secondary')}>
            {t('newCustomer.openCustomer')}
          </Link>
          <Button
            variant="secondary"
            onClick={() => {
              setCreated(null);
              setValues(EMPTY);
            }}
          >
            {t('newCustomer.another')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('newCustomer.title')}</h2>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex max-w-xl flex-col gap-4" noValidate>
        <TextField label={t('newCustomer.firstName')} autoComplete="off" {...bind('firstName')} />
        <TextField label={t('newCustomer.lastName')} autoComplete="off" {...bind('lastName')} />
        <TextField label={t('newCustomer.birthDate')} type="date" autoComplete="off" {...bind('birthDate')} />
        <TextField label={t('newCustomer.email')} type="email" autoComplete="off" autoCapitalize="none" {...bind('email')} />
        <TextField label={t('newCustomer.phone')} type="tel" autoComplete="off" {...bind('phone')} />
        <SelectField label={t('newCustomer.locale')} {...bind('locale')}>
          {offeredLocales(extraLanguages).map((lng) => (
            <option key={lng} value={lng}>
              {t(`locales.${lng}`)}
            </option>
          ))}
        </SelectField>
        {error ? <Alert>{error}</Alert> : null}
        <p>{t('newCustomer.explain')}</p>
        <Button type="submit" disabled={busy}>
          {busy ? t('common.wait') : t('newCustomer.submit')}
        </Button>
      </form>
    </>
  );
}
