import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getInitialLocale, initI18n } from '@cortex/platform-i18n';
import { App } from './App';
import './index.css';

const locale = getInitialLocale();
document.documentElement.lang = locale;
await initI18n(locale);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /></BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
