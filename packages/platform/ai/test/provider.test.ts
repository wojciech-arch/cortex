import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations, resolveModel, setModelOverride, clearModelOverride } from '../src';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, aiMigrations); return db; };

describe('resolveModel', () => {
  it('uses the code default for the env provider', () => {
    expect(resolveModel(fresh(), 'aporia', 'reading', 'reasoning', { AI_PROVIDER: 'anthropic' }))
      .toEqual({ provider: 'anthropic', modelId: 'claude-opus-5-5', source: 'default' });
  });
  it('defaults to openai when AI_PROVIDER is unset or empty', () => {
    expect(resolveModel(fresh(), 'aporia', 'reading', 'reasoning', {})).toEqual({ provider: 'openai', modelId: 'gpt-6.2-astra', source: 'default' });
    expect(resolveModel(fresh(), 'aporia', 'reading', 'regular', { AI_PROVIDER: '' })).toMatchObject({ provider: 'openai', modelId: 'gpt-6.2-sol' });
  });
  it('runs the openai safety check (trivial tier) on gpt-6.2-sol', () => {
    expect(resolveModel(fresh(), 'aporia', '_safety', 'trivial', {})).toEqual({ provider: 'openai', modelId: 'gpt-6.2-sol', source: 'default' });
  });
  it('prefers tier env over provider-wide env', () => {
    const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_MODEL: 'x', ANTHROPIC_MODEL_TRIVIAL: 'y' };
    expect(resolveModel(fresh(), 'aporia', 't', 'trivial', env).modelId).toBe('y');
    expect(resolveModel(fresh(), 'aporia', 't', 'regular', env).modelId).toBe('x');
  });
  it('prefers a per-app, per-task override', () => {
    const db = fresh();
    setModelOverride(db, 'aporia', 'reading', 'openai', 'gpt-6-astra');
    expect(resolveModel(db, 'aporia', 'reading', 'reasoning', {})).toMatchObject({ provider: 'openai', modelId: 'gpt-6-astra', source: 'override' });
    expect(resolveModel(db, 'other', 'reading', 'reasoning', {}).source).toBe('default');
    clearModelOverride(db, 'aporia', 'reading');
    expect(resolveModel(db, 'aporia', 'reading', 'reasoning', {}).source).toBe('default');
  });
  it('rejects an unknown AI_PROVIDER with a fix hint', () => {
    expect(() => resolveModel(fresh(), 'a', 't', 'regular', { AI_PROVIDER: 'mistral' })).toThrow(/AI_PROVIDER.*anthropic/);
  });
});
