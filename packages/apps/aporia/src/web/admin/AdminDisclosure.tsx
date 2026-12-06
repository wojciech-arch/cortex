import type { ReactNode } from 'react';

interface AdminDisclosureProps {
  title: string;
  titleId?: string;
  description?: string;
  children: ReactNode;
}

export function AdminDisclosure({ title, titleId, description, children }: AdminDisclosureProps) {
  return (
    <details className="max-w-2xl rounded-lg border bg-white">
      <summary className="min-h-11 cursor-pointer rounded-lg px-4 py-3 text-base hover:bg-stone-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        <span id={titleId} className="break-words font-medium">{title}</span>
        {description ? <span className="ml-2 text-sm text-stone-600">{description}</span> : null}
      </summary>
      <div className="space-y-3 border-t px-4 py-3">{children}</div>
    </details>
  );
}
