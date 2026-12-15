import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { ReasonConfirmDialog } from '../../components/ReasonConfirmDialog';
import { api } from '../../lib/api';
import { romeDate } from '../../lib/format';
import { useBookingDetail } from '../../lib/staffQueries';
import { isPayable, type PaymentState } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { AdminMoveDialog } from './AdminMoveDialog';
import { CancelSummary } from './customer/CancelSummary';
import { paidNotice, PayDialog } from './PayDialog';
import { PriceChangeDialog } from './PriceChangeDialog';

/** Etichetta del pagamento, con le parole del Tabellone («Da pagare», non «Da incassare»). */
const PAY_TAG: Record<Exclude<PaymentState, 'none'>, { label: string; className: string }> = {
  due: { label: 'status.due', className: 'bg-unpaid-bg text-unpaid-fg' },
  unpaid_strike: { label: 'status.unpaid', className: 'bg-busy-bg text-busy-fg' },
  paid: { label: 'status.paid', className: 'bg-free-bg text-free-fg' },
  waived: { label: 'status.waived', className: 'bg-closed-bg text-closed-fg' },
};

/**
 * Dettaglio di una prenotazione (bozza `dettaglio.html`): in alto la prenotazione, poi la cassa con i movimenti (anche
 * quelli annullati) e la storia; in fondo le azioni straordinarie dell'admin e «Incassa». `who`: il cliente o l'etichetta.
 */
