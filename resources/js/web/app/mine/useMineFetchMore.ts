/**
 * `/mine`'s FETCH-MORE — the container half of `MineWire`'s own contract,
 * which until this file existed was documented in PHP and implemented by
 * nothing.
 *
 * `app/Services/MineWire.php:110-131` states it in four numbered points, and
 * every one of them is a function or a guard below:
 *
 *   router.visit(window.location.href, {
 *     only: fetchMoreOnly[view],        // props.fetchMoreOnly, off this response
 *     data: { cursor },                 // the PREVIOUS response's own `cursor`
 *     preserveUrl: true,
 *     preserveScroll: true,
 *     preserveState: true,
 *   })
 *
 * ⚠️ THIS IS NOT `redraw()`, AND THE TWO MUST NEVER BE FOLDED TOGETHER.
 * `ListHost.tsx`'s own `redraw()` sends the SAME `only:` list with NO
 * `data: { cursor }`, which is exactly what makes it a redraw: it asks for the
 * list FROM THE TOP because a row no longer belongs where it is drawn. This
 * one asks for the NEXT PAGE and appends it. Both live on the same screen and
 * neither is a special case of the other — a redraw REPLACES what this file
 * has accumulated (see the reconciliation below), which is correct: the server
 * has just re-cut page 1 and every page this reader had collected past it was
 * cut from an order that no longer holds.
 *
 * ⚠️ THE CLIENT MERGES BY HAND — `Inertia::merge()` IS NOT WHAT `/mine`
 * SHIPS. `MineWire`'s docblock describes `APPENDED_KEYS` as "an
 * `Inertia::merge()` prop each, the exact tool `ActivityController::index()`
 * already uses for `bundles`", and for Activity that is literally true
 * (`ActivityController.php:197`). `/mine` is not built that way:
 * `MyTasksController::mine()` hands `MineWire::forView()`'s PLAIN ARRAY to
 * `appScreen()` (`MyTasksController.php:1293-1310`) and there is no
 * `Inertia::merge()` anywhere in its path — grepped, not assumed. So a
 * partial response REPLACES `tasks` on the page object with page 2's rows,
 * and a container that renders the raw props straight would show page 2
 * INSTEAD OF page 1 + page 2. This file is what stops that.
 *
 * ⚠️ AND A `MergeProp` COULD NOT HAVE DONE THIS JOB ANYWAY, which is why the
 * hand merge is not a workaround for a missing server flag. Inertia's own
 * merge appends arrays and shallow-merges objects; three of the five
 * `APPENDED_KEYS` need a rule it does not have —
 *
 *   - `byArea` is a MAP of lanes: a page-2 lane already on screen has its
 *     `ids` APPENDED and its `total` REPLACED, and a lane key page 1 never
 *     saw is a NEW entry. A shallow object merge would throw page 1's `ids`
 *     away for every lane page 2 also touched.
 *   - `listGroups` is that same merge over a LIST, matched BY `id` — "the
 *     SAME heading legitimately reappears on every page ('Overdue' is drawn
 *     on page 1 and page 2 both), where a `tasks` row never repeats once
 *     paged past". A blind array append would draw the heading twice.
 *   - `laneOrder` is an ORDER-PRESERVING DE-DUPLICATED UNION for the same
 *     reason: page 2 re-states the lane keys page 1 already had.
 *
 * ⚠️ WHAT IS DELIBERATELY NOT HERE: `calendar`, `agenda` and `timeline`.
 * `MineWire`'s own words — "`calendar`/`timeline` ask for the WHOLE set and
 * pass NO window: a calendar's 'more' is a different DATE window (a fresh
 * request carrying its own `?month=`/`?week=`/`?day=`), and a timeline's
 * window already spans every dated task by construction". Both are bounded by
 * `windowedOwnAssigned()` in memory instead — by RELEVANCE (a chip in the
 * displayed date window, a task with a bar) rather than by `?sort=` position,
 * which is §2.2's own fix: "a calendar could show an empty month while that
 * month's own work sat in the dropped tail". A date window is not a page, and
 * a cursor cut over the sort order cannot express one.
 * `useMineCalendarShell.ts` is therefore UNCHANGED by this batch — it keeps
 * `redraw()` and nothing else.
 *
 * ⚠️ AND `timeline` PAGES NOTHING AT ALL, WHICH IS WHY NO TIMELINE CURSOR IS
 * WIRED HERE. An earlier revision of this block warned the opposite — that
 * `timeline` was receiving a real `MyTaskWindow`, a real `LIMIT 258` and a
 * real non-null `cursor` while every docblock said it was handed none, so a
 * reader past `PAGE_SIZE` lost bars off the dropped `?sort=` tail. That was
 * true when it was written and is not true now: `b4917889` gated the window on
 * `$rendersReact && in_array($view, MineWire::PAGED_VIEWS, true)`
 * (`MyTasksController.php:389`), and `MineWire::PAGED_VIEWS` is
 * `['list', 'board']` — the constant that block already cited as the thing
 * that disproved it. `timeline` is handed NO window, mints NO cursor, and is
 * cut by `windowedOwnAssigned()`'s relevance seating instead; `MyTasksScaleTest::test_a_react_timeline_is_not_cut_by_the_list_order()`
 * pins it through the real endpoint with `tasks.react_mine` on.
 *
 * So there is no timeline cursor to wire, not a timeline cursor this file is
 * declining to wire — the same statement `calendar`'s paragraph above makes,
 * reached from the other side. `MineWire::PAGED_VIEWS` is the one authority on
 * which screens may call this hook at all.
 */

