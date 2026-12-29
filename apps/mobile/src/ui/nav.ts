/**
 * The bar's own logic — pure, no React or react-navigation. Shell (P2) and
 * the edit page (M, `TabBarScreen`) both read this rather than re-deriving
 * it, so "what is in the bar" has one answer.
 *
 * D5/D16/D17 (`dev-docs/2026-09-23-mobile-native-navigation.md`).
 */

import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { focusLabels } from '@piju/ui/focus-labels';
import { strings } from './strings';
import type { IconName } from './icons';

/** A new icon: no existing key fits "Settings" (a gear). Add `settings: Gear`
 *  (Phosphor) to `icons.tsx`'s `IconName`/`ICONS` before this ships a tab bar
 *  that can show it — `nav.ts` only names it. */
export type DestIcon = IconName | 'settings';

/** The bar's slots, in D16's order. `more` is not one of these: it is the
 *  fixed trailing slot every bar has, handled separately (see `barBadge`,
 *  `hiddenDests`) rather than living in `Bar.slots`. */
// ⚠️ NO `sync` HERE. It is reachable only from Settings' bottom link and the
// Inbox's refusal notice (owner) — never a tab, never a pickable More entry —
// so it is not in this catalogue at all. `push:sync` (Shell.tsx) is wired by
// hand instead of through `CATALOGUE`/`hiddenDests`.
export type Dest = 'home' | 'mine' | 'inbox' | 'search' | 'boards' | 'focus' | 'settings' | 'notes' | 'habits' | 'stats' | 'calendar' | 'plan';

const DESTS: readonly Dest[] = ['home', 'mine', 'inbox', 'search', 'boards', 'focus', 'settings', 'notes', 'habits', 'stats', 'calendar', 'plan'];

/** D16: the bar always holds at least 3 slots with More included — Home plus
 *  one more destination, then More. `remove` refuses below this (the only
 *  edit op that can shrink the bar), so no edit-page action can store a
 *  shorter one. Stored garbage under this floor is `normaliseBar`'s own,
 *  separate tolerance — see its `slots.length === 0` fallback. */
export const MIN_SLOTS = 2;

export interface DestEntry {
  icon: DestIcon;
  /** Reuses Shell's existing English strings for the four legacy tabs and
   *  `boards`/`sync`, and the generated, locale-aware copy (D16) for the rest
   *  — never a second copy of either. */
  label(locale: string): string;
  description(locale: string): string;
}

export const CATALOGUE: Record<Dest, DestEntry> = {
  home: { icon: 'home', label: () => strings.home, description: (l) => tabBarLabels(l).descHome },
  mine: { icon: 'mine', label: () => strings.myTasks, description: (l) => tabBarLabels(l).descMine },
  inbox: { icon: 'inbox', label: () => strings.inbox, description: (l) => tabBarLabels(l).descInbox },
  search: { icon: 'search', label: () => strings.search, description: (l) => tabBarLabels(l).descSearch },
  boards: { icon: 'board', label: () => strings.boards, description: (l) => tabBarLabels(l).descBoards },
  focus: { icon: 'focus', label: (l) => focusLabels(l).focus, description: (l) => tabBarLabels(l).descFocus },
  settings: { icon: 'settings', label: (l) => tabBarLabels(l).settings, description: (l) => tabBarLabels(l).descSettings },
  // Opt-in (D21+): every visible board's notes, spanning every workspace —
  // hidden from `DEFAULT_BAR` on purpose, reachable from More until a reader
  // adds it themselves.
  notes: { icon: 'notes', label: () => strings.notes, description: (l) => tabBarLabels(l).descNotes },
  // Opt-in, `notes`' rule (mobile web-parity C): habits offline, stats online.
  habits: { icon: 'habits', label: (l) => tabBarLabels(l).habits, description: (l) => tabBarLabels(l).descHabits },
  stats: { icon: 'stats', label: (l) => tabBarLabels(l).stats, description: (l) => tabBarLabels(l).descStats },
  // Launchers, `focus`' shape (P3 of the mobile UX pass): neither is a route of its own.
  calendar: { icon: 'when', label: (l) => tabBarLabels(l).calendar, description: (l) => tabBarLabels(l).descCalendar },
  plan: { icon: 'day', label: (l) => tabBarLabels(l).plan, description: (l) => tabBarLabels(l).descPlan },
};

export interface Bar {
  /** Excludes `more` — see `Dest`'s comment. */
  slots: Dest[];
  max: 3 | 4 | 5;
}

/** Today's bar: home, mine, spaces, search, then More (settings sits behind
 *  it, reachable from the popover — Q5). Inbox is a bell on Home, and stays in
 *  the catalogue: pin it, or find it in More. A bar the reader already stored
 *  is left as it is. */
export const DEFAULT_BAR: Bar = { slots: ['home', 'mine', 'boards', 'search'], max: 5 };

