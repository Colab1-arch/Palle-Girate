import { slotsForDay, specialBookingRequestSchema, type OpeningHours } from '@palle/shared';
import { useState } from 'react';
import { useFeature } from '../../features/FeaturesContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DayPicker } from '../../components/DayPicker';
import { Loading } from '../../components/Loading';
import { SelectField, TextField } from '../../components/fields';
import { api } from '../../lib/api';
import { parseEuroToCents } from '../../lib/money';
import { useActiveCourts } from '../../lib/staffQueries';
import { customerLabel, type CustomerSearchHit } from '../../lib/staffTypes';
import type { BoardCourt } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { CustomerPicker } from './CustomerPicker';

type Owner = 'customer' | 'label';

type Payload = ReturnType<typeof specialBookingRequestSchema.parse>;

/** Il calendario della bacheca copre solo i primi giorni: oltre, le ore vengono dall'orario di apertura e il server controlla se sono libere. */
function startTimes(court: BoardCourt, day: string, calendarDates: readonly string[], hours: OpeningHours): Array<{ startsAt: string }> {
  if (calendarDates.includes(day)) return court.days.find((d) => d.date === day)?.slots.filter((s) => s.status === 'free') ?? [];
  const first = calendarDates[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || first === undefined || day < first) return [];
  return slotsForDay(day, court.slotMinutes, hours).map((slot) => ({ startsAt: slot.startsAt.toISOString() }));
}

