import { LOCALES } from '@palle/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

export function LanguageSelect() {
  const { t, i18n } = useTranslation('public');
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      {/* Sul telefono l'etichetta è solo per i lettori di schermo: il menu a tendina mostra già la lingua scelta. */}
      <label htmlFor={id} className="font-semibold max-sm:sr-only">
        {t('nav.language')}
      </label>
      <select
        id={id}
        value={i18n.resolvedLanguage}
        onChange={(event) => void i18n.changeLanguage(event.target.value)}
        className="min-h-11 rounded-xl bg-white px-3 text-base text-brand ring-1 ring-line/20 transition-shadow duration-150 ease-soft focus:ring-2 focus:ring-brand"
      >
        {LOCALES.map((lng) => (
          <option key={lng} value={lng}>
            {t(`languages.${lng}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
