import type { z } from 'zod';

/** Models often wrap JSON in a code fence; strip it, then validate. Returns null on any failure, never the raw text. */
export function parseJsonReply<S extends z.ZodTypeAny>(text: string, schema: S): z.infer<S> | null {
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return null; }
  const r = schema.safeParse(raw);
  return r.success ? r.data : null;
}
