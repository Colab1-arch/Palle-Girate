import { useQuery } from '@tanstack/react-query';
import { FEATURES, LOCALES, type FeatureName } from '@palle/shared';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Loading } from '../components/Loading';
import { api } from '../lib/api';

export type Locale = (typeof LOCALES)[number];

interface FeaturesValue {
  ready: boolean;
  enabled: ReadonlySet<FeatureName>;
}

const FeaturesContext = createContext<FeaturesValue | null>(null);

const FEATURES_KEY = ['public', 'features'] as const;

async function fetchFeatures(): Promise<FeatureName[]> {
  const { enabled } = await api.get<{ enabled: FeatureName[] }>('/api/public/features');
  return enabled.filter((name) => FEATURES.includes(name));
}

/** Lingua da mostrare: tedesco e francese solo con `extra_languages`, altrimenti inglese. */
export function effectiveLocale(locale: Locale, extraLanguages: boolean): Locale {
  return !extraLanguages && (locale === 'de' || locale === 'fr') ? 'en' : locale;
}

/** Lingue che l'interfaccia offre nelle scelte della lingua. */
export function offeredLocales(extraLanguages: boolean): readonly Locale[] {
  return extraLanguages ? LOCALES : LOCALES.filter((lng) => lng !== 'de' && lng !== 'fr');
}

/** Carica una volta quali funzioni in più sono accese; se la richiesta fallisce restano tutte spente. */
export function FeaturesProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const query = useQuery({ queryKey: FEATURES_KEY, queryFn: fetchFeatures, retry: false, staleTime: Infinity });
  const ready = !query.isPending;
  const value = useMemo<FeaturesValue>(() => ({ ready, enabled: new Set(query.data ?? []) }), [ready, query.data]);

  // Con le lingue in più spente chi arriva in tedesco o francese (per esempio dal browser) vede l'inglese.
  const language = i18n.resolvedLanguage;
  const extraLanguages = value.enabled.has('extra_languages');
  useEffect(() => {
    if (!ready || language === undefined) return;
    const target = effectiveLocale(language as Locale, extraLanguages);
    if (target !== language) void i18n.changeLanguage(target);
  }, [ready, language, extraLanguages, i18n]);

  return <FeaturesContext value={value}>{children}</FeaturesContext>;
}

function useFeaturesValue(): FeaturesValue {
  const value = useContext(FeaturesContext);
  if (!value) throw new Error('useFeature va usato dentro FeaturesProvider');
  return value;
}

export function useFeature(name: FeatureName): boolean {
  return useFeaturesValue().enabled.has(name);
}

export function useFeaturesReady(): boolean {
  return useFeaturesValue().ready;
}

/** Route accessibile solo con la funzione accesa: altrimenti si torna alla bacheca. */
export function RequireFeature({ name }: { name: FeatureName }) {
  const ready = useFeaturesReady();
  const on = useFeature(name);
  if (!ready) return <Loading />;
  return on ? <Outlet /> : <Navigate to="/" replace />;
}
