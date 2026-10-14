import type { ReactNode } from 'react';

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' }) {
  const colors = tone === 'error' ? 'border-busy-fg bg-busy-bg text-busy-fg' : 'border-brand bg-free-bg text-free-fg';
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border-2 px-4 py-3 text-base font-semibold ${colors}`}>
      {children}
    </p>
  );
}
