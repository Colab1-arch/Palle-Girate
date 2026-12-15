import { isoDateSchema } from '@palle/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { romeDate } from '../../lib/format';
import { useAvailability, usePublicInfo } from '../../lib/queries';
import { useAgenda } from '../../lib/staffQueries';
import type { AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingDetailDialog } from './BookingDetailDialog';
import { StaffBoard } from './StaffBoard';
import { useServerNow } from '../../lib/useServerNow';
import { PageTitle } from '../../components/PageTitle';

const DEFAULT_HOURS = { open: '08:00', close: '23:00' };

/** Giorno prima o dopo una data locale `YYYY-MM-DD`. */
function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * «Tabellone» (punto 6, bozza `tabellone-gabbiotto.html`): la giornata intera, con le targhette diverse per stato.
 * Risolve i «riquadri tutti uguali» dell'agenda di prima.
 */
export function AgendaPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const [params, setParams] = useSearchParams();
  const availability = useAvailability();
  const info = usePublicInfo();
  const now = useServerNow();
  const today = romeDate(new Date(now).toISOString());
  const requested = params.get('giorno');
  const day = requested !== null && isoDateSchema.safeParse(requested).success ? requested : today;
  const agenda = useAgenda(day);
  const [detail, setDetail] = useState<AgendaEntry | null>(null);

  function chooseDay(date: string) {
    setParams(date === today ? {} : { giorno: date }, { replace: true });
  }

  // Le corsie: i campi della struttura (con le chiusure del giorno se il server le ha), più quelli che compaiono solo qui.
  const boardCourts = availability.data?.courts ?? [];
  const infoCourts = info.data?.courts ?? [];
  const courts = (infoCourts.length > 0 ? infoCourts : boardCourts).map((c) => ({ ...c, days: boardCourts.find((b) => b.courtId === c.courtId)?.days }));
  for (const entry of agenda.data ?? []) {
    if (!courts.some((c) => c.courtId === entry.courtId)) courts.push({ courtId: entry.courtId, name: entry.courtName, slotMinutes: 60, priceCents: 0, days: undefined, sport: '', active: true });
  }

  let body;
  if (agenda.isPending || availability.isPending) body = <Loading />;
  else if (agenda.isError) body = <Alert>{errorText(agenda.error)}</Alert>;
  else {
    body = (
      <StaffBoard courts={courts} entries={agenda.data} date={day} now={now} hours={info.data?.hours ?? DEFAULT_HOURS} onOpen={setDetail} />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5">
        <div className="mr-auto">
          <PageTitle size="md" title={t('boardPage.title')} aside={day === today ? t('boardPage.today', { day: format.dayOfDate(day) }) : format.dayOfDate(day)} />
        </div>
        <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, -1)); }}>
          {t('boardPage.previous')}
        </Button>
        <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, 1)); }}>
          {t('boardPage.next')}
        </Button>
        <label className="sr-only" htmlFor="tabellone-giorno">{t('boardPage.pickDay')}</label>
        <input
          id="tabellone-giorno"
          type="date"
          value={day}
          onChange={(event) => { if (isoDateSchema.safeParse(event.target.value).success) chooseDay(event.target.value); }}
          className="min-h-11 rounded-[10px] border-2 border-brand bg-paper px-3 font-bold"
        />
        <Link to="/gestionale/cerca" className={buttonClasses()}>
          {t('today.bookFor')}
        </Link>
      </div>
      {body}
      {detail ? <BookingDetailDialog bookingId={detail.bookingId} courtName={detail.courtName} who={detail.customerName ?? detail.label ?? undefined} onClose={() => { setDetail(null); }} /> : null}
    </>
  );
}
