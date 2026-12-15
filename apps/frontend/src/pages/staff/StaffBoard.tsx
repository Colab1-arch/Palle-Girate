import { dayFrame, percentOf } from '../../lib/timeline';
import type { AgendaEntry } from '../../lib/staffTypes';
import type { BoardCourt } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { plateStatus, PLATE_TONE, shortName, TAG_TONE, type PlateStatus } from './staffStatus';

interface StaffBoardProps {
  courts: Array<Pick<BoardCourt, 'courtId' | 'name' | 'slotMinutes' | 'priceCents'> & { days?: BoardCourt['days'] }>;
  entries: AgendaEntry[];
  date: string;
  now: number;
  hours: { open: string; close: string };
  onOpen: (entry: AgendaEntry) => void;
}

const COLUMNS = 'grid grid-cols-[140px_1fr] gap-x-2.5';
const HOUR_LINES =
  'repeating-linear-gradient(90deg, rgba(251,241,214,.42) 0 2px, transparent 2px calc(100% / var(--hours))), repeating-linear-gradient(90deg, rgba(251,241,214,.12) 0 1px, transparent 1px calc(100% / var(--hours) / 4))';

const TAG_KEY: Record<PlateStatus, string> = { paid: 'status.paid', waived: 'status.waived', due: 'status.due', noShow: 'status.noShow', unpaid: 'status.unpaid', event: 'status.event' };

/**
 * Il tabellone del gabbiotto (bozza `tabellone-gabbiotto.html`): come la bacheca dei soci, ma ogni targhetta ha il nome,
 * l'orario e lo stato in parole; un clic apre il dettaglio della prenotazione.
 */
export function StaffBoard({ courts, entries, date, now, hours, onOpen }: StaffBoardProps) {
  const { t } = useStaffT();
  const format = useFormatters();
  const frame = dayFrame(date, hours);
  const hourCount = Math.round((frame.close - frame.open) / 3_600_000);
  const firstHour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Rome' }).format(new Date(frame.open)));
  const nowInside = now > frame.open && now < frame.close;
  return (
    <section
      aria-label={t('boardPage.title')}
      className="rounded-2xl bg-brand px-5 pb-7 pt-3 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]"
      style={{ ['--hours' as string]: String(hourCount) }}
    >
      <ul className="mb-1.5 flex flex-wrap justify-end gap-x-[18px] text-sm">
        {(['paid', 'due', 'noShow', 'event'] as const).map((key) => (
          <li key={key} className="flex items-center gap-1.5">
            <i aria-hidden="true" className={`inline-block h-4 w-[26px] rounded ${PLATE_TONE[key]}`} />
            {t(`boardPage.legend.${key}`)}
          </li>
        ))}
      </ul>
      <div className={COLUMNS} aria-hidden="true">
        <i />
        <div className="relative h-6">
          {Array.from({ length: hourCount + 1 }, (_, i) => (
            <span key={i} className="absolute -translate-x-1/2 font-display text-lg font-bold first:translate-x-0 last:-translate-x-full" style={{ left: `${(i / hourCount) * 100}%` }}>
              {firstHour + i}
            </span>
          ))}
        </div>
      </div>
      {courts.map((court) => {
        const closures = court.days?.find((d) => d.date === date)?.busy.filter((b) => b.status === 'closed') ?? [];
        const courtEntries = entries.filter((e) => e.courtId === court.courtId && e.state === 'active');
        return (
          <div key={court.courtId} className={`${COLUMNS} mt-3 h-[88px]`}>
            <div className="flex flex-col justify-center">
              <b className="display text-[21px]">{court.name}</b>
              <small className="text-[13px] opacity-80">{format.minutes(court.slotMinutes)} · {format.priceShort(court.priceCents)}</small>
            </div>
            <div className="relative rounded-md bg-board" style={{ backgroundImage: HOUR_LINES }}>
              {nowInside ? <div className="absolute inset-y-0 left-0 rounded-l-md bg-black/20" style={{ width: `${percentOf(now, frame)}%` }} /> : null}
              {closures.map((c) => (
                <div key={c.startsAt} className="absolute bottom-2.5 top-3 rounded-md bg-closed-bg px-1.5 pt-2 font-display text-sm font-bold text-closed-fg" style={{ left: `${percentOf(c.startsAt, frame)}%`, width: `${percentOf(c.endsAt, frame) - percentOf(c.startsAt, frame)}%` }}>
                  {t('status.closed')}
                </div>
              ))}
              {courtEntries.map((entry) => {
                const status = plateStatus(entry, now);
                const ended = new Date(entry.endsAt).getTime() <= now;
                const left = percentOf(entry.startsAt, frame);
                const width = percentOf(entry.endsAt, frame) - left;
                const narrow = width < 9;
                const tag = entry.originalEndsAt ? t('status.released') : status === 'paid' && !ended && new Date(entry.startsAt).getTime() <= now ? t('status.inField') : t(narrow && status === 'noShow' ? 'status.noShowShort' : TAG_KEY[status]);
                return (
                  <button
                    key={entry.bookingId}
                    type="button"
                    onClick={() => { onOpen(entry); }}
                    aria-label={`${t('agenda.detail')}: ${entry.customerName ?? entry.label ?? ''}, ${entry.courtName}, ${format.range(entry.startsAt, entry.endsAt)} (${tag})`}
                    className={`pinned absolute bottom-2.5 top-3 z-[2] overflow-visible whitespace-nowrap rounded-md px-1.5 pb-1 pt-2 text-left font-display text-[14.5px] font-bold leading-[1.12] hover:brightness-95 ${PLATE_TONE[status]} ${ended ? 'opacity-55' : ''}`}
                    style={{ left: `${left}%`, width: `calc(${width}% - 2px)` }}
                  >
                    <span className="block overflow-hidden text-ellipsis">{shortName(entry)}</span>
                    <small className="block text-[12.5px] font-semibold opacity-85">{format.range(entry.startsAt, entry.endsAt)}</small>
                    <i className={`mt-0.5 inline-block rounded px-1 py-0.5 font-sans text-[11.5px] font-bold not-italic ${TAG_TONE[status]}`}>{tag}</i>
                  </button>
                );
              })}
              {nowInside ? <div className="pointer-events-none absolute -inset-y-1.5 z-[3] w-[3px] bg-gold" style={{ left: `${percentOf(now, frame)}%` }} /> : null}
            </div>
          </div>
        );
      })}
      {entries.length === 0 ? <p className="mt-3 text-center font-bold">{t('agenda.empty')}</p> : null}
      {nowInside ? (
        <div className={COLUMNS}>
          <i />
          <div className="relative h-5">
            <span className="absolute top-1 -translate-x-1/2 rounded-[5px] bg-gold px-1.5 py-0.5 font-display text-sm font-bold text-gold-ink" style={{ left: `${percentOf(now, frame)}%` }}>
              {format.time(new Date(now).toISOString())}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
