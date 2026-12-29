/**
 * Adding a task from `/mine`'s calendar — the day cell's own composer's Tier
 * B half: what is typed, when it is sent, and what the server said.
 *
 * Ports the STATE half of `resources/js/app/calendar-create.js` (374 lines,
 * read in full). The DOM half — an inline field drawn INSIDE the day cell,
 * never a modal (`calendar-create.js:1-9`) — is a Tier A component this
 * batch does not own (see this file's own report); this hook is written so
 * that component only has to hold a ref and forward five callbacks, the
 * exact shape `MineComposerRow.tsx` already establishes for the board's own
 * composer and `useMineTaskCreate.ts` already drives it with.
 *
 * ⚠️ `useMineTaskCreate.ts` IS CLOSE BUT NOT A DROP-IN — this batch's own
 * brief says so, and reading both confirms it: that hook's draft is keyed by
 * `groupKey` (a board/list SECTION) and its payload's variable field is
 * `section_id`; a day cell has no section, and the one thing that varies
 * here is `due_date`. The two hooks share a shape, not a type.
 *
 * ⚠️ THE ENDPOINT IS `endpointFor()`, PORTED VERBATIM AND PURE — CORRECTED
 * PER CONTRACT §8.1, NOT THIS BATCH'S ORIGINAL BRIEF. The brief this file was
 * first built from named `/personal/items` unconditionally; checked against
 * the rendered page, `/mine` draws no `#tasks-calendar-space` picker at all
 * (that control was the SPACE page's, `app-space-6.js` loading the same
 * module — that entry went with the board flip, work surfaces page 12, and
 * `app-plan.js`/`app-my-tasks-3.js` are what load the module now), so
 * Blade's own `calendar-create.js:123-133` `endpointFor(picked,
 * pageSpace)` is called here with `picked === null` and `pageSpace` the
 * reader's own personal space id — which resolves to `/spaces/{id}/items`,
 * NOT `/personal/items`. Both name the identical space in practice (the
 * reader's own), so nothing a reader can see changes; hard-coding either
 * route would have been the wrong fix, because `endpointFor()`'s own
 * docblock says it was made pure "so the routing rule is testable without a
 * calendar" — porting it keeps this hook correct unchanged the day a real
 * picker reaches this screen (`picked` would then carry a real value instead
 * of always `null`).
 *
 * ⚠️ THE PERSONAL SPACE STILL CARRIES NO ID IN THE PAYLOAD — kept from
 * `endpointFor()`'s own safety note: a space id in the payload would let
 * somebody post work into another person's personal space by guessing a
 * number. `mineCalendarEndpointFor()` below returns the `/spaces/{id}/items`
 * form for a real, resolved space id (the ONLY branch this page's `picked
 * === null` call ever reaches) — `/personal/items`'s own no-id form is kept
 * for the `picked === 'personal'` branch, unreachable today with no picker,
 * exactly as vanilla's identical branch is unreachable without one.
 *
 * ⚠️ `pageSpaceId` IS A NEW OPTION THIS HOOK DID NOT TAKE BEFORE — the prop
 * this batch found it needed and did not have on the wire. `MineCalendarProps`
 * (`props.ts:1414-1470`) carries no `pickerSpaceId` at all (unlike the list's
 * and the board's own), because the calendar has no per-cell picker for it to
 * back. `MineCommonProps.rememberSpaceId` — "always the reader's personal
 * space id" — is the same fact `my-tasks.blade.php:537`'s own `window.
 * TASKS_SPACE_ID = {{ (int) $space->id }}` stamps for Blade, confirmed
 * against `MyTasksController.php:764`'s `'rememberSpaceId' => $personalId`
 * beside `my-tasks.blade.php:549`'s own read of the same value — so
 * `CalendarHost.tsx` passes `page.rememberSpaceId` here rather than a new
 * prop having to be added to the wire for this alone.
 *
 * THE COMPOSER IS `QuickCreateAnchor.tsx`'s POPOVER, date-only (no clock row):
 * description, priority and space ride the same way the agenda's do.
 *
 * ⚠️ NO `due_time`/`duration_minutes` — `calendar-create.js:69-91`'s own
 * fields exist for the AGENDA's per-minute composer (stage 4b, `agenda.js`,
 * out of scope for month/week/year). A month cell sends a bare `due_date`
 * and nothing about a clock, exactly as `calendar-create.js`'s own
 * `createPayload()` does when neither is given.
 *
 * ⚠️ NO PASTE-LINK TRACKING — `useMineTaskCreate.ts`'s own
 * `onPaste`/`watchPastedLinks()` seam has no twin in `calendar-create.js` at
 * all (grepped: no `paste` listener anywhere in that file). Adding one here
 * would be a behaviour Blade's calendar composer does not have; this hook
 * does not invent it.
 *
 * ⚠️ `X-Offline-Queue: '1'` IS SENT — contract §2.1, settled with the user
 * 2026-09-10, and a genuine divergence from `calendar-create.js`, which sends
 * no such header on its one write (`:227-230`). Matches
 * `useMineTaskCreate.ts`'s own `POST /spaces/{id}/items`, which already opts
 * in for the identical reason: the outbox can hold this create, so `submit()`
 * below has a `queued` branch vanilla's own `submit()` never needed.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { flash } from '../../seams';
import { t } from '../../t';
import { post, type Json, type WriteResult } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { isMineComposerSubmittable } from '../../../ui/app/mine/MineComposerRow';
import { mineCreateToken, mineTokenFor } from './useMineTaskCreate';
import { extrasForSpace, extrasPayload, mergeExtras, NO_EXTRAS, quickCreateAttemptKey, type QuickCreateExtras, type QuickCreateExtrasChange, type QuickCreateHeldFile } from './quickCreateExtras';
import { attachHeldFiles } from './useQuickCreateFields';
import type { QuickCreateNotice } from '../../../ui/app/mine/QuickCreatePopover';

/** Which day's composer is open, and what is in it. `null` means none is. */
export interface MineCalendarComposerDraft {
  /** `Y-m-d` — the cell the `+` was pressed on, `calendar-create.js:350`'s own `data-add-day`. */
  day: string;
  /** What the box holds, mirrored keystroke by keystroke — survives a remount the way `MineComposerDraft.title` does for the list. */
  title: string;
  /** The popover's description — sent when not blank. */
  description: string;
  /** `urgent`, `high`, `medium`, `low` or `null`. */
  priority: string | null;
  /** The space picked in the popover, or `null` for the host's own default. */
  spaceId: string | null;
  /** The `+` menu's fields — section, labels, assignee, repeat and held files. */
  extras: QuickCreateExtras;
  /** A create is in the air — the field is `readOnly`/disabled for as long as it is. */
  busy: boolean;
  /** Bumped to remount the box: empty after a commit, focused after any press that reaches an open composer. */
  focusToken: number;
  /** What the last attempt came to — the card's strip. `null` before the first. */
  notice: QuickCreateNotice | null;
  /** Creates taken since this composer opened. */
  added: number;
}

