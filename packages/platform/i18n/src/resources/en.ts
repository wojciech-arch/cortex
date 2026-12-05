import type { CommonResources } from './pl';

export const commonEn: CommonResources = {
  nav: { catalogue: 'Apps', admin: 'Administration', signOut: 'Sign out', language: 'Language',
    signOutConfirm: 'Keep your phrase — you need it to come back.', signOutAnyway: 'Sign out anyway', stay: 'Stay',
  },
  auth: {
    title: 'Administrator sign-in', email: 'Email', password: 'Password', submit: 'Sign in',
    failed: 'Incorrect email or password.', noAccess: 'You need an invitation link to enter the apps.',
    haveAccount: 'I have an administrator account',
  },
  phrase: {
    welcomeTitle: 'Your journal', yourPhrase: 'Here is your phrase. It is the only key to your journal.',
    lostWarning: 'We do not store it. If you lose it, the journal cannot be recovered.',
    confirmLabel: 'Type the last word of the phrase to confirm you have written it down', confirm: 'I have saved the phrase',
    restoreTitle: 'I already have a journal', restoreLabel: 'Your phrase (5 words)', restore: 'Open journal',
    unknown: 'No journal matches this phrase. Check the words and their order.',
    tooMany: 'Too many attempts. Try again in 15 minutes.',
    confirmMismatch: 'That is not the last word of the phrase. Check the phrase you wrote down and try again.',
    linkInvalid: 'This link does not work. Ask the person who sent it for a new one.',
  },
  errors: {
    generic: 'Something went wrong. Please try again.', appFailed: 'This app hit an error. The other apps work normally.',
    retry: 'Try again',
    network: 'Cannot reach the server. Check your connection and try again.',
    signedOut: 'Your session has expired. Sign in again or open your invitation link.',
    forbidden: 'You do not have access to this action.',
    rateLimited: 'Too many requests. Wait a moment and try again.',
    notFound: 'App "{{slug}}" was not found.',
    unavailable: 'The assistant is temporarily unavailable. Try again in a moment.', budget: "This app's AI limit for the month has been used up.",
  },
  crisis: {
    title: "Let's pause for a moment",
    body: 'What you are writing sounds serious. This exercise is not the right place for what you are going through — you deserve to talk with a person.',
    pl116: '116 123 — Crisis Helpline for adults (Poland)',
    pl800: '800 70 2222 — Support Centre for people in mental health crisis (24/7, Poland)',
    emergency: '112 — if you are in immediate danger',
    abroad: 'Outside Poland: call your local emergency number.',
  },
  count: { cards_one: '{{count}} card', cards_few: '{{count}} cards', cards_many: '{{count}} cards', cards_other: '{{count}} cards' },
  admin: {
    members: 'Members', links: 'Links', ai: 'AI', prompts: 'Prompts', save: 'Save', cancel: 'Cancel', delete: 'Delete',
    anonymousCount: 'Anonymous users: {{count}}', createLink: 'Create link', label: 'Label', maxUses: 'Max uses',
    expiresAt: 'Expires', unlimited: 'unlimited', revoke: 'Revoke', copyOnce: 'Copy the link now — we will not show it again.',
    budget: 'Monthly budget (USD)', spent: 'Spent this month', model: 'Model', provider: 'Provider', override: 'Override',
    reset: 'Reset to default', versions: 'Versions', active: 'active', activate: 'Activate', newVersion: 'New version',
    testScenarios: 'Test on scenarios', role: 'Role', addAccount: 'Add account',
  },
};