import { useRef, useState } from 'react';
import { router } from '@inertiajs/react';

import type { MineTaskRow } from './props';

/**
 * `MineWire::APPENDED_KEYS` — ordered structures a later page ADDS TO.
 *
 * ⚠️ RESTATED IN TYPESCRIPT ON PURPOSE, unlike `only:`. `fetchMoreOnly` is
 * shipped ON the response precisely so a container never re-derives
 * `PROPS_BY_VIEW` here ("where the two would drift"), but the MERGE rule is
 * not on the wire in any form — it is behaviour, not data, and the only place
 * it can live on this side is in code. Each key's own rule is in `foldKey()`.
 */
const APPENDED_KEYS = ['tasks', 'assignedGroup', 'byArea', 'listGroups', 'laneOrder'] as const;

/**
 * `MineWire::MERGED_KEYS` — DICTIONARIES a later page can introduce a NEW key
 * into, merged KEY BY KEY and never replaced, because "a page-2 assignee
 * absent from page 1's `people` is an id nothing can resolve a name for".
 *
 * ⚠️ `spaces` AND `repeats` ARE NOT ON THIS LIST, AND THEY USED TO BE — on
 * both sides, this one faithfully mirroring the server's. Both ship as JSON
 * LISTS (`MineWire::completeSpaces()` ends `$out[] = $entry`,
 * `repeatingIdsOf()` returns `array_values(...)`), so folding them as
 * dictionaries turns `[a, b]` into `{0: a, 1: b}` and their consumers throw —
 * `TypeError: t.spaces.map is not a function` on `/mine?view=list`,
 * `TypeError: n.repeats.includes is not a function` on `/mine?view=board`,
 * both in a real browser on the first fetch-more that ever ran. They live in
 * `UNIONED_KEYS` / `UNIONED_BY_ID_KEYS` below, with the rule their shape
 * actually takes.
 *
 * ⚠️ AND `nestedSubtaskCounts` IS ON IT NOW, where it was on none. It is a
 * dictionary keyed by CHILD id, built from THIS page's kept parents alone, so
 * a plain replace drops every page-1 branch's entry — and `ListHost.tsx` reads
 * it behind a `?? subCountOf(grandchildIds)` over a wire that ships one level
 * of children, so the fallback yields nothing and the "N deeper" badge simply
 * disappears from a branch the reader had already opened. `subtasksDeeper` is
 * the timeline's identical map and is classified beside it on the server;
 * timeline never pages, so folding it here is shape-keeping, not a live rule.
 */
const MERGED_KEYS = [
  'people', 'fieldValues', 'sectionNames',
  'subtasks', 'subtasksByParent', 'allSubtasksByParent',
  'promotedParents', 'promotedIds', 'blocked',
  'subtreeHeights', 'nestedSubtaskCounts', 'subtasksDeeper', 'openSubtaskCounts',
] as const;

