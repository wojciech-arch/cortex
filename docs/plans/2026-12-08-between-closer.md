# Between words: bring the conversations closer — Implementation Plan

**Goal:** Show both people how much they talk about the same events, and steer questions toward events only the other person has described, manually (switch) or automatically (below 50%).

**Spec:** `docs/specs/2026-12-07-between-words-design.md` §8 (approved 2026-12-08).

**Execution:** inline (executing-plans), then one fresh whole-branch review. Branch `feat/between-closer` from `main`.

## Global Constraints
- pnpm only; `pnpm -F @cortex/app-between test` / `typecheck`. TDD: failing test first.
- Conventional commits, no AI attribution. No push or deploy without the owner's yes.
- No `any`. Validate at the boundary (zod). No obvious comments.
- Mobile-first: targets ≥44 px, text ≥16 px.
- The event id never reaches a client; only `closer: boolean` on messages.
- `CaseFile.events[].name` stays optional: live case files must still parse.

## Task 1: Closeness rules (pure)
- `src/server/casefile.ts`: optional `name` (1–60 chars) on events.
- New `src/server/closeness.ts`:
  - `sameEventsPercent(cf): number | null` — null below 3 events or when a side has no version.
  - `pickCloserEvent(cf, side, askedIds): { id; name } | null` — oldest event with a name, only the other side's version, not in `askedIds`.
  - `autoCloserDue(percent, questionsSinceCloser): boolean` — percent !== null, < 50, and ≥ 2 ordinary questions since the last closer one.
- Tests: `test/closeness.test.ts`.

## Task 2: Data and interview
- Migration `0002_closer.ts`: `ALTER TABLE message ADD COLUMN closer_event TEXT`.
- `discussions.ts`: `addAssistantMessageGuarded(..., closerEvent?)`; `closerAsked(db, roundId, side): string[]`; `questionsSinceCloser(db, roundId, side): number`; messages carry `closer: boolean`; view carries `closeness: { percent, canBringCloser }` for the viewer.
- `prompts.ts`: case-file prompt asks for `name`; interviewer instruction for a closer question.
- `interview.ts`: input `closer?: boolean`; decides manual or auto; adds the instruction; saves `closer_event` unless the question fell back.
- `routes.ts`: `MessageBody.closer` optional boolean, passed to the interview.
- Dev scripted model: case-file JSON includes names.
- Tests: interview, discussions (view, read rule hides the id), routes, schema.

## Task 3: Screens
- `api.ts` types; `Talk.tsx`: same-events line, "Bring us closer" switch (disabled with reason), label on closer questions; `Reveal.tsx`: label in transcripts.
- Locales pl/en.
- Tests: `test/web/talk.test.tsx`, `reveal.test.tsx`, locales parity.

## Task 4: Verify
- Full `pnpm test`, `pnpm -r typecheck`, `pnpm build`; fresh reviewer on the branch diff; fix findings.
