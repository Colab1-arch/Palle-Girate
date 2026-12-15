import { startsForDay, TIME_ZONE } from '@palle/shared';
import type { ReactNode } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { dayFrame, percentOf } from '../../lib/timeline';
import type { BoardCourt } from '../../lib/types';
import { useDisplayLanguage, useFormatters } from '../../lib/useFormatters';

export interface PickerValue {
  courtId: string | null;
  date: string | null;
  startsAt: string | null;
}

/** La prenotazione di adesso (nello spostamento): segnata «ADESSO» e non conta come occupata. */
export interface CurrentBooking {
  courtId: string;
  date: string;
  startsAt: string;
  endsAt: string;
}

interface StartPickerProps {
  courts: BoardCourt[];
  dates: string[];
  hours: { open: string; close: string };
  now: number;
  value: PickerValue;
  onChange: (value: PickerValue) => void;
  current?: CurrentBooking | undefined;
  /** `columns`: tre riquadri affiancati («Prenota»); `rows`: righe compatte (finestre di spostamento). */
  layout: 'columns' | 'rows';
  /** Si aggiunge in fondo all'ultimo passo (riepilogo e pulsante). */
  footer?: ReactNode;
}

/** Gli inizi liberi di un campo in un giorno, ogni 15 minuti, ignorando la prenotazione che si sta spostando. */
export function freeStarts(court: BoardCourt, date: string, hours: { open: string; close: string }, now: number, current?: CurrentBooking): string[] {
  const day = court.days.find((d) => d.date === date);
  if (!day) return [];
  const busy = day.busy
    .filter((b) => !(current && current.courtId === court.courtId && b.startsAt === current.startsAt))
    .map((b) => [new Date(b.startsAt).getTime(), new Date(b.endsAt).getTime()] as const);
  return startsForDay(date, court.slotMinutes, { open: hours.open.slice(0, 5), close: hours.close.slice(0, 5) })
    .filter((s) => s.startsAt.getTime() > now)
    .filter((s) => !busy.some(([a, b]) => a < s.endsAt.getTime() && b > s.startsAt.getTime()))
    .map((s) => s.startsAt.toISOString());
}

function hourOf(instant: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE }).format(new Date(instant)));
}

const tile = 'relative rounded-[10px] border-2 text-left';
const idle = 'border-brand bg-white hover:bg-paper';
const currentStyle = 'border-dashed border-brand bg-paper';

function CurrentTag() {
  const { t } = useAreaTranslation();
  return (
    <span className="absolute -top-[21px] left-1/2 z-[1] -translate-x-1/2 whitespace-nowrap rounded-md bg-brand px-1.5 py-0.5 text-[11.5px] font-bold uppercase tracking-[.07em] text-cream after:absolute after:-bottom-[5px] after:left-1/2 after:-ml-[5px] after:border-x-[5px] after:border-t-[5px] after:border-x-transparent after:border-t-brand after:content-['']">
      {t('picker.current')}
    </span>
  );
}

function Step({ n, title, extra, layout, children }: { n: number; title: string; extra?: string | undefined; layout: 'columns' | 'rows'; children: ReactNode }) {
  const heading = (
    <h3 className="display flex items-center gap-2.5 text-[21px]">
      <i className="flex size-[30px] items-center justify-center rounded-full bg-brand font-sans text-lg not-italic text-cream">{n}</i>
      {title}
      {extra ? <em className="ml-auto font-sans text-[15px] font-normal normal-case not-italic text-moss">{extra}</em> : null}
    </h3>
  );
  if (layout === 'rows') {
    return (
      <section className="grid grid-cols-1 items-start gap-1 border-t border-line py-3 md:grid-cols-[150px_1fr] md:gap-3.5">
        <div className="md:pt-4">{heading}</div>
        <div>{children}</div>
      </section>
    );
  }
  return (
    <section className="flex min-w-0 flex-col gap-3.5 rounded-2xl border-2 border-line bg-paper px-[18px] py-4">
      {heading}
      {children}
    </section>
  );
}

