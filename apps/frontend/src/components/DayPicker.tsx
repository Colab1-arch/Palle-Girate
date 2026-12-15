import { TIME_ZONE } from '@palle/shared';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { useDisplayLanguage, useFormatters } from '../lib/useFormatters';

interface DayPickerProps {
  /** Date locali `YYYY-MM-DD`; la prima è oggi. */
  dates: readonly string[];
  selected: string;
  onSelect: (date: string) => void;
}

/** Caselle dei giorni (bozza della bacheca): giorno della settimana e numero; quello scelto in oro chiaro. */
export function DayPicker({ dates, selected, onSelect }: DayPickerProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const lng = useDisplayLanguage();
  const weekday = new Intl.DateTimeFormat(lng, { weekday: 'short', timeZone: TIME_ZONE });
  const dayNumber = new Intl.DateTimeFormat(lng, { day: 'numeric', timeZone: TIME_ZONE });
  return (
    <div role="group" aria-label={t('board.chooseDay')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
      {dates.map((date, index) => {
        const noon = new Date(`${date}T12:00:00Z`);
        const on = date === selected;
        return (
          <button
            key={date}
            type="button"
            aria-pressed={on}
            aria-label={format.dayOfDate(date)}
            onClick={() => { onSelect(date); }}
            className={`flex min-h-11 min-w-[62px] shrink-0 flex-col items-center rounded-[10px] border-2 px-2 py-1 font-bold leading-tight ${on ? 'chosen text-brand' : 'border-brand bg-white hover:bg-paper'}`}
          >
            <span className="text-[13px]">{index === 0 ? t('board.today') : weekday.format(noon)}</span>
            <b className="font-display text-xl font-extrabold">{dayNumber.format(noon)}</b>
          </button>
        );
      })}
    </div>
  );
}
