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

interface ItemProps {
  booking: CustomerBooking;
  onCancel: (() => void) | null;
  onMove: (() => void) | null;
}

/**
 * Una prenotazione attiva è una targa grande in oro chiaro con il chiodino (bozza `le-mie-prenotazioni.html`); quando una
 * regola blocca qualcosa lo dice un riquadro chiaro sulla targa, e i pulsanti restano visibili ma spenti.
 */
function BookingCard({ booking, onCancel, onMove }: ItemProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const payment = paymentKey(booking);
  const label = `${booking.courtName}, ${format.dayOfInstant(booking.startsAt)}, ${format.range(booking.startsAt, booking.endsAt)}`;
  const active = booking.state === 'active';
  const today = romeDate(booking.startsAt) === romeDate(new Date().toISOString());
  const locked = active && booking.kind === 'standard' && booking.paymentState === 'due' && booking.cancellation !== 'free' && !onMove;
  const paidLocked = active && booking.paymentState === 'paid';
  return (
    <li className={`flex min-h-[292px] flex-col rounded-xl px-[18px] pb-4 pt-5 ${active ? 'pinned bg-gold-light shadow-[inset_0_0_0_3px_var(--color-gold)] before:!-top-[5px] before:!size-3 before:!-ml-1.5 before:!bg-[#b07d16]' : 'border-2 border-line bg-paper'}`}>
      <span className="display text-[26px]">{today ? `${t('bookings.todayPrefix')} · ` : ''}{format.dayOfInstant(booking.startsAt)}</span>
      <span className="my-2 font-display text-[40px] font-extrabold leading-none">{format.range(booking.startsAt, booking.endsAt)}</span>
      <span className="text-lg font-bold">{booking.courtName} · {format.priceShort(booking.priceCents)}</span>
      <p className="mt-3 flex flex-wrap gap-2">
        {active ? null : (
          <span className={`rounded-[5px] px-2 py-1 text-[13px] font-bold ${STATE_CLASSES[booking.state]}`}>
            {t(`bookings.state.${stateKey(booking)}`, {
              court: booking.courtName,
              date: format.shortDate(romeDate(booking.startsAt)),
              time: format.time(booking.startsAt),
              reason: booking.adminNote ?? '',
            })}
          </span>
        )}
        {payment ? (
          <span className={`rounded-[5px] px-2 py-1 text-[13px] font-bold ${payment === 'paid' || payment === 'waived' ? 'bg-free-bg text-free-fg' : 'bg-gold text-gold-ink'}`}>
            {t(`bookings.payment.${payment}`)}
          </span>
        ) : null}
      </p>
      {booking.adminMove ? (
        <div className="mt-3 rounded-md border-l-4 border-brand bg-paper px-2.5 py-2 text-[15.5px]">
          <b className="block">{t('bookings.movedTitle')}</b>
          {t('bookings.adminMoved', {
            reason: booking.adminMove.reason,
            court: booking.adminMove.fromCourtName,
            date: format.shortDate(romeDate(booking.adminMove.fromStartsAt)),
            time: format.time(booking.adminMove.fromStartsAt),
          })}
        </div>
      ) : null}
      {locked ? (
        <div className="mt-3 rounded-md border-l-4 border-busy-fg bg-paper px-2.5 py-2 text-[15.5px]">
          <b className="block">{t('bookings.locked')}</b>
          {t('bookings.lockedText')}
        </div>
      ) : null}
      {paidLocked ? <p className="mt-3 text-[15.5px]">{t('bookings.paidLocked')}</p> : null}
      {active && booking.kind === 'standard' ? (
        <div className="mt-auto flex gap-2 pt-4">
          {onMove ? (
            <Button variant="secondary" className="flex-1" aria-label={`${t('bookings.move')}: ${label}`} onClick={onMove}>
              {t('bookings.move')}
            </Button>
          ) : (
            <span aria-hidden="true" className={`${buttonClasses('secondary')} flex-1 opacity-40`}>{t('bookings.move')}</span>
          )}
          {onCancel ? (
            <Button variant="danger" className="flex-1" aria-label={`${t('bookings.cancel')}: ${label}`} onClick={onCancel}>
              {t('bookings.cancel')}
            </Button>
          ) : (
            <span aria-hidden="true" className={`${buttonClasses('danger')} flex-1 opacity-40`}>{t('bookings.cancel')}</span>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Le passate: un elenco compatto e sbiadito. */
function PastRow({ booking }: { booking: CustomerBooking }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const payment = paymentKey(booking);
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-2 md:grid-cols-[150px_190px_1fr_80px_auto] border-t border-line px-4 py-2.5 text-past-fg first:border-t-0">
      <b className="font-display text-[19px] font-extrabold text-brand/75">{format.dayShort(romeDate(booking.startsAt))}</b>
      <span>{format.range(booking.startsAt, booking.endsAt)}</span>
      <span>{booking.courtName}</span>
      <span>{format.priceShort(booking.priceCents)}</span>
      <span className="col-span-2 justify-self-end md:col-span-1">
        {booking.state === 'active' ? null : <span className="mr-2 text-sm">{t(`bookings.state.${stateKey(booking)}`, { court: booking.courtName, date: format.shortDate(romeDate(booking.startsAt)), time: format.time(booking.startsAt), reason: booking.adminNote ?? '' })}</span>}
        {payment ? (
          <span className={`rounded-[5px] px-2 py-1 text-[13px] font-bold ${payment === 'paid' || payment === 'waived' ? 'bg-free-bg text-free-fg' : 'bg-busy-bg text-busy-fg'}`}>
            {t(`bookings.payment.${payment}`)}
          </span>
        ) : null}
      </span>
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
  const maxActive = info.data?.rules.maxActiveBookings ?? DEFAULT_RULES.maxActiveBookings;
  const now = new Date();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const format = useFormatters();
  const activeCount = upcoming.data?.filter((b) => b.state === 'active').length ?? 0;
  const left = Math.max(0, maxActive - activeCount);

  const close = () => { setDialog(null); };

  return (
    <div className="flex flex-col gap-4">
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section className="flex flex-col gap-3" aria-labelledby="upcoming-title">
        <div className="flex items-end justify-between">
          <h2 id="upcoming-title" className="sr-only">{t('bookings.upcoming')}</h2>
          <span className="ml-auto font-bold text-moss">
            {t('area.activeCount', { count: activeCount, max: maxActive })}
          </span>
        </div>
        {upcoming.isPending ? <Loading /> : null}
        {upcoming.isError ? <Alert>{errorMessage(t, upcoming.error)}</Alert> : null}
        {upcoming.data?.length === 0 ? <p>{t('bookings.noUpcoming')}</p> : null}
        {upcoming.data ? (
          <div className="grid gap-[18px] md:grid-cols-3">
          <ul aria-label={t('bookings.upcoming')} className="contents">
            {upcoming.data.map((booking) => (
              <BookingCard
                key={booking.id}
                booking={booking}
                onCancel={canCancel(booking) ? () => { setNotice(null); setDialog({ kind: 'cancel', booking }); } : null}
                onMove={canMove(booking, now, windowMinutes) ? () => { setNotice(null); setDialog({ kind: 'move', booking }); } : null}
              />
            ))}
          </ul>
            {left > 0 ? (
              <div className="flex min-h-[292px] flex-col items-center justify-center gap-3.5 rounded-xl border-2 border-dashed border-brand p-5 text-center">
                <p className="display text-2xl">{left === 1 ? t('bookings.freeSlotOne') : t('bookings.freeSlot', { count: left })}</p>
                <Link to="/prenota" className={buttonClasses()}>
                  {t('bookings.bookNow')}
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-2.5" aria-labelledby="past-title">
        <h2 id="past-title" className="display mt-3 text-[22px]">{t('bookings.past')}</h2>
        {past.isPending ? <Loading /> : null}
        {past.isError ? <Alert>{errorMessage(t, past.error)}</Alert> : null}
        {past.data?.length === 0 ? <p>{t('bookings.noPast')}</p> : null}
        {past.data && past.data.length > 0 ? (
          <ul aria-label={t('bookings.past')} className="rounded-xl border-2 border-line bg-paper">
            {past.data.map((booking) => (
              <PastRow key={booking.id} booking={booking} />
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
