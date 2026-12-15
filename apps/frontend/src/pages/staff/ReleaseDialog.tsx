import { useMutation } from '@tanstack/react-query';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import type { AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useServerNowOnOpen } from '../../lib/useServerNow';
import { useStaffT } from '../../lib/useStaffT';

const QUARTER = 15 * 60_000;
const HOUR = 60 * 60_000;

/** Il quarto d'ora successivo ad adesso: da lì il campo è libero (come calcola il server). */
export function releasePoint(now: number): number {
  return Math.floor(now / QUARTER) * QUARTER + QUARTER;
}

/** Si libera solo a partita in corso, e solo se resta almeno un quarto d'ora. */
export function canRelease(entry: AgendaEntry, now: number): boolean {
  return entry.state === 'active' && !entry.originalEndsAt && new Date(entry.startsAt).getTime() <= now && releasePoint(now) < new Date(entry.endsAt).getTime();
}

interface ReleaseDialogProps {
  entry: AgendaEntry;
  onClose: () => void;
  onReleased: (releasedAt: string, andBook: boolean) => void;
}

/**
 * «Libera il campo» (M5, bozza `libera-campo.html`): la striscia del campo mostra dove finisce la partita e da dove il
 * campo è libero per altri; due riquadri dicono le conseguenze. La prenotazione resta dovuta.
 */
export function ReleaseDialog({ entry, onClose, onReleased }: ReleaseDialogProps) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  // L'anteprima «libero dalle …» deve coincidere con quella che calcolerà il server: l'ora della bacheca può essere vecchia di un minuto.
  const now = useServerNowOnOpen();
  const release = useMutation({
    mutationFn: (andBook: boolean) => api.post<{ endsAt: string }>(`/api/staff/bookings/${entry.bookingId}/release`).then((r) => ({ r, andBook })),
    onSuccess: ({ r, andBook }) => { onReleased(r.endsAt, andBook); },
  });
  const start = new Date(entry.startsAt).getTime();
  const end = new Date(entry.endsAt).getTime();
  const from = Math.floor(start / HOUR) * HOUR;
  const to = from + 2 * HOUR;
  const pct = (ms: number) => `${(((Math.min(Math.max(ms, from), to) - from) / (to - from)) * 100).toFixed(2)}%`;
  const freeAt = releasePoint(now);
  const iso = (ms: number) => new Date(ms).toISOString();
  const who = entry.customerName ?? entry.label ?? '';
  const paid = entry.paymentState === 'paid';
  const status = paid ? t('status.paid') : t('status.noShow');

  return (
    <Modal title={t('release.title')} size="wide" onClose={onClose}>
      <p className="flex flex-wrap items-baseline gap-3.5">
        <b className="display text-[26px] normal-case">{entry.courtName}</b>
        <span className="text-lg font-bold">
          {who} · {format.range(entry.startsAt, entry.endsAt)} · {format.priceShort(entry.priceCents)}
        </span>
        <span className={`self-center rounded px-1.5 py-0.5 text-[12.5px] font-bold ${paid ? 'bg-free-bg text-free-fg' : 'bg-busy-fg text-white'}`}>{status}</span>
      </p>
      <div className="rounded-[14px] bg-brand px-[18px] pb-9 pt-3 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]" aria-hidden="true">
        <div className="relative h-[22px]">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`absolute font-display text-[17px] font-bold ${i === 0 ? '' : i === 2 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${i * 50}%` }}>
              {format.time(iso(from + i * HOUR)).replace(':00', '')}
            </span>
          ))}
        </div>
        <div className="relative h-[86px] rounded-md bg-board" style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(251,241,214,.42) 0 2px, transparent 2px 50%), repeating-linear-gradient(90deg, rgba(251,241,214,.13) 0 1px, transparent 1px 12.5%)' }}>
          <div className="pinned absolute bottom-2.5 top-3 rounded-l-md bg-busy-bg px-2 pt-2 font-display text-base font-bold leading-[1.12] text-busy-fg shadow-[inset_4px_0_0_var(--color-busy-fg)]" style={{ left: pct(start), width: `calc(${pct(freeAt)} - ${pct(start)})` }}>
            {who}
            <small className="block text-[13.5px] font-semibold">{format.range(entry.startsAt, iso(freeAt))}</small>
          </div>
          <div className="absolute bottom-2.5 top-3 rounded-r-md border-2 border-dashed border-gold bg-gold/15 px-2.5 pt-2 font-display text-base font-bold leading-[1.12] text-cream" style={{ left: pct(freeAt), width: `calc(${pct(end)} - ${pct(freeAt)})` }}>
            {t('release.freeFor')}
            <small className="block text-[13.5px] font-semibold">{t('release.fromTime', { time: format.time(iso(freeAt)) })}</small>
          </div>
          <div className="absolute -inset-y-1.5 z-[3] w-[3px] bg-gold" style={{ left: pct(now) }}>
            <span className="absolute -bottom-6 -left-[21px] rounded-[5px] bg-gold px-1.5 py-0.5 font-display text-sm font-bold text-gold-ink">{format.time(iso(now))}</span>
          </div>
        </div>
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div className="rounded-xl border-2 border-line bg-paper px-4 py-3">
          <div className="kicker">{t('release.courtKicker')}</div>
          <b className="display mt-1 block text-2xl normal-case">{t('release.freeFrom', { time: format.time(iso(freeAt)) })}</b>
          <p className="text-[15.5px]">{t('release.courtText')}</p>
        </div>
        <div className="rounded-xl border-2 border-line bg-paper px-4 py-3">
          <div className="kicker">{who}</div>
          {paid ? (
            <p className="mt-1 text-[15.5px]">{t('release.paidText')}</p>
          ) : (
            <>
              <b className="display mt-1 block text-2xl normal-case">{t('release.owes', { price: format.priceShort(entry.priceCents) })}</b>
              <p className="text-[15.5px]">{t('release.owesText', { time: format.time(iso(freeAt)) })}</p>
            </>
          )}
        </div>
      </div>
      {release.error ? <Alert>{errorText(release.error)}</Alert> : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-4">
        <Button variant="secondary" onClick={onClose}>
          {t('release.cancel')}
        </Button>
        <Button variant="danger" disabled={release.isPending} onClick={() => { release.mutate(false); }}>
          {t('release.confirm')}
        </Button>
        <Button disabled={release.isPending} onClick={() => { release.mutate(true); }}>
          {release.isPending ? t('common.wait') : t('release.confirmAndBook')}
        </Button>
      </div>
    </Modal>
  );
}