export function BookingDetailDialog({ bookingId, courtName, who, onClose }: { bookingId: string; courtName?: string; who?: string; onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const { user } = useAuth();
  const detail = useBookingDetail(bookingId);
  const [voiding, setVoiding] = useState<{ id: string; price: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [extra, setExtra] = useState<'cancel' | 'move' | 'price' | 'pay' | null>(null);

  // Annullare un pagamento è riservato all'admin; la finestra della motivazione prende il posto del dettaglio e poi lo restituisce.
  if (voiding) {
    return (
      <ReasonConfirmDialog
        title={t('voidPayment.title')}
        fieldLabel={t('reason.reasonLabel')}
        missingHint={t('reason.missingReason')}
        confirmLabel={t('voidPayment.confirm')}
        cancelLabel={t('voidPayment.keep')}
        run={(reason) => api.post(`/api/admin/payments/${voiding.id}/void`, { reason })}
        onDone={() => {
          setVoiding(null);
          setNotice(t('voidPayment.done'));
        }}
        onClose={() => { setVoiding(null); }}
      >
        <p>{t('voidPayment.text', { price: voiding.price })}</p>
      </ReasonConfirmDialog>
    );
  }

  // Interventi straordinari (M7): la finestra prende il posto del dettaglio e poi lo restituisce.
  if (extra === 'cancel' && detail.data) {
    const { booking } = detail.data;
    return (
      <ReasonConfirmDialog
        title={t('adminCancel.title')}
        size="lg"
        danger
        note={t('adminCancel.reasonNote')}
        fieldLabel={t('reason.reasonLabel')}
        missingHint={t('reason.missingReason')}
        confirmLabel={t('adminCancel.confirm')}
        cancelLabel={t('adminCancel.keep')}
        run={(reason) => api.post(`/api/staff/bookings/${bookingId}/admin-cancel`, { reason })}
        onDone={() => {
          setExtra(null);
          setNotice(t('adminCancel.done'));
        }}
        onClose={() => { setExtra(null); }}
      >
        <CancelSummary
          way="admin"
          courtName={courtName ?? ''}
          who={who ?? ''}
          startsAt={booking.startsAt}
          endsAt={booking.endsAt}
          priceCents={booking.priceCents}
          paid={booking.paymentState === 'paid'}
        />
      </ReasonConfirmDialog>
    );
  }
  if (extra === 'move' && detail.data) {
    return (
      <AdminMoveDialog
        bookingId={bookingId}
        booking={detail.data.booking}
        courtName={courtName ?? ''}
        onClose={() => { setExtra(null); }}
        onMoved={() => {
          setExtra(null);
          setNotice(t('adminMove.done'));
        }}
      />
    );
  }

  if (extra === 'price' && detail.data) {
    return (
      <PriceChangeDialog
        bookingId={bookingId}
        currentCents={detail.data.booking.priceCents}
        onClose={() => { setExtra(null); }}
        onChanged={() => {
          setExtra(null);
          setNotice(t('priceChange.done'));
        }}
      />
    );
  }

  if (extra === 'pay' && detail.data) {
    const { booking } = detail.data;
    return (
      <PayDialog
        target={{
          bookingId,
          summary: `${who ?? ''}, ${courtName ?? ''}, ${format.range(booking.startsAt, booking.endsAt)}`,
          priceCents: booking.priceCents,
          customerId: booking.customerId,
        }}
        onClose={() => { setExtra(null); }}
        onPaid={(cleared) => {
          setExtra(null);
          setNotice(paidNotice(t, cleared));
        }}
      />
    );
  }

  let body;
  let actions = null;
  if (detail.isPending) {
    body = <Loading />;
  } else if (detail.isError) {
    body = <Alert>{errorText(detail.error)}</Alert>;
  } else {
    const { booking, payments } = detail.data;
    // Solo l'admin, solo per le prenotazioni dei clienti ancora attive e non iniziate.
    const canIntervene = user?.role === 'admin' && booking.customerId !== null && booking.state === 'active' && new Date(booking.startsAt) > new Date();
    // Lo spostamento straordinario il server lo accetta solo per le prenotazioni standard.
    const canMove = canIntervene && booking.kind === 'standard';
    // Solo l'admin, solo per le prenotazioni con etichetta attive e ancora da pagare.
    const canChangePrice = user?.role === 'admin' && booking.customerId === null && booking.state === 'active' && booking.paymentState === 'due';
    const canPay = isPayable(booking);
    const day = romeDate(booking.startsAt) === romeDate(new Date().toISOString()) ? t('cancel.today') : format.dayOfInstant(booking.startsAt);
    const stateTag = booking.state === 'active' ? null : booking.cancelReason === 'admin_cancelled' ? t('booking.state.admin_cancelled') : t(`booking.state.${booking.state}`);
    const payTag = booking.paymentState === 'none' || (booking.paymentState === 'due' && booking.priceCents === 0) ? null : PAY_TAG[booking.paymentState];
    const notes = [
      t(`booking.kind.${booking.kind}`),
      booking.priceNote,
      booking.paymentState === 'unpaid_strike' ? t('detail.strikeNote') : null,
      booking.cancelReason === 'admin_cancelled' ? t('detail.adminCancelled', { reason: booking.cancelNote ?? '' }) : null,
      booking.cancelReason === 'strike_blocked' ? t('detail.strikeBlocked') : null,
    ].filter(Boolean);
    const history = [
      ...booking.moves.map((move) => t('detail.moveLine', {
        from: `${move.fromCourtName}, ${format.dayOfInstant(move.fromStartsAt)}, ${format.time(move.fromStartsAt)}`,
        to: `${move.toCourtName}, ${format.dayOfInstant(move.toStartsAt)}, ${format.time(move.toStartsAt)}`,
        reason: move.reason,
      })),
      ...booking.priceChanges.map((change) => t('detail.priceChangeLine', {
        from: format.price(change.oldPriceCents),
        to: format.price(change.newPriceCents),
        date: format.shortDate(romeDate(change.changedAt)),
        time: format.time(change.changedAt),
        note: change.note,
      })),
    ];
    const when = (instant: string) => `${romeDate(instant) === romeDate(new Date().toISOString()) ? t('cancel.today') : format.dayOfInstant(instant)}, ${format.time(instant)}`;

    body = (
      <>
        <div>
          <p className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            {courtName ? <b className="display text-[26px]">{courtName}</b> : null}
            {booking.customerId ? (
              <Link to={`/gestionale/clienti/${booking.customerId}`} className="text-lg font-bold underline">
                {who ?? t('detail.openCustomer')}
              </Link>
            ) : (
              <span className="text-lg font-bold">{booking.label}</span>
            )}
            <span className="text-lg font-bold">
              · {day} · {format.range(booking.startsAt, booking.endsAt)} · {format.priceShort(booking.priceCents)}
            </span>
            {stateTag ? <span className="self-center rounded bg-past-bg px-1.5 py-0.5 text-[12.5px] font-bold text-past-fg">{stateTag}</span> : null}
            {payTag ? <span className={`self-center rounded px-1.5 py-0.5 text-[12.5px] font-bold ${payTag.className}`}>{t(payTag.label)}</span> : null}
          </p>
          <p className="mt-1 text-[15px] text-moss">
            {notes.map((note, i) => (
              <span key={note}>
                {i > 0 ? ' · ' : ''}
                <span>{note}</span>
              </span>
            ))}
          </p>
        </div>
        {notice ? <Alert tone="info">{notice}</Alert> : null}
        <div className="rounded-xl border-2 border-line bg-paper">
          <div className="kicker px-4 pb-1 pt-2.5" id="detail-cash">{t('detail.cash')}</div>
          {payments.length === 0 ? (
            <p className="px-4 pb-3 text-moss">{t('detail.noMovements')}</p>
          ) : (
            <ul aria-labelledby="detail-cash">
              {payments.map((payment) => (
                <li key={payment.id} className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 border-line px-4 pb-2.5 pt-2 [&+&]:border-t ${payment.voidedAt ? 'opacity-60' : ''}`}>
                  <span>
                    <b className="block">
                      {t(`detail.movement.${payment.kind}`)}
                      {payment.voidedAt ? ` · ${t('detail.voided')}` : ''}
                    </b>
                    <span className="text-[15px] text-moss">
                      {when(payment.receivedAt)}
                      {payment.voidedAt && payment.voidReason ? ` · «${payment.voidReason}»` : ''}
                      {payment.note ? ` · ${payment.note}` : ''}
                    </span>
                  </span>
                  {user?.role === 'admin' && booking.paymentState === 'paid' && payment.kind === 'payment' && !payment.voidedAt ? (
                    <button
                      type="button"
                      className="text-[14.5px] font-bold text-busy-fg underline"
                      aria-label={`${t('voidPayment.button')} di ${format.price(payment.amountCents)}`}
                      onClick={() => { setNotice(null); setVoiding({ id: payment.id, price: format.price(payment.amountCents) }); }}
                    >
                      {t('voidPayment.button')}
                    </button>
                  ) : <span />}
                  <b className={`font-display text-[22px] ${payment.voidedAt ? 'line-through' : ''}`}>{format.priceShort(payment.amountCents)}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
        {history.length > 0 ? (
          <ul className="list-disc pl-6 text-[15px]">
            {history.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}
      </>
    );
    if (canChangePrice || canIntervene || canPay) {
      actions = (
        <div className="flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
          {canChangePrice ? (
            <Button variant="secondary" onClick={() => { setNotice(null); setExtra('price'); }}>
              {t('priceChange.button')}
            </Button>
          ) : null}
          {canMove ? (
            <Button variant="secondary" onClick={() => { setNotice(null); setExtra('move'); }}>
              {t('adminMove.button')}
            </Button>
          ) : null}
          {canIntervene ? (
            <Button variant="danger" onClick={() => { setNotice(null); setExtra('cancel'); }}>
              {t('adminCancel.button')}
            </Button>
          ) : null}
          {canPay ? (
            <Button className="ml-auto" onClick={() => { setNotice(null); setExtra('pay'); }}>
              {t('detail.pay', { price: format.priceShort(booking.priceCents) })}
            </Button>
          ) : null}
        </div>
      );
    }
  }

  return (
    <Modal title={t('detail.title')} size="wide" onClose={onClose}>
      {body}
      {actions}
    </Modal>
  );
}
