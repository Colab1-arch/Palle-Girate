import { Link } from 'react-router';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { romeDate } from '../../lib/format';
import type { CustomerBooking } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

interface MyMatchesProps {
  bookings: CustomerBooking[];
  maxActive: number;
  today: string;
}

/** «Le tue partite» accanto al tabellone: quante ne restano e le prossime, in oro chiaro come sul tabellone. */
export function MyMatches({ bookings, maxActive, today }: MyMatchesProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const active = bookings.filter((b) => b.state === 'active');
  const left = Math.max(0, maxActive - active.length);
  return (
    <aside className="flex flex-col gap-3" aria-labelledby="my-matches">
      <h2 id="my-matches" className="display text-2xl">{t('matches.title')}</h2>
      <p className="text-base">
        {left > 0 ? t('matches.count', { count: active.length, max: maxActive, left }) : t('matches.full', { max: maxActive })}
      </p>
      <div aria-hidden="true" className="flex gap-2">
        {Array.from({ length: maxActive }, (_, i) => (
          <i key={i} className={`size-5 rounded-full border-2 ${i < active.length ? 'border-gold bg-gold' : 'border-brand'}`} />
        ))}
      </div>
      {active.length === 0 ? <p className="text-moss">{t('matches.none')}</p> : null}
      {active.slice(0, maxActive).map((b) => {
        const day = romeDate(b.startsAt);
        return (
          <div key={b.id} className="pinned rounded-xl bg-gold-light p-3.5 shadow-[inset_0_0_0_3px_var(--color-gold)] before:!bg-[#b07d16]">
            <div className="kicker !text-gold-dark">{day === today ? t('matches.today') : format.dayOfDate(day)}</div>
            <b className="display mt-1 block text-xl">{b.courtName}</b>
            <p className="font-bold">
              {format.range(b.startsAt, b.endsAt)} · {format.priceShort(b.priceCents)}
            </p>
            {day === today && b.paymentState === 'due' ? <p className="mt-1 text-sm">{t('matches.pay')}</p> : null}
          </div>
        );
      })}
      <Link to="/prenota" className="mt-1 inline-flex min-h-11 items-center justify-center rounded-[10px] bg-brand px-5 font-bold text-cream hover:bg-board">
        {t('matches.cta')}
      </Link>
    </aside>
  );
}