/**
 * `MineWire::UNIONED_KEYS` — a JSON LIST OF SCALARS a later page can add to:
 * order-preserving, de-duplicated union.
 */
const UNIONED_KEYS = ['repeats'] as const;

/**
 * `MineWire::UNIONED_BY_ID_KEYS` — a JSON LIST OF RECORDS a later page can add
 * to, identified by each record's own `id`: union BY `id`, FIRST OCCURRENCE
 * WINS, order preserved.
 *
 * First occurrence wins for the same reason `appendRows()` keeps page 1's row:
 * `MineWire::completeSpaces()` never states a board twice, and a reader
 * already reading a board's name must not watch it change because a later page
 * re-stated it.
 */
const UNIONED_BY_ID_KEYS = ['spaces'] as const;

/**
 * The minimum a page must carry to be paged at all — `MineCommonProps`' own
 * three paging facts plus the rows they page.
 */
export interface MineFetchMorePage {
  /** `MyTaskQuery`'s keyset cursor, or null when no later page can be asked for. */
  cursor: string | null;
  /** More rows exist. With a null `cursor` that is `truncated` — the display cap, not the end. */
  hasMore: boolean;
  /** `MineWire::fetchMoreOnly($view)`, off this response. Empty means "ask for the whole page". */
  fetchMoreOnly: string[];
  /** The flat row list every `/mine` response carries — also this file's own change anchor. */
  tasks: MineTaskRow[];
}

export interface MineFetchMore<P extends MineFetchMorePage> {
  /**
   * The page the screen must draw: the first paint with every fetched page
   * folded into it.
   *
   * ⚠️ THE SAME OBJECT AS `page` UNTIL SOMETHING IS ACTUALLY APPENDED —
   * referentially identical, not a copy. Both hosts pass this straight into
   * `useMemo`/`useEffect` dependency lists that were written against the raw
   * prop, so a fresh object every render would re-run every one of them on
   * every render of a live page. Before the reader ever asks for more, this
   * hook is invisible.
   */
  page: P;
  /**
   * Ask for the next page. A no-op ONLY where there is provably nothing to
   * ask for — see the three guards in the implementation, each of which is a
   * real condition and not a defensive shrug.
   */
  fetchMore(): void;
  /** A fetch is in flight. Drives the control's own busy state. */
  loading: boolean;
  /** There is a next page and no fetch is in flight. What the affordance is drawn on. */
  canFetchMore: boolean;
  /** How many pages have been folded in beyond the first paint. 0 on a fresh page. */
  appended: number;
  /**
   * A value whose REFERENCE changes when, and only when, a response this hook
   * did NOT ask for has landed — a redraw, a live-update re-ask, a sort/filter/
   * grouping change. An append leaves it alone.
   *
   * ⚠️ IT EXISTS BECAUSE THE FOLD BROKE A PROMISE THE HOSTS WERE ALREADY
   * READING. `useMineLanes.ts:155` states it verbatim — "Any value whose
   * REFERENCE changes exactly when a genuine redraw has landed … the caller's
   * OWN `page`" — and both hosts treat a change in `page`'s object identity as
   * proof a server response re-cut the list, clearing optimistic marks
   * (`cardPlan`, `doneOverrides`, `pendingOrder`) against it. `page` above is a
   * FRESH OBJECT on every append, so an offline-queued card delete — one
   * deliberately not redrawn — was cleared on the next "fetch more" and the
   * card came back with the delete still sitting in the outbox. Read THIS, not
   * `page`, for that question.
   *
   * ⚠️ THE ANCHOR ALONE IS NOT ENOUGH HERE, AND THAT IS NOT A DETAIL — the
   * fold and this token need DIFFERENT tests, because being wrong costs them
   * different things. The fold can afford to refuse a page and take it on the
   * next render (`accumulated.anchor` is set by `onSuccess` and the render
   * after it agrees), which is why the reconciliation below is written to be
   * ordering-independent. The token cannot: it is read IN THE RENDER PHASE
   * (`BoardHost.tsx:769` clears `deletedIds`/`cardPlan`/`doneOverrides` on the
   * spot), so one commit at which it has already changed has already thrown a
   * reader's queued offline delete away. And there IS a legal ordering where
   * the anchor alone says "not ours" about our own append: Inertia's
   * `setPage()` lands page 2's props, React renders BEFORE the visit's
   * `onSuccess` has folded them, and at that render `accumulated` is still the
   * old value. This file's own note on the deleted `generation` counter is the
   * authority — "a guard that works only on one of two legal orderings is not
   * a guard".
   *
   * ⚠️ SO IT IS THE ANCHOR **AND** `inFlight`, which needs no new bookkeeping:
   * only `onFinish` clears that ref and `onFinish` runs after `onSuccess`, so
   * during the premature render above it is still true and the mint is
   * withheld. Our own response never mints, observed early or late; a response
   * arriving while nothing of ours is outstanding always does.
   *
   * ⚠️ AND THE ONE CASE THIS IS DELIBERATELY WRONG ABOUT, STATED: a genuine
   * redraw that lands WHILE a fetch-more is still outstanding does not mint,
   * so the hosts' optimistic marks are not cleared for that new query. That is
   * the right way round to be wrong. The fold's anchor still drops the
   * accumulation, so the ROWS are correct either way and the cost is an
   * optimistic mark lingering one query too long — where minting wrongly
   * silently discards a delete the reader actually made. (In a browser the
   * case is narrower than it reads: `router.visit`'s sync stream cancels the
   * in-flight fetch-more before its own response lands, and a cancel fires
   * `onFinish`, which clears `inFlight` first.)
   */
  redrawToken: object;
}

