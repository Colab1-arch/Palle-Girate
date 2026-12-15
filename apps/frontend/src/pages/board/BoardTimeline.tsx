import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { dayFrame, freeGaps, nearestStart, percentOf, type DayFrame, type FreeGap } from '../../lib/timeline';
import type { BoardCourt, BoardInterval } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

export interface MineInterval {
  courtId: string;
  startsAt: string;
  endsAt: string;
}

export interface Pick {
  courtId: string;
  startsAt: string;
}

interface BoardTimelineProps {
  courts: BoardCourt[];
  date: string;
  now: number;
  hours: { open: string; close: string };
  /** Le partite del cliente collegato: sul tabellone diventano «La tua». */
  mine: MineInterval[];
  /** Con `false` (personale) gli spazi liberi non sono pulsanti. */
  canBook: boolean;
  /** Senza accesso la finestrella porta all'accesso invece di prenotare. */
  guest: boolean;
  pick: Pick | null;
  busy: boolean;
  error: string | null;
  onPick: (pick: Pick) => void;
  onClear: () => void;
  onBook: (court: BoardCourt, startsAt: string) => void;
}

const LABEL_COLUMN = 'grid grid-cols-[150px_1fr] gap-x-2.5';
const HOUR_LINES =
  'repeating-linear-gradient(90deg, rgba(251,241,214,.42) 0 2px, transparent 2px calc(100% / var(--hours))), repeating-linear-gradient(90deg, rgba(251,241,214,.12) 0 1px, transparent 1px calc(100% / var(--hours) / 4))';

function hourMarks(frame: DayFrame): number[] {
  const first = new Date(frame.open);
  const hours = Math.round((frame.close - frame.open) / 3_600_000);
  const start = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Rome' }).format(first));
  return Array.from({ length: hours + 1 }, (_, i) => start + i);
}

/**
 * La bacheca a tabellone (bozza `mix-k`): campi in righe, ore in colonne, le partite come targhette appese al chiodino.
 * Un clic su uno spazio libero lo evidenzia per intero e apre la finestrella attaccata all'orario cliccato.
 */
export function BoardTimeline({ courts, date, now, hours, mine, canBook, guest, pick, busy, error, onPick, onClear, onBook }: BoardTimelineProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const frame = dayFrame(date, hours);
  const marks = hourMarks(frame);
  const isToday = now >= frame.open - 12 * 3_600_000 && now < frame.close;
  const nowInside = now > frame.open && now < frame.close;

  return (
    <section
      aria-label={t('board.tableCaption', { day: format.dayOfDate(date) })}
      className="rounded-2xl bg-brand px-5 pb-7 pt-3 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]"
      style={{ ['--hours' as string]: String(marks.length - 1) }}
    >
      <ul className="mb-1.5 flex flex-wrap justify-end gap-x-5 gap-y-1 text-sm">
        <Legend swatch="bg-cream">{t('board.legend.booked')}</Legend>
        <Legend swatch="bg-gold-light shadow-[inset_0_0_0_3px_var(--color-gold)]">{t('board.legend.mine')}</Legend>
        {canBook ? <Legend swatch="border-2 border-dashed border-gold">{t('board.legend.free')}</Legend> : null}
        <Legend swatch="bg-black/25 shadow-[inset_0_0_0_1px_rgba(251,241,214,.3)]">{t('board.legend.past')}</Legend>
      </ul>
      {/* Al telefono il tabellone scorre di lato nel suo riquadro, con i nomi dei campi fermi: la pagina resta larga quanto lo schermo. */}
      <div className="overflow-x-auto pb-3 md:overflow-visible md:pb-0">
      <div className="min-w-[860px] md:min-w-0">
      <div className={LABEL_COLUMN} aria-hidden="true">
        <i />
        <div className="relative h-6">
          {marks.map((hour, i) => (
            <span
              key={hour}
              className="absolute -translate-x-1/2 font-display text-lg font-bold first:translate-x-0 last:-translate-x-full"
              style={{ left: `${(i / (marks.length - 1)) * 100}%` }}
            >
              {hour}
            </span>
          ))}
        </div>
      </div>
      {courts.map((court) => {
        const day = court.days.find((d) => d.date === date);
        if (!day) return null;
        const gaps = freeGaps(day, frame, now);
        const picked = pick?.courtId === court.courtId ? pick : null;
        const pickedGap = picked ? gaps.find((g) => g.starts.includes(picked.startsAt)) : undefined;
        return (
          <div key={court.courtId} className={`${LABEL_COLUMN} mt-2.5 h-[74px]`}>
            <div className="flex flex-col justify-center max-md:sticky max-md:left-0 max-md:z-[4] max-md:bg-brand">
              <b className="display text-[21px]">{court.name}</b>
              <small className="text-[13.5px] opacity-80">
                {t('board.courtLine', { duration: format.minutes(court.slotMinutes), price: format.priceShort(court.priceCents) })}
              </small>
            </div>
            <div className="relative rounded-md bg-board" style={{ backgroundImage: HOUR_LINES }}>
              {isToday && nowInside ? (
                <div className="absolute inset-y-0 left-0 rounded-l-md bg-black/25" style={{ width: `${percentOf(now, frame)}%` }} />
              ) : null}
              {day.busy.map((interval) => (
                <Plate key={`${interval.startsAt}-${interval.status}`} court={court} interval={interval} frame={frame} now={now} mine={mine} />
              ))}
              {gaps.map((gap) =>
                canBook ? (
                  <GapButton key={gap.start} court={court} gap={gap} frame={frame} selected={gap === pickedGap} onPick={onPick} />
                ) : null,
              )}
              {picked && pickedGap ? (
                <Popover
                  court={court}
                  gap={pickedGap}
                  startsAt={picked.startsAt}
                  frame={frame}
                  guest={guest}
                  busy={busy}
                  error={error}
                  onMove={(startsAt) => { onPick({ courtId: court.courtId, startsAt }); }}
                  onClose={onClear}
                  onBook={() => { onBook(court, picked.startsAt); }}
                />
              ) : null}
              {nowInside ? <div className="pointer-events-none absolute -inset-y-1.5 z-[1] w-[3px] bg-gold" style={{ left: `${percentOf(now, frame)}%` }} /> : null}
            </div>
          </div>
        );
      })}
      {nowInside ? (
        <div className={LABEL_COLUMN}>
          <i />
          <div className="relative h-5">
            <span
              className="absolute top-1 -translate-x-1/2 rounded-[5px] bg-gold px-1.5 py-0.5 font-display text-sm font-bold text-gold-ink"
              style={{ left: `${percentOf(now, frame)}%` }}
            >
              <span className="sr-only">{t('board.now')} </span>
              {format.time(new Date(now).toISOString())}
            </span>
          </div>
        </div>
      ) : null}
      </div>
      </div>
    </section>
  );
}

