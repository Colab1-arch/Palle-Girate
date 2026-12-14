import i18n, { type TFunction } from 'i18next';
import { ApiError } from './api';
import { createFormatters } from './format';
import { centsToEuroText } from './money';

/** Valori da inserire nel testo: `validUntil` come data nella lingua di `t`, `amount` come importo (da `openDebtCents`). */
function detailValues(t: TFunction, error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const lng = (t as TFunction & { lng?: string }).lng ?? i18n.resolvedLanguage ?? 'it';
  const values: Record<string, string> = {};
  const { validUntil, openDebtCents } = error.details ?? {};
  if (typeof validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(validUntil)) values.validUntil = createFormatters(lng).shortDate(validUntil);
  if (typeof openDebtCents === 'number') values.amount = centsToEuroText(openDebtCents);
  return values;
}

/** Messaggio in parole semplici per un errore dell'API: mai il codice tecnico. */
export function errorMessage(t: TFunction, error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'UNKNOWN';
  const fallback = t('errors.UNKNOWN');
  const general = t(`errors.${code}`, { defaultValue: fallback, ...detailValues(t, error) });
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
