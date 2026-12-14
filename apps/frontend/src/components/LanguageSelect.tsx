import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { offeredLocales, useFeature } from '../features/FeaturesContext';

export function LanguageSelect() {
  const { t, i18n } = useTranslation('public');
  const id = useId();
  const extraLanguages = useFeature('extra_languages');
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="font-semibold">
        {t('nav.language')}
      </label>
      <select
        id={id}
        value={i18n.resolvedLanguage}
        onChange={(event) => void i18n.changeLanguage(event.target.value)}
        className="min-h-11 rounded-lg border-2 border-brand bg-white px-2 text-base text-brand"
      >
        {offeredLocales(extraLanguages).map((lng) => (
          <option key={lng} value={lng}>
            {t(`languages.${lng}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
