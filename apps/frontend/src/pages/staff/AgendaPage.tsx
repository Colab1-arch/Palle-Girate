import { isoDateSchema } from '@palle/shared';
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { TextField } from '../../components/fields';
import { daySummary, dayWindow, splitEntries } from '../../lib/agenda';
import { romeDate } from '../../lib/format';
import { useAvailability, usePublicInfo } from '../../lib/queries';
import { useAgenda } from '../../lib/staffQueries';
import type { AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { AgendaCalendar, AgendaCard, bookingLabel, type CalendarCourt } from './AgendaCalendar';
import { BookingDetailDialog } from './BookingDetailDialog';
import { paidNotice, PayDialog, type PayTarget } from './PayDialog';

/** Giorno prima o dopo una data locale `YYYY-MM-DD`. */
function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Agenda del giorno: testata con i numeri del giorno, calendario dei campi e, sotto, le cancellazioni tardive. */
export function AgendaPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const lateTitleId = useId();
  const [params, setParams] = useSearchParams();
  const today = romeDate(new Date().toISOString());
  const requested = params.get('giorno');
  const day = requested !== null && isoDateSchema.safeParse(requested).success ? requested : today;
  const agenda = useAgenda(day);
  const availability = useAvailability();
  const info = usePublicInfo();
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [detail, setDetail] = useState<AgendaEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function chooseDay(date: string) {
    setNotice(null);
    setParams(date === today ? {} : { giorno: date }, { replace: true });
  }

  function onPay(entry: AgendaEntry) {
    setNotice(null);
    setPay({ bookingId: entry.bookingId, summary: bookingLabel(entry, t('agenda.noName'), format), priceCents: entry.priceCents });
  }

  function onDetail(entry: AgendaEntry) {
    setDetail(entry);
  }

  let body;
  if (agenda.isPending) {
    body = <Loading />;
  } else if (agenda.isError) {
    body = <Alert>{errorText(agenda.error)}</Alert>;
  } else {
    const { calendar, lateCancelled } = splitEntries(agenda.data);
    const summary = daySummary(agenda.data);
    // Colonne: i campi della bacheca, più quelli che compaiono solo nell'agenda.
    const courts: CalendarCourt[] = (availability.data?.courts ?? []).map((c) => ({ courtId: c.courtId, name: c.name, slotMinutes: c.slotMinutes }));
    for (const entry of calendar) {
      if (!courts.some((c) => c.courtId === entry.courtId)) {
        const known = info.data?.courts.find((c) => c.courtId === entry.courtId);
        courts.push({ courtId: entry.courtId, name: entry.courtName, slotMinutes: known?.slotMinutes ?? null });
      }
    }

    let calendarView;
    if (calendar.length === 0) {
      calendarView = <p>{t('agenda.empty')}</p>;
    } else if (info.isPending) {
      calendarView = <Loading />;
    } else {
      // Senza le informazioni pubbliche (errore) la giornata si ricava dalle sole prenotazioni.
      const { open, close } = dayWindow(day, info.data?.hours ?? null, calendar);
      calendarView = (
        <AgendaCalendar courts={courts} entries={calendar} open={open} close={close} isToday={day === today} onPay={onPay} onDetail={onDetail} />
      );
    }

    body = (
      <>
        <dl className="flex flex-wrap gap-2 md:max-w-2xl">
          {[
            { key: 'bookings', label: t('agenda.summaryBookings'), value: String(summary.bookings) },
            { key: 'toCollect', label: t('agenda.summaryToCollect'), value: format.price(summary.toCollectCents) },
            { key: 'unpaid', label: t('agenda.summaryUnpaid'), value: String(summary.unpaid) },
          ].map((item) => (
            <div key={item.key} className="flex min-w-36 flex-1 flex-col rounded-2xl bg-surface px-4 py-3 shadow-card ring-1 ring-line/10">
              <dt className="font-medium text-brand/75">{item.label}</dt>
              <dd className="text-2xl font-bold tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
        {calendarView}
        {lateCancelled.length > 0 ? (
          <section aria-labelledby={lateTitleId} className="flex flex-col gap-2">
            <h3 id={lateTitleId} className="text-xl font-bold">
              {t('agenda.lateTitle')}
            </h3>
            <ul aria-label={t('agenda.lateTitle')} className="flex flex-col gap-2">
              {lateCancelled.map((entry) => (
                <li key={entry.bookingId}>
                  <AgendaCard entry={entry} onPay={onPay} onDetail={onDetail} variant="row" />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-semibold text-brand/75">{t('agenda.title')}</p>
          <h2 className="text-3xl font-bold tracking-tight first-letter:uppercase">{format.dayOfDate(day)}</h2>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, -1)); }}>
            {t('agenda.previousDay')}
          </Button>
          <Button variant="secondary" disabled={day === today} onClick={() => { chooseDay(today); }}>
            {t('agenda.today')}
          </Button>
          <Button variant="secondary" onClick={() => { chooseDay(shiftDay(day, 1)); }}>
            {t('agenda.nextDay')}
          </Button>
          <TextField
            label={t('agenda.day')}
            type="date"
            value={day}
            onChange={(event) => {
              if (isoDateSchema.safeParse(event.target.value).success) chooseDay(event.target.value);
            }}
          />
        </div>
      </header>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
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