/** One task the server (or the outbox) has taken. */
export interface MineCalendarCreatedTask {
  /** `Y-m-d` — the day the host should draw the new chip under. */
  day: string;
  /** `null` while the write is sitting in the outbox — see this file's own top docblock. */
  taskId: number | null;
  /** The attempt's own idempotency key — the only thing that names a queued create's chip. */
  clientToken: string;
  /** Trimmed, exactly as it was sent. */
  title: string;
}

export interface UseMineCalendarCreateOptions {
  /** The server (or the outbox) took a task. The host draws the chip; this hook holds no list of them. */
  onCreated: (task: MineCalendarCreatedTask) => void;
  /**
   * `window.TASKS_SPACE_ID`'s equivalent on this page — `page.rememberSpaceId`,
   * always the reader's own personal space id on `/mine`. Fed to
   * `mineCalendarEndpointFor()` as `pageSpace`, exactly as Blade feeds
   * `window.TASKS_SPACE_ID` to `endpointFor()`. See this file's own top
   * docblock.
   */
  pageSpaceId: number | null;
  /** The space chip's default (its first row), read at submit: an untouched chip files where it says. */
  defaultSpaceId?: () => string | null;
}

export interface UseMineCalendarCreateResult {
  draft: MineCalendarComposerDraft | null;
  /** The day cell's own `+`. Pressing it on the day it is already open under re-focuses rather than opening a second — `calendar-create.js:264-269`'s own `existing.focus(); return;`. */
  openComposer: (day: string) => void;
  /** Escape, a blur on an empty box, or an unsubmittable Enter. */
  closeComposer: () => void;
  /** Every keystroke. */
  onChangeTitle: (next: string) => void;
  /** Every keystroke in the popover's description. */
  onChangeDescription: (next: string) => void;
  onChangePriority: (next: string | null) => void;
  onChangeSpace: (next: string) => void;
  onChangeExtras: QuickCreateExtrasChange;
  /** Enter, with a trimmed submittable title. */
  submit: (title: string) => void;
}

