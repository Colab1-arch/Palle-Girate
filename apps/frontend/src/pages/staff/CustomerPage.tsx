import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel, isPayable, isWaivable } from '../../lib/staffTypes';
import type { CustomerBooking, CustomerStatus } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';
import { BookForCustomerDialog } from './customer/BookForCustomerDialog';
import { cancelNotice, CancelBookingDialog, type CancelResult } from './customer/CancelBookingDialog';
import { ActivateCardDialog, BlockCardDialog, RenewCardDialog, UnblockCardDialog } from './customer/CardDialogs';
import { SettleDialog, type SettleResult } from './customer/SettleDialog';
import { RemoveStrikeDialog, WaiveDebtDialog } from './customer/AdminDialogs';
import { TemporaryPasswordDialog } from './customer/TemporaryPasswordDialog';
import { paidNotice, PayDialog, type PayTarget } from './PayDialog';
import { RemindButton } from './RemindButton';

type Dialog =
  | { kind: 'activate' | 'block' | 'unblock' | 'renew' | 'settle' | 'password' | 'book' }
  | { kind: 'cancel' | 'waive'; booking: CustomerBooking }
  | { kind: 'strike'; strikeId: string; day: string }
  | null;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border-2 border-sage bg-white p-4">
      <h3 className="text-xl font-bold">{title}</h3>
      {children}
    </section>
  );
}

function canCancel(b: CustomerBooking): boolean {
  return b.state === 'active' && (b.paymentState === 'due' || b.paymentState === 'paid') && b.cancellation !== 'not_allowed';
}

