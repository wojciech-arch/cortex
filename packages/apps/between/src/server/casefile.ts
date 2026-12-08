import { z } from 'zod';
import { parseJsonReply } from './json-reply';
import type { Side } from './types';

const SideSchema = z.enum(['a', 'b']);
const Text = z.string().trim().min(1).max(600);

export const CaseFileSchema = z.object({
  version: z.number().int().min(0),
  events: z.array(z.object({
    id: z.string().min(1).max(40),
    // A bad name must not cost the rest of the update, which may carry a safety signal.
    name: z.string().trim().min(1).max(60).optional().catch(undefined),
    summary: Text,
    when: Text.optional(),
    versions: z.array(z.object({ side: SideSchema, facts: Text })).max(2),
    agreement: z.enum(['same', 'differs', 'one-sided']),
  })).max(60),
  interpretations: z.array(z.object({ side: SideSchema, eventId: z.string().optional(), gist: Text })).max(120),
  feelings: z.array(z.object({ side: SideSchema, eventId: z.string().optional(), feeling: Text })).max(120),
  openAreas: z.array(z.object({ forSide: SideSchema, area: Text })).max(20),
  safetySignals: z.array(z.object({ side: SideSchema, kind: z.enum(['violence', 'threat', 'control', 'fear']) })).max(20),
}).strict();
export type CaseFile = z.infer<typeof CaseFileSchema>;

export const emptyCaseFile = (): CaseFile => ({ version: 0, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] });

export const parseCaseFile = (text: string): CaseFile | null => parseJsonReply(text, CaseFileSchema);

/** The only view of the case file an interviewer ever gets: neutral areas for its own side. */
export function projectForSide(cf: CaseFile, side: Side): { areas: string[] } {
  return { areas: cf.openAreas.filter((a) => a.forSide === side).map((a) => a.area) };
}