/** `MineWire`'s own rule: "shaped like a map, ships as an array when empty". */
function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined || Array.isArray(value)) return {};

  return value as Record<string, unknown>;
}

/**
 * Append `next` to `prev`, dropping any id `prev` already holds.
 *
 * ⚠️ THE DE-DUPLICATION IS A GUARD OVER A KNOWN FAILURE, not belt-and-braces
 * over a hypothetical one. `MineWire`'s class docblock lists what the DELETED
 * in-memory pager actually did: "a cursor row that VANISHED (deleted,
 * completed-and-filtered, reassigned) restarted its arm from index 0 — 257
 * duplicates, appended by the `Inertia::merge()` this very contract
 * mandates". A repeated id is not merely a row drawn twice: it is a duplicate
 * React key, which is a render fault, and it is a row whose drag/selection
 * identity now matches two places at once. First occurrence wins so positions
 * already on screen never move under the reader.
 */
function appendRows(prev: MineTaskRow[], next: MineTaskRow[]): MineTaskRow[] {
  const seen = new Set(prev.map((row) => row.id));

  return [...prev, ...next.filter((row) => !seen.has(row.id))];
}

/** `laneOrder`, and every `ids` list inside a lane or a group: union, order-preserving, de-duplicated. */
function appendUnique<T>(prev: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(prev);

  return [...prev, ...next.filter((entry) => !seen.has(entry))];
}

/** `MineWire`'s other shape rule: a key that ships as a LIST is a list, or it is nothing yet. */
function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * `UNIONED_BY_ID_KEYS` — union BY `id`, first occurrence wins, order preserved.
 *
 * ⚠️ NOT `appendUnique`, WHICH COMPARES THE ELEMENTS THEMSELVES. Two responses
 * deserialise two DIFFERENT objects for the same board, so a `Set` of records
 * de-duplicates nothing and `spaces` grows a second copy of every board on
 * every page. The identity is the record's own `id`, exactly as `appendRows()`
 * keys a task row by `row.id`.
 */
function unionById(prev: readonly unknown[], next: readonly unknown[]): unknown[] {
  const seen = new Set(prev.map((entry) => (entry as { id?: unknown }).id));

  return [...prev, ...next.filter((entry) => !seen.has((entry as { id?: unknown }).id))];
}

/**
 * What a DERIVED grouping's entry says about where it belongs —
 * `MineWire::canonicalOrderFor()`'s own two fields, read back.
 *
 * Absent on every SECTION entry, and that absence is the rule: a section
 * board's order is the reader's own arrangement and nothing here may re-seat
 * it.
 */
interface Ordered {
  order?: number | string;
  orderLast?: boolean;
}

