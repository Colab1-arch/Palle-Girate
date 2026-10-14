import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { useBookingDetail } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';

/** Dettaglio di una prenotazione con i movimenti di cassa (anche quelli annullati). */
export function BookingDetailDialog({ bookingId, courtName, onClose }: { bookingId: string; courtName?: string; onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const detail = useBookingDetail(bookingId);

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
        </dl>
        <h3 className="text-xl font-bold">{t('detail.movements')}</h3>
        {payments.length === 0 ? (
          <p>{t('detail.noMovements')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {payments.map((payment) => (
              <li key={payment.id}>
                {t(`detail.movement.${payment.kind}`)} {format.price(payment.amountCents)} · {format.dayOfInstant(payment.receivedAt)}, {format.time(payment.receivedAt)}
                {payment.voidedAt ? ` · ${t('detail.voided')}${payment.voidReason ? `: ${payment.voidReason}` : ''}` : ''}
                {payment.note ? ` · ${payment.note}` : ''}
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
