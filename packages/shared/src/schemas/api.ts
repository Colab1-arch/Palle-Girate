import { z } from 'zod';
import { customerProfileSchema } from './customer.js';

export const PASSWORD_MAX_LENGTH = 128;

/** La politica completa (lunghezza minima, password comuni) la applica il server con un errore WEAK_PASSWORD esplicito. */
const passwordField = z.string().min(1).max(PASSWORD_MAX_LENGTH);

export const loginRequestSchema = z.object({ login: z.string().trim().min(1).max(254), password: passwordField }).strict();
export const registerRequestSchema = customerProfileSchema.extend({ password: passwordField }).strict();
export const changePasswordRequestSchema = z.object({ currentPassword: passwordField, newPassword: passwordField }).strict();

/** Istante ISO 8601 con fuso orario esplicito (Z o ±hh:mm): gli orari senza fuso sono ambigui e vengono rifiutati. */
export const isoInstantSchema = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
export const isoDateSchema = z.iso.date();

export const bookingRequestSchema = z.object({ courtId: z.uuid(), startsAt: isoInstantSchema }).strict();
export const profilePatchRequestSchema = customerProfileSchema.partial().strict();
export const bookingScopeSchema = z.enum(['upcoming', 'past']);

export const customerSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(100) }).strict();
export const staffCreateCustomerSchema = customerProfileSchema.strict();
export const cardBlockRequestSchema = z.object({ reason: z.enum(['lost', 'other']), note: z.string().trim().max(500).optional() }).strict();
export const noteRequestSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
export const strikeRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
