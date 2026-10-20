import { useAreaTranslation } from '../auth/useAreaTranslation';
import { useFormatters } from '../lib/useFormatters';

interface DayPickerProps {
  /** Date locali `YYYY-MM-DD`; la prima è oggi. */
  dates: readonly string[];
  selected: string;
  onSelect: (date: string) => void;
}

const pill =
  'flex min-h-11 shrink-0 flex-col items-center justify-center whitespace-nowrap rounded-full px-4 py-1.5 text-base font-semibold leading-tight shadow-card transition duration-150 ease-soft active:scale-[0.98]';

/** Giorni come pillole in una barra scorrevole in orizzontale su telefono. Il giorno scelto è pieno e ha `aria-pressed`. */
export function DayPicker({ dates, selected, onSelect }: DayPickerProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  // La barra che scorre taglia anche in verticale: pt-2 e pb-3 lasciano spazio all'ombra e al contorno del focus.
  return (
    <div role="group" aria-label={t('board.chooseDay')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pt-2 pb-3">
      {dates.map((date, index) => (
        <button
          key={date}
          type="button"
          aria-pressed={date === selected}
          className={`${pill} ${date === selected ? 'bg-brand text-cream' : 'bg-surface text-brand hover:bg-sage/20'}`}
          onClick={() => { onSelect(date); }}
        >
          {index === 0 ? <span>{t('board.today')}</span> : null}
          <span>{format.dayShort(date)}</span>
        </button>
      ))}
    </div>
  );
}
