import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { errorMessage } from '../../lib/errors';
import { useCustomerStatus } from '../../lib/queries';
import { useFormatters } from '../../lib/useFormatters';

/** Colonna di destra di «Le mie prenotazioni»: tessera nel pannello verde, quanto c'è da pagare, strike a cerchi. */
export function StatusAside() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const status = useCustomerStatus();
  if (status.isPending) return null;
  if (status.isError) return <Alert>{errorMessage(t, status.error)}</Alert>;
  const { card, activeStrikes, openDebt, eligibility } = status.data;
  const cardProblem = card?.status === 'active' && card.expired
    ? t('status.card.expired', { date: format.shortDate(card.validUntil ?? '') })
    : card?.status === 'active' ? null : t(`status.card.${card?.status === 'pending' || card?.status === 'blocked' ? card.status : 'none'}`);
  return (
    <aside className="flex flex-col gap-4 pt-1" aria-label={t('status.title')}>
      <section className="rounded-2xl bg-brand px-5 py-[18px] text-cream shadow-[inset_0_0_0_5px_var(--color-board)]">
        <h2 className="kicker !text-cream/80">{t('aside.card')}</h2>
        {card ? <p className="display mb-1 mt-1.5 text-[34px]">{t('aside.number', { number: card.number })}</p> : null}
        {card?.validUntil && card.status === 'active' && !card.expired ? <p>{t('aside.until', { date: format.shortDate(card.validUntil) })}</p> : null}
        {cardProblem ? <p className="mt-2 font-bold">{cardProblem}</p> : null}
        {eligibility.eligible ? (
          <span className="mt-2.5 inline-block rounded-[5px] bg-free-bg px-2 py-1 text-[13px] font-bold text-free-fg">{t('aside.canBook')}</span>
        ) : (
          <p className="mt-2.5 rounded-md bg-busy-bg px-2 py-1 font-bold text-busy-fg">{t(`status.cannotBook.${eligibility.reason}`)}</p>
        )}
        {card?.validUntil && card.expiresSoon && card.status === 'active' ? (
          <p className="mt-2 rounded-md bg-gold-light px-2 py-1 text-gold-ink">{t('status.expiresSoon', { date: format.shortDate(card.validUntil) })}</p>
        ) : null}
      </section>
      <section className={`rounded-2xl border-2 px-5 py-4 ${openDebt.totalCents > 0 ? 'border-brick-line bg-busy-bg text-busy-fg' : 'border-line bg-paper'}`}>
        <h2 className="kicker !text-current">{t('aside.due')}</h2>
        <p className="display mt-1.5 text-[28px]">{format.priceShort(openDebt.totalCents)}</p>
        {openDebt.totalCents === 0 ? (
          <p className="mt-1 text-[15.5px]">{t('aside.noDue')}</p>
        ) : (
          <ul className="mt-1 text-[15.5px]">
            {openDebt.fineCents > 0 ? <li>{t('status.debtUnpaid', { price: format.price(openDebt.fineCents) })}</li> : null}
            {openDebt.lateCancellationCents > 0 ? <li>{t('status.debtLate', { price: format.price(openDebt.lateCancellationCents) })}</li> : null}
          </ul>
        )}
      </section>
      <section className="rounded-2xl border-2 border-line bg-paper px-5 py-4">
        <h2 className="kicker">{t('aside.strikes')}</h2>
        <div aria-hidden="true" className="mt-2 flex gap-2">
          {[0, 1].map((i) => (
            <i key={i} className={`size-[22px] rounded-full border-2 ${i < activeStrikes.length ? 'border-busy-fg bg-busy-fg' : 'border-brand'}`} />
          ))}
        </div>
        <p className="mt-1 text-[15.5px]">
          {activeStrikes.length === 0 ? t('aside.noStrikes') : t('aside.someStrikes', { count: activeStrikes.length })}
        </p>
      </section>
    </aside>
  );
}
