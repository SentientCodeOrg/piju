/**
 * Selection and the bulk write for `/mine`'s list — the Tier B half of
 * work-surfaces page 11 stage 2. `resources/js/app/bulk-actions.js`, ported:
 * a picking MODE, shift-range, select all/none (capped), the six acts
 * `POST /items/bulk` answers as one tally, and the redraw that always
 * follows. `resources/js/ui/app/mine/MineBulkBar.tsx` (Tier A) draws what
 * this hook decides and owns nothing this file does not hand it.
 *
 * ⚠️ THREE RULES THIS FILE INHERITS UNCHANGED FROM bulk-actions.js — see its
 * own top docblock:
 *   1. ONE REQUEST, NOT ONE PER ROW — `POST /items/bulk` carries every ticked
 *      id at once and answers a tally, never a loop of single-task calls.
 *   2. THE SERVER DRAWS THE LIST AGAIN AFTER EVERY ACT, whatever the tally —
 *      nothing here moves a row client-side; `redraw()` below always asks
 *      for the page again once the write itself has landed.
 *   3. THE SELECTION DOES NOT SURVIVE THAT REDRAW. Only the MODE
 *      (`selecting`) does — `picked` is cleared the moment a redraw is asked
 *      for, on purpose: a tick that survived would be a claim about rows the
 *      act has already changed.
 *
 * ⚠️ THE 200 CAP — mirrors `TaskBulkService::MAX`
 * (app/Services/TaskBulkService.php:78), settled with the user 2026-09-09
 * (`stage2-explore-3-drag-bulk.md` §7h, correcting an earlier answer given on
 * a false premise): `apply()` refuses the WHOLE call before it reads a
 * single row past this number, so ticking is capped in the browser and
 * unticking never is. `roomFor` below is `bulk-actions.js:160-162`'s own
 * pure helper, verbatim; `applyPicks` is this port's own shape for
 * `tickUpTo` (`:204-233`), which mutated checkboxes in place and has no Set
 * to mutate here.
 *
 * ⚠️ SHIFT-RANGE WITHOUT A DOM EVENT. `MineListRow` (Tier A, another batch's
 * file right now) will draw the tick with `@piju/ui`'s `Pressable`, whose
 * `onPress` is deliberately zero-argument
 * (`packages/ui/primitives.tsx:439-446`, `:498-509` — no SyntheticEvent
 * crosses into Tier A, on purpose, because React Native has no such event at
 * all). `bulk-actions.js`'s own click listener reads `event.shiftKey`
 * directly (`:462`); that door does not exist here, so this file tracks the
 * key itself off `window`'s own `keydown`/`keyup` — Tier B may hold
 * `window`/`document`, unlike the component whose press calls `pick()`.
 *
 * ⚠️ `task_ids` TRAVELS IN READING ORDER, NOT TICK ORDER. A `Set`'s own
 * iteration order is insertion order; `TaskBulkService::apply()`'s own
 * docblock ties the array's order to what a bulk SECTION MOVE appends in
 * ("de-duplicated, and in the order they arrived") — and `bulk-actions.js`'s
 * own `picked()` reads a live `querySelectorAll`, which is document order
 * regardless of click order. `orderedPickedIds()` below reproduces that:
 * every ticked id that is currently reachable travels in `visibleIds`' own
 * order; a ticked id that has been folded out of `visibleIds` (ticked, then
 * its branch collapsed) is appended after, in whatever order it happens to
 * sit in the Set — the one corner this file cannot recover the true reading
 * position for, because a folded row carries none to read off.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';

import { post, type Json } from '../../write';
import { confirmThen, flash } from '../../seams';
import { t } from '../../t';
import type { MineBulkBarLabels, MineBulkBarProps, MineBulkOption } from '../../../ui/app/mine/MineBulkBar';

/** `TaskBulkService::MAX` (app/Services/TaskBulkService.php:78), mirrored — see this file's own top docblock. */
export const MAX_AT_ONCE = 200;

export type MineBulkActionKind = 'complete' | 'reopen' | 'priority' | 'assign' | 'section' | 'delete' | 'due';

/** One row the reader could tick — everything `ownsPickers`/ordering need to survive a fold. */
export interface MineSelectableRow {
  id: number;
  spaceId: number;
}

/** `page.sections`/`page.assignable`'s own shape, as far as this file reads it. */
export interface MineBulkCatalogueEntry {
  id: number;
  name: string;
}

export interface MineBulkTally {
  done: number;
  skipped: number;
  refused: number;
  reason?: string | null;
}

