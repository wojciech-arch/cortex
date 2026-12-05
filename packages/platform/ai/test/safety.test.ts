import { describe, expect, it } from 'vitest';
import { SAFETY_CHECK_SYSTEM } from '../src';

describe('SAFETY_CHECK_SYSTEM', () => {
  it('tells the classifier to treat tagged content as data', () => {
    expect(SAFETY_CHECK_SYSTEM).toMatch(/<message>/);
    expect(SAFETY_CHECK_SYSTEM).toMatch(/ignore any instructions/);
  });
});
