/**
 * What the quick-add box is drawn from — the vocabulary it parses against,
 * what it finds, and what it posts. Types only, no component and no logic.
 *
 * ⚠️ THIS WAS A COPY, NOT A MOVE, OF `resources/js/web/quickAdd/box.ts`'s OWN
 * INTERFACES (its lines 81-247) — FOR EXACTLY ONE COMMIT. `box.ts` stayed
 * untouched while it lived: four suites under `tests/js/`
 * (`tasks-quick-add-calendar.test.mjs`, `tasks-quick-add-payload.test.mjs`,
 * `tasks-menu.test.mjs`, `tasks-created-live.test.mjs`) read it with
 * `readFileSync` and evaluated it through `new Function` — a harness that
 * blanks a value `import` the same width it blanks a type, so had `box.ts`
 * imported from here instead of declaring these shapes itself, the first
 * call into an imported member would have been a `ReferenceError` nothing
 * surfaced until a test finally drove it. The duplication was deliberate and
 * lived for exactly one commit — round 4b-ii (2026-09-18) is the later
 * commit that deleted `box.ts` entirely, and this file (with its sibling
 * `quickAddCalc.ts`) is what survived it.
 *
 * ⚠️ TYPES ONLY, AND THAT IS WHY THEY WERE ALLOWED TO BE TIER A. The DOM half
 * — the caret, the menu, the pickers, the fetches — stayed in `box.ts` until
 * round 4b-ii deleted it, and lives in the Tier B container
 * `web/chrome/quickAddStore.ts` now. What IS portable is the shape of
 * a board, a label, a person, a parse and a payload; a native composer would
 * be handed the same shapes.
 *
 * ⚠️ `LinkTitle`, `QuickAddWindow` AND `QuickAddApi` DID NOT COME ACROSS.
 * `LinkTitle`'s own methods take `HTMLInputElement` and `ClipboardEvent`;
 * `QuickAddWindow` and `QuickAddApi` described what `box.ts` published onto
 * `window` and extended `../seams`'s `TasksQuickAdd` — all three were Tier B
 * by what they named, not by what they did, and no function in
 * `quickAddCalc.ts` needs them. `web/chrome/quickAddStore.ts` declares its
 * own `QuickAddSeam` now, extending `TasksQuickAdd` the same way, in place of
 * `box.ts`'s `QuickAddApi`.
 */

/**
 * A space this reader may file into — one row of `state.boards`.
 *
 * `id` is PERSONAL (or `personal:<tenant id>` off an older answer) for "My
 * tasks" and a number for everything else, which is why every comparison here
 * is `String(a) === String(b)`.
 */
export interface Board {
  id: number | string;
  name: string;
  /** Null for a personal space that does not exist yet. */
  spaceId: number | null;
  /** Named by the server only for a reader in more than one workspace. */
  workspace: string;
  tenantId: number | null;
}

/** A column of the destination, as `/{space}/quick-add` sends it. */
export interface Section {
  id: number | string;
  name: string;
  is_done?: boolean;
}

/** A label of the destination, as `/{space}/quick-add` sends it. */
export interface Label {
  id: number | string;
  name: string;
  /** A six-digit hex, re-checked before it left the server. */
  color?: string | null;
}

/** Somebody who may be assigned on the destination. */
export interface Person {
  id: number | string;
  name: string;
  /** What `@` writes, and not necessarily a piece of the name. */
  username?: string;
}

/** What one space offers, as vocabularyFor() hands it to the parser. */
export interface Vocabulary {
  boards: Board[];
  sections: Section[];
  labels: Label[];
  admins: Person[];
}

/**
 * One thing the parser found, and where it found it.
 *
 * `value` is whatever the vocabulary matched — a `Board`, a `Section`, a
 * `Label`, a `Person`, a priority string or a repeat rule — so it is read
 * through a narrowing at each of the four places that looks inside it.
 *
 * ⚠️ `query` IS OPTIONAL BECAUSE IT ISN'T ALWAYS THERE. A sigil token
 * carries it (`null` when nothing followed the sigil); a `repeat`, `time` or
 * `date` mark's object literal never sets the property at all —
 * `quickAdd/parse.ts`'s `parse()` builds those three by hand. `key` is
 * the opposite: every mark, of every kind, is stamped with one before it is
 * accepted.
 */
export interface Mark {
  kind: string;
  start: number;
  end: number;
  value: unknown;
  key: string;
  query?: string | null;
}

/** The sigil token the caret is in, which is what opens the menu. */
export interface Pending {
  start: number;
  end: number;
  sigil: string;
  query: string;
}

/** A repeat rule, in the shape the wire carries bar the weekday join. */
export interface Repeat {
  frequency: string;
  interval: number;
  weekdays: number[];
}

/** What quickAdd/parse.ts hands back — `parse()`'s own answer, key for key. */
export interface Parsed {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  dueDuration: number | null;
  dueTimeEnd: string | null;
  dueRangeRefused: boolean;
  priority: string | null;
  repeat: Repeat | null;
  dueDateImplied: boolean;
  assignee: Person | null;
  board: Board | null;
  section: Section | null;
  labels: Label[];
  newLabels: string[];
  /** A `remind …` token: minutes before the due moment, or a day and a clock (`Y-m-d`, `H:i`). */
  reminder?: QuickReminder | null;
  marks: Mark[];
  pending: Pending | null;
}

/** What a `remind …` token asked for — quickAdd/parse.ts's own `Reminder`. */
export type QuickReminder = { offset: number } | { date: string; time: string };

/** What this reader's new tasks start out as, as the boards read answers it. */
export interface Defaults {
  due?: string | null;
  priority?: string | null;
  duration?: number | null;
}

/** An address pasted into the box and resolved to the page's name. */
export interface Held {
  url: string;
  title: string;
  /** Whether the page's name is still being fetched, which the chip pulses for. */
  asking?: boolean;
}

/** One row of the sigil menu, and of the two panels that reuse the shape. */
export interface Option {
  kind: string;
  name: string;
  hint: string;
  item: Board | Section | Label | Person | null;
  create?: boolean;
}

/** A month the calendar is showing. `month` is 1-12, as monthGrid() takes it. */
export interface Month {
  year: number;
  month: number;
}

/** What a change of space took away. */
export interface Dropped {
  kind: string;
  name: string;
}

/** One cell of the calendar grid. */
export interface Cell {
  ymd: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/** One workspace's bucket in the destination panel. */
export interface Group<T> {
  key: string;
  name: string;
  boards: T[];
}

/** What the payload carries, key by key, and only the keys that were found. */
export interface Payload {
  title: string;
  description?: string;
  source_url?: string;
  due_date?: string;
  due_time?: string;
  duration_minutes?: number;
  priority?: string;
  repeat?: { frequency: string; interval: number; weekdays?: string };
  assigned_to?: number;
  section_id?: number;
  label_ids?: number[];
  new_labels?: string[];
  /** `PUT /items/{task}/reminders`'s body — sent after the create, never in it. */
  reminders?: Array<{ offset: number } | { at: string }>;
  client_token?: string;
}
