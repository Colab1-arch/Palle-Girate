import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { PageTitle } from '../../components/PageTitle';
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
      <ul aria-label={t('unpaid.title')} className="flex flex-col gap-1.5 rounded-2xl border-2 border-line bg-paper p-2">
        {unpaid.data.map((entry) => {
          const who = entry.customerName ?? entry.label ?? t('agenda.noName');
          const summary = `${who}, ${entry.courtName}, ${format.dayOfInstant(entry.startsAt)}, ${format.time(entry.startsAt)}`;
          return (
            <li key={entry.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-white px-3.5 py-2.5">
              <div className="flex flex-col gap-1">
                <p className="display text-xl">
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
      <PageTitle size="md" title={t('unpaid.title')} />
      {unpaid.data && unpaid.data.length > 0 ? (
        <div className="flex flex-wrap gap-3.5">
          <p className="rounded-xl border-2 border-brick-line bg-busy-bg px-4 py-2.5 text-busy-fg">
            <span className="kicker !text-busy-fg block">{t('unpaid.total')}</span>
            <b className="display text-[28px]">{format.priceShort(unpaid.data.reduce((s, e) => s + e.priceCents, 0))}</b>
          </p>
          <p className="rounded-xl border-2 border-line bg-paper px-4 py-2.5">
            <span className="kicker block">{t('unpaid.customers')}</span>
            <b className="display text-[28px]">{new Set(unpaid.data.map((e) => e.customerId ?? e.label)).size}</b>
          </p>
          <p className="rounded-xl border-2 border-line bg-paper px-4 py-2.5">
            <span className="kicker block">{t('unpaid.rows')}</span>
            <b className="display text-[28px]">{unpaid.data.length}</b>
          </p>
        </div>
      ) : null}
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
