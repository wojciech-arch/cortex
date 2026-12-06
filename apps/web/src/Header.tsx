import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useChromeTheme } from '@cortex/platform-ui';
import { HeaderMenu } from './HeaderMenu';
import { useMe } from './useMe';

export function Header() {
  const me = useMe().data;
  const { headerApp } = useChromeTheme();
  const [error, setError] = useState<string | null>(null);
  const Actions = headerApp?.Actions;
  const logo = headerApp ? `url(/apps/${headerApp.slug}/icon.svg)` : undefined;

  return (
    <header className="border-b border-[var(--chrome-line,#e7e5e4)] bg-[var(--chrome-bg,#fafaf9)] px-4 py-2 text-sm text-[var(--chrome-ink,#1c1917)]">
      <div className="flex items-center gap-2">
        {headerApp?.brand ? (
          <Link to={`/${headerApp.slug}`} className="inline-flex min-h-11 items-center gap-2 font-medium tracking-wide focus-visible:outline focus-visible:outline-2">
            <span aria-hidden="true" className="inline-block h-7 w-7 bg-current" style={{ maskImage: logo, WebkitMaskImage: logo, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} />
            {headerApp.brand}
          </Link>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {me && Actions ? <Actions /> : null}
          <HeaderMenu onError={setError} />
        </div>
      </div>
      {error ? <p role="alert" className="mt-1 text-[color:var(--chrome-alert,#b91c1c)]">{error}</p> : null}
    </header>
  );
}
