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
export const adminMoveRequestSchema = bookingRequestSchema.extend({ reason: z.string().trim().min(1).max(500) }).strict();
export const bookingPriceChangeRequestSchema = z
  .object({ priceCents: z.number().int().min(0).max(10_000_000), note: z.string().trim().min(1).max(500) })
  .strict();
const ownerFields = { customerId: z.uuid().optional(), label: z.string().trim().min(1).max(120).optional() };
/** M1: durata libera con `endsAt` (a un quarto d'ora); `slotCount` resta come scorciatoia per N durate standard. */
export const specialBookingRequestSchema = z.object({
  courtId: z.uuid(),
  startsAt: isoInstantSchema,
  endsAt: isoInstantSchema.optional(),
  slotCount: z.number().int().min(1).max(20).optional(),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  priceNote: z.string().trim().max(500).optional(),
  ...ownerFields,
}).strict().refine((b) => (b.endsAt === undefined) !== (b.slotCount === undefined), {
  message: 'Serve la fine oppure il numero di durate standard',
});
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

export const DISPUTE_MESSAGE_MAX_LENGTH = 2000;
export const DISPUTE_NOTE_MAX_LENGTH = 1000;
export const disputeTypeSchema = z.enum(['dispute', 'support']);
export const disputeLinkKindSchema = z.enum(['booking', 'payment', 'strike']);
/** Al massimo un collegamento tra prenotazione, pagamento e strike (spec §5.2). */
export const disputeRequestSchema = z.object({
  type: disputeTypeSchema,
  message: z.string().trim().min(1).max(DISPUTE_MESSAGE_MAX_LENGTH),
  bookingId: z.uuid().nullish(),
  paymentId: z.uuid().nullish(),
  strikeId: z.uuid().nullish(),
}).strict().refine((d) => [d.bookingId, d.paymentId, d.strikeId].filter((id) => id != null).length <= 1, {
  message: 'Al massimo un collegamento',
});
export const disputeResolveSchema = z.object({
  outcome: z.enum(['accepted', 'rejected', 'closed']),
  note: z.string().trim().min(1).max(DISPUTE_NOTE_MAX_LENGTH),
  waive: z.boolean().optional(),
}).strict();
export const disputeListQuerySchema = z.object({ status: z.enum(['open', 'all']).default('open') }).strict();

export type DisputeRequest = z.infer<typeof disputeRequestSchema>;
export type DisputeResolveRequest = z.infer<typeof disputeResolveSchema>;
export type DisputeType = z.infer<typeof disputeTypeSchema>;
export type DisputeLinkKind = z.infer<typeof disputeLinkKindSchema>;

export interface CustomerDisputeDto {
  id: string;
  type: DisputeType;
  status: 'open' | 'accepted' | 'rejected' | 'closed';
  /** `null` solo dopo l'anonimizzazione dell'account. */
  message: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
  booking: { id: string; courtName: string; startsAt: string } | null;
}

export interface StaffDisputeDto extends CustomerDisputeDto {
  customer: { id: string; firstName: string; lastName: string };
  linkKind: DisputeLinkKind | null;
  /** Vero se il collegamento è uno strike attivo o un debito di prenotazione condonabile. */
  waivable: boolean;
}

/** Esito della richiesta di cancellazione dell'account: subito anonimizzato (con un debito aperto la richiesta è rifiutata con OPEN_DEBT). */
export type DeletionOutcome = { status: 'anonymized' };
