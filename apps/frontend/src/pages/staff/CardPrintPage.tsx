import { Link, useParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { PageTitle } from '../../components/PageTitle';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

/** Tessera stampabile (formato ID-1, 85,6 × 54 mm): nome, cognome, data di nascita e numero (niente QR, email o scadenza). Il formato di stampa è in `index.css` (`.card-print`). */
export function CardPrintPage() {
  const { customerId = '' } = useParams();
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const customer = useStaffCustomer(customerId);
  const number = customer.data?.card?.number ?? null;

  if (customer.isPending) return <Loading />;
  if (customer.isError) return <Alert>{errorText(customer.error)}</Alert>;
  if (number === null) return <Alert>{t('print.noCard')}</Alert>;

  return (
    <>
      <div className="print:hidden">
        <Link to={`/gestionale/clienti/${customerId}`} className="text-[15px] font-bold text-moss">{t('print.back')}</Link>
      </div>
      <div className="print:hidden"><PageTitle size="md" title={t('print.title')} /></div>
      <div className="grid items-start gap-6 lg:grid-cols-[380px_1fr] print:block">
      <section className="flex flex-col gap-3.5 rounded-2xl border-2 border-line bg-paper px-[18px] py-4 print:hidden">
        <p className="text-[16.5px] text-moss">{t('print.help')}</p>
        <div>
          <Button onClick={() => { window.print(); }}>{t('print.button')}</Button>
        </div>
      </section>
      <div className="flex items-center justify-center rounded-2xl border-2 border-line bg-paper py-12 print:block print:border-0 print:bg-white print:p-0">
      <article
        aria-label={t('print.cardLabel')}
        className="card-print box-border flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-xl border border-line bg-white text-brand shadow-[0_10px_30px_rgba(4,55,37,.18)] print:rounded-none print:border-0 print:shadow-none"
      >
        <p className="flex h-[13mm] items-center bg-brand px-[4mm] font-display text-[6mm] font-extrabold uppercase text-cream [print-color-adjust:exact]">{t('print.brand')}</p>
        <div className="flex min-w-0 flex-1 flex-col justify-center px-[4mm]">
          <div>
            <p className="break-words font-display text-[6mm] font-extrabold uppercase leading-tight">{customerLabel(customer.data)}</p>
            {customer.data.birthDate ? <p className="text-[3.5mm]">{format.shortDate(customer.data.birthDate)}</p> : null}
            <p className="mt-1 font-mono text-[4.5mm] font-bold tracking-widest">{number}</p>
          </div>
        </div>
      </article>
      </div>
      </div>
    </>
  );
}
