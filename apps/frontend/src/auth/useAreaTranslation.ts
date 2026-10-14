import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import { isStaff } from './types';

/** Traduzioni del namespace `public`; per il personale sempre in italiano (D23: gestionale solo IT). */
export function useAreaTranslation() {
  const { user } = useAuth();
  return useTranslation('public', { lng: isStaff(user) ? 'it' : undefined });
}
