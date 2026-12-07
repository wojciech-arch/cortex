import type { BetweenResources } from './pl';

export const betweenEn: BetweenResources = {
  aiTasks: {
    interview: { label: 'Interview', description: 'Asks one side the next question.' },
    casefile: { label: 'Case file', description: 'Updates the hidden case file after each answer.' },
    story: { label: 'Story', description: 'Writes the shared story at the reveal.' },
    topic: { label: 'Topic', description: 'Suggests a neutral wording of the topic.' },
  },
  home: {
    title: 'Between words', new: 'New discussion', empty: 'You have no discussions yet. Start a new one, or open a link from the other person.',
    claimFailed: 'The invitation could not be accepted.', retry: 'Try again', loading: 'Loading…',
  },
  status: {
    yourTurn: 'Your turn', waitingForThem: 'Waiting for the other person', revealed: 'Story ready', paused: 'Paused', closed: 'Closed',
    invited: 'invited', joined: 'joined', talking: 'talking', done: 'done', writing: 'The story is being written',
  },
  new: {
    topicLabel: 'What do you want to talk about?', topicHelp: 'Describe the topic in one neutral sentence. The other person will see it, so avoid blame.',
    suggest: 'Suggest neutral wording', useSuggestion: 'Use this', keepMine: 'Keep mine', create: 'Create discussion',
    counter: '{{count}} / 200', suggestionLabel: 'Suggestion', openDiscussion: 'Go to the discussion',
  },
  invite: {
    title: 'Invitation link', help: 'Send this link to the other person. It works once and for 7 days.', copy: 'Copy link', copied: 'Copied',
    copyFailed: 'Copying failed. Select the link by hand and copy it.', renew: 'Make a new link', renewConfirm: 'The old link will stop working. Make a new one?',
    renewYes: 'Yes, make a new link', cancel: 'Cancel', none: 'This link has expired or was used. Make a new one if the other person has not joined yet.',
  },
  talk: {
    placeholder: 'Write what happened…', send: 'Send', retry: 'Try again',
    notTherapist: 'I am not a therapist and I do not judge anyone. I ask what happened and how you feel.',
    close: 'Close discussion', closeConfirm: 'Closing ends the discussion for both of you. Nothing will be revealed: not your words, not the story. This cannot be undone.',
    menu: 'More', closeYes: 'Yes, close the discussion', cancel: 'Cancel', sending: 'Sending…', waitingForQuestion: 'Waiting for the next question…',
  },
  done: {
    button: 'I have said it', closingHelp: 'Answer the last question, or press the button again to finish.',
    consent: 'When both of you mark this, the other person will see your whole conversation from this round, and you theirs. Until then you can undo it.',
    confirm: 'Yes, I have said everything', waiting: 'Waiting for the other person.', undo: 'I want to add something', cancel: 'Back to the conversation',
  },
  reveal: {
    writing: 'The story is being written…', failed: 'The story could not be written. Reload in a few minutes, or tell the admin.',
    shared: 'What you share', differing: 'Where you see it differently', oneSided: 'Mentioned by one person only', feelings: 'Feelings',
    you: 'You', them: 'The other person', yourFeelings: 'Your feelings', theirFeelings: 'Their feelings', yourTranscript: 'Your conversation', theirTranscript: 'Their conversation',
    nextRound: 'Start round 2', round: 'Round {{n}}', topic: 'Topic', back: 'Back', transcripts: 'Conversations',
  },
  support: {
    title: 'We pause here', body: 'Mediation is paused at this point. You decide whether to close the discussion. Nothing will be revealed to the other person.',
    violenceLine: '800 120 002 — Niebieska Linia, help for people experiencing domestic violence (Poland)', close: 'Close discussion',
  },
  paused: { body: 'This discussion is paused. You do not need to do anything. Come back later.' },
  closed: { body: 'This discussion was closed.' },
  stats: {
    title: 'Stats', discussions: 'Discussions', rounds: 'Rounds', waiting: 'Waiting', active: 'Active', closed: 'Closed', revealing: 'Story in progress',
    revealed: 'Revealed', blocked: 'Paused', storyFailures: 'Failed stories', aiTurnsToday: 'AI replies today',
  },
  errors: { generic: 'Something went wrong. Reload the page and try again.' },
};
