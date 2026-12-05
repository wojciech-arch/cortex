import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { initI18n } from '@cortex/platform-i18n';
import { CrisisScreen } from '../src/components/CrisisScreen';

describe('CrisisScreen', () => {
  it('shows the Polish crisis helpline', async () => {
    await initI18n('pl');
    render(<CrisisScreen />);
    expect(screen.getByRole('alert').textContent).toContain('116 123');
  });
});
