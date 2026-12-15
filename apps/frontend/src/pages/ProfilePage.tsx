import { Link } from 'react-router';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
import { buttonClasses } from '../components/Button';
import { Loading } from '../components/Loading';
import { errorMessage } from '../lib/errors';
import { useCustomerStatus } from '../lib/queries';
import { DeleteAccountSection } from './area/DeleteAccountSection';
import { ProfileForm } from './area/ProfileSection';
import { PageTitle } from '../components/PageTitle';

/** «Profilo» (voce del menu): i dati del socio e le cose che si possono fare (password, privacy, cancellazione). */
export function ProfilePage() {
  const { t } = useAreaTranslation();
  const status = useCustomerStatus();
  const kicker = status.data ? t('profile.kicker', { name: `${status.data.firstName} ${status.data.lastName}`, number: status.data.card?.number ?? '—' }) : '';
  return (
    <div className="flex flex-col gap-4">
      <PageTitle title={t('profile.pageTitle')} kicker={kicker} />
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_420px]">
        <section className="rounded-2xl border-2 border-line bg-paper px-[22px] pb-5 pt-[18px]" aria-labelledby="profile-data">
          <h2 id="profile-data" className="display mb-3.5 flex items-center justify-between text-[22px]">
            {t('profile.dataTitle')}
            <em className="font-sans text-[15px] font-normal normal-case not-italic text-moss">{t('profile.dataHint')}</em>
          </h2>
          {status.isPending ? <Loading /> : null}
          {status.isError ? <Alert>{errorMessage(t, status.error)}</Alert> : null}
          {status.data ? <ProfileForm status={status.data} /> : null}
        </section>
        <div className="flex flex-col gap-[18px]">
          <section className="rounded-2xl border-2 border-line bg-paper px-[22px] py-[18px]">
            <h2 className="display mb-2 text-[22px]">{t('profile.passwordTitle')}</h2>
            <p className="mb-3">{t('profile.passwordText')}</p>
            <Link to="/cambia-password" className={buttonClasses('secondary')}>
              {t('profile.changePassword')}
            </Link>
          </section>
          <section className="rounded-2xl border-2 border-line bg-paper px-[22px] py-[18px]">
            <h2 className="display mb-2 text-[22px]">{t('profile.privacyTitle')}</h2>
            <p className="mb-3">{t('profile.privacyText')}</p>
            <Link to="/privacy" className="font-bold underline underline-offset-4">
              {t('profile.privacyLink')} ›
            </Link>
          </section>
          <DeleteAccountSection />
        </div>
      </div>
    </div>
  );
}