function BookingRow({ booking, onPay, onCancel, onWaive }: {
  booking: CustomerBooking;
  onPay: (() => void) | null;
  onCancel: (() => void) | null;
  onWaive: (() => void) | null;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  const label = `${booking.courtName}, ${format.dayOfInstant(booking.startsAt)}, ${format.range(booking.startsAt, booking.endsAt)}`;
  return (
    <li className="flex flex-col gap-2 rounded-lg border-2 border-sage p-3">
      <p className="font-bold">{label}</p>
      <p>{format.price(booking.priceCents)}</p>
      <BookingBadges state={booking.state} paymentState={booking.paymentState} priceCents={booking.priceCents} cancelReason={booking.cancelReason} />
      {onPay || onCancel || onWaive ? (
        <div className="flex flex-wrap gap-2">
          {onPay ? (
            <Button aria-label={`${t('customer.collect')}: ${label}`} onClick={onPay}>
              {t('customer.collect')}
            </Button>
          ) : null}
          {onCancel ? (
            <Button variant="secondary" aria-label={`${t('customer.cancel')}: ${label}`} onClick={onCancel}>
              {t('customer.cancel')}
            </Button>
          ) : null}
          {onWaive ? (
            <Button variant="secondary" aria-label={`${t('customer.waive')}: ${label}`} onClick={onWaive}>
              {t('customer.waive')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function eligibilityText(t: ReturnType<typeof useStaffT>['t'], eligibility: CustomerStatus['eligibility']): string {
  return eligibility.eligible ? t('customer.canBook') : t(`customer.cannotBook.${eligibility.reason}`);
}

/** Scheda del cliente: dati, tessera, strike, debito, prenotazioni e le azioni della reception. */
export function CustomerPage() {
  const { id = '' } = useParams();
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const customer = useStaffCustomer(id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (customer.isPending) return <Loading />;
  if (customer.isError) return <Alert>{errorText(customer.error)}</Alert>;

  const c = customer.data;
  const name = customerLabel(c);
  const card = c.card;
  // Un account cancellato è anonimo e chiuso: si legge e basta.
  const anonymized = c.status === 'anonymized';
  const closeDialog = () => { setDialog(null); };
  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
  };

  function payTarget(b: CustomerBooking): PayTarget {
    return {
      bookingId: b.id,
      summary: `${name}, ${b.courtName}, ${format.dayOfInstant(b.startsAt)}, ${format.range(b.startsAt, b.endsAt)}`,
      priceCents: b.priceCents,
    };
  }

  function bookings(list: CustomerBooking[], withActions: boolean) {
    return (
      <ul className="flex flex-col gap-2">
        {list.map((b) => (
          <BookingRow
            key={b.id}
            booking={b}
            onPay={withActions && isPayable(b) ? () => { setNotice(null); setPay(payTarget(b)); } : null}
            onCancel={withActions && canCancel(b) ? () => { setNotice(null); setDialog({ kind: 'cancel', booking: b }); } : null}
            onWaive={isAdmin && !anonymized && c.openDebt.bookingIds.includes(b.id) && isWaivable(b) ? () => { setNotice(null); setDialog({ kind: 'waive', booking: b }); } : null}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{name}</h2>
      {c.status === 'active' ? null : <Alert>{t(`customer.status.${c.status}`)}</Alert>}
      {c.status === 'deletion_pending' && c.deletionDebtCents ? <p className="font-semibold">{t('customer.deletionDebt', { price: format.price(c.deletionDebtCents) })}</p> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      {anonymized ? null : (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { setNotice(null); setDialog({ kind: 'book' }); }}>{t('customer.bookFor')}</Button>
          <Button variant="secondary" onClick={() => { setNotice(null); setDialog({ kind: 'password' }); }}>
            {t('customer.temporaryPassword')}
          </Button>
          {card ? (
            <Link to={`/gestionale/tessera/${c.customerId}`} className={buttonClasses('secondary')}>
              {t('customer.printCard')}
            </Link>
          ) : null}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Block title={t('customer.dataTitle')}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-semibold">{t('customer.email')}</dt>
            <dd className="break-all">{c.email ?? '—'}</dd>
            <dt className="font-semibold">{t('customer.phone')}</dt>
            <dd>{c.phone ?? '—'}</dd>
            <dt className="font-semibold">{t('customer.birthDate')}</dt>
            <dd>{c.birthDate ? format.dayOfDate(c.birthDate) : '—'}</dd>
          </dl>
        </Block>

        <Block title={t('customer.cardTitle')}>
          {card ? (
            <>
              <p className="text-2xl font-bold tracking-widest">{card.number}</p>
              <p className="font-semibold">{t(`card.status.${card.status}`)}</p>
              {card.validUntil ? (
                <p>{card.expired ? t('card.expiredOn', { date: format.shortDate(card.validUntil) }) : t('card.validUntil', { date: format.shortDate(card.validUntil) })}</p>
              ) : null}
              {card.status === 'blocked' && card.blockReason ? <p>{t('card.blockedFor', { reason: t(`card.reason.${card.blockReason}`) })}</p> : null}
              <div className="flex flex-wrap gap-2">
                {card.status === 'pending' ? <Button onClick={() => { setNotice(null); setDialog({ kind: 'activate' }); }}>{t('card.activate')}</Button> : null}
                {card.status === 'active' ? (
                  <Button variant="secondary" onClick={() => { setNotice(null); setDialog({ kind: 'block' }); }}>
                    {t('card.block')}
                  </Button>
                ) : null}
                {isAdmin && card.status === 'active' && card.validFrom && card.validUntil ? (
                  <Button onClick={() => { setNotice(null); setDialog({ kind: 'renew' }); }}>{t('card.renew')}</Button>
                ) : null}
                {card.status === 'blocked' ? <Button onClick={() => { setNotice(null); setDialog({ kind: 'unblock' }); }}>{t('card.unblock')}</Button> : null}
              </div>
            </>
          ) : (
            <p className="font-semibold">{t('customer.noCard')}</p>
          )}
          <p>{eligibilityText(t, c.eligibility)}</p>
        </Block>

        <Block title={t('customer.strikesTitle')}>
          {c.activeStrikes.length === 0 ? (
            <p className="font-semibold">{t('customer.noStrikes')}</p>
          ) : (
            <>
              <p className="font-semibold">{t('customer.strikes', { count: c.activeStrikes.length })}</p>
              <ul className="list-disc pl-6">
                {c.activeStrikes.map((strike) => {
                  const day = format.dayOfInstant(strike.createdAt);
                  return (
                    <li key={strike.id} className="py-1">
                      {day}
                      {isAdmin ? (
                        <Button
                          variant="secondary"
                          className="ml-3"
                          aria-label={`${t('customer.removeStrike')}: ${day}`}
                          onClick={() => { setNotice(null); setDialog({ kind: 'strike', strikeId: strike.id, day }); }}
                        >
                          {t('customer.removeStrike')}
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Block>

        <Block title={t('customer.debtTitle')}>
          {c.openDebt.totalCents === 0 ? (
            <p className="font-semibold">{t('customer.noDebt')}</p>
          ) : (
            <>
              <p className="text-xl font-bold">{t('customer.debt', { price: format.price(c.openDebt.totalCents) })}</p>
              <ul className="list-disc pl-6">
                {c.openDebt.fineCents > 0 ? <li>{t('settle.fines', { price: format.price(c.openDebt.fineCents) })}</li> : null}
                {c.openDebt.lateCancellationCents > 0 ? <li>{t('settle.late', { price: format.price(c.openDebt.lateCancellationCents) })}</li> : null}
              </ul>
              <div className="flex flex-wrap items-start gap-3">
                <Button className="self-start" onClick={() => { setNotice(null); setDialog({ kind: 'settle' }); }}>
                  {t('customer.settle')}
                </Button>
                {isAdmin && !anonymized ? <RemindButton customerId={c.customerId} remindedAt={c.paymentReminder?.remindedAt ?? null} /> : null}
              </div>
            </>
          )}
        </Block>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-xl font-bold">{t('customer.upcoming')}</h3>
        {c.upcomingBookings.length === 0 ? <p>{t('customer.noUpcoming')}</p> : bookings(c.upcomingBookings, !anonymized)}
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xl font-bold">{t('customer.past')}</h3>
        {c.pastBookings.length === 0 ? <p>{t('customer.noPast')}</p> : bookings(c.pastBookings, !anonymized)}
      </section>

      {card && dialog?.kind === 'activate' ? (
        <ActivateCardDialog cardId={card.id} cardNumber={card.number} onClose={closeDialog} onDone={() => { done(t('card.activated')); }} />
      ) : null}
      {card && dialog?.kind === 'block' ? (
        <BlockCardDialog cardId={card.id} cardNumber={card.number} onClose={closeDialog} onDone={() => { done(t('card.blocked')); }} />
      ) : null}
      {card?.validFrom && card.validUntil && dialog?.kind === 'renew' ? (
        <RenewCardDialog
          cardId={card.id}
          cardNumber={card.number}
          validFrom={card.validFrom}
          validUntil={card.validUntil}
          onClose={closeDialog}
          onRenewed={(validUntil) => { done(t('card.renewed', { date: format.shortDate(validUntil) })); }}
        />
      ) : null}
      {card && dialog?.kind === 'unblock' ? (
        <UnblockCardDialog cardId={card.id} cardNumber={card.number} onClose={closeDialog} onDone={() => { done(t('card.unblocked')); }} />
      ) : null}
      {dialog?.kind === 'settle' ? (
        <SettleDialog
          customerId={c.customerId}
          debt={c.openDebt}
          onClose={closeDialog}
          onDone={(result: SettleResult) => { done(t('settle.done', { price: format.price(result.totalCents) })); }}
        />
      ) : null}
      {dialog?.kind === 'password' ? (
        <TemporaryPasswordDialog endpoint={`/api/staff/customers/${c.customerId}/temporary-password`} text={t('password.text')} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'book' ? (
        <BookForCustomerDialog
          customerId={c.customerId}
          customerName={name}
          onClose={closeDialog}
          onBooked={(choice) => {
            done(t('book.done', { court: choice.court.name, day: format.dayOfInstant(choice.slot.startsAt), time: format.range(choice.slot.startsAt, choice.slot.endsAt) }));
          }}
        />
      ) : null}
      {dialog?.kind === 'cancel' ? (
        <CancelBookingDialog
          booking={dialog.booking}
          onClose={closeDialog}
          onDone={(result: CancelResult) => {
            done(cancelNotice(t, result, dialog.booking, format.price(dialog.booking.priceCents)));
          }}
        />
      ) : null}
      {dialog?.kind === 'strike' ? (
        <RemoveStrikeDialog strikeId={dialog.strikeId} day={dialog.day} onClose={closeDialog} onDone={() => { done(t('strikeRemoval.done')); }} />
      ) : null}
      {dialog?.kind === 'waive' ? (
        <WaiveDebtDialog
          bookingId={dialog.booking.id}
          summary={`${dialog.booking.courtName}, ${format.dayOfInstant(dialog.booking.startsAt)}, ${format.range(dialog.booking.startsAt, dialog.booking.endsAt)}`}
          price={format.price(dialog.booking.priceCents)}
          onClose={closeDialog}
          onDone={(result) => { done(t('waive.done', { count: result.strikesCleared })); }}
        />
      ) : null}
      {pay ? (
        <PayDialog
          target={pay}
          onClose={() => { setPay(null); }}
          onPaid={(cleared) => {
            setPay(null);
            setNotice(paidNotice(t, cleared));
          }}
        />
      ) : null}
    </>
  );
}
