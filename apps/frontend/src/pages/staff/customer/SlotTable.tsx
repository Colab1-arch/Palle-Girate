import type { BoardCourt, BoardSlot, SlotStatus } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

// Tinta tenue dello stato con un filo dello stesso colore, come gli avvisi; lo stato è comunque scritto nella cella.
const STATUS_CLASSES: Record<SlotStatus, string> = {
  free: 'bg-free-bg text-free-fg',
  booked: 'bg-busy-bg text-busy-fg',
  closed: 'bg-closed-bg text-closed-fg',
  past: 'bg-past-bg text-past-fg',
};

const CELL = 'flex min-h-11 w-full items-center justify-center rounded-xl px-2 py-1 text-base font-semibold ring-1 ring-current/15 ring-inset';
/** Fascia libera: in rilievo come le righe prenotabili della bacheca, così si capisce che si tocca. */
const CELL_BOOKABLE = 'shadow-card transition duration-150 ease-soft hover:shadow-lift active:scale-[0.98]';

interface SlotTableProps {
  courts: readonly BoardCourt[];
  date: string;
  /** Le fasce libere sono pulsanti: toccandone una si sceglie campo e ora. */
  onPick: (court: BoardCourt, slot: BoardSlot) => void;
}

/**
 * Gestionale, prenotazione per un cliente: tutti i campi affiancati, una colonna per campo e una riga per orario,
 * così la reception sceglie anche il campo. La colonna degli orari resta fissa quando si scorre.
 */
export function SlotTable({ courts, date, onPick }: SlotTableProps) {
  const { t } = useStaffT();
  const format = useFormatters();

  const slotsByCourt = courts.map((court) => {
    const day = court.days.find((d) => d.date === date);
    return new Map((day?.slots ?? []).map((slot) => [slot.startsAt, slot]));
  });
  const starts = [...new Set(slotsByCourt.flatMap((slots) => [...slots.keys()]))].sort();

  if (starts.length === 0) return <p>{t('book.noSlots')}</p>;

  return (
    <div className="overflow-x-auto rounded-2xl border border-line/10 bg-surface p-1 shadow-card">
      <table className="min-w-full border-separate border-spacing-1">
        <caption className="sr-only">{t('book.tableCaption', { day: format.dayOfDate(date) })}</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1 text-left text-base">
              {t('book.timeColumn')}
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
              <th scope="row" className="sticky left-0 z-10 bg-surface px-2 py-1 text-left text-base">
                {format.time(start)}
              </th>
              {courts.map((court, index) => {
                const slot = slotsByCourt[index]?.get(start);
                if (!slot) return <td key={court.courtId} aria-hidden="true" />;
                const status = t(`book.status.${slot.status}`);
                const classes = `${CELL} ${STATUS_CLASSES[slot.status]}`;
                return (
                  <td key={court.courtId}>
                    {slot.status === 'free' ? (
                      <button
                        type="button"
                        aria-label={`${status}: ${court.name}, ${format.range(slot.startsAt, slot.endsAt)}`}
                        className={`${classes} ${CELL_BOOKABLE}`}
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
