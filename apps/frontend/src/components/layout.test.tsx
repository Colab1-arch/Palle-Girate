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

  it('sul telefono l\'intestazione scorre con la pagina e la lingua resta etichettata', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability?days=15': { body: AVAILABILITY },
      'GET /api/public/info': { body: INFO },
    });
    renderApp('/');
    const header = await screen.findByRole('banner');
    // Fissa in alto solo da `sm` in su: sul telefono non toglie spazio alla bacheca.
    expect(header).not.toHaveClass('sticky');
    expect(header).toHaveClass('sm:sticky');
    expect(within(header).getByRole('combobox', { name: 'Lingua' })).toBeInTheDocument();
  });

  it('la finestra di dialogo non usa bordi spessi', () => {
    render(
      <Modal title="Prova" onClose={() => undefined}>
        <p>Contenuto</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Prova' })).not.toHaveClass('border-2');
  });

  it('una finestra più alta dello schermo si scorre fino al titolo', () => {
    render(
      <Modal title="Prova" onClose={() => undefined}>
        <p>Contenuto</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Prova' });
    // In basso sul telefono e al centro da `sm` con i margini automatici: allineata con items-end o items-center,
    // la parte che non ci sta finirebbe sopra lo schermo, dove lo scorrimento non arriva.
    expect(dialog).toHaveClass('mt-auto', 'sm:mb-auto');
    expect(dialog.parentElement).toHaveClass('overflow-y-auto');
    expect(dialog.parentElement).not.toHaveClass('items-end');
    expect(dialog.parentElement).not.toHaveClass('sm:items-center');
  });
});
