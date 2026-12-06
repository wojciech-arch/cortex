import type { ReactNode } from 'react';

export function Page({ title, className = '', children }: { title?: string; /** Extra classes for the page container, e.g. a wider `md:max-w-5xl`. */ className?: string; children: ReactNode }) {
  return (
    <main className={`mx-auto max-w-3xl px-4 py-8 ${className}`.trim()}>
      {title ? <h1 className="mb-6 font-[family-name:var(--ui-font-heading,ui-serif,Georgia,Cambria,'Times_New_Roman',Times,serif)] text-3xl tracking-wide">{title}</h1> : null}
      {children}
    </main>
  );
}
