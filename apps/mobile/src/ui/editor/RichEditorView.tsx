/**
 * The web's rich editor on the phone — D4 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`. A `react-native-webview`
 * over `EDITOR_HTML` (built from `apps/mobile/editor/`), spoken to through
 * `bridge.ts`; every port the page asks is answered here, from this device.
 *
 * ⚠️ `source={{ html }}` WITH NO `baseUrl`: the page's document is
 * `about:blank`, and so is the only `nativeEvent.url` a message is accepted
 * from (`bridge.ts`). `originWhitelist={['*']}` sends EVERY navigation to
 * `onShouldStartLoadWithRequest`, which refuses all but `about:blank` — the
 * default whitelist would hand a `mailto:` or `intent:` to `Linking` unasked.
 *
 * ⚠️ NO TOKEN, COOKIE OR SERVER URL EVER ENTERS THE PAGE. Links, people,
 * notes and uploads are answered from the local store and the online upload
 * path here; the page only ever sees names. The one exception is a room
 * ticket, handed to the prose page (`dev-docs/2026-10-06-phone-live-editing-plan.md`
 * M1): only native reaches the network, through `relay.ts`.
 *
 * ⚠️ THE PAGE IS CHOSEN ONCE PER MOUNT (M6), AND AT ONCE: a box given `room`
 * reads the phone switch's answer in memory (`editorHeld`), and `prose` serves
 * `PROSE_HTML`; none held, anything else, or no `room`, is today's
 * `EDITOR_HTML`. It never waits: `editorOf` refreshes the memory behind it for
 * the next open. A changed `source` would reload it.
 */

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { palette, type AccentName } from '@piju/ui/palette';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { linkOptions } from '@piju/core/view/linkOptions';
import { wikiTargets } from '@piju/core/view/wikiTargets';
import { AttachmentError, type Pickable } from '@piju/core/wire/attachments';
import { RICH_OFF, collabTicket, editorHeld, editorOf, outboxDrained, type Editor } from '@piju/core/wire/collab';
import { useApp } from '../state';
import { ACCENT_NAMES, DEFAULT_ACCENT, activeScheme, colour } from '../theme';
import { pickDocument, pickMedia } from '../attach';
import { openHref } from '../openHref';
import { originOf } from '../live/socket';
import { fromPage, toPage, type Command, type FromPage, type ToPage } from './bridge';
import { EDITOR_HTML } from './generated';
import { PROSE_HTML } from './generated-prose';
import { imageDataUrl } from './images';
import { useKeyboardShown } from './keyboard';
import { SETTLE_WAIT, createRelay, type Relay, type WireConstructor } from './relay';

/** One object each, never rebuilt: a new `source` reloads the page. */
const SOURCE = { html: EDITOR_HTML };
const PROSE = { html: PROSE_HTML };
/** How long `leave()` waits for `left`: the page holds the provider `SETTLE_WAIT` at most, then answers. */
const LEAVE_WAIT = SETTLE_WAIT + 500;
/** How long a close or a verb waits for the page's `flushed` before going on without it. */
const FLUSH_WAIT = 1500;
/** How long a page gets to answer `seeded` before this box is a plain field instead. */
const SEED_WAIT = 4000;
/**
 * A focus request is sent again this often, this many times, until the
 * KEYBOARD is up: the first can land before the web view is on screen (a
 * screen still sliding in), and then no keyboard comes up.
 *
 * ⚠️ NOT UNTIL THE PAGE SAYS `focus`. The DOM takes the focus either way, and
 * focused-without-keyboard is exactly the case (`CaptureSheet`'s rule): the
 * page's `focus` would end the retry after one try, keyboard down.
 */
const FOCUS_RETRY = 300;
const FOCUS_TRIES = 10;
const ALLOWED = ['*'];

const HIDDEN = { position: 'absolute', top: 0, left: 0, right: 0 } as const;
const FILL = { flex: 1 } as const;

