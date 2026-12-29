/**
 * The props the quick-add box is drawn from — the contract between its Tier A
 * views and whatever supplies them. `quickAddSpec.ts` holds the shapes the
 * PARSER and the wire deal in; this file holds the shapes the SCREEN deals in,
 * and nothing here imports anything but that and React's own node type.
 *
 * `resources/js/ui/app/search/searchSpec.ts` is the precedent and its docblock
 * is the argument. This one states only where quick add's contract differs,
 * and it differs in one large way: the box is drawn from SEVENTY-THREE words,
 * and the reason they are all props is not uniformity.
 *
 * ⚠️ THREE CHANNELS CARRY QUICK ADD'S WORDS, AND ONLY ONE OF THEM IS REACHABLE
 * FROM A BROWSER. `PijuT`/`t()` reads the `js` group of `lang/{locale}/app.php`
 * and nothing else. `QuickAddLabels` below declares **73 members**, drawn from
 * 46 `js`-group keys, 26 root-level keys and one `lang/{locale}.json` short
 * key. (An earlier draft of this docblock said "fifty-five", which was the
 * count of keys living in exactly ONE group — a different question, and not
 * the one a reader counting the interface is asking.) Of those:
 *
 *   - the `js`-group keys would survive a `t()` call;
 *   - 26 are ROOT-group keys, written by the Blade partial through `__()`:
 *     `quick_add_files_hint`, `space`, `attachment_drop_limit`,
 *     `search_pick_filter`, `clear_priority`, `no_labels`, `no_sections`,
 *     `quick_today`, `quick_tonight`, `quick_tomorrow`, `quick_in_a_week`,
 *     `due_time`, `duration`, `clear_time`, and the two spellings of the
 *     day-clear word. A `t()` for any of them renders the KEY, and no guard in
 *     this repository says so — `TasksTranslationsTest`'s js-group scan globs
 *     `resources/js/app/*.js` only, so it never opened `box.ts` either, before
 *     round 4b-ii (2026-09-18) deleted the file — and it does not open this
 *     file's own Tier A views now, for the same reason.
 *   - 1 is a Laravel JSON short-key, `__('Close')`. There is no `lang/en.json`,
 *     so English falls through to the literal while `es`/`it` answer from
 *     their own JSON files. Neither group can reach it.
 *
 * So the words arrive from the server, all of them, on one bundle — the shape
 * `App\Services\SearchChrome` already established for the search overlay. Not
 * because Tier A forbids `t()` (it does), but because two thirds of these
 * words would silently render as their own names if it did not.
 *
 * ⚠️ `quickWords` IS NOT A LABEL AND DOES NOT BELONG IN `labels`. It is the
 * `app.quick_add_words` ARRAY — twenty-eight spellings the parser matches
 * against, e.g. `tomorrow: "tomorrow|tmrw"` — and it used to reach the browser
 * as `window.TASKS_QUICK_WORDS`, stamped by a `<script>` at the foot of
 * `resources/views/app/partials/quick-add.blade.php`. **That writer died with
 * the partial** when round 4b-ii (2026-09-18) deleted it. Anything that had
 * read the global after the flip would have read `undefined`
 * and every sigil spelling would have stopped matching, with no error — the
 * reason it travels here as a prop instead, off
 * `App\Services\QuickAddChrome::quickWords()`.
 */

import type React from 'react';

import type {
  Board,
  Cell,
  Dropped,
  Group,
  Held,
  Label,
  Month,
  Option,
  Parsed,
  Person,
  Repeat,
  Section,
} from './quickAddSpec';

/**
 * Every word the box is drawn with.
 *
 * Spelt in the view's own vocabulary, not the lang file's: `filesHint`, not
 * `quick_add_files_hint`. The mapping from key to member is the server's
 * business and is asserted there, the way `SearchLabelsAgreeTest` asserts the
 * search overlay's — a Tier A file that carried the lang keys would be a view
 * holding a fact about a translation store.
 */