/**
 * Does `entry` belong ABOVE `held` in the canonical order?
 *
 * ⚠️ THE SERVER'S COMPARATOR, RESTATED — `MineWire::canonicalOrderFor()` ships
 * the value each of `TaskGrouping`'s own comparators already sorts by (an
 * index into a stated vocabulary, a float for a number field, a negative int
 * for a checkbox, a case-folded string everywhere else), so this compares two
 * numbers numerically and two strings by code unit and adds no ordering of its
 * own. `orderLast` is the appended nameless / unanswered sentinel, which
 * `TaskGrouping` puts after the sort rather than inside it.
 *
 * ⚠️ NO `order` MEANS NO OPINION, never "first". An entry with none — a
 * section, or a server that has not shipped one — sorts after everything,
 * which is the plain append this contract had before and is what a manual
 * order must keep.
 */
function sortsBefore(entry: Ordered, held: Ordered): boolean {
  const entryLast = entry.orderLast === true;
  const heldLast = held.orderLast === true;

  if (entryLast !== heldLast) return heldLast;

  const a = entry.order;
  const b = held.order;

  if (a === undefined || b === undefined) return false;
  if (typeof a === 'number' && typeof b === 'number') return a < b;

  return String(a) < String(b);
}

/**
 * Where an entry a later page introduced belongs among the ones already on
 * screen — the first seat whose occupant sorts AFTER it, or the end.
 *
 * ⚠️ THE ENTRIES ALREADY HELD ARE NEVER RE-ORDERED, only read. The server cut
 * them in canonical order and a client that re-sorted them would be second-
 * guessing a comparator it does not own — and would move a reader's headings
 * under them on a fetch they asked for.
 */
function seatFor<T>(held: readonly T[], entry: T, stated: (item: T) => Ordered): number {
  const where = stated(entry);
  const at = held.findIndex((seated) => sortsBefore(where, stated(seated)));

  return at === -1 ? held.length : at;
}

/**
 * `byArea` — merged LANE BY LANE. A lane page 1 already holds keeps its own
 * `ids` and gains page 2's; a lane key page 2 introduces is a new entry.
 *
 * ⚠️ `total` IS REPLACED, NEVER SUMMED, and `MineWire::APPENDED_KEYS`' own
 * docblock is why that is honest: "Every page of a sequence carries
 * `total: null`", so replacing accumulates nothing and claims nothing. A lane
 * states a number only on a response that held the whole matching set. Summing
 * them would reproduce the exact defect that note records — "a heading
 * printing 5 over 15 rows on screen".
 */
function mergeLanes(prev: unknown, next: unknown): unknown {
  const before = asRecord(prev);
  const after = asRecord(next);
  const out: Record<string, unknown> = { ...before };

  for (const [key, lane] of Object.entries(after)) {
    const held = before[key];

    if (held === undefined) {
      out[key] = lane;

      continue;
    }

    const heldLane = held as { ids?: number[] };
    const nextLane = lane as { ids?: number[] };

    out[key] = { ...nextLane, ids: appendUnique(heldLane.ids ?? [], nextLane.ids ?? []) };
  }

  return out;
}

/**
 * `listGroups` — `byArea`'s same merge over a LIST instead of a map, matched
 * BY `id`. An entry already on screen gains page 2's `ids` and takes its other
 * fields; an `id` page 1 never saw is the case `MineWire` names — "a page-2
 * row can fall into a bucket no page-1 row ever reached".
 *
 * ⚠️ AND SUCH AN ENTRY IS SEATED, NOT APPENDED — CORRECTED, and the contract
 * was corrected with it. `TaskGrouping::inOrder()` emits only the NON-EMPTY
 * buckets of a fixed reading order, so on `?group=priority&sort=label` over
 * 600 rows page 1's headings were `[High, Medium, Low, No priority]` and page
 * 2's first urgent task was drawn UNDER "No priority" — because this function
 * appended, exactly as the server's docblock told it to. Every derived entry
 * now states `order` (`MineWire::canonicalOrderFor()`) and this seats by it.
 * A SECTION entry states none and is appended as before, which is correct
 * twice over there: the order is the reader's own, and `sections` is replaced
 * whole on every page so no page ever introduces one.
 */
