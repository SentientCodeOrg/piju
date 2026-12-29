/**
 * The board's pure shaping — lanes to `MineBoardView`'s columns, their
 * colours, the WIP tooltip, the assigned column and the optimistic card plan —
 * lifted out of `BoardHost.tsx` so a host with no Inertia (the desktop's
 * `views/MineBoard.tsx`) draws the same board from the same rules. No
 * `@inertiajs`, no `post()`, no DOM: data in, data out.
 */

import type { MineBoardAssigned, MineBoardViewColumn } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineBoardColumnShape } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardTask } from '@piju/ui/components/app/mine/MineCard';
import type { MineCardDrop } from './cardDrag';
import { applyRowPlan, indexBetween, insertRowAt, type MineOrderableGroup, type MineRowPlan } from './mineRowOrder';
import type { MineBoardChrome, MineBoardProps, MineLane } from './props';

function byAreaOf(page: MineBoardProps): Record<string, MineLane> {
  return Array.isArray(page.byArea) ? {} : (page.byArea as Record<string, MineLane>);
}

function colourMapOf(page: MineBoardProps): Record<string, { name: string; colors: Record<string, string> }> {
  return Array.isArray(page.colourMap) ? {} : (page.colourMap as Record<string, { name: string; colors: Record<string, string> }>);
}
/**
 * One column, as `BoardHost` composes it from the wire — `MineBoardColumnShape`
 * itself plus `cardIds`, the one thing that shape does not carry (a column's
 * cards are resolved separately, against `rowsById`, once per render).
 *
 * ⚠️ `id: string | null` MATCHES `MineBoardColumnShape.id` EXACTLY, not this
 * batch's own earlier `number | '' | null` guess — reconciled against the
 * real type. `''` (a STRING) is still the unsectioned bucket's real id; a
 * real section's id is `String(section.id)`; `null` is a derived lane. Rule
 * 0.3's three-way split is unchanged, only how it is spelled in TypeScript.
 */
export interface MineBoardColumnData {
  /**
   * The lane's own key, mirroring `shape.hideKey`.
   *
   * ⚠️ IT IS UP HERE AS WELL AS INSIDE `shape` ON PURPOSE, and the duplication
   * is load-bearing rather than sloppy. `useMineLanes().orderLanes()` is
   * generic over `<T extends { hideKey: string }>` so that it can reorder a
   * caller's OWN shape and hand back that same shape — but TypeScript can only
   * infer `T` from a property it can see at the top level. With the key nested,
   * inference failed silently and `T` collapsed to the CONSTRAINT, so `columns`
   * came back as `{ hideKey: string }[]` and every later read of `shape` or
   * `cardIds` was a type error. That is eight of the errors `tsc` reported
   * after the fix round, all from this one missing field — and `npm run
   * test:web` was green throughout, because vitest transpiles with esbuild and
   * never typechecks.
   */
  hideKey: string;
  shape: MineBoardColumnShape;
  /** Whether this is a real section column (drop target) — the unsectioned bucket counts. Derived lanes and the assigned arm do not reach this type at all. */
  cardIds: number[];
}

