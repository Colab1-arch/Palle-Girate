import { useTranslation } from 'react-i18next';
import { ApiError } from './api';
import { errorMessage } from './errors';

/**
 * Traduzioni del gestionale (solo italiano, D23) e messaggi d'errore in parole semplici.
 * Gli errori hanno prima un testo pensato per la reception (`staff:errors.*`), poi quello generale di `public:errors.*`.
 */
export function useStaffT() {
  const { t } = useTranslation('staff', { lng: 'it' });
  const { t: tPublic } = useTranslation('public', { lng: 'it' });
  const errorText = (error: unknown): string => {
    const specific = error instanceof ApiError ? t(`errors.${error.code}`, { defaultValue: '' }) : '';
    return specific !== '' ? specific : errorMessage(tPublic, error);
  };
  return { t, errorText };
}