function mergeGroups(prev: unknown, next: unknown): unknown {
  if (!Array.isArray(prev) || !Array.isArray(next)) return next;

  const before = prev as Array<{ id: string; ids?: number[] } & Ordered>;
  const after = next as Array<{ id: string; ids?: number[] } & Ordered>;
  const out = before.map((group) => ({ ...group }));
  const at = new Map(out.map((group, index) => [group.id, index]));

  for (const group of after) {
    const index = at.get(group.id);

    if (index === undefined) {
      out.splice(seatFor(out, group, (entry) => entry), 0, { ...group });
      // Every seat from the insertion point down has moved; the map is small
      // (one entry per heading) and rebuilding it is cheaper to read than
      // patching indices in place.
      at.clear();
      out.forEach((seated, seat) => at.set(seated.id, seat));

      continue;
    }

    out[index] = { ...group, ids: appendUnique(out[index].ids ?? [], group.ids ?? []) };
  }

  return out;
}

/** `assignedGroup` — "appends its own `tasks` and replaces its `label`". */
function mergeAssigned(prev: unknown, next: unknown): unknown {
  const before = (prev ?? {}) as { tasks?: MineTaskRow[] };
  const after = (next ?? {}) as { tasks?: MineTaskRow[] };

  return { ...after, tasks: appendRows(before.tasks ?? [], after.tasks ?? []) };
}

/**
 * `laneOrder` — an order-preserving, de-duplicated union, with a key page 1
 * never held SEATED rather than appended.
 *
 * ⚠️ A LANE KEY IS A BARE STRING, SO IT CARRIES NO `order` OF ITS OWN — the
 * lane does. `MineWire::canonicalOrderFor()` stamps every DERIVED lane in
 * `byArea`, and this reads the ALREADY-MERGED map for it, which is why
 * `byArea` is folded before `laneOrder` and not after. A section board's lanes
 * state no order and this is the plain union it always was.
 */
function mergeLaneOrder(prev: unknown, next: unknown, lanes: unknown): string[] {
  const held = (Array.isArray(prev) ? prev : []) as string[];
  const arriving = (Array.isArray(next) ? next : []) as string[];
  const byKey = asRecord(lanes);
  const out = [...held];
  const seen = new Set(held);

  for (const key of arriving) {
    if (seen.has(key)) continue;

    seen.add(key);
    out.splice(seatFor(out, key, (lane) => asRecord(byKey[lane]) as Ordered), 0, key);
  }

  return out;
}

/**
 * One `APPENDED_KEYS` entry, folded by its own rule.
 *
 * `folded` is the fold SO FAR — every key `APPENDED_KEYS` names before this
 * one, already merged. Only `laneOrder` reads it, and only for `byArea`.
 */
function foldKey(key: string, prev: unknown, next: unknown, folded: Record<string, unknown>): unknown {
  if (key === 'tasks') return appendRows((prev ?? []) as MineTaskRow[], (next ?? []) as MineTaskRow[]);
  if (key === 'assignedGroup') return mergeAssigned(prev, next);
  if (key === 'byArea') return mergeLanes(prev, next);
  if (key === 'listGroups') return mergeGroups(prev, next);
  if (key === 'laneOrder') return mergeLaneOrder(prev, next, folded.byArea);

  return next;
}

/**
 * Fold one fetched page onto what is already on screen.
 *
 * `base` is the page AS DRAWN (the first paint with every earlier fetch
 * already folded in), `next` is the props Inertia now holds, and `resent` is
 * the `only:` list this fetch asked for — or `null` where it asked for the
 * whole page.
 *
 * ⚠️ `resent` IS WHAT KEEPS THE FOLD HONEST, and it is not an optimisation.
 * A partial response does not arrive as a partial object: Inertia merges it
 * into the page it already holds, so `next` carries EVERY prop — the re-sent
 * ones at their new values and the rest at the values they already had. Fold
 * blindly over all of them and a key the server never re-sent (say `tasks` on
 * a response that asked only for chrome) gets appended TO ITSELF. Only the
 * keys this fetch actually asked for are folded; everything else is taken as
 * it stands, which is `MineWire::REPLACED_KEYS`' rule for `cursor`/`hasMore`/
 * `ceiling` and the plain-prop rule for everything that is neither appended
 * nor merged.
 */
