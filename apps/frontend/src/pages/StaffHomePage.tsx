import { useAuth } from '../auth/AuthContext';
import { useTranslation } from 'react-i18next';

export function StaffHomePage() {
  const { t } = useTranslation('staff', { lng: 'it' });
  const { user } = useAuth();
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-3xl font-bold">{t('home.title')}</h1>
      {user && user.role !== 'customer' ? <p>{t(`role.${user.role}`)}</p> : null}
    </div>
  );
}
