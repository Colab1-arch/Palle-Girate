import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { useBookingDetail, useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

function CustomerLink({ customerId }: { customerId: string }) {
  const { t } = useStaffT();
  const customer = useStaffCustomer(customerId);
  return (
    <Link to={`/gestionale/clienti/${customerId}`} className="inline-flex min-h-11 items-center font-semibold underline">
      {customer.isSuccess ? customerLabel(customer.data) : t('closure.openCustomer')}
    </Link>
  );
}

function CancelledBooking({ bookingId, courtName, refundDue }: { bookingId: string; courtName: string; refundDue: boolean }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const detail = useBookingDetail(bookingId);

  let who;
  let when = null;
  if (detail.isPending) {
    who = <p>{t('closure.loadingBooking')}</p>;
  } else if (detail.isError) {
    who = <p>{errorText(detail.error)}</p>;
  } else {
    const { booking } = detail.data;
    when = `${format.dayOfInstant(booking.startsAt)}, ${format.range(booking.startsAt, booking.endsAt)}`;
    who = booking.customerId ? <CustomerLink customerId={booking.customerId} /> : <p className="font-semibold">{booking.label ?? ''}</p>;
  }

  return (
    <li className="flex flex-col gap-1 rounded-xl border-2 border-sage bg-white p-3">
      {when ? (
        <p className="text-lg font-bold">
          {when} · {courtName}
        </p>
      ) : null}
      {who}
      {refundDue ? <p className="font-semibold text-busy-fg">{t('closure.toRefund')}</p> : null}
    </li>
  );
}

/** Dopo la chiusura: chi ha perso la prenotazione e chi va avvisato (il sistema non manda avvisi) o rimborsato. */
export function ClosureFollowUp({ courtName, cancelledBookingIds, refundsDue }: { courtName: string; cancelledBookingIds: readonly string[]; refundsDue: readonly string[] }) {
  const { t } = useStaffT();
  return (
    <section className="flex flex-col gap-3">
      <Alert tone="info">{t('closure.noNotices')}</Alert>
      {cancelledBookingIds.length === 0 ? (
        <p>{t('closure.noneCancelled')}</p>
      ) : (
        <>
          <h3 className="text-xl font-bold">{t('closure.cancelledTitle')}</h3>
          <ul aria-label={t('closure.cancelledTitle')} className="flex flex-col gap-2">
            {cancelledBookingIds.map((id) => (
              <CancelledBooking key={id} bookingId={id} courtName={courtName} refundDue={refundsDue.includes(id)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