export function foldFetchedPage<P extends object>(
  base: P,
  next: P,
  resent: readonly string[] | null
): P {
  const before = base as unknown as Record<string, unknown>;
  const after = next as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...before, ...after };
  const asked = (key: string): boolean => resent === null || resent.includes(key);

  // ⚠️ IN THIS ORDER, AND `byArea` BEFORE `laneOrder` INSIDE IT — a lane key
  // page 2 introduces is seated by the MERGED lane's own `order`.
  for (const key of APPENDED_KEYS) {
    if (!asked(key) || !(key in after)) continue;

    out[key] = foldKey(key, before[key], after[key], out);
  }

  for (const key of MERGED_KEYS) {
    if (!asked(key) || !(key in after)) continue;

    out[key] = { ...asRecord(before[key]), ...asRecord(after[key]) };
  }

  // ⚠️ A SEPARATE LOOP BECAUSE THE SHAPE IS SEPARATE, not because the rule is
  // fussier. These two keys ship as JSON LISTS and the dictionary fold above
  // turns `[a, b]` into `{0: a, 1: b}` — which is what `page.spaces.map` and
  // `page.repeats.includes` threw on, in a browser, the first time anybody
  // fetched a second page.
  for (const key of UNIONED_KEYS) {
    if (!asked(key) || !(key in after)) continue;

    out[key] = appendUnique(asList(before[key]), asList(after[key]));
  }

  for (const key of UNIONED_BY_ID_KEYS) {
    if (!asked(key) || !(key in after)) continue;

    out[key] = unionById(asList(before[key]), asList(after[key]));
  }

  return out as P;
}

/**
 * Call once per paging screen — `list` and `board`, the only two views
 * `MyTasksController::mine()` ever hands a `MyTaskWindow`.
 */
