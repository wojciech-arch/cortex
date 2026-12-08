import { describe, expect, it } from 'vitest';
import { emptyCaseFile, parseCaseFile, type CaseFile } from '../src/server/casefile';
import { autoCloserDue, pickCloserEvent, sameEventsPercent } from '../src/server/closeness';

type Ev = CaseFile['events'][number];
const ev = (id: string, sides: ('a' | 'b')[], name?: string): Ev => ({
  id, summary: `summary ${id}`, versions: sides.map((side) => ({ side, facts: `${side} facts ${id}` })),
  agreement: sides.length === 2 ? 'differs' : 'one-sided', ...(name === undefined ? {} : { name }),
});
const cf = (...events: Ev[]): CaseFile => ({ ...emptyCaseFile(), version: 1, events });

describe('sameEventsPercent', () => {
  it('is the share of events both sides described, however differently', () => {
    expect(sameEventsPercent(cf(ev('1', ['a', 'b']), ev('2', ['a']), ev('3', ['b'])))).toBe(33);
    expect(sameEventsPercent(cf(ev('1', ['a', 'b']), ev('2', ['b', 'a']), ev('3', ['a', 'b'])))).toBe(100);
  });

  it('is not shown below 3 events or while one side has described nothing', () => {
    expect(sameEventsPercent(cf(ev('1', ['a', 'b']), ev('2', ['a'])))).toBeNull();
    expect(sameEventsPercent(cf(ev('1', ['a']), ev('2', ['a']), ev('3', ['a'])))).toBeNull();
    expect(sameEventsPercent(emptyCaseFile())).toBeNull();
  });
});

describe('pickCloserEvent', () => {
  const file = cf(
    ev('1', ['a', 'b'], 'the dinner'),
    ev('2', ['b']),
    ev('3', ['b'], 'Saturday party'),
    ev('4', ['a'], 'the call on 3 March'),
    ev('5', ['b'], 'the drive home'),
  );

  it('picks the oldest named event only the other side described', () => {
    expect(pickCloserEvent(file, 'a', [], [])).toEqual({ id: '3', name: 'Saturday party' });
    expect(pickCloserEvent(file, 'b', [], [])).toEqual({ id: '4', name: 'the call on 3 March' });
  });

  it('skips events this side was already asked about', () => {
    expect(pickCloserEvent(file, 'a', ['3'], [])).toEqual({ id: '5', name: 'the drive home' });
    expect(pickCloserEvent(file, 'a', ['3', '5'], [])).toBeNull();
  });

  it('never picks an event without a usable name', () => {
    expect(pickCloserEvent(cf(ev('2', ['b'])), 'a', [], [])).toBeNull();
    expect(pickCloserEvent(cf(ev('2', ['b'], 'we were at the party on Saturday')), 'a', [], ['so we were at the party on Saturday night'])).toBeNull();
    expect(pickCloserEvent(cf(ev('2', ['b'], 'ok')), 'a', [], [])).toBeNull();
    expect(pickCloserEvent(cf(ev('2', ['b'], 'trip behind my back')), 'a', [], ['He booked the trip behind my back'])).toBeNull();
    expect(pickCloserEvent(cf(ev('2', ['b'], 'the party on Saturday')), 'a', [], ['we went to a party on Saturday'])).toEqual({ id: '2', name: 'the party on Saturday' });
  });
});

describe('autoCloserDue', () => {
  it('fires below 50% at most every 3rd question', () => {
    expect(autoCloserDue(49, 2)).toBe(true);
    expect(autoCloserDue(49, 1)).toBe(false);
    expect(autoCloserDue(50, 5)).toBe(false);
    expect(autoCloserDue(null, 5)).toBe(false);
  });
});

describe('event names in the case file', () => {
  it('accepts a short name and still accepts files stored without names', () => {
    expect(parseCaseFile(JSON.stringify(cf(ev('1', ['a'], 'Saturday party'))))?.events[0]?.name).toBe('Saturday party');
    expect(parseCaseFile(JSON.stringify(cf(ev('1', ['a']))))).not.toBeNull();
  });

  it('drops a bad name but keeps the rest of the update, safety signals included', () => {
    const file = { ...cf(ev('1', ['a'], 'x'.repeat(61)), ev('2', ['b'], '')), safetySignals: [{ side: 'a' as const, kind: 'fear' as const }] };
    const parsed = parseCaseFile(JSON.stringify(file));
    expect(parsed?.events.map((e) => e.name)).toEqual([undefined, undefined]);
    expect(parsed?.safetySignals).toEqual([{ side: 'a', kind: 'fear' }]);
  });
});
