import { useId } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import type { PublicInfo } from '../../lib/types';
import { useDisplayLanguage, useFormatters } from '../../lib/useFormatters';

/** Il testo della struttura è scritto dall'admin per lingua; se manca si usa l'italiano, poi un testo segnaposto. */
function facilityText(info: Record<string, unknown>, lng: string): string | null {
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
  const courts = info.courts.filter((court) => court.active);
  // Senza la funzione «informazioni della struttura» il server non manda il testo: manca solo quel paragrafo,
  // prezzi, orari e anticipo restano.
  const text = info.facilityInfo === null ? null : (facilityText(info.facilityInfo, lng) ?? t('board.infoPlaceholder'));

  return (
    <section aria-labelledby={titleId} className="mt-8 flex flex-col gap-3 border-t-2 border-sage pt-6">
      <h2 id={titleId} className="text-2xl font-bold">
        {t('board.infoTitle')}
      </h2>
      <ul className="flex flex-col gap-1">
        {courts.map((court) => (
          <li key={court.courtId}>
            <span className="font-semibold">{court.name}</span>
            {': '}
            {t('board.priceLine', { price: format.price(court.priceCents), duration: format.duration(court.slotMinutes) })}
          </li>
        ))}
      </ul>
      <p>{t('board.hours', { open: info.hours.open, close: info.hours.close })}</p>
      <p>{t('board.horizon', { time: format.days(info.rules.bookingHorizonDays) })}</p>
      {text === null ? null : <p>{text}</p>}
    </section>
  );
}
