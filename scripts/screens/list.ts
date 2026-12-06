/** `member` is a guest: an anonymous phrase holder who joined through a share link. `named-member` signs in with an email account. */
export type ScreenRole = 'signed-out' | 'member' | 'named-member' | 'app-admin' | 'superadmin';

export interface Screen {
  id: string;
  /** Route pattern; `:id` is replaced with the session id named by `setup` at capture time. */
  route: string;
  role: ScreenRole;
  state: string;
  /** Name of a step in run.ts that prepares the page (a seeded session, an expanded section, a picked language). */
  setup?: string;
}

export const screens: readonly Screen[] = [
  { id: 'home-signed-out', route: '/aporia', role: 'signed-out', state: 'signed out landing with the public manifest' },
  { id: 'start-signed-out', route: '/aporia/start', role: 'signed-out', state: 'signed out' },
  { id: 'session-signed-out', route: '/aporia/s/:id', role: 'signed-out', state: 'signed out, session link', setup: 'session-fresh' },
  { id: 'journal-signed-out', route: '/aporia/journal', role: 'signed-out', state: 'signed out' },
  { id: 'journal-entry-signed-out', route: '/aporia/journal/:id', role: 'signed-out', state: 'signed out, journal link', setup: 'session-closed' },
  { id: 'platform-home-signed-out', route: '/', role: 'signed-out', state: 'signed out, redirected to no-access' },
  { id: 'login', route: '/login', role: 'signed-out', state: 'sign-in form' },
  { id: 'no-access', route: '/no-access', role: 'signed-out', state: 'no access page' },
  { id: 'welcome-no-token', route: '/aporia/welcome', role: 'signed-out', state: 'link without a token' },
  { id: 'welcome-with-token', route: '/aporia/welcome', role: 'signed-out', state: 'valid join link, phrase shown', setup: 'welcome-token' },
  { id: 'restore', route: '/aporia/restore', role: 'signed-out', state: 'restore form' },

  { id: 'home-member', route: '/aporia', role: 'member', state: 'home with an open session to continue' },
  { id: 'start-empty', route: '/aporia/start', role: 'member', state: 'empty situation, draw disabled' },
  { id: 'start-filled', route: '/aporia/start', role: 'member', state: 'situation written, spread chosen', setup: 'start-filled' },
  { id: 'session-before-reveal', route: '/aporia/s/:id', role: 'member', state: 'three cards face down', setup: 'session-fresh' },
  { id: 'session-after-reveal', route: '/aporia/s/:id', role: 'member', state: 'cards revealed, dialog not started', setup: 'session-revealed' },
  { id: 'session-dialog', route: '/aporia/s/:id', role: 'member', state: 'dialog with fake replies', setup: 'session-dialog' },
  { id: 'session-closed', route: '/aporia/s/:id', role: 'member', state: 'closed session, read only', setup: 'session-closed' },
  { id: 'journal', route: '/aporia/journal', role: 'member', state: 'list of past sessions' },
  { id: 'journal-entry', route: '/aporia/journal/:id', role: 'member', state: 'closed session with insight', setup: 'session-closed' },
  { id: 'journal-entry-archived', route: '/aporia/journal/:id', role: 'member', state: 'past session that drew a card archived since', setup: 'session-closed-archived' },
  { id: 'platform-home-member', route: '/', role: 'member', state: 'catalogue' },
  { id: 'admin-denied', route: '/aporia/admin', role: 'member', state: 'member without the admin role' },

  { id: 'admin-members', route: '/aporia/admin', role: 'app-admin', state: 'members tab' },
  { id: 'admin-links', route: '/aporia/admin/links', role: 'app-admin', state: 'share links tab' },
  { id: 'admin-ai', route: '/aporia/admin/ai', role: 'app-admin', state: 'AI models and budget' },
  { id: 'admin-prompts', route: '/aporia/admin/prompts', role: 'app-admin', state: 'persona prompt versions' },
  { id: 'admin-cards', route: '/aporia/admin/cards', role: 'app-admin', state: 'deck list' },
  { id: 'admin-cards-archived', route: '/aporia/admin/cards', role: 'app-admin', state: 'archived card section open', setup: 'expand-archived' },
  { id: 'admin-cards-translation-picker', route: '/aporia/admin/cards', role: 'app-admin', state: 'card editor with the translation picker on English', setup: 'card-translation' },
  { id: 'admin-rules', route: '/aporia/admin/rules', role: 'app-admin', state: 'safeguards and rules' },
  { id: 'admin-rules-archived', route: '/aporia/admin/rules', role: 'app-admin', state: 'archived rule section open', setup: 'expand-archived' },
  { id: 'admin-spreads', route: '/aporia/admin/spreads', role: 'app-admin', state: 'spreads list with a three-position draft' },
  { id: 'admin-spreads-archived', route: '/aporia/admin/spreads', role: 'app-admin', state: 'archived items open', setup: 'expand-archived' },
  { id: 'admin-settings', route: '/aporia/admin/settings', role: 'app-admin', state: 'limits and main language' },
  { id: 'admin-stats', route: '/aporia/admin/stats', role: 'app-admin', state: 'usage statistics' },

  { id: 'spread-board-face-down', route: '/aporia/s/:id', role: 'member', state: 'three-card spread, all cards face down (desktop row, phone stack)', setup: 'session-spread-down' },
  { id: 'spread-board-selected', route: '/aporia/s/:id', role: 'member', state: 'three-card spread, one card revealed and selected, detail panel under the row (phone: stacked list)', setup: 'session-spread-one' },

  { id: 'header-menu-guest', route: '/aporia', role: 'member', state: 'header menu open for a guest (Gość)', setup: 'open-menu' },
  { id: 'header-menu-member', route: '/aporia', role: 'named-member', state: 'header menu open for a signed-in member', setup: 'open-menu' },
  { id: 'header-menu-app-admin', route: '/aporia', role: 'app-admin', state: 'header menu open for an app admin, Administracja first', setup: 'open-menu' },

  { id: 'admin-card-symbol-editor', route: '/aporia/admin/cards', role: 'app-admin', state: 'card editor with the symbol preview and picker', setup: 'card-editor' },
  { id: 'admin-card-symbol-translation', route: '/aporia/admin/cards', role: 'app-admin', state: 'translation view of a card, symbol preview read-only', setup: 'card-translation' },

  { id: 'session-atlas-insight', route: '/aporia/s/:id', role: 'member', state: 'revealed card after clicking Wgląd Atlasu, scripted reading shown', setup: 'atlas-click' },
  { id: 'journal-entry-atlas-insight', route: '/aporia/journal/:id', role: 'member', state: 'closed session whose card carries a Wgląd Atlasu reading', setup: 'session-closed-atlas' },

  { id: 'platform-home-superadmin', route: '/', role: 'superadmin', state: 'catalogue' },
  { id: 'admin-members-superadmin', route: '/aporia/admin', role: 'superadmin', state: 'members tab with the app admin listed' },
];
