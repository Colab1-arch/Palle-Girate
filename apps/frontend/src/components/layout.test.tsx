import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, INFO } from '../test/fixtures';
import { ME_ANONYMOUS, mockApi, renderApp } from '../test/render';
import { Modal } from './Modal';

describe('intestazione e componenti comuni', () => {
  it('da ospite l\'intestazione ha un solo collegamento per entrare', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability?days=15': { body: AVAILABILITY },
      'GET /api/public/info': { body: INFO },
    });
    renderApp('/');
    const nav = await screen.findByRole('navigation', { name: 'Menu principale' });
    expect(await within(nav).findByRole('link', { name: 'Accedi' })).toHaveAttribute('href', '/accedi');
    // La registrazione si raggiunge dalla pagina di accesso: in alto resta una sola voce.
    expect(within(nav).queryByRole('link', { name: 'Registrati' })).not.toBeInTheDocument();
  });

  it('la finestra di dialogo non usa bordi spessi', () => {
    render(
      <Modal title="Prova" onClose={() => undefined}>
        <p>Contenuto</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Prova' })).not.toHaveClass('border-2');
  });
});