function SpecialEventForm({ courts, hours, onBooked }: { courts: readonly BoardCourt[]; hours: OpeningHours; onBooked: () => void }) {
  const { t } = useStaffT();
  const format = useFormatters();
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const [courtId, setCourtId] = useState(courts[0]?.courtId ?? '');
  const [day, setDay] = useState(dates[0] ?? '');
  const [start, setStart] = useState('');
  const [slotCount, setSlotCount] = useState('1');
  const customerAllowed = useFeature('customer_special');
  const [chosenOwner, setOwner] = useState<Owner>('customer');
  // Senza la funzione «cliente» l'evento si intesta sempre a un'etichetta.
  const owner: Owner = customerAllowed ? chosenOwner : 'label';
  const [customer, setCustomer] = useState<CustomerSearchHit | null>(null);
  const [label, setLabel] = useState('');
  const [customPrice, setCustomPrice] = useState(false);
  const [priceText, setPriceText] = useState('');
  const [priceNote, setPriceNote] = useState('');
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Payload | null>(null);

  const court = courts.find((c) => c.courtId === courtId);
  const freeStarts = court ? startTimes(court, day, dates, hours) : [];
  const count = Number.parseInt(slotCount, 10);
  const endsAt =
    start !== '' && court && Number.isInteger(count) && count >= 1
      ? new Date(new Date(start).getTime() + count * court.slotMinutes * 60_000).toISOString()
      : null;
  const flag = (name: string) => (bad.has(name) ? t('form.invalid') : undefined);

  function review() {
    setError(null);
    const problems = new Set<string>();
    const priceCents = customPrice ? parseEuroToCents(priceText) : undefined;
    if (customPrice && (priceCents === null || priceCents === undefined)) problems.add('price');
    if (customPrice && priceNote.trim() === '') problems.add('priceNote');
    if (owner === 'customer' && !customer) problems.add('customer');
    if (owner === 'label' && label.trim() === '') problems.add('label');
    if (start === '') problems.add('start');
    const parsed = specialBookingRequestSchema.safeParse({
      courtId,
      startsAt: start === '' ? '' : new Date(start).toISOString(),
      slotCount: count,
      ...(owner === 'customer' && customer ? { customerId: customer.customerId } : {}),
      ...(owner === 'label' ? { label } : {}),
      ...(customPrice && typeof priceCents === 'number' ? { priceCents, priceNote } : {}),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        if (field === 'slotCount') problems.add('slotCount');
        if (field === 'courtId') problems.add('court');
      }
    }
    setBad(problems);
    if (problems.size > 0 || !parsed.success) {
      setError(t('special.incomplete'));
      return;
    }
    setConfirm(parsed.data);
  }

  const price = court ? court.priceCents * (Number.isInteger(count) ? count : 0) : 0;

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
        className="flex max-w-3xl flex-col gap-4"
        noValidate
      >
        <SelectField
          label={t('special.court')}
          value={courtId}
          error={flag('court')}
          onChange={(event) => {
            setCourtId(event.target.value);
            setStart('');
          }}
        >
          {courts.map((c) => (
            <option key={c.courtId} value={c.courtId}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{t('special.day')}</p>
          <DayPicker
            dates={dates}
            selected={day}
            onSelect={(date) => {
              setDay(date);
              setStart('');
            }}
          />
          <TextField
            label={t('special.otherDay')}
            hint={t('special.otherDayHint')}
            type="date"
            min={dates[0]}
            value={day}
            onChange={(event) => {
              setDay(event.target.value);
              setStart('');
            }}
          />
        </div>
        <SelectField label={t('special.start')} value={start} error={flag('start')} onChange={(event) => { setStart(event.target.value); }}>
          <option value="">{freeStarts.length === 0 ? t('special.noFree') : t('special.chooseStart')}</option>
          {freeStarts.map((s) => (
            <option key={s.startsAt} value={s.startsAt}>
              {format.time(s.startsAt)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('special.slotCount')}
          hint={endsAt && start !== '' ? t('special.until', { time: format.time(endsAt) }) : t('special.slotCountHint')}
          type="number"
          min={1}
          max={20}
          value={slotCount}
          error={flag('slotCount')}
          onChange={(event) => { setSlotCount(event.target.value); }}
        />

        <fieldset className="flex flex-col gap-3 rounded-xl border-2 border-sage p-4">
          <legend className="px-2 font-semibold">{t('special.forWhom')}</legend>
          <div className="flex flex-wrap gap-4">
            {customerAllowed ? (
              <label className="inline-flex min-h-11 items-center gap-2">
                <input type="radio" name="owner" className="size-5" checked={owner === 'customer'} onChange={() => { setOwner('customer'); }} />
                {t('special.ownerCustomer')}
              </label>
            ) : null}
            <label className="inline-flex min-h-11 items-center gap-2">
              <input type="radio" name="owner" className="size-5" checked={owner === 'label'} onChange={() => { setOwner('label'); }} />
              {t('special.ownerLabel')}
            </label>
          </div>
          {owner === 'customer' ? (
            <>
              <CustomerPicker selected={customer} onSelect={setCustomer} />
              {bad.has('customer') ? <p className="font-semibold text-busy-fg">{t('special.customerMissing')}</p> : null}
            </>
          ) : (
            <TextField
              label={t('special.label')}
              hint={t('special.labelHint')}
              value={label}
              maxLength={120}
              error={flag('label')}
              onChange={(event) => { setLabel(event.target.value); }}
            />
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-3 rounded-xl border-2 border-sage p-4">
          <legend className="px-2 font-semibold">{t('special.priceTitle')}</legend>
          <p>{t('special.listPrice', { price: format.price(price) })}</p>
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={customPrice} onChange={(event) => { setCustomPrice(event.target.checked); }} />
            {t('special.customPrice')}
          </label>
          {customPrice ? (
            <>
              <TextField
                label={t('special.priceEuro')}
                inputMode="decimal"
                value={priceText}
                error={flag('price')}
                onChange={(event) => { setPriceText(event.target.value); }}
              />
              <TextField
                label={t('special.priceNote')}
                hint={t('special.priceNoteHint')}
                value={priceNote}
                maxLength={500}
                error={flag('priceNote')}
                onChange={(event) => { setPriceNote(event.target.value); }}
              />
            </>
          ) : null}
        </fieldset>

        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" className="self-start">
          {t('special.review')}
        </Button>
      </form>

      {confirm && court ? (
        <ConfirmDialog
          title={t('special.confirmTitle')}
          confirmLabel={t('special.confirm')}
          cancelLabel={t('special.back')}
          run={() => api.post('/api/staff/bookings/special', { ...confirm, startsAt: confirm.startsAt.toISOString() })}
          onDone={() => {
            setConfirm(null);
            onBooked();
          }}
          onClose={() => { setConfirm(null); }}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-semibold">{t('special.court')}</dt>
            <dd>{court.name}</dd>
            <dt className="font-semibold">{t('special.day')}</dt>
            <dd>{format.dayOfInstant(confirm.startsAt.toISOString())}</dd>
            <dt className="font-semibold">{t('special.time')}</dt>
            <dd>
              {endsAt ? format.range(confirm.startsAt.toISOString(), endsAt) : ''} · {t('special.slots', { count: confirm.slotCount })}
            </dd>
            <dt className="font-semibold">{t('special.forWhom')}</dt>
            <dd>{confirm.customerId && customer ? customerLabel(customer) : confirm.label}</dd>
            <dt className="font-semibold">{t('special.priceTitle')}</dt>
            <dd>
              {confirm.priceCents !== undefined
                ? `${format.price(confirm.priceCents)} (${confirm.priceNote ?? ''})`
                : t('special.listPrice', { price: format.price(price) })}
            </dd>
          </dl>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** Evento speciale: fasce consecutive per un cliente o con un'etichetta (torneo, scuola…), con prezzo diverso solo con una nota. */
export function SpecialEventPage() {
  const { t, errorText } = useStaffT();
  const active = useActiveCourts();
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  let body;
  if (active.status === 'pending') {
    body = <Loading />;
  } else if (active.status === 'error') {
    body = <Alert>{errorText(active.error)}</Alert>;
  } else if (active.courts.length === 0) {
    body = <p>{t('special.noCourts')}</p>;
  } else {
    body = (
      <SpecialEventForm
        key={formKey}
        courts={active.courts}
        hours={active.hours}
        onBooked={() => {
          setNotice(t('special.done'));
          setFormKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('special.title')}</h2>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
    </>
  );
}