/** What runs before the page's own script: the app's look on `:root`, as `theme` does. */
function early(look: { scheme: 'light' | 'dark'; tokens: Record<string, string> }): string {
  return `(function(r,t){for(var k in t)r.style.setProperty('--'+k,t[k]);r.style.colorScheme=${JSON.stringify(look.scheme)};r.dataset.theme=${JSON.stringify(look.scheme)};})(document.documentElement,${JSON.stringify(look.tokens)});true;`;
}

/** Set once a page has said it lacks `:has()`: this WebView will never draw the editor. */
let floor = false;
export function belowFloor(): boolean {
  return floor;
}

export interface RichEditorHandle {
  /** What the box says now, or null when the page did not answer in time. Never hangs. */
  flush(): Promise<string | null>;
  /** Native's "Done": the page blurs its box, which commits and posts `blur`. Ends a pending focus retry. */
  blur(): void;
  /** After a send: `fill(box, '', '', true)` on the page, baseline `''`. */
  clear(): void;
  /** Focus the box and raise the keyboard, retried until the keyboard is up. `start`: the caret on the first line, not the end. */
  focus(start?: boolean): void;
  /** One press on the full-page editor's native bar. */
  command(what: Command): void;
  /** Scroll the Nth heading (h1–h6, document order) into view. */
  reveal(index: number): void;
  /**
   * The prose page: leave the room (M4; `discard` undoes this reader's own edits first, M9). The page's one
   * `left`, or null with no page or past `SETTLE_WAIT` + 0.5 s — then the relay's receipt decides (M12).
   */
  leave(discard?: boolean): Promise<Left | null>;
  /** The prose page: one local transaction (the note AI's Insert `top`, Replace `all`); false when it did not land. */
  write(markdown: string, at: 'top' | 'all'): Promise<boolean>;
}

export type Left = Extract<FromPage, { type: 'left' }>;

export interface RichEditorViewProps {
  kind: 'description' | 'comment';
  tenantId: number;
  /** The board, for `/` links and `[[` notes; null offers neither. */
  spaceId: number | null;
  /** A note's own box: its `[[Own title]]` must not link itself, as on the server (`wikiTargets`' `exclude`). */
  noteId?: number;
  /** The stored Markdown the box opens on. */
  stored: string;
  /**
   * The baseline the host holds now. A page that comes back (a killed web
   * process, a reload), or a new box handed a `draft`, is seeded against IT,
   * never against `stored`: a pull may have moved the store under a dirty
   * draft, and the next save must still send what the person edited FROM as
   * `base`, or a colleague's edit is overwritten with no 409.
   */
  baseline?(): string | null;
  /** Unsaved text to put back over it, or null. */
  draft: string | null;
  /** The whole roster names a mention; only `onBoard !== false` is offered. */
  people: Array<{ id: number; name: string; onBoard?: boolean }>;
  /** The box's spelling of `stored`: what a save is compared with. */
  onSeeded(baseline: string): void;
  /** `sent`: only while bound — this edit's frames are already in the relay (M12). */
  onInput(markdown: string, sent?: boolean): void;
  onCommit(markdown: string): void;
  onFocus(): void;
  onBlur(): void;
  /** The WebView is below the floor, or its page never answered: draw a plain field instead. */
  onFloor(): void;
  /** Drawn in place of the web view until the page is seeded (the prose it replaces), so a tap never blanks the box. */
  cover?: React.ReactNode;
  /** A personal note is being written: the page and its frame take the gold tint instead of paper. */
  tinted?: boolean;
  /** Where the caret is, in window coordinates. */
  onCaret?(windowY: number): void;
  /**
   * The full-page editor: the web bar is not drawn, the web view fills its
   * parent and scrolls itself, and `seeded` does not focus — the host calls
   * `focus()` once its screen has finished arriving.
   */
  bare?: boolean;
  /** The drawer's composer: the web bar is not drawn (native draws its own), the box keeps its height and focuses on `seeded`. */
  nativeBar?: boolean;
  /** Shown while the box is empty, over the spec's own. */
  placeholder?: string;
  /** The formats the caret stands in (the native bar's). */
  onActive?(formats: Command[]): void;
  onSubtask?(title: string): void;
  /** Online only; throws `AttachmentError` with the sentence to show. Absent: no uploads. */
  onUpload?(file: Pickable): Promise<{ id: number; name: string }>;
  /** A note's box: no files block — every file goes into the prose, a picture inline and anything else as a link. */
  inlineUploads?: boolean;
  /** A view-only note: the same page, not editable, no bar, never focused — so its pictures draw as they do in the editor. */
  readOnly?: boolean;
  /** A sentence for the sheet: an upload refused, a sub-task with nothing selected. */
  say(message: string): void;
  /**
   * The live room this box may join (M3, M6). `id` is read at each ticket ask, so after `onNoteAdopted` the
   * POST names the copy. `undelivered`: a life ended bound without a completed `left`, and the relay's receipt
   * says Node may lack its draft (M12): queue that draft as a based save on its own base, resolving once it is
   * in the outbox (the ticket's outbox wait must see it).
   */
  room?: { doc: 'note' | 'task'; id: number; undelivered(): Promise<unknown> };
  /** `prose:room`: bound, or left with the base from now on (`stored`) and whether the draft is news (`keep`). */
  onRoom?(bound: boolean, stored?: string, keep?: boolean): void;
  /** `prose:stored`: a store landed. */
  onStored?(markdown: string, updatedAt: string | null): void;
  /** `prose:acked`: Node has every edit of this box. */
  onAcked?(): void;
  /** Bound: what the box says after a peer's edit, trailing 500 ms. */
  onText?(markdown: string): void;
}

