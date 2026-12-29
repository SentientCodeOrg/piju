/**
 * The only way Node reaches data: Laravel's internal endpoints, with a shared secret.
 * No X-Forwarded-* header here, and none must be added: Laravel refuses any request that
 * carries one (`App\Http\Middleware\CollabInternal`).
 */
export type Verb = 'load' | 'store' | 'head';

export interface Answer {
  status: number;
  body: Record<string, any>;
}

export type Internal = (verb: Verb, payload: Record<string, unknown>) => Promise<Answer>;

export function laravel(base: string, secret: string): Internal {
  return async (verb, payload) => {
    const res = await fetch(`${base}/api/v1/internal/collab/${verb}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Collab-Secret': secret },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let body = {};

    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      // A non-JSON body is an error page: the status tells.
    }

    return { status: res.status, body };
  };
}
