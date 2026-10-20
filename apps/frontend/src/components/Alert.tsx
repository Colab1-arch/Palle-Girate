import type { ReactNode } from 'react';

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' }) {
  // Scheda tenue con la tinta del tono; un filo dello stesso colore la stacca dallo sfondo senza bordo spesso.
  const colors = tone === 'error' ? 'bg-busy-bg text-busy-fg' : 'bg-free-bg text-free-fg';
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-base font-semibold ring-1 ring-current/15 ring-inset ${colors}`}>
      {children}
    </p>
  );
}
