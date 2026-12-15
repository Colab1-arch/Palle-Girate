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
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { AdminMoveDialog } from './AdminMoveDialog';
import { BookingBadges } from './BookingBadges';
import { CancelSummary } from './customer/CancelSummary';
import { PriceChangeDialog } from './PriceChangeDialog';

/** Dettaglio di una prenotazione con i movimenti di cassa (anche quelli annullati). `who`: il cliente o l'etichetta. */
export function BookingDetailDialog({ bookingId, courtName, who, onClose }: { bookingId: string; courtName?: string; who?: string; onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const { user } = useAuth();
  const detail = useBookingDetail(bookingId);
  const [voiding, setVoiding] = useState<{ id: string; price: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [extra, setExtra] = useState<'cancel' | 'move' | 'price' | null>(null);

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

  let body;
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
    body = (
      <>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {courtName ? (
            <>
              <dt className="font-semibold">{t('detail.court')}</dt>
              <dd>{courtName}</dd>
            </>
          ) : null}
          <dt className="font-semibold">{t('detail.when')}</dt>
          <dd>
            {format.dayOfInstant(booking.startsAt)}, {format.range(booking.startsAt, booking.endsAt)}
          </dd>
          <dt className="font-semibold">{t('detail.kind')}</dt>
          <dd>{t(`booking.kind.${booking.kind}`)}</dd>
          <dt className="font-semibold">{t('detail.who')}</dt>
          <dd>
            {booking.customerId ? (
              <Link to={`/gestionale/clienti/${booking.customerId}`} className="font-semibold underline">
                {t('detail.openCustomer')}
              </Link>
            ) : (
              booking.label
            )}
          </dd>
          <dt className="font-semibold">{t('detail.price')}</dt>
          <dd>
            {format.price(booking.priceCents)}
            {booking.priceNote ? ` (${booking.priceNote})` : ''}
          </dd>
          <dt className="font-semibold">{t('detail.status')}</dt>
          <dd>
            <BookingBadges state={booking.state} paymentState={booking.paymentState} priceCents={booking.priceCents} cancelReason={booking.cancelReason} />
          </dd>
          {booking.cancelReason === 'admin_cancelled' ? (
            <>
              <dt className="font-semibold">{t('detail.cancelReason')}</dt>
              <dd>{t('detail.adminCancelled', { reason: booking.cancelNote ?? '' })}</dd>
            </>
          ) : null}
          {booking.cancelReason === 'strike_blocked' ? (
            <>
              <dt className="font-semibold">{t('detail.cancelReason')}</dt>
              <dd>{t('detail.strikeBlocked')}</dd>
            </>
          ) : null}
        </dl>
        {notice ? <Alert tone="info">{notice}</Alert> : null}
        {booking.moves.length > 0 ? (
          <>
            <h3 className="text-xl font-bold">{t('detail.moves')}</h3>
            <ul className="flex flex-col gap-1">
              {booking.moves.map((move) => (
                <li key={move.movedAt}>
                  {t('detail.moveLine', {
                    from: `${move.fromCourtName}, ${format.dayOfInstant(move.fromStartsAt)}, ${format.time(move.fromStartsAt)}`,
                    to: `${move.toCourtName}, ${format.dayOfInstant(move.toStartsAt)}, ${format.time(move.toStartsAt)}`,
                    reason: move.reason,
                  })}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {booking.priceChanges.length > 0 ? (
          <>
            <h3 className="text-xl font-bold">{t('detail.priceChanges')}</h3>
            <ul className="flex flex-col gap-1">
              {booking.priceChanges.map((change) => (
                <li key={change.changedAt}>
                  {t('detail.priceChangeLine', {
                    from: format.price(change.oldPriceCents),
                    to: format.price(change.newPriceCents),
                    date: format.shortDate(romeDate(change.changedAt)),
                    time: format.time(change.changedAt),
                    note: change.note,
                  })}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {canChangePrice ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setNotice(null); setExtra('price'); }}>
              {t('priceChange.button')}
            </Button>
          </div>
        ) : null}
        {canIntervene ? (
          <div className="flex flex-wrap gap-2">
            {canMove ? (
              <Button variant="secondary" onClick={() => { setNotice(null); setExtra('move'); }}>
                {t('adminMove.button')}
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => { setNotice(null); setExtra('cancel'); }}>
              {t('adminCancel.button')}
            </Button>
          </div>
        ) : null}
        <h3 className="text-xl font-bold">{t('detail.movements')}</h3>
        {payments.length === 0 ? (
          <p>{t('detail.noMovements')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-col items-start gap-1">
                <span>
                  {t(`detail.movement.${payment.kind}`)} {format.price(payment.amountCents)} · {format.dayOfInstant(payment.receivedAt)}, {format.time(payment.receivedAt)}
                  {payment.voidedAt ? ` · ${t('detail.voided')}${payment.voidReason ? `: ${payment.voidReason}` : ''}` : ''}
                  {payment.note ? ` · ${payment.note}` : ''}
                </span>
                {user?.role === 'admin' && booking.paymentState === 'paid' && payment.kind === 'payment' && !payment.voidedAt ? (
                  <Button
                    variant="secondary"
                    aria-label={`${t('voidPayment.button')} di ${format.price(payment.amountCents)}`}
                    onClick={() => { setNotice(null); setVoiding({ id: payment.id, price: format.price(payment.amountCents) }); }}
                  >
                    {t('voidPayment.button')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <Modal title={t('detail.title')} onClose={onClose}>
      {body}
      <Button variant="secondary" onClick={onClose}>
        {t('common.close')}
      </Button>
    </Modal>
  );
}