function isDest(v: unknown): v is Dest {
  return typeof v === 'string' && (DESTS as readonly string[]).includes(v);
}

function clampMax(v: unknown): 3 | 4 | 5 {
  const n = typeof v === 'number' ? Math.round(v) : Number.NaN;

  return n <= 3 ? 3 : n >= 5 ? 5 : n === 4 ? 4 : DEFAULT_BAR.max;
}

/** Tolerant of any JSON: drops unknown/duplicate entries, forces `home`
 *  first, clamps `max` to 3..5, trims slots to `max - 1` (More takes the
 *  last slot), and falls back to `DEFAULT_BAR` on garbage. Every edit
 *  operation below routes its result back through this, so `Bar`'s
 *  invariants only live in one place. */
export function normaliseBar(raw: unknown): Bar {
  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_BAR;
  }

  const r = raw as { slots?: unknown; max?: unknown };
  const max = clampMax(r.max);

  if (!Array.isArray(r.slots)) {
    return DEFAULT_BAR;
  }

  const seen = new Set<Dest>();
  const rest: Dest[] = [];

  for (const v of r.slots) {
    if (isDest(v) && v !== 'home' && !seen.has(v)) {
      seen.add(v);
      rest.push(v);
    }
  }

  const slots: Dest[] = (['home', ...rest] as Dest[]).slice(0, max - 1);

  // Below MIN_SLOTS (e.g. a stored 'sync' slot dropped by the catalogue
  // filter above, leaving only 'home'): top up from DEFAULT_BAR, in its
  // order, rather than shrinking the bar under D16's floor — `max` (the
  // caller's own, already clamped) is kept as-is.
  for (const d of DEFAULT_BAR.slots) {
    if (slots.length >= MIN_SLOTS) break;
    if (!slots.includes(d)) slots.push(d);
  }

  return slots.length === 0 ? DEFAULT_BAR : { slots, max };
}

/** The catalogue minus what is in the bar — what the More popover and the
 *  edit page's Hidden section list. */
export function hiddenDests(bar: Bar): Dest[] {
  return DESTS.filter((d) => !bar.slots.includes(d));
}

/** `focus` is always the immersive root route (Q8) — never a tab, even when
 *  it sits in the bar as a launcher; `calendar` and `plan` are launchers too
 *  (they open a screen that lives elsewhere). A bar slot opens as a tab;
 *  anything else pushes onto Home's stack. */
export function openTarget(dest: Dest, bar: Bar): 'tab' | 'push' | 'focus' | 'launch' {
  if (dest === 'focus') {
    return 'focus';
  }

  if (dest === 'calendar' || dest === 'plan') {
    return 'launch';
  }

  return bar.slots.includes(dest) ? 'tab' : 'push';
}

/** Where the Inbox's dot is drawn (D17): on the Inbox tab when a reader put
 *  it in the bar. Otherwise Home's bell carries the count, and More stays
 *  unlit — Inbox is not one of its tiles. */
export function barBadge(bar: Bar, inboxNeedsYou: boolean): 'inbox' | null {
  return inboxNeedsYou && bar.slots.includes('inbox') ? 'inbox' : null;
}

export function move(bar: Bar, from: number, to: number): Bar {
  const slots = bar.slots.slice();
  const [item] = slots.splice(from, 1);

  if (item === undefined) {
    return normaliseBar(bar);
  }

  slots.splice(to, 0, item);

  return normaliseBar({ ...bar, slots });
}

/** `home` is refused: it is always pinned first. So is any removal that would
 *  take the bar under `MIN_SLOTS` (D16) — the last one standing next to Home
 *  cannot go either. */
export function remove(bar: Bar, dest: Dest): Bar {
  if (bar.slots.length <= MIN_SLOTS) {
    return bar;
  }

  return normaliseBar({ ...bar, slots: bar.slots.filter((d) => d !== dest) });
}

/** Refused when the bar is already at `max - 1` slots (More still takes the
 *  last one) or `dest` is already in it. Both refusals fall out of
 *  `normaliseBar` itself: a duplicate is deduped back to its earlier
 *  position, and an addition past `max - 1` is the trailing element the
 *  trim drops — so `add` does no refusal bookkeeping of its own. */
export function add(bar: Bar, dest: Dest): Bar {
  return normaliseBar({ ...bar, slots: [...bar.slots, dest] });
}

/** Lowering the maximum moves the trailing slots to Hidden — `normaliseBar`
 *  does that trim. */
export function setMax(bar: Bar, max: 3 | 4 | 5): Bar {
  return normaliseBar({ ...bar, max });
}

/** The mark's name. Shared with generic timestamp marks in the `marks`
 *  table (`store.ts`'s `readMark`/`writeMark`) — written only from here
 *  (Risk 5). Kept device-local by design (Q4): never synced to the wire. */
const TAB_BAR_MARK = 'tab_bar';

