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

export const staffBookingRequestSchema = bookingRequestSchema.extend({ customerId: z.uuid() }).strict();
const ownerFields = { customerId: z.uuid().optional(), label: z.string().trim().min(1).max(120).optional() };
export const specialBookingRequestSchema = z.object({
  courtId: z.uuid(),
  startsAt: isoInstantSchema,
  slotCount: z.number().int().min(1).max(20),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  priceNote: z.string().trim().max(500).optional(),
  ...ownerFields,
}).strict();
export const seriesRequestSchema = z.object({
  courtId: z.uuid(),
  weekday: z.number().int().min(1).max(7),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  slotCount: z.number().int().min(1).max(20),
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  skipDates: z.array(isoDateSchema).max(60).optional(),
  ...ownerFields,
}).strict();
export const closureRequestSchema = z.object({
  courtId: z.uuid(), startsAt: isoInstantSchema, endsAt: isoInstantSchema, reason: z.string().trim().min(1).max(500),
}).strict();
export const agendaQuerySchema = z.object({ date: isoDateSchema }).strict();

export const reasonRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const requiredNoteRequestSchema = z.object({ note: z.string().trim().min(1).max(500) }).strict();
export const priceRequestSchema = z.object({ priceCents: z.number().int().min(0).max(1_000_000) }).strict();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const settingsPatchRequestSchema = z.object({
  hours: z.object({ open: hhmm, close: hhmm }).strict().optional(),
  rules: z.object({
    cancellationWindowMinutes: z.number().int().min(1).max(2880).optional(),
    bookingHorizonDays: z.number().int().min(1).max(60).optional(),
    maxActiveBookings: z.number().int().min(1).max(20).optional(),
    strikeBlockThreshold: z.number().int().min(1).max(10).optional(),
  }).strict().optional(),
}).strict();
export const staffAccountRequestSchema = z.object({ login: z.string().trim().min(3).max(32) }).strict();
