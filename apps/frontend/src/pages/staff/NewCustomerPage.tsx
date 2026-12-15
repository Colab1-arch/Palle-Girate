import { staffCreateCustomerSchema } from '@palle/shared';
import { useState, type SyntheticEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { offeredLocales, useFeature } from '../../features/FeaturesContext';
import { Alert } from '../../components/Alert';
import { PageTitle } from '../../components/PageTitle';
import { Button, buttonClasses } from '../../components/Button';
import { SelectField, TextField } from '../../components/fields';
import { api } from '../../lib/api';
import { invalidFields } from '../../lib/errors';
import { handoverSearch, readHandover } from '../../lib/handover';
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
  // Se è chi subentra dopo «Libera il campo», campo e ora liberati passano alla sua scheda.
  const [params] = useSearchParams();
  const carry = handoverSearch(readHandover(params));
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
        <PageTitle size="md" title={t('newCustomer.doneTitle')} />
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="flex flex-col gap-2 rounded-2xl bg-brand px-[22px] py-5 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]">
            <p className="kicker !text-cream/80">{t('newCustomer.cardNumber')}</p>
            <p className="font-display text-[34px] font-extrabold tracking-widest">{created.cardNumber}</p>
            <p className="font-bold">{t('newCustomer.validUntil', { date: format.shortDate(created.cardValidUntil) })}</p>
          </section>
          <section className="flex flex-col gap-2 rounded-2xl border-[3px] border-brand bg-paper px-[22px] py-[18px]">
            <p className="kicker">{t('newCustomer.password')}</p>
            <p className="select-all rounded-[10px] border-2 border-line bg-white px-[18px] py-3 text-center font-mono text-4xl font-bold tracking-widest">
              {created.temporaryPassword}
            </p>
            <Alert tone="info">{t('newCustomer.passwordOnlyOnce')}</Alert>
          </section>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/gestionale/tessera/${created.customerId}`} target="_blank" rel="noopener" className={buttonClasses()}>
            {t('customer.printCard')}
          </Link>
          <Link to={`/gestionale/clienti/${created.customerId}${carry}`} className={buttonClasses('secondary')}>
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
      <Link to={`/gestionale/cerca${carry}`} className="text-[15px] font-bold text-moss">{t('newCustomer.back')}</Link>
      <PageTitle size="md" title={t('newCustomer.title')} />
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_400px]">
      <section className="rounded-2xl border-2 border-line bg-paper px-[22px] pb-5 pt-[18px]" aria-labelledby="new-customer-data">
      <h2 id="new-customer-data" className="display mb-3.5 text-[22px]">{t('newCustomer.dataTitle')}</h2>
      <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-x-[18px] gap-y-3.5 sm:grid-cols-2" noValidate>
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
        <div className="flex flex-col gap-3 sm:col-span-2">
          {error ? <Alert>{error}</Alert> : null}
          <p className="text-[15.5px] text-moss">{t('newCustomer.explain')}</p>
          <div className="flex justify-end border-t border-line pt-4">
            <Button type="submit" disabled={busy}>
              {busy ? t('common.wait') : t('newCustomer.submit')}
            </Button>
          </div>
        </div>
      </form>
      </section>
      <section className="rounded-2xl bg-brand px-[22px] py-5 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]" aria-labelledby="new-customer-next">
        <h2 id="new-customer-next" className="display text-[22px]">{t('newCustomer.nextTitle')}</h2>
        <ol className="ml-5 mt-1.5 list-decimal">
          {(['1', '2', '3'] as const).map((k) => (
            <li key={k} className="mt-2 text-[16.5px]">
              <b className="display block text-[19px]">{t(`newCustomer.next${k}`)}</b>
              {t(`newCustomer.next${k}Text`)}
            </li>
          ))}
        </ol>
      </section>
      </div>
    </>
  );
}
