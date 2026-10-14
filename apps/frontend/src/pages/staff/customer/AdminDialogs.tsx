import { ReasonConfirmDialog } from '../../../components/ReasonConfirmDialog';
import { api } from '../../../lib/api';
import { useStaffT } from '../../../lib/useStaffT';

/** «Rimuovi strike»: solo admin, con una nota obbligatoria. */
export function RemoveStrikeDialog({ strikeId, day, onClose, onDone }: { strikeId: string; day: string; onClose: () => void; onDone: () => void }) {
  const { t } = useStaffT();
  return (
    <ReasonConfirmDialog
      title={t('strikeRemoval.title')}
      fieldLabel={t('reason.noteLabel')}
      missingHint={t('reason.missingNote')}
      confirmLabel={t('strikeRemoval.confirm')}
      cancelLabel={t('reason.no')}
      run={(note) => api.post(`/api/admin/strikes/${strikeId}/remove`, { note })}
      onDone={onDone}
      onClose={onClose}
    >
      <p>{t('strikeRemoval.text', { day })}</p>
    </ReasonConfirmDialog>
  );
}

export interface WaiveResult {
  strikesCleared: number;
}

/** «Condona»: solo admin; cancella il debito di una prenotazione in multa o cancellata in ritardo, con una nota obbligatoria. */
export function WaiveDebtDialog({ bookingId, summary, price, onClose, onDone }: {
  bookingId: string;
  summary: string;
  price: string;
  onClose: () => void;
  onDone: (result: WaiveResult) => void;
}) {
  const { t } = useStaffT();
  return (
    <ReasonConfirmDialog
      title={t('waive.title')}
      fieldLabel={t('reason.noteLabel')}
      missingHint={t('reason.missingNote')}
      confirmLabel={t('waive.confirm')}
      cancelLabel={t('reason.no')}
      run={(note) => api.post<WaiveResult>(`/api/admin/bookings/${bookingId}/waive`, { note })}
      onDone={onDone}
      onClose={onClose}
    >
      <p>{t('waive.text', { summary, price })}</p>
    </ReasonConfirmDialog>
  );
}
