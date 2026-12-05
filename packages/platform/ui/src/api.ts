import { z } from 'zod';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

const errorBody = z.object({ code: z.string().min(1), message: z.string().optional() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      credentials: 'include',
      headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, 'network', 'Network request failed. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? parseJson(text) : undefined;
  if (!res.ok) {
    const parsed = errorBody.safeParse(data);
    const code = parsed.success ? parsed.data.code : `http-${res.status}`;
    const message = parsed.success && parsed.data.message ? parsed.data.message : `Request failed (${res.status}).`;
    throw new ApiError(res.status, code, message);
  }
  if (text && data === undefined) {
    throw new ApiError(res.status, 'invalid-response', 'The server returned a reply that is not JSON. Try again later.');
  }
  return data as T;
}
