/**
 * The one way a work-surface screen writes: a plain POST, read honestly.
 *
 * ⚠️ WHY NOT `router.post()` — dev-docs/2026-09-06-pijuapp-work-surfaces.md
 * §3.5. `transport-interceptor.js` fabricates a `202 {"success":true,
 * "queued":true}` for a write the offline outbox has taken, and it does this
 * for exactly two paths in the whole product — `POST /items/{id}/complete`
 * and `POST /items/{id}/reopen` — which is precisely what Focus writes for
 * "Done" and for a step. `grep -rn inertia` over `offline-outbox.js`,
 * `offline-store.js` and `transport-interceptor.js` returns zero hits: none
 * of them knows Inertia exists, so a caller that read that fabricated 2xx as
 * an Inertia response would see a redirect with no `X-Inertia` header and
 * turn it into a full navigation, blanking the page over a write the outbox
 * had actually accepted. Plain `fetch`, read by the caller itself, is what
 * `Trash.tsx`'s own `post()` already does and what this file extracts —
 * §3.5 is the section this page's write.ts was written for.
 *
 * ⚠️ BOTH CHECKS, NOT ONE — ported from `focus.js:113` unchanged. A 200
 * carrying `{"success": false}` is how this product refuses a write the
 * service would not perform (a stale checklist index, a task somebody else
 * already deleted); reading `response.ok` alone would tell the reader a task
 * is done, or a box ticked, when the server has just said the opposite. Both
 * `response.ok` AND `payload.success === true` must hold for `ok`.
 *
 * ⚠️ `queued` IS CHECKED FIRST, BEFORE EITHER OF THOSE. The fabricated 202
 * carries `success: true` as well as `queued: true` — it has to, so the
 * eleven vanilla modules built for it read it as "this worked" — so a caller
 * that checked `ok` before `queued` would still land on `ok` and never learn
 * the write is sitting in the outbox rather than on the server. Checking
 * `queued` first is what tells the two apart.
 *
 * ⚠️ A THROWING `fetch` NEVER REJECTS THIS FUNCTION. Offline with no outbox
 * registered, a DNS failure, a dropped connection mid-request — every one of
 * these throws before a `Response` exists at all, and a caller left to catch
 * a rejection would have to duplicate the refusal branch at every call site.
 * It resolves to `{ kind: 'refused', error: null, body: {} }` instead, the
 * same shape a nothing-came-back server answer would produce.
 *
 * ⚠️ A NON-JSON BODY IS NOT A CRASH EITHER. A lapsed session answers these
 * endpoints with a redirect to the sign-in page, whose body is HTML; the
 * `.catch(() => ({}))` on `response.json()` is what keeps that from throwing
 * out of this function, the same guard `Trash.tsx`'s own `post()` makes.
 *
 * ⚠️ `Trash.tsx` KEEPS ITS OWN `post()` RATHER THAN BEING SWITCHED TO CALL
 * THIS ONE. Its version returns a richer `Answer` (a `tally`, a `queued`
 * flag, a `reason`) shaped for `reportOn()`'s bulk-tally reading, and Trash
 * is not a file this batch owns — a page in dev-docs' work-surfaces list
 * that later touches it can fold the two together; this file does not do
 * that unasked.
 *
 * ⚠️ `upload()`, ADDED FOR THE FILES PAGE'S ICON PICTURE — the one multipart
 * request in this product (`POST /spaces/{id}/icon`). It sends `FormData`
 * rather than a JSON string and, critically, sets no `Content-Type` header at
 * all: the browser writes one itself, boundary included, and a hand-set
 * header here would produce a body PHP cannot parse — an empty `$_FILES`
 * that reads as "no picture was sent" rather than as an error anybody could
 * act on. Everything past that — the CSRF header, the `queued`/`ok`/`refused`
 * reading — is `post()`'s own logic, factored into `send()` so neither
 * function repeats it.
 *
 * ⚠️ THE REFUSAL READ IS WIDER THAN `payload.error` NOW, because three
 * different shapes reach these endpoints and only two of them carry that key:
 *   1. `{ success: false, error: "…" }` — a service's own 403/422.
 *   2. `{ success: false, error: "…", message: "…", errors: {...} }` — a
 *      `FormRequest` failure; this project's own `failedValidation()` adds
 *      `success`/`error`, so it already reads like (1).
 *   3. `{ message: "…", errors: { field: ["…"] } }` — a PLAIN Laravel
 *      `ValidationException`, carrying no `error` key at all. `POST
 *      /spaces/{id}/icon` raises exactly this for a file over the KB cap, so
 *      `payload.error` was `undefined` and the reader saw the generic
 *      `labels.saveFailed` instead of learning the file was too big.
 * `refusalMessage()` below falls back from `payload.error` to the first
 * message in `payload.errors` (whichever field happens to be first — the
 * caller has no way to prefer one field over another here) and then to
 * `payload.message`, landing on `null` only when none of the three says
 * anything.
 */

