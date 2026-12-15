import { useStaffT } from '../../lib/useStaffT';
import type { BookingState, PaymentState } from '../../lib/staffTypes';

const STATE_CLASSES: Record<BookingState, string> = {
  active: 'bg-free-bg text-free-fg',
  cancelled: 'bg-past-bg text-past-fg',
  late_cancelled: 'bg-busy-bg text-busy-fg',
  closure_cancelled: 'bg-closed-bg text-closed-fg',
};

const PAYMENT_CLASSES: Record<PaymentState, string> = {
  due: 'bg-unpaid-bg text-unpaid-fg',
  unpaid_strike: 'bg-busy-bg text-busy-fg',
  paid: 'bg-free-bg text-free-fg',
  waived: 'bg-closed-bg text-closed-fg',
  none: 'bg-past-bg text-past-fg',
};

interface BookingBadgesProps {
  state: BookingState;
  paymentState: PaymentState;
  priceCents?: number;
  /** Il motivo della cancellazione: quella straordinaria dell'ASD ha il suo testo anche se è salvata come closure_cancelled. */
  cancelReason?: string | null;
}

/**
 * Chiave del testo dello stato. Alcune cancellazioni si riconoscono dal motivo, non dallo stato: la straordinaria
 * dell'ASD e quella per la cancellazione dell'account sono salvate come closure_cancelled se erano già pagate.
 */
export function stateTextKey(state: BookingState, cancelReason?: string | null): string {
  if (cancelReason === 'admin_cancelled') return 'booking.state.admin_cancelled';
  if (cancelReason === 'account_deleted') return 'booking.state.account_deleted';
  return `booking.state.${state}`;
}

/** Stato della prenotazione e del pagamento: sempre a parole, mai solo a colori. */
export function BookingBadges({ state, paymentState, priceCents, cancelReason }: BookingBadgesProps) {
  const { t } = useStaffT();
  // A 0 € non c'è niente da incassare: niente «da incassare».
  const nothingToCollect = paymentState === 'due' && priceCents === 0;
  const stateText = t(stateTextKey(state, cancelReason));
  return (
    <span className="flex flex-wrap gap-1">
      {state === 'active' ? null : (
        <span className={`rounded-lg px-2 py-0.5 text-base font-semibold ${STATE_CLASSES[state]}`}>{stateText}</span>
      )}
      {nothingToCollect ? null : (
        <span className={`rounded-lg px-2 py-0.5 text-base font-semibold ${PAYMENT_CLASSES[paymentState]}`}>{t(`booking.payment.${paymentState}`)}</span>
      )}
    </span>
  );
}
