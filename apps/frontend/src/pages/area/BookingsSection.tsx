import { canModify, DEFAULT_RULES } from '@palle/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { errorMessage } from '../../lib/errors';
import { romeDate } from '../../lib/format';
import { useCustomerBookings, usePublicInfo } from '../../lib/queries';
import type { CustomerBooking } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { CancelDialog } from './CancelDialog';
import { MoveDialog } from './MoveDialog';

type Dialog = { kind: 'cancel' | 'move'; booking: CustomerBooking } | null;

const STATE_CLASSES: Record<CustomerBooking['state'], string> = {
  active: 'bg-free-bg text-free-fg',
  cancelled: 'bg-past-bg text-past-fg',
  late_cancelled: 'bg-busy-bg text-busy-fg',
  closure_cancelled: 'bg-closed-bg text-closed-fg',
};

/** Il pagamento si mostra solo quando c'è qualcosa da dire: «da pagare», «pagata», «non pagata»… A 0 € non c'è niente da pagare. */
function paymentKey(booking: CustomerBooking): 'due' | 'dueLate' | 'paid' | 'unpaid' | 'waived' | null {
  switch (booking.paymentState) {
    case 'due':
      if (booking.priceCents === 0) return null;
      return booking.state === 'late_cancelled' ? 'dueLate' : 'due';
    case 'paid':
      return 'paid';
    case 'unpaid_strike':
      return 'unpaid';
    case 'waived':
      return 'waived';
    case 'none':
      return null;
  }
}

const STATE_KEYS: Record<CustomerBooking['state'], string> = {
  active: 'confirmed',
  cancelled: 'cancelled',
  late_cancelled: 'lateCancelled',
  closure_cancelled: 'closureCancelled',
};

/**
 * Le cancellazioni con un motivo (blocco per strike M6, intervento dell'admin M7) hanno un testo loro.
 * La cancellazione straordinaria si riconosce dal motivo, non dallo stato: se era già pagata è «annullata dalla struttura».
 */
function stateKey(booking: CustomerBooking): string {
  if (booking.cancelReason === 'admin_cancelled') return 'adminCancelled';
  if (booking.state === 'cancelled' && booking.cancelReason === 'strike_blocked') return 'strikeBlocked';
  return STATE_KEYS[booking.state];
}

