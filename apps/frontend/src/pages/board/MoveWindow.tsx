import { useState, type ReactNode } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { romeDate } from '../../lib/format';
import { useAvailability, usePublicInfo } from '../../lib/queries';
import type { BoardCourt } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { freeStarts, StartPicker, type PickerValue } from './StartPicker';
import { useServerNow } from '../../lib/useServerNow';

export interface MoveChoice {
  court: BoardCourt;
  slot: { startsAt: string; endsAt: string };
}

export interface MoveSource {
  courtId: string;
  courtName: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  /** Etichetta accanto all'orario («Pagata»), se serve. */
  tag?: string | undefined;
}

interface MoveWindowProps {
  title: string;
  subtitle?: string | undefined;
  /** La prenotazione da spostare; senza, è una prenotazione nuova (per un cliente). */
  source?: MoveSource | undefined;
  /** Prenotazione nuova già indirizzata (chi subentra dopo «Libera il campo»): campo, giorno e ora, se ancora libera. */
  initial?: { courtId: string; startsAt: string } | undefined;
  /** Spostamento dell'ASD: il prezzo resta quello originale. */
  keepPrice?: boolean;
  keepPriceText?: string;
  confirmLabel: string;
  pending: boolean;
  error: string | null;
  /** Da mostrare in fondo, a sinistra dei pulsanti (per esempio il motivo). */
  extra?: ReactNode;
  canConfirm?: boolean;
  onConfirm: (choice: MoveChoice) => void;
  onClose: () => void;
  onChange?: () => void;
}

const DEFAULT_HOURS = { open: '08:00', close: '23:00' };

/**
 * La finestra di spostamento (bozze `sposta.html` e `sposta-admin.html`): in alto «Adesso» → «Diventa», sotto i tre
 * passi compatti, in fondo i pulsanti. Si apre già sul campo e sul giorno di adesso.
 */
export function MoveWindow({ title, subtitle, source, initial, keepPrice = false, keepPriceText, confirmLabel, pending, error, extra, canConfirm = true, onConfirm, onClose, onChange }: MoveWindowProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const availability = useAvailability();
  const info = usePublicInfo();
  const hours = info.data?.hours ?? DEFAULT_HOURS;
  const courts = availability.data?.courts ?? [];
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const now = useServerNow();
  const sourceDate = source ? romeDate(source.startsAt) : null;
  const startDate = sourceDate ?? (initial ? romeDate(initial.startsAt) : null);
  const [value, setValue] = useState<PickerValue>({
    courtId: source?.courtId ?? initial?.courtId ?? null,
    date: startDate && dates.includes(startDate) ? startDate : null,
    startsAt: initial?.startsAt ?? null,
  });
  const date = value.date ?? (startDate && dates.includes(startDate) ? startDate : dates[0]) ?? null;
  const current = source && sourceDate ? { courtId: source.courtId, date: sourceDate, startsAt: source.startsAt, endsAt: source.endsAt } : undefined;
  const court = courts.find((c) => c.courtId === value.courtId);
  // Un'ora che non è (più) libera non vale come scelta: per esempio quella proposta, se nel frattempo è passata.
  const free = court && date ? freeStarts(court, date, hours, now, current) : [];
  const picked = { ...value, date, startsAt: value.startsAt && free.includes(value.startsAt) ? value.startsAt : null };
  const choice: MoveChoice | null = court && picked.startsAt
    ? { court, slot: { startsAt: picked.startsAt, endsAt: new Date(new Date(picked.startsAt).getTime() + court.slotMinutes * 60_000).toISOString() } }
    : null;
  const newPrice = choice ? (keepPrice && source ? source.priceCents : choice.court.priceCents) : null;

  let body;
  if (availability.isPending) body = <Loading />;
  else if (availability.isError) body = <Alert>{error ?? ''}</Alert>;
  else {
    body = (
      <StartPicker
        layout="rows"
        courts={courts}
        dates={dates}
        hours={hours}
        now={now}
        value={picked}
        current={current}
        onChange={(next) => {
          setValue(next);
          onChange?.();
        }}
      />
    );
  }

  return (
    <Modal title={title} subtitle={subtitle} size="xl" onClose={onClose}>
      {source ? (
        <div className="grid grid-cols-1 items-center md:grid-cols-[1fr_56px_1fr]">
          <div className="rounded-xl border-2 border-dashed border-brand bg-paper px-4 py-3">
            <span className="rounded-md bg-brand px-1.5 py-0.5 text-[11.5px] font-bold uppercase tracking-[.07em] text-cream">{t('move.now')}</span>
            <b className="display mt-1.5 block text-2xl normal-case">
              {source.courtName} · {format.dayOfInstant(source.startsAt)}
            </b>
            <p className="text-lg font-bold">
              {format.range(source.startsAt, source.endsAt)} · {format.priceShort(source.priceCents)}
              {source.tag ? <span className="ml-2 rounded-[5px] bg-free-bg px-1.5 py-0.5 text-sm text-free-fg">{source.tag}</span> : null}
            </p>
          </div>
          <div aria-hidden="true" className="rotate-90 text-center font-display text-4xl font-extrabold md:rotate-0">→</div>
          <div className={`rounded-xl px-4 py-3 ${choice ? 'chosen border-2' : 'border-2 border-line bg-paper'}`}>
            <div className="kicker !text-gold-dark">{t('move.becomes')}</div>
            {choice ? (
              <>
                <b className="display mt-1 block text-2xl normal-case">
                  {choice.court.name} · {format.dayOfInstant(choice.slot.startsAt)}
                </b>
                <p className="text-lg font-bold">
                  {format.range(choice.slot.startsAt, choice.slot.endsAt)} · {format.priceShort(newPrice ?? 0)}
                  {keepPrice ? <em className="ml-1.5 text-[15px] font-normal not-italic">{keepPriceText}</em> : null}
                  {!keepPrice && newPrice !== source.priceCents ? (
                    <em className="ml-1.5 text-[15px] font-normal not-italic">{t('move.before', { price: format.priceShort(source.priceCents) })}</em>
                  ) : null}
                </p>
              </>
            ) : (
              <p className="mt-1 text-moss">{t('picker.time')}…</p>
            )}
          </div>
        </div>
      ) : null}
      {body}
      {error ? <Alert>{error}</Alert> : null}
      <div className="flex flex-wrap items-end justify-end gap-3 border-t border-line pt-3.5">
        {extra ? <div className="min-w-[280px] flex-1">{extra}</div> : null}
        <Button variant="secondary" onClick={onClose}>
          {t('move.cancel')}
        </Button>
        <Button disabled={!choice || pending || !canConfirm} onClick={() => { if (choice) onConfirm(choice); }}>
          {pending ? t('common.wait') : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
