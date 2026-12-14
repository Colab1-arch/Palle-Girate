import type { ReactNode } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Loading } from '../../components/Loading';
import { errorMessage } from '../../lib/errors';
import { useCustomerStatus } from '../../lib/queries';
import type { CustomerStatus } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

function cardKey(card: CustomerStatus['card']): 'active' | 'expired' | 'pending' | 'blocked' | 'none' {
  if (card?.status === 'active' && card.expired) return 'expired';
  if (card?.status === 'active' || card?.status === 'pending' || card?.status === 'blocked') return card.status;
  return 'none';
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border-2 border-sage bg-white p-4">
      <h3 className="text-xl font-bold">{title}</h3>
      {children}
    </section>
  );
}

/** Tessera, strike e debito in parole semplici. */
export function StatusSection() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const status = useCustomerStatus();

  if (status.isPending) return <Loading />;
  if (status.isError) return <Alert>{errorMessage(t, status.error)}</Alert>;
  const { card, activeStrikes, openDebt, paymentReminder, eligibility } = status.data;
  const cardState = cardKey(card);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-bold">{t('status.title')}</h2>
      {paymentReminder ? (
        <section role="status" className="flex flex-col gap-2 rounded-xl border-2 border-brand bg-free-bg p-4 text-free-fg">
          <p className="text-lg font-bold">{t('status.reminder.title', { amount: format.price(paymentReminder.totalCents) })}</p>
          <ul className="list-disc pl-6">
            {paymentReminder.bookings.map((b) => (
              <li key={b.id}>
                {t('status.reminder.booking', { court: b.courtName, day: format.dayOfInstant(b.startsAt), time: format.time(b.startsAt) })}
              </li>
            ))}
          </ul>
          <p className="font-bold">{t('status.reminder.warning')}</p>
        </section>
      ) : null}
      <Block title={t('status.cardTitle')}>
        <p className="font-semibold">
          {cardState === 'expired' ? t('status.card.expired', { date: format.shortDate(card?.validUntil ?? '') }) : t(`status.card.${cardState}`)}
        </p>
        {card && cardState !== 'none' ? <p>{t('status.cardNumber', { number: card.number })}</p> : null}
        {card?.validUntil && cardState === 'active' ? <p>{t('status.validUntil', { date: format.shortDate(card.validUntil) })}</p> : null}
        {card?.validUntil && card.expiresSoon && cardState === 'active' ? (
          <Alert tone="info">{t('status.expiresSoon', { date: format.shortDate(card.validUntil) })}</Alert>
        ) : null}
        <p>{eligibility.eligible ? t('status.canBook') : t(`status.cannotBook.${eligibility.reason}`)}</p>
      </Block>
      <Block title={t('status.strikesTitle')}>
        {activeStrikes.length === 0 ? (
          <p className="font-semibold">{t('status.noStrikes')}</p>
        ) : (
          <>
            <p className="font-semibold">{t('status.strikes', { number: activeStrikes.length })}</p>
            <ul className="list-disc pl-6">
              {activeStrikes.map((strike) => (
                <li key={strike.id}>{t('status.strikeOn', { day: format.dayOfInstant(strike.createdAt) })}</li>
              ))}
            </ul>
          </>
        )}
        <p>{t('status.strikesExplain')}</p>
      </Block>
      <Block title={t('status.debtTitle')}>
        {openDebt.totalCents === 0 ? (
          <p className="font-semibold">{t('status.noDebt')}</p>
        ) : (
          <>
            <p className="font-semibold">{t('status.debt', { price: format.price(openDebt.totalCents) })}</p>
            <ul className="list-disc pl-6">
              {openDebt.fineCents > 0 ? <li>{t('status.debtUnpaid', { price: format.price(openDebt.fineCents) })}</li> : null}
              {openDebt.lateCancellationCents > 0 ? (
                <li>{t('status.debtLate', { price: format.price(openDebt.lateCancellationCents) })}</li>
              ) : null}
            </ul>
          </>
        )}
      </Block>
    </div>
  );
}
