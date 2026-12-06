import { useEffect } from 'react';
import { useChromeTheme, type AppWeb } from '@cortex/platform-ui';

type Loader = () => Promise<{ default: AppWeb }>;

/**
 * Dresses a platform page that belongs to an app (join, restore) in that app's theme class and header brand.
 * No header actions and no admin entry: the visitor is not signed in to the app yet. Cleared on unmount, like AppRoutes.
 */
export function useAppTheme(apps: Readonly<Record<string, Loader>>, slug: string): void {
  const { setThemeClass, setHeaderApp } = useChromeTheme();
  useEffect(() => {
    const load = apps[slug];
    if (!load) return undefined;
    let live = true;
    load()
      .then((m) => {
        if (!live) return;
        setThemeClass(m.default.themeClass ?? null);
        setHeaderApp({ slug, isAdmin: false, brand: m.default.brand });
      })
      // A failed app bundle leaves the page in the neutral look; the page itself still works without it.
      .catch((e: unknown) => { console.warn(JSON.stringify({ event: 'app-theme-load-failed', slug, error: e instanceof Error ? e.message : String(e) })); });
    return () => {
      live = false;
      setThemeClass(null);
      setHeaderApp(null);
    };
  }, [apps, slug, setThemeClass, setHeaderApp]);
}
