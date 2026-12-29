/**
 * S3a of `dev-docs/2026-09-25-desktop-os-integration.md`, §3 "Clipboard
 * shortcut": what to make of the text ⌃⌥V read off the pasteboard, before any
 * of it reaches the quick-add engine. Pure — no DOM, no network, no Tauri —
 * so it is exercised directly by vitest and by `quick.tsx`, which applies
 * what it returns.
 */

/** What the pasteboard held, once read. */
export type ClipboardPrefill =
  | { kind: 'url'; url: string }
  | { kind: 'text'; title: string; note: string }
  | null;

/**
 * What a prefill carries to the quick window (`takePrefill`, `quick:prefill`):
 * the raw text S3a read, or S3b's selected text with the link it held.
 */
export type PrefillPayload = string | { title: string; url: string } | null;

/**
 * S3b: what a Services "Add to PiJu" opens the box with. A link with its own,
 * different words is that title WITH that link; a link alone is the URL
 * S3a's way (held at once, its page's title asked for); text alone is S3a's
 * text; Finder's files alone are titled by the first one's name — and the
 * paths Finder also hands over as text are not words the reader chose.
 */
export function servicePrefill(held: { text: string | null; url: string | null; files: string[] }): PrefillPayload {
  const words = held.text?.trim() || null;
  const paths = words !== null && held.files.length > 0 && words.split(/\r\n|\r|\n/).every(line => /^(file:|\/)/i.test(line.trim()));
  const text = paths ? null : words;

  if (held.url !== null && text !== null && text !== held.url) {
    return { title: text, url: held.url };
  }

  return held.url ?? text ?? held.files[0] ?? null;
}

/** The longest title a task carries elsewhere in this box (`QuickAddLabels`' own field has no stated cap; 255 matches the server's `tasks.title`). */
const MAX_TITLE = 255;

/**
 * `text`, cut to at most `MAX_TITLE` characters — CODE POINTS, not UTF-16
 * units. `String.slice` cuts by unit and can land inside a surrogate pair (an
 * emoji, most everything past the Basic Multilingual Plane), which turns one
 * character into two lone surrogates — an unpaired one renders as �, and
 * `JSON.stringify` on a lone surrogate produces invalid UTF-8 once it is
 * written to a draft or a request body. `Array.from` splits on code points.
 *
 * @returns `[kept, overflow]` — what fits, and everything past it.
 */
function splitAtLimit(text: string, limit: number): [string, string] {
  const points = Array.from(text);

  if (points.length <= limit) {
    return [text, ''];
  }

  return [points.slice(0, limit).join(''), points.slice(limit).join('')];
}

/** `text`, cut to `MAX_TITLE` code points — the title fallback every caller outside this file uses. */
export function capTitle(text: string): string {
  return splitAtLimit(text, MAX_TITLE)[0];
}

/**
 * Whether `text` — already trimmed — is one address and nothing else: no
 * surrounding words, no second line. A URL with a space in it is a sentence
 * that happens to start with one, and belongs in the text branch instead.
 */
export function isSoleUrl(text: string): boolean {
  if (text === '' || /\s/.test(text)) {
    return false;
  }

  try {
    const parsed = new URL(text);

    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * What ⌃⌥V opens the box with.
 *
 * ⚠️ EMPTY OR NON-TEXT — an image, nothing at all — IS `null`, and quick add
 * opens exactly as ⌃⌥T does. `raw` is `null` for that case rather than `''`
 * so a caller need not first ask Rust whether the read even succeeded.
 *
 * ⚠️ A URL'S OWN LENGTH IS UNTOUCHED HERE — `capTitle()` is applied only
 * where the address is DRAWN as a title (`quick.tsx`'s own opening and
 * fallback), never to the address used to ask for its real one or to open it
 * later: truncating what is fetched or followed would break both.
 *
 * ⚠️ AN OVER-LONG FIRST LINE MOVES ITS OVERFLOW INTO THE NOTE, rather than
 * dropping it — a title cut off mid-sentence throws away words the reader
 * pasted on purpose; the note is exactly where the rest of a long paste
 * already goes.
 *
 * @param raw What Rust's `read_text()` answered, or `null`.
 */
export function parsePrefill(raw: string | null): ClipboardPrefill {
  // `undefined` should never arrive from a well-behaved caller — Rust's own
  // `read_text()` answers `null`, not the absence of a value — but a relayed
  // `call()` against an unmocked test double, or a very old build on the
  // other end of the wire, both answer `undefined`, and the same "open
  // empty" that a genuine `null` gets is the only sane thing to do with it.
  if (raw === null || raw === undefined) {
    return null;
  }

  const trimmed = raw.trim();

  if (trimmed === '') {
    return null;
  }

  if (isSoleUrl(trimmed)) {
    return { kind: 'url', url: trimmed };
  }

  const lines = trimmed.split(/\r\n|\r|\n/);
  const firstLine = lines[0].trim();
  const [title, overflow] = splitAtLimit(firstLine, MAX_TITLE);
  const rest = lines.slice(1).join('\n').trim();
  const note = overflow === '' ? rest : rest === '' ? overflow : `${overflow}\n${rest}`;

  return { kind: 'text', title, note };
}