/** I passi campo → giorno → orario d'inizio (bozze «Prenota» e «Sposta»): ogni scelta in oro chiaro. */
export function StartPicker({ courts, dates, hours, now, value, onChange, current, layout, footer }: StartPickerProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const lng = useDisplayLanguage();
  const weekday = new Intl.DateTimeFormat(lng, { weekday: 'short', timeZone: TIME_ZONE });
  const dayNumber = new Intl.DateTimeFormat(lng, { day: 'numeric', timeZone: TIME_ZONE });
  const court = courts.find((c) => c.courtId === value.courtId);
  const starts = court && value.date ? freeStarts(court, value.date, hours, now, current) : [];
  const groups = [
    { key: 'morning', items: starts.filter((s) => hourOf(s) < 12) },
    { key: 'afternoon', items: starts.filter((s) => hourOf(s) >= 12 && hourOf(s) < 18) },
    { key: 'evening', items: starts.filter((s) => hourOf(s) >= 18) },
  ].filter((g) => g.items.length > 0);
  const rows = layout === 'rows';

  const courtList = (
    <div role="radiogroup" aria-label={t('picker.court')} className={rows ? 'mt-3.5 grid grid-cols-2 gap-x-2 gap-y-6 sm:grid-cols-3 md:grid-cols-5 md:gap-2' : 'flex flex-col gap-2'}>
      {courts.map((c) => {
        const on = c.courtId === value.courtId;
        const isCurrent = current?.courtId === c.courtId;
        return (
          <button
            key={c.courtId}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => { onChange({ courtId: c.courtId, date: value.date, startsAt: null }); }}
            className={`${tile} ${rows ? 'px-3 py-1.5' : 'px-3.5 py-2'} ${on ? 'chosen' : isCurrent ? currentStyle : idle}`}
          >
            {isCurrent ? <CurrentTag /> : null}
            <b className={`display block ${rows ? 'text-[19px]' : 'text-[22px]'}`}>{c.name}</b>
            <small className="text-sm">{t('board.courtLine', { duration: format.minutes(c.slotMinutes), price: format.priceShort(c.priceCents) })}</small>
          </button>
        );
      })}
    </div>
  );

  const frameOf = (date: string) => dayFrame(date, hours);
  const dayList = (
    <div role="radiogroup" aria-label={t('picker.day')} className={rows ? 'mt-3.5 grid grid-cols-5 gap-x-1.5 gap-y-6 md:grid-cols-[repeat(15,minmax(0,1fr))] md:gap-1.5' : 'grid grid-cols-4 gap-2'}>
      {dates.map((date, index) => {
        const on = date === value.date;
        const isCurrent = current?.date === date;
        const courtDay = court?.days.find((d) => d.date === date);
        const full = court ? freeStarts(court, date, hours, now, current).length === 0 : false;
        const frame = frameOf(date);
        const noon = new Date(`${date}T12:00:00Z`);
        return (
          <button
            key={date}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${format.dayOfDate(date)}${full ? ` (${t('picker.full')})` : ''}`}
            onClick={() => { onChange({ courtId: value.courtId, date, startsAt: null }); }}
            className={`${tile} px-2 pb-1.5 pt-1 ${rows ? 'text-center' : ''} ${on ? 'chosen' : isCurrent ? currentStyle : idle} ${full && !on ? 'opacity-45' : ''}`}
          >
            {isCurrent ? <CurrentTag /> : null}
            <b className="font-display text-xl font-extrabold">{dayNumber.format(noon)}</b>
            <span className={`text-[13px] ${rows ? 'block' : 'ml-1'}`}>{full ? t('picker.full') : index === 0 ? t('board.today') : weekday.format(noon)}</span>
            <span aria-hidden="true" className="relative mt-1.5 block h-2 overflow-hidden rounded-sm bg-sage/55">
              {(courtDay?.busy ?? []).map((b) => (
                <i
                  key={b.startsAt}
                  className="absolute inset-y-0 bg-brand"
                  style={{ left: `${percentOf(b.startsAt, frame)}%`, width: `${percentOf(b.endsAt, frame) - percentOf(b.startsAt, frame)}%` }}
                />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );

  const timeList = !court ? (
    <p className="text-moss">{t('picker.chooseCourt')}</p>
  ) : starts.length === 0 ? (
    <p className="font-bold">{t('picker.noTimes')}</p>
  ) : (
    <div role="radiogroup" aria-label={t('picker.time')} className="flex flex-col gap-1">
      {groups.map((group) => (
        <div key={group.key}>
          <div className="kicker my-1.5">{t(`picker.${group.key}`)}</div>
          <div className={`grid gap-1.5 ${rows ? 'grid-cols-4 sm:grid-cols-6 md:grid-cols-11' : 'grid-cols-4 sm:grid-cols-8'}`}>
            {group.items.map((s) => {
              const on = s === value.startsAt;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => { onChange({ ...value, startsAt: s }); }}
                  className={`rounded-lg border-2 py-1.5 text-center font-display text-[17px] font-bold ${on ? 'chosen' : 'border-brand bg-white hover:bg-paper'}`}
                >
                  {format.time(s)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const timeExtra = court && value.date ? `${court.name} · ${format.dayOfDate(value.date)}` : undefined;
  if (rows) {
    return (
      <div>
        <Step n={1} title={t('picker.court')} layout="rows">{courtList}</Step>
        <Step n={2} title={t('picker.day')} layout="rows">{dayList}</Step>
        <Step n={3} title={t('picker.timeShort')} layout="rows">{timeList}</Step>
        {footer}
      </div>
    );
  }
  return (
    <div className="grid items-start gap-[22px] xl:grid-cols-[290px_410px_1fr]">
      <Step n={1} title={t('picker.court')} layout="columns">{courtList}</Step>
      <Step n={2} title={t('picker.day')} extra={t('picker.next14')} layout="columns">
        {dayList}
        <p className="text-[13px] text-moss">{t('picker.stripHint')}</p>
      </Step>
      <Step n={3} title={t('picker.time')} extra={timeExtra} layout="columns">
        {timeList}
        {footer}
      </Step>
    </div>
  );
}
