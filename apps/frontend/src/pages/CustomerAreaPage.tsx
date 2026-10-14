import { useTranslation } from 'react-i18next';

export function CustomerAreaPage() {
  const { t } = useTranslation('public');
  return <h1 className="text-3xl font-bold">{t('area.title')}</h1>;
}
