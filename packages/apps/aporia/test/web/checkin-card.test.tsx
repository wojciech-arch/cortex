import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { CheckinCard } from '../../src/web/components/CheckinCard';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(cleanup);

describe('CheckinCard', () => {
  it('sets the move, the note label and the note field at 16 px', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ul><CheckinCard c={{ sessionId: 's1', positionIdx: 0, cardName: 'KONSTRUKCJA', move: 'Zrób jeden krok', dueAt: '' }} /></ul>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Zrób jeden krok').closest('p')?.className).toContain('text-base');
    expect(screen.getByText(aporiaPl.checkin.note).closest('label')?.className).toContain('text-base');
    expect(screen.getByRole('textbox').className).toContain('text-base');
  });
});
