import {
  priceRequestSchema, profilePatchRequestSchema, reasonRequestSchema, requiredNoteRequestSchema, settingsPatchRequestSchema,
  staffAccountRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { createStaffAccount, listStaffAccounts, setStaffAccountStatus, setTemporaryPassword } from '../../modules/accounts/service.js';
import { setCourtPrice } from '../../modules/courts/pricing.js';
import { getFullSettings, updateSettings } from '../../modules/courts/settings.js';
import { updateCustomerProfile } from '../../modules/customers/service.js';
import { voidPayment } from '../../modules/payments/service.js';
import { removeStrike, waiveBookingDebt } from '../../modules/strikes/service.js';
import { idParams, parse, requireActor } from '../validation.js';

export function adminRoutes(app: FastifyInstance): void {
  const access = { config: { access: 'admin' as const } };
  const staffAccounts = { config: { access: 'admin' as const, feature: 'reception' as const } };
  const priceHours = { config: { access: 'admin' as const, feature: 'price_hours' as const } };

  app.post('/api/admin/payments/:id/void', access, async (request, reply) => {
    const { reason } = parse(reasonRequestSchema, request.body);
    await voidPayment(app.deps, requireActor(request), { paymentId: parse(idParams, request.params).id, reason });
    return reply.code(204).send();
  });

  app.post('/api/admin/strikes/:id/remove', access, async (request, reply) => {
    const { note } = parse(requiredNoteRequestSchema, request.body);
    await removeStrike(app.deps, requireActor(request), { strikeId: parse(idParams, request.params).id, note });
    return reply.code(204).send();
  });

  app.post('/api/admin/bookings/:id/waive', access, (request) => {
    const { note } = parse(requiredNoteRequestSchema, request.body);
    return waiveBookingDebt(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note });
  });

  app.put('/api/admin/courts/:id/price', priceHours, async (request, reply) => {
    const { priceCents } = parse(priceRequestSchema, request.body);
    await setCourtPrice(app.deps, requireActor(request), parse(idParams, request.params).id, priceCents);
    return reply.code(204).send();
  });

  app.get('/api/admin/settings', access, () => getFullSettings(app.deps.db));

  app.patch('/api/admin/settings', priceHours, (request) =>
    updateSettings(app.deps, requireActor(request), parse(settingsPatchRequestSchema, request.body)));

  app.get('/api/admin/staff', staffAccounts, () => listStaffAccounts(app.deps.db));

  app.post('/api/admin/staff', staffAccounts, async (request, reply) =>
    reply.code(201).send(await createStaffAccount(app.deps, requireActor(request), parse(staffAccountRequestSchema, request.body))));

  for (const [action, status] of [['disable', 'disabled'], ['enable', 'active']] as const) {
    app.post(`/api/admin/staff/:id/${action}`, staffAccounts, async (request, reply) => {
      await setStaffAccountStatus(app.deps, requireActor(request), parse(idParams, request.params).id, status);
      return reply.code(204).send();
    });
  }

  app.post('/api/admin/staff/:id/temporary-password', staffAccounts, async (request) =>
    ({ temporaryPassword: await setTemporaryPassword(app.deps, requireActor(request), parse(idParams, request.params).id) }));

  app.patch('/api/admin/customers/:id', access, async (request, reply) => {
    await updateCustomerProfile(app.deps, requireActor(request), parse(idParams, request.params).id, parse(profilePatchRequestSchema, request.body));
    return reply.code(204).send();
  });
}
