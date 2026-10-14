import { useAreaTranslation } from '../auth/useAreaTranslation';
import { useFormatters } from '../lib/useFormatters';
import { Button } from './Button';

interface DayPickerProps {
  /** Date locali `YYYY-MM-DD`; la prima è oggi. */
  dates: readonly string[];
  selected: string;
  onSelect: (date: string) => void;
}

/** Pulsanti dei giorni, scorrevoli in orizzontale su telefono. */
export function DayPicker({ dates, selected, onSelect }: DayPickerProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  return (
    <div role="group" aria-label={t('board.chooseDay')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
      {dates.map((date, index) => (
        <Button
          key={date}
          variant={date === selected ? 'primary' : 'secondary'}
          aria-pressed={date === selected}
          className="shrink-0 flex-col whitespace-nowrap leading-tight"
          onClick={() => { onSelect(date); }}
        >
          {index === 0 ? <span className="text-sm">{t('board.today')}</span> : null}
          <span>{format.dayShort(date)}</span>
        </Button>
      ))}
    </div>
  );
}
