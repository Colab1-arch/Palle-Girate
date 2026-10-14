import dePublic from './locales/de/public.json';
import enPublic from './locales/en/public.json';
import frPublic from './locales/fr/public.json';
import itPublic from './locales/it/public.json';
import itStaff from './locales/it/staff.json';

/** `public`: bacheca, accesso, registrazione e area cliente (4 lingue). `staff`: gestionale (solo italiano, D23). */
export const resources = {
  it: { public: itPublic, staff: itStaff },
  en: { public: enPublic },
  de: { public: dePublic },
  fr: { public: frPublic },
} as const;
