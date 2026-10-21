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
  /** La fascia del campo proposto. */
  slot: BoardSlot;
  cancellationWindowMinutes: number;
  onClose: () => void;
}

/**
 * Solo identificativi e nomi: campo, prezzo e disponibilità si leggono a ogni disegno dai dati aggiornati,
 * così il riepilogo non mostra mai un prezzo vecchio.
 */
interface DialogState {
  /** Il campo da mostrare nel riepilogo, se è ancora libero. */
  currentId: string;
  /** I campi che il server ha detto già presi: non si propongono più. */
  takenIds: string[];
  /** Il nome del campo confermato dal cliente e poi preso da altri, se l'app ne ha proposto un altro. */
  switchedFrom: string | null;
  /** Il nuovo campo costa diverso: serve un nuovo «Sì, prenota». */
  needsReconfirm: boolean;
}

/** Un tentativo di prenotazione: tutto quello che serve per decidere il passo dopo, senza lo stato di React. */
interface Attempt {
  courtId: string;
  courtName: string;
  /** Il prezzo che il cliente ha visto quando ha toccato «Sì, prenota». */
  priceCents: number;
  /** Il campo che il cliente ha confermato. */
  confirmedName: string;
  /** I campi già presi prima di questo tentativo. */
  takenIds: string[];
  /** Vero se il campo l'ha scelto l'app da sola dopo che quello confermato era stato preso. */
  automatic: boolean;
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
  const [state, setState] = useState<DialogState>(() => ({ currentId: court.courtId, takenIds: [], switchedFrom: null, needsReconfirm: false }));

  // I campi liberi a quell'ora secondo gli ultimi dati, in ordine: prima il proposto, poi le alternative.
  const liveFree = slot.status === 'free' ? [court, ...alternatives] : alternatives;
  // Per il nuovo tentativo, che parte dopo la risposta del server, servono i dati più recenti, non quelli del tocco.
  const latestFree = useRef(liveFree);
  useEffect(() => {
    latestFree.current = liveFree;
  });
  // Chiuso il dialogo, nessun nuovo tentativo: il cliente non vedrebbe né il campo né l'esito.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const book = useMutation({
    mutationFn: (attempt: Attempt) => api.post('/api/me/bookings', { courtId: attempt.courtId, startsAt: new Date(slot.startsAt).toISOString() }),
    onError: (error, attempt) => {
      if (!isSlotTaken(error)) return;
      // Ogni campo preso esce dai candidati: al massimo un tentativo per campo, mai in giro all'infinito.
      const takenIds = [...attempt.takenIds, attempt.courtId];
      const next = latestFree.current.find((c) => !takenIds.includes(c.courtId));
      if (!next || !open.current) {
        setState((s) => ({ ...s, takenIds }));
        return;
      }
      const samePrice = next.priceCents === attempt.priceCents;
      setState({ currentId: next.courtId, takenIds, switchedFrom: attempt.confirmedName, needsReconfirm: !samePrice });
      // Il tentativo precedente è già fallito, quindi le richieste non si sovrappongono mai.
      if (samePrice) {
        book.mutate({ courtId: next.courtId, courtName: next.name, priceCents: attempt.priceCents, confirmedName: attempt.confirmedName, takenIds, automatic: true });
      }
    },
    onSettled: () => {
      void refresh();
    },
  });

  const free = liveFree.filter((c) => !state.takenIds.includes(c.courtId));
  // Se il campo mostrato non è più libero, si passa al prossimo libero (stesso sport, stessa ora):
  // il cliente vede campo e prezzo prima di toccare «Sì, prenota».
  const current = free.find((c) => c.courtId === state.currentId) ?? free[0] ?? null;

  function confirm() {
    if (!current) return;
    setState((s) => ({ ...s, currentId: current.courtId, needsReconfirm: false }));
    book.mutate({
      courtId: current.courtId,
      courtName: current.name,
      priceCents: current.priceCents,
      confirmedName: current.name,
      takenIds: state.takenIds,
      automatic: false,
    });
  }

  const day = format.dayOfInstant(slot.startsAt);
  const range = format.range(slot.startsAt, slot.endsAt);
  const freeCancel = t('booking.freeCancel', { time: format.duration(cancellationWindowMinutes) });

  if (book.isSuccess) {
    // Il campo effettivamente prenotato è quello dell'ultima richiesta andata a buon fine.
    const booked = book.variables;
    return (
      <Modal title={t('booking.doneTitle')} onClose={onClose}>
        {booked.automatic ? <p>{t('booking.switched', { taken: booked.confirmedName, court: booked.courtName })}</p> : null}
        <Alert tone="info">{t('booking.doneText', { court: booked.courtName, day, time: range })}</Alert>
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

  // Nessun campo libero: si mostra l'ultimo provato (o il proposto, se non si è ancora provato nulla),
  // ma non si può più prenotare.
  const shown = current ?? (book.variables ? { name: book.variables.courtName, priceCents: book.variables.priceCents } : court);
  let notice = null;
  if (state.needsReconfirm && state.switchedFrom && current) {
    notice = <Alert>{t('booking.switchedPrice', { taken: state.switchedFrom, court: current.name, price: format.price(current.priceCents) })}</Alert>;
  } else if (book.error) {
    notice = <Alert>{errorMessage(t, book.error)}</Alert>;
  } else if (!current) {
    notice = <Alert>{t('booking.unavailable')}</Alert>;
  }
  return (
    <Modal title={t('booking.title')} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-semibold">{t('booking.court')}</dt>
        <dd>{shown.name}</dd>
        <dt className="font-semibold">{t('booking.day')}</dt>
        <dd>{day}</dd>
        <dt className="font-semibold">{t('booking.time')}</dt>
        <dd>{range}</dd>
        <dt className="font-semibold">{t('booking.price')}</dt>
        <dd>{format.price(shown.priceCents)}</dd>
      </dl>
      <p>{freeCancel}</p>
      <p>{t('booking.payAtDesk')}</p>
      {notice}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={book.isPending || !current} onClick={confirm}>
          {book.isPending ? t('common.wait') : t('booking.confirm')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('booking.back')}
        </Button>
      </div>
    </Modal>
  );
}
