/**
 * The write side and the local memory of `/mine`'s section headings — the
 * Tier B half of stage 2's `list-sections.js` port
 * (`MineSectionHead.tsx`/`MineSectionMenu.tsx` are the Tier A half). Called
 * once at `ListHost.tsx`'s own top level, the way `useMineRowEdit()` is
 * (that file's own docblock: "a `use*` name earns its keep by being called
 * unconditionally at the container's own top level") — everything this hook
 * returns is either page-wide state (`collapsed`, `hideEmpty`) or a plain
 * function the caller binds to one section id per render, in whatever way it
 * already threads `count`/`revealCount` to `MineSectionHead` today.
 *
 * ⚠️ `localStorage` HERE, DELIBERATELY — `list-sections.js`'s own top-of-file
 * docblock: "A folded SECTION is a standing preference about a space… An open
 * branch is where the reader is RIGHT NOW." The row's own sub-task fold is
 * `sessionStorage` under a different key, already ported elsewhere on this
 * page; this file never touches that key and this docblock does not repeat
 * its reasoning.
 *
 * ⚠️ FIVE ENDPOINTS, MATCHING `list-sections.js`'s OWN CALL SITES (this
 * heading said FOUR while listing five from the day it was written):
 *
 *     POST /sections/{id}/update              {name}                     rename
 *     POST /sections/{id}/limit               {limit: number|null}       WIP limit — reads body.limit back, the server clamps
 *     POST /spaces/{id}/sections              {name, is_done_section:false}  always appends
 *     POST /spaces/{id}/sections/reorder      {section_ids: number[]}    a heading dragged into place, AND straight after a create
 *     POST /sections/{id}/delete              {}
 *
 * None of these carry `X-Offline-Queue` — `list-sections.js` sends it on no
 * call site of its own, `useMineRowEdit.ts`'s own docblock names `onUpdate`
 * as the ONE call site in this whole feature that does, and this file is not
 * it.
 *
 * ⚠️ `addSection` DOES NOT REPRODUCE VANILLA'S CLONE-AND-SPLICE SHELL
 * (`list-sections.js:1293-1374`'s `sectionShell()`). That function exists
 * because a vanilla `<section>` is markup this file has no second copy of —
 * cloning a sibling's DOM is how it avoids drifting from
 * `app.partials.list`. A React list is not markup to clone; it is
 * `MineListGroupShape[]`, which only `MineListView.tsx`/`ListHost.tsx` (both
 * off limits to this batch) know how to build a new entry of. So this hook
 * always asks the caller to redraw the list from the server after a
 * successful add — not only after `list-sections.js`'s own one reload path
 * (a reorder refused after the create already landed), but after an
 * ordinary success too. Disclosed here and in the porting batch's own report,
 * not a silent narrowing: the reader still gets the section exactly where
 * they asked for it, one round trip later than vanilla's optimistic splice.
 *
 * ⚠️ `deleteSection` NEVER PATCHES EITHER — `list-sections.js` itself always
 * calls `redrawList()` after one, no optimistic removal at all. This hook
 * matches that without needing the disclosure above.
 *
 * ⚠️ A REORDER IS OPTIMISTIC AND IS NOT FOLLOWED BY A REDRAW —
 * `list-sections.js:2309-2315` posts the order the drag engine has ALREADY put
 * the document in and never reloads after one, which is `web/drag/engine.ts:16`'s own stated
 * gesture ("Optimistic, like the board always was: the item moves on drop, and
 * goes back where it came from if the server refuses"). React owns this list's
 * DOM, so the move cannot live in the document: `reorderSections()` keeps the
 * new order as STATE and `orderGroups()` applies it to whatever the caller is
 * about to draw. A refusal puts the previous order back and flashes
 * `move_failed`, which is the same two acts `web/drag/engine.ts` performs for
 * every vanilla engine.
 *
 * ⚠️ AND THAT ORDER OUTLIVES THE POST, DELIBERATELY. Clearing it on success
 * would snap the list back to `page.listGroups`, which still carries the
 * server's PREVIOUS order until something reloads the page — the reader would
 * watch their section jump back a moment after it landed. It stands until a
 * redraw brings a genuinely different set of groups, which `sameGroupSet()`
 * is the test for.
 *
 * ⚠️ RENAME DOES NOT REACH INTO ANY ROW'S SECTION PICKER —
 * `list-sections.js:461-491`'s own DOM surgery, rewriting every matching
 * `<option>` and its `uk-tooltip`, has no analogue here: a picker is
 * `MineListRow.tsx`/`MineInlinePicker.tsx`'s territory, both off limits.
 * `renameSection()` only posts and reports `{ok}`; propagating the new name
 * into the shared state every row's picker reads from is the caller's job —
 * see the porting batch's own report for exactly what that means.
 */

