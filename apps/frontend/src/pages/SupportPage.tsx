import { DISPUTE_MESSAGE_MAX_LENGTH, disputeRequestSchema, type CustomerDisputeDto, type DisputeType } from '@palle/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { SelectField, TextAreaField } from '../components/fields';
import { Loading } from '../components/Loading';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useCustomerBookings, useMyDisputes } from '../lib/queries';
import type { CustomerBooking } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

const TYPES: readonly DisputeType[] = ['dispute', 'support'];

const STATUS_CLASSES: Record<CustomerDisputeDto['status'], string> = {
  open: 'bg-unpaid-bg text-unpaid-fg',
  accepted: 'bg-free-bg text-free-fg',
  rejected: 'bg-busy-bg text-busy-fg',
  closed: 'bg-past-bg text-past-fg',
};

/** Prenotazioni future e passate, dalla più recente: a quale può riferirsi la richiesta. */
function useLinkableBookings(): CustomerBooking[] {
  const upcoming = useCustomerBookings('upcoming');
  const past = useCustomerBookings('past');
  return [...(upcoming.data ?? []), ...(past.data ?? [])];
}

function RequestForm() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const queryClient = useQueryClient();
  const bookings = useLinkableBookings();
  const [type, setType] = useState<DisputeType>('support');
  const [bookingId, setBookingId] = useState('');
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: (body: unknown) => api.post<{ disputeId: string }>('/api/me/disputes', body),
    onSuccess: () => {
      setSent(true);
      setMessage('');
      setBookingId('');
      void queryClient.invalidateQueries({ queryKey: ['me', 'disputes'] });
    },
  });

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    send.reset();
    setSent(false);
    // Senza prenotazione scelta il corpo non ha bookingId.
    const parsed = disputeRequestSchema.safeParse({ type, message, ...(bookingId === '' ? {} : { bookingId }) });
    if (!parsed.success) {
      setProblem(t('support.message.required'));
      return;
    }
    setProblem(null);
    send.mutate(parsed.data);
  }

  return (
    <form onSubmit={handleSubmit} className="flex max-w-xl flex-col gap-4" noValidate>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">{t('support.typeLegend')}</legend>
        {TYPES.map((name) => (
          <label key={name} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-surface px-3 py-2 ring-1 ring-line/20 transition-shadow duration-150 ease-soft has-checked:ring-2 has-checked:ring-brand">
            <input
              type="radio"
              name="type"
              value={name}
              checked={type === name}
              onChange={() => {
                setType(name);
                setSent(false);
              }}
              className="size-6 accent-brand"
            />
            <span className="font-semibold">{t(`support.type.${name}`)}</span>
          </label>
        ))}
      </fieldset>
      <SelectField
        label={t('support.booking.label')}
        name="bookingId"
        value={bookingId}
        onChange={(event) => {
          setBookingId(event.target.value);
          setSent(false);
        }}
      >
        <option value="">{t('support.booking.none')}</option>
        {bookings.map((booking) => (
          <option key={booking.id} value={booking.id}>
            {`${booking.courtName}, ${format.dayOfInstant(booking.startsAt)}, ${format.range(booking.startsAt, booking.endsAt)}`}
          </option>
        ))}
      </SelectField>
      <TextAreaField
        label={t('support.message.label')}
        name="message"
        rows={5}
        maxLength={DISPUTE_MESSAGE_MAX_LENGTH}
        value={message}
        error={problem ?? undefined}
        hint={t('support.message.counter', { current: message.length, max: DISPUTE_MESSAGE_MAX_LENGTH })}
        onChange={(event) => {
          setMessage(event.target.value);
          setSent(false);
          setProblem(null);
        }}
      />
      {send.error ? <Alert>{errorMessage(t, send.error)}</Alert> : null}
      {sent ? <Alert tone="info">{t('support.sent')}</Alert> : null}
      <Button type="submit" disabled={send.isPending} className="self-start">
        {send.isPending ? t('common.wait') : t('support.submit')}
      </Button>
    </form>
  );
}

function RequestItem({ item }: { item: CustomerDisputeDto }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-bold">{t(`support.listType.${item.type}`)}</span>
        <span className={`rounded-lg px-3 py-1 font-semibold ${STATUS_CLASSES[item.status]}`}>{t(`support.status.${item.status}`)}</span>
      </p>
      <p>{t('support.sentOn', { day: format.dayOfInstant(item.createdAt) })}</p>
      {item.booking ? (
        <p>{t('support.about', { booking: `${item.booking.courtName}, ${format.dayOfInstant(item.booking.startsAt)}, ${format.time(item.booking.startsAt)}` })}</p>
      ) : null}
      {item.message ? <p className="whitespace-pre-line">{item.message}</p> : null}
      {item.resolutionNote ? (
        <div className="rounded-lg bg-cream p-3">
          <p className="font-semibold">{t('support.reply')}</p>
          <p className="whitespace-pre-line">{item.resolutionNote}</p>
        </div>
      ) : null}
    </li>
  );
}

function RequestList() {
  const { t } = useAreaTranslation();
  const disputes = useMyDisputes();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-bold">{t('support.listTitle')}</h2>
      {disputes.isPending ? <Loading /> : null}
      {disputes.isError ? <Alert>{errorMessage(t, disputes.error)}</Alert> : null}
      {disputes.data?.length === 0 ? <p>{t('support.empty')}</p> : null}
      {disputes.data && disputes.data.length > 0 ? (
        <ul aria-label={t('support.listTitle')} className="flex flex-col gap-3">
          {disputes.data.map((item) => (
            <RequestItem key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Contestazioni e richieste di aiuto alla reception, con le risposte. */
export function SupportPage() {
  const { t } = useAreaTranslation();
  return (
    <div className="flex flex-col gap-6">
      <Link to="/area" className={`${buttonClasses('secondary')} self-start`}>
        {t('support.back')}
      </Link>
      <h1 className="text-3xl font-bold">{t('support.title')}</h1>
      <p>{t('support.intro')}</p>
      <RequestForm />
      <RequestList />
    </div>
  );
}
