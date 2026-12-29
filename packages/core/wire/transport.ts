/**
 * The `Transport` everything else is written against, over `fetch`.
 *
 * ⚠️ THE ONLY FILE IN THIS CLIENT THAT MAKES A REQUEST. `src/wire/` builds the
 * requests and reads the answers, `src/store/` decides what to send and what to
 * keep, and neither of them has ever touched the network — which is why all of
 * it is testable with no server. This is the seam where that stops being true,
 * so it is deliberately small and has no opinions: it does not retry, it does
 * not parse an error, and it does not decide anything about a status.
 *
 * ⚠️ AND IT THROWS ONLY WHEN THERE WAS NO ANSWER. That distinction is the
 * foundation the whole queue stands on — `drain()` treats a rejection as "may
 * or may not have reached the server, keep the key, send again" and a STATUS as
 * a decision. A transport that threw for a 500 would turn every server error
 * into an unbounded retry of a write the server had already refused.
 */

import { type Transport, type WireRequest, type WireResponse } from './types';

export class TransportError extends Error {
  // A field and an assignment: a parameter property emits code, and the crash
  // gate runs this source under Node's type stripping. See `tsconfig.json`.
  readonly reason?: unknown;

  constructor(message: string, reason?: unknown) {
    super(message);
    this.name = 'TransportError';
    this.reason = reason;
  }
}

/** The slice of `fetch` this needs, so a test can supply its own. */
export type Fetch = (url: string, init: {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}) => Promise<{
  status: number;
  headers: { forEach(visit: (value: string, key: string) => void): void };
  text(): Promise<string>;
}>;

export interface HttpTransportOptions {
  /** Origin only, as `readBaseUrl` returns it. */
  baseUrl: string;
  token: string;
  fetch?: Fetch;
  /** Milliseconds before a request is abandoned. A phone changing cell is the case. */
  timeoutMs?: number;
  /** `<app>/<version>[ <ota-update-id>]`, sent as `X-Piju-Client` — what /system/apps lists. */
  client?: string;
}

export const DEFAULT_TIMEOUT_MS = 30_000;

function urlFor(baseUrl: string, request: WireRequest): string {
  const query = new URLSearchParams(request.query ?? {}).toString();

  return `${baseUrl}${request.path}${query ? `?${query}` : ''}`;
}

/**
 * ⚠️ LOWER-CASED, WHICH EVERY READER OF THEM ALREADY EXPECTS. `fetch`'s
 * `Headers` is case-insensitive and iterates lower-cased, so the plain object
 * this produces is too — `readBatch` and `pull`'s echo reader both check the
 * canonical spelling AND the lower-cased one for exactly this reason.
 */
function headersOf(response: { headers: { forEach(visit: (value: string, key: string) => void): void } }) {
  const headers: Record<string, string> = {};

  response.headers.forEach((value, key) => {
    headers[key] = value;
  });

  return headers;
}

/**
 * ⚠️ A BODY THAT IS NOT JSON COMES BACK AS THE RAW TEXT, NOT AS A THROW. A
 * proxy's HTML 502 and a Laravel error page are both answers, and the layers
 * above already know what to do with one: `readBatch` reads a 5xx as retry
 * before it looks at the body at all, and `pull` refuses a page that is not an
 * object. Throwing here would relabel them as "no answer" and put a decided
 * write back on the wire.
 */
function bodyOf(text: string): unknown {
  if (text === '') {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function httpTransport(options: HttpTransportOptions): Transport {
  return transportFor(options, {
    // ⚠️ LAST, SO NOTHING CAN OVERRIDE IT. The token is attached here and
    // nowhere else, which is what stops a caller forgetting one, logging one,
    // or putting one in a queue row that outlives it — and spreading
    // `request.headers` AFTER this line made that a convention rather than a
    // guarantee: any request carrying the key would have replaced the
    // credential, or removed it, with no error anywhere.
    Authorization: `Bearer ${options.token}`,
  });
}

/**
 * The same transport with no credential on it.
 *
 * ⚠️ THIS IS THE ONE CALLER THAT HAS NO TOKEN YET, AND IT IS A SEPARATE
 * FUNCTION SO THAT STAYS OBVIOUS. `httpTransport({ token: '' })` would send
 * `Authorization: Bearer ` on every request — a header the server reads,
 * refuses, and logs, for callers who had simply not signed in yet. Sign-in is
 * the only thing that may use this, and it says so by name.
 */
export function publicTransport(options: Omit<HttpTransportOptions, 'token'>): Transport {
  return transportFor(options, {});
}

function transportFor(
  options: Omit<HttpTransportOptions, 'token'>,
  credential: Record<string, string>
): Transport {
  const send = options.fetch ?? (globalThis.fetch as unknown as Fetch);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (typeof send !== 'function') {
    throw new TransportError('No fetch in this runtime; pass one.');
  }

  return async (request: WireRequest): Promise<WireResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await send(urlFor(options.baseUrl, request), {
        method: request.method,
        headers: {
          Accept: 'application/json',
          // ⚠️ SET HERE, BECAUSE SERIALISING THE BODY IS THIS LAYER'S JOB AND
          // SO IS SAYING WHAT IT IS. `Batch` declared it for itself and nothing
          // else did, so the first request written without one — the sign-in —
          // reached Laravel as a body it would not parse: every field read back
          // as null and the reader was told the address they could plainly see
          // in the box was required. A caller may still override it; nobody
          // should have to remember to add it.
          ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(options.client ? { 'X-Piju-Client': options.client } : {}),
          ...request.headers,
          // Last, so nothing in `request.headers` can override it — see
          // `httpTransport` above for what that guarantee is worth.
          ...credential,
        },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: controller.signal,
      });

      return {
        status: response.status,
        headers: headersOf(response),
        body: bodyOf(await response.text()),
      };
    } catch (error) {
      // ⚠️ RE-THROWN, AND THAT IS THE CONTRACT. Dead network, DNS, a refused
      // connection, the timeout above: none of them is an answer, and `drain()`
      // is written to keep the batch and its key when it sees one.
      throw new TransportError('The request got no answer.', error);
    } finally {
      clearTimeout(timer);
    }
  };
}
