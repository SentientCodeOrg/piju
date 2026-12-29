/**
 * The phone's rich-editor bridge — D4's message table in
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`. Both halves read these
 * types: `RichEditorView.tsx` (native) and `apps/mobile/editor/` (`shell.ts`
 * and its two entries, `page.ts` and `prose.ts`), which import them type-only.
 * No React Native here, so the page's own program can take it.
 *
 * ⚠️ THE PAGE IS NOT TRUSTED. It runs the editor over a person's prose and
 * whatever they pasted into it; {@link fromPage} is the only way a message
 * reaches native, and it drops anything not from the page's own document,
 * anything whose type is not in the table and anything of the wrong shape.
 */

import type { RichEditorLabels, RichEditorSpecKind } from '@piju/ui/components/app/richEditorSpec';

export interface Stored {
  id: number;
  name: string;
  url: string;
}

export interface Seed {
  spec: RichEditorSpecKind;
  labels: RichEditorLabels;
  /** The stored Markdown; its spelling in the box is the baseline. */
  stored: string;
  /** Unsaved text to put back, or null. */
  draft: string | null;
  /** The whole roster names a mention; only `onBoard !== false` is offered (the web's `/assignable`). */
  people: Array<{ id: number; name: string; onBoard?: boolean }>;
  /** Folded title → note id (`wikiTargets`), as pairs: JSON has no Map. */
  wiki: Array<[string, number]>;
  scheme: 'light' | 'dark';
  tokens: Record<string, string>;
  mentionUnknown: string;
  /** Whether the `/` menu offers tasks and notes: false for a task on no board. */
  links: boolean;
  /** `'inline'` (a note): no files block — every file goes into the prose (`RichEditorSpec.uploads`). */
  uploads: boolean | 'inline';
  /** The full-page editor: no web bar (native draws its own), and the box fills the page. */
  bare?: boolean;
  /** The drawer's composer: no web bar (native draws its own), the box keeps its own height. */
  nobar?: boolean;
  /** A view-only note (phase P): the box reads, never edits — no bar, its pictures drawn as the editor draws them. */
  readOnly?: boolean;
  /**
   * The prose page only (phone live editing plan §4.2): the room this box may join. `host` is the pairing's
   * hostname, which a ticket's `url` must be on (`onAppHost`). Absent: no room, the box is today's editor.
   */
  room?: { doc: 'note' | 'task'; id: number; host: string };
}

/** `POST …/collab-ticket`'s answer as the relay hands it back (`proseEditor/types.ts` `Ticket` / `NoTicket`, restated: the phone's program imports nothing from `resources/js`). */
export type TicketAnswer =
  | { collab?: true; ticket: string; schema: number; doc: string; role?: 'rw' | 'ro'; url: string }
  | { collab: false; reason: string };

/**
 * What the full-page editor's native bar can ask of the box, in its order —
 * the web toolbar's own `data-rich-do` actions, plus `mention` (the `/`
 * menu's) and `subtask` (the bar's `data-rich-subtask` button). The closed list both halves check: a `command` outside it does
 * nothing, and `active` names only these.
 */
export const COMMANDS = [
  'mention', 'link', 'h1', 'h2', 'h3', 'bold', 'italic', 'underline', 'highlight', 'strikeThrough',
  'insertUnorderedList', 'insertOrderedList', 'checklist', 'quote', 'code', 'subtask',
] as const;
export type Command = typeof COMMANDS[number];