export async function readBar(db: Db): Promise<Bar> {
  // `readMark` returns the `marks.at` column, a plain text column that
  // every other mark stores a timestamp in — this one stores a JSON string.
  const raw = await readMark(db, TAB_BAR_MARK);

  if (raw === null) {
    return DEFAULT_BAR;
  }

  let bar: Bar;
  try {
    bar = normaliseBar(JSON.parse(raw));
  } catch {
    return DEFAULT_BAR;
  }

  // Once per device: the bell on Home took over Inbox's slot, so a bar stored
  // before it that still carries Inbox gets Spaces there (or just loses it
  // when Spaces is already in). `writeBar` sets the mark, so a bar the reader
  // saves afterwards is theirs — Inbox can come back.
  if ((await readMark(db, INBOX_TO_BELL_MARK)) === null) {
    await writeMark(db, INBOX_TO_BELL_MARK, '1');
    const i = bar.slots.indexOf('inbox');
    if (i >= 0) {
      const slots = bar.slots.includes('boards')
        ? bar.slots.filter((d) => d !== 'inbox')
        : bar.slots.map((d) => (d === 'inbox' ? 'boards' : d));
      bar = normaliseBar({ ...bar, slots });
      await writeMark(db, TAB_BAR_MARK, JSON.stringify(bar));
    }
  }
  return bar;
}

const INBOX_TO_BELL_MARK = 'tab_bar_inbox_to_bell';

export async function writeBar(db: Db, bar: Bar): Promise<void> {
  // Same `marks.at` column, storing JSON rather than a timestamp — see `readBar`.
  await writeMark(db, TAB_BAR_MARK, JSON.stringify(normaliseBar(bar)));
  await writeMark(db, INBOX_TO_BELL_MARK, '1');
}

/**
 * D9: My tasks' section groups, collapsed per device — the web's own
 * `localStorage` (`useMineSections.ts:86-122`), restated as a SQLite mark so
 * it survives a relaunch the way every other device-local preference here
 * does. Keyed by the group's own `key` (`section:<tenant>:<id>` /
 * `nosection:<tenant>` / `assigned`), never synced to the wire — same
 * `marks.at` column as {@link TAB_BAR_MARK}, storing a JSON array of keys
 * rather than a timestamp.
 */
const MINE_SECTION_COLLAPSE_MARK = 'mine_section_collapse';

export async function readCollapsedSections(db: Db): Promise<ReadonlySet<string>> {
  const raw = await readMark(db, MINE_SECTION_COLLAPSE_MARK);

  if (raw === null) {
    return new Set();
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    return new Set(Array.isArray(parsed) ? parsed.filter((one): one is string => typeof one === 'string') : []);
  } catch {
    return new Set();
  }
}

export async function writeCollapsedSections(db: Db, keys: ReadonlySet<string>): Promise<void> {
  await writeMark(db, MINE_SECTION_COLLAPSE_MARK, JSON.stringify([...keys]));
}

/** R5: "Hide all empty sections", per device and per board (`tenant:space`) — web's `app.hideEmpty.<space>`. */
export async function readHideEmpty(db: Db, board: string): Promise<boolean> {
  return (await readMark(db, `hide_empty:${board}`)) === '1';
}

export async function writeHideEmpty(db: Db, board: string, on: boolean): Promise<void> {
  await writeMark(db, `hide_empty:${board}`, on ? '1' : '0');
}

/**
 * O14: the workspace lens — one workspace the Home, My tasks, Spaces, Notes,
 * Plan and Focus screens are narrowed to, or every one (`null`). Device-local
 * and never synced, the same `marks.at` column as {@link TAB_BAR_MARK},
 * storing the tenant id (or nothing) rather than a timestamp. It never
 * changes where a NEW task lands.
 */
const WORKSPACE_LENS_MARK = 'workspace_lens';

export async function readLens(db: Db): Promise<number | null> {
  const id = Number(await readMark(db, WORKSPACE_LENS_MARK));

  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function writeLens(db: Db, tenantId: number | null): Promise<void> {
  await writeMark(db, WORKSPACE_LENS_MARK, tenantId === null ? '' : String(tenantId));
}

/**
 * The Display sheet's own choice — layout, "show completed", grouping,
 * sorting and every filter's value — one mark per screen (`mine`/`board`),
 * the same device-local, never-synced mark `TAB_BAR_MARK`/
 * `MINE_SECTION_COLLAPSE_MARK` already use. Keyed by screen rather than one
 * mark for both, because My tasks and a board do not share a shape (a board
 * has no grouping; My tasks has no per-board filters).
 */
const displayMark = (screen: string): string => `display_${screen}`;

export async function readDisplay(db: Db, screen: string): Promise<Record<string, unknown> | null> {
  const raw = await readMark(db, displayMark(screen));

  if (raw === null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function writeDisplay(db: Db, screen: string, state: Record<string, unknown>): Promise<void> {
  await writeMark(db, displayMark(screen), JSON.stringify(state));
}
