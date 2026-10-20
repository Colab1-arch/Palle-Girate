import { closureRequestSchema, localDateTime } from '@palle/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loading } from '../../components/Loading';
import { SelectField, TextField } from '../../components/fields';
import { api } from '../../lib/api';
import { romeDate } from '../../lib/format';
import { usePublicInfo } from '../../lib/queries';
import { useActiveCourts } from '../../lib/staffQueries';
import type { BoardCourt } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { ClosureFollowUp } from './ClosureFollowUp';

interface ClosureResult {
  closureId: string;
  cancelledBookingIds: string[];
  refundsDue: string[];
}

/** L'esito più il campo chiuso (tutte le prenotazioni annullate sono su quel campo). */
type ClosureOutcome = ClosureResult & { courtName: string };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Giorni di calendario da `from` a `to`, estremi compresi (dalle date, non dai millisecondi: il cambio dell'ora li sposterebbe). */
function calendarDays(from: string, to: string): number {
  const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);
  return Math.round((utc(to) - utc(from)) / 86_400_000) + 1;
}

interface ClosureReview {
  courtName: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  days: number;
}

function ClosureForm({
  courts,
  hours,
  onDone,
}: {
  courts: readonly BoardCourt[];
  /** Orari di apertura: finché non sono caricati non si può scegliere «Giornate intere». */
  hours: { open: string; close: string } | null;
  onDone: (result: ClosureOutcome) => void;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  const [courtId, setCourtId] = useState(courts[0]?.courtId ?? '');
  const [today] = useState(() => romeDate(new Date().toISOString()));
  const [dayFrom, setDayFrom] = useState(today);
  const [dayTo, setDayTo] = useState(today);
  const [wholeDays, setWholeDays] = useState(true);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState<ClosureReview | null>(null);
  const flag = (name: string) => (bad.has(name) ? t('form.invalid') : undefined);

  function changeDayFrom(value: string) {
    setDayFrom(value);
    // L'ultimo giorno segue il primo se è vuoto o verrebbe prima.
    if (value !== '' && (dayTo === '' || dayTo < value)) setDayTo(value);
  }

  function review() {
    // Senza gli orari di apertura non si può calcolare nulla: il modulo mostra il caricamento.
    if (!hours) return;
    const problems = new Set<string>();
    if (dayFrom === '') problems.add('dayFrom');
    if (dayTo === '') problems.add('dayTo');
    if (!wholeDays && !HHMM.test(from)) problems.add('from');
    if (!wholeDays && !HHMM.test(to)) problems.add('to');
    if (reason.trim() === '') problems.add('reason');
    const court = courts.find((c) => c.courtId === courtId);
    if (!court) problems.add('court');
    if (problems.size > 0 || !court) {
      setBad(problems);
      return;
    }
    if (dayTo < dayFrom) {
      setBad(new Set(['dayTo']));
      return;
    }
    const startsAt = localDateTime(dayFrom, wholeDays ? hours.open : from);
    const endsAt = localDateTime(dayTo, wholeDays ? hours.close : to);
    if (endsAt.getTime() <= startsAt.getTime()) {
      setBad(new Set(['to']));
      return;
    }
    const parsed = closureRequestSchema.safeParse({ courtId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), reason });
    if (!parsed.success) {
      setBad(new Set(['reason']));
      return;
    }
    setBad(new Set());
    setConfirm({
      courtName: court.name,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      reason: parsed.data.reason,
      days: calendarDays(dayFrom, dayTo),
    });
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
        className="flex max-w-xl flex-col gap-4"
        noValidate
      >
        <SelectField label={t('closure.court')} value={courtId} error={flag('court')} onChange={(event) => { setCourtId(event.target.value); }}>
          {courts.map((c) => (
            <option key={c.courtId} value={c.courtId}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <TextField label={t('closure.dayFrom')} type="date" value={dayFrom} error={flag('dayFrom')} onChange={(event) => { changeDayFrom(event.target.value); }} />
        <TextField
          label={t('closure.dayTo')}
          type="date"
          value={dayTo}
          error={bad.has('dayTo') && dayFrom !== '' && dayTo !== '' ? t('closure.dayToInvalid') : flag('dayTo')}
          onChange={(event) => { setDayTo(event.target.value); }}
        />
        {hours ? (
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={wholeDays} onChange={(event) => { setWholeDays(event.target.checked); }} />
            {t('closure.wholeDays')}
          </label>
        ) : (
          <Loading />
        )}
        {wholeDays ? null : (
          <>
            <TextField label={t('closure.from')} type="time" value={from} error={flag('from')} onChange={(event) => { setFrom(event.target.value); }} />
            <TextField
              label={t('closure.to')}
              type="time"
              value={to}
              error={bad.has('to') && HHMM.test(to) ? t('closure.toInvalid') : flag('to')}
              onChange={(event) => { setTo(event.target.value); }}
            />
          </>
        )}
        <TextField
          label={t('closure.reason')}
          value={reason}
          maxLength={500}
          error={flag('reason')}
          onChange={(event) => { setReason(event.target.value); }}
        />
        <Button type="submit" className="self-start">
          {t('closure.review')}
        </Button>
      </form>

      {confirm ? (
        <ConfirmDialog
          title={t('closure.confirmTitle')}
          confirmLabel={t('closure.confirm')}
          cancelLabel={t('closure.back')}
          run={() => api.post<ClosureResult>('/api/staff/closures', { courtId, startsAt: confirm.startsAt, endsAt: confirm.endsAt, reason: confirm.reason })}
          onDone={(result) => {
            setConfirm(null);
            onDone({ ...result, courtName: confirm.courtName });
          }}
          onClose={() => { setConfirm(null); }}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-semibold">{t('closure.court')}</dt>
            <dd>{confirm.courtName}</dd>
            <dt className="font-semibold">{t('closure.when')}</dt>
            <dd>
              {format.dayOfInstant(confirm.startsAt)}, {format.time(confirm.startsAt)} – {format.dayOfInstant(confirm.endsAt)}, {format.time(confirm.endsAt)}
              <span className="block">{t('closure.days', { count: confirm.days })}</span>
            </dd>
            <dt className="font-semibold">{t('closure.reason')}</dt>
            <dd>{confirm.reason}</dd>
          </dl>
          <Alert>{t('closure.warning')}</Alert>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** Chiusura di un campo per un intervallo: le prenotazioni coinvolte vengono annullate. */
export function ClosurePage() {
  const { t, errorText } = useStaffT();
  const active = useActiveCourts();
  const info = usePublicInfo();
  const [result, setResult] = useState<ClosureOutcome | null>(null);

  let body;
  if (active.status === 'pending') {
    body = <Loading />;
  } else if (active.status === 'error') {
    body = <Alert>{errorText(active.error)}</Alert>;
  } else if (active.courts.length === 0) {
    body = <p>{t('closure.noCourts')}</p>;
  } else {
    body = <ClosureForm courts={active.courts} hours={info.data?.hours ?? null} onDone={setResult} />;
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('closure.title')}</h2>
      {result ? (
        <Alert tone="info">
          {t('closure.done', { count: result.cancelledBookingIds.length })}
          {result.refundsDue.length > 0 ? ` ${t('closure.refundsDue', { count: result.refundsDue.length })}` : ''}
        </Alert>
      ) : null}
      {result && result.refundsDue.length > 0 ? (
        <Link to="/gestionale/rimborsi" className="self-start font-semibold underline">
          {t('closure.goToRefunds')}
        </Link>
      ) : null}
      {result ? <ClosureFollowUp courtName={result.courtName} cancelledBookingIds={result.cancelledBookingIds} refundsDue={result.refundsDue} /> : null}
      {body}
    </>
  );
}
