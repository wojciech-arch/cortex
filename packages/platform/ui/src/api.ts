import { z } from 'zod';

/** `body` is the parsed error reply, for callers that read structured details beyond `code` and `message`. */
export class ApiError extends Error {
  readonly body: unknown;
  constructor(readonly status: number, readonly code: string, message: string, options?: { cause?: unknown; body?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.body = options?.body;
  }
}

const errorBody = z.object({ code: z.string().min(1), message: z.unknown() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const finalHeaders = new Headers(headers);
  if (json !== undefined && !finalHeaders.has('content-type')) finalHeaders.set('content-type', 'application/json');
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      credentials: 'include',
      headers: finalHeaders,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch (err) {
    if (rest.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
    throw new ApiError(0, 'network', 'Network request failed. Check your connection and try again.', { cause: err });
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? parseJson(text) : undefined;
  if (!res.ok) {
    const parsed = errorBody.safeParse(data);
    const code = parsed.success ? parsed.data.code : `http-${res.status}`;
    const message = parsed.success && typeof parsed.data.message === 'string' && parsed.data.message ? parsed.data.message : `Request failed (${res.status}).`;
    throw new ApiError(res.status, code, message, { body: data });
  }
  if (text && data === undefined) {
    throw new ApiError(res.status, 'invalid-response', 'The server returned a reply that is not JSON. Try again later.');
  }
  return data as T;
}