export interface QuickAddLabels {
  // ── the head ────────────────────────────────────────────────────────────
  /** `js.quick_add_title` — the input's accessible name. */
  title: string;
  /** `js.quick_add_title_many` — dialog / heading when a multi-line paste is open. */
  titleMany: string;
  /** `js.quick_add_remove_line` — drop one row from a multi-line paste. */
  removeLine: string;
  /** `js.quick_add_placeholder` — the example's fixed tail, after the task. */
  placeholder: string;
  /** `js.quick_add_placeholder_tasks` — piped first halves; the box picks one. */
  placeholderTasks: string;
  /** `quick_add_files_hint` — ROOT. The More menu's Attachment option's title. */
  filesHint: string;
  /** `quick_add_more_options` — the progressive-disclosure trigger. */
  moreOptions: string;
  /** `attachment` — the concise menu row for the system file picker. */
  attachment: string;
  /** `js.quick_add_clear` — the ⌫ button. */
  clear: string;
  /** `Close` — the JSON short-key, and the only word from that channel. */
  close: string;

  // ── the note ────────────────────────────────────────────────────────────
  /** `js.quick_add_note_placeholder`. */
  notePlaceholder: string;
  /** `description` — the textarea's accessible name. */
  note: string;

  // ── the foot ────────────────────────────────────────────────────────────
  /** `add_task` — the submit button's own word, beside the ⌘/Ctrl keys. */
  addTask: string;
  /** `add_tasks` — same button when a multi-line paste is waiting (`:count`). */
  addTasks: string;
  /** `js.quick_add_note_keys` — the submit button's title. */
  submitKeys: string;

  // ── the five pickers, as their pills read when nothing is chosen ────────
  /** `due`. */
  pickDate: string;
  /** `priority`. */
  pickPriority: string;
  /** `add_label_short`. */
  pickLabel: string;
  /** `section`. */
  pickSection: string;
  /** `space` — ROOT. The destination pill. */
  pickBoard: string;
  /** `assignee` — ROOT. The More menu's row that starts an `@` token. */
  pickAssignee: string;

  // ── the panels ──────────────────────────────────────────────────────────
  /** `search_pick_filter` — ROOT. The destination panel's filter field. */
  pickFilter: string;
  /** `js.board_no_match`. */
  boardNoMatch: string;
  /** `clear_priority` — ROOT. Reads "No priority", not "Clear". */
  clearPriority: string;
  /** `no_labels` — ROOT. */
  noLabels: string;
  /** `no_sections` — ROOT, and a whole sentence, not a phrase. */
  noSections: string;

  // ── the date panel's quick row ──────────────────────────────────────────
  /** `quick_today` — ROOT. */
  quickToday: string;
  /** `quick_tonight` — ROOT. */
  quickTonight: string;
  /** `quick_tomorrow` — ROOT. */
  quickTomorrow: string;
  /** `quick_in_a_week` — ROOT, and it reads "In 7 days". */
  quickInAWeek: string;

  // ── the calendar ────────────────────────────────────────────────────────
  /** `previous_month`. */
  previousMonth: string;
  /** `this_month`. */
  thisMonth: string;
  /** `next_month`. */
  nextMonth: string;

  // ── the three rows under the calendar ───────────────────────────────────
  /** `due_time` — ROOT, and it reads "Time", not "Due time". */
  dueTime: string;
  /** `duration` — ROOT. */
  duration: string;
  /** `repeat`. */
  repeat: string;

  /**
   * `clear_date` and `clear_time` — the second is ROOT-only.
   *
   * ⚠️ ONE BUTTON, TWO WORDS, SWAPPED AT RUNTIME. The Blade carried both on
   * `data-qa-word-date`/`data-qa-word-time` and swapped the text as the sentence
   * gained or lost an hour. Two members, never one with a verb.
   */
  clearDate: string;
  clearTime: string;

  // ── the drop overlay ────────────────────────────────────────────────────
  /** `attachment_drop_lead`. */
  dropLead: string;
  /**
   * `attachment_drop_limit` — ROOT, and ALREADY INTERPOLATED.
   *
   * ⚠️ The Blade passes `['mb' => config('tasks.attachment_max_mb', 25)]`, so
   * the megabyte number is a Tier B fact settled before this arrives. The view
   * never sees the number and must never try to substitute one.
   */
  dropLimit: string;

