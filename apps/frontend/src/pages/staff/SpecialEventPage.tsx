import { localDateTime, proportionalPriceCents, specialBookingRequestSchema, type OpeningHours } from '@palle/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useFeature } from '../../features/FeaturesContext';
import { api } from '../../lib/api';
import { romeDate } from '../../lib/format';
import { parseEuroToCents } from '../../lib/money';
import { useActiveCourts, useRefreshStaff } from '../../lib/staffQueries';
import { customerLabel, type CustomerSearchHit } from '../../lib/staffTypes';
import { dayFrame, percentOf } from '../../lib/timeline';
import type { BoardCourt } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useServerNow } from '../../lib/useServerNow';
import { useStaffT } from '../../lib/useStaffT';
import { CustomerPicker } from './CustomerPicker';
import { PageTitle } from '../../components/PageTitle';

const QUARTER = 15 * 60_000;

/** Il prossimo quarto d'ora dopo adesso (oggi) o l'apertura (gli altri giorni), come inizio proposto. */
function defaultStart(day: string, hours: OpeningHours, now: number): number {
  const open = localDateTime(day, hours.open.slice(0, 5)).getTime();
  const close = localDateTime(day, hours.close.slice(0, 5)).getTime();
  const next = Math.max(open, Math.ceil(now / QUARTER) * QUARTER);
  // A giornata quasi finita (o un giorno già passato) si propone l'apertura: il server rifiuta comunque il passato.
  return next + QUARTER <= close ? next : open;
}

interface FormProps {
  courts: readonly BoardCourt[];
  hours: OpeningHours;
  now: number;
  onBooked: (text: string) => void;
}

/**
 * Prenotazione per un evento (E7 con M1, bozze `etichetta.html` ed `etichetta-cliente.html`): un solo campo, inizio e
 * fine a qualsiasi quarto d'ora, prezzo proposto in proporzione alla tariffa e modificabile con una nota.
 */
