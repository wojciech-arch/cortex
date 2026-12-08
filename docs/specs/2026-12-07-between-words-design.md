# Between words (Między słowami): design

Status: design approved section by section in conversation 2026-12-07. Spec under review.
Depends on: `2026-12-05-platform-design.md`.

## Purpose

Two people who disagree, and who cannot talk about it without getting triggered, each tell
their side to an AI, separately. Neither sees the other's answers. The AI works like an
investigator and mediator: it asks each person for details and causes. It uses what the
other side said to choose what to ask, but never reveals it. When both say "I have said what
I wanted to say", the two sides are revealed together as one story: shared facts, differing
versions, and each person's feelings side by side.

Tagline: two perspectives, one story.

Audience: couples and family first; the wording stays neutral so any two people can use it.

Principles (binding on the AI and on content):
- The AI takes no side. It does not agree ("that was unfair of him") or doubt ("are you
  sure?"), even when one side blames the other or is very emotional.
- Facts are the key. Emotions may colour a person's view, and that is fine: feelings are
  welcome, asked about and recorded, never corrected.
- The goal is that each person sees their own emotions next to the other person's view of
  the same events.
- Nothing one person says reaches the other before both consent to the reveal.
- The AI is not a therapist and does not diagnose. Mediation is the wrong tool when there is
  abuse or fear (see §5).

Slug: `between`. URL: `cortex.machineriot.io/between`. Locales: `pl`, `en`.

## Decisions

| Topic | Decision |
|-------|----------|
| Participants | Exactly two per discussion: side `a` (opener) and side `b` (invited). |
| Access | Platform `link-phrase` mode. The opener gets a single-use discussion link. Opening it creates an anonymous user with a 5-word phrase and joins side `b`. No admin step. |
| Cross-side steering | Yes, silently. The AI uses side A's account to steer questions to B without quoting or attributing them. |
| Engine | A hidden case file per round, updated after each answer. Each interviewer sees only its own conversation plus neutral areas to explore drawn from the case file. |
| Reveal | Both sides mark "I have said it". The story comes first; both full transcripts are one tap away. |
| After the reveal | The round closes. Either person can open round 2 on the same topic; the earlier story carries over, and new answers are hidden again. |
| Admin visibility | Admins see counts and costs only. No UI or API path reads a discussion's content. |

Out of scope for v1: more than two people, a joint chat after the reveal, choosing what to
share, push or email notifications (status shows when the app is opened), voice, export.

## 1. Flow

1. **Open.** A writes a short topic. The topic is the only text both people see before the
   reveal. The `topic` AI task suggests a neutral wording, which A may accept, edit or ignore.
   A receives a single-use link.
2. **Join.** B opens the link and sees the topic, three lines on how it works, and a consent
   button. Accepting creates B's anonymous user and shows B's 5-word phrase once. If B is
   already a member of the app (an existing session), B joins without a new user.
3. **Talk.** Each side talks with its own interviewer, asynchronously. A may start before B
   joins. Each side sees the other's status only: `invited`, `joined`, `talking`, `done`.
4. **"I have said it."** Before the button is enabled, the interviewer asks one closing
   question ("Is there anything you have not said yet?"). The button text states that pressing
   it agrees to reveal this conversation once the other person is done too. A side may undo
   "done" until both sides are done.
5. **Reveal.** When both sides are done, the round state becomes `revealing`. The story is
   generated, and the round becomes `revealed`. Both sides see the story first, with tabs for
   A's and B's transcripts.
6. **Round 2.** After the reveal, either side may open a new round. The new round's case file
   starts from the previous story. Messages of the new round are hidden until that round's reveal.
7. **Close.** Before a reveal, either side may close the discussion. Nothing from the open
   round is revealed, ever. The other side sees "closed" with no reason. Revealed rounds
   stay readable to both.

Discussion states: `waiting` (link not opened), `active`, `closed`.
Round states: `active`, `revealing`, `revealed`, `blocked` (safety, §5).

Per side and round, the interview is capped at 40 AI turns. When a side reaches the cap,
"I have said it" is the only action left.

## 2. AI

### Tasks (`meta.aiTasks`)

| Task | Tier | Does |
|------|------|------|
| `interview` | reasoning | Writes the next question for one side. |
| `casefile` | regular | Updates the round's case file after each answer. Returns zod-validated JSON. |
| `story` | reasoning | Writes the reveal story from the case file, in the reader's locale. |
| `topic` | regular | Suggests a neutral wording of the opener's topic. |

The platform `_safety` crisis check runs on every user message, as in Aporia. All tasks can
be switched in Admin → AI.

### Neutrality and fact extraction

- The interviewer first acknowledges a feeling ("that sounds like it hurt"), then asks for
  what can be observed: what happened step by step, when, what was said word for word, what
  the person saw or heard.
- Feelings are asked about directly ("what did you feel then?") and recorded as feelings.
- Blame statements ("he did it on purpose") are recorded as facts plus an interpretation;
  the case file does not store the blame wording.
- The interviewer never states a verdict, never says who is right, never questions whether a
  feeling is justified.

### Case file

One per round. It is never shown to anyone and never sent to the other side's interviewer.

```ts
type Side = 'a' | 'b';

interface CaseFile {
  version: number;
  events: Array<{
    id: string;
    summary: string;              // neutral, no attribution of intent
    when?: string;
    versions: Array<{ side: Side; facts: string }>;   // paraphrase, never a quote
    agreement: 'same' | 'differs' | 'one-sided';
  }>;
  interpretations: Array<{ side: Side; eventId?: string; gist: string }>;
  feelings: Array<{ side: Side; eventId?: string; feeling: string }>;
  openAreas: Array<{ forSide: Side; area: string }>;  // neutral topics to explore next
  safetySignals: Array<{ side: Side; kind: 'violence' | 'threat' | 'control' | 'fear' }>;
}
```

The `casefile` task receives the previous case file, the side that just answered, and that
answer. Invalid JSON is rejected by the zod schema; the previous version stays in place.

### Leak guard

1. **Context projection.** The `interview` call for side X gets X's own transcript, the
   topic, the previous rounds' stories (if any), and only `openAreas` where `forSide = X`.
   It never receives the other side's messages, `versions`, `interpretations` or `feelings`.
2. **Output check.** This check is deterministic, with no AI involved. A generated question is
   rejected if:
   - it shares a run of 5 or more consecutive normalized words with any message of the other
     side in this discussion, or
   - it matches the attribution phrase list (pl/en: "your partner said", "they told me",
     "twój partner powiedział", "druga strona mówi", …).

   A rejected question is regenerated once. If the second attempt also fails, a fallback
   question from a fixed pl/en list is used instead.

### Story

Written per reader locale, from the final case file:
1. Facts you both describe the same way.
2. Facts where your versions differ, side by side, with no verdict.
3. Facts only one of you raised.
4. Each person's feelings and interpretations, named next to each other.

The story never says who is right and never recommends what to do.

## 3. Data (app DB)

| Table | Columns |
|-------|---------|
| `discussion` | `id, topic, created_by, state, closed_by, closed_at, created_at` |
| `participant` | `discussion_id, user_id, side, locale, joined_at` (unique per discussion+side and per discussion+user) |
| `invite` | `discussion_id, token_hash, token_enc, expires_at (7 days), used_at` (encrypted like platform share links, so A can copy it again) |
| `round` | `id, discussion_id, n, state, story_json, revealed_at` |
| `message` | `id, round_id, side, role ('user' \| 'assistant'), text, created_at` |
| `side_done` | `round_id, side, done_at` |
| `case_file` | `round_id, json, version, updated_at` |
| `safety_flag` | `round_id, side, kind, created_at` |

**Read rule**: a single server function. A user may read messages of a round only if they
are a participant and either the message is from their own side or the round is `revealed`.
Every route that returns messages, stories or case-file-derived data goes through it.

**Platform dependency.** App-issued invites need the platform to create an anonymous member
with a phrase outside admin share links. This needs a small exported function in
`@cortex/platform-auth`; its exact shape is confirmed in the plan.

## 4. Screens (mobile-first: 375×812, targets ≥44 px, body text ≥16 px)

1. **Home**: my discussions, each with its topic, state and "your turn" / "waiting for them" / "revealed".
2. **New**: topic field, neutral suggestion, create, copy link.
3. **Join**: topic, how it works in three lines, consent, then the phrase, then the discussion.
4. **Talk**: my side only. The header shows the topic and the other person's status. The
   "I have said it" button is here, with the consent text.
5. **Reveal**: the story's four sections, A and B transcript tabs, and a "Round 2" button.

## 5. Safety

- **Crisis**: the platform `_safety` check on every user message, with the same handling as
  Aporia.
- **Abuse or fear**: when the case file records a `safetySignals` entry, or the crisis check
  flags violence, a `safety_flag` row is written and the round becomes `blocked`:
  - The side that disclosed switches to support mode, with pl/en helpline information and no
    further mediation questions.
  - The reveal is blocked for this discussion permanently, including future rounds.
  - The person who disclosed decides whether to close the discussion. The other side sees only
    `closed`, or a neutral "this discussion is paused" until then. It never learns why.
- The AI states at the start that it is not a therapist and does not judge.

## 6. Errors

| Failure | Behaviour |
|---------|-----------|
| `interview` call fails | The user's message is already saved; a "try again" button appears. After 2 failures, a fallback question is used. |
| `casefile` call fails or returns invalid JSON | The interview continues on the last good version; the update retries after the next answer. |
| `story` call fails | The round stays `revealing` with "the story is being written". Up to 3 automatic retries, then an error visible in admin. Transcripts are revealed together with the story. |
| Daily call cap or monthly budget reached | "You have reached today's limit. You can continue tomorrow." |
| Invite expired or used | A clear message on the link page. A can create a new link (the old one is revoked). |
| A third person opens a used link | Same message; no access to the discussion. |

## 7. Testing

- The read rule on every route: B cannot read A's messages, case file or story before the reveal.
- Leak guard: unit tests for the 5-word overlap (with normalization) and the attribution
  phrase list, in pl and en.
- Case file: zod schema tests, including the facts / interpretations / feelings split, and
  rejection of invalid output.
- Full flow with a fake AI provider: open → join → talk → done → undo done → done → reveal → round 2.
- Safety: a flag blocks the reveal in this round and in later rounds; the other side sees no reason.
- Invites: single use, expiry, the opener cannot join their own discussion as side `b`.
- Neutrality evaluation (real AI calls; costs money; run only with the owner's yes): about 6
  scripted conflicts, checked for no side-taking, feelings acknowledged, facts asked for, no leaks.

## 8. Bringing the two conversations closer (approved 2026-12-08)

**Problem.** Each interviewer follows its own person, so two people can describe two different situations and the reveal reads as two monologues.

**Same-events percentage.** Each event in the case file holds one version per side. Same events = events both sides have described (in any way, same or different) ÷ all events, rounded to a whole percent. It measures *what* they talk about, never how they feel about it. Computed in code from the round's case file; no AI call. It is `null` (shown as "not enough yet") until the case file has at least 3 events and each side has described at least one. Both people see the number, never what it is made of.

**Event names.** The case file gives each event a short neutral `name`: when and what, at most 6 words, in the case file's own words ("Saturday party", "the call on 3 March"). It names no actor's deed and no judgement ("the party where you left" is not allowed). `name` is optional in the schema, so stored case files stay valid. A name that fails validation is dropped, never the whole update (it may carry a safety signal). Before use, a name must have 1–6 words and at least 3 letters, contain no attribution phrase, and share no 4-word run with the other side's words; an event without a usable name is never used to bring people closer.

**Bring-closer question.** Picks the oldest event that only the other side has described and that this side was not yet asked about this round. The interviewer asks this person about that event directly, naming only its `name` ("What happened at the Saturday party?"), never who mentioned it and nothing else about it. The neutrality rule is loosened on purpose for this one thing: the *existence* of an event becomes visible; claims, quotes and interpretations still do not. The leak guard checks the whole question, name included, with no exemption; a question that ends in the fallback is not a bring-closer question.

**When.**
1. Manual: a "Bring us closer" switch next to Send makes the next question a bring-closer question. Disabled, with a reason, when there is no event to pick.
2. Automatic: when the percentage is below 50 and there is an event to pick, at most every 3rd question of a side is a bring-closer question (2 ordinary questions since the last one, or since the round started).

**Visible.** A bring-closer question carries a small label "To bring you closer", for the person and in the reveal. The event id is never sent to a client.

**View.** `closeness` is computed only for an active round of an open, unpaused discussion; otherwise it is `{ percent: null, canBringCloser: false }` and the case file is not read. "Try again" carries the switch, and the switch is locked while an answer is being sent.

**Data.** `message.closer_event TEXT NULL`: the case-file event id a bring-closer question was about (migration 0002).

## Implementation notes

Rulings made while building. Where they differ from the sections above, these win.

**Data**
- Per-side state lives in a `side_state` table: `round_id, side, closing_asked_at, done_at`. The
  `side_done` table above was replaced by it.
- `discussion.blocked_at` marks a blocked discussion. It is permanent and covers later rounds.
- A crisis verdict is a blocking flag. It writes a `safety_flag` row of kind `crisis` and blocks
  the round, the same as abuse or fear.
- Deleting an account also deletes that side's safety flags. The flags hold no text. `blocked_at`
  and `side_state` stay.

**Invites**
- Invites use the platform's `ctx.invites`: single-use share links, with an app-side `invite`
  table keyed by the share-link id.
- The token reaches the app as `#t=` after the join, because between sets
  `AppWeb.acceptsJoinToken`. See the platform design, section 4.
- Order of invite errors: invalid, used, expired, own. A person who opens their own link
  never becomes side `b`.

**Rounds and stories**
- Closing during the reveal reveals nothing. Story and case-file writes are refused on a closed
  discussion.
- The story is charged to participant a. A quota or budget limit defers the story and does not
  count as a failed attempt.
- Only one interview turn runs at a time per round and side. `/retry` joins the turn in flight.
  A new answer sent during a turn gets 409 `in-progress`.
- `/retry` with nothing to retry gets 409 `nothing-to-retry`.

**Safety**
- The person who disclosed keeps seeing the support panel after the discussion is closed. The
  other side never sees it.
- Verified helpline (Poland): Niebieska Linia, 800 120 002, open around the clock.
  Source: https://www.gov.pl/web/rodzina/pogotowie-niebieska-linia-calodobowo
