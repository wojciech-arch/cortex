export type TokenName = 'bg' | 'ink' | 'muted' | 'line' | 'accent' | 'accent-strong' | 'card' | 'alert' | 'label';

export const IVORY = '#eae6dc';

// aporia.css declares these same values; tokens.test.ts fails if the two drift apart.
export const TOKENS: Record<'dark' | 'light', Record<TokenName, string>> = {
  dark: { bg: '#292b28', ink: '#eae6dc', muted: '#b8b4a8', line: '#4a4d46', accent: '#9e4c3b', 'accent-strong': '#8a3f30', card: '#33362f', alert: '#e3a595', label: '#e3a595' },
  light: { bg: '#eae6dc', ink: '#292b28', muted: '#53554d', line: '#c9c4b6', accent: '#9e4c3b', 'accent-strong': '#8a3f30', card: '#f5f2eb', alert: '#8f3a2a', label: '#9e4c3b' },
};

// Platform UI components read these --ui-* variables; each is derived from the token named here.
export const UI_VARS = {
  '--ui-primary-bg': 'accent',
  '--ui-primary-ink': 'ivory',
  '--ui-primary-hover-bg': 'accent-strong',
  '--ui-secondary-ink': 'ink',
  '--ui-secondary-line': 'line',
  '--ui-secondary-hover-bg': 'card',
  '--ui-card-bg': 'card',
  '--ui-card-ink': 'ink',
  '--ui-card-line': 'line',
  '--ui-card-muted': 'muted',
} as const satisfies Record<string, TokenName | 'ivory'>;
