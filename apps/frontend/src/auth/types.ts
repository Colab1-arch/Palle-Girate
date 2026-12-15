import type { LOCALES } from '@palle/shared';

export type Role = 'customer' | 'reception' | 'admin';

export interface AuthUser {
  id: string;
  role: Role;
  mustChangePassword: boolean;
  privacyPending: boolean;
  locale: (typeof LOCALES)[number];
}

export const STAFF_ROLES: readonly Role[] = ['reception', 'admin'];

export function isStaff(user: AuthUser | null): boolean {
  return user !== null && user.role !== 'customer';
}

/** Pagina iniziale di ogni ruolo dopo l'accesso: il socio vede subito i campi liberi (punto 7), il gestionale «Oggi». */
export function homePathFor(role: Role): string {
  return role === 'customer' ? '/' : '/gestionale';
}
