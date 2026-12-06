import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { AiPanel } from '../src/admin/AiPanel';
import { MembersPanel } from '../src/admin/MembersPanel';
import { PromptsPanel } from '../src/admin/PromptsPanel';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const wrap = (ui: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('MembersPanel', () => {
  it('asks for confirmation before removing a member', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me') return json({ user: { id: 'a', name: 'A', isSuperadmin: false, isAnonymous: false } });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json({ members: [{ userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member', canReset: true }], anonymousCount: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);
    wrap(<MembersPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń' }));
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Potwierdź usunięcie' }));
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(true));
  });
  it('shows app admins each role as text, since only the superadmin changes roles', async () => {
    const members = [{ userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member', canReset: true }, { userId: 'u2', name: 'Ewa', isAnonymous: false, role: 'admin', canReset: true }];
    const stubAs = (isSuperadmin: boolean) => vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      url === '/api/me' ? json({ user: { id: 'a', name: 'A', isSuperadmin, isAnonymous: false } }) : json({ members, anonymousCount: 0 })));
    stubAs(false);
    wrap(<MembersPanel slug="demo" />);
    await screen.findByText('Ewa');
    expect(screen.queryByLabelText('Rola: Ola')).toBeNull();
    expect(screen.queryByLabelText('Rola: Ewa')).toBeNull();
    expect(screen.getByText('admin')).toBeTruthy();
    cleanup();
    stubAs(true);
    wrap(<MembersPanel slug="demo" />);
    expect(await screen.findByLabelText('Rola: Ola')).toBeTruthy();
  });
  it('gives app admins reset and remove only on member rows, and the superadmin on every non-owner row', async () => {
    const members = [{ userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member', canReset: true }, { userId: 'u2', name: 'Ewa', isAnonymous: false, role: 'admin', canReset: true }];
    const stubAs = (isSuperadmin: boolean) => vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      url === '/api/me' ? json({ user: { id: 'a', name: 'A', isSuperadmin, isAnonymous: false } }) : json({ members, anonymousCount: 0 })));
    const rowOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement;
    const buttonsIn = (li: HTMLElement) => [...li.querySelectorAll('button')].map((b) => b.textContent);
    stubAs(false);
    wrap(<MembersPanel slug="demo" />);
    await screen.findByText('Ewa');
    expect(buttonsIn(rowOf('Ewa'))).toEqual([]);
    expect(buttonsIn(rowOf('Ola'))).toEqual(['Ustaw nowe hasło', 'Usuń']);
    cleanup();
    stubAs(true);
    wrap(<MembersPanel slug="demo" />);
    await screen.findByLabelText('Rola: Ewa');
    expect(buttonsIn(rowOf('Ewa'))).toEqual(['Ustaw nowe hasło', 'Usuń']);
  });
});

describe('MembersPanel reset visibility', () => {
  it('hides the reset on a row the server marks as not resettable, and keeps remove there', async () => {
    const members = [
      { userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member', canReset: false },
      { userId: 'u3', name: 'Iza', isAnonymous: false, role: 'member', canReset: true },
    ];
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      url === '/api/me' ? json({ user: { id: 'a', name: 'A', isSuperadmin: false, isAnonymous: false } }) : json({ members, anonymousCount: 0 })));
    wrap(<MembersPanel slug="demo" />);
    await screen.findByText('Iza');
    const buttonsIn = (name: string) => [...(screen.getByText(name).closest('li') as HTMLElement).querySelectorAll('button')].map((b) => b.textContent);
    expect(buttonsIn('Ola')).toEqual(['Usuń']);
    expect(buttonsIn('Iza')).toEqual(['Ustaw nowe hasło', 'Usuń']);
  });
});

