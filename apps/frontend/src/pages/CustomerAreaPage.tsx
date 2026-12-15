import { Link } from 'react-router';
import { useFeature } from '../features/FeaturesContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { buttonClasses } from '../components/Button';
import { BookingsSection } from './area/BookingsSection';
import { DeletionPendingNotice } from './area/DeleteAccountSection';
import { PaymentReminderNotice } from './area/PaymentReminderNotice';
import { StatusAside } from './area/StatusAside';
import { PageTitle } from '../components/PageTitle';

/** «Le mie prenotazioni» (bozza `le-mie-prenotazioni.html`): le partite a sinistra, tessera, debito e strike a destra. */
export function CustomerAreaPage() {
  const { t } = useAreaTranslation();
  const disputes = useFeature('disputes');
  return (
    <div className="grid items-start gap-7 xl:grid-cols-[1fr_330px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageTitle title={t('area.title')} kicker={t('area.kicker')} />
          {disputes ? (
            <Link to="/area/assistenza" className={buttonClasses('secondary')}>
              {t('area.assistance')}
            </Link>
          ) : null}
        </div>
        <DeletionPendingNotice />
        <PaymentReminderNotice />
        <BookingsSection />
      </div>
      <StatusAside />
    </div>
  );
}
