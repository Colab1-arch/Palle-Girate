import { useId, type CSSProperties } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import type { SportColumn, SportKey, SportRow } from '../../lib/board';
import { useFormatters } from '../../lib/useFormatters';

interface SportBoardProps {
  /** Le colonne del giorno, nell'ordine di `SPORT_ORDER`. */
  columns: readonly SportColumn[];
  /** Lo sport mostrato sul telefono. */
  selected: SportKey;
  onSelectSport: (sport: SportKey) => void;
  /** Se vero le righe libere sono pulsanti da toccare per prenotare. */
  canBook: boolean;
  onPick: (column: SportColumn, row: SportRow) => void;
}

/** Colonne dei pulsanti degli sport, secondo quanti sono: con quattro si va su due righe finché lo schermo è stretto. */
const SPORT_GRID: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
};

const SPORT_BUTTON =
  'flex min-h-11 items-center justify-center rounded-xl px-2 py-2 text-center text-base font-semibold leading-tight transition duration-150 ease-soft active:scale-[0.98]';

const ROW = 'flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left';
const TIME = 'shrink-0 text-xl font-bold tabular-nums';
// rounded-2xl: su una riga è una pillola; se una colonna stretta manda a capo il testo, diventa un rettangolo arrotondato.
const PILL = 'min-w-0 rounded-2xl px-3 py-0.5 text-right text-base font-semibold';

/**
 * Bacheca per sport: sul telefono si sceglie lo sport e si vede la sua lista di orari;
 * da `md` in su tutti gli sport stanno affiancati, una colonna ciascuno.
 */
export function SportBoard({ columns, selected, onSelectSport, canBook, onPick }: SportBoardProps) {
  const { t } = useAreaTranslation();

  return (
    <div className="flex flex-col gap-4">
      {/* Con un solo sport non c'è niente da scegliere. */}
      {columns.length > 1 ? (
        <div
          role="group"
          aria-label={t('board.chooseSport')}
          className={`grid gap-1 rounded-2xl bg-line/5 p-1 md:hidden ${SPORT_GRID[columns.length] ?? 'grid-cols-2'}`}
        >
          {columns.map(({ sport }) => (
            <button
              key={sport}
              type="button"
              aria-pressed={sport === selected}
              className={`${SPORT_BUTTON} ${sport === selected ? 'bg-surface text-brand shadow-card ring-1 ring-line/10' : 'text-brand/75 hover:bg-surface/60 hover:text-brand'}`}
              onClick={() => { onSelectSport(sport); }}
            >
              {t(`board.sport.${sport}`)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="md:grid md:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] md:gap-6">
        {columns.map((column) => (
          <SportSection key={column.sport} column={column} visible={column.sport === selected} canBook={canBook} onPick={onPick} />
        ))}
      </div>
    </div>
  );
}

interface SportSectionProps {
  column: SportColumn;
  /** Sotto `md` si vede solo la colonna dello sport scelto. */
  visible: boolean;
  canBook: boolean;
  onPick: (column: SportColumn, row: SportRow) => void;
}

function SportSection({ column, visible, canBook, onPick }: SportSectionProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const titleId = useId();
  const sportName = t(`board.sport.${column.sport}`);
  const price = format.price(column.minPriceCents);

  // Lo stato è sempre scritto: con più campi si dice quanti sono liberi.
  function statusText(row: SportRow): string {
    if (row.status === 'free' && column.courts.length > 1) return t('board.freeCount', { count: row.freeCourts.length });
    return t(`board.status.${row.status}`);
  }

  return (
    <section aria-labelledby={titleId} className={`${visible ? 'flex' : 'hidden md:flex'} flex-col gap-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
        <h2 id={titleId} className="text-xl font-bold tracking-tight">
          {sportName}
        </h2>
        <p className="text-brand/75">
          {t('board.perSlot', {
            price: column.samePrice ? price : t('board.fromPrice', { price }),
            duration: format.duration(column.slotMinutes),
          })}
        </p>
      </div>
      {column.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line/20 px-4 py-3 text-brand/75">{t('board.noRows')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {column.rows.map((row, index) => {
            const time = format.time(row.startsAt);
            const status = statusText(row);
            const free = row.status === 'free';
            // Ingresso sfalsato di 15 ms per riga, al massimo 180 ms: le liste lunghe non si fanno aspettare.
            const stagger = { '--stagger': Math.min(index * 15, 180) } as CSSProperties;
            return (
              <li key={row.startsAt} className="animate-fade-up" style={stagger}>
                {free && canBook ? (
                  <button
                    type="button"
                    aria-label={t('board.rowLabel', { sport: sportName, time, status })}
                    className={`${ROW} bg-surface shadow-card ring-1 ring-line/5 transition duration-150 ease-soft hover:shadow-lift hover:ring-sage active:scale-[0.99]`}
                    onClick={() => { onPick(column, row); }}
                  >
                    <span className={TIME}>{time}</span>
                    <span className={`${PILL} bg-sage/25`}>{status}</span>
                  </button>
                ) : (
                  <div className={free ? `${ROW} bg-surface shadow-card ring-1 ring-line/5` : `${ROW} border border-dashed border-line/25 opacity-55`}>
                    <span className={TIME}>{time}</span>
                    <span className={free ? `${PILL} bg-sage/25` : PILL}>{status}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
