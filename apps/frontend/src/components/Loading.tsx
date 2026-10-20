import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Alert } from './Alert';

export function Loading() {
  const { t } = useTranslation('public');
  return (
    <p role="status" className="p-6 text-base font-medium">
      {t('common.loading')}
    </p>
  );
}

/** Schermata d'errore con un solo pulsante «Riprova» (per esempio quando /api/auth/me non risponde). */
export function LoadError({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry: () => void }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <Alert>{message}</Alert>
      <Button onClick={onRetry}>{retryLabel}</Button>
    </div>
  );
}
