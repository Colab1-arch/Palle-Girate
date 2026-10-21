import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { blockPosition, hourTicks, nowPosition } from '../../lib/agenda';
import type { Formatters } from '../../lib/format';
import { isPayable, type AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { BookingBadges } from './BookingBadges';

/** Altezza di un'ora nel calendario, in pixel: un'ora e un'ora e mezza restano proporzionate. */
const HOUR_PX = 64;

export interface CalendarCourt {
  courtId: string;
  name: string;
  /** Durata della fascia del campo; null per i campi che compaiono solo nell'agenda. */
  slotMinutes: number | null;
}

/** «Chi, campo, orario»: è il testo delle azioni per gli screen reader e il riepilogo della conferma d'incasso. */
export function bookingLabel(entry: AgendaEntry, noName: string, format: Formatters): string {
  return `${entry.customerName ?? noName}, ${entry.courtName}, ${format.range(entry.startsAt, entry.endsAt)}`;
}

interface CardProps {
  entry: AgendaEntry;
  onPay: (entry: AgendaEntry) => void;
  onDetail: (entry: AgendaEntry) => void;
}

/**
 * Ciò che a riposo il blocco non mostra: compare al passaggio, col focus della tastiera o dopo un tocco.
 * Trasparente non basta: sullo schermo touch un tocco sul blocco premerebbe un pulsante invisibile. A riposo quindi
 * non riceve i tocchi (che arrivano al blocco e lo aprono) e li riprende alle stesse condizioni in cui si vede;
 * il focus della tastiera non dipende da `pointer-events`.
 */
const REVEAL =
  'pointer-events-none opacity-0 transition-opacity duration-150 ease-soft group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-data-open:pointer-events-auto group-data-open:opacity-100';

/**
 * Scheda di una prenotazione: nel calendario (`block`) è alta quanto dura e si allarga al passaggio, col focus o dopo un tocco;
 * nell'elenco delle tardive (`row`) è una riga con il campo scritto e le azioni sempre visibili.
 * Nel blocco righe e spazi sono stretti apposta: in un'ora (64 px) stanno per intero nome e stato, in un'ora e mezza anche l'orario.
 */
export function AgendaCard({ entry, onPay, onDetail, variant }: CardProps & { variant: 'block' | 'row' }) {
  const { t } = useStaffT();
  const format = useFormatters();
  const label = bookingLabel(entry, t('agenda.noName'), format);
  const block = variant === 'block';
  const frame = block
    ? 'absolute inset-x-0 top-px flex max-h-[calc(100%-2px)] min-h-[calc(100%-2px)] cursor-pointer flex-col gap-0.5 overflow-hidden px-2.5 py-0.5 leading-tight group-hover:max-h-none group-hover:shadow-lift group-focus-within:max-h-none group-focus-within:shadow-lift group-data-open:max-h-none group-data-open:shadow-lift'
    : 'flex flex-col gap-1 p-3';
  return (
    <div className={`${frame} rounded-xl bg-surface shadow-card ring-1 ring-line/10 transition-shadow duration-150 ease-soft`}>
      <div className={`flex flex-wrap items-center gap-x-2 ${block ? 'gap-y-0.5' : 'gap-y-1'}`}>
        {/* Nel blocco a riposo anche il nome sta su una riga, con i puntini: un nome lungo non spinge fuori lo stato. */}
        <Link
          to={`/gestionale/clienti/${entry.customerId}`}
          className={
            block
              ? 'max-w-full truncate font-bold underline group-hover:whitespace-normal group-focus-within:whitespace-normal group-data-open:whitespace-normal'
              : 'font-bold underline'
          }
        >
          {entry.customerName ?? t('agenda.noName')}
        </Link>
        <BookingBadges state={entry.state} paymentState={entry.paymentState} />
      </div>
      {/* Nel blocco a riposo l'orario resta su una riga (con i puntini se non ci sta) e non si schiaccia; allargato va a capo. */}
      <p
        className={
          block
            ? 'shrink-0 truncate group-hover:whitespace-normal group-focus-within:whitespace-normal group-data-open:whitespace-normal'
            : undefined
        }
      >
        {block ? null : `${entry.courtName} · `}
        {format.range(entry.startsAt, entry.endsAt)} · {format.price(entry.priceCents)}
      </p>
      {/* Il campo è già il titolo della colonna: qui serve a chi usa uno screen reader e alle prove end-to-end. */}
      {block ? <span className="sr-only">{entry.courtName}</span> : null}
      {entry.cardNumber ? <p className={block ? REVEAL : undefined}>{t('agenda.card', { number: entry.cardNumber })}</p> : null}
      {/* A riposo le azioni del blocco sono trasparenti ma restano nel DOM: Tab le raggiunge e il focus le mostra. */}
      <div className={block ? `flex flex-wrap gap-1 pt-1 pb-1.5 ${REVEAL}` : 'flex flex-wrap gap-1'}>
        {isPayable(entry) ? (
          <Button aria-label={`${t('agenda.collect')}: ${label}`} onClick={() => { onPay(entry); }}>
            {t('agenda.collect')}
          </Button>
        ) : null}
        <Button variant="secondary" aria-label={`${t('agenda.detail')}: ${label}`} onClick={() => { onDetail(entry); }}>
          {t('agenda.detail')}
        </Button>
      </div>
    </div>
  );
}

function AgendaBlock({ entry, open, close, onPay, onDetail }: CardProps & { open: Date; close: Date }) {
  const [opened, setOpened] = useState(false);
  const { topPct, heightPct } = blockPosition(entry, open, close);
  return (
    <li
      data-open={opened ? '' : undefined}
      className="group absolute inset-x-1 hover:z-20 focus-within:z-20 data-open:z-20"
      style={{ top: `${topPct}%`, height: `${heightPct}%` }}
      onClick={(event) => {
        // Un tocco sul blocco, fuori dal nome e dai pulsanti, mostra o nasconde le azioni: serve dove non c'è il passaggio del mouse.
        if (event.target instanceof Element && event.target.closest('a, button')) return;
        setOpened((value) => !value);
      }}
    >
      <AgendaCard entry={entry} onPay={onPay} onDetail={onDetail} variant="block" />
    </li>
  );
}

/** Ora attuale, aggiornata ogni minuto finché serve; il timer si ferma allo smontaggio. */
function useNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  // Tornando a oggi l'ora salvata può essere vecchia (il timer era fermo): si riparte da adesso, già in questo disegno.
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setNow(new Date());
  }
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => { setNow(new Date()); }, 60_000);
    return () => { clearInterval(timer); };
  }, [active]);
  return now;
}

