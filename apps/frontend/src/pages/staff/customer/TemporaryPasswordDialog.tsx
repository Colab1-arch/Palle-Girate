import { useState } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { api } from '../../../lib/api';
import { useStaffT } from '../../../lib/useStaffT';

/** Mostra una password temporanea in grande, una sola volta. */
export function TemporaryPasswordShown({ password, onClose }: { password: string; onClose: () => void }) {
  const { t } = useStaffT();
  return (
    // Si vede una sola volta: Esc non la chiude, solo il pulsante.
    <Modal title={t('password.shownTitle')} dismissible={false} onClose={onClose}>
      <p>{t('password.shownText')}</p>
      <p className="select-all rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-4 text-center font-mono text-4xl font-bold tracking-widest">{password}</p>
      <Alert tone="info">{t('password.onlyOnce')}</Alert>
      <Button onClick={onClose}>{t('password.done')}</Button>
    </Modal>
  );
}

/**
 * Genera una password temporanea (POST su `endpoint`) e la mostra una sola volta, in grande.
 * Resta solo nello stato di questo componente: niente cache delle query, niente archivio del browser.
 */
export function TemporaryPasswordDialog({ endpoint, text, onClose }: { endpoint: string; text: string; onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ temporaryPassword: string }>(endpoint);
      setShown(result.temporaryPassword);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (shown !== null) return <TemporaryPasswordShown password={shown} onClose={onClose} />;

  return (
    <Modal title={t('password.title')} onClose={onClose}>
      <p>{text}</p>
      {error ? <Alert>{error}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={busy} onClick={() => void generate()}>
          {busy ? t('common.wait') : t('password.confirm')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('password.cancel')}
        </Button>
      </div>
    </Modal>
  );
}