import { AI_CONSENT_REQUIRED } from '@piju/core/wire/aiConsent';
import { askAiConsent } from './aiConsent';

export type Json = Record<string, unknown>;

export type WriteResult =
  | { kind: 'ok'; body: Json }
  | { kind: 'queued' }
  | { kind: 'refused'; error: string | null; body: Json; unreachable?: true; status?: number };

function firstErrorsMessage(errors: unknown): string | null {
  if (errors === null || typeof errors !== 'object') {
    return null;
  }

  for (const messages of Object.values(errors as Record<string, unknown>)) {
    if (Array.isArray(messages) && typeof messages[0] === 'string' && messages[0] !== '') {
      return messages[0];
    }
  }

  return null;
}

function refusalMessage(payload: Json): string | null {
  if (typeof payload.error === 'string' && payload.error !== '') {
    return payload.error;
  }

  const fromErrors = firstErrorsMessage(payload.errors);

  if (fromErrors !== null) {
    return fromErrors;
  }

  return typeof payload.message === 'string' && payload.message !== '' ? payload.message : null;
}

function csrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

async function send(url: string, init: RequestInit, asked = false): Promise<WriteResult> {
  let response: Response;

  try {
    response = await fetch(url, init);
  } catch {
    return { kind: 'refused', error: null, body: {}, unreachable: true };
  }

  const payload: Json = await response.json().catch((): Json => ({}));

  if (payload.queued === true) {
    return { kind: 'queued' };
  }

  if (response.ok && payload.success === true) {
    return { kind: 'ok', body: payload };
  }

  // ⚠️ THE ONE PLACE EVERY WEB AI CALL PASSES (steps, note summary/rewrite, Plan
  // with AI): the server refuses until this person has allowed Anthropic to read
  // their text. Ask, store the yes, send the same request once more. "Not now"
  // falls through as a refusal whose `error` is the sentence, not the machine code.
  if (payload.error === AI_CONSENT_REQUIRED && !asked) {
    if (await askAiConsent() && (await post('/ai-consent', {})).kind === 'ok') {
      return send(url, init, true);
    }

    return { kind: 'refused', error: typeof payload.message === 'string' ? payload.message : null, body: payload, status: response.status };
  }

  return { kind: 'refused', error: refusalMessage(payload), body: payload, status: response.status };
}

