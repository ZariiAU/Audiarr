import { HttpError } from './auth.ts';

export class UpstreamError extends HttpError {
  /** HTTP status the upstream service answered with, if it answered at all. */
  upstreamStatus?: number;
  /** Seconds the service asked us to wait (Retry-After), if given. */
  retryAfter?: number;
  constructor(service: string, message: string, upstreamStatus?: number) {
    super(502, `${service}: ${message}`);
    this.upstreamStatus = upstreamStatus;
  }
}

/** fetch + JSON with a timeout and readable errors. */
export async function fetchJson<T>(
  service: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 15000, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const e = err as Error & { cause?: { code?: string; message?: string } };
    const reason =
      e.name === 'TimeoutError' ? 'request timed out' : (e.cause?.code ?? e.cause?.message ?? e.message);
    throw new UpstreamError(service, `could not connect (${reason})`);
  }
  const text = await res.text();
  if (!res.ok) {
    const err = new UpstreamError(service, `${res.status} ${res.statusText}${describeBody(text)}`, res.status);
    const retryAfter = Number(res.headers.get('retry-after'));
    if (retryAfter > 0) err.retryAfter = retryAfter;
    throw err;
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new UpstreamError(service, 'returned something that is not JSON (is the URL right?)');
  }
}

function describeBody(text: string): string {
  if (!text) return '';
  try {
    const body = JSON.parse(text);
    if (Array.isArray(body)) {
      const msgs = body.map((b) => b?.errorMessage).filter(Boolean);
      if (msgs.length) return ` - ${msgs.join('; ')}`;
    }
    if (body?.message) return ` - ${body.message}`;
    if (body?.error) return ` - ${body.error}`;
  } catch {
    /* not JSON */
  }
  return text.length < 200 && !text.includes('<') ? ` - ${text}` : '';
}

/** Small in-memory TTL cache that also de-duplicates concurrent lookups. */
export class TtlCache<V> {
  private store = new Map<string, { expires: number; value: Promise<V> }>();
  private ttlMs: number;
  private max: number;

  constructor(ttlMs: number, max = 500) {
    this.ttlMs = ttlMs;
    this.max = max;
  }

  get(key: string, load: () => Promise<V>): Promise<V> {
    const hit = this.store.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    const value = load();
    this.store.set(key, { expires: Date.now() + this.ttlMs, value });
    value.catch(() => this.store.delete(key));
    if (this.store.size > this.max) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    return value;
  }

  clear() {
    this.store.clear();
  }
}
