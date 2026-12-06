import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'danger';
const styles: Record<Variant, string> = {
  primary: 'bg-[var(--ui-primary-bg,#1c1917)] text-[color:var(--ui-primary-ink,#fafaf9)] hover:bg-[var(--ui-primary-hover-bg,#44403c)]',
  secondary: 'bg-transparent text-[color:var(--ui-secondary-ink,#44403c)] ring-1 ring-[var(--ui-secondary-line,#d6d3d1)] hover:bg-[var(--ui-secondary-hover-bg,#f5f5f4)]',
  danger: 'bg-[var(--ui-danger-bg,#b91c1c)] text-[color:var(--ui-danger-ink,#ffffff)] hover:bg-[var(--ui-danger-hover-bg,#991b1b)]',
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={`min-h-11 rounded-md px-4 py-2 text-base font-medium disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${styles[variant]} ${className}`} {...props} />;
}