export interface MineBulkReport {
  message: string;
  status: 'success' | 'warning' | 'danger';
}

/**
 * The payload for `POST /items/bulk` — `bulk-actions.js:54-71`'s
 * `payloadFor`, ported verbatim. "Nobody"/"no section" are the sentinel
 * `'none'`, reaching the server as an explicit `null`, never `''` or `0` —
 * the sentinel is what tells them apart from "nothing chosen yet", which
 * never reaches this function at all (see `BulkPicker`'s own docblock: a
 * pick always fires `onChange`, so there is no empty-string case to carry
 * here).
 */
export function payloadFor(ids: readonly number[], action: MineBulkActionKind, value?: string | null): Json {
  const payload: Json = { task_ids: ids.map(Number), action };

  if (action === 'priority') payload.priority = value;
  if (action === 'assign') payload.assigned_to = value === 'none' ? null : Number(value);
  if (action === 'section') payload.section_id = value === 'none' ? null : Number(value);
  if (action === 'due') payload.due_date = value ?? null;

  return payload;
}

/**
 * Whether the assignee/section pickers may be offered — `bulk-actions.js:87-93`'s
 * `ownsPickers`, ported verbatim. Every ticked row's own board must match the
 * page's, exactly, string-compared the same way the reference does.
 */
export function ownsPickers(spaceIds: readonly (number | string)[], pageSpaceId: number | string | null): boolean {
  return spaceIds.length > 0 && spaceIds.every((id) => String(id) === String(pageSpaceId));
}

/**
 * One of the three sentences a tally earns — `bulk-actions.js:104-128`'s
 * `reportOn`, ported. It NAMES the refusal when there is one: a partial or
 * an all-refused tally always prefers `tally.reason` (the server's own first
 * refusal message) over a bare count nobody could act on.
 */
export function reportOn(tally: MineBulkTally): MineBulkReport {
  const missed = (tally.skipped || 0) + (tally.refused || 0);

  if (missed === 0) {
    return { message: t('bulk_done', { count: tally.done }), status: 'success' };
  }

  if (tally.done === 0) {
    return { message: tally.reason ?? t('bulk_none'), status: 'danger' };
  }

  return {
    message: t('bulk_partial', { done: tally.done, missed }) + (tally.reason ? ' ' + tally.reason : ''),
    status: 'warning',
  };
}

/**
 * How many of a run of rows may still be ticked — `bulk-actions.js:160-162`'s
 * `roomFor`, verbatim, down to the argument order. Kept as its own export,
 * not folded into `applyPicks`, on the same instruction that keeps it a
 * standalone pure function in the reference: it is the one piece a
 * `MyTasksBulkCapTest`-style check could read straight out of this file
 * without a DOM or a Set in sight.
 *
 * @param outside How many ticked rows are NOT in this run.
 * @param run How many rows the gesture covers.
 * @param max The cap.
 * @returns How many of `run` may be ticked — never negative.
 */
export function roomFor(outside: number, run: number, max: number): number {
  return Math.max(0, Math.min(run, max - outside));
}

/**
 * Tick or untick a whole RUN of ids at once — `bulk-actions.js:204-233`'s
 * `tickUpTo`, ported onto a `Set` (that file mutates checkboxes in place in
 * DOM order; this answers the next Set instead, and the caller decides what
 * to do with it).
 *
 * ⚠️ UNTICKING IS NEVER CAPPED — `wanted: false` always removes every id in
 * `run`, unconditionally: clearing a selection must never be refused for
 * being too large, or it would strand exactly the reader who most needs to
 * clear it.
 *
 * ⚠️ TICKING STOPS AT `roomFor`'s ANSWER, walking `run` in the order it was
 * given — "first come, first ticked", `tickUpTo`'s own `boxes.forEach`
 * order. `capped` is true only where a row that was NOT already ticked
 * still could not be — read from `picked` (the ORIGINAL set) rather than
 * `next` (the one being built), matching `tickUpTo`'s own `!box.checked`
 * read, which runs before that box's assignment on the same iteration.
 */
export function applyPicks(
  picked: ReadonlySet<number>,
  run: readonly number[],
  wanted: boolean,
  max: number = MAX_AT_ONCE
): { next: Set<number>; capped: boolean } {
  if (!wanted) {
    const next = new Set(picked);

    for (const id of run) next.delete(id);

    return { next, capped: false };
  }

  const runIds = new Set(run);
  let outside = 0;

  for (const id of picked) {
    if (!runIds.has(id)) outside += 1;
  }

  let room = roomFor(outside, run.length, max);
  const next = new Set(picked);
  let capped = false;

  for (const id of run) {
    if (room > 0) {
      next.add(id);
      room -= 1;

      continue;
    }

    if (!picked.has(id)) capped = true;

    next.delete(id);
  }

  return { next, capped };
}