/**
 * The board's own columns, in the order `MineBoardView` draws them —
 * contract §4.2, stated once and tested independently of any component.
 *
 * ⚠️ ONE RULE, FOR BOTH ARMS — L2's simplify, stage 3's fix round.
 * `laneOrder` used to mean two different things: the complete order under a
 * derived grouping, and an ARBITRARY SUBSET under section grouping (`MineArea
 * ::fromSections()` only emitted a lane for a section that HAS a card, so a
 * board with three empty sections answered a `laneOrder` of length zero
 * while `board.blade.php:150-166` drew four columns regardless) — so this
 * function used to branch on the grouping to decide where the order came
 * from: `sections`' own array order for section grouping, `laneOrder`
 * for everything else, TWO PLACES for the two arms to drift apart. `MineWire
 * ::laneOrder()` (`props.ts`'s own docblock on `MineBoardProps.laneOrder`)
 * is now fixed to be complete and authoritative for BOTH — `''` then every
 * `sections` row in order under section grouping, `array_keys($lanes)`
 * (as strings) otherwise — so this function has exactly one job now:
 * iterate `laneOrder`, resolve each key against `byArea` for its cards, and
 * (under section grouping only) against `sections` for its name/description/
 * colour/WIP limit. A key with no `byArea` entry is an EMPTY lane, not a
 * missing one — the real and ordinary state Blade draws with `?? []`.
 *
 * ⚠️ `Object.keys(byArea)` IS STILL NEVER READ — that is what `laneOrder`
 * exists to replace. JavaScript enumerates integer-like own keys first, in
 * ascending numeric order: a board grouped by a CHECKBOX field keys its two
 * buckets `'1'`/`'0'` and the server deliberately puts `'1'` (checked) first
 * ("Checked first: 'is it done' is what a checkbox column is read for" —
 * `TaskGrouping.php:769-781`); `Object.keys(byArea)` would hand that back as
 * `['0','1']`, the chosen order, reversed. This file's own `__tests__` keep
 * the test that would have caught that defect.
 *
 * ⚠️ THE COLUMN'S COLOUR IS A SECOND, FIELD-SCOPED MAP, NEVER `byArea`'s OWN
 * LANE KEY — L17, found while simplifying this function and fixed alongside
 * it (not in either findings list, but this file has no other owner this
 * round). The earlier draft looked a lane's own `key` (its ANSWER value —
 * `"urgent"`, `"1"`, a person's name) up in `colourMap` TWICE, as if it were
 * also a field id — `colourMap[lane.key]?.colors[lane.key]` — which is
 * `undefined` unless a board happens to have a field whose id is spelled
 * the same as one of its own answers. `board.blade.php:112-117,128,256-257`
 * settles it: the column's own colour comes from `$groupColors =
 * $groupedField->choiceColors()`, ONE FIELD's own answer-to-colour map,
 * resolved by `TaskGrouping::fieldIdOf($grouping->key)` (a `'field.N'` key's
 * own `N`) — a completely different question from `$cardChoiceColors`
 * (`page.colourMap`, keyed by field id, for every CARD's coloured chips).
 * `groupedFieldColourMapOf()` below is the client-side twin of that
 * resolution: derive the field id FROM THE GROUPING KEY, then look the
 * lane's own key up in THAT one field's own `colors` map — never the lane's
 * key against itself.
 *
 * ⚠️ NOT THE FINAL RENDER ORDER — `BoardHost` still has to run this through
 * `useMineLanes().orderLanes()` before drawing, the same two-step
 * `ListHost.tsx` already does for `useMineSections().orderGroups()`.
 */
export function buildMineBoardColumns(page: MineBoardProps, chrome: MineBoardChrome, translate: (key: string) => string): MineBoardColumnData[] {
  const byArea = byAreaOf(page);
  const isSectionGroupingHere = page.grouping.key === 'section';
  const sectionsById = new Map(page.sections.map((section) => [String(section.id), section]));
  const groupColors = isSectionGroupingHere ? null : groupedFieldColourMapOf(page);

  return page.laneOrder.map((key) => {
    const lane = byArea[key];
    const cardIds = lane?.ids ?? [];

    if (isSectionGroupingHere) {
      if (key === '') {
        return { hideKey: '', shape: { id: '', name: chrome.unsectioned, hideKey: '', isDone: false }, cardIds };
      }

      // `laneOrder` IS `sections`, id for id, under section grouping
      // (`props.ts`'s own docblock) — an absent entry here would mean the
      // two disagreed, which cannot happen from a correct response; read
      // defensively rather than thrown on all the same, matching this
      // file's own `dictGet()`-adjacent tolerance for a response that
      // named a row this page does not carry.
      const section = sectionsById.get(key);

      return {
        hideKey: key,
        shape: {
          id: key,
          name: section?.name ?? key,
          description: section?.description ?? null,
          color: section?.color ?? null,
          hideKey: key,
          isDone: section?.isDone === true,
          wipLimit: section?.wipLimit ?? null,
        },
        cardIds,
      };
    }

    const name = lane?.name ?? (lane?.nameKey !== undefined && lane?.nameKey !== null ? translate(lane.nameKey) : '');
    // See this function's own top docblock (L17): the unanswered bucket
    // (`nameKey` set) is never coloured, matching Blade's identical
    // `($bucket['nameKey'] ?? null) === null` gate.
    const color = lane?.nameKey === null && lane?.key !== undefined ? (groupColors?.[lane.key] ?? null) : null;

    return {
      hideKey: key,
      shape: { id: null, name, hideKey: key, isDone: false, color },
      cardIds,
    };
  });
}