  // ── the words `box.ts` used to ask `t()` for at runtime, all `js`-group ──
  filesNone: string;
  saveFailed: string;
  undo: string;
  undone: string;
  undoFailed: string;
  openTask: string;
  vocabularyFailed: string;
  repeatUnavailable: string;
  boardsFailed: string;
  useNoteLine: string;
  noName: string;
  nameInNote: string;
  noWritableSpace: string;
  pasteSplit: string;
  uploading: string;
  uploadingCount: string;
  saved: string;
  uploadPartial: string;
  remove: string;
  createLabel: string;
  labels: string;
  sectionDone: string;
  split: string;
  splitStopped: string;
  splitDone: string;
  assigneeDropped: string;
  sectionDropped: string;
  labelDropped: string;
  /** The four repeat frequencies and "no repeat", for the repeat layer. */
  repeatDaily: string;
  repeatWeekly: string;
  repeatMonthly: string;
  repeatYearly: string;
  repeatWeekdays: string;
  repeatNone: string;
  /** The four priority ranks, for the priority panel and the sigil menu. */
  priorityUrgent: string;
  priorityHigh: string;
  priorityMedium: string;
  priorityLow: string;
  /**
   * `js.duration_unit_hour` / `js.duration_unit_minute`.
   *
   * ⚠️ `durationLabel()` TAKES THESE AS A REQUIRED ARGUMENT and Tier A cannot
   * call `t()`, so without them the date panel has no words to build "1h 30m"
   * from and falls back to a bare number. They are the two words the length
   * list is spelt with, and they belong to the bundle like every other word.
   */
  durationUnitHour: string;
  durationUnitMinute: string;

  // ── suggestions and the ✕ on a parsed token ─────────────────────────────
  /** `js.quick_add_suggestions_heading` — over the list of the reader's own finished tasks. */
  suggestionsHeading: string;
  /** `js.quick_add_keep_text` — the ✕ on a parsed token, which leaves its words in the title. */
  keepText: string;
  /** `js.quick_add_reminder_chip` — the reminder token's chip, `:when` finished by the box. */
  reminderChip: string;
}

/**
 * One of the reader's own finished tasks, offered while they type a title.
 * `labels` are NAMES: picking one writes `#name` against the destination's own
 * vocabulary, so a label the destination does not have is never created.
 */
export interface QuickSuggestion {
  title: string;
  spaceId: number;
  priority: string | null;
  labelNames: string[];
}

/**
 * The twenty-eight spellings `app.quick_add_words` carries, as the parser
 * matches them. A record rather than an interface because the parser reads it
 * by key and the set is the lang file's to grow.
 */
export type QuickWords = Record<string, string>;

/**
 * How a view draws a Font Awesome glyph.
 *
 * ⚠️ TIER A HAS NO `<i>` AND NO BUNDLED ICON FONT, so the mark is injected and
 * every icon position is a call. `SearchOverlay.tsx`, `MineInlinePicker.tsx`,
 * `MineSectionMenu.tsx` and `SchedulePicker.tsx`'s own `SchedulePickerGlyphs`
 * are all this shape already; an earlier draft of this file carried no icon
 * channel at all and THREE separate batches independently invented one, each
 * a little differently, which is the divergence a contract exists to stop.
 *
 * It is REQUIRED, not optional. An optional icon means a component that
 * silently draws a Unicode stand-in in production, and the reader's evidence
 * that anything is wrong is a tick that looks slightly off.
 */
export type QuickAddIcon = (glyph: string, look?: QuickAddIconLook) => React.ReactNode;

/**
 * ⚠️ A NATIVE GLYPH INHERITS NOTHING. On the web the `<i>` takes its colour and
 * size from the `Text` around it; a phone's SVG glyph draws what it is told, so
 * the phone's bar (lit once set) says it here. A web host may ignore it.
 */
export interface QuickAddIconLook {
  color?: string;
  size?: number;
}

/** Which of the five panels is open, or none. */
export type QuickAddPanel = 'more' | 'date' | 'priority' | 'label' | 'section' | 'board' | null;

