import { describe, expect, it } from 'vitest';
import { customerProfileSchema } from './customer.js';

const valid = {
  firstName: ' Giulia ',
  lastName: 'Bianchi',
  birthDate: '1995-04-12',
  email: ' Giulia.Bianchi@Example.test ',
  phone: '+39 333 123-4567',
  locale: 'it',
};

describe('customerProfileSchema', () => {
  it('normalizza nome, email e telefono', () => {
    expect(customerProfileSchema.parse(valid)).toEqual({
      firstName: 'Giulia',
      lastName: 'Bianchi',
      birthDate: '1995-04-12',
      email: 'giulia.bianchi@example.test',
      phone: '+393331234567',
      locale: 'it',
    });
  });

  it('rifiuta dati non validi', () => {
    for (const patch of [
      { firstName: '' },
      { email: 'non-una-email' },
      { phone: '12ab' },
      { birthDate: '2999-01-01' },
      { birthDate: '1990-02-30' },
      { locale: 'es' },
    ]) {
      expect(customerProfileSchema.safeParse({ ...valid, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });
});
