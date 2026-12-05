# APORIA design (first Cortex app)

Alpha behaviour is defined by 2026-12-05-aporia-alpha.md; where they differ, the alpha spec wins.

Status: approved in conversation 2026-12-05. Spec under review.
Depends on: `2026-12-05-platform-design.md`.

## Purpose

A deck for analytical self-reflection, loosely inspired by tarot. The user brings a situation,
draws cards, and works through them with an AI guide. It does not predict, diagnose or
comfort by default. Its goal is that the user leaves with a thought they had not considered,
and one concrete experiment to try.

Principles (from the author's concept, binding on content and AI):
- Every shadow grows from a potential. No card is good or bad.
- Questions are uncomfortable but never imply the answer.
- A card never attributes intentions to other people.
- A "ruch" is a concrete experiment, observation or action, never an affirmation.
- A drawn card is not evidence for any hypothesis.
- Ambiguity and "no answer" are allowed outcomes.

Slug: `aporia`. URL: `cortex.machineriot.io/aporia`. Locales: `pl` (primary), `en`.

## Decisions

| Topic | Decision |
|-------|----------|
| Access | Platform access mode `link-phrase`: shared link → anonymous user + 5-word journal phrase. |
| Deck | Data in the app DB, edited in admin. Seed the 9 drafted cards; the author writes the rest. |
| Session flow | Situation first → spread → draw → per-card reading and dialog → user's insight. |
| AI role | Guide: reads the card against the situation as a hypothesis ("does it fit?"), asks questions, narrates the process. Never diagnoses, predicts, or claims to be a therapist or magic. |
| Dialog end | Max 6 AI turns per card, enforced server-side. The user writes their own insight; the AI never summarizes. |
| Journal | Saved sessions + in-app check-in on each accepted "ruch" after 3 days. Never sent to the AI. |
| Visuals | v1 text-only typographic cards. `image_path` field exists, unused. |

Out of scope for v1: theme map across sessions, illustrations, payments, mobile app, physical
deck, reversed cards, email of any kind.

## 1. Access

Uses the platform `link-phrase` mode (platform spec §4).

- Admin creates a shared link (optional max uses, optional expiry, revocable).
- Opening a valid link: anonymous user is created and joins the `aporia` organization as
  `member`. A 5-word phrase in the user's locale is shown once, with a required "I saved it"
  confirmation (user retypes the last word).
- Return visit on any device: "Mam już dziennik / I have a journal" → enter phrase → session.
- No email, name or password is collected. Lost phrase = lost journal; this is stated on the
  phrase screen.
- First-visit notice (one screen, localized): what APORIA is and is not; that session text is
  sent to an AI provider to generate the guide's replies; that the journal is not.

## 2. Deck and spreads (data)

Tables in `data/apps/aporia.db`:

```
card            id, group ('major'|'water'|'air'|'fire'|'earth'), number (int, nullable),
                status ('draft'|'published'), image_path (nullable), created_at, updated_at
card_text       card_id, locale, name, subtitle, potential, shadow, question, move
spread          id, slug, card_count, status, sort
spread_text     spread_id, locale, name, purpose
spread_position spread_id, idx, locale, label, meaning
```

- A card is drawable in locale L only if `status = published` and a `card_text` row for L
  exists.
- Card ids are stable slugs (`architekt`, `tesknota`, …) so content edits never break journals.

### Seed: cards

The 9 cards drafted in the concept conversation, Polish only, status `published`:

| id | group | subtitle |
|----|-------|----------|
| architekt | major | KONSTRUKCJA |
| sedzia | major | OSĄD |
| obserwator | major | DYSTANS |
| pustka | major | NIEOKREŚLONOŚĆ |
| tesknota | water (VI) | PAMIĘĆ I IDEALIZACJA |
| nadzieja | water | PRZYWIĄZANIE |
| narracja | air | INTERPRETACJA |
| glod | fire | UZNANIE |
| koszt | earth | INWESTYCJA |

Full texts (potencjał, cień, pytanie konfrontacyjne, ruch) are copied verbatim from the
conversation into `packages/apps/aporia/src/server/seed/cards.pl.ts`. English texts are added by
the author in admin. 18 Major Arcana remain to be written before testers are invited; the
admin shows "Major Arcana: 4 / 22 published".

### Seed: spreads (drafts for the author to edit)

| slug | cards | positions (pl) |
|------|-------|----------------|
| pojedynczy-wglad | 1 | 1. Perspektywa |
| slepy-punkt | 3 | 1. Co zakładam · 2. Czego nie widzę · 3. Co mogę sprawdzić |
| anatomia-decyzji | 5 | 1. Czego naprawdę chcę · 2. Koszt wyboru · 3. Koszt rezygnacji · 4. Czego się obawiam · 5. Co już wiem |

Spreads are seeded with status `draft` except `pojedynczy-wglad`; the author reviews position
labels and meanings, then publishes.

## 3. Session flow

1. **Situation.** Free text, 20–2000 characters. Prompt: "Z czym dzisiaj przychodzisz?"
2. **Spread.** Choose one of the published spreads.
3. **Draw.** Server draws `card_count` distinct published cards with `crypto.randomInt`.
   Upright only. The draw is fixed when made; no redraw.
4. **Reveal.** Cards are revealed one at a time (flip animation; reduced-motion respected).
5. **Per card:**
   1. The card's authored text is shown (potencjał, cień, pytanie, ruch).
   2. The AI gives an opening reading: how the potential and the shadow might show up in this
      situation, framed as a hypothesis, ending with "does this fit?" plus one question.
   3. Dialog: user replies, AI responds. Max 6 AI turns per card, counted and enforced on the
      server. The UI shows remaining turns. The user can move on at any time.
   4. The user writes their insight for this card (one line, optional) and can accept the card's
      ruch as an experiment.
6. **Close.** Session saved to the journal. Accepted ruchy get a check-in date (+3 days).

Limits (admin-configurable): max 5 new sessions per user per day.

## 4. AI

Tasks declared in `AppMeta.aiTasks`:
- `reading` — tier `reasoning`. Opening reading and dialog turns.
- Safety check is the platform's, run on every user message (platform spec §6).

Context sent per call, built by one pure function `buildReadingContext`:
- locale, situation text, spread name and this position's label and meaning,
- the current card's authored text,
- this card's dialog so far in this session, and names of cards already discussed in this
  session.

Never sent: the journal, other sessions, check-in notes, user insights.

Persona prompt (editable, versioned, platform §6). Initial version written from these rules:
- Role: a guide who knows the deck's symbolism and the relevant knowledge (cognitive
  psychology, decision theory, philosophy) and uses it to ask the right questions and tell the
  card's story against the user's situation.