/** ⚠️ The one call site that opts the outbox in — contract §2.1, and a genuine divergence from `calendar-create.js`'s own bare `fetch()`. */
const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/** The picker's value that would mean the reader's own space — `calendar-create.js`'s own `PERSONAL`. Unreachable from `/mine` today (no picker), kept for the branch to exist unchanged the day one arrives. */
const PERSONAL = 'personal';

/**
 * Where a new task goes, as a URL — `calendar-create.js:123-133`'s own
 * `endpointFor()`, ported verbatim and pure (contract §8.1). See this file's
 * own top docblock for why this replaced a single hard-coded destination.
 *
 * ⚠️ THE PERSONAL SPACE HAS NO ID IN THE URL, same as vanilla's own note: the
 * space is resolved from the signed-in admin, because an id in the payload
 * would let somebody post work into somebody else's personal space by
 * guessing a number.
 *
 * Pure, so the routing rule is testable without a calendar — exactly the
 * property vanilla's own docblock states it was written for.
 *
 * @param picked The picker's value, if there is a picker. Always `null` on
 *        `/mine` today.
 * @param pageSpace `page.rememberSpaceId` — `window.TASKS_SPACE_ID`'s
 *        equivalent.
 * @returns `null` when there is nowhere to put it.
 */
export function mineCalendarEndpointFor(picked: string | null, pageSpace: number | null): string | null {
  if (picked === PERSONAL) {
    return '/personal/items';
  }

  if (picked !== null && picked !== '') {
    return `/spaces/${Number(picked)}/items`;
  }

  return pageSpace ? `/spaces/${Number(pageSpace)}/items` : null;
}

/**
 * The body `POST /personal/items` takes — `calendar-create.js:59-94`'s own
 * `createPayload()`, ported for the month/week/year composer only (no
 * `due_time`/`duration_minutes` — see this file's own top docblock).
 *
 * ⚠️ `client_token` OMITTED WHEN EMPTY, never sent blank — the identical rule
 * `mineCreatePayload()` in `useMineTaskCreate.ts` states: "an absent key and
 * an empty one mean the same thing to the service, and sending the key with
 * nothing in it is a claim about a retry this caller is not making."
 */
export function mineCalendarCreatePayload(title: string, day: string, token: string, description = '', priority: string | null = null, extras?: QuickCreateExtras): Json {
  const payload: Json = { title: title.trim(), due_date: day, ...extrasPayload(extras) };

  if (priority !== null) {
    payload.priority = priority;
  }

  if (description.trim() !== '') {
    payload.description = description.trim();
  }

  if (token !== '') {
    payload.client_token = token;
  }

  return payload;
}

/**
 * The web's calendar composer: {@link useCalendarCreate} with the web's
 * write — `endpointFor()`'s space, the outbox opted in.
 */
export function useMineCalendarCreate(options: UseMineCalendarCreateOptions): UseMineCalendarCreateResult {
  const { onCreated, pageSpaceId, defaultSpaceId } = options;

  return useCalendarCreate({
    onCreated,
    defaultSpaceId,
    attach: attachHeldFiles,
    send: (title, day, token, extras) =>
      postQuickCreate(extras?.spaceId ?? null, pageSpaceId, mineCalendarCreatePayload(title, day, token, extras?.description, extras?.priority, extras?.fields)),
  });
}