/**
 * Which layer of the date panel is open, or none.
 *
 * ⚠️ `time` AND `length` ARE INERT UNTIL THE SENTENCE CARRIES A DATE. The rows
 * draw grey and the press returns silently — measured in a browser, not read
 * off the markup. A view that lets them open on an undated sentence is not
 * drawing the Blade's behaviour.
 */
export type QuickAddWhen = 'time' | 'length' | 'repeat' | null;

/** One attachment held in the box, before the task it belongs to exists. */
export interface HeldFile {
  /** Stable for the life of the draft, so a row can be removed by identity. */
  key: string;
  name: string;
  /** Bytes, as the browser reports them. */
  size: number;
}

/**
 * What the status line is saying, if anything.
 *
 * ⚠️ `tone` IS NOT A COLOUR. The Blade's `.tasks-qa-status` takes `is-asking`
 * and `is-done` and nothing else; a view that reads this as a palette will
 * invent a third state the stylesheet has no rule for.
 */
export interface QuickAddStatus {
  text: string;
  /**
   * ⚠️ THE BARE STATE IS A REFUSAL, AND IT IS THE ONE WITH NO CLASS.
   * `.tasks-qa-status` takes `is-quiet` and `is-done` and nothing else
   * (`app-quick-add.css:775`, `:780` — that file was deleted in round 6,
   * 2026-09-18, so both line numbers are history); `tell(message)` with no
   * `quiet` flag removes both and leaves the line in its own colour. An
   * earlier draft of this file called that third state `asking` — `is-asking`
   * is real but it is the LINK CHIP's pulse (`app-quick-add.css:354`, gone
   * the same way; `box.ts:2583`), a different element
   * answering a different question, and it is already carried by
   * `Held.asking`.
   */
  tone: 'quiet' | 'refusal' | 'done';
  /** The Undo control, offered for the length of one successful create. */
  undo?: { label: string; onPress: () => void } | null;
  /**
   * The Open-task control, beside Undo on the same line.
   *
   * ⚠️ IT CARRIES AN `href` BECAUSE IT IS A LINK, NOT A BUTTON.
   * `box.ts:2168` drew an `<a href="/items/{id}/open">` wherever
   * `window.TasksDrawer.open` was absent and a `<button>` where it was
   * present — `web/chrome/quickAddStore.ts` builds this control now, for the
   * same reason,
   * and the reason is middle-click: this control is the only way back to the
   * task just made, because the space behind is deliberately not repainted.
   * A `{label, onPress}` alone cannot be opened in a new tab, and dropping
   * that is losing a behaviour rather than porting one.
   */
  open?: { label: string; href: string; onPress: () => void } | null;
}

/**
 * The five panels, each drawn by its own component under `panels/`.
 *
 * ⚠️ A PANEL TAKES WHAT IT DRAWS AND NOTHING ELSE. The box composes them and
 * owns `panel`; a panel that took the whole `QuickAddBoxProps` would be a
 * component that can read the sentence it has no business knowing about, and
 * the first change to the box's state would rebuild all five.
 */
export interface BoardPanelProps {
  labels: Pick<QuickAddLabels, 'pickFilter' | 'boardNoMatch'>;
  icon: QuickAddIcon;
  /**
   * EVERY board the reader may write to, grouped — never a filtered subset.
   *
   * ⚠️ THE PANEL FILTERS, AND IT MUST SEE THE WHOLE LIST TO DO IT.
   * `BOARD_FILTER_FROM` shows the filter field only once there are eight
   * boards or more, and that threshold is counted over ALL of them —
   * `box.ts:316`'s constant, ported into `panels/BoardPanel.tsx` itself now
   * that round 4b-ii (2026-09-18) deleted `box.ts`.
   * Hand this a pre-filtered list and the field disappears under the reader's
   * hand the moment their typing narrows the list below eight — which is both
   * the filter erasing its own control, and the filtering happening twice.
   */
  groups: Group<Board>[];
  chosen: Board | null;
  /** What the filter field holds. The box owns the term; the panel applies it. */
  filter: string;
  onChangeFilter: (filter: string) => void;
  onPick: (board: Board) => void;
}

