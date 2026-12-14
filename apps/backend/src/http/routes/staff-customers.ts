import {
  cardBlockRequestSchema, customerSearchQuerySchema, noteRequestSchema, staffCreateCustomerSchema, strikeRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DomainError } from '../../domain/errors.js';
import { setTemporaryPassword } from '../../modules/accounts/service.js';
import { activateCard, blockCard, renewCard, replaceCard, unblockCard } from '../../modules/cards/service.js';
import { findCustomerByCardNumber, getCustomerOverview, listCustomerBookings, searchCustomers } from '../../modules/customers/queries.js';
import { createCustomerInPresence } from '../../modules/customers/service.js';
import { sendPaymentReminder } from '../../modules/payments/reminder.js';
import { getOpenDebt, settleAllDebts } from '../../modules/payments/service.js';
import { assignManualStrike } from '../../modules/strikes/service.js';
import { generateTemporaryPassword, hashPassword } from '../../security/password.js';
import { idParams, parse, requireActor } from '../validation.js';

const cardNumberParams = z.object({ number: z.string().regex(/^[0-9A-Za-z]{10}$/) }).strict();

export function staffCustomerRoutes(app: FastifyInstance): void {
  const access = { config: { access: 'staff' as const } };
  const adminAccess = { config: { access: 'admin' as const } };
  const strikes = { config: { access: 'staff' as const, feature: 'manual_strikes' as const } };
  const replaceCardAccess = { config: { access: 'staff' as const, feature: 'card_replacement' as const } };
  const { db, cipher } = app.deps;

  app.get('/api/staff/customers', access, (request) => searchCustomers(db, parse(customerSearchQuerySchema, request.query).q));

  app.get('/api/staff/customers/:id', access, async (request) => {
    const { id } = parse(idParams, request.params);
    const now = app.deps.now();
    const overview = await getCustomerOverview(db, cipher, id, now);
    return {
      ...overview,
      upcomingBookings: await listCustomerBookings(db, id, now, 'upcoming'),
      pastBookings: await listCustomerBookings(db, id, now, 'past', 20),
    };
  });

  app.get('/api/staff/cards/by-number/:number', access, async (request) => {
    const { number } = parse(cardNumberParams, request.params);
    const found = await findCustomerByCardNumber(db, number);
    if (!found) throw new DomainError('NOT_FOUND');
    return found;
  });

  app.post('/api/staff/customers', access, async (request, reply) => {
    const profile = parse(staffCreateCustomerSchema, request.body);
    const temporaryPassword = generateTemporaryPassword();
    const result = await createCustomerInPresence(app.deps, requireActor(request), { ...profile, passwordHash: await hashPassword(temporaryPassword) });
    return reply.code(201).send({
      customerId: result.customerId, cardNumber: result.cardNumber, cardValidUntil: result.cardValidUntil, temporaryPassword,
    });
  });

  app.post('/api/staff/customers/:id/temporary-password', access, async (request) => {
    const { id } = parse(idParams, request.params);
    return { temporaryPassword: await setTemporaryPassword(app.deps, requireActor(request), id) };
  });

  app.post('/api/staff/cards/:id/activate', access, async (request, reply) => {
    await activateCard(app.deps, requireActor(request), parse(idParams, request.params).id);
    return reply.code(204).send();
  });

  app.post('/api/staff/cards/:id/block', access, async (request, reply) => {
    const body = parse(cardBlockRequestSchema, request.body);
    await blockCard(app.deps, requireActor(request), parse(idParams, request.params).id, { reason: body.reason, note: body.note ?? null });
    return reply.code(204).send();
  });

  app.post('/api/staff/cards/:id/unblock', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    await unblockCard(app.deps, requireActor(request), parse(idParams, request.params).id, body.note ?? null);
    return reply.code(204).send();
  });

  app.post('/api/staff/cards/:id/renew', adminAccess, (request) =>
    renewCard(app.deps, requireActor(request), parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/replace-card', replaceCardAccess, (request) =>
    replaceCard(app.deps, requireActor(request), parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/strikes', strikes, async (request, reply) => {
    const body = parse(strikeRequestSchema, request.body);
    const result = await assignManualStrike(app.deps, requireActor(request), { customerId: parse(idParams, request.params).id, reason: body.reason });
    return reply.code(201).send(result);
  });

  app.get('/api/staff/customers/:id/debt', access, (request) => getOpenDebt(db, parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/settle', access, (request) =>
    settleAllDebts(app.deps, requireActor(request), parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/payment-reminder', adminAccess, (request) =>
    sendPaymentReminder(app.deps, requireActor(request), parse(idParams, request.params).id));
}
