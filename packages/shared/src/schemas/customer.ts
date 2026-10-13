import { z } from 'zod';

export const LOCALES = ['it', 'en', 'de', 'fr'] as const;

const personName = z.string().trim().min(1).max(100);

export const customerProfileSchema = z.object({
  firstName: personName,
  lastName: personName,
  birthDate: z.iso
    .date()
    .refine((d) => d >= '1900-01-01' && d <= new Date().toISOString().slice(0, 10), 'Data di nascita non valida'),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  phone: z
    .string()
    .transform((s) => s.replace(/[\s.-]/g, ''))
    .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, 'Telefono non valido')),
  locale: z.enum(LOCALES),
});

export type CustomerProfile = z.output<typeof customerProfileSchema>;
export type CustomerProfileInput = z.input<typeof customerProfileSchema>;
