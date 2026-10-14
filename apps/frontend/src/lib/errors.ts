import type { TFunction } from 'i18next';
import { ApiError } from './api';

/** Messaggio in parole semplici per un errore dell'API: mai il codice tecnico. */
export function errorMessage(t: TFunction, error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'UNKNOWN';
  const fallback = t('errors.UNKNOWN');
  const general = t(`errors.${code}`, { defaultValue: fallback });
  const problem = error instanceof ApiError && code === 'WEAK_PASSWORD' ? error.details?.problem : undefined;
  if (typeof problem === 'string') return t(`errors.WEAK_PASSWORD_${problem}`, { defaultValue: general });
  return general;
}

/** Campi indicati dal server in un errore INVALID_INPUT (`details.fields`). */
export function invalidFields(error: unknown): string[] {
  if (!(error instanceof ApiError) || error.code !== 'INVALID_INPUT') return [];
  const fields = error.details?.fields;
  return Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string') : [];
}
