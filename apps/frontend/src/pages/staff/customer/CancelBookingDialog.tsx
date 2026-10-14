import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { api } from '../../../lib/api';
import type { CustomerBooking } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

export interface CancelResult {
  kind: 'free' | 'late';
  refundId: string | null;
}

/**
 * Avviso dopo la cancellazione, dal risultato e da come era la prenotazione:
 * con la restituzione dei contanti si restituisce; tardiva e già pagata l'importo resta incassato; tardiva e non pagata è dovuto.
 */
export function cancelNotice(t: ReturnType<typeof useStaffT>['t'], result: CancelResult, booking: CustomerBooking, price: string): string {
  if (result.refundId) return t('cancel.doneRefund', { price });
  if (result.kind === 'late') return t(booking.paymentState === 'paid' ? 'cancel.doneLatePaid' : 'cancel.doneLate', { price });
  return t('cancel.doneFree');
}

/** Cancellazione fatta dalla reception: dice prima se è gratuita, tardiva o con restituzione dei contanti. */
export function CancelBookingDialog({ booking, onClose, onDone }: {
  booking: CustomerBooking;
  onClose: () => void;
  onDone: (result: CancelResult) => void;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  const paid = booking.paymentState === 'paid';
  const late = booking.cancellation === 'late';
  const price = format.price(booking.priceCents);
  const consequence = late ? (paid ? 'latePaid' : 'late') : paid ? 'freePaid' : 'free';
  return (
    <ConfirmDialog
      title={t('cancel.title')}
      confirmLabel={t('cancel.confirm')}
      cancelLabel={t('cancel.keep')}
      run={() => api.post<CancelResult>(`/api/staff/bookings/${booking.id}/cancel`)}
      onDone={onDone}
      onClose={onClose}
    >
      <p className="font-semibold">
        {booking.courtName}, {format.dayOfInstant(booking.startsAt)}, {format.range(booking.startsAt, booking.endsAt)}
      </p>
      <p>{t(`cancel.${consequence}`, { price })}</p>
    </ConfirmDialog>
  );
}
