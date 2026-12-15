import { profilePatchRequestSchema, type CustomerProfile } from '@palle/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { effectiveLocale, offeredLocales, useFeature } from '../../features/FeaturesContext';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { SelectField, TextField } from '../../components/fields';
import { Loading } from '../../components/Loading';
import { api } from '../../lib/api';
import { errorMessage, invalidFields } from '../../lib/errors';
import { keys, useCustomerStatus } from '../../lib/queries';
import type { CustomerStatus } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { DeleteAccountSection } from './DeleteAccountSection';

const FIELDS = ['firstName', 'lastName', 'birthDate', 'email', 'phone', 'locale'] as const;
type Field = (typeof FIELDS)[number];
type FormValues = Record<Field, string>;

function valuesOf(status: CustomerStatus, extraLanguages: boolean): FormValues {
  return {
    firstName: status.firstName,
    lastName: status.lastName,
    birthDate: status.birthDate ?? '',
    email: status.email ?? '',
    phone: status.phone ?? '',
    locale: effectiveLocale(status.locale, extraLanguages),
  };
}

export function ProfileForm({ status }: { status: CustomerStatus }) {
  const { t, i18n } = useAreaTranslation();
  const format = useFormatters();
  const { refresh } = useAuth();
  const queryClient = useQueryClient();
  const extraLanguages = useFeature('extra_languages');
  const original = valuesOf(status, extraLanguages);
  const [values, setValues] = useState<FormValues>(original);
  const [badFields, setBadFields] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<'saved' | 'unchanged' | null>(null);
  const save = useMutation({
    mutationFn: (patch: Partial<CustomerProfile>) => api.patch('/api/me/profile', patch),
    onSuccess: async (_data, patch) => {
      setNotice('saved');
      if (patch.locale) await i18n.changeLanguage(patch.locale);
      await Promise.all([queryClient.invalidateQueries({ queryKey: keys.status }), refresh()]);
    },
    onError: (error) => {
      setBadFields(new Set(invalidFields(error)));
    },
  });

  function bind(name: Field) {
    return {
      name,
      value: values[name],
      error: badFields.has(name) ? t('fields.invalid') : undefined,
      onChange: (event: { target: { value: string } }) => {
        setNotice(null);
        setValues((current) => ({ ...current, [name]: event.target.value }));
      },
    };
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    save.reset();
    // Si inviano solo i dati cambiati.
    const changed = Object.fromEntries(FIELDS.filter((name) => values[name] !== original[name]).map((name) => [name, values[name]]));
    if (Object.keys(changed).length === 0) {
      setBadFields(new Set());
      setNotice('unchanged');
      return;
    }
    const parsed = profilePatchRequestSchema.safeParse(changed);
    if (!parsed.success) {
      setBadFields(new Set(parsed.error.issues.map((issue) => String(issue.path[0]))));
      setNotice(null);
      return;
    }
    setBadFields(new Set());
    setNotice(null);
    save.mutate(parsed.data);
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-x-[18px] gap-y-3.5 sm:grid-cols-2" noValidate>
      <TextField label={t('register.firstName')} autoComplete="given-name" {...bind('firstName')} />
      <TextField label={t('register.lastName')} autoComplete="family-name" {...bind('lastName')} />
      <TextField label={t('register.birthDate')} type="date" autoComplete="bday" {...bind('birthDate')} />
      <TextField label={t('register.email')} type="email" autoComplete="email" autoCapitalize="none" hint={t('profile.emailHint')} {...bind('email')} />
      <TextField label={t('register.phone')} type="tel" autoComplete="tel" {...bind('phone')} />
      <SelectField label={t('register.locale')} {...bind('locale')}>
        {offeredLocales(extraLanguages).map((lng) => (
          <option key={lng} value={lng}>
            {t(`languages.${lng}`)}
          </option>
        ))}
      </SelectField>
      {status.card ? (
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="font-semibold">
            {t('profile.cardField')} <span className="font-normal text-moss">· {t('profile.cardRenew')}</span>
          </span>
          <p className="min-h-11 rounded-[12px] border-2 border-line px-3 py-2 font-bold text-past-fg">
            {t('aside.number', { number: status.card.number })}
            {status.card.validUntil ? ` · ${t('aside.until', { date: format.shortDate(status.card.validUntil) })}` : ''}
          </p>
        </div>
      ) : null}
      <div className="flex flex-col gap-3 sm:col-span-2">
        {save.error ? <Alert>{errorMessage(t, save.error)}</Alert> : null}
        {notice === 'saved' ? <Alert tone="info">{t('profile.saved')}</Alert> : null}
        {notice === 'unchanged' ? <Alert tone="info">{t('profile.unchanged')}</Alert> : null}
        <div className="flex justify-end gap-3 border-t border-line pt-4">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? t('common.wait') : t('profile.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** Dati personali e lingua; il cambio password ha la sua pagina. */
export function ProfileSection() {
  const { t } = useAreaTranslation();
  const status = useCustomerStatus();

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-bold">{t('profile.title')}</h2>
      {status.isPending ? <Loading /> : null}
      {status.isError ? <Alert>{errorMessage(t, status.error)}</Alert> : null}
      {status.data ? <ProfileForm status={status.data} /> : null}
      <Link to="/cambia-password" className={`${buttonClasses('secondary')} self-start`}>
        {t('profile.changePassword')}
      </Link>
      <DeleteAccountSection />
    </div>
  );
}