export interface PriorityPanelProps {
  labels: Pick<
    QuickAddLabels,
    'clearPriority' | 'priorityUrgent' | 'priorityHigh' | 'priorityMedium' | 'priorityLow'
  >;
  icon: QuickAddIcon;
  chosen: string | null;
  onPick: (rank: string | null) => void;
}

export interface LabelPanelProps {
  labels: Pick<QuickAddLabels, 'noLabels'>;
  icon: QuickAddIcon;
  /** False while the destination's vocabulary is still in flight. */
  known: boolean;
  available: Label[];
  /** Several at once — this panel is the one that does not close on a press. */
  chosen: Label[];
  onToggle: (label: Label) => void;
}

export interface SectionPanelProps {
  labels: Pick<QuickAddLabels, 'noSections' | 'sectionDone'>;
  icon: QuickAddIcon;
  /** False while the destination's vocabulary is still in flight. */
  known: boolean;
  sections: Section[];
  chosen: Section | null;
  onPick: (section: Section) => void;
}

/**
 * The date panel — the quick row, the month calendar, and the three layers.
 *
 * ⚠️ IT DRAWS `.tasks-schedule-*`, WHICH IS NOT ITS OWN CSS. Those rules live
 * in `resources/css/app-drawer.css` under a header that calls them the
 * drawer's, and the quick-add box is the only surface left that matches them.
 * Port the measurements, not the provenance.
 */
export interface DatePanelProps {
  labels: Pick<
    QuickAddLabels,
    | 'quickToday'
    | 'quickTonight'
    | 'quickTomorrow'
    | 'quickInAWeek'
    | 'previousMonth'
    | 'thisMonth'
    | 'nextMonth'
    | 'dueTime'
    | 'duration'
    | 'repeat'
    | 'clearDate'
    | 'clearTime'
    | 'repeatDaily'
    | 'repeatWeekly'
    | 'repeatMonthly'
    | 'repeatYearly'
    | 'repeatWeekdays'
    | 'repeatNone'
    | 'repeatUnavailable'
  >;
  icon: QuickAddIcon;
  month: Month | null;
  /**
   * The month's own heading, already spelt — "September 2026".
   *
   * ⚠️ TIER A MAY NOT NAME A MONTH. `Intl` and every month table in this tree
   * are Tier B, so a view handed only `{year, month}` can do no better than
   * `09/2026`, which is not what `.tasks-schedule-month` says today. The
   * container formats it in the reader's locale and hands the words over,
   * exactly as `weekdays` already does for the seven day heads.
   */
  monthLabel: string;
  cells: Cell[];
  /** The 7 weekday heads, already in the reader's week order. */
  weekdays: string[];
  dueDate: string | null;
  dueTime: string | null;
  dueDuration: number | null;
  /**
   * Whether the date was IMPLIED by the sentence rather than said outright —
   * `Parsed.dueDateImplied`, which `box.ts`'s `drawDayClear()` read to choose
   * between "Clear the date" and "Clear the time" — `panels/DatePanel.tsx`
   * reads it the same way now, ported verbatim. Without it a view has to
   * guess from whether a repeat rule happens to be set, and guesses wrong on
   * every dated sentence that carries no repeat.
   */
  dueDateImplied: boolean;
  repeatRule: Repeat | null;
  /**
   * How the repeat row reads when the rule is one the list cannot tick — the
   * sentence's OWN words, `input.value.slice(mark.start, mark.end)`.
   *
   * ⚠️ THE FREQUENCY WORD ALONE IS WRONG, AND WRONG IN A WAY THAT READS RIGHT.
   * `box.ts:3379` showed what the reader wrote; a panel that falls back to the
   * bare word says "Every week" for a sentence that says "every 2 weeks", so
   * the interval is silently dropped from the one place the reader could
   * check it. Building it from a template instead is not open either: the
   * label words are finished sentences in three locales, not slots, and Tier
   * A cannot call `t()` to pluralise.
   *
   * Null when the rule is one of the preset rows, which tick on their own.
   */
  repeatText: string | null;
  when: QuickAddWhen;
  /** The half-hour faces and the lengths that fit, both already computed. */
  timeFaces: string[];
  lengths: number[];
  /**
   * `24h` or `12h` (plan D9/D10) — the Time row's own value and its option
   * list. Defaults to `24h`, which reproduces every existing caller's
   * output unchanged. `timeFaces`/`dueTime` stay the wire's own `H:i` —
   * this only changes what is DRAWN, never `onPickTime`'s own argument.
   */
  timeFormat?: '24h' | '12h';
  /** How a length reads once chosen — the box owns the words. */
  lengthLabel: (minutes: number) => string;
  onOpenWhen: (when: QuickAddWhen) => void;
  onStepMonth: (by: -1 | 0 | 1) => void;
  onPickDay: (ymd: string) => void;
  onPickQuickDay: (which: 'today' | 'tonight' | 'tomorrow' | 'week') => void;
  onPickTime: (hhmm: string | null) => void;
  onPickLength: (minutes: number | null) => void;
  onPickRepeat: (frequency: string | null) => void;
  onClearDate: () => void;
}

