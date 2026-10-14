import { useAreaTranslation } from '../../auth/useAreaTranslation';
import type { BoardCourt, BoardSlot, SlotStatus } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

const STATUS_CLASSES: Record<SlotStatus, string> = {
  free: 'border-free-fg bg-free-bg text-free-fg',
  booked: 'border-busy-fg bg-busy-bg text-busy-fg',
  closed: 'border-closed-fg bg-closed-bg text-closed-fg',
  past: 'border-past-fg bg-past-bg text-past-fg',
};

const CELL = 'flex min-h-11 w-full items-center justify-center rounded-lg border-2 px-2 py-1 text-base font-semibold';

interface AvailabilityTableProps {
  courts: readonly BoardCourt[];
  date: string;
  /** Se vero le fasce libere sono pulsanti da toccare per prenotare. */
  canBook: boolean;
  onPick: (court: BoardCourt, slot: BoardSlot) => void;
}

/** Tutti i campi affiancati: una colonna per campo, una riga per orario. La colonna degli orari resta fissa quando si scorre. */
export function AvailabilityTable({ courts, date, canBook, onPick }: AvailabilityTableProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();

  const slotsByCourt = courts.map((court) => {
    const day = court.days.find((d) => d.date === date);
    return new Map((day?.slots ?? []).map((slot) => [slot.startsAt, slot]));
  });
  const starts = [...new Set(slotsByCourt.flatMap((slots) => [...slots.keys()]))].sort();

  if (starts.length === 0) return <p>{t('board.noSlots')}</p>;

  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="min-w-full border-separate border-spacing-1">
        <caption className="sr-only">{t('board.tableCaption', { day: format.dayOfDate(date) })}</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-cream px-2 py-1 text-left text-base">
              {t('board.timeColumn')}
            </th>
            {courts.map((court) => (
              <th key={court.courtId} scope="col" className="min-w-36 px-2 py-1 text-left text-base">
                <span className="block">{court.name}</span>
                <span className="block font-normal">{format.price(court.priceCents)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {starts.map((start) => (
            <tr key={start}>
              <th scope="row" className="sticky left-0 z-10 bg-cream px-2 py-1 text-left text-base">
                {format.time(start)}
              </th>
              {courts.map((court, index) => {
                const slot = slotsByCourt[index]?.get(start);
                if (!slot) return <td key={court.courtId} aria-hidden="true" />;
                const status = t(`board.status.${slot.status}`);
                const classes = `${CELL} ${STATUS_CLASSES[slot.status]}`;
                return (
                  <td key={court.courtId}>
                    {slot.status === 'free' && canBook ? (
                      <button
                        type="button"
                        aria-label={`${status}: ${court.name}, ${format.range(slot.startsAt, slot.endsAt)}`}
                        className={`${classes} hover:brightness-95`}
                        onClick={() => { onPick(court, slot); }}
                      >
                        {status}
                      </button>
                    ) : (
                      <div className={classes}>{status}</div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
