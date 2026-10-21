import { useId } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { SPORT_ORDER, type SportKey } from '../../lib/board';
import type { PublicInfo } from '../../lib/types';
import { useDisplayLanguage, useFormatters } from '../../lib/useFormatters';

/** Il testo della struttura è scritto dall'admin per lingua; se manca si usa l'italiano, altrimenti non si mostra nulla. */
function facilityText(info: PublicInfo['facilityInfo'], lng: string): string | null {
  for (const key of [lng, 'it']) {
    const value = info[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return null;
}

export function FacilityInfo({ info }: { info: PublicInfo }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const lng = useDisplayLanguage();
  const titleId = useId();
  const text = facilityText(info.facilityInfo, lng);
  const active = info.courts.filter((court) => court.active);

  // Una scheda per sport con almeno un campo attivo, nell'ordine della bacheca.
  const cards = SPORT_ORDER.flatMap((sport: SportKey) => {
    const courts = active.filter((court) => court.sport === sport);
    const first = courts[0];
    if (!first) return [];
    const prices = courts.map((court) => court.priceCents);
    const min = Math.min(...prices);
    const samePrice = prices.every((price) => price === min);
    return [{ sport, count: courts.length, slotMinutes: first.slotMinutes, min, samePrice }];
  });

  return (
    <section aria-labelledby={titleId} className="mt-10 flex flex-col gap-4">
      <h2 id={titleId} className="text-2xl font-bold">
        {t('board.infoTitle')}
      </h2>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map((card) => (
          <li key={card.sport} data-sport={card.sport} className="flex flex-col gap-1 rounded-xl bg-surface p-4 shadow-card ring-1 ring-line/5">
            <span className="text-lg font-bold">{t(`board.sport.${card.sport}`)}</span>
            <span className="text-brand/75">
              {t('board.courtsLine', { courts: t('board.courtsCount', { count: card.count }), duration: format.duration(card.slotMinutes) })}
            </span>
            <span className="text-xl font-bold tabular-nums">
              {card.samePrice ? format.price(card.min) : t('board.fromPrice', { price: format.price(card.min) })}
            </span>
          </li>
        ))}
      </ul>
      <ul className="flex list-disc flex-col gap-1 pl-6">
        <li>{t('board.hours', { open: info.hours.open, close: info.hours.close })}</li>
        <li>{t('board.horizonShort', { time: format.days(info.rules.bookingHorizonDays) })}</li>
        <li>{t('board.cancelFree', { time: format.duration(info.rules.cancellationWindowMinutes) })}</li>
        <li>{t('board.cashAtDesk')}</li>
      </ul>
      {text ? <p>{text}</p> : null}
    </section>
  );
}