/**
 * The sigil completion menu — `@`, `#`, `/` and `>`.
 *
 * ⚠️ ITS ROWS BIND POINTER-DOWN, NEVER CLICK. The input must not lose focus
 * before the row is taken, and a click fires after the blur. The Blade's own
 * rows do this and it is the whole reason the menu works while typing.
 */
export interface QuickAddMenuProps {
  options: Option[];
  active: number;
  icon: QuickAddIcon;
  /**
   * ⚠️ THIS IS CALLED ON POINTER-DOWN, NOT ON CLICK, AND THE DIFFERENCE IS THE
   * WHOLE FEATURE. A click fires after the blur, so by the time it arrives the
   * sentence field has lost focus and the caret the accepted option was meant
   * to be written at is gone. The Blade's rows bind `mousedown` and
   * `preventDefault()` it; a react-native-web `Pressable` gives `onPressIn` at
   * pointer-down but does not prevent the default focus move, so whoever draws
   * a row owes the `preventDefault` as well.
   *
   * It is also why this cannot be solved by a listener on the overlay's root:
   * `PressResponder` calls `stopPropagation()` before it checks for a handler,
   * so no ancestor ever sees a press on a Tier A `Pressable`. React owns the
   * press and calls in — the inverted bridge, this tree's standing rule.
   */
  onAccept: (index: number) => void;
  onActivate: (index: number) => void;
}

/**
 * Everything the box draws itself from, and every way it answers back.
 *
 * One flat prop bag rather than a nest: the box is one screen with one state,
 * and `SearchOverlay.tsx` takes the same shape for the same reason.
 */
export interface QuickAddBoxProps {
  labels: QuickAddLabels;
  quickWords: QuickWords;
  icon: QuickAddIcon;
  /**
   * The host's available presentation, settled outside Tier A so this view
   * stays portable. Desktop is the compact composer; mobile is the sheet's
   * touch-first layout.
   */
  presentation: 'desktop' | 'mobile';
  /**
   * The seven weekday heads and the month's own words, both already spelt by
   * the container and passed straight through to the date panel.
   */
  weekdays: string[];
  monthLabel: string;
  /**
   * `24h` or `12h` (plan D9/D10) — the date panel's own Time row, passed
   * straight through to `DatePanelProps.timeFormat`. Defaults to `24h`,
   * which reproduces every existing caller's output unchanged.
   */
  timeFormat?: '24h' | '12h';
  /**
   * The native file picker, which Tier A may not draw.
   *
   * ⚠️ `<input type="file">` IS DOM, and it is the only way to raise the
   * system picker. `TaskDetailView.tsx`'s `attachments.uploader` is the same
   * slot for the same reason: the container renders the element, the view
   * renders the paperclip that asks for it.
   */
  filePicker: React.ReactNode;
  /** Absent: this host cannot attach, and the box offers no Attachment row. */
  onOpenFilePicker?: () => void;

