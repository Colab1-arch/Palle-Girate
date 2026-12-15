import { isoDateSchema } from '@palle/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { TextField } from '../../components/fields';
import { romeDate } from '../../lib/format';
import { useAvailability } from '../../lib/queries';
import { useAgenda } from '../../lib/staffQueries';
import { isPayable, type AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';
import { BookingDetailDialog } from './BookingDetailDialog';
import { paidNotice, PayDialog, type PayTarget } from './PayDialog';

/** Giorno prima o dopo una data locale `YYYY-MM-DD`. */
function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

interface CourtColumn {
  courtId: string;
  name: string;
}

function whoOf(entry: AgendaEntry, fallback: string): string {
  return entry.customerName ?? entry.label ?? fallback;
}

function AgendaBooking({ entry, onPay, onDetail }: { entry: AgendaEntry; onPay: () => void; onDetail: () => void }) {
  const { t } = useStaffT();
  const format = useFormatters();
  const who = whoOf(entry, t('agenda.noName'));
  const label = `${who}, ${entry.courtName}, ${format.range(entry.startsAt, entry.endsAt)}`;
  return (
    <div className="flex flex-col gap-1 rounded-lg border-2 border-sage bg-white p-2">
      <p className="font-bold">
        {entry.customerId ? (
          <Link to={`/gestionale/clienti/${entry.customerId}`} className="underline">
            {who}
          </Link>
        ) : (
          who
        )}
      </p>
      <p>
        {format.range(entry.startsAt, entry.endsAt)} · {format.price(entry.priceCents)}
      </p>
      {entry.cardNumber ? <p>{t('agenda.card', { number: entry.cardNumber })}</p> : null}
      <BookingBadges state={entry.state} paymentState={entry.paymentState} priceCents={entry.priceCents} />
      <div className="flex flex-wrap gap-1">
        {isPayable(entry) ? (
          <Button aria-label={`${t('agenda.collect')}: ${label}`} onClick={onPay}>
            {t('agenda.collect')}
          </Button>
        ) : null}
        <Button variant="secondary" aria-label={`${t('agenda.detail')}: ${label}`} onClick={onDetail}>
          {t('agenda.detail')}
        </Button>
      </div>
    </div>
  );
}

/** Agenda del giorno: i campi in colonna, le fasce in riga. */
export function AgendaPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const [params, setParams] = useSearchParams();
  const today = romeDate(new Date().toISOString());
  const requested = params.get('giorno');
  const day = requested !== null && isoDateSchema.safeParse(requested).success ? requested : today;
  const agenda = useAgenda(day);
  const availability = useAvailability();
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [detail, setDetail] = useState<AgendaEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function chooseDay(date: string) {
    setNotice(null);
    setParams(date === today ? {} : { giorno: date }, { replace: true });
  }

  let grid;
  if (agenda.isPending) {
    grid = <Loading />;
  } else if (agenda.isError) {
    grid = <Alert>{errorText(agenda.error)}</Alert>;
  } else if (agenda.data.length === 0) {
    grid = <p>{t('agenda.empty')}</p>;
  } else {
    const entries = agenda.data;
    // Colonne: i campi della bacheca, più quelli che compaiono solo nell'agenda. Righe: le fasce del giorno e gli inizi delle prenotazioni.
    const boardCourts = availability.data?.courts ?? [];
    const courts: CourtColumn[] = boardCourts.map((c) => ({ courtId: c.courtId, name: c.name }));
    for (const entry of entries) {
      if (!courts.some((c) => c.courtId === entry.courtId)) courts.push({ courtId: entry.courtId, name: entry.courtName });
    }
    const gridStarts = boardCourts.flatMap((c) => c.days.find((d) => d.date === day)?.slots.map((s) => s.startsAt) ?? []);
    const rows = [...new Set([...gridStarts, ...entries.map((e) => e.startsAt)])].sort();

    grid = (
      <div className="overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-1">
          <caption className="sr-only">{t('agenda.caption', { day: format.dayOfDate(day) })}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-cream px-2 py-1 text-left">
                {t('agenda.time')}
              </th>
              {courts.map((court) => (
                <th key={court.courtId} scope="col" className="min-w-52 px-2 py-1 text-left">
                  {court.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row}>
                <th scope="row" className="sticky left-0 z-10 bg-cream px-2 py-1 text-left align-top">
                  {format.time(row)}
                </th>
                {courts.map((court) => {
                  const starting = entries.filter((e) => e.courtId === court.courtId && e.startsAt === row);
                  const covering = entries.find((e) => e.courtId === court.courtId && e.startsAt < row && e.endsAt > row);
                  return (
                    <td key={court.courtId} className="align-top">
                      <div className="flex flex-col gap-1">
                        {starting.map((entry) => (
                          <AgendaBooking
                            key={entry.bookingId}
                            entry={entry}
                            onPay={() => {
                              setNotice(null);
                              setPay({
                                bookingId: entry.bookingId,
                                summary: `${whoOf(entry, t('agenda.noName'))}, ${entry.courtName}, ${format.range(entry.startsAt, entry.endsAt)}`,
                                priceCents: entry.priceCents,
                              });
                            }}
                            onDetail={() => { setDetail(entry); }}
                          />
                        ))}
                        {starting.length === 0 && covering ? (
                          <p className="rounded-lg bg-closed-bg px-2 py-1 text-closed-fg">{t('agenda.busyUntil', { time: format.time(covering.endsAt) })}</p>
                        ) : null}
                      </div>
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

  return (
    <>
      <h2 className="text-2xl font-bold">{t('agenda.title')}</h2>
      <div className="flex flex-wrap items-end gap-2">
        <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, -1)); }}>
          {t('agenda.previousDay')}
        </Button>
        <TextField
          label={t('agenda.day')}
          type="date"
          value={day}
          onChange={(event) => {
            if (isoDateSchema.safeParse(event.target.value).success) chooseDay(event.target.value);
          }}
        />
        <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, 1)); }}>
          {t('agenda.nextDay')}
        </Button>
        <Button variant="secondary" disabled={day === today} onClick={() => { chooseDay(today); }}>
          {t('agenda.today')}
        </Button>
      </div>
      <p className="text-xl font-semibold">{format.dayOfDate(day)}</p>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {grid}
      {pay ? (
        <PayDialog
          target={pay}
          onClose={() => { setPay(null); }}
          onPaid={(cleared) => {
            setPay(null);
            setNotice(paidNotice(t, cleared));
          }}
        />
      ) : null}
      {detail ? <BookingDetailDialog bookingId={detail.bookingId} courtName={detail.courtName} onClose={() => { setDetail(null); }} /> : null}
    </>
  );
}