function EventForm({ courts, hours, now, onBooked }: FormProps) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const refresh = useRefreshStaff();
  const ids = { name: useId(), price: useId(), note: useId(), other: useId() };
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const customerAllowed = useFeature('customer_special');
  const [chosenOwner, setOwner] = useState<'label' | 'customer'>('label');
  // Senza la funzione «cliente» l'evento si intesta sempre a un nome (spec §5).
  const owner = customerAllowed ? chosenOwner : 'label';
  const [customer, setCustomer] = useState<CustomerSearchHit | null>(null);
  const [label, setLabel] = useState('');
  const [day, setDay] = useState(dates[0] ?? romeDate(new Date(now).toISOString()));
  const [courtId, setCourtId] = useState(courts[0]?.courtId ?? '');
  const court = courts.find((c) => c.courtId === courtId);
  const [range, setRange] = useState<{ day: string; start: number; end: number } | null>(null);
  const [priceText, setPriceText] = useState<string | null>(null);
  const [priceNote, setPriceNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const frame = dayFrame(day, hours);
  const baseStart = defaultStart(day, hours, now);
  const start = range?.day === day ? range.start : baseStart;
  const end = range?.day === day ? range.end : Math.min(baseStart + (court?.slotMinutes ?? 60) * 60_000, frame.close);
  const minutes = Math.round((end - start) / 60_000);
  const proposed = court ? proportionalPriceCents(court.priceCents, court.slotMinutes, minutes) : 0;
  const shownPrice = priceText ?? (proposed / 100).toFixed(2).replace('.', ',');
  const priceCents = parseEuroToCents(shownPrice);
  const priceChanged = priceCents !== null && priceCents !== proposed;
  const name = owner === 'customer' ? (customer ? customerLabel(customer) : '') : label.trim();
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();

  const book = useMutation({
    mutationFn: () => {
      const payload = specialBookingRequestSchema.parse({
        courtId,
        startsAt: startIso,
        endsAt: endIso,
        ...(owner === 'customer' && customer ? { customerId: customer.customerId, ...(label.trim() ? { label } : {}) } : { label }),
        ...(priceChanged ? { priceCents, priceNote } : {}),
      });
      return api.post('/api/staff/bookings/special', { ...payload, startsAt: startIso, endsAt: endIso });
    },
    onSuccess: () => {
      void refresh();
      onBooked(t('event.done', { court: court?.name ?? '', day: format.dayOfDate(day), time: format.range(startIso, endIso) }));
    },
  });

  function move(which: 'start' | 'end', delta: number) {
    book.reset();
    setPriceText(null);
    let s = start;
    let e = end;
    if (which === 'start') s = Math.min(Math.max(frame.open, s + delta), e - QUARTER);
    else e = Math.max(Math.min(frame.close, e + delta), s + QUARTER);
    setRange({ day, start: s, end: e });
  }

  function submit() {
    setProblem(null);
    if (owner === 'label' && label.trim() === '') {
      setProblem(t('event.missingName'));
      return;
    }
    if (owner === 'customer' && !customer) {
      setProblem(t('event.missingCustomer'));
      return;
    }
    if (priceCents === null) {
      setProblem(t('event.badPrice'));
      return;
    }
    if (priceChanged && priceNote.trim() === '') {
      setProblem(t('event.missingNote'));
      return;
    }
    book.mutate();
  }

  const step = 'flex size-[30px] items-center justify-center rounded-md border-2 border-brand font-display text-lg font-extrabold disabled:opacity-30';
  const kicker = 'kicker mb-1.5 block';
  return (
    <div className="grid items-start gap-[22px] xl:grid-cols-[320px_1fr]">
      <section className="flex flex-col rounded-2xl border-2 border-line bg-paper px-[18px] py-3.5" aria-labelledby="event-1">
        <h2 id="event-1" className="display mb-3 flex items-center gap-2.5 text-[22px]">
          <i className="flex size-[30px] items-center justify-center rounded-full bg-brand font-sans text-lg not-italic text-cream">1</i>
          {t('event.step1')}
        </h2>
        {customerAllowed ? (
          <>
            <span className={kicker}>{t('event.forWhom')}</span>
            <div role="radiogroup" aria-label={t('event.forWhom')} className="mb-3 grid grid-cols-2 gap-1.5">
              {(['label', 'customer'] as const).map((o) => (
                <button key={o} type="button" role="radio" aria-checked={owner === o} onClick={() => { setOwner(o); }} className={`rounded-[9px] border-2 py-2 font-bold ${owner === o ? 'chosen' : 'border-brand bg-white'}`}>
                  {o === 'label' ? t('event.ownerEvent') : t('event.ownerCustomer')}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {owner === 'customer' ? (
          <div className="mb-3">
            <CustomerPicker selected={customer} onSelect={setCustomer} />
          </div>
        ) : null}
        <label htmlFor={ids.name} className={kicker}>
          {t('event.name')}
          {owner === 'customer' ? <span className="font-normal normal-case tracking-normal"> · {t('event.nameOptional')}</span> : null}
        </label>
        <input id={ids.name} value={label} maxLength={120} onChange={(event) => { setLabel(event.target.value); }} className="mb-3.5 min-h-11 rounded-[9px] border-2 border-brand bg-white px-3 text-[17px] font-bold" />
        <span className={kicker}>{t('event.day')}</span>
        <div role="radiogroup" aria-label={t('event.day')} className="grid grid-cols-4 gap-1.5">
          {dates.slice(0, 11).map((date) => (
            <button key={date} type="button" role="radio" aria-checked={date === day} aria-label={format.dayOfDate(date)} onClick={() => { setDay(date); setPriceText(null); }} className={`rounded-[9px] border-2 px-2 py-1.5 text-left ${date === day ? 'chosen' : 'border-brand bg-white'}`}>
              <span className="font-display text-[17px] font-extrabold">{format.dayShort(date)}</span>
            </button>
          ))}
          <label htmlFor={ids.other} className="flex items-center justify-center rounded-[9px] border-2 border-dashed border-brand px-1 font-display font-extrabold">
            <span className="sr-only">{t('event.otherDay')}</span>
            <input
              id={ids.other}
              type="date"
              min={dates[0]}
              value={day}
              onChange={(event) => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) {
                  setDay(event.target.value);
                  setPriceText(null);
                }
              }}
              className="w-full bg-transparent text-xs"
            />
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-3.5 rounded-2xl border-2 border-line bg-paper px-[18px] py-3.5" aria-labelledby="event-2">
        <h2 id="event-2" className="display flex flex-wrap items-center gap-2.5 text-[22px]">
          <i className="flex size-[30px] items-center justify-center rounded-full bg-brand font-sans text-lg not-italic text-cream">2</i>
          {t('event.step2')}
          <em className="ml-auto font-sans text-[14.5px] font-normal normal-case not-italic text-moss">
            {format.dayOfDate(day)} · {t('event.pickCourt')}
          </em>
        </h2>
        <div className="rounded-xl bg-brand px-3.5 pb-3 pt-2 text-cream shadow-[inset_0_0_0_4px_var(--color-board)]">
          {courts.map((c) => {
            const busy = c.days.find((d) => d.date === day)?.busy ?? [];
            const on = c.courtId === courtId;
            return (
              <button
                key={c.courtId}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setCourtId(c.courtId);
                  setPriceText(null);
                  book.reset();
                }}
                className="mt-1.5 grid w-full grid-cols-[116px_1fr] items-center gap-x-2.5 text-left"
              >
                <b className="display text-[17px]">{c.name}</b>
                <span className={`relative block h-[34px] rounded-[5px] bg-board ${on ? 'ring-2 ring-gold/60' : ''}`}>
                  {busy.map((b) => (
                    <i key={b.startsAt} className="absolute inset-y-1 rounded bg-cream/80" style={{ left: `${percentOf(b.startsAt, frame)}%`, width: `${percentOf(b.endsAt, frame) - percentOf(b.startsAt, frame)}%` }} />
                  ))}
                  {on ? (
                    <i
                      className="absolute inset-y-0.5 overflow-hidden whitespace-nowrap rounded bg-gold-light pl-1.5 font-display text-[13.5px] font-bold not-italic leading-[30px] text-brand shadow-[inset_0_0_0_2px_var(--color-gold)]"
                      style={{ left: `${percentOf(startIso, frame)}%`, width: `${percentOf(endIso, frame) - percentOf(startIso, frame)}%` }}
                    >
                      {name}
                    </i>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        {court ? (
          <div className="chosen grid items-center gap-2.5 rounded-[10px] border-2 bg-white px-2.5 py-1.5 sm:grid-cols-[150px_auto_auto_1fr]">
            <b className="display text-xl">{court.name}</b>
            {(['start', 'end'] as const).map((which) => {
              const label = which === 'start' ? t('event.start') : t('event.end');
              return (
                <div key={which} className="flex items-center gap-2 font-display text-[21px] font-extrabold">
                  <span className="kicker w-11">{label}</span>
                  <button type="button" className={step} aria-label={`${label}: ${t('event.earlier')}`} onClick={() => { move(which, -QUARTER); }}>
                    ‹
                  </button>
                  {format.time(which === 'start' ? startIso : endIso)}
                  <button type="button" className={step} aria-label={`${label}: ${t('event.later')}`} onClick={() => { move(which, QUARTER); }}>
                    ›
                  </button>
                </div>
              );
            })}
            <span className="font-display text-base font-bold text-moss">{format.duration(minutes)}</span>
          </div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-[280px_1fr]">
          <div className="rounded-[10px] border-2 border-line bg-white px-3 py-2">
            <label htmlFor={ids.price} className={kicker}>{t('event.price')}</label>
            <div className="flex items-baseline gap-1.5">
              <input
                id={ids.price}
                inputMode="decimal"
                value={shownPrice}
                onChange={(event) => {
                  setPriceText(event.target.value);
                  book.reset();
                }}
                className="w-24 rounded-lg border-2 border-brand px-2 font-display text-2xl font-extrabold"
              />
              <span className="font-display text-2xl font-extrabold">€</span>
              <em className="whitespace-nowrap text-sm not-italic text-moss">{t('event.proposed', { price: format.priceShort(proposed) })}</em>
            </div>
          </div>
          <div className="rounded-[10px] border-2 border-line bg-white px-3 py-2">
            <label htmlFor={ids.note} className={kicker}>
              {t('event.priceNote')}
              {priceChanged ? <span className="font-bold normal-case tracking-normal text-gold-dark"> · {t('event.priceNoteWhen')}</span> : null}
            </label>
            <input id={ids.note} value={priceNote} maxLength={500} placeholder={t('event.priceNotePlaceholder')} onChange={(event) => { setPriceNote(event.target.value); }} className="w-full rounded-lg border-2 border-line px-2 py-1 font-bold" />
          </div>
        </div>
        {problem ? <Alert>{problem}</Alert> : book.error ? <Alert>{errorText(book.error)}</Alert> : null}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand py-3 pl-[18px] pr-3.5 text-cream">
          <div>
            <span className="font-display text-2xl font-extrabold">{t('event.summary', { day: format.dayShort(day), name: name || '…' })}</span>
            <span className="ml-3 text-[17px] font-bold">
              {t('event.summaryRight', { court: court?.name ?? '', time: format.range(startIso, endIso), price: priceCents === null ? '—' : format.priceShort(priceCents) })}
            </span>
          </div>
          <Button variant="gold" disabled={book.isPending || !court} onClick={submit}>
            {book.isPending ? t('common.wait') : t('event.create')}
          </Button>
        </div>
      </section>
    </div>
  );
}

/** «Prenotazione per un evento»: si apre da «Oggi». */
export function SpecialEventPage() {
  const { t, errorText } = useStaffT();
  const active = useActiveCourts();
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const now = useServerNow();

  let body;
  if (active.status === 'pending') body = <Loading />;
  else if (active.status === 'error') body = <Alert>{errorText(active.error)}</Alert>;
  else if (active.courts.length === 0) body = <p>{t('special.noCourts')}</p>;
  else {
    body = (
      <EventForm
        key={formKey}
        courts={active.courts}
        hours={active.hours}
        now={now}
        onBooked={(text) => {
          setNotice(text);
          setFormKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <>
      <Link to="/gestionale" className="text-[15px] font-bold text-moss">
        {t('event.back')}
      </Link>
      <PageTitle size="md" title={t('event.title')} />
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
    </>
  );
}
