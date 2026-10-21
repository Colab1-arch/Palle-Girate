import { useId, useState, type AnimationEvent, type CSSProperties } from 'react';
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

// Da md le colonne possono essere strette (4 sport in 64rem): meno margine interno, così lo stato resta su una riga.
const ROW = 'flex min-h-14 w-full items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-left md:px-3';
/** Prenotabile: card in rilievo. */
const ROW_BOOKABLE = `${ROW} bg-surface shadow-card ring-1 ring-line/5 transition duration-150 ease-soft hover:shadow-lift hover:ring-sage active:scale-[0.99]`;
/** Libera ma solo da guardare (personale): piatta, senza ombra, così non sembra da toccare. */
const ROW_FREE_READONLY = `${ROW} bg-surface ring-1 ring-line/10`;
/** Prenotata o chiusa: bordo tratteggiato e testo attenuato, senza opacità (brand/75 su canvas ≈ 5,8:1, AA). */
const ROW_UNAVAILABLE = `${ROW} border border-dashed border-line/25 text-brand/75`;
const TIME = 'shrink-0 text-xl font-bold tabular-nums';
// rounded-2xl: su una riga è una pillola; se una colonna stretta manda a capo il testo, diventa un rettangolo arrotondato.
const PILL = 'min-w-0 rounded-2xl px-3 py-0.5 text-right text-base font-semibold';
const PILL_FREE = `${PILL} bg-sage/25`;
/** Pillola tenue degli stati non liberi: brand/75 su line/5 ≈ 5,5:1 (AA). */
const PILL_UNAVAILABLE = `${PILL} bg-line/5`;

/**
 * Bacheca per sport: sul telefono si sceglie lo sport e si vede la sua lista di orari;
 * da `md` in su tutti gli sport stanno affiancati su una riga, una colonna ciascuno (spec B3).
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
      {/* Da md gli sport stanno sempre su una riga, almeno 14rem ciascuno: se non ci stanno si scorre in orizzontale.
          Il margine interno (compensato da quello negativo) lascia spazio a ombre e contorno del focus, che lo scorrimento taglierebbe. */}
      <div className="md:-m-1.5 md:grid md:auto-cols-[minmax(14rem,1fr)] md:grid-flow-col md:gap-4 md:overflow-x-auto md:p-1.5">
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
        <RowList
          rows={column.rows}
          statusText={statusText}
          label={(time, status) => t('board.rowLabel', { sport: sportName, time, status })}
          canBook={canBook}
          onPick={(row) => { onPick(column, row); }}
        />
      )}
    </section>
  );
}

interface RowListProps {
  rows: readonly SportRow[];
  statusText: (row: SportRow) => string;
  label: (time: string, status: string) => string;
  canBook: boolean;
  onPick: (row: SportRow) => void;
}

/**
 * Le righe di uno sport. Entrano con `animate-fade-up`, sfalsate; finito l'ingresso la classe si toglie.
 * Un'animazione CSS riparte ogni volta che l'elemento passa da `display: none` a visibile: senza toglierla,
 * le colonne `hidden md:flex` rifarebbero l'ingresso a ogni passaggio di `md` (finestra ridimensionata,
 * tablet ruotato, cattura di una pagina intera) e resterebbero per un attimo sbiadite.
 * Sul telefono le colonne nascoste non animano finché non si vedono: lo sport scelto entra la prima volta che compare.
 */
function RowList({ rows, statusText, label, canBook, onPick }: RowListProps) {
  const format = useFormatters();
  const [entered, setEntered] = useState(false);

  // L'ultima riga è quella con il ritardo più lungo: quando ha finito, hanno finito tutte.
  function onAnimationEnd(event: AnimationEvent<HTMLUListElement>) {
    if (event.target === event.currentTarget.lastElementChild) setEntered(true);
  }

  return (
    <ul className="flex flex-col gap-2" onAnimationEnd={onAnimationEnd}>
      {rows.map((row, index) => {
        const time = format.time(row.startsAt);
        const status = statusText(row);
        const free = row.status === 'free';
        // Ingresso sfalsato di 15 ms per riga, al massimo 180 ms: le liste lunghe non si fanno aspettare.
        const stagger = entered ? undefined : ({ '--stagger': Math.min(index * 15, 180) } as CSSProperties);
        return (
          <li key={row.startsAt} className={entered ? undefined : 'animate-fade-up'} style={stagger}>
            {free && canBook ? (
              <button type="button" aria-label={label(time, status)} className={ROW_BOOKABLE} onClick={() => { onPick(row); }}>
                <span className={TIME}>{time}</span>
                <span className={PILL_FREE}>{status}</span>
              </button>
            ) : (
              <div className={free ? ROW_FREE_READONLY : ROW_UNAVAILABLE}>
                <span className={TIME}>{time}</span>
                <span className={free ? PILL_FREE : PILL_UNAVAILABLE}>{status}</span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
