/**
 * An `/attachments/{id}/` picture in the phone's rich editor, drawn for real —
 * phase P of `dev-docs/2026-10-02-notes-bigger-items.md` (owner decision 3),
 * the desktop's `rich/images.ts` for a page that may fetch nothing.
 *
 * ⚠️ THE PAGE NEVER SEES A TOKEN OR A URL. It asks by id over the bridge;
 * this fetches `GET /api/v1/attachments/{id}` with the device's credential and
 * answers a `data:` URL (the page's CSP allows `img-src data:` and nothing
 * else). Not a picture, over {@link MAX_BYTES}, refused, offline: null, and the
 * page keeps its stand-in.
 *
 * ⚠️ KEYED BY THE ACCOUNT TOO: one server, two pairings in a row, never share a
 * picture; un-pairing calls {@link forgetImages}.
 *
 * ponytail: memory only, at most {@link KEEP_BYTES} — offline after a restart
 * draws the stand-in. A disk cache when that is asked for.
 */

import { TENANT_HEADER } from '@piju/core/wire/types';

/** Bigger pictures keep the stand-in: a data URL crosses the bridge as one injected script. */
export const MAX_BYTES = 2 * 1024 * 1024;
/** What the cache holds at most, in data-URL characters — the oldest go first. */
export const KEEP_BYTES = 20 * 1024 * 1024;

const held = new Map<string, Promise<string | null>>();
const sizes = new Map<string, number>();
let total = 0;

function forget(key: string): void {
  total -= sizes.get(key) ?? 0;
  sizes.delete(key);
  held.delete(key);
}

/** A short, non-reversible tag for the account — never the token itself in a key that outlives a log line. */
function accountOf(token: string): string {
  let hash = 5381;

  for (let at = 0; at < token.length; at += 1) hash = ((hash << 5) + hash + token.charCodeAt(at)) | 0;

  return (hash >>> 0).toString(36);
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard base64 — no `btoa` on every engine this runs on, and no binary string of a whole photo. */
export function base64(bytes: Uint8Array): string {
  let out = '';
  let at = 0;

  for (; at + 2 < bytes.length; at += 3) {
    const n = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
    out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
  }

  if (at < bytes.length) {
    const n = (bytes[at] << 16) | ((bytes[at + 1] ?? 0) << 8);
    out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + (at + 1 < bytes.length ? ALPHABET[(n >> 6) & 63] : '=') + '=';
  }

  return out;
}

const DIGITS = new Uint8Array(128);

for (let at = 0; at < ALPHABET.length; at += 1) DIGITS[ALPHABET.charCodeAt(at)] = at;

/** {@link base64}'s inverse, for the room relay's frames (phone live editing plan M7): padded standard base64 only. */
export function unbase64(text: string): Uint8Array {
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - pad);
  let o = 0;

  for (let at = 0; at < text.length; at += 4) {
    const n = (DIGITS[text.charCodeAt(at)] << 18) | (DIGITS[text.charCodeAt(at + 1)] << 12) | (DIGITS[text.charCodeAt(at + 2)] << 6) | DIGITS[text.charCodeAt(at + 3)];
    out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }

  return out;
}

async function fetchImage(baseUrl: string, token: string, tenantId: number, id: number, fetcher: typeof fetch): Promise<string | null> {
  try {
    const response = await fetcher(`${baseUrl}/api/v1/attachments/${id}`, {
      headers: { Accept: '*/*', Authorization: `Bearer ${token}`, [TENANT_HEADER]: String(tenantId) },
    });
    const type = (response.headers?.get?.('content-type') ?? '').split(';')[0].trim().toLowerCase();

    // A redirect to a sign-in page can answer 200: only a picture is ever drawn.
    if (!response.ok || !type.startsWith('image/')) return null;

    const bytes = new Uint8Array(await response.arrayBuffer());

    return bytes.length === 0 || bytes.length > MAX_BYTES ? null : `data:${type};base64,${base64(bytes)}`;
  } catch {
    return null;
  }
}

/** One picture, fetched once per session and server; a failure is forgotten so a later look tries again. */
export function imageDataUrl(
  pairing: { token: string } | null,
  baseUrl: string,
  tenantId: number,
  id: number,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  if (!pairing || !Number.isInteger(id) || id <= 0) return Promise.resolve(null);

  const key = `${baseUrl} ${accountOf(pairing.token)} ${id}`;
  const known = held.get(key);

  if (known) return known;

  const asked = fetchImage(baseUrl, pairing.token, tenantId, id, fetcher);

  held.set(key, asked);
  void asked.then((url) => {
    if (held.get(key) !== asked) return;
    if (url === null) { held.delete(key); return; }
    sizes.set(key, url.length);
    total += url.length;
    for (const oldest of held.keys()) {
      if (total <= KEEP_BYTES || oldest === key) break;
      forget(oldest);
    }
  });

  return asked;
}

/** Every picture — un-pairing and sign-out. */
export function forgetImages(): void {
  held.clear();
  sizes.clear();
  total = 0;
}
