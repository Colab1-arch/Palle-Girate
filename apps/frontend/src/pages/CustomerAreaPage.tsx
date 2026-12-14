import { Link, useSearchParams } from 'react-router';
import { useFeature } from '../features/FeaturesContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Button, buttonClasses } from '../components/Button';
import { BookingsSection } from './area/BookingsSection';
import { DeletionPendingNotice } from './area/DeleteAccountSection';
import { PaymentReminderNotice } from './area/PaymentReminderNotice';
import { ProfileSection } from './area/ProfileSection';
import { StatusSection } from './area/StatusSection';

const SECTIONS = ['bookings', 'status', 'profile'] as const;
type Section = (typeof SECTIONS)[number];

export function CustomerAreaPage() {
  const { t } = useAreaTranslation();
  const disputes = useFeature('disputes');
  const [params, setParams] = useSearchParams();
  const section: Section = SECTIONS.find((s) => s === params.get('sezione')) ?? 'bookings';

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">{t('area.title')}</h1>
      <nav aria-label={t('area.sections')} className="flex flex-wrap gap-2">
        {SECTIONS.map((name) => (
          <Button
            key={name}
            variant={name === section ? 'primary' : 'secondary'}
            aria-current={name === section ? 'true' : undefined}
            onClick={() => { setParams(name === 'bookings' ? {} : { sezione: name }, { replace: true }); }}
          >
            {t(`area.section.${name}`)}
          </Button>
        ))}
        {disputes ? (
          <Link to="/area/assistenza" className={buttonClasses('secondary')}>
            {t('area.assistance')}
          </Link>
        ) : null}
      </nav>
      <DeletionPendingNotice />
      <PaymentReminderNotice />
      {section === 'bookings' ? <BookingsSection /> : null}
      {section === 'status' ? <StatusSection /> : null}
      {section === 'profile' ? <ProfileSection /> : null}
    </div>
  );
}