/**
 * `TaskSort::FIELD_PREFIX`/`fieldIdOf()` ported — a `'field.N'` grouping
 * key's own `N`, or `null` for any other key (including `''`/`'section'`).
 * `TaskGrouping::fieldIdOf()` delegates to the identical function server
 * -side; this is that function's own rule, restated, since `TaskSort`/
 * `TaskGrouping` are PHP classes with nothing to import here.
 */
function fieldIdOfGrouping(groupingKey: string): number | null {
  const FIELD_PREFIX = 'field.';

  if (!groupingKey.startsWith(FIELD_PREFIX)) return null;

  const raw = groupingKey.slice(FIELD_PREFIX.length);

  return /^[0-9]+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

/**
 * The GROUPED field's own answer-to-colour map — `$groupColors` in
 * `board.blade.php:112-117`, resolved the same way: the grouping key names a
 * field id (`fieldIdOfGrouping()` above), and `page.colourMap` (field-id
 * keyed everywhere else on this wire) already holds that field's own
 * `colors` map as one entry. `null` whenever the board is not grouped by a
 * field at all, or by a field this response's `colourMap` carries no entry
 * for (a board with cards from more than one space, none of them coloured
 * on the reader's own picker board).
 */
function groupedFieldColourMapOf(page: MineBoardProps): Record<string, string> | null {
  const fieldId = fieldIdOfGrouping(page.grouping.key);

  if (fieldId === null) return null;

  const colourMap = colourMapOf(page);

  return colourMap[String(fieldId)]?.colors ?? null;
}

// ─────────────────────────────────────────────────────────────────────────
// The optimistic card-plan arithmetic — pure, and independently testable
// from any rendering concern. See this file's own top docblock on why it
// exists at all.
// ─────────────────────────────────────────────────────────────────────────

function sectionGroupsOf(columns: readonly MineBoardColumnData[]): MineOrderableGroup[] {
  return columns.map((column) => ({ key: column.shape.hideKey, rows: column.cardIds.map((id) => ({ id })) }));
}

function idsOf(group: MineOrderableGroup): string[] {
  return group.rows.map((row) => String(row.id));
}

/**
 * `cardPlan` after one card lands — `insertRowAt`/`indexBetween` from
 * `mineRowOrder.ts`, applied to whichever lane the card is CURRENTLY read as
 * belonging to (the wire's own `byArea`, with any earlier pending plan
 * already folded in).
 *
 * ⚠️ THE PLAN IS CUMULATIVE. It used to write only the two lanes THIS drop
 * touches, on the reading that "a lane this function leaves unmentioned is a
 * lane this move never touched" — which is true of the move and false of the
 * PLAN: an unmentioned lane reverts to the wire's own order, taking every
 * earlier drop with it. See the note inside on what that cost a reader.
 *
 * Exported for its own tests; also the whole body of `BoardHost`'s
 * `onCardMoved` handler.
 */
export function applyMineCardDrop(baseColumns: readonly MineBoardColumnData[], plan: MineRowPlan | null, drop: MineCardDrop): MineRowPlan | null {
  const groups = applyRowPlan(sectionGroupsOf(baseColumns), plan);
  const movedId = String(drop.taskId);
  const destGroup = groups.find((group) => group.key === drop.sectionId);

  if (destGroup === undefined) {
    // The destination lane no longer exists — a redraw raced ahead of the
    // drop and brought a genuinely different board. Nothing safe to plan.
    return plan;
  }

  const next: Record<string, readonly string[]> = {};

  // ⚠️ EVERY LANE THE PLAN ALREADY HELD IS CARRIED FORWARD, NOT ONLY THE TWO
  // THIS DROP TOUCHES. `applyRowPlan()`'s reconciliation is a SET check across
  // the plan's own lanes — `mineRowOrder.ts:680-684`: the union of the ids the
  // plan names must be exactly the union of the ids those lanes hold in
  // `groups`, or the whole plan is discarded. A lane an EARLIER drop emptied
  // is still different from the wire's own order, so leaving it out of this
  // plan does not mean "untouched", it means "back to the wire" — and the card
  // that left it is then named by the new plan while still sitting in that
  // lane on the base, so `wanted` outgrows `known` and the reader's last two
  // moves BOTH vanish.
  //
  // Measured on `/spaces/{space}?view=board`: drag a card out of Doing into
  // the unsectioned bucket, then back into To do, and the board snapped to the
  // order it had been drawn with — with the server holding the card in To do.
  // The drag AFTER that then named a neighbour off that stale picture and the
  // server refused it with `drop_neighbour_not_here` ("That card is not on
  // this list any more"), which is the shape this whole overlay exists to
  // avoid. `groups` is the wire with the pending plan already folded in, so
  // reading each held lane back off it keeps the plan cumulative.
  for (const group of groups) {
    if (plan !== null && Object.prototype.hasOwnProperty.call(plan, group.key)) {
      next[group.key] = idsOf(group);
    }
  }

  for (const group of groups) {
    if (group.key === drop.sectionId) continue;

    const without = idsOf(group).filter((id) => id !== movedId);

    if (without.length !== group.rows.length) {
      // This WAS the card's lane — record its departure.
      next[group.key] = without;
    }
  }

  const destWithout = idsOf(destGroup).filter((id) => id !== movedId);
  const index = indexBetween(destWithout, drop.afterId, drop.beforeId) ?? destWithout.length;

  next[drop.sectionId] = insertRowAt(destWithout, movedId, index);

  return next;
}

/** `cardPlan` applied to `buildMineBoardColumns()`'s own section columns — the effective, on-screen lane membership. */
export function applyMineCardPlan(columns: readonly MineBoardColumnData[], plan: MineRowPlan | null): MineBoardColumnData[] {
  if (plan === null) return columns.slice();

  const groups = applyRowPlan(sectionGroupsOf(columns), plan);
  const byKey = new Map(groups.map((group) => [group.key, group.rows.map((row) => row.id)]));

  return columns.map((column) => ({ ...column, cardIds: byKey.get(column.shape.hideKey) ?? column.cardIds }));
}

/** What the WIP tooltip says — `wip_over`/`wip_within`, each told the count and the limit. */
export interface MineWipWords {
  over(count: number, limit: number): string;
  within(count: number, limit: number): string;
}

/** `wip-count.blade.php`'s title: none without a limit, else over or within it. */
export function mineWipTooltip(limit: number | null | undefined, count: number, words: MineWipWords): string | null {
  if (limit === undefined || limit === null) return null;

  return count > limit ? words.over(count, limit) : words.within(count, limit);
}

/**
 * `MineBoardView`'s columns — each lane's cards resolved (`card` answers
 * `undefined` for one the host does not draw, a deleted card say), whether
 * the reader has put it away, and its WIP tooltip over the cards drawn.
 */
export function mineBoardViewColumns(
  columns: readonly MineBoardColumnData[],
  input: { card(id: number): MineCardTask | undefined; isHidden(hideKey: string): boolean; canHideAnother: boolean; wip: MineWipWords }
): MineBoardViewColumn[] {
  return columns.map((column) => {
    const tasks = column.cardIds.map(input.card).filter((task): task is MineCardTask => task !== undefined);

    return {
      column: column.shape,
      tasks,
      putAway: input.isHidden(column.shape.hideKey),
      hideDisabled: !input.canHideAnother,
      wipTooltip: mineWipTooltip(column.shape.wipLimit, tasks.length, input.wip),
    };
  });
}

/** The last, dashed column of work assigned to the reader on other people's boards — section grouping only (`board.blade.php:632-637`). */
export function mineBoardAssigned(isSectionGrouping: boolean, label: string, tasks: MineCardTask[]): MineBoardAssigned | null {
  return isSectionGrouping ? { label, tasks } : null;
}

/**
 * The board's section ids with a new one beside the anchor — the reorder an
 * "Add section above/below" sends after its create — or null when the anchor
 * is not among them (the create then simply appends). `list-sections.js:96-101`'s
 * own `orderOf()`: the unsectioned bucket's `''` (or any id that is not a real
 * section) drops out rather than becoming `NaN`. Negative ids pass: the
 * desktop names a section it has not synced yet by one.
 */
export function sectionIdsWith(ordered: readonly string[], anchorId: string, before: boolean, newId: number): number[] | null {
  const ids = ordered.map(Number).filter((id) => Number.isFinite(id) && id !== 0);
  const at = ids.indexOf(Number(anchorId));

  if (at === -1) return null;

  ids.splice(before ? at : at + 1, 0, newId);

  return ids;
}
