import { ConfirmDialog } from '../../components/ConfirmDialog';
import { api } from '../../lib/api';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

export interface PayTarget {
  bookingId: string;
  /** Chi e quando, per esempio «Mario Rossi, Tennis 1, 10:00–11:00». */
  summary: string;
  priceCents: number;
}

interface PayDialogProps {
  target: PayTarget;
  onClose: () => void;
  onPaid: (strikesCleared: number) => void;
}

/** Conferma dell'incasso in contanti: l'importo registrato è sempre l'intero prezzo. */
export function PayDialog({ target, onClose, onPaid }: PayDialogProps) {
  const { t } = useStaffT();
  const format = useFormatters();
  return (
    <ConfirmDialog
      title={t('pay.title')}
      confirmLabel={t('pay.confirm')}
      cancelLabel={t('pay.cancel')}
      run={() => api.post<{ paymentId: string; strikesCleared: number }>(`/api/staff/bookings/${target.bookingId}/payments`)}
      onDone={(result) => { onPaid(result.strikesCleared); }}
      onClose={onClose}
    >
      <p className="font-semibold">{target.summary}</p>
      <p className="text-2xl font-bold">{t('pay.amount', { price: format.price(target.priceCents) })}</p>
      <p>{t('pay.cash')}</p>
    </ConfirmDialog>
  );
}

export function paidNotice(t: ReturnType<typeof useStaffT>['t'], strikesCleared: number): string {
  return strikesCleared > 0 ? t('pay.doneWithStrikes', { count: strikesCleared }) : t('pay.done');
}