const DETECT_NONE: ['none'] = ['none'];

/** Two receipts as one: delivered only if both are. */
const both = (a: Promise<boolean> | null, b: Promise<boolean>): Promise<boolean> =>
  (a === null ? b : Promise.all([a, b]).then(([x, y]) => x && y));

export const RichEditorView = forwardRef<RichEditorHandle, RichEditorViewProps>(function RichEditorView(props, ref) {
  const app = useApp();
  const live = useRef(props);
  live.current = props;
  // `<object>`: webview 14's typings default `P` to `undefined`, and
  // `WebViewProps & undefined` is `never` — every prop failed to typecheck.
  const web = useRef<WebView<object>>(null);
  const frame = useRef<View>(null);
  const [height, setHeight] = useState(120);
  const seeded = useRef(false);
  /** Whether this box has been seeded once: a later seed is a page that came back. */
  const once = useRef(false);
  /** Seeded, for drawing: the cover goes, the web view takes its place. */
  const [shown, setShown] = useState(false);
  /** The WebView's key. A dead render process is never reloaded, only replaced. */
  const [life, setLife] = useState(0);
  const seq = useRef(0);
  /** Asks waiting for the page's answer, by seq; each falls back on its own after its wait. */
  const answers = useRef(new Map<number, (answer?: unknown) => void>());
  const picks = useRef(new Map<number, Pickable[]>());
  const words = richEditorChrome[app.locale] ?? richEditorChrome.en;
  const scheme = activeScheme();
  const accent = ACCENT_NAMES.includes(app.look.accent) ? app.look.accent : DEFAULT_ACCENT;
  const plain = palette(scheme, accent as AccentName);
  const look = { scheme, tokens: props.tinted ? { ...plain, paper: plain['gold-tint'] ?? plain.paper } : plain };
  const paper = props.tinted ? colour.goldTint : colour.paper;
  const lookNow = useRef(look);
  lookNow.current = look;

  const send = (message: ToPage) => web.current?.injectJavaScript(toPage(message));
  /** The switch's answer in memory, once per mount (M6); none held: the old page, never a wait. */
  const [editor] = useState<Editor>(() => (props.room ? (editorHeld(app.transport) ?? RICH_OFF) : RICH_OFF));
  /** This box may join a room: the prose page, the switch's `on`, and a room to join. */
  const joins = editor.engine === 'prose' && editor.collab === 'on' && props.room !== undefined;
  /**
   * This life's relay (created at its seed), the dead lives' receipt no first ticket has read yet (every dead life's,
   * ANDed: a later life's clean receipt never hides an earlier one's undelivered draft), and whether this life was
   * seeded with a draft.
   */
  const relay = useRef<Relay | null>(null);
  const dead = useRef<Promise<boolean> | null>(null);
  const seededDraft = useRef(false);

  /** Send `message` and wait for the page's answer to its seq, or `fallback` after `wait`; the unmount answers every waiter. */
  function awaitPage<T>(message: (mine: number) => ToPage, wait: number, fallback: T): Promise<T> {
    const mine = (seq.current += 1);

    return new Promise((resolve) => {
      const done = (answer?: unknown) => { answers.current.delete(mine); resolve(answer === undefined ? fallback : answer as T); };
      answers.current.set(mine, done);
      setTimeout(done, wait);
      send(message(mine));
    });
  }
  const focusTries = useRef(0);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusStart = useRef(false);
  const keyboardUp = useRef(false);
  keyboardUp.current = useKeyboardShown();
  /** No more focus asks: the keyboard is up, or the reader went elsewhere (Done, another field, a close). */
  const stopFocus = () => {
    focusTries.current = 0;
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = null;
  };

  useImperativeHandle(ref, () => ({
    flush: () => (seeded.current ? awaitPage<string | null>((mine) => ({ type: 'flush', seq: mine }), FLUSH_WAIT, null) : Promise.resolve(null)),
    blur: () => { stopFocus(); send({ type: 'blurBox' }); },
    clear: () => send({ type: 'clear' }),
    focus: focusBox,
    command: (what) => {
      // ⚠️ ANDROID: a press after the keyboard went down would format with no keyboard to type in.
      if (Platform.OS === 'android') web.current?.requestFocus();
      send({ type: 'command', do: what });
    },
    reveal: (index) => send({ type: 'reveal', index }),
    leave: (discard) => (seeded.current
      ? awaitPage<Left | null>((mine) => (discard ? { type: 'leave', seq: mine, discard: true } : { type: 'leave', seq: mine }), LEAVE_WAIT, null)
      : Promise.resolve(null)),
    write: (markdown, at) => (seeded.current
      ? awaitPage<boolean>((mine) => ({ type: 'write', seq: mine, markdown, at }), FLUSH_WAIT, false)
      : Promise.resolve(false)),
  }), []);

  // The switch's memory, refreshed for the next open (`editorOf` asks at most once per `ASK_AGAIN`).
  useEffect(() => {
    if (live.current.room) void editorOf(app.transport);
  }, []);

  // A backgrounded app's sockets close; the opens asked while away go on `active` (M1, §4.3). `inactive` keeps them.
  useEffect(() => {
    if (!joins) return;
    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'background') relay.current?.pause();
      else if (next === 'active') relay.current?.resume();
    });

    return () => watch.remove();
  }, [joins]);

  // ⚠️ THE PAGE IS GONE: its sockets close with the receipt (M12), with any dead life's still unread. Undelivered, the host saves the draft.
  useEffect(() => () => {
    const gone = both(dead.current, relay.current?.receipt() ?? Promise.resolve(true));

    relay.current = null;
    dead.current = null;
    void gone.then((delivered) => { if (!delivered) void live.current.room?.undelivered(); });
  }, []);

  useEffect(() => {
    if (seeded.current) send({ type: 'theme', ...lookNow.current });
  }, [scheme, accent, props.tinted]);

  // A flush nobody will answer any more resolves now, never hangs a close.
  useEffect(() => () => {
    for (const done of [...answers.current.values()]) done();
    if (focusTimer.current) clearTimeout(focusTimer.current);
  }, []);

  // ⚠️ A PAGE THAT NEVER ANSWERS (no `ready`, a script error, a white-screened
  // WebView, a box never wired) IS A PLAIN FIELD, not a blank box until the sheet closes.
  useEffect(() => {
    const late = setTimeout(() => { if (!seeded.current) live.current.onFloor(); }, SEED_WAIT);

    return () => clearTimeout(late);
  }, [life]);

  // The first caret is measured before the keyboard is up; ask again once it is.
  useEffect(() => {
    const up = Keyboard.addListener('keyboardDidShow', () => { if (seeded.current) send({ type: 'caret' }); });

    return () => up.remove();
  }, []);

  async function seed(): Promise<void> {
    const p = live.current;
    const wiki = p.spaceId === null
      ? new Map<string, number>()
      : await wikiTargets(app.db, p.tenantId, p.spaceId, p.noteId).catch(() => new Map<string, number>());
    const now = live.current;
    const room = joins && now.room ? { doc: now.room.doc, id: now.room.id, host: /^https?:\/\/([^/:?#]+)/i.exec(app.serverUrl)?.[1] ?? '' } : null;

    if (room !== null && relay.current === null) {
      relay.current = createRelay({ WebSocket: globalThis.WebSocket as unknown as WireConstructor, origin: originOf(app.serverUrl), post: send });
      if (AppState.currentState === 'background') relay.current.pause();
      seededDraft.current = now.draft !== null;
    }
    send({
      type: 'seed',
      spec: now.placeholder ? { ...words.specs[now.kind], placeholder: now.placeholder } : words.specs[now.kind],
      labels: words.labels,
      // ⚠️ A CARRIED-OVER DRAFT IS SEEDED ON THE BASELINE IT WAS EDITED FROM, like a
      // page that came back: a fresh box re-baselined on a pulled store would save over it with no 409.
      stored: (once.current || now.draft !== null ? now.baseline?.() : null) ?? now.stored,
      draft: now.draft,
      people: now.people.map((person) => ({ id: Number(person.id), name: person.name, onBoard: person.onBoard })),
      wiki: [...wiki],
      ...lookNow.current,
      mentionUnknown: words.mentionUnknown,
      links: now.spaceId !== null,
      uploads: now.onUpload === undefined ? false : now.inlineUploads ? 'inline' : true,
      bare: now.bare === true,
      nobar: now.nativeBar === true,
      readOnly: now.readOnly === true,
      ...(room !== null ? { room } : {}),
    });
  }

  /**
   * M11's `ticket{seq}`, through this life's relay: the dead life's receipt and the draft first, then the outbox,
   * then the POST. No relay (no room): null, and no request.
   */
  function ticket(seqOf: number): void {
    const r = relay.current;
    const room = live.current.room;

    if (r === null || room === undefined || !app.transport) {
      send({ type: 'ticketed', seq: seqOf, answer: null });
      return;
    }
    const transport = app.transport;
    const { doc } = room;

    void r.ticket({
      draft: seededDraft.current,
      dead: () => {
        const unread = dead.current;

        dead.current = null;

        return unread;
      },
      keep: async () => live.current.room?.undelivered(),
      drained: (wait) => outboxDrained(app.db, live.current.tenantId, doc, live.current.room?.id ?? room.id, wait),
      syncAfter: () => app.syncAfter(),
      ask: () => collabTicket(transport, doc, live.current.room?.id ?? room.id),
    }).then((answer) => send({ type: 'ticketed', seq: seqOf, answer }));
  }

  /** Ask for focus now and again every {@link FOCUS_RETRY} ms until the keyboard is up, at most {@link FOCUS_TRIES} times. */
  function focusBox(start?: boolean): void {
    focusStart.current = start === true;
    focusTries.current = FOCUS_TRIES;
    if (focusTimer.current) clearTimeout(focusTimer.current);
    askFocus();
  }

  function askFocus(): void {
    focusTimer.current = null;
    if (!seeded.current || focusTries.current <= 0) return;
    // ⚠️ THE KEYBOARD IS UP — risen for an ask, or already up for another field (then the first ask is enough).
    if (focusTries.current < FOCUS_TRIES && keyboardUp.current) { stopFocus(); return; }
    focusTries.current -= 1;
    // ⚠️ ANDROID RAISES NO KEYBOARD FOR A JS `focus()` UNTIL THE VIEW ITSELF HAS FOCUS.
    if (Platform.OS === 'android') web.current?.requestFocus();
    send(focusStart.current ? { type: 'focusBox', start: true } : { type: 'focusBox' });
    focusTimer.current = setTimeout(askFocus, FOCUS_RETRY);
  }

  function receive(message: FromPage): void {
    const p = live.current;

    switch (message.type) {
      case 'ready':
        seeded.current = false;
        if (!message.rich) {
          floor = true;
          p.onFloor();
        } else {
          void seed();
        }
        return;
      case 'seeded':
        seeded.current = true;
        once.current = true;
        setShown(true);
        p.onSeeded(message.baseline);
        // Bare, the host asks (`focus()`) once its screen has arrived — before or after this.
        if (p.readOnly) return;
        if (!p.bare) focusBox();
        else if (focusTries.current > 0) askFocus();
        return;
      case 'input':
        relay.current?.heard(message);
        if (message.sent === undefined) p.onInput(message.markdown);
        else p.onInput(message.markdown, message.sent);
        return;
      case 'commit':
        p.onCommit(message.markdown);
        return;
      case 'focus':
        p.onFocus();
        return;
      case 'blur':
        // The reader went elsewhere (another field, the window): a retry would pull focus back.
        stopFocus();
        p.onBlur();
        return;
      case 'height':
        setHeight(Math.min(Math.max(message.px, 40), 100000));
        return;
      case 'caret':
        frame.current?.measureInWindow((_x, y) => live.current.onCaret?.(y + message.y));
        return;
      case 'flushed':
        answers.current.get(message.seq)?.(message.markdown);
        return;
      case 'ticket':
        ticket(message.seq);
        return;
      case 'sockOpen':
      case 'sockSend':
      case 'sockClose':
      case 'sent':
        relay.current?.heard(message);
        return;
      case 'room':
        relay.current?.heard(message);
        p.onRoom?.(message.bound, message.stored, message.keep);
        return;
      case 'stored':
        p.onStored?.(message.markdown, message.updatedAt);
        return;
      case 'acked':
        relay.current?.heard(message);
        p.onAcked?.();
        return;
      case 'text':
        p.onText?.(message.markdown);
        return;
      case 'left': {
        // ⚠️ ONLY WHILE `leave()` STILL WAITS: past `LEAVE_WAIT` the host has given up, and the receipt decides (M12).
        const waiter = answers.current.get(message.seq);

        if (waiter) {
          relay.current?.heard(message);
          waiter(message);
        }
        return;
      }
      case 'written':
        answers.current.get(message.seq)?.(message.done);
        return;
      case 'linkQuery': {
        const { tenantId, spaceId } = p;
        void (spaceId === null ? Promise.resolve([]) : linkOptions(app.db, { tenantId, spaceId, query: message.query }))
          .then((groups) => groups.map((group) => ({ ...group, label: words.linkGroups[group.key] })))
          .catch(() => [])
          .then((groups) => send({ type: 'links', seq: message.seq, groups }));
        return;
      }
      case 'pick':
        void (message.image ? pickMedia() : pickDocument())
          // A note's box takes any file for Image too: the editor links what is not a picture.
          .then((one) => (one && (!message.image || p.inlineUploads || one.type.startsWith('image/')) ? [one] : []))
          .catch((error: unknown) => {
            live.current.say(error instanceof AttachmentError ? error.message : words.saveFailed);

            return [] as Pickable[];
          })
          .then((files) => {
            picks.current.set(message.seq, files);
            send({ type: 'picked', seq: message.seq, names: files.map((file) => file.name) });
          });
        return;
      case 'upload': {
        const file = picks.current.get(message.pick)?.[message.index];
        const upload = p.onUpload;

        if (!file || !upload) {
          send({ type: 'uploaded', seq: message.seq, stored: null });
          return;
        }

        void upload(file).then(
          (stored) => send({ type: 'uploaded', seq: message.seq, stored: { ...stored, url: `/attachments/${stored.id}/preview` } }),
          (error: unknown) => {
            live.current.say(error instanceof AttachmentError ? error.message : words.saveFailed);
            send({ type: 'uploaded', seq: message.seq, stored: null });
          }
        );
        return;
      }
      case 'subtask':
        if (message.title.trim() === '') p.say(words.subtaskNeedsSelection);
        else p.onSubtask?.(message.title);
        return;
      case 'image':
        void imageDataUrl(app.pairing, app.serverUrl, p.tenantId, message.id)
          .then((url) => send({ type: 'image', seq: message.seq, url }));
        return;
      case 'open':
        openHref(message.href, app.serverUrl, app.db);
        return;
      case 'active':
        p.onActive?.(message.formats);
        return;
    }
  }

  const onMessage = (event: WebViewMessageEvent) => {
    const message = fromPage(event.nativeEvent.url, event.nativeEvent.data, Platform.OS);

    if (message !== null) receive(message);
    // A frame over the bridge's cap never went: the life is lossy (M12).
    else if (event.nativeEvent.data.startsWith('{"type":"sockSend"')) relay.current?.dropped();
  };

  /** The render process died: a new WebView (a dead one is never reloaded), re-seeded from the draft. */
  const replace = () => {
    // ⚠️ ITS SOCKETS CLOSE WITH THE RECEIPT, which the next life's first ticket waits for (M11, M12).
    if (relay.current !== null) dead.current = both(dead.current, relay.current.receipt());
    relay.current = null;
    seeded.current = false;
    stopFocus();
    setShown(false);
    setLife((n) => n + 1);
  };

  return (
    <View ref={frame} collapsable={false} style={props.bare ? FILL : undefined}>
      <WebView
        key={life}
        ref={web}
        testID={`rich-editor-${props.kind}`}
        source={editor.engine === 'prose' ? PROSE : SOURCE}
        originWhitelist={ALLOWED}
        onShouldStartLoadWithRequest={(request) => request.url === 'about:blank'}
        onMessage={onMessage}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        // ⚠️ ON ANDROID THIS CLEARS THE WHOLE PROCESS'S COOKIE JAR on every mount
        // (`RNCWebViewManagerImpl.kt`): harmless while the app holds no cookie
        // (bearer tokens only), a trap the day it does.
        incognito
        domStorageEnabled={false}
        allowFileAccess={false}
        mixedContentMode="never"
        allowsLinkPreview={false}
        // ⚠️ AN ARRAY, NEVER THE STRING. The codegen type is `ReadonlyArray`; the
        // iOS wrapper wraps a string, Android passes it raw and Fabric's C++
        // parser aborts the app (SIGABRT, `convertRawProp`) the moment it mounts.
        dataDetectorTypes={DETECT_NONE}
        hideKeyboardAccessoryView
        keyboardDisplayRequiresUserAction={false}
        // Bare, the page is the screen and scrolls itself; otherwise the sheet scrolls.
        scrollEnabled={props.bare === true}
        setBuiltInZoomControls={false}
        saveFormDataDisabled
        // The app's theme before the page's first paint: no wrong-paper flash
        // before `seed`. A user script; the page CSP does not apply to it.
        injectedJavaScriptBeforeContentLoaded={early(look)}
        webviewDebuggingEnabled={__DEV__}
        onContentProcessDidTerminate={replace}
        onRenderProcessGone={replace}
        // ⚠️ BEHIND THE COVER UNTIL SEEDED, out of flow, so the prose keeps its place.
        style={[props.bare ? FILL : { height }, { backgroundColor: paper }, shown || !props.cover ? null : HIDDEN]}
      />
      {shown || !props.cover ? null : <View pointerEvents="none" style={{ backgroundColor: paper }}>{props.cover}</View>}
    </View>
  );
});
