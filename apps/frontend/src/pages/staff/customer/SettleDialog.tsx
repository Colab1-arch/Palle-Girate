import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { api } from '../../../lib/api';
import { romeDate } from '../../../lib/format';
import type { CustomerBooking, CustomerStatus } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

export interface SettleResult {
  paymentIds: string[];
  totalCents: number;
  strikesCleared: number;
}

/**
 * «Salda tutto» (bozza `saldo.html`): un solo incasso in contanti che chiude tutti i debiti aperti del cliente. Dice di
 * chi è il debito, una riga per prenotazione e il totale; se nel debito c'è una partita non pagata, che gli strike si
 * tolgono (il server li azzera quando non restano partite non pagate).
 */
export function SettleDialog({ customerId, customerName, debt, bookings, activeStrikes, onClose, onDone }: {
  customerId: string;
  customerName: string;
  debt: CustomerStatus['openDebt'];
  /** Le prenotazioni della scheda: quelle del debito si trovano qui. */
  bookings: CustomerBooking[];
  activeStrikes: number;
  onClose: () => void;
  onDone: (result: SettleResult) => void;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  const rows = debt.bookingIds.flatMap((id) => bookings.filter((b) => b.id === id));
  // La scheda mostra solo le prenotazioni più recenti: un debito più vecchio resta nel totale, in una riga a parte.
  const others = debt.totalCents - rows.reduce((sum, b) => sum + b.priceCents, 0);
  const count = rows.length + (others > 0 ? 1 : 0);
  const today = romeDate(new Date().toISOString());
  const day = (b: CustomerBooking) => (romeDate(b.startsAt) === today ? t('cancel.today') : format.dayOfInstant(b.startsAt));
  const strikesGo = debt.fineCents > 0 && activeStrikes > 0;

  return (
    <ConfirmDialog
      title={t('settle.title')}
      size="lg"
      confirmLabel={t('pay.confirmAmount', { price: format.priceShort(debt.totalCents) })}
      cancelLabel={t('settle.cancel')}
      run={() => api.post<SettleResult>(`/api/staff/customers/${customerId}/settle`)}
      onDone={onDone}
      onClose={onClose}
    >
      <p className="text-[17px]">
        <b className="display mr-2.5 text-[26px]">{customerName}</b>
        {count === 1 ? t('settle.countOne') : t('settle.count', { count })}
      </p>
      <div className="overflow-hidden rounded-xl border-2 border-line bg-paper">
        <ul aria-label={t('settle.rows')}>
          {rows.map((b) => (
            <li key={b.id} className="grid grid-cols-[1fr_auto_70px] items-center gap-3 border-b border-line px-4 py-2.5">
              <span>
                <b className="block">{day(b)} · {format.range(b.startsAt, b.endsAt)}</b>
                <span className="text-[15px] text-moss">{b.courtName}</span>
              </span>
              {b.paymentState === 'unpaid_strike' ? (
                <span className="rounded bg-busy-bg px-1.5 py-1 text-[12.5px] font-bold text-busy-fg">{t('booking.payment.unpaid_strike')}</span>
              ) : (
                <span className="rounded bg-unpaid-bg px-1.5 py-1 text-[12.5px] font-bold text-unpaid-fg">{t('booking.state.late_cancelled')}</span>
              )}
              <b className="text-right font-display text-[22px]">{format.priceShort(b.priceCents)}</b>
            </li>
          ))}
          {others > 0 ? (
            <li className="grid grid-cols-[1fr_70px] items-center gap-3 border-b border-line px-4 py-2.5">
              <b>{t('settle.others')}</b>
              <b className="text-right font-display text-[22px]">{format.priceShort(others)}</b>
            </li>
          ) : null}
        </ul>
        <div className="flex items-baseline justify-between border-t-2 border-gold bg-gold-light px-4 py-3">
          <span className="kicker !text-gold-dark">{t('settle.total')}</span>
          <b className="display text-[44px]">{format.priceShort(debt.totalCents)}</b>
        </div>
      </div>
      {strikesGo ? (
        <div className="rounded-xl border-2 border-free-fg/40 bg-free-bg px-4 py-3 text-free-fg">
          <div className="kicker !text-free-fg">{t('settle.strikeKicker')}</div>
          <b className="display mt-1 block text-2xl normal-case">{activeStrikes === 1 ? t('settle.strikeGoes') : t('settle.strikesGo')}</b>
          <p className="text-[15.5px]">{t('settle.strikesGoText')}</p>
        </div>
      ) : null}
      <p className="flex items-center gap-2.5 font-bold">
        {t('pay.method')}
        <span className="rounded-[5px] bg-free-bg px-2 py-0.5 text-sm text-free-fg">{t('pay.cash')}</span>
      </p>
    </ConfirmDialog>
  );
}
