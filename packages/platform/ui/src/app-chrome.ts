import { createContext, useContext } from 'react';

export interface AppChrome {
  slug: string;
  isAdmin: boolean;
}

export const AppChromeContext = createContext<AppChrome>({ slug: '', isAdmin: false });

export function useAppChrome(): AppChrome {
  return useContext(AppChromeContext);
}