/**
 * ⚠️ FIXER ROUND — `extraHeaders`, ADDED FOR `X-Offline-Queue: '1'`
 * (`task-drawer.js:115`'s own `HELD_IF_OFFLINE`, sent at `:8646` beside a
 * `base`). `offline-outbox.js`/`transport-interceptor.js` only hold a write
 * carrying this header, and only ever answer it with the fabricated
 * `{success: true, queued: true}` this file's own docblock already reads as
 * `kind: 'queued'` — so a caller that wants THAT behaviour has to be able to
 * send the header, which `post()` had no door for. Optional and additive:
 * every existing caller passes none and gets exactly today's two headers.
 *
 * ⚠️ AND `keepalive`, ADDED 2026-09-10 FOR THE BOARD'S CARD-DETAIL SWITCHES —
 * work surfaces page 11 stage 3. `detail-picker.js:258-285` debounces that save
 * by 250ms and then flushes any still-pending one from a `pagehide` listener
 * with `keepalive: true`, and its own comment says what the flag is buying:
 * *"WITHOUT THIS THE DEBOUNCE EATS THE CHOICE… throwing a switch and pressing
 * one inside SETTLE_MS would unload the page with the save still queued and
 * nothing to show for it."* A flush that goes out as an ordinary `fetch` is a
 * request the browser is free to cancel as the document goes away, which is the
 * same lost write by a slower route.
 *
 * ⚠️ IT IS A `fetch` INIT FLAG, NOT A HEADER, which is why `extraHeaders` could
 * not already carry it: `keepalive` tells the browser to let the request outlive
 * the document, and nothing about it reaches the server. The 64 kB body limit
 * the standard puts on a keepalive request is not a constraint any caller here
 * comes near — the board posts an array of at most five words.
 *
 * ⚠️ AND IT IS NOT THE DEFAULT. A keepalive request cannot be aborted and is
 * counted against a small per-origin budget, so it is worth spending only where
 * the page is going away underneath the write. Every existing caller passes
 * nothing and behaves exactly as it did.
 */
export async function post(
  url: string,
  body: Json,
  extraHeaders?: Record<string, string>,
  keepalive?: boolean,
  method: 'POST' | 'PUT' | 'DELETE' = 'POST'
): Promise<WriteResult> {
  return send(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': csrfToken(),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    ...(keepalive === true ? { keepalive: true } : {}),
  });
}

/** {@link post} for a route that replaces a whole set — `PUT /items/{id}/reminders`. */
export function put(url: string, body: Json): Promise<WriteResult> {
  return post(url, body, undefined, undefined, 'PUT');
}

/** The icon picture, and the only multipart call in the product — see this file's own docblock. */
export async function upload(url: string, form: FormData): Promise<WriteResult> {
  return send(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': csrfToken(),
    },
    body: form,
  });
}

/** Every message in a `{field: string[]}` 422 envelope, lifted to one array per field — the shape `errors` takes on {@link SavedResult}, for a form that shows more than the first field's complaint. */
function fieldErrors(errors: unknown): Record<string, string[]> {
  if (errors === null || typeof errors !== 'object') {
    return {};
  }

  const out: Record<string, string[]> = {};

  for (const [field, messages] of Object.entries(errors as Record<string, unknown>)) {
    if (Array.isArray(messages)) {
      out[field] = messages.filter((message): message is string => typeof message === 'string');
    }
  }

  return out;
}

export type SavedResult =
  | { kind: 'ok'; message: string | null; body: Json }
  | { kind: 'refused'; error: string | null; errors: Record<string, string[]>; body: Json };

/**
 * The `AnswersSettingsPanel::settingsSaved()` transport — `X-Tasks-Panel: 1`
 * in, `{ok, message, status}` out. This is work surfaces page 14's own
 * addition, beside `post()` and `upload()` above rather than a change to
 * either: `post()` is keyed on `payload.success` and answers `ResolvesTaskAccess`
 * correctly for the seven `/teams/*` writes that still call it; `settingsSaved()`'s
 * envelope is shared by nineteen controllers across the product and is not
 * this file's to reshape. So the React side learns to read the fourth
 * envelope instead of the server learning to speak the other three.
 *
 * ⚠️ FOUR ENVELOPES REACH THIS FUNCTION'S CALLERS, AND ONLY ONE HAS AN `ok`
 * KEY:
 *   A. `settingsSaved()` itself: `{ok: bool, message: string|null, status}`.
 *   B. `FormRequest::failedValidation()`: `{success: false, error, message,
 *      errors: {field: string[]}}`, 422.
 *   C. A plain `Request::validate()` failure: Laravel's own raw
 *      `{message, errors}` — no `success`, no `error`.
 *   D. `ResolvesTaskAccess`: `{success: true, …}` / `{success: false, error}`
 *      — reaches this function only if a caller points it at one of those
 *      routes by mistake, and reads correctly anyway (see the fallback below).
 * `payload.ok` distinguishes A from the rest; B, C and D are read by the same
 * `error` → first of `errors` → `message` ladder `post()`'s own
 * `refusalMessage()` already walks, reused here rather than duplicated.
 *
 * ⚠️ A 401/419 REDIRECTS TO `/login` RATHER THAN REPORTING A FAILED SAVE — a
 * behaviour `post()` deliberately does NOT have. `post()`'s callers are task
 * writes where a lapsed session is one more `refused` among many; a workspace
 * settings save is the one place `useSettingsForm.ts` already treats a
 * 401/419 as "leave for `/login`", never as "that could not be saved" — the
 * same session-expiry sentence a reader would otherwise be told to fix by
 * retyping a form that was never wrong.
 *
 * ⚠️ FORMDATA, EXACTLY AS `upload()` SENDS IT — no `Content-Type` header when
 * the body is `FormData`; the browser writes the multipart boundary itself.
 * The workspace picture and the waiver's proof document are the two
 * multipart writes on this page.
 */
