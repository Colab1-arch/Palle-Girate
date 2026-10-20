import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useRefreshAfterBookingChange } from '../../lib/queries';
import type { BoardCourt, BoardSlot } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

interface BookingDialogProps {
  /** Il campo proposto dall'app. */
  court: BoardCourt;
  /** Gli altri campi liberi dello stesso sport alla stessa ora, in ordine di nome. */
  alternatives: BoardCourt[];
  slot: BoardSlot;
  cancellationWindowMinutes: number;
  onClose: () => void;
}

interface DialogState {
  /** Il campo mostrato nel riepilogo, cioè quello che si sta prenotando. */
  current: BoardCourt;
  /** Le alternative non ancora provate. */
  remaining: BoardCourt[];
  /** Il campo confermato dal cliente e poi preso da altri, se l'app ne ha proposto un altro. */
  switchedFrom: BoardCourt | null;
  /** Il nuovo campo costa diverso: serve un nuovo «Sì, prenota». */
  needsReconfirm: boolean;
}

/**
 * Un tentativo di prenotazione. Porta con sé le alternative rimaste e il campo confermato dal cliente,
 * così il nuovo tentativo non dipende dallo stato di React del momento in cui era partita la richiesta.
 */
interface Attempt {
  court: BoardCourt;
  remaining: BoardCourt[];
  /** Il campo (e quindi il prezzo) che il cliente ha visto quando ha toccato «Sì, prenota». */
  confirmed: BoardCourt;
}

function isSlotTaken(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'SLOT_TAKEN';
}

/**
 * Riepilogo e conferma esplicita prima di prenotare (D21). Se il campo viene preso da altri, l'app passa
 * al prossimo campo libero dello stesso sport: da sola solo a parità di prezzo, altrimenti chiede di nuovo.
 */
export function BookingDialog({ court, alternatives, slot, cancellationWindowMinutes, onClose }: BookingDialogProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const refresh = useRefreshAfterBookingChange();
  const [state, setState] = useState<DialogState>(() => ({ current: court, remaining: alternatives, switchedFrom: null, needsReconfirm: false }));
  // Chiuso il dialogo, nessun nuovo tentativo: il cliente non vedrebbe né il campo né l'esito.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const book = useMutation({
    mutationFn: (attempt: Attempt) => api.post('/api/me/bookings', { courtId: attempt.court.courtId, startsAt: new Date(slot.startsAt).toISOString() }),
    onError: (error, attempt) => {
      // Ogni tentativo consuma un'alternativa: al massimo un nuovo tentativo per campo, mai in giro all'infinito.
      const [next, ...rest] = attempt.remaining;
      if (!isSlotTaken(error) || !next || !open.current) return;
      const samePrice = next.priceCents === attempt.confirmed.priceCents;
      setState({ current: next, remaining: rest, switchedFrom: attempt.confirmed, needsReconfirm: !samePrice });
      // Il tentativo precedente è già fallito, quindi le richieste non si sovrappongono mai.
      if (samePrice) book.mutate({ court: next, remaining: rest, confirmed: attempt.confirmed });
    },
    onSettled: () => {
      void refresh();
    },
  });

  function confirm() {
    setState((s) => ({ ...s, needsReconfirm: false }));
    book.mutate({ court: state.current, remaining: state.remaining, confirmed: state.current });
  }

  const day = format.dayOfInstant(slot.startsAt);
  const range = format.range(slot.startsAt, slot.endsAt);
  const freeCancel = t('booking.freeCancel', { time: format.duration(cancellationWindowMinutes) });

  if (book.isSuccess) {
    // Il campo effettivamente prenotato è quello dell'ultima richiesta andata a buon fine.
    const booked = book.variables.court;
    return (
      <Modal title={t('booking.doneTitle')} onClose={onClose}>
        {state.switchedFrom ? <p>{t('booking.switched', { taken: state.switchedFrom.name, court: booked.name })}</p> : null}
        <Alert tone="info">{t('booking.doneText', { court: booked.name, day, time: range })}</Alert>
        <p>{freeCancel}</p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Link to="/area" className={buttonClasses()}>
            {t('booking.goToMine')}
          </Link>
          <Button variant="secondary" onClick={onClose}>
            {t('booking.close')}
          </Button>
        </div>
      </Modal>
    );
  }

  const { current, switchedFrom, needsReconfirm } = state;
  // Lo stato della fascia arriva dalla bacheca e riguarda il campo proposto: dopo un cambio decide il server.
  const unavailable = switchedFrom === null && slot.status !== 'free';
  // Fascia presa e nessun altro campo da proporre: non si riprova.
  const lost = isSlotTaken(book.error) && !needsReconfirm;
  let notice = null;
  if (needsReconfirm && switchedFrom) {
    notice = <Alert>{t('booking.switchedPrice', { taken: switchedFrom.name, court: current.name, price: format.price(current.priceCents) })}</Alert>;
  } else if (book.error) {
    notice = <Alert>{errorMessage(t, book.error)}</Alert>;
  } else if (unavailable) {
    notice = <Alert>{t('booking.unavailable')}</Alert>;
  }
  return (
    <Modal title={t('booking.title')} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-semibold">{t('booking.court')}</dt>
        <dd>{current.name}</dd>
        <dt className="font-semibold">{t('booking.day')}</dt>
        <dd>{day}</dd>
        <dt className="font-semibold">{t('booking.time')}</dt>
        <dd>{range}</dd>
        <dt className="font-semibold">{t('booking.price')}</dt>
        <dd>{format.price(current.priceCents)}</dd>
      </dl>
      <p>{freeCancel}</p>
      <p>{t('booking.payAtDesk')}</p>
      {notice}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={book.isPending || unavailable || lost} onClick={confirm}>
          {book.isPending ? t('common.wait') : t('booking.confirm')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('booking.back')}
        </Button>
      </div>
    </Modal>
  );
}