export type ToPage =
  | ({ type: 'seed' } & Seed)
  | { type: 'theme'; scheme: 'light' | 'dark'; tokens: Record<string, string> }
  | { type: 'focusBox'; start?: boolean }
  /** Native's "Done": the page blurs its box, which commits and posts `blur`. */
  | { type: 'blurBox' }
  /** Post `caret` again, where it is now: the keyboard has just come up. */
  | { type: 'caret' }
  | { type: 'flush'; seq: number }
  | { type: 'links'; seq: number; groups: Array<{ key: string; label: string; items: Array<{ title: string; url: string; done: boolean }> }> }
  | { type: 'picked'; seq: number; names: string[] }
  | { type: 'uploaded'; seq: number; stored: Stored | null }
  | { type: 'clear' }
  /** One press on the full-page editor's native bar. */
  | { type: 'command'; do: Command }
  /** The Nth heading (h1–h6, document order) scrolls into view — by index, the box may drop ids. */
  | { type: 'reveal'; index: number }
  /** The answer to `image`: a `data:` URL to draw, or null — the stand-in stays. */
  | { type: 'image'; seq: number; url: string | null }
  // ---- the prose page only (phone live editing plan §4.2): the relay's half of a room
  /** The answer to `ticket`: what the host fetched, or null when it could not ask. */
  | { type: 'ticketed'; seq: number; answer: TicketAnswer | null }
  /** One socket's event, from the relay: frames are base64, in arrival order. */
  | { type: 'sock'; id: number; ev: 'open' }
  | { type: 'sock'; id: number; ev: 'message'; b64: string[] }
  | { type: 'sock'; id: number; ev: 'close'; code: number; reason: string }
  /** Leave the room: answered by one `left`. `discard` undoes this reader's own edits first (M9). */
  | { type: 'leave'; seq: number; discard?: true }
  /** One local transaction: the note AI's Insert (`top`) and Replace (`all`); answered by `written`. */
  | { type: 'write'; seq: number; markdown: string; at: 'top' | 'all' };

export type FromPage =
  | { type: 'ready'; rich: boolean }
  | { type: 'seeded'; baseline: string }
  /** `sent`: only while bound — the box's `data-rich-unsent` is absent, so this edit's frames are in the relay (M12). */
  | { type: 'input'; markdown: string; sent?: boolean }
  | { type: 'commit'; markdown: string }
  | { type: 'focus' }
  | { type: 'blur' }
  | { type: 'height'; px: number }
  | { type: 'caret'; y: number }
  | { type: 'flushed'; seq: number; markdown: string }
  | { type: 'linkQuery'; seq: number; query: string }
  | { type: 'pick'; seq: number; image: boolean }
  | { type: 'upload'; seq: number; pick: number; index: number }
  | { type: 'subtask'; title: string }
  | { type: 'open'; href: string }
  /** An `/attachments/{id}/` picture in the box: native fetches it with the device's credential (phase P, owner decision 3). */
  | { type: 'image'; seq: number; id: number }
  /** The formats the caret stands in, on every selection change: the native bar lights them. */
  | { type: 'active'; formats: Command[] }
  // ---- the prose page only (phone live editing plan §4.2)
  /** Bound: what the box says after a change no `input` reported (a peer's edit), trailing 500 ms. */
  | { type: 'text'; markdown: string }
  /** The provider asks for a ticket: the first join, every refresh, every reconnect. */
  | { type: 'ticket'; seq: number }
  | { type: 'sockOpen'; id: number; url: string }
  | { type: 'sockSend'; id: number; b64: string }
  | { type: 'sockClose'; id: number }
  /** `prose:room`: `{bound: true}` on joining; on leaving, `stored` is the host's base from now on and `keep` says its draft is news. */
  | { type: 'room'; bound: boolean; stored?: string; keep?: boolean }
  /** `prose:stored`: a store landed; `updatedAt` is the row's own stamp, or null. */
  | { type: 'stored'; markdown: string; updatedAt: string | null }
  /** `prose:acked`: Node has every edit of this box. The page posts any pending `input` first. */
  | { type: 'acked' }
  /**
   * M12: `data-rich-unsent` changed while bound, which no edit may follow (a close). `input.sent` says the same
   * with an edit; this one is the whole of it when none comes.
   */
  | { type: 'sent'; sent: boolean }
  /** The one answer to `leave` (§4.2): `fork` is `kept`'s, `keep` without it is `prose:room`'s, neither is a box with nothing to say. */
  | { type: 'left'; seq: number; text: string; stored: string; keep: boolean; fork: boolean }
  | { type: 'written'; seq: number; done: boolean };

/** `?` is absent-or-that; `nullableString` is a string or null; `b64` is a frame, capped below. */
type Kind = 'string' | 'number' | 'boolean' | 'commands' | 'string?' | 'boolean?' | 'nullableString' | 'b64';

/**
 * ⚠️ A FRAME IS BASE64, AND CAPPED: Node's `maxPayload` is 8 MiB (`collab/src/server.ts`), which is 11.2 M
 * characters of base64. The page is not trusted, so one message cannot be more than this.
 */