/** `body.done`/`skipped`/`refused`/`reason` out of the endpoint's own JSON, defensively — `write.ts`'s `Json` is `Record<string, unknown>`. */
function readTally(body: Json): MineBulkTally {
  return {
    done: Number(body.done ?? 0),
    skipped: Number(body.skipped ?? 0),
    refused: Number(body.refused ?? 0),
    reason: typeof body.reason === 'string' ? body.reason : null,
  };
}

const PRIORITIES: ReadonlyArray<'low' | 'medium' | 'high' | 'urgent'> = ['low', 'medium', 'high', 'urgent'];

export interface UseMineSelectionOptions {
  /**
   * Every row this response carries — top-level AND sub-task, whichever draw
   * a tick — keyed by id internally, so a row's own board is still knowable
   * for `ownsPickers` even once it has been folded out of `visibleIds`.
   * `ListHost.tsx`'s own `rowsById` is most of this already; sub-task rows
   * would need folding in beside it — see this batch's own report.
   */
  rows: readonly MineSelectableRow[];
  /**
   * Every row id the reader can currently SEE, top-to-bottom reading order —
   * `bulk-actions.js:179-192`'s own `reachable()`: never a folded sub-task,
   * never a row inside a collapsed section. Recomputed by the caller
   * whenever the fold state or the page's own rows change.
   *
   * ⚠️ SECTION FOLDING DOES NOT EXIST IN THIS PORT YET —
   * `MineSectionHead.tsx`'s own docblock: "NO GRIP, NO FOLD, AT STAGE 1… a
   * static, always-'expanded' chevron." So today `visibleIds` only has a
   * SUB-TASK fold to exclude (`ListHost.tsx`'s own `openBranches`); the day a
   * section gets one, this list must start excluding its rows too, the same
   * way `reachable()` excludes `.tasks-list-section.is-collapsed`.
   */
  visibleIds: readonly number[];
  /** `page.pickerSpaceId` — this page's own board, `ownsPickers`'s second argument. */
  pageSpaceId: number | null;
  /** `page.fetchMoreOnly` — what the post-act redraw asks for; `[]` asks for the whole page, `ListHost.tsx`'s own `redraw()` rule. */
  fetchMoreOnly: readonly string[];
  /** `page.sections` — the reader's own board's sections, the same collection the row pickers are built from. */
  sections: readonly MineBulkCatalogueEntry[];
  /** `page.assignable` — the reader's own board's people. */
  assignable: readonly MineBulkCatalogueEntry[];
}

export interface MineSelectionController {
  /** Whether the tick column is on at all — `bulk-actions.js`'s own `selecting`. */
  selecting: boolean;
  enterSelecting: () => void;
  /** Leaves the MODE, not only the ticks — a selection that survived it would name rows whose boxes are no longer drawn. */
  exitSelecting: () => void;
  /** Every ticked id — not filtered by what is currently reachable (a folded, already-ticked row stays ticked). */
  picked: ReadonlySet<number>;
  /**
   * A row's own tick was pressed. Shift-range when Shift is currently held
   * AND a plain click has already set the anchor; a single toggle
   * otherwise. NEVER capped — see this file's own top docblock on why a
   * plain click matches `bulk-actions.js` rather than improving on it.
   */
  pick: (id: number) => void;
  /**
   * Ready to spread straight into `<MineBulkBar {...bar} icon={icon} />` —
   * every field `MineBulkBarProps` needs except the two the host supplies
   * (`icon`, `testID`).
   */
  bar: Omit<MineBulkBarProps, 'icon' | 'testID'>;
  /** One deadline for every ticked row — `Y-m-d`, or `null` to clear. The host draws the control (`BulkDeadline`). */
  setDue: (day: string | null) => void;
}

/** Priority/assignee/section, translated once. */
export function buildLabels(selectAllLabel: string): MineBulkBarLabels {
  return {
    regionLabel: t('bulk_actions'),
    selectedWord: t('bulk_selected'),
    selectAllLabel,
    complete: t('mark_complete'),
    reopen: t('mark_incomplete'),
    priorityLabel: t('priority'),
    priorityPlaceholder: t('priority') + '…',
    assigneeLabel: t('assignee'),
    assigneePlaceholder: t('assignee') + '…',
    sectionsLabel: t('sections'),
    sectionsPlaceholder: t('sections') + '…',
    deleteLabel: t('delete'),
    clearLabel: t('bulk_clear'),
  };
}

