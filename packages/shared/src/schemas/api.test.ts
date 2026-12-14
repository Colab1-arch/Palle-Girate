import { describe, expect, it } from 'vitest';
import { adminMoveRequestSchema, disputeRequestSchema, disputeResolveSchema } from './api.js';

const ID_A = '3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b';
const ID_B = '8a1d5c2e-7b3f-4c9a-9e10-2f4b6d8a0c1e';

describe('disputeRequestSchema', () => {
  it('accetta richieste senza collegamento o con un solo collegamento, e ripulisce il messaggio', () => {
    expect(disputeRequestSchema.parse({ type: 'support', message: '  Aiuto  ' })).toEqual({ type: 'support', message: 'Aiuto' });
    expect(disputeRequestSchema.parse({ type: 'dispute', message: 'x', bookingId: ID_A, paymentId: null }).bookingId).toBe(ID_A);
  });

  it('rifiuta due collegamenti, campi in più, messaggi vuoti o troppo lunghi', () => {
    expect(disputeRequestSchema.safeParse({ type: 'dispute', message: 'x', bookingId: ID_A, strikeId: ID_B }).success).toBe(false);
    expect(disputeRequestSchema.safeParse({ type: 'dispute', message: 'x', paymentId: ID_A, strikeId: ID_B }).success).toBe(false);
    expect(disputeRequestSchema.safeParse({ type: 'dispute', message: 'x', customerId: ID_A }).success).toBe(false);
    expect(disputeRequestSchema.safeParse({ type: 'dispute', message: '   ' }).success).toBe(false);
    expect(disputeRequestSchema.safeParse({ type: 'dispute', message: 'a'.repeat(2001) }).success).toBe(false);
    expect(disputeRequestSchema.safeParse({ type: 'altro', message: 'x' }).success).toBe(false);
  });
});

describe('disputeResolveSchema', () => {
  it('richiede esito e nota (1–1000 caratteri); il condono è facoltativo', () => {
    expect(disputeResolveSchema.parse({ outcome: 'accepted', note: ' ok ', waive: true })).toEqual({ outcome: 'accepted', note: 'ok', waive: true });
    expect(disputeResolveSchema.safeParse({ outcome: 'accepted' }).success).toBe(false);
    expect(disputeResolveSchema.safeParse({ outcome: 'accepted', note: 'a'.repeat(1001) }).success).toBe(false);
    expect(disputeResolveSchema.safeParse({ outcome: 'open', note: 'x' }).success).toBe(false);
  });
});

describe('adminMoveRequestSchema', () => {
  it('richiede campo, inizio e motivo (1–500 caratteri) e nient\'altro', () => {
    const body = { courtId: ID_A, startsAt: '2026-11-04T17:00:00Z', reason: ' Rete rotta ' };
    expect(adminMoveRequestSchema.parse(body)).toEqual({ courtId: ID_A, startsAt: new Date('2026-11-04T17:00:00Z'), reason: 'Rete rotta' });
    expect(adminMoveRequestSchema.safeParse({ ...body, reason: '   ' }).success).toBe(false);
    expect(adminMoveRequestSchema.safeParse({ ...body, reason: 'a'.repeat(501) }).success).toBe(false);
    expect(adminMoveRequestSchema.safeParse({ courtId: ID_A, startsAt: body.startsAt }).success).toBe(false);
    expect(adminMoveRequestSchema.safeParse({ ...body, customerId: ID_B }).success).toBe(false);
  });
});