interface AgendaCalendarProps {
  courts: readonly CalendarCourt[];
  /** Solo le prenotazioni da mettere nel calendario (le tardive stanno in un elenco a parte). */
  entries: readonly AgendaEntry[];
  open: Date;
  close: Date;
  /** La linea dell'ora attuale c'è solo guardando il giorno di oggi. */
  isToday: boolean;
  onPay: (entry: AgendaEntry) => void;
  onDetail: (entry: AgendaEntry) => void;
}

/** Calendario del giorno: l'asse delle ore a sinistra e una colonna per campo, con le prenotazioni alte quanto durano. */
export function AgendaCalendar({ courts, entries, open, close, isToday, onPay, onDetail }: AgendaCalendarProps) {
  const { t } = useStaffT();
  const format = useFormatters();
  const id = useId();
  const now = useNow(isToday);
  const span = close.getTime() - open.getTime();
  const pctOf = (instant: Date) => ((instant.getTime() - open.getTime()) / span) * 100;
  const ticks = hourTicks(open, close).map((tick) => ({ key: tick.toISOString(), label: format.time(tick.toISOString()), pct: pctOf(tick) }));
  const nowPct = isToday ? nowPosition(now, open, close) : null;
  // Altezza della giornata in pixel: passa dalla prop style (CSSOM), ammessa dalla CSP a differenza dei tag <style>.
  const dayHeight = { height: `${(span / 3_600_000) * HOUR_PX}px` };

  return (
    <div className="overflow-x-auto rounded-2xl bg-surface shadow-card ring-1 ring-line/10">
      <div className="flex min-w-max gap-2 px-3 pt-3 pb-6">
        {/* Asse delle ore: resta fermo a sinistra quando le colonne scorrono in orizzontale. Gli orari sono già scritti nei blocchi. */}
        <div aria-hidden="true" className="sticky left-0 z-30 w-16 shrink-0 bg-surface">
          <div className="h-16" />
          <div className="relative" style={dayHeight}>
            {ticks.map((tick) => (
              <span key={tick.key} className="absolute right-2 -translate-y-1/2 font-medium tabular-nums text-brand/75" style={{ top: `${tick.pct}%` }}>
                {tick.label}
              </span>
            ))}
            {nowPct === null ? null : (
              <span data-now-line aria-hidden="true" className="absolute -right-1.5 size-3 -translate-y-1/2 rounded-full bg-busy-fg" style={{ top: `${nowPct}%` }} />
            )}
          </div>
        </div>
        {courts.map((court) => {
          const titleId = `${id}-${court.courtId}`;
          const own = entries.filter((entry) => entry.courtId === court.courtId);
          return (
            <section key={court.courtId} aria-labelledby={titleId} className="min-w-40 flex-1">
              <h3 className="flex h-16 flex-col justify-center px-1 leading-tight">
                <span id={titleId} className="truncate font-bold">
                  {court.name}
                </span>{' '}
                {court.slotMinutes === null ? null : <span className="font-medium text-brand/75">{format.duration(court.slotMinutes)}</span>}
              </h3>
              <div className="relative rounded-xl bg-canvas" style={dayHeight}>
                {ticks.map((tick) => (
                  <div key={tick.key} aria-hidden="true" className="absolute inset-x-0 border-t border-line/10" style={{ top: `${tick.pct}%` }} />
                ))}
                <ul aria-label={t('agenda.courtBookings', { court: court.name })} className="absolute inset-0">
                  {own.map((entry) => (
                    <AgendaBlock key={entry.bookingId} entry={entry} open={open} close={close} onPay={onPay} onDetail={onDetail} />
                  ))}
                </ul>
                {nowPct === null ? null : (
                  <div data-now-line aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 bg-busy-fg" style={{ top: `${nowPct}%` }} />
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