  /** The sentence, verbatim, as the reader typed it. */
  value: string;
  /**
   * Where the caret is, which is what decides the pending sigil token.
   *
   * ⚠️ THE SIGIL MENU IS THIS PROP. `Parsed.pending` is derived from the caret
   * and nothing else, so `@`, `#`, `/` and `>` all stop offering anything the
   * moment this is `null` — which is what a view gets from `@piju/ui`'s
   * `TextInput`, because it has no selection channel at all. The container
   * reads `selectionStart` from the real field and supplies it; a view that
   * waits for the input to tell it has already lost the feature.
   */
  caret: number | null;
  /** What the parser made of `value`. Null before the first parse. */
  parsed: Parsed | null;
  /** The description, verbatim. */
  note: string;
  /**
   * Untouched multi-line paste: one proposed title per entry. Null / short
   * means the box is a single task. The view draws these as stacked rows;
   * Add files one task each until the reader collapses them into a brief.
   */
  lines: string[] | null;
  /**
   * Bumped when the multi-line paste is replaced wholesale so row inputs remount.
   */
  linesEpoch: number;

  /**
   * How the date pill reads — "Tomorrow", not "2026-09-18".
   *
   * ⚠️ `box.ts`'s `paintPicks()` fell back to the raw ISO date only when
   * `window.TasksDueLabel` is absent, and it never is: `web/dueLabel.ts`
   * publishes it on every page and `seams.ts:1603` reads it. A view that
   * copies the FALLBACK instead of the behaviour ships the branch the Blade
   * takes only when something is broken. Tier A cannot reach the seam, so the
   * container spells it.
   */
  datePillLabel: string | null;
  /**
   * How the date panel's repeat row reads when the rule is one the five
   * preset rows cannot tick — the sentence's OWN words, "every 2 weeks".
   *
   * ⚠️ NULL IS AN ANSWER AND IT IS THE COMMON ONE. `box.ts:3364`'s
   * `repeatSaid()` answered in the LABEL for every rule `repeatKindOf()`
   * recognises — a plain daily/weekly/monthly/yearly rule, or Monday-to-Friday
   * — and only falls through to `input.value.slice(mark.start, mark.end)` for
   * the rest. So this is null for no rule at all AND for every preset one, and
   * `DatePanelProps.repeatText` (whose own docblock is the longer argument)
   * carries the same two meanings in the same member.
   *
   * ⚠️ IT IS THE CONTAINER'S, THOUGH THE BOX HOLDS BOTH HALVES OF THE SLICE.
   * An earlier draft computed it in `QuickAddBox.tsx` from `value` and
   * `parsed.marks`, which are both already props there — and that version was
   * wrong in the direction this member exists to prevent. Slicing the sentence
   * for EVERY rule with a repeat mark hands an Italian reader their own typed
   * English back where `box.ts` showed the localised "Ogni settimana": the
   * preset branch answers `t(known.key)`, a `js`-group word Tier A cannot
   * reach. Deciding which of the two a rule gets therefore has to happen where
   * the words live, which is outside this file — `quickAddStore.ts`'s own
   * `quickAddRepeatText()`, a port of `repeatSaid()` and `repeatKindOf()`
   * together.
   */
  repeatText: string | null;
  /**
   * The chord drawn inside the submit button — "⌘↵" or "Ctrl ↵".
   *
   * ⚠️ NOT `labels.submitKeys`, WHICH IS THE TITLE. This is the glyph pair,
   * and the server cannot know it: the same server answers a Mac and a PC,
   * which is exactly why the Blade partial shipped an EMPTY `.tasks-qa-keys`
   * span and `box.ts` filled it in the browser — both gone as of round 4b-ii
   * (2026-09-18). A view with no value for it draws the same empty span and
   * never the chord.
   */
  keysChord: string;
  /** The destination the sentence resolves to, for the board pill's word. */
  destination: Board | null;
  /**
   * Whether that destination is the one the box lands in unasked — the page's
   * own board, else the personal space. The space pill lights only when not.
   */
  destinationIsDefault: boolean;
  /**
   * Whether the destination's vocabulary has actually ARRIVED.
   *
   * ⚠️ AN EMPTY LIST AND AN UNANSWERED ONE ARE DIFFERENT SENTENCES.
   * `box.ts:2896` and `:2989` hid "No labels yet" / "No sections yet" until
   * the space is `known`; a panel that gates on `length === 0` alone tells the
   * reader their space has no sections during every load, including the slow
   * ones and the ones that are about to fail.
   */
  vocabularyKnown: boolean;
  /** Every board the reader may write to, grouped by workspace. */
  boardGroups: Group<Board>[];
  sections: Section[];
  availableLabels: Label[];
  people: Person[];

