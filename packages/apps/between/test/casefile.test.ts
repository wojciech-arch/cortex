import { describe, expect, it } from 'vitest';
import { emptyCaseFile, parseCaseFile, projectForSide, type CaseFile } from '../src/server/casefile';

const full: CaseFile = {
  version: 3,
  events: [{ id: 'e1', summary: 'Christmas plans were set', when: 'November', versions: [{ side: 'a', facts: 'A booked the trip' }, { side: 'b', facts: 'B learned from a friend' }], agreement: 'differs' }],
  interpretations: [{ side: 'b', eventId: 'e1', gist: 'thinks it was done behind her back' }],
  feelings: [{ side: 'b', eventId: 'e1', feeling: 'left out' }, { side: 'a', feeling: 'pressured' }],
  openAreas: [{ forSide: 'a', area: 'how and when the trip was discussed before booking' }, { forSide: 'b', area: 'what was said about the holidays in October' }],
  safetySignals: [],
};

describe('case file', () => {
  it('parses fenced JSON from a model and rejects broken output', () => {
    expect(parseCaseFile('```json\n' + JSON.stringify(full) + '\n```')).toEqual(full);
    expect(parseCaseFile('{"version": "x"}')).toBeNull();
    expect(parseCaseFile('not json')).toBeNull();
  });

  it('rejects a version without facts and an unknown side', () => {
    const bad = { ...full, events: [{ ...full.events[0], versions: [{ side: 'c', facts: '' }] }] };
    expect(parseCaseFile(JSON.stringify(bad))).toBeNull();
  });

  it('starts empty at version 0', () => {
    expect(emptyCaseFile()).toEqual({ version: 0, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] });
  });

  it('projects only neutral areas for the asking side, never the other side', () => {
    const p = projectForSide(full, 'a');
    expect(p).toEqual({ areas: ['how and when the trip was discussed before booking'] });
    expect(JSON.stringify(p)).not.toMatch(/friend|behind her back|left out|October/);
  });
});