function Legend({ swatch, children }: { swatch: string; children: string }) {
  return (
    <li className="flex items-center gap-2">
      <i aria-hidden="true" className={`inline-block h-4 w-6 rounded ${swatch}`} />
      {children}
    </li>
  );
}

function Plate({ court, interval, frame, now, mine }: { court: BoardCourt; interval: BoardInterval; frame: DayFrame; now: number; mine: MineInterval[] }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const left = percentOf(interval.startsAt, frame);
  const width = percentOf(interval.endsAt, frame) - left;
  const ended = new Date(interval.endsAt).getTime() <= now;
  const started = new Date(interval.startsAt).getTime() <= now;
  const isMine = mine.some((m) => m.courtId === court.courtId && m.startsAt === interval.startsAt);
  const range = format.range(interval.startsAt, interval.endsAt);
  let label: string;
  let tone: string;
  if (interval.status === 'closed') {
    label = t('board.legend.closed');
    tone = 'bg-closed-bg text-closed-fg';
  } else if (ended) {
    label = t('board.legend.past');
    tone = 'bg-cream/45 text-brand';
  } else if (isMine) {
    label = t('board.legend.mine');
    tone = 'bg-gold-light text-brand shadow-[inset_0_0_0_3px_var(--color-gold)] before:!bg-[#b07d16]';
  } else {
    label = started ? t('board.inProgress') : t('board.legend.booked');
    tone = 'bg-cream text-brand';
  }
  // Le targhette strette (60 minuti) vanno su due righe: «18:15» e «–19:15», come nella bozza.
  const narrow = width < 9;
  const onlyLabel = ended && interval.status !== 'closed';
  return (
    <div
      className={`pinned absolute bottom-[7px] top-[9px] z-[2] overflow-visible whitespace-nowrap rounded-md px-1 pb-0.5 pt-2 font-display font-bold leading-[1.1] ${narrow ? 'text-[12.5px] tracking-[-0.01em]' : 'text-sm'} ${tone} ${onlyLabel ? 'flex items-center justify-center text-center' : ''}`}
      style={{ left: `${left}%`, width: `calc(${width}% - 2px)` }}
      title={`${label} ${range}`}
    >
      {label}
      {onlyLabel ? null : narrow ? (
        <>
          <small className="block text-[13px] font-semibold opacity-90">{format.time(interval.startsAt)}</small>
          <small className="block text-[13px] font-semibold opacity-90">–{format.time(interval.endsAt)}</small>
        </>
      ) : (
        <small className="block text-[13px] font-semibold opacity-90">{range}</small>
      )}
      <span className="sr-only">{`, ${court.name}`}</span>
    </div>
  );
}

