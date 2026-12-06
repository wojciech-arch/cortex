import type { ReactNode } from 'react';
import { useChromeTheme, useThemePreference } from '@cortex/platform-ui';

export function ChromeFrame({ children }: { children: ReactNode }) {
  const { themeClass } = useChromeTheme();
  const { resolved } = useThemePreference();
  return (
    <div className={themeClass ?? undefined} data-theme={themeClass ? resolved : undefined}>
      {children}
    </div>
  );
}