describe('MembersPanel add-account form', () => {
  const stub = (isSuperadmin: boolean, accountResponse: () => Response = () => json({ userId: 'n' }, 201)) => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me') return json({ user: { id: 'a', name: 'A', isSuperadmin, isAnonymous: false } });
      if (init?.method === 'POST') return accountResponse();
      return json({ members: [], anonymousCount: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const posts = (m: ReturnType<typeof stub>) => m.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST');
  const fill = (password: string, confirm: string) => {
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'n@example.com' } });
    fireEvent.change(screen.getByLabelText('Imię'), { target: { value: 'N' } });
    fireEvent.change(screen.getByLabelText('Hasło (min. 12 znaków)'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Powtórz hasło'), { target: { value: confirm } });
  };

  it('shows app admins the form with the member role only, and touch-sized phone-first fields', async () => {
    stub(false);
    wrap(<MembersPanel slug="demo" />);
    const role = await screen.findByLabelText('Rola') as HTMLSelectElement;
    expect([...role.options].map((o) => o.value)).toEqual(['member']);
    for (const label of ['E-mail', 'Imię', 'Hasło (min. 12 znaków)', 'Powtórz hasło']) {
      expect(screen.getByLabelText(label).className).toMatch(/\bmin-h-11\b.*\btext-base\b|\btext-base\b.*\bmin-h-11\b/);
    }
    expect(screen.getByRole('button', { name: 'Dodaj konto' }).className).toMatch(/min-h-11/);
  });
  it('offers the admin role to the superadmin', async () => {
    stub(true);
    wrap(<MembersPanel slug="demo" />);
    const role = await screen.findByLabelText('Rola') as HTMLSelectElement;
    expect([...role.options].map((o) => o.value)).toEqual(['admin', 'member']);
  });
  it('blocks a mismatched confirmation and sends nothing', async () => {
    const m = stub(false);
    wrap(<MembersPanel slug="demo" />);
    await screen.findByLabelText('Rola');
    fill('another long pass', 'another long pasS');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj konto' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/nie są takie same/);
    expect(posts(m)).toHaveLength(0);
  });
  it('submits a matching password and tells the admin when an existing person was attached', async () => {
    const m = stub(false, () => json({ userId: 'n', attached: true }));
    wrap(<MembersPanel slug="demo" />);
    await screen.findByLabelText('Rola');
    fill('another long pass', 'another long pass');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj konto' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/obecne hasło/);
    expect(JSON.parse((posts(m)[0]![1] as RequestInit).body as string)).toEqual({ email: 'n@example.com', name: 'N', password: 'another long pass', role: 'member' });
  });
});

const ai = { tasks: [{ task: 'chat', tier: 'fast', description: 'd', provider: 'ollama', modelId: 'm', source: 'override' }], budgetUsd: 5, spentUsd: 0, usage: [] };

describe('AiPanel', () => {
  it('shows a loading state, keeps an unknown current provider selectable and rejects blank model ids', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => (init?.method === 'PUT' ? new Response(null, { status: 204 }) : json(ai)));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<AiPanel slug="demo" />);
    expect(screen.getByLabelText('ładowanie')).toBeTruthy();
    const provider = await screen.findByLabelText('Dostawca') as HTMLSelectElement;
    expect(provider.value).toBe('ollama');
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nadpisz' }));
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: ' gpt-x ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nadpisz' }));
    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');
      expect(JSON.parse((put![1] as RequestInit).body as string)).toMatchObject({ modelId: 'gpt-x' });
    });
  });

  it('names tasks and model sources in Polish, never by raw id or the English server description', async () => {
    await addAppNamespace('labelled', { pl: async () => ({ aiTasks: { reading: { label: 'Odczyt karty', description: 'Odczyt karty i dialog o jednej karcie' } } }), en: async () => ({}) }, 'pl');
    const row = (task: string, description: string) => ({ task, tier: 'trivial', description, provider: 'anthropic', modelId: 'm', source: 'default' });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({
      tasks: [row('reading', 'Card reading and dialog for one card'), row('_safety', 'Platform safety check on every user message')],
      budgetUsd: 5, spentUsd: 0, usage: [{ task: 'reading', calls: 6, costUsd: 0.001 }, { task: '_safety', calls: 6, costUsd: 0.001 }],
    })));
    wrap(<AiPanel slug="labelled" />);
    expect(await screen.findByText('Odczyt karty')).toBeTruthy();
    expect(screen.getByText('Odczyt karty i dialog o jednej karcie')).toBeTruthy();
    expect(screen.getByText('Kontrola bezpieczeństwa')).toBeTruthy();
    expect(screen.getAllByText('domyślny')).toHaveLength(2);
    expect(screen.getByText('Odczyt karty: 6 · $0.001')).toBeTruthy();
    expect(screen.getByText('Kontrola bezpieczeństwa: 6 · $0.001')).toBeTruthy();
    const text = document.body.textContent ?? '';
    for (const raw of ['Card reading', 'Platform safety', 'default', 'reading', '_safety']) expect(text).not.toContain(raw);
  });

  it('keeps inputs and buttons at 44 px and hints at 14 px or more', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(ai)));
    wrap(<AiPanel slug="demo" />);
    await screen.findByLabelText('Dostawca');
    const fields = [screen.getByLabelText(/Budżet/), screen.getByLabelText('Dostawca'), screen.getByLabelText('Model')];
    for (const f of fields) expect(f.className.split(' ')).toContain('min-h-11');
    for (const b of screen.getAllByRole('button')) expect(b.className.split(' ')).toContain('min-h-11');
    expect(document.querySelector('.text-xs')).toBeNull();
  });

  it('confirms a saved budget and clears a stale error on the next success', async () => {
    let puts = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return json(ai);
      puts += 1;
      return puts === 1 ? json({ code: 'bad-request', message: 'x' }, 400) : new Response(null, { status: 204 });
    }));
    wrap(<AiPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Zapisz' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));
    expect(await screen.findByText('Zapisano')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

const prompts = { prompts: [{ key: 'a', versions: [{ version: 1, body: 'A body', createdAt: '2026-12-05T00:00:00Z', active: true }] }, { key: 'b', versions: [{ version: 1, body: 'B body', createdAt: '2026-12-05T00:00:00Z', active: true }] }] };

describe('PromptsPanel', () => {
  it('shows test results under the tested prompt only and clears them when a new test fails', async () => {
    let tests = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
      if (!url.endsWith('/test')) return json(prompts);
      tests += 1;
      return tests === 1 ? json({ results: [{ scenarioId: 's', title: 'Scenario', kind: 'ok', text: 'result text' }] }) : json({ code: 'bad-request', message: 'x' }, 400);
    }));
    wrap(<PromptsPanel slug="demo" />);
    expect(screen.getByLabelText('ładowanie')).toBeTruthy();
    const buttons = await screen.findAllByRole('button', { name: 'Testuj na scenariuszach' });
    fireEvent.click(buttons[0]!);
    const found = await screen.findByText('result text');
    expect(found.closest('[data-prompt]')?.getAttribute('data-prompt')).toBe('a');
    fireEvent.click(buttons[1]!);
    await screen.findByRole('alert');
    expect(screen.queryByText('result text')).toBeNull();
  });
});