/**
 * The popover's one task write on the web: `endpointFor()`'s space, the outbox opted in.
 *
 * ⚠️ NO WRITABLE SPACE is refused locally (`null`) rather than posted to a URL built from `null`.
 *
 * ⚠️ `personal` (My tasks before it exists) POSTS BUT IS NEVER QUEUED. `/personal/items` makes the space;
 * the command queue's `task.create` must name one by id and there is none yet, so an unreachable create
 * comes back refused — the card says so and keeps every field — rather than queued against space 0.
 */
export function postQuickCreate(picked: string | null, pageSpaceId: number | null, payload: Json): Promise<WriteResult> | null {
  const endpoint = mineCalendarEndpointFor(picked, pageSpaceId);

  if (endpoint === null) {
    return null;
  }

  const spaceId = picked === PERSONAL ? 0 : picked !== null && picked !== '' ? Number(picked) : Number(pageSpaceId);
  const commands = commandQueue();

  if (!(spaceId > 0)) {
    return post(endpoint, payload);
  }

  // The route outbox remains the compatibility fallback until the command queue has opened. Once it has, an
  // unreachable create is the same task.create as the list composer; an HTTP refusal stays visible here.
  return post(endpoint, payload, commands === undefined ? HELD_IF_OFFLINE : undefined).then((result) =>
    admitUnreachable(result, { type: 'task.create', args: { space_id: spaceId, ...payload } }, commands)
  );
}

/** What the popover adds to a create beyond title and day. */
export interface CalendarCreateExtras {
  description: string;
  priority: string | null;
  spaceId: string | null;
  fields: QuickCreateExtras;
}

export interface UseCalendarCreateOptions {
  onCreated: (task: MineCalendarCreatedTask) => void;
  /** The space chip's default (its first row), read at submit — the one the chip names while untouched. */
  defaultSpaceId?: () => string | null;
  /** Files held with the draft, once the create has answered (`taskId` null when it was only queued). Absent: the host cannot attach. */
  attach?: (taskId: number | null, files: QuickCreateHeldFile[]) => void;
  /**
   * The one write a composed task means — `title` trimmed, `day` its due
   * date, `token` the attempt's idempotency key. `null`: nowhere to put it,
   * refused before anything is sent.
   *
   * ⚠️ REQUIRED — `cardDrag.ts`'s split. A default would draw a composer that
   * quietly wrote nothing.
   */
  send: (title: string, day: string, token: string, extras?: CalendarCreateExtras) => Promise<WriteResult> | null;
}