export function useMineFetchMore<P extends MineFetchMorePage>(page: P): MineFetchMore<P> {
  const [accumulated, setAccumulated] = useState<{ anchor: MineTaskRow[]; page: P; pages: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const seen = useRef<MineTaskRow[]>(page.tasks);
  // ⚠️ A REF, NOT STATE, AND MINTED IN THE RENDER PHASE BESIDE THE RESET — a
  // token that only reached the caller one render after the redraw did would
  // be read by a `useEffect` a commit too late, which is exactly the window an
  // optimistic mark is cleared in. Minting it here is idempotent under a
  // double render: the block below runs only while `seen.current` still holds
  // the PREVIOUS response's array, and it updates that first.
  const redrawToken = useRef<object>({});

  /**
   * ⚠️ THE ANCHOR IS `page.tasks`' OWN ARRAY IDENTITY, NOT A FLAG, and that
   * is what makes the reset independent of WHEN anything fires. Inertia holds
   * one deserialised `tasks` array per response and hands the same reference
   * to every render until a new response replaces it, so a changed reference
   * means "a response landed" and nothing else does. When the fold below
   * accepts a page it records the exact array that response carried; a
   * `page.tasks` that is not that array is therefore a response THIS HOOK DID
   * NOT ASK FOR — a `redraw()`, a live-update re-ask, a sort/filter/grouping
   * change — and everything accumulated under the old query is dropped.
   *
   * ⚠️ WHY NOT AN `expecting` BOOLEAN CLEARED IN `onFinish`: because the
   * order is against it. `@inertiajs/core@3.7.0`'s `Request.finish()` runs in
   * a `.finally()` AFTER `setPage()` resolves, while React's own re-render
   * from `setPage` is only SCHEDULED by then — so `onFinish` can clear the
   * flag before the render that was supposed to read it, and the append
   * silently becomes a reset. Anchoring on data the response itself carries
   * has no such window.
   *
   * ⚠️ AND THE SAME TRAP KILLED A `generation` COUNTER BUMPED HERE — written,
   * tested, removed. The idea was to stamp each fetch and refuse a fold whose
   * stamp had moved; the flaw is that the fetch-more response is ITSELF a
   * props change this reconciliation sees BEFORE `onSuccess` folds it, so
   * whether the counter had already moved depended on whether React happened
   * to flush a render between `setPage()` and `onSuccess` — it does inside
   * `act()`, and the append was refused every time. A guard that works only
   * on one of two legal orderings is not a guard. The anchor needs no
   * ordering at all: a stale fold sets an anchor that the NEXT render cannot
   * match, so the stale rows are dropped before they can be painted, whether
   * the abandoned response answered before its replacement or after it.
   */
  if (seen.current !== page.tasks) {
    const ours = accumulated !== null && accumulated.anchor === page.tasks;

    seen.current = page.tasks;

    // ⚠️ MINTED WHETHER OR NOT ANYTHING WAS ACCUMULATED — see `redrawToken`'s
    // own docblock. A reader who has never pressed "fetch more" still needs
    // the hosts to hear that a redraw landed, and `accumulated` is null for
    // every one of them.
    //
    // ⚠️ AND `inFlight` IS READ HERE THOUGH IT IS NOT CLEARED HERE (see the
    // note immediately below): a response landing while a fetch of OURS is
    // outstanding is not a redraw this hook may report, because the anchor
    // cannot yet tell it from our own page — `onSuccess` may not have folded.
    // Same ref, opposite question. The full account, including the case this
    // is deliberately wrong about, is on `redrawToken` itself.
    if (!ours && !inFlight.current) redrawToken.current = {};

    // ⚠️ `inFlight` IS DELIBERATELY NOT CLEARED HERE. A response landing is
    // not proof the request that is in flight has ended — the two can be
    // different requests — and only `onFinish`, which fires on every path
    // including a cancel, knows that. Clearing it here would let a second
    // fetch start on top of a live one.
    if (!ours && accumulated !== null) setAccumulated(null);
  }

  // ⚠️ GUARDED BY THE ANCHOR, not by `accumulated !== null` alone: the
  // `setAccumulated(null)` above is a render-phase update, so React re-runs
  // this function before it paints and `accumulated` is still the OLD value
  // for the remainder of this pass. Reading it unguarded would draw one frame
  // of the previous query's rows over the new query's page.
  const merged = accumulated !== null && accumulated.anchor === page.tasks ? accumulated.page : page;

  function fetchMore(): void {
    // ⚠️ A REF, NOT THE `loading` STATE. Two presses in one tick both read the
    // same pre-render state value; the ref is already true for the second.
    if (inFlight.current) return;

    // `MineWire`'s point 4: "Offer 'fetch more' while `cursor` is non-null,
    // and stop the moment it comes back null." `hasMore` is read beside it
    // rather than instead of it — `truncated` is `hasMore: true` with NO
    // cursor (the display cap), and asking with a null cursor would restart
    // the reader at page 1 and append it to itself.
    if (merged.cursor === null || !merged.hasMore) return;

    const only = merged.fetchMoreOnly;
    // ⚠️ THE BASE IS CAPTURED HERE, IN THE CLOSURE — never read back out of
    // state when the response lands. It is the page AS DRAWN at the moment
    // the reader asked, so the fold is correct even if a render in between
    // has already dropped the accumulation: this value still holds every page
    // collected so far, and the anchor decides afterwards whether the result
    // is still wanted.
    const base = merged;

    inFlight.current = true;
    setLoading(true);

    router.visit(window.location.href, {
      // An empty list means this response named none — ask for the whole page,
      // which is heavier and still correct. `only: []` would mean nothing at
      // all. `redraw()`'s own rule, kept identical on purpose.
      ...(only.length > 0 ? { only } : {}),
      data: { cursor: merged.cursor },
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
      onSuccess: (response: { props: Record<string, unknown> }) => {
        const props = response.props as unknown as P;

        setAccumulated((was) => ({
          anchor: props.tasks,
          page: foldFetchedPage(base, props, only.length > 0 ? only : null),
          pages: (was?.pages ?? 0) + 1,
        }));
      },
      // Reached on EVERY path — finished, cancelled or failed. A cancelled
      // visit fires `onFinish`, never `onNetworkError` (`Request.cancel()`
      // calls `fireFinishEvents()` directly), so the control never wedges
      // disabled behind a fetch the reader interrupted.
      onFinish: () => {
        inFlight.current = false;
        setLoading(false);
      },
    });
  }

  return {
    page: merged,
    fetchMore,
    loading,
    canFetchMore: merged.cursor !== null && merged.hasMore && !loading,
    appended: accumulated !== null && accumulated.anchor === page.tasks ? accumulated.pages : 0,
    redrawToken: redrawToken.current,
  };
}