function BookingItem({ booking, onCancel, onMove }: { booking: CustomerBooking; onCancel: (() => void) | null; onMove: (() => void) | null }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const payment = paymentKey(booking);
  const label = `${booking.courtName}, ${format.dayOfInstant(booking.startsAt)}, ${format.range(booking.startsAt, booking.endsAt)}`;
  return (
    <li className="flex flex-col gap-2 rounded-xl border-2 border-sage bg-white p-4">
      <p className="text-lg font-bold">{booking.courtName}</p>
      <p>
        {format.dayOfInstant(booking.startsAt)}
        <br />
        {format.range(booking.startsAt, booking.endsAt)} · {format.price(booking.priceCents)}
      </p>
      <p className="flex flex-wrap gap-2">
        <span className={`rounded-lg px-3 py-1 font-semibold ${STATE_CLASSES[booking.state]}`}>
          {t(`bookings.state.${stateKey(booking)}`, {
            court: booking.courtName,
            date: format.shortDate(romeDate(booking.startsAt)),
            time: format.time(booking.startsAt),
            reason: booking.adminNote ?? '',
          })}
        </span>
        {payment ? (
          <span className={`rounded-lg px-3 py-1 font-semibold ${payment === 'paid' || payment === 'waived' ? 'bg-free-bg text-free-fg' : 'bg-unpaid-bg text-unpaid-fg'}`}>
            {t(`bookings.payment.${payment}`)}
          </span>
        ) : null}
      </p>
      {booking.adminMove ? (
        <p>
          {t('bookings.adminMoved', {
            reason: booking.adminMove.reason,
            court: booking.adminMove.fromCourtName,
            date: format.shortDate(romeDate(booking.adminMove.fromStartsAt)),
            time: format.time(booking.adminMove.fromStartsAt),
          })}
        </p>
      ) : null}
      {onCancel || onMove ? (
        <div className="flex flex-wrap gap-2">
          {onMove ? (
            <Button variant="secondary" aria-label={`${t('bookings.move')}: ${label}`} onClick={onMove}>
              {t('bookings.move')}
            </Button>
          ) : null}
          {onCancel ? (
            <Button variant="secondary" aria-label={`${t('bookings.cancel')}: ${label}`} onClick={onCancel}>
              {t('bookings.cancel')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Solo le prenotazioni attive, non ancora pagate e non troppo vicine si possono cancellare; solo quelle in tempo si spostano. */
function canCancel(b: CustomerBooking): boolean {
  return b.kind === 'standard' && b.state === 'active' && b.paymentState === 'due' && b.cancellation !== 'not_allowed';
}

/**
 * Lo spostamento segue anche la regola delle 2 ore del server (`canModify`): dopo uno spostamento dell'admin la
 * cancellazione resta gratuita fino all'inizio, ma spostarla a meno di 2 ore il server lo rifiuta.
 */
function canMove(b: CustomerBooking, now: Date, cancellationWindowMinutes: number): boolean {
  return canCancel(b) && b.cancellation === 'free' &&
    canModify(new Date(b.startsAt), now, { ...DEFAULT_RULES, cancellationWindowMinutes });
}

export function BookingsSection() {
  const { t } = useAreaTranslation();
  const upcoming = useCustomerBookings('upcoming');
  const past = useCustomerBookings('past');
  const info = usePublicInfo();
  const windowMinutes = info.data?.rules.cancellationWindowMinutes ?? DEFAULT_RULES.cancellationWindowMinutes;
  const now = new Date();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const format = useFormatters();

  const close = () => { setDialog(null); };

  return (
    <div className="flex flex-col gap-6">
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">{t('bookings.upcoming')}</h2>
        {upcoming.isPending ? <Loading /> : null}
        {upcoming.isError ? <Alert>{errorMessage(t, upcoming.error)}</Alert> : null}
        {upcoming.data?.length === 0 ? (
          <>
            <p>{t('bookings.noUpcoming')}</p>
            <Link to="/" className={`${buttonClasses()} self-start`}>
              {t('bookings.bookNow')}
            </Link>
          </>
        ) : null}
        {upcoming.data && upcoming.data.length > 0 ? (
          <ul aria-label={t('bookings.upcoming')} className="flex flex-col gap-3">
            {upcoming.data.map((booking) => (
              <BookingItem
                key={booking.id}
                booking={booking}
                onCancel={canCancel(booking) ? () => { setNotice(null); setDialog({ kind: 'cancel', booking }); } : null}
                onMove={canMove(booking, now, windowMinutes) ? () => { setNotice(null); setDialog({ kind: 'move', booking }); } : null}
              />
            ))}
          </ul>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">{t('bookings.past')}</h2>
        {past.isPending ? <Loading /> : null}
        {past.isError ? <Alert>{errorMessage(t, past.error)}</Alert> : null}
        {past.data?.length === 0 ? <p>{t('bookings.noPast')}</p> : null}
        {past.data && past.data.length > 0 ? (
          <ul aria-label={t('bookings.past')} className="flex flex-col gap-3">
            {past.data.map((booking) => (
              <BookingItem key={booking.id} booking={booking} onCancel={null} onMove={null} />
            ))}
          </ul>
        ) : null}
      </section>

      {dialog?.kind === 'cancel' ? (
        <CancelDialog
          booking={dialog.booking}
          onClose={close}
          onCancelled={(kind) => {
            close();
            setNotice(kind === 'late' ? t('cancel.doneLate', { price: format.price(dialog.booking.priceCents) }) : t('cancel.doneFree'));
          }}
        />
      ) : null}
      {dialog?.kind === 'move' ? (
        <MoveDialog
          booking={dialog.booking}
          onClose={close}
          onMoved={() => {
            close();
            setNotice(t('move.done'));
          }}
        />
      ) : null}
    </div>
  );
}