import { useCallback, useRef, useState } from 'react';

import { askPrompt } from '../../chrome/promptStore';
import { confirmThen, flash } from '../../seams';
import { t } from '../../t';
import { post } from '../../write';
import { sectionIdsWith } from './boardColumns';
import { moveSectionTo, orderGroupsBy, sameGroupOrder, sameGroupSet, sectionIdsInOrder } from './sectionDrag';

function collapsedStorageKey(spaceId: number | string): string {
  return `app.collapsed.${spaceId}`;
}

function hideEmptyStorageKey(spaceId: number | string): string {
  return `app.hideEmpty.${spaceId}`;
}

/**
 * `list-sections.js:59-71`'s own `parseCollapsed()`, ported unchanged:
 * defensive against a hand-edited value, another tab's write, or an older
 * shape — non-JSON, non-array or missing all answer `[]`, never throw.
 */
function parseCollapsed(raw: string | null): string[] {
  if (raw === null || raw === '') return [];

  try {
    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function readCollapsed(spaceId: number | string): string[] {
  try {
    return parseCollapsed(window.localStorage.getItem(collapsedStorageKey(spaceId)));
  } catch {
    // Private browsing, or storage disabled — nothing folds; nothing breaks.
    return [];
  }
}

function writeCollapsed(spaceId: number | string, ids: readonly string[]): void {
  try {
    window.localStorage.setItem(collapsedStorageKey(spaceId), JSON.stringify(ids));
  } catch {
    // The fold still works for this page; it just will not be remembered —
    // `list-sections.js:269-275`'s own `writeCollapsed()`.
  }
}

function readHideEmpty(spaceId: number | string): boolean {
  try {
    return window.localStorage.getItem(hideEmptyStorageKey(spaceId)) === '1';
  } catch {
    return false;
  }
}

function writeHideEmpty(spaceId: number | string, on: boolean): void {
  try {
    window.localStorage.setItem(hideEmptyStorageKey(spaceId), on ? '1' : '0');
  } catch {
    // As above.
  }
}

/**
 * The product's own name-prompt, asked exactly as `list-sections.js:1464-1483`'s
 * `askName()` asked it — through `window.TasksPrompt`, which used to ride in on
 * a layout include (`app/layouts/admin.blade.php:241`'s
 * `@include('app.partials.prompt-dialog')`, which was the only one of these
 * left in that file — the `confirm-dialog` partial that used to sit beside it
 * is gone, and `:216` is now only a comment recording where it went), reaching
 * an Inertia page exactly as it reached a Blade one because `inertia.blade.php`
 * extended that same layout. Neither statement is true of the tree any more:
 * that layout chain is deleted, `inertia.blade.php` extends nothing, and the
 * `prompt-dialog` partial and its module went on 2026-09-17 — the sentence is
 * kept because it is what the port below was written against.
 *
 * ⚠️ THIS NOW CALLS `askPrompt` FROM `chrome/promptStore.ts` DIRECTLY, NOT
 * `window.TasksPrompt.ask(...)` — this was the LAST of these seams still
 * arriving that way, and it has now landed: `TasksConfirm` and `TasksFlash`
 * are already published from React module scope instead
 * (`chrome/confirmStore.ts`, `chrome/flashStore.ts`), so this closes the set
 * rather than opening a new pattern. `window.TasksPrompt` still exists —
 * `promptStore.ts`'s own bottom docblock publishes it at module scope, for
 * the remaining vanilla callers (`task-drawer.js`, `web/menu/row.ts` and the
 * rest of that file's own count) — but a React screen has no reason to go
 * through `window` to reach a store it can import.
 *
 * ⚠️ AND THE NATIVE-`prompt()` FALLBACK BRANCH IS GONE FROM *THIS FILE*, NOT
 * FROM THE PRODUCT. `askPrompt` falls back to `window.prompt` whenever
 * `listeners.size === 0` — see that function's own docblock — which now
 * answers SSR and bare module evaluation, and nothing a reader meets:
 * `chrome/Shell.tsx` has mounted `PromptDialogHost.tsx` on every Inertia page
 * since 2026-09-17, so "Add section" opens the product's own dialog.
 *
 * ⚠️ IT DID NOT WHILE THE TWO EDITS WERE APART, AND THAT IS WORTH KEEPING.
 * This file was re-pointed one unit BEFORE the host was mounted, and for that
 * interim the paragraph above claimed "nothing this hook's own readers see
 * changes" — which was wrong in the one way that matters: the styled dialog
 * this button used to open became the browser's grey box, silently, because
 * a fallback is not an error and no test could tell the two apart. A seam
 * re-pointed at a host that is not on the page yet has a live consumer in the
 * meantime; re-point and mount in one change, or say plainly which button is
 * degraded until the other half lands.
 *
 * Called directly rather than through `web/seams.ts`, which the porting
 * batch's report explains: adding a shared seam for one caller is a change to
 * a file this batch does not own, and `promptStore.ts` is self-contained
 * without it.
 */

/** `list-sections.js:1464-1483`'s own `askName()`, ported. */
async function askSectionName(): Promise<string | null> {
  const title = t('section_name_ask');
  // "New section" is a suggestion, not a name — the dialog (or the native
  // prompt's own pre-filled text) opens with it, so the first keystroke
  // replaces it.
  const suggested = t('new_section');

  const answer = await askPrompt({
    title,
    label: t('section_name_label'),
    value: suggested,
    confirm: t('prompt_add'),
    icon: 'fa-plus',
  });

  // No `choices` was asked for, so a non-null answer is always the plain
  // string — this reads the union defensively rather than casting it away.
  const typed = typeof answer === 'string' ? answer : answer === null ? null : answer.text;

  return typed !== null && typed.trim() !== '' ? typed.trim() : null;
}

export type MineAddSectionResult =
  | { ok: true; sectionId: number; name: string }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; error: string };

/**
 * One group as the reorder needs to see it — `MineListGroupShape.key`, plus
 * the `task_sections` row id where there is one.
 *
 * ⚠️ `sectionId` IS `null` FOR A BUCKET, AND THE LIST STILL CARRIES IT. The
 * unsectioned bucket, every derived bucket and "Assigned to me" cannot be
 * moved and are never posted (`sectionIdsInOrder()` drops them, exactly as
 * `list-sections.js:96-101`'s `orderOf()` does) — but they occupy places in
 * the list a real section can be dropped past, so they have to be in the array
 * the arithmetic works over or every index below them would be one out.
 */
export interface MineSectionGroupRef {
  key: string;
  sectionId: string | null;
}

/** What `MineSectionDrag`'s own `onSectionDropped` reports, plus the list it happened to. */
export interface MineSectionReorder {
  /** Every group on screen, in the order they stood BEFORE the drop — the caller's own drawing order, which is `orderGroups()`'s answer and not the raw wire. */
  groups: readonly MineSectionGroupRef[];
  /** The group that moved — `MineSectionDrop.groupKey`. */
  groupKey: string;
  /** Where it landed among all of them — `MineSectionDrop.toIndex`. */
  toIndex: number;
}

export interface UseMineSectionsOptions {
  spaceId: number | string;
  /**
   * The DOM and the database may have just disagreed — `list-sections.js`'s
   * own `redrawList()`, one shared function every write-that-changes-shape
   * calls. What "redraw" MEANS (an Inertia reload, a `visit()` of the current
   * URL) is `ListHost.tsx`'s own call, not this hook's — see this file's own
   * docblock on why `addSection` needs it even on a plain success.
   */
  onNeedsRedraw: () => void;
}

export interface UseMineSectionsResult {
  /** Reads live React state — safe to call during render, unlike a bare `localStorage` read. */
  isCollapsed: (sectionId: string) => boolean;
  onToggleCollapse: (sectionId: string) => void;
  /** `list-sections.js:1256-1263`'s own `foldSections(open)` — every id on screen, unsectioned bucket's `''` included (see that function's own comment on why). */
  setAllCollapsed: (sectionIds: readonly string[], collapsed: boolean) => void;
  hideEmpty: boolean;
  onToggleHideEmpty: () => void;
  /** `{ok:false}` means: revert the field and say nothing further — this hook has already `flash()`n the reason. */
  renameSection: (sectionId: string, name: string) => Promise<{ ok: boolean }>;
  /** `limit` on success is what the SERVER stored, never the ask — see this file's own docblock. */
  setWipLimit: (sectionId: string, limit: number | null) => Promise<{ ok: true; limit: number | null } | { ok: false }>;
  addSection: (input: { name?: string; anchorSectionId: string; before: boolean; orderedSectionIds: readonly string[] }) => Promise<MineAddSectionResult>;
  /** Confirms, posts, and calls `onNeedsRedraw()` on success — nothing further for the caller to do; see this file's own docblock on why this never patches. */
  deleteSection: (sectionId: string) => void;
  /**
   * A heading was dragged into place. Takes the order optimistically, posts
   * it, and puts the previous one back with a `flash()` if the server refuses
   * — nothing further for the caller to do, and NO redraw on success (see this
   * file's own docblock).
   */
  reorderSections: (input: MineSectionReorder) => void;
  /**
   * The caller's groups, in the order this hook is holding — the identity
   * while no reorder is pending, and the identity again once a redraw has
   * brought a different set of groups. Call it on every render, around
   * whatever the list is about to draw.
   */
  orderGroups: <T extends { key: string }>(groups: readonly T[]) => T[];
}

export function useMineSections(options: UseMineSectionsOptions): UseMineSectionsResult {
  const { spaceId, onNeedsRedraw } = options;
  const [collapsed, setCollapsed] = useState<string[]>(() => readCollapsed(spaceId));
  const [hideEmpty, setHideEmpty] = useState<boolean>(() => readHideEmpty(spaceId));

  const isCollapsed = useCallback((sectionId: string) => collapsed.includes(String(sectionId)), [collapsed]);

  const onToggleCollapse = useCallback(
    (sectionId: string) => {
      const id = String(sectionId);

      setCollapsed((current) => {
        const next = current.includes(id) ? current.filter((each) => each !== id) : current.concat([id]);

        writeCollapsed(spaceId, next);

        return next;
      });
    },
    [spaceId]
  );

  const setAllCollapsed = useCallback(
    (sectionIds: readonly string[], collapse: boolean) => {
      const next = collapse ? sectionIds.map(String) : [];

      setCollapsed(next);
      writeCollapsed(spaceId, next);
    },
    [spaceId]
  );

  const onToggleHideEmpty = useCallback(() => {
    setHideEmpty((was) => {
      const next = !was;

      writeHideEmpty(spaceId, next);

      return next;
    });
  }, [spaceId]);

  const renameSection = useCallback(async (sectionId: string, name: string): Promise<{ ok: boolean }> => {
    const result = await post(`/sections/${sectionId}/update`, { name });

    if (result.kind === 'refused') {
      flash(result.error ?? t('save_failed'), 'danger');

      return { ok: false };
    }

    return { ok: true };
  }, []);

  const setWipLimit = useCallback(async (sectionId: string, limit: number | null) => {
    const result = await post(`/sections/${sectionId}/limit`, { limit });

    if (result.kind === 'refused') {
      flash(result.error ?? t('save_failed'), 'danger');

      return { ok: false as const };
    }

    // ⚠️ `body.limit`, NEVER `limit` — the server clamps
    // (`list-sections.js:350-353`'s own warning). A `queued` answer carries
    // no body at all and cannot happen here in practice (this call sends no
    // offline header), so the ask stands in only for a shape that should be
    // unreachable rather than for a real clamp.
    const clamped =
      result.kind === 'ok' && (typeof result.body.limit === 'number' || result.body.limit === null) ? result.body.limit : limit;

    return { ok: true as const, limit: clamped };
  }, []);

  const addSection = useCallback(
    async (input: {
      name?: string;
      anchorSectionId: string;
      before: boolean;
      orderedSectionIds: readonly string[];
    }): Promise<MineAddSectionResult> => {
      const wanted = input.name === undefined ? await askSectionName() : input.name.trim();

      if (wanted === null || wanted === '') {
        return { ok: false, cancelled: true };
      }

      const created = await post(`/spaces/${spaceId}/sections`, { name: wanted, is_done_section: false });

      if (created.kind === 'refused') {
        const error = created.error ?? t('save_failed');

        flash(error, 'danger');

        return { ok: false, cancelled: false, error };
      }

      const newId = created.kind === 'ok' ? Number(created.body.section_id) : NaN;

      if (!Number.isFinite(newId) || newId <= 0) {
        const error = t('save_failed');

        flash(error, 'danger');

        return { ok: false, cancelled: false, error };
      }

      const ids = sectionIdsWith(input.orderedSectionIds, input.anchorSectionId, input.before, newId);

      if (ids !== null) {
        const reordered = await post(`/spaces/${spaceId}/sections/reorder`, { section_ids: ids });

        if (reordered.kind === 'refused') {
          flash(reordered.error ?? t('save_failed'), 'danger');
        }
      }

      // ⚠️ EITHER WAY — see this file's own top docblock on why this hook,
      // unlike `list-sections.js`, always asks for a redraw on a successful
      // create rather than only when the reorder above was refused.
      onNeedsRedraw();

      return { ok: true, sectionId: newId, name: wanted };
    },
    [spaceId, onNeedsRedraw]
  );

  /**
   * The order a drop has taken, or `null` while the caller's own is the
   * standing one.
   *
   * ⚠️ MIRRORED IN A REF, AND THE REF IS WHAT A ROLLBACK COMPARES AGAINST. The
   * refusal below lands one round trip after the drop, by which time the
   * reader may have dragged something else — putting the previous order back
   * then would undo a move the server never refused. Reading `order` inside
   * the callback would read the render it was created in; a functional
   * `setOrder` cannot be used to LOOK without writing, and writing inside a
   * reducer runs twice under StrictMode. A ref written beside every
   * `setOrder` is the plain version of all three.
   */
  const [order, setOrder] = useState<string[] | null>(null);
  const orderRef = useRef<string[] | null>(null);

  const takeOrder = useCallback((next: string[] | null) => {
    orderRef.current = next;
    setOrder(next);
  }, []);

  const reorderSections = useCallback(
    (input: MineSectionReorder) => {
      const before = input.groups.map((group) => group.key);
      const next = moveSectionTo(before, input.groupKey, input.toIndex);

      // A drop onto a section's own place. `web/drag/engine.ts` reports it (the reader
      // changed their mind and let go where they picked up), and posting an
      // order identical to the one the board already holds would be a write
      // with nothing in it.
      if (sameGroupOrder(before, next)) {
        return;
      }

      const ids = sectionIdsInOrder(input.groups, next);

      // Nothing with an id to send — a list of buckets only, which cannot
      // reach here (`sectionDrag.ts`'s own `accepts`) and is refused a second
      // time rather than posting `{section_ids: []}`.
      if (ids.length === 0) {
        return;
      }

      const was = orderRef.current;

      takeOrder(next);

      void post(`/spaces/${spaceId}/sections/reorder`, { section_ids: ids }).then((result) => {
        if (result.kind !== 'refused') {
          return;
        }

        // ⚠️ `move_failed`, NOT `save_failed` — `web/drag/helpers.ts:794`'s own word
        // for a refused drop, which is what every other engine in this product
        // says when one comes back.
        flash(result.error ?? t('move_failed'), 'danger');

        // Only if this drop's order is still the standing one — see the state
        // above on why the ref rather than the closure.
        if (sameGroupOrder(orderRef.current, next)) {
          takeOrder(was);
        }
      });
    },
    [spaceId, takeOrder]
  );

  const orderGroups = useCallback(
    <T extends { key: string }>(groups: readonly T[]): T[] => {
      // ⚠️ THE SET, NOT THE ORDER. A redraw that brings the same groups back
      // is the server agreeing (or not yet knowing) about a move this reader
      // has already made, and the local order stands; a different set is a new
      // list, and a plan drawn for the old one is ignored from here on — no
      // state is cleared, because this runs during a render.
      if (order === null || !sameGroupSet(order, groups.map((group) => group.key))) {
        return groups.slice();
      }

      return orderGroupsBy(groups, order);
    },
    [order]
  );

  const deleteSection = useCallback(
    (sectionId: string) => {
      confirmThen({
        title: t('delete_section_confirm'),
        costs: [t('delete_section_cost')],
        confirm: t('delete_go'),
        danger: true,
        icon: 'fa-trash',
        onConfirm: () => {
          // ⚠️ CLOSED BEFORE THE QUESTION, not after it — `list-sections.js`'s
          // own comment on this exact sequence: the menu is the caller's to
          // close, on `onDeleteSection` being pressed, before this promise
          // ever settles.
          void post(`/sections/${sectionId}/delete`, {}).then((result) => {
            if (result.kind === 'refused') {
              flash(result.error ?? t('save_failed'), 'danger');

              return;
            }

            onNeedsRedraw();
          });
        },
      });
    },
    [onNeedsRedraw]
  );

  return {
    isCollapsed,
    onToggleCollapse,
    setAllCollapsed,
    hideEmpty,
    onToggleHideEmpty,
    renameSection,
    setWipLimit,
    addSection,
    deleteSection,
    reorderSections,
    orderGroups,
  };
}
