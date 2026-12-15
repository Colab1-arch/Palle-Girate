import { DEFAULT_RULES } from '@palle/shared';
import { romeDate } from '../../../lib/format';
import { usePublicInfo } from '../../../lib/queries';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

/** Come si cancella: dalla scheda (gratuita o tardiva, la decide il server) o straordinaria dell'admin. */
export type CancelWay = 'free' | 'late' | 'admin';

interface CancelSummaryProps {
  way: CancelWay;
  courtName: string;
  who: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  paid: boolean;
}

/**
 * Parte alta delle finestre di cancellazione (bozza `cancella.html`): quale prenotazione, poi in un riquadro, in
 * grande, cosa succede al cliente. Restituire i contanti, l'unica cosa da fare a mano, ha il riquadro arancione.
 */
export function CancelSummary({ way, courtName, who, startsAt, endsAt, priceCents, paid }: CancelSummaryProps) {
  const { t } = useStaffT();
  const format = useFormatters();
  const info = usePublicInfo();
  const window = format.duration(info.data?.rules.cancellationWindowMinutes ?? DEFAULT_RULES.cancellationWindowMinutes);
  const price = format.priceShort(priceCents);
  const day = romeDate(startsAt) === romeDate(new Date().toISOString()) ? t('cancel.today') : format.dayOfInstant(startsAt);
  const outcome = `${way}${paid ? 'Paid' : 'Due'}` as const;
  const todo = outcome === 'freePaid';
  const kicker = todo ? t('cancel.todo') : way === 'late' ? t('cancel.lateKicker', { who }) : who;

  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <b className="display text-[26px]">{courtName}</b>
        <span className="text-lg font-bold">
          {who} · {day} · {format.range(startsAt, endsAt)} · {price}
        </span>
        <span className={`self-center rounded px-1.5 py-0.5 text-[12.5px] font-bold ${paid ? 'bg-free-bg text-free-fg' : 'bg-unpaid-bg text-unpaid-fg'}`}>
          {paid ? t('status.paid') : t('status.due')}
        </span>
      </p>
      <div className={`rounded-xl border-2 px-4 py-3 ${todo ? 'border-gold bg-gold-light' : 'border-line bg-paper'}`}>
        <div className="kicker">{kicker}</div>
        <b className="display mt-1 block text-[28px] normal-case">{t(`cancel.${outcome}.title`, { price })}</b>
        <p className="text-[15.5px]">{t(`cancel.${outcome}.text`, { price, window, time: format.time(endsAt) })}</p>
      </div>
    </>
  );
}