  panel: QuickAddPanel;
  when: QuickAddWhen;
  /** The month the calendar is showing — HELD, not derived from the date. */
  month: Month | null;
  /** The 42 cells of that month, already built. */
  cells: Cell[];

  /** The rows of the sigil completion menu, and which one is active. */
  options: Option[];
  activeOption: number;

  files: HeldFile[];
  /** The reader's own finished tasks that match the title so far — at most five, none while a sigil menu is open. */
  suggestions: QuickSuggestion[];
  /** An address pasted into the box, resolved to the page's name. */
  link: Held | null;
  status: QuickAddStatus | null;
  /** What a change of destination took away, announced on the status line. */
  dropped: Dropped[];

  /** True while a create is in flight: the box refuses a second press. */
  sending: boolean;
  /** True while a file is being dragged over the box. */
  dragging: boolean;

  onChangeValue: (value: string, caret: number | null) => void;
  onChangeNote: (note: string) => void;
  /**
   * A keystroke on a paste-preview row below the first (`lines[index]`).
   * Index 0 is the title field — that goes through `onChangeValue`.
   */
  onChangeLine: (index: number, value: string) => void;
  /** Drop one row from a multi-line paste (`lines[index]`). */
  onRemoveLine: (index: number) => void;
  onOpenPanel: (panel: QuickAddPanel) => void;
  onOpenWhen: (when: QuickAddWhen) => void;
  onStepMonth: (by: -1 | 0 | 1) => void;
  onPickDay: (ymd: string) => void;
  onPickQuickDay: (which: 'today' | 'tonight' | 'tomorrow' | 'week') => void;
  onPickTime: (hhmm: string | null) => void;
  onPickLength: (minutes: number | null) => void;
  onPickRepeat: (frequency: string | null) => void;
  onPickPriority: (rank: string | null) => void;
  onPickBoard: (board: Board) => void;
  onPickSection: (section: Section) => void;
  onToggleLabel: (label: Label) => void;
  onAcceptOption: (index: number) => void;
  onActivateOption: (index: number) => void;
  onClearDate: () => void;
  /**
   * A press strictly INSIDE a date/time/priority/repeat mark un-matches it,
   * for the life of this draft — `box.ts`'s `rejectMarkUnderCaret()`, and
   * `state.rejected` is what holds the answer.
   *
   * ⚠️ WITHOUT THIS THE GESTURE IS UNREACHABLE. The store ports `rejected`
   * and threads it into every `parse()` call, so the machinery is all there
   * and no view can fire it — the feature would ship as dead code and nothing
   * would say so. It was wired deliberately in round 3 and dropping it here
   * would be losing a behaviour, not porting one.
   *
   * ⚠️ The mirror is `pointer-events: none`, so the gesture reads the caret a
   * click LEAVES BEHIND rather than hit-testing the mark itself. The caret
   * offset is the argument for that reason.
   */
  onRejectMark: (caret: number) => void;
  /** Take suggestion `index` — rewrites the line and, when it is writable, moves to the space it came from. */
  onPickSuggestion: (index: number) => void;
  /**
   * The ✕ on a parse mark's chip: leave this token's words in the title, by
   * `mark.key`. Works for every token, the sigil ones included — `onRejectMark`
   * above reads a caret and only reaches date, time, priority and repeat.
   */
  onKeepAsText: (key: string) => void;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (key: string) => void;
  onDropLink: () => void;
  onClear: () => void;
  onClose: () => void;
  onSubmit: () => void;
}