function GapButton({ court, gap, frame, selected, onPick }: { court: BoardCourt; gap: FreeGap; frame: DayFrame; selected: boolean; onPick: (pick: Pick) => void }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const left = percentOf(gap.start, frame);
  const width = percentOf(gap.end, frame) - left;

  // Il clic sceglie l'inizio sotto il puntatore; da tastiera (nessuna posizione) il primo inizio del tratto.
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const span = new Date(gap.end).getTime() - new Date(gap.start).getTime();
    const clicked = rect.width > 0 && event.detail > 0
      ? new Date(gap.start).getTime() + ((event.clientX - rect.left) / rect.width) * span
      : new Date(gap.start).getTime();
    onPick({ courtId: court.courtId, startsAt: nearestStart(gap, clicked) });
  }

  return (
    <button
      type="button"
      aria-label={t('board.gapLabel', { court: court.name, from: format.time(gap.start), to: format.time(gap.end) })}
      aria-expanded={selected}
      onClick={handleClick}
      className={`absolute inset-y-1 z-[1] rounded-md border-2 border-dashed ${selected ? 'border-gold bg-gold/15' : 'border-transparent hover:border-gold/70 hover:bg-gold/10'}`}
      style={{ left: `${left}%`, width: `${width}%` }}
    />
  );
}

interface PopoverProps {
  court: BoardCourt;
  gap: FreeGap;
  startsAt: string;
  frame: DayFrame;
  guest: boolean;
  busy: boolean;
  error: string | null;
  onMove: (startsAt: string) => void;
  onClose: () => void;
  onBook: () => void;
}

/** La finestrella: minimale e attaccata all'orario cliccato. Frecce di un quarto d'ora, campo e prezzo, «Prenota». */
function Popover({ court, gap, startsAt, frame, guest, busy, error, onMove, onClose, onBook }: PopoverProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const ref = useRef<HTMLDivElement>(null);
  const index = gap.starts.indexOf(startsAt);
  const endsAt = new Date(new Date(startsAt).getTime() + court.slotMinutes * 60_000).toISOString();
  const left = percentOf(startsAt, frame);
  const width = percentOf(endsAt, frame) - left;
  const prev = gap.starts[index - 1];
  const next = gap.starts[index + 1];
  // Dal PC la finestrella è attaccata all'orario e non esce dal tabellone: vicino al bordo destro si apre verso sinistra.
  // Al telefono e sul tablet (sotto `lg`) è un foglio fisso in basso, largo quanto lo schermo e sopra a tutto il resto:
  // attaccata all'orario uscirebbe dallo schermo. La posizione passa da una variabile CSS, così vale solo da `lg`.
  const anchorRight = left > 70;

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[data-book]')?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  }

  const arrow = 'flex size-[34px] items-center justify-center rounded-md border-2 border-brand font-display text-xl font-extrabold disabled:opacity-30';
  return (
    <>
      <div
        aria-hidden="true"
        className="pinned pointer-events-none absolute bottom-[7px] top-[9px] z-[3] rounded-md bg-gold-light px-1.5 pt-2 font-display text-sm font-bold leading-[1.1] text-brand shadow-[inset_0_0_0_3px_var(--color-gold)]"
        style={{ left: `${left}%`, width: `calc(${width}% - 2px)` }}
      >
        {format.time(startsAt)}
        <small className="block text-[13px] font-semibold">–{format.time(endsAt)}</small>
      </div>
      <div
        ref={ref}
        role="dialog"
        aria-label={t('board.pickLabel')}
        onKeyDown={handleKeyDown}
        className={`fixed bottom-0 left-0 right-0 z-50 rounded-t-2xl bg-cream p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-brand shadow-[0_-10px_30px_rgba(0,0,0,.35)] lg:absolute lg:bottom-auto lg:top-[calc(100%+8px)] lg:z-20 lg:w-[280px] lg:rounded-xl lg:p-3 lg:shadow-[0_14px_34px_rgba(0,0,0,.4)] ${anchorRight ? 'lg:left-auto lg:right-(--pop-x)' : 'lg:right-auto lg:left-(--pop-x)'}`}
        style={{ ['--pop-x' as string]: `${anchorRight ? 100 - left - width : left}%` }}
      >
        <div className="mb-2 flex items-center justify-between gap-2 lg:hidden">
          <span className="kicker">{t('board.pickLabel')}</span>
          <button
            type="button"
            aria-label={t('dialog.close')}
            onClick={onClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border-2 border-brand text-3xl leading-none hover:bg-paper"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className={arrow} aria-label={t('board.earlier')} disabled={!prev || busy} onClick={() => { if (prev) onMove(prev); }}>
            ‹
          </button>
          <b className="font-display text-2xl font-extrabold">{format.range(startsAt, endsAt)}</b>
          <button type="button" className={arrow} aria-label={t('board.later')} disabled={!next || busy} onClick={() => { if (next) onMove(next); }}>
            ›
          </button>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <b className="text-lg font-bold">
            {court.name} · {format.priceShort(court.priceCents)}
          </b>
          <button
            type="button"
            data-book
            disabled={busy}
            onClick={onBook}
            className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-bold text-cream hover:bg-board disabled:opacity-60"
          >
            {busy ? t('common.wait') : guest ? t('board.loginToBook') : t('board.book')}
          </button>
        </div>
        {error ? <p role="alert" className="mt-2 rounded-md bg-busy-bg px-2 py-1 font-bold text-busy-fg">{error}</p> : null}
      </div>
    </>
  );
}
