/**
 * Adding a task from `/mine`'s list — the Tier B half of the composer, and the
 * only place in this feature that writes.
 *
 * ⚠️ ONE ENDPOINT, AND IT IS `task-create.js:1325`'s OWN:
 *
 *     POST /spaces/{space}/items  {title, section_id, client_token?, source_url?}
 *
 * with `X-Offline-Queue: '1'`, which is what lets the outbox HOLD the write —
 * `createTask()`'s own header, and its own comment for why it is opt-in:
 * "the outbox holds a create only for a caller that sets this, because the same
 * endpoint is posted to by composers whose whole answer is to ask the server to
 * redraw the view, which is exactly what a queued write cannot do." This
 * composer draws what it queued, so it opts in.
 *
 * ⚠️ THE `+` IN A HEADING AND THE `+ Add task` ROW ARE ONE ACT, NOT TWO.
 * `task-create.js:2258-2288` states it outright — the heading's `+` "presses
 * the section's own Add task row … so there is one composer, one clone-a-row
 * path and one place a new task lands. A second implementation here is how the
 * two would come to disagree about which section a task went into." Both press
 * `openComposer(groupKey)` here, and there is nothing else to press.
 *
 * ⚠️ THE UNFOLD IS NOT HERE. That same branch unfolds a collapsed section
 * before pressing the row, "so the draft row would not be typed into something
 * nobody can see". A heading knows whether it is collapsed and how to toggle
 * itself — `MineSectionHead` already takes both as props — so the unfold is
 * done there, where the two facts already are, rather than duplicated in a hook
 * that carries neither.
 *
 * ⚠️ A QUEUED CREATE HAS NO ID, AND THE TOKEN IS ALL THERE IS.
 * `commitDraft()`'s own comment: "Everything on this table addresses a task by
 * `data-task-id` … so a row committed without one would answer every one of
 * them with `undefined`. It stays a draft, marked, carrying the token that will
 * let a refusal find it again." `MineCreatedTask.taskId` is `null` in exactly
 * that case and `clientToken` is always set, so a host can key the provisional
 * row it draws by the one thing that names it.
 *
 * ⚠️ THE TOKEN IS HELD ACROSS A FAILURE AND RE-MINTED WHEN THE TEXT CHANGES —
 * `tokenFor()` (`:583-589`), ported whole. "The retry of a create that may
 * already have landed has to carry the same name, or the server cannot tell it
 * from a second task"; and "a reader who is refused, edits the name and presses
 * Enter again means a DIFFERENT task — sending the old token there would answer
 * them with the row the first attempt wrote, under the name they had just
 * decided against."
 *
 * ⚠️ A PASTED ADDRESS IS HELD, NEVER WRITTEN A SECOND TIME. This is where the
 * composer's paste differs from a ROW's (`ListHost.titlePasteFor()`): a row
 * already exists, so the swap is followed by its own `POST /items/{id}/update
 * {title, source_url}`; a composer's task does not exist yet, so the address is
 * simply kept on the draft and rides out in the CREATE's own `source_url` —
 * `watchPastedLinks()`'s own words: "What is this file's own is what is kept
 * AFTERWARDS: the address, on the box, so the create can put it in the
 * description where a link can actually live." The seam SHAPE is the row's,
 * unchanged: Tier A takes `onPaste?: (event: ClipboardEvent) => void`, Tier B
 * holds the element and the link module.
 */

import { useCallback, useRef, useState } from 'react';

import { post, type Json } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { flash, linkTitle } from '../../seams';
import { t } from '../../t';
import { isMineComposerSubmittable } from '../../../ui/app/mine/MineComposerRow';

/** Which composer is open, and what is in it. `null` means none is. */
export interface MineComposerDraft {
  /** `MineListGroupShape.key` — the group the composer is open under. */
  groupKey: string;
  /**
   * What the box holds, mirrored keystroke by keystroke.
   *
   * ⚠️ THE MIRROR IS WHAT SURVIVES THE WINDOW. `/mine`'s list unmounts what it
   * has scrolled past, and an uncontrolled field that came back empty would
   * lose a half-typed name to a scroll. `MineComposerRow` re-seeds from this.
   */
  title: string;
  /** A create is in the air — the field is `readOnly` for as long as it is. */
  busy: boolean;
  /** Bumped to remount the box: empty after a commit, focused after any press that reaches an open composer. */
  focusToken: number;
}

