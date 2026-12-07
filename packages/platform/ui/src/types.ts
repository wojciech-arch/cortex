import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import type { Locale } from '@cortex/platform-core';

export interface AdminRoute {
  path: string;
  label: Record<Locale, string>;
  element: ReactNode;
}

export interface AppWeb {
  routes: RouteObject[];
  adminRoutes: AdminRoute[];
  locales: Record<Locale, () => Promise<Record<string, unknown>>>;
  welcomeNotice?: ComponentType;
  themeClass?: string;
  brand?: string;
  HeaderActions?: ComponentType;
  /** The app reads `#t=` at its index route, removes it from the URL, and claims it; Welcome then forwards the join token. */
  acceptsJoinToken?: boolean;
}
