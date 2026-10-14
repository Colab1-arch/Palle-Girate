import { useTranslation } from 'react-i18next';

export function BoardPage() {
  const { t } = useTranslation('public');
  return <h1 className="text-3xl font-bold">{t('board.title')}</h1>;
}
