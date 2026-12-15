import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { api } from '../../../lib/api';
import type { CustomerBooking } from '../../../lib/types';
import { useStaffT } from '../../../lib/useStaffT';
import { CancelSummary } from './CancelSummary';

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

/** Cancellazione fatta dal gabbiotto: dice prima se è gratuita, tardiva o con restituzione dei contanti. */
export function CancelBookingDialog({ booking, customerName, onClose, onDone }: {
  booking: CustomerBooking;
  customerName: string;
  onClose: () => void;
  onDone: (result: CancelResult) => void;
}) {
  const { t } = useStaffT();
  return (
    <ConfirmDialog
      title={t('cancel.title')}
      size="lg"
      danger
      confirmLabel={t('cancel.confirm')}
      cancelLabel={t('cancel.keep')}
      run={() => api.post<CancelResult>(`/api/staff/bookings/${booking.id}/cancel`)}
      onDone={onDone}
      onClose={onClose}
    >
      <CancelSummary
        way={booking.cancellation === 'late' ? 'late' : 'free'}
        courtName={booking.courtName}
        who={customerName}
        startsAt={booking.startsAt}
        endsAt={booking.endsAt}
        priceCents={booking.priceCents}
        paid={booking.paymentState === 'paid'}
      />
    </ConfirmDialog>
  );
}