/** The composer's state and its answer, over whatever write the host names — the web's post, the desktop's queued `task.create`. */
export function useCalendarCreate(options: UseCalendarCreateOptions): UseMineCalendarCreateResult {
  const { onCreated, send, attach, defaultSpaceId } = options;
  const [draft, setDraft] = useState<MineCalendarComposerDraft | null>(null);
  // A refusal is said by the card's strip — once. Only a card already closed falls back to the toast.
  const openRef = useRef(draft);

  openRef.current = draft;

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** `{token, title}` from the last attempt, or `null` — see `mineTokenFor()`. */
  const held = useRef<{ token: string; title: string } | null>(null);

  const closeComposer = useCallback(() => {
    held.current = null;
    setDraft(null);
  }, []);

  const openComposer = useCallback((day: string) => {
    setDraft((was) => {
      // ⚠️ A SECOND PRESS FOCUSES THE ONE THAT IS OPEN, never a second
      // composer — `calendar-create.js:264-269`'s own first branch.
      if (was !== null && was.day === day) {
        return { ...was, focusToken: was.focusToken + 1 };
      }

      // Moving to another day is a new draft: the old one's token belonged
      // to a task nobody is going to send.
      held.current = null;

      return { day, title: '', description: '', priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0, notice: null, added: 0 };
    });
  }, []);

  const onChangeTitle = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, title: next }));
  }, []);

  const onChangeDescription = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, description: next }));
  }, []);

  const onChangePriority = useCallback((next: string | null) => {
    setDraft((was) => (was === null ? was : { ...was, priority: next }));
  }, []);

  // A new space takes its sections, labels and assignee with it — see `extrasForSpace`.
  const onChangeSpace = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, spaceId: next, extras: extrasForSpace(was.extras) }));
  }, []);

  const onChangeExtras = useCallback<QuickCreateExtrasChange>((change) => {
    setDraft((was) => (was === null ? was : { ...was, extras: mergeExtras(was.extras, change) }));
  }, []);

  const submit = useCallback(
    (title: string) => {
      const current = draft;

      if (current === null || current.busy) {
        return;
      }

      const trimmed = title.trim();

      // The view already refuses an empty title (it closes instead of
      // posting) — the same one-rule-one-place discipline
      // `useMineTaskCreate.ts`'s own `submit()` keeps.
      if (!isMineComposerSubmittable(trimmed)) {
        closeComposer();

        return;
      }

      const day = current.day;
      const spaceId = current.spaceId ?? defaultSpaceId?.() ?? null;
      const attempt = mineTokenFor(held.current, quickCreateAttemptKey(trimmed, spaceId, day, current.description, current.priority, current.extras));
      const sent = send(trimmed, day, attempt.token, { description: current.description, priority: current.priority, spaceId, fields: current.extras });

      if (sent === null) {
        setDraft((was) => (was === null ? was : { ...was, notice: { kind: 'error', text: t('save_failed'), count: was.added } }));

        return;
      }

      held.current = attempt;
      setDraft((was) => (was === null ? was : { ...was, busy: true }));

      void sent.then((result) => {
        if (result.kind === 'refused') {
          // ⚠️ THE BOX COMES BACK TO LIFE AND KEEPS WHAT WAS TYPED —
          // `calendar-create.js:333-336`'s own `.catch`: `input.disabled =
          // false; warn(…)`. The token is HELD, so pressing Enter again is
          // the same attempt rather than a second task.
          const said = result.error !== null && result.error !== '' ? result.error : t('save_failed');

          // Only the card that made the attempt says it: one opened on another day since owes nothing to this answer.
          // A card that is gone (closed, or its host unmounted) falls back to the toast — never said nowhere.
          const stays = mountedRef.current && openRef.current !== null && openRef.current.day === day;

          setDraft((was) => (was === null ? was : { ...was, busy: false, ...(stays ? { notice: { kind: 'error' as const, text: said, count: was.added } } : {}) }));
          if (!stays) flash(said, 'danger');

          return;
        }

        // ⚠️ READ BEFORE THE TOKEN IS SPENT — the same order
        // `useMineTaskCreate.ts` keeps: a queued create has no id, so this is
        // the only thing that can identify the chip it drew.
        const clientToken = attempt.token;
        const taskId = result.kind === 'ok' && typeof result.body.task_id === 'number' ? result.body.task_id : null;

        held.current = null;

        onCreated({ day, taskId, clientToken, title: trimmed });
        attach?.(taskId, current.extras.files);

        // ⚠️ AND THE COMPOSER STAYS OPEN, EMPTY, WITH THE CARET IN IT —
        // `calendar-create.js:327-330`'s own choice, kept: "a day is usually
        // planned in one go." The bump is what remounts the box empty and
        // re-focuses it.
        setDraft((was) =>
          was === null || was.day !== day
            ? was
            : { ...was, title: '', description: '', priority: null, extras: NO_EXTRAS, busy: false, focusToken: was.focusToken + 1, notice: { kind: 'task', text: trimmed, count: was.added + 1 }, added: was.added + 1 }
        );
      });
    },
    [draft, onCreated, closeComposer, send, attach, defaultSpaceId]
  );

  return { draft, openComposer, closeComposer, onChangeTitle, onChangeDescription, onChangePriority, onChangeSpace, onChangeExtras, submit };
}
