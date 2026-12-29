/**
 * How the reader arranged the sidebar's movable rows, and the one rule that
 * turns that arrangement into what the rail draws.
 *
 * ⚠️ `arrangeRail()` IS THE TWIN OF PHP's `App\Services\RailLayout::arrange()`.
 * Both are held to `tests/fixtures/rail-layout-cases.json`, read by
 * `RailLayoutFixtureTest` and by `__tests__/railLayout.test.ts`: change the rule
 * on one side and the other side's test is what fails.
 *
 * ⚠️ KEYS ARE THE WEB'S NAMES (`spaces`, never the desktop's `boards`) — they
 * are what the server stores and what another device reads. The desktop maps
 * its own row keys at the edge.
 *
 * The device keeps the layout the way `view/suggest.ts` keeps the suggestions
 * switch: a local mark, learned from a profile READ unless the reader's own
 * change is still queued.
 */

import type { Db } from '../store/db';
import { queuedProfilePreferences } from '../store/queue';
import { readMark, writeMark } from '../store/store';

/** `{order, more}` as the server stores it: the movable rows in order, and which sit in More. */
export interface RailLayout {
  order: string[];
  more: string[];
}

/** The rows drawn flat, and the rows inside the More group — both in drawing order. */
export interface RailArrangement {
  top: string[];
  more: string[];
}

/** Where a row the reader has not placed yet goes (and the default More, when there are two). */
export const RAIL_DEFAULT_MORE = ['focus', 'habits', 'trash'];

/** `preferences.rail_layout` as this device last learned it; absent or empty is the default. */
export const RAIL_LAYOUT_MARK = 'rail_layout';

/**
 * `present` is the movable keys this reader has, in table order. `saved` is
 * null for the default.
 */
export function arrangeRail(saved: RailLayout | null, present: readonly string[]): RailArrangement {
  if (saved === null) {
    const more = present.filter((key) => RAIL_DEFAULT_MORE.includes(key));
    // A single row stays flat: a group of one is a click for nothing.
    const kept = more.length < 2 ? [] : more;

    return { top: present.filter((key) => !kept.includes(key)), more: kept };
  }

  const order = [...new Set([...saved.order.filter((key) => present.includes(key)), ...present.filter((key) => !saved.order.includes(key))])];
  // A key the layout never placed takes its default place.
  const inMore = (key: string) => (saved.order.includes(key) ? saved.more.includes(key) : RAIL_DEFAULT_MORE.includes(key));

  return { top: order.filter((key) => !inMore(key)), more: order.filter(inMore) };
}

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string');

/** A layout, or null when `raw` is not the `{order, more}` shape. */
function layoutOf(raw: unknown): RailLayout | null {
  const one = raw as { order?: unknown; more?: unknown } | null;

  return one !== null && typeof one === 'object' && strings(one.order) && strings(one.more) ? { order: one.order, more: one.more } : null;
}

/** The reader's layout as this device last learned it; null is the default. */
export async function railLayoutOf(db: Db): Promise<RailLayout | null> {
  const stored = await readMark(db, RAIL_LAYOUT_MARK);

  if (!stored) {
    return null;
  }

  try {
    return layoutOf(JSON.parse(stored));
  } catch {
    return null;
  }
}

const learned = new Set<(db: Db) => void>();

/**
 * Hear a profile READ change the layout this device knew, so a screen that
 * read it on its last revision draws the new one now: the learn lands after
 * the pull that bumped that revision, and nothing else would redraw it.
 */
export function onRailLayoutLearned(listener: (db: Db) => void): () => void {
  learned.add(listener);
  return () => { learned.delete(listener); };
}

/** Null forgets it, so the default answers again. */
export function rememberRailLayout(db: Db, layout: RailLayout | null): Promise<void> {
  return writeMark(db, RAIL_LAYOUT_MARK, layout === null ? '' : JSON.stringify(layout));
}

/**
 * A profile READ's `rail_layout`, learned unless the reader's own change is
 * still queued: the server has not heard it yet, so its answer is the old one.
 * Null is an answer (the server holds none); anything that is not a layout is
 * not, and leaves what the device knows alone.
 */
export async function learnRailLayout(db: Db, raw: unknown): Promise<void> {
  const layout = raw === null ? null : layoutOf(raw);

  if (raw !== null && layout === null) {
    return;
  }

  const queued = await queuedProfilePreferences(db);

  if (!queued || !('rail_layout' in queued)) {
    const before = (await readMark(db, RAIL_LAYOUT_MARK)) ?? '';

    await rememberRailLayout(db, layout);

    if (((await readMark(db, RAIL_LAYOUT_MARK)) ?? '') !== before) {
      learned.forEach((listener) => listener(db));
    }
  }
}