export function useMineSelection(options: UseMineSelectionOptions): MineSelectionController {
  const { rows, visibleIds, pageSpaceId, fetchMoreOnly, sections, assignable } = options;

  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set<number>());
  const [busy, setBusy] = useState(false);
  const anchor = useRef<number | null>(null);
  const shiftHeld = useRef(false);

  // ⚠️ TRACKS SHIFT ITSELF — see this file's own top docblock on why `pick()`
  // cannot be handed the key the way a DOM click event would carry it.
  useEffect(() => {
    function onKeyChange(event: KeyboardEvent): void {
      if (event.key === 'Shift') shiftHeld.current = event.type === 'keydown';
    }

    // ⚠️ AND ON BLUR — alt-tabbing away (or a picker stealing focus into an
    // iframe/devtools) while Shift is physically held never fires its own
    // `keyup` in this window; without this the very next click back here
    // still reads as a shift-click against a stale anchor.
    function onBlur(): void {
      shiftHeld.current = false;
    }

    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Escape exits selection mode — bulk-actions.js:713-717's own separate
  // `document` binding, bound only while the mode is actually on.
  useEffect(() => {
    if (!selecting) return undefined;

    function onKeyDown(event: KeyboardEvent): void {
      // A picker's own popup answers Escape first and calls
      // `preventDefault()` on the way out; this binding must not also clear
      // the whole selection underneath it.
      if (event.key === 'Escape' && !event.defaultPrevented) leaveSelecting();
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);

  const rowsById = useMemo(() => {
    const map = new Map<number, MineSelectableRow>();

    for (const row of rows) map.set(row.id, row);

    return map;
  }, [rows]);

  function leaveSelecting(): void {
    setSelecting(false);
    anchor.current = null;
    setPicked(new Set());
  }

  function enterSelecting(): void {
    setSelecting(true);
  }

  function pick(id: number): void {
    const extending = shiftHeld.current && anchor.current !== null;

    if (extending) {
      const from = visibleIds.indexOf(anchor.current as number);
      const to = visibleIds.indexOf(id);

      if (from !== -1 && to !== -1) {
        const lo = Math.min(from, to);
        const hi = Math.max(from, to);
        const run = visibleIds.slice(lo, hi + 1);
        // ⚠️ THE RANGE TAKES THE STATE OF THE ROW JUST CLICKED —
        // bulk-actions.js:470-474: every box in the range is set to the
        // clicked box's own RESULTING state, never independently toggled.
        const wanted = !picked.has(id);
        const { next, capped } = applyPicks(picked, run, wanted, MAX_AT_ONCE);

        setPicked(next);

        if (capped) flash(t('bulk_at_most', { max: MAX_AT_ONCE }), 'warning');
      }

      // ⚠️ THE ANCHOR DOES NOT MOVE ON A SHIFT-CLICK — bulk-actions.js:456-462:
      // moving it here too would make every shift-click start a fresh range,
      // so shrinking one (shift-clicking a NEARER row) would be impossible.
      return;
    }

    anchor.current = id;

    // ⚠️ A PLAIN CLICK IS NEVER CAPPED — see this file's own top docblock.
    setPicked((was) => {
      const next = new Set(was);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  }

  const reachableCount = visibleIds.length;
  const allReachablePicked = reachableCount > 0 && visibleIds.every((id) => picked.has(id));

  function toggleSelectAll(): void {
    if (reachableCount === 0) return;

    const wanted = !allReachablePicked;
    const { next, capped } = applyPicks(picked, visibleIds, wanted, MAX_AT_ONCE);

    anchor.current = null;
    setPicked(next);

    if (capped) flash(t('bulk_at_most', { max: MAX_AT_ONCE }), 'warning');
  }

  const pickedSpaceIds = useMemo(() => {
    const out: number[] = [];

    for (const id of picked) {
      const row = rowsById.get(id);

      if (row !== undefined) out.push(row.spaceId);
    }

    return out;
  }, [picked, rowsById]);

  const owned = ownsPickers(pickedSpaceIds, pageSpaceId);

  /** `task_ids`, reading-order-first — see this file's own top docblock. */
  function orderedPickedIds(): number[] {
    const ordered: number[] = [];
    const seen = new Set<number>();

    for (const id of visibleIds) {
      if (picked.has(id)) {
        ordered.push(id);
        seen.add(id);
      }
    }

    for (const id of picked) {
      if (!seen.has(id)) ordered.push(id);
    }

    return ordered;
  }

  /**
   * `TasksViewRefresh.refresh()`'s own React shape — `ListHost.tsx`'s own
   * `redraw()`, matched call for call (`router.visit`, never
   * `router.reload()` — see that function's own docblock on why: forced
   * `async`, uninterruptible, and it can append stale rows under a fetch a
   * reader has since abandoned). `onFinish` is this file's own addition —
   * the options `visit()` itself offers, not a departure from the pattern —
   * so `onDone` runs once the swap has actually landed, matching
   * `bulk-actions.js`'s own "release AFTER the swap, never before" ordering
   * (`:631-637`): re-enabling the bar first would offer acts against a list
   * that is about to change under them.
   */
  function redraw(onDone: () => void): void {
    router.visit(window.location.href, {
      ...(fetchMoreOnly.length > 0 ? { only: fetchMoreOnly as string[] } : {}),
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
      onFinish: onDone,
    });
  }

  function fire(action: MineBulkActionKind, value?: string | null): void {
    if (busy) return;

    const ids = orderedPickedIds();

    if (ids.length === 0) return;

    setBusy(true);

    void post('/items/bulk', payloadFor(ids, action, value)).then((result) => {
      if (result.kind !== 'ok') {
        setBusy(false);
        flash(result.kind === 'refused' ? result.error ?? t('save_failed') : t('save_failed'), 'danger');

        return;
      }

      const report = reportOn(readTally(result.body));

      redraw(() => {
        // ⚠️ THE TICKS DO NOT SURVIVE THE REDRAW, BY DESIGN —
        // bulk-actions.js:19-21/:420-435: every redraw recounts from fresh
        // data and lands back at zero. Do NOT restore the selection here —
        // it would be a claim about rows this act has already changed. The
        // MODE stays on (`selecting` is untouched), matching
        // `restoreSelecting()`.
        setPicked(new Set());
        setBusy(false);
        flash(report.message, report.status);
      });
    });
  }

  function complete(): void {
    fire('complete');
  }

  function reopen(): void {
    fire('reopen');
  }

  function setPriority(value: string): void {
    fire('priority', value);
  }

  function setAssignee(value: string): void {
    fire('assign', value);
  }

  function setSection(value: string): void {
    fire('section', value);
  }

  function setDue(day: string | null): void {
    fire('due', day);
  }

  /**
   * `bulk-actions.js:516-537`'s own `send('delete', …)` branch — through
   * `confirmThen()`, never straight to the endpoint. `confirmThen` is this
   * product's OWN confirmation dialog, reached the same way every other
   * destructive act in this React port reaches it (`Trash.tsx`, `Home.tsx`,
   * `TaskSurface.tsx`, `RunHost.tsx`, …) rather than a second, Tier-A-drawn
   * dialog — `web/seams.ts`'s own top docblock: "Reading one is how a React
   * screen keeps the product's own confirmation dialog … instead of growing
   * a second of each."
   */
  function deleteSelected(): void {
    if (picked.size === 0) return;

    confirmThen({
      title: t('bulk_delete_confirm'),
      body: t('bulk_delete_body'),
      costs: [t('bulk_delete_cost')],
      confirm: t('delete_go'),
      danger: true,
      icon: 'fa-trash',
      onConfirm: () => fire('delete'),
    });
  }

  const priorityOptions: MineBulkOption[] = PRIORITIES.map((priority) => ({
    value: priority,
    label: t(`priority_${priority}`),
  }));

  const assigneeOptions: MineBulkOption[] = [
    { value: 'none', label: t('unassigned') },
    ...assignable.map((person) => ({ value: String(person.id), label: person.name })),
  ];

  const sectionOptions: MineBulkOption[] = [
    { value: 'none', label: t('unsectioned') },
    ...sections.map((section) => ({ value: String(section.id), label: section.name })),
  ];

  const selectAllLabel = allReachablePicked ? t('bulk_select_none') : t('bulk_select_all');

  return {
    selecting,
    enterSelecting,
    exitSelecting: leaveSelecting,
    picked,
    pick,
    setDue,
    bar: {
      count: picked.size,
      busy,
      labels: buildLabels(selectAllLabel),
      priorityOptions,
      assigneeOptions,
      sectionOptions,
      ownsPickers: owned,
      canSelectAll: reachableCount > 0,
      onToggleSelectAll: toggleSelectAll,
      onComplete: complete,
      onReopen: reopen,
      onPriority: setPriority,
      onAssign: setAssignee,
      onSection: setSection,
      onDelete: deleteSelected,
      onClear: leaveSelecting,
    },
  };
}
