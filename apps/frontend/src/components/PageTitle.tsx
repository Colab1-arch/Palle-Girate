import type { ReactNode } from 'react';

interface PageTitleProps {
  title: string;
  /** Riga piccola sopra il titolo (fuori dal titolo, così il nome della pagina resta pulito). */
  kicker?: ReactNode;
  /** Testo accanto al titolo, sulla stessa riga (per esempio la data in «Oggi»). */
  aside?: ReactNode;
  size?: 'lg' | 'md';
}

/** Titolo della pagina in Saira maiuscolo (DESIGN.md, «Display»). */
export function PageTitle({ title, kicker, aside, size = 'lg' }: PageTitleProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {kicker ? <p className="text-base font-bold text-moss">{kicker}</p> : null}
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h1 className={`display ${size === 'lg' ? 'text-4xl' : 'text-[34px]'}`}>{title}</h1>
        {aside ? <span className="text-[17px] font-bold text-moss">{aside}</span> : null}
      </div>
    </div>
  );
}
