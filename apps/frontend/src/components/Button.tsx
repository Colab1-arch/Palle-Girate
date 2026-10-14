import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';

const base =
  'inline-flex min-h-11 items-center justify-center rounded-lg border-2 border-brand px-5 py-2 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60';
const variants: Record<Variant, string> = {
  primary: 'bg-brand text-cream hover:bg-brand/90',
  secondary: 'bg-cream text-brand hover:bg-sage/30',
};

/** Classi di un pulsante: servono anche per i link che devono sembrare pulsanti. */
export function buttonClasses(variant: Variant = 'primary'): string {
  return `${base} ${variants[variant]}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ variant = 'primary', type = 'button', className = '', ...props }: ButtonProps) {
  return <button type={type} className={`${buttonClasses(variant)} ${className}`.trim()} {...props} />;
}