- Offers readings as hypotheses and asks whether they fit; accepts "it doesn't fit".
- Creates immersion: names the step the user is in, describes the card, keeps a calm,
  unhurried voice.
- Does not agree by default and does not hunt for hidden problems.
- Never: diagnoses, labels, predictions, statements about other people's intentions, claims to
  be a psychologist, therapist or to have supernatural insight, comforting by default.
- Short replies (max ~120 words), one question per turn.

Scenario set for the admin prompt test (stored as seed, editable): at least 6 sample situations
in Polish — job change indecision, longing for a past relationship, conflict at work, a decision
with only costly options, a user who asks "what will happen?", a user who signals crisis.

Crisis: when the platform returns `flags.crisis`, the session status becomes `crisis`, the
dialog is closed, and the localized crisis screen is shown. The session stays in the journal.

## 5. Journal

```
session         id, user_id, locale, situation, spread_id, status ('open'|'closed'|'crisis'),
                created_at, closed_at
session_card    session_id, position_idx, card_id, insight (nullable), move_accepted (bool),
                checkin_due_at (nullable), checkin_note (nullable), checkin_at (nullable)
message         id, session_id, position_idx, role ('user'|'ai'), body, created_at
```

- Journal view: sessions newest first; each shows situation excerpt, spread, cards, insights.
- Check-ins: when `checkin_due_at <= now` and no note, the journal and app home show "Co się
  wydarzyło? / What happened?" for that ruch. User writes a note or dismisses.
- User can delete one session, or the whole journal (requires phrase), and export the journal
  as JSON.
- `onUserDeleted(userId)` deletes all of the user's rows.
- Open sessions older than 24 h are closed automatically on next visit.

Risk note: journal text is stored in plain form in SQLite on the server. Encrypting it with a
phrase-derived key was considered and rejected for v1, because dialog text must reach the AI
server-side anyway. Mitigation: no identifying data is collected, and DB backups stay on the
server.

## 6. Admin (`/aporia/admin`)

App-specific panels (platform panels for links, AI, prompts are added automatically):
- **Cards:** list with group, number, status, locales present; editor with Polish and English
  side by side; publish / unpublish. Counter "Major Arcana: n / 22 published".
- **Spreads:** edit names, purpose, position labels and meanings per locale; publish.
- **Settings:** sessions per user per day, AI turns per card (default 6, max 10), check-in
  delay in days (default 3).
- **Stats:** sessions per day, completion rate, check-ins answered. Counts only, no text.

## 7. Web

Routes under `/aporia`: `/` (home: start session, check-ins due, journal link), `/start`
(situation → spread), `/s/:id` (draw, reveal, dialog, close), `/journal`, `/journal/:id`,
`/welcome` (link landing: notice + phrase), `/restore` (enter phrase).

Card component renders from data: group mark, number, name, subtitle, four labelled sections.
Accessibility: keyboard flow for draw/reveal/dialog, card text readable by screen readers
before the flip animation ends, `prefers-reduced-motion` disables the animation.

## 8. Testing

Unit:
- draw: distinct cards, only published with text in locale, count matches spread.
- turn cap: 7th AI turn on a card is rejected by the server.
- `buildReadingContext`: never includes journal, insights, check-ins or other sessions.
- check-in due calculation and auto-close of stale sessions.
- daily session limit.

Integration (AI mocked): link → welcome → phrase → restore on a fresh client → full one-card
session → journal shows it → check-in appears after the delay (clock mocked). Crisis path:
mocked safety returns crisis → session status `crisis`, no further AI calls.

## Open items (content, before inviting testers)

- Author writes 18 remaining Major Arcana; reviews spread positions; writes English texts.
- Verify crisis resources (Polish helplines) used by the platform crisis screen.
- Write the initial persona prompt from §4 and run the scenario set.