describe('MembersPanel password reset', () => {
  const stub = () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me') return json({ user: { id: 'a', name: 'A', isSuperadmin: true, isAnonymous: false } });
      if (init?.method === 'PUT') return new Response(null, { status: 204 });
      return json({ members: [{ userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member', canReset: true }, { userId: 'o', name: 'Owner', isAnonymous: false, role: 'owner', canReset: false }], anonymousCount: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const puts = (m: ReturnType<typeof stub>) => m.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');

  it('offers the reset only for non-owner rows, with a touch-sized phone-first trigger', async () => {
    stub();
    wrap(<MembersPanel slug="demo" />);
    const triggers = await screen.findAllByRole('button', { name: 'Ustaw nowe hasło' });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]?.className).toMatch(/min-h-11/);
  });
  it('blocks a mismatched confirmation and sends nothing', async () => {
    const m = stub();
    wrap(<MembersPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ustaw nowe hasło' }));
    const [pw, confirm] = [screen.getAllByLabelText('Hasło (min. 12 znaków)')[0]!, screen.getAllByLabelText('Powtórz hasło')[0]!];
    fireEvent.change(pw, { target: { value: 'brand new password' } });
    fireEvent.change(confirm, { target: { value: 'brand new passworD' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/nie są takie same/);
    expect(puts(m)).toHaveLength(0);
  });
  it('sends the new password to the member endpoint and confirms', async () => {
    const m = stub();
    wrap(<MembersPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ustaw nowe hasło' }));
    fireEvent.change(screen.getAllByLabelText('Hasło (min. 12 znaków)')[0]!, { target: { value: 'brand new password' } });
    fireEvent.change(screen.getAllByLabelText('Powtórz hasło')[0]!, { target: { value: 'brand new password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }));
    await waitFor(() => expect(puts(m)).toHaveLength(1));
    expect(puts(m)[0]?.[0]).toBe('/api/admin/apps/demo/members/u1/password');
    expect(JSON.parse(String((puts(m)[0]?.[1] as RequestInit).body))).toEqual({ password: 'brand new password' });
    expect((await screen.findByRole('status')).textContent).toMatch(/Hasło zmienione/);
  });
});