export async function saved(url: string, body: Json | FormData): Promise<SavedResult> {
  const isForm = body instanceof FormData;

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: isForm
        ? {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Tasks-Panel': '1',
          }
        : {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Tasks-Panel': '1',
          },
      body: isForm ? body : JSON.stringify(body),
    });
  } catch {
    return { kind: 'refused', error: null, errors: {}, body: {} };
  }

  // A lapsed session, not a failed save — see this function's own docblock.
  if (response.status === 401 || response.status === 419) {
    window.location.assign('/login');

    return { kind: 'refused', error: null, errors: {}, body: {} };
  }

  // Whatever body came with a 403 — a plain "Forbidden" from middleware carries
  // none at all, and `assertAdminOf()`'s own refusal carries envelope B.
  if (response.status === 403) {
    const payload: Json | null = await response.json().catch((): null => null);

    return {
      kind: 'refused',
      error: payload !== null ? refusalMessage(payload) : response.statusText,
      errors: payload !== null ? fieldErrors(payload.errors) : {},
      body: payload ?? {},
    };
  }

  const payload: Json | null = await response.json().catch((): null => null);

  // A stray HTML redirect looks like this — see this function's own docblock.
  if (payload === null) {
    return { kind: 'refused', error: null, errors: {}, body: {} };
  }

  if (payload.ok === true) {
    return { kind: 'ok', message: typeof payload.message === 'string' ? payload.message : null, body: payload };
  }

  if (payload.ok === false) {
    return {
      kind: 'refused',
      error: typeof payload.message === 'string' ? payload.message : null,
      errors: fieldErrors(payload.errors),
      body: payload,
    };
  }

  // No `ok` key at all — envelopes B, C and D, all read by the same ladder.
  return {
    kind: 'refused',
    error: refusalMessage(payload),
    errors: fieldErrors(payload.errors),
    body: payload,
  };
}

/**
 * The one way a work-surface screen READS a JSON endpoint — `GET /items/{id}`
 * is the only one so far, the task the schedule panel seeds itself from.
 *
 * ⚠️ IT IS NOT AN INERTIA VISIT, for the reason this file's own docblock gives
 * for the writes: a JSON endpoint answers with no `X-Inertia` header, and
 * Inertia turns an answer it cannot read into a full navigation — blanking the
 * page over a read. `Tests\Feature\WorkSurfacesWriteWithFetchTest::
 * test_no_governed_file_calls_fetch_directly` therefore refuses a bare `fetch`
 * under `resources/js/web/app/**` for a GET exactly as it does for a POST, and
 * this function is where that GET belongs. Batch 8m reported the conflict from
 * `web/app/schedule/post.ts` rather than working around it.
 *
 * ⚠️ NO CSRF HEADER. A GET changes nothing, the token is not checked on one,
 * and sending it would be the only place in this file that sets a header the
 * endpoint has no use for. Everything else — the `queued`-first order, both
 * the `response.ok` AND `payload.success === true` checks, the non-JSON body
 * guard, a throwing `fetch` resolving rather than rejecting — is `send()`'s,
 * unchanged, so a read refuses in exactly the shape a write does.
 */
export async function read(url: string): Promise<WriteResult> {
  return send(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
}
