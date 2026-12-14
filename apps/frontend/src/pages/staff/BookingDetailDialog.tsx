import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { ReasonConfirmDialog } from '../../components/ReasonConfirmDialog';
import { api } from '../../lib/api';
import { useBookingDetail } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';

/** Dettaglio di una prenotazione con i movimenti di cassa (anche quelli annullati). */
export function BookingDetailDialog({ bookingId, courtName, onClose }: { bookingId: string; courtName?: string; onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const { user } = useAuth();
  const detail = useBookingDetail(bookingId);
  const [voiding, setVoiding] = useState<{ id: string; price: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  let body;
  if (detail.isPending) {
    body = <Loading />;
  } else if (detail.isError) {
    body = <Alert>{errorText(detail.error)}</Alert>;
  } else {
    const { booking, payments } = detail.data;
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
            <BookingBadges state={booking.state} paymentState={booking.paymentState} />
          </dd>
          {booking.cancelReason === 'strike_blocked' ? (
            <>
              <dt className="font-semibold">{t('detail.cancelReason')}</dt>
              <dd>{t('detail.strikeBlocked')}</dd>
            </>
          ) : null}
        </dl>
        {notice ? <Alert tone="info">{notice}</Alert> : null}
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
