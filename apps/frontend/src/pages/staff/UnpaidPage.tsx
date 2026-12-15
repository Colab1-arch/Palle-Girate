import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useUnpaid } from '../../lib/staffQueries';
import { isOpenDebt, isPayable } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';
import { paidNotice, PayDialog, type PayTarget } from './PayDialog';
import { RemindButton } from './RemindButton';

/** Prenotazioni da incassare: fasce finite ancora dovute, multe e cancellazioni tardive. */
export function UnpaidPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const isAdmin = useAuth().user?.role === 'admin';
  const unpaid = useUnpaid();
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  let body;
  if (unpaid.isPending) {
    body = <Loading />;
  } else if (unpaid.isError) {
    body = <Alert>{errorText(unpaid.error)}</Alert>;
  } else if (unpaid.data.length === 0) {
    body = <p>{t('unpaid.empty')}</p>;
  } else {
    body = (
      <ul aria-label={t('unpaid.title')} className="flex flex-col gap-2">
        {unpaid.data.map((entry) => {
          const who = entry.customerName ?? entry.label ?? t('agenda.noName');
          const summary = `${who}, ${entry.courtName}, ${format.dayOfInstant(entry.startsAt)}, ${format.time(entry.startsAt)}`;
          return (
            <li key={entry.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-sage bg-white p-3">
              <div className="flex flex-col gap-1">
                <p className="text-lg font-bold">
                  {entry.customerId ? (
                    <Link to={`/gestionale/clienti/${entry.customerId}`} className="underline">
                      {who}
                    </Link>
                  ) : (
                    who
                  )}
                </p>
                <p>
                  {entry.courtName}, {format.dayOfInstant(entry.startsAt)}, {format.time(entry.startsAt)} · {format.price(entry.priceCents)}
                </p>
                <BookingBadges state={entry.state} paymentState={entry.paymentState} priceCents={entry.priceCents} />
              </div>
              <div className="flex flex-wrap items-start gap-3">
              {/* L'avviso riguarda il debito aperto: il server rifiuta (PAYMENT_NOT_DUE) se il cliente non ne ha. */}
              {isAdmin && entry.customerId && isOpenDebt(entry) ? (
                <RemindButton customerId={entry.customerId} remindedAt={entry.remindedAt} label={`${t('remind.button')}: ${summary}`} />
              ) : null}
              {isPayable(entry) ? (
                <Button
                  aria-label={`${t('agenda.collect')}: ${summary}`}
                  onClick={() => {
                    setNotice(null);
                    setPay({ bookingId: entry.bookingId, summary, priceCents: entry.priceCents });
                  }}
                >
                  {t('agenda.collect')}
                </Button>
              ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('unpaid.title')}</h2>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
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