/** One task the server (or the outbox) has taken. */
export interface MineCreatedTask {
  /** The group the composer was open under — `MineListGroupShape.key`. */
  groupKey: string;
  /** `null` for the unsectioned bucket, which the endpoint reads as "in no section". */
  sectionId: number | null;
  /** The row the server wrote, or `null` when the write is sitting in the outbox — see this file's own docblock. */
  taskId: number | null;
  /** The attempt's own idempotency key. Always set; the ONLY thing that names a queued create's row. */
  clientToken: string;
  /** Trimmed, exactly as it was sent. */
  title: string;
  /** The address the title was pasted from, or `null` when it was typed. */
  sourceUrl: string | null;
}

export interface UseMineTaskCreateOptions {
  /**
   * The space a task added here lands on — `MineListProps.pickerSpaceId`, the
   * reader's own board.
   *
   * ⚠️ NOT `window.TASKS_SPACE_ID` READ HERE, THOUGH THEY ARE THE SAME NUMBER
   * ON THIS PAGE. `createTask()` falls back to that global and says why it
   * takes a parameter at all: "My tasks lists — and now nests — rows from every
   * space the reader's work sits on; `window.TASKS_SPACE_ID` there is the
   * reader's own personal space, which is the one place such a task must not
   * land." A top-level composer on this page means exactly that space, and the
   * caller states it rather than this hook inferring it.
   */
  spaceId: number | string;
  /** Relative placement needs a real task ID before it can save the order. */
  queueOffline?: boolean;
  /**
   * `MineListGroupShape.key` → the `task_sections` row id, or `null` for the
   * unsectioned bucket — `ListHost`'s own `sectionIdOf()`, which is where that
   * parse already lives.
   */
  sectionIdOf: (groupKey: string) => string | null;
  /** The server (or the outbox) took a task. The host draws the row; this hook holds no list of them. */
  onCreated: (task: MineCreatedTask) => void;
}

export interface UseMineTaskCreateResult {
  draft: MineComposerDraft | null;
  /** The heading's `+` and the `+ Add task` row, which are the same act. Pressing it on the group it is already open under re-focuses rather than opening a second. */
  openComposer: (groupKey: string) => void;
  /** Escape, a blur on an empty box, or an unsubmittable Enter. */
  closeComposer: () => void;
  /** Every keystroke. Also what drops a held address once the name it came with is gone. */
  onChangeTitle: (next: string) => void;
  /** Enter, with a trimmed submittable title. */
  submit: (title: string) => void;
  /** A paste landed in the box — hand it `MineComposerRowProps.onPaste`. */
  onPaste: (event: ClipboardEvent) => void;
}

/**
 * A name for ONE attempt at creating ONE task — `newToken()` (`:70-76`).
 *
 * `crypto.randomUUID` where there is one and a random string where there is
 * not: "the value only has to be unique, never unguessable-by-design, and the
 * server treats it as opaque either way."
 */
