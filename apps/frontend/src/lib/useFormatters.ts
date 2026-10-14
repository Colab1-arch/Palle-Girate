import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { isStaff } from '../auth/types';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { createFormatters, type Formatters } from './format';

/** Lingua mostrata: il personale vede sempre l'italiano (come `useAreaTranslation`). */
export function useDisplayLanguage(): string {
  const { user } = useAuth();
  const { i18n } = useAreaTranslation();
  return isStaff(user) ? 'it' : (i18n.resolvedLanguage ?? 'it');
}

/** Formattatori di date, orari, prezzi e durate nella lingua mostrata. */
export function useFormatters(): Formatters {
  const lng = useDisplayLanguage();
  return useMemo(() => createFormatters(lng), [lng]);
}
