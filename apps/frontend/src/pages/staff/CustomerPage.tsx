import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel, isPayable, isWaivable } from '../../lib/staffTypes';
import type { CustomerBooking, CustomerStatus } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';
import { BookForCustomerDialog } from './customer/BookForCustomerDialog';
import { readHandover } from '../../lib/handover';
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
    <li className="mt-1.5 grid items-center gap-3 rounded-[10px] bg-white py-2 pl-3.5 pr-2.5 lg:grid-cols-[1fr_90px_auto_auto]">
      <p className="font-bold">{label}</p>
      <p className="font-display text-lg font-extrabold">{format.priceShort(booking.priceCents)}</p>
      <BookingBadges state={booking.state} paymentState={booking.paymentState} priceCents={booking.priceCents} cancelReason={booking.cancelReason} />
      {onPay || onCancel || onWaive ? (
        <div className="flex flex-wrap justify-end gap-1.5">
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
  // Arrivati da «Libera e prenota per chi subentra»: la prenotazione si apre subito, già su campo e ora liberati.
  const [params, setParams] = useSearchParams();
  const handover = readHandover(params);
  const [dialog, setDialog] = useState<Dialog>(() => (handover ? { kind: 'book' } : null));
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (customer.isPending) return <Loading />;
  if (customer.isError) return <Alert>{errorText(customer.error)}</Alert>;

  const c = customer.data;
  const name = customerLabel(c);
  const card = c.card;
  // Un account cancellato è anonimo e chiuso: si legge e basta.
  const anonymized = c.status === 'anonymized';
  const closeDialog = () => {
    setDialog(null);
    if (handover) setParams({}, { replace: true });
  };
  const done = (message: string) => {
    closeDialog();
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
      <ul>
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

  const bandLabel = 'kicker mb-1.5 block !text-cream/75';
  const bandBtn = 'inline-flex min-h-9 items-center rounded-lg border-2 border-brand bg-paper px-3 text-[14.5px] font-bold hover:bg-cream';
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/gestionale/cerca" className="text-[15px] font-bold text-moss">‹ {t('menu.customers')}</Link>
        {anonymized ? null : <Button onClick={() => { setNotice(null); setDialog({ kind: 'book' }); }}>{t('customer.bookFor')}</Button>}
      </div>
      {c.status === 'active' ? null : <Alert>{t(`customer.status.${c.status}`)}</Alert>}
      {c.status === 'deletion_pending' && c.deletionDebtCents ? <p className="font-semibold">{t('customer.deletionDebt', { price: format.price(c.deletionDebtCents) })}</p> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section aria-label={name} className="grid gap-y-4 rounded-2xl bg-brand px-[22px] py-[18px] text-cream shadow-[inset_0_0_0_5px_var(--color-board)] lg:grid-cols-[1.25fr_1fr_1fr_1.25fr]">
        <div className="lg:pr-[18px]">
          <span className={bandLabel}>{t('customer.dataTitle')}</span>
          <h1 className="display text-[34px]">{name}</h1>
          <p className="mt-2.5 flex flex-wrap gap-1.5">
            <span className={`rounded-md px-2 py-1 text-[13.5px] font-bold ${c.eligibility.eligible ? 'bg-free-bg text-free-fg' : 'bg-busy-bg text-busy-fg'}`}>{eligibilityText(t, c.eligibility)}</span>
          </p>
        </div>
        <div className="border-cream/20 lg:border-l lg:px-[18px]">
          <span className={bandLabel}>{t('customer.cardTitle')}</span>
          {card ? (
            <>
              <p className="font-display text-2xl font-extrabold tracking-wider">{card.number}</p>
              <p className="font-bold">{t(`card.status.${card.status}`)}</p>
              {card.validUntil ? (
                <p className="text-[15.5px]">{card.expired ? t('card.expiredOn', { date: format.shortDate(card.validUntil) }) : t('card.validUntil', { date: format.shortDate(card.validUntil) })}</p>
              ) : null}
              {card.status === 'blocked' && card.blockReason ? <p className="text-[15.5px]">{t('card.blockedFor', { reason: t(`card.reason.${card.blockReason}`) })}</p> : null}
            </>
          ) : (
            <p className="font-semibold">{t('customer.noCard')}</p>
          )}
        </div>
        <div className="border-cream/20 lg:border-l lg:px-[18px]">
          <span className={bandLabel}>{t('customer.strikesTitle')}</span>
          <div aria-hidden="true" className="flex gap-2">
            {[0, 1].map((i) => <i key={i} className={`size-[22px] rounded-full border-2 ${i < c.activeStrikes.length ? 'border-busy-bg bg-busy-bg' : 'border-cream'}`} />)}
          </div>
          {c.activeStrikes.length === 0 ? (
            <p className="mt-1 font-semibold">{t('customer.noStrikes')}</p>
          ) : (
            <>
              <p className="mt-1 font-semibold">{t('customer.strikes', { count: c.activeStrikes.length })}</p>
              <ul className="text-[15px]">
                {c.activeStrikes.map((strike) => {
                  const day = format.dayOfInstant(strike.createdAt);
                  return (
                    <li key={strike.id} className="py-0.5">
                      {day}
                      {isAdmin ? (
                        <button
                          type="button"
                          className="ml-2 font-bold underline"
                          aria-label={`${t('customer.removeStrike')}: ${day}`}
                          onClick={() => { setNotice(null); setDialog({ kind: 'strike', strikeId: strike.id, day }); }}
                        >
                          {t('customer.removeStrike')}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        <div className="border-cream/20 lg:border-l lg:pl-[18px]">
          <span className={bandLabel}>{t('customer.contacts')}</span>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-[15.5px]">
            <dt className="sr-only">{t('customer.email')}</dt>
            <dd className="col-span-2 break-all font-bold">{c.email ?? '—'}</dd>
            <dt className="opacity-75">{t('customer.phone')}</dt>
            <dd>{c.phone ?? '—'}</dd>
            <dt className="opacity-75">{t('customer.birthDate')}</dt>
            <dd>{c.birthDate ? format.dayOfDate(c.birthDate) : '—'}</dd>
          </dl>
        </div>
      </section>

      {anonymized ? null : (
        <div className="flex flex-wrap gap-2">
          {card?.status === 'pending' ? <button type="button" className={bandBtn} onClick={() => { setNotice(null); setDialog({ kind: 'activate' }); }}>{t('card.activate')}</button> : null}
          {isAdmin && card?.status === 'active' && card.validFrom && card.validUntil ? (
            <button type="button" className={bandBtn} onClick={() => { setNotice(null); setDialog({ kind: 'renew' }); }}>{t('card.renew')}</button>
          ) : null}
          {card ? (
            <Link to={`/gestionale/tessera/${c.customerId}`} className={bandBtn}>
              {t('customer.printCard')}
            </Link>
          ) : null}
          {card?.status === 'active' ? <button type="button" className={bandBtn} onClick={() => { setNotice(null); setDialog({ kind: 'block' }); }}>{t('card.block')}</button> : null}
          {card?.status === 'blocked' ? <button type="button" className={bandBtn} onClick={() => { setNotice(null); setDialog({ kind: 'unblock' }); }}>{t('card.unblock')}</button> : null}
          <button type="button" className={bandBtn} onClick={() => { setNotice(null); setDialog({ kind: 'password' }); }}>
            {t('customer.temporaryPassword')}
          </button>
        </div>
      )}

      {c.openDebt.totalCents === 0 ? (
        <p className="rounded-[14px] border-2 border-line bg-paper px-[18px] py-3 font-semibold">
          <span className="display mr-3 text-[21px]">{t('customer.debtTitle')}</span>
          {t('customer.noDebt')}
        </p>
      ) : (
        <section aria-label={t('customer.debtTitle')} className="flex flex-wrap items-center gap-x-[18px] gap-y-2 rounded-[14px] border-[3px] border-brick-line bg-busy-bg px-[18px] py-2.5 text-busy-fg">
          <h2 className="display text-[21px]">{t('customer.debtTitle')}</h2>
          <p className="display text-[30px]">{format.priceShort(c.openDebt.totalCents)}</p>
          <p className="sr-only">{t('customer.debt', { price: format.price(c.openDebt.totalCents) })}</p>
          <ul className="flex-1 text-[15.5px]">
            {c.openDebt.fineCents > 0 ? <li>{t('settle.fines', { price: format.price(c.openDebt.fineCents) })}</li> : null}
            {c.openDebt.lateCancellationCents > 0 ? <li>{t('settle.late', { price: format.price(c.openDebt.lateCancellationCents) })}</li> : null}
          </ul>
          <div className="flex flex-wrap items-start gap-3">
            <Button onClick={() => { setNotice(null); setDialog({ kind: 'settle' }); }}>
              {t('customer.settle')}
            </Button>
            {isAdmin && !anonymized ? <RemindButton customerId={c.customerId} remindedAt={c.paymentReminder?.remindedAt ?? null} /> : null}
          </div>
        </section>
      )}

      <section className="rounded-2xl border-2 border-line bg-paper px-[18px] pb-4 pt-3.5">
        <h2 className="display mb-1 text-[21px]">{t('customer.bookingsTitle')}</h2>
        <h3 className="kicker mb-1 mt-1">{t('customer.upcoming')}</h3>
        {c.upcomingBookings.length === 0 ? <p>{t('customer.noUpcoming')}</p> : bookings(c.upcomingBookings, !anonymized)}
        <h3 className="kicker mb-1 mt-4">{t('customer.past')}</h3>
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
          customerName={name}
          debt={c.openDebt}
          bookings={[...c.upcomingBookings, ...c.pastBookings]}
          activeStrikes={c.activeStrikes.length}
          onClose={closeDialog}
          onDone={(result: SettleResult) => { done(t('settle.done', { price: format.price(result.totalCents) })); }}
        />
      ) : null}
      {dialog?.kind === 'password' ? (
        <TemporaryPasswordDialog endpoint={`/api/staff/customers/${c.customerId}/temporary-password`} text={t('password.text')} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'book' && !anonymized ? (
        <BookForCustomerDialog
          customerId={c.customerId}
          customerName={name}
          initial={handover ?? undefined}
          onClose={closeDialog}
          onBooked={(choice) => {
            done(t('book.done', { court: choice.court.name, day: format.dayOfInstant(choice.slot.startsAt), time: format.range(choice.slot.startsAt, choice.slot.endsAt) }));
          }}
        />
      ) : null}
      {dialog?.kind === 'cancel' ? (
        <CancelBookingDialog
          booking={dialog.booking}
          customerName={name}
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