export const B64_MAX = 12_000_000;

const SHAPES: { [T in FromPage['type']]: Record<string, Kind> } = {
  ready: { rich: 'boolean' },
  seeded: { baseline: 'string' },
  input: { markdown: 'string', sent: 'boolean?' },
  commit: { markdown: 'string' },
  focus: {},
  blur: {},
  height: { px: 'number' },
  caret: { y: 'number' },
  flushed: { seq: 'number', markdown: 'string' },
  linkQuery: { seq: 'number', query: 'string' },
  pick: { seq: 'number', image: 'boolean' },
  upload: { seq: 'number', pick: 'number', index: 'number' },
  subtask: { title: 'string' },
  open: { href: 'string' },
  image: { seq: 'number', id: 'number' },
  active: { formats: 'commands' },
  text: { markdown: 'string' },
  ticket: { seq: 'number' },
  sockOpen: { id: 'number', url: 'string' },
  sockSend: { id: 'number', b64: 'b64' },
  sockClose: { id: 'number' },
  room: { bound: 'boolean', stored: 'string?', keep: 'boolean?' },
  stored: { markdown: 'string', updatedAt: 'nullableString' },
  acked: {},
  sent: { sent: 'boolean' },
  left: { seq: 'number', text: 'string', stored: 'string', keep: 'boolean', fork: 'boolean' },
  written: { seq: 'number', done: 'boolean' },
};

const isCommands = (value: unknown): boolean =>
  Array.isArray(value) && value.length <= COMMANDS.length && value.every((one) => (COMMANDS as readonly unknown[]).includes(one));

function valid(kind: Kind, value: unknown): boolean {
  switch (kind) {
    case 'commands': return isCommands(value);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'string?': return value === undefined || typeof value === 'string';
    case 'boolean?': return value === undefined || typeof value === 'boolean';
    case 'nullableString': return value === null || typeof value === 'string';
    case 'b64': return typeof value === 'string' && value.length <= B64_MAX;
    default: return typeof value === kind;
  }
}

/**
 * One message from the page, or null. `url` is `nativeEvent.url`: the page is
 * loaded from a string with no `baseUrl`, so iOS reports `about:blank`
 * (`RNCWebViewImpl.m:855-859`). Android reports the SENDER'S ORIGIN wherever
 * the System WebView has `WEB_MESSAGE_LISTENER` (every one above the 105
 * floor; `RNCWebView.java:250-262` → `sourceOrigin.toString()`), and a document
 * from `loadDataWithBaseURL("")` has an opaque origin, `"null"`; only the old
 * `@JavascriptInterface` fallback reports `getUrl()`, `about:blank` or `""`.
 * Anything else is a document that is not ours.
 *
 * ⚠️ `"null"` IS EVERY OPAQUE ORIGIN, and that listener is injected into every
 * frame (`Set.of("*")`, `isMainFrame` ignored). What keeps a sandboxed or
 * `data:` frame from posting as the page is the page's CSP `frame-src 'none'`
 * and a page that never creates a frame or navigates — keep both.
 */
export function fromPage(url: string | undefined, data: string, os: string): FromPage | null {
  if (!(url === 'about:blank' || (os === 'android' && (url === '' || url === 'null')))) {
    return null;
  }

  let raw: unknown;

  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }

  if (typeof raw !== 'object' || raw === null || typeof (raw as { type?: unknown }).type !== 'string') {
    return null;
  }

  const type = (raw as { type: string }).type;

  if (!Object.prototype.hasOwnProperty.call(SHAPES, type)) {
    return null;
  }

  const clean: Record<string, unknown> = { type };

  for (const [key, kind] of Object.entries(SHAPES[type as FromPage['type']])) {
    const value = (raw as Record<string, unknown>)[key];

    if (!valid(kind, value)) {
      return null;
    }

    if (value !== undefined) {
      clean[key] = value;
    }
  }

  return clean as FromPage;
}

/** What `injectJavaScript` runs to hand the page one message. */
export function toPage(message: ToPage): string {
  return `window.__piju&&window.__piju(${JSON.stringify(message)});true;`;
}