export function mineCreateToken(): string {
  const crypto = globalThis.crypto as { randomUUID?: () => string } | undefined;

  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();

  return `task-${String(Date.now())}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * The body `POST /spaces/{space}/items` takes — `createPayload()` (`:78-115`),
 * ported for the top-level list composer only (no `parent_task_id`: this
 * control adds no sub-tasks).
 *
 * ⚠️ `section_id` IS `null` FOR THE UNSECTIONED BUCKET, NEVER `0`. That
 * function's own warning: "the markup carries an empty string there, and a 0
 * would be read as a section id and fail the belongs-to-this-space check."
 *
 * ⚠️ `client_token` AND `source_url` ARE OMITTED WHEN EMPTY, not sent blank —
 * "an absent key and an empty one mean the same thing to the service, and
 * sending the key with nothing in it is a claim about a retry that this caller
 * is not making."
 */
export function mineCreatePayload(
  sectionId: string | null,
  title: string,
  token: string,
  sourceUrl: string | null
): Json {
  const payload: Json = {
    title: title.trim(),
    section_id: sectionId === null || sectionId === '' ? null : Number(sectionId),
  };

  if (token !== '') payload.client_token = token;
  if (sourceUrl !== null && sourceUrl !== '') payload.source_url = sourceUrl;

  return payload;
}

/**
 * The token this composer is currently trying to create a task under —
 * `tokenFor()` (`:583-589`), unchanged.
 */
export function mineTokenFor(held: { token: string; title: string } | null, title: string): { token: string; title: string } {
  if (held !== null && held.title === title) return held;

  return { token: mineCreateToken(), title };
}

/** ⚠️ The one call site that opts the outbox in — see this file's own docblock. */
const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/** One attempt the composer asks its transport to write. */
export interface MineComposerAttempt {
  /** `sectionIdOf(groupKey)` — `null` for the unsectioned bucket. */
  sectionId: string | null;
  /** Trimmed and submittable. */
  title: string;
  /** Held across a refusal — see `mineTokenFor`. */
  token: string;
  sourceUrl: string | null;
}

export interface UseMineComposerOptions {
  sectionIdOf: (groupKey: string) => string | null;
  onCreated: (task: MineCreatedTask) => void;
  /**
   * The write, and the only part a host supplies — the web's is
   * {@link useMineTaskCreate}'s `POST`, the desktop's a local `task.create`.
   * Resolves to the created row's id (`null` when it is only queued), or to
   * `null` itself when refused, the reader already told why.
   */
  create: (attempt: MineComposerAttempt) => Promise<{ taskId: number | null } | null>;
}

/** The web's `POST /spaces/{space}/items` under {@link useMineComposer}. */
export function useMineTaskCreate(options: UseMineTaskCreateOptions): UseMineTaskCreateResult {
  const { spaceId, sectionIdOf, onCreated, queueOffline = true } = options;

  const create = useCallback(
    (attempt: MineComposerAttempt) => {
      const commands = queueOffline ? commandQueue() : undefined;
      const payload = mineCreatePayload(attempt.sectionId, attempt.title, attempt.token, attempt.sourceUrl);

      // The route outbox remains the compatibility fallback until the command
      // queue has opened. Once it has, a transport failure is admitted as the
      // equivalent task.create command; HTTP refusals still stay refusals.
      return post(`/spaces/${spaceId}/items`, payload, queueOffline && !commands ? HELD_IF_OFFLINE : undefined).then(
        async (result) => {
          result = await admitUnreachable(
            result,
            { type: 'task.create', args: { space_id: Number(spaceId), ...payload } },
            commands
          );

          if (result.kind === 'refused') {
            flash(result.error !== null && result.error !== '' ? result.error : t('save_failed'), 'danger');

            return null;
          }

          return { taskId: result.kind === 'ok' && typeof result.body.task_id === 'number' ? result.body.task_id : null };
        }
      );
    },
    [spaceId, queueOffline]
  );

  return useMineComposer({ sectionIdOf, onCreated, create });
}

/**
 * The composer's draft, token and pasted-link rules with no transport — what
 * the web and the desktop both mount; each hands in its own `create`.
 */
export function useMineComposer(options: UseMineComposerOptions): UseMineTaskCreateResult {
  const { sectionIdOf, onCreated, create } = options;
  const [draft, setDraft] = useState<MineComposerDraft | null>(null);

  /** `{token, title}` from the last attempt, or `null` — see `mineTokenFor`. */
  const held = useRef<{ token: string; title: string } | null>(null);

  /**
   * The address the current name was pasted from, and the title the lookup put
   * in the box for it — `watchPastedLinks()`'s own `data-link-url` and
   * `data-link-title`, which live on the DOM node there and in a ref here.
   */
  const pastedUrl = useRef<string | null>(null);
  const pastedTitle = useRef<string | null>(null);

  function forgetPastedLink(): void {
    pastedUrl.current = null;
    pastedTitle.current = null;
  }

  const closeComposer = useCallback(() => {
    held.current = null;
    pastedUrl.current = null;
    pastedTitle.current = null;
    setDraft(null);
  }, []);

  const openComposer = useCallback((groupKey: string) => {
    setDraft((was) => {
      // ⚠️ A SECOND PRESS FOCUSES THE ONE THAT IS OPEN — `openListComposer()`'s
      // own first branch: `existing.querySelector(…).focus(); return;`. Never a
      // second composer, and never a box cleared under somebody mid-sentence,
      // so `title` is carried through untouched.
      if (was !== null && was.groupKey === groupKey) {
        return { ...was, focusToken: was.focusToken + 1 };
      }

      // Moving to another group is a new draft: the old one's token and its
      // held address belonged to a task nobody is going to send.
      held.current = null;
      pastedUrl.current = null;
      pastedTitle.current = null;

      return { groupKey, title: '', busy: false, focusToken: 0 };
    });
  }, []);

  const onChangeTitle = useCallback((next: string) => {
    // ⚠️ THE ADDRESS LASTS EXACTLY AS LONG AS THE NAME IT CAME WITH —
    // `watchPastedLinks()`'s own `input` listener, and its own reason: "Not
    // 'until the box is empty': typing over a selected title replaces it in one
    // step and never passes through empty, so the link outlived the task it was
    // about and was filed against an unrelated one."
    const title = pastedTitle.current;

    if (title !== null && !next.includes(title)) forgetPastedLink();

    setDraft((was) => (was === null ? was : { ...was, title: next }));
  }, []);

  const submit = useCallback(
    (title: string) => {
      const current = draft;

      if (current === null || current.busy) return;

      const trimmed = title.trim();

      // The view already refuses an empty title (it closes instead of
      // posting); this is the same rule read from the one exported function,
      // so the two can never disagree about what "worth sending" means.
      if (!isMineComposerSubmittable(trimmed)) {
        closeComposer();

        return;
      }

      const groupKey = current.groupKey;
      const sectionId = sectionIdOf(groupKey);
      const attempt = mineTokenFor(held.current, trimmed);
      const sourceUrl = pastedUrl.current;

      held.current = attempt;
      setDraft((was) => (was === null ? was : { ...was, busy: true }));

      void create({ sectionId, title: trimmed, token: attempt.token, sourceUrl }).then((created) => {
        if (created === null) {
          // ⚠️ THE BOX COMES BACK TO LIFE AND KEEPS WHAT WAS TYPED —
          // `openListComposer()`'s own `.catch`: `input.disabled = false;
          // warn(…)`. The token is HELD, so pressing Enter again is the same
          // attempt rather than a second task.
          setDraft((was) => (was === null ? was : { ...was, busy: false }));

          return;
        }

        // ⚠️ READ BEFORE THE TOKEN IS SPENT — `:1602-1604`'s own comment. A
        // queued create has no id, so this is the only thing that can
        // identify the row it drew.
        const clientToken = attempt.token;

        held.current = null;
        forgetPastedLink();

        onCreated({
          groupKey,
          sectionId: sectionId === null || sectionId === '' ? null : Number(sectionId),
          taskId: created.taskId,
          clientToken,
          title: trimmed,
          sourceUrl,
        });

        // ⚠️ AND THE COMPOSER STAYS OPEN, EMPTY, WITH THE CARET IN IT —
        // `openListComposer()`'s own `button.click()`: "a list is usually
        // filled in one go, so the next draft opens straight away". The bump
        // is what remounts the box empty and re-focuses it.
        setDraft((was) =>
          was === null || was.groupKey !== groupKey ? was : { ...was, title: '', busy: false, focusToken: was.focusToken + 1 }
        );
      });
    },
    [draft, sectionIdOf, onCreated, closeComposer, create]
  );

  /**
   * A pasted address in the composer's box — `watchPastedLinks()` (`:117-171`)
   * plus `linkUrl()` (`:190-199`), through the same `TasksLinkTitle` seam
   * `ListHost.titlePasteFor()` reaches for.
   *
   * ⚠️ THE PREVIOUS ADDRESS IS DROPPED FIRST, BEFORE ANYTHING IS ASKED — that
   * function binds its own `paste` listener AHEAD of the module's own "so a
   * second paste has dropped the first one's address by the time the second one
   * can answer".
   *
   * ⚠️ AND NOTHING IS WRITTEN HERE. A row's paste posts a second `/update`;
   * this one only remembers, because the task it is about does not exist yet.
   * Where the clipboard held no sole address, `handlePaste` returns before
   * calling either hook and this is an ordinary paste with nothing remembered.
   */
  const onPaste = useCallback((event: ClipboardEvent) => {
    forgetPastedLink();

    const module = linkTitle();
    // Bound once rather than optional-chained at the call — `ListHost`'s own
    // note: "two guards for one fact is one guard nobody can break a test
    // against".
    const handlePaste = module?.handlePaste;
    const pendingGlyph = module?.pendingGlyph;
    const input = event.currentTarget as HTMLInputElement | null;

    if (handlePaste === undefined || input === null) return;

    handlePaste(input, event, {
      // ⚠️ FIRES SYNCHRONOUSLY, BEFORE ANYTHING IS ASKED. `watchPastedLinks`'s
      // own reason: the address "is the part the reader cannot retype from
      // memory, and pressing Enter while the answer is still in flight used to
      // lose it entirely". Recorded now, so the worst case is a task whose NAME
      // is the address — which is what the reader pasted — with the link kept.
      pending: (url) => {
        pastedUrl.current = url;
        pastedTitle.current = url;
        pendingGlyph?.(input, true);
      },
      settled: (found, held_) => {
        pendingGlyph?.(input, false);

        // `held` is the question this caller cannot ask for itself: is the
        // address STILL in the box? Gone means the reader typed over it while
        // the lookup was in flight, and a link filed then belongs to nothing.
        if (!held_) {
          forgetPastedLink();

          return;
        }

        if (found !== null) {
          pastedUrl.current = found.url;
          pastedTitle.current = found.title;
        }

        // ⚠️ THE SWAP HAPPENED IN THE BOX, IN SCRIPT, SO NO `input` EVENT
        // FIRED AND `onChangeText` NEVER RAN — `MineEditableText`'s own
        // docblock names the identical trap for a row's name. Without this the
        // mirror still holds the raw address, and a remount (or a window
        // scroll) would put it back over the title the lookup just found.
        setDraft((was) => (was === null ? was : { ...was, title: input.value }));
      },
    });
  }, []);

  return { draft, openComposer, closeComposer, onChangeTitle, submit, onPaste };
}
