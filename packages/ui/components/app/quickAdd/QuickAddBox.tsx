/**
 * One box that takes a whole task — the Tier A twin of
 * `resources/views/app/partials/quick-add.blade.php` (306 lines) and of the
 * markup half of `resources/js/web/quickAdd/box.ts` (6,067 lines: its
 * `paint()` mirror painter at `:2520`, `paintPicks()`/`paintPanel()` at
 * `:3641`/`:3561`, `drawSubmit()` at `:4062`, `drawFiles()` at `:4527`).
 * `resources/js/ui/app/search/SearchOverlay.tsx` is this file's own
 * template, exactly as its docblock names `BlockRepeatDialog.tsx` as its.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `window`, no
 * `document`, no transport, no translator, no `var(--token)`. The portal, the
 * fixed backdrop, `role="dialog"` + `aria-modal`, Escape, the backdrop
 * press, the focus trap, the body scroll lock, the real
 * `<input type="file">`, the drag-and-drop listeners and the sessionStorage
 * draft are all `resources/js/web/chrome/QuickAddHost.tsx`'s and
 * `quickAddStore.ts`'s — read `TaskDetailView.tsx`'s own top docblock and its
 * `attachments.uploader` slot for the precedent this file follows for the
 * one control neither of those two owners can draw either.
 *
 * ⚠️ SEVEN THINGS THIS FILE ONCE INVENTED ARE NOW THE CONTRACT'S, AND THE
 * INVENTIONS ARE GONE. An earlier draft of `quickAddView.ts` carried none of
 * them; this file added each as an OPTIONAL extension of `QuickAddBoxProps`
 * with a plain-text or no-op fallback behind it, so that a host built against
 * the plain contract went on compiling. Every one of those fallbacks was a
 * control that drew and did nothing, or a glyph that drew as the wrong
 * character, with nothing anywhere to say so. They are listed because each
 * names a real behaviour, and each is now a REQUIRED prop:
 *
 *   1. `icon`. Every Tier A view in this tree that draws a Font Awesome mark
 *      takes one — `SearchOverlayProps.icon`, `SchedulePickerGlyphs`,
 *      `MineInlinePicker.tsx`'s own — because a Tier A file cannot reach
 *      inside an `<i className>` and has to be handed the finished node. The
 *      optional version here drew `📅`, `⚑`, `🏷`, `▤`, `▦`, `⌫`, `✕`, `📎`
 *      and `☁` in production, which is a box that looks slightly wrong and
 *      reports nothing.
 *   2. `weekdays`. The seven day heads, already in the reader's week order;
 *      the optional version handed the date panel an empty array, so the
 *      calendar drew no header row at all.
 *   3. The duration words. `durationLabel()` takes them as a required
 *      argument, and they are now `labels.durationUnitHour`/
 *      `durationUnitMinute` — two `js`-group keys that were simply missing
 *      from the bundle. The optional version hardcoded English `h`/`m`, so
 *      every Italian and Spanish reader read "1h 30m" where the rest of the
 *      product says "1h 30min".
 *   4. `caret`. `onChangeValue(value, caret)` promises a caret on every
 *      keystroke and `@piju/ui`'s `TextInput` has no selection channel, so
 *      this file reported `null` and `parsed.pending` — and with it the whole
 *      `@`/`#`/`/`/`>` menu — was dead. The container reads `selectionStart`
 *      off the real field and supplies it; see `QuickAddHost.tsx`.
 *   5. `filePicker`/`onOpenFilePicker`. `<input type="file">` is DOM and the
 *      only way to raise the system picker; Tier A may not draw one
 *      (`TierAStaysPortableTest`'s forbidden-element list), so the container
 *      renders it into a slot and this file draws the paperclip that asks for
 *      it — `TaskDetailView.tsx`'s `attachments.uploader`, the same shape.
 *   6. `monthLabel`. The month spelt in the reader's locale, for the same
 *      reason `weekdays` is: `Intl` is Tier B.
 *   7. `onClearDate`, and `onRejectMark` beside it. The first was a clear
 *      button that drew and did nothing; the second is the gesture that
 *      un-matches a token the parser took wrongly, which the store has always
 *      been able to answer and no view could ask.
 *
 * ⚠️ AND ONE GAP THAT IS STILL OPEN, IN `@piju/ui` RATHER THAN IN
 * `quickAddView.ts`: NO "MUTED BUT STILL CLICKABLE" BUTTON.
 * `app-quick-add.css`'s own `.tasks-qa-go[aria-disabled="true"]` rule says
 * outright *"MUTED, NOT DEAD… it keeps the pointer and keeps the click"* —
 * pressing the submit button while its sentence has no name is how `box.ts`'s
 * `drawNameHint()` told the reader every word they typed was eaten by a
 * sigil. `TextProps['aria-disabled']`'s own docblock in
 * `packages/ui/primitives.tsx` records that react-native-web upgrades ANY
 * `aria-disabled` on a button-rendering element into the NATIVE `disabled`
 * attribute as well ("enhance with native semantics"), which drops it from the
 * tab order and blocks the very click this button needs to keep. So the submit
 * `Pressable` below carries neither `disabled` nor `aria-disabled` — only the
 * visual mute follows `submitDisabled` — and a screen reader is not told the
 * button is unavailable. See the comment beside that `Pressable` for the same
 * note in place.
 *
 * ⚠️ THE MIRROR IS REBUILT FROM `parsed.marks`/`parsed.pending` ON EVERY
 * RENDER, NOT PAINTED IMPERATIVELY. `box.ts:2520`'s own `paint()` walked the
 * same two arrays and did the identical slicing; this is that function
 * read as a `.map()` instead of a sequence of `appendChild` calls. Every
 * piece of text a mark carries is a slice of `props.value`, never
 * interpolated — matching the Blade's own "every string goes in through
 * `textContent`" rule, translated to "every string is JSX text content,
 * never markup".
 *
 * ⚠️ THE SENTENCE AND THE NOTE ARE BOTH UNCONTROLLED FIELDS BEHIND A
 * CONTROLLED PROP, THE SAME SHAPE `MineBoardColumn.tsx`'s RENAME FIELD USES
 * (its own top docblock, "keyed on `column.name` plus a local reset token,
 * not on `column.name` alone" — read there for the full argument). `@piju/ui`'s
 * `TextInput` takes `defaultValue`, never `value` (its own docblock: "a
 * controlled input's `onChangeText` can drop a keystroke under React's own
 * scheduling"). Typing already keeps `props.value`/`props.note` in step —
 * this file's own `onChangeText` reports exactly what it just received, so
 * the round trip agrees with what is on screen and no remount is needed.
 * What DOES need one is a PICKER writing a token into the sentence
 * (`onPickPriority`, `onPickDay`, …) or `onClear` emptying it: the prop then
 * changes to something this file did NOT just report, and only a changed
 * `key` reseeds an uncontrolled field's `defaultValue`. `sentenceRef`/
 * `noteRef` below hold "the text this file last told the container about",
 * compared against the incoming prop on every render — React's own
 * documented "adjusting state during render" shape, and why the reset
 * counters are `useState`, not `useRef` (a render Concurrent React discards
 * must not have mutated anything).
 *
 * ⚠️ THE PANEL'S ROW IS RAISED, NEVER THE PANEL ITSELF —
 * `TaskDetailView.tsx`'s own top docblock is this tree's reference: every
 * `View` is `position: relative; z-index: 0`, so a later sibling (the note
 * band, the files row, the menu, the status line, all BELOW the foot in this
 * file's own tree) paints over a popover however high the popover's own
 * z-index asks to be. `styles.foot` takes the raised z-index whenever
 * `props.panel` is not null; the five popovers underneath it stay at their
 * resting z-index.
 *
 * ⚠️ THE FIVE PILLS NO LONGER CLIP THEIR LABELS. Measured on production
 * (this batch's own brief): at the 580px the dialog is capped to
 * (`app-quick-add.css`'s own `width: min(580px, 94vw)`), the four pickers
 * and the destination pill are individually shrunk by `min-width: 0` on a
 * single flex row that also has to fit the submit button, and every label's
 * `scrollWidth` exceeds its `clientWidth` — "Due" reads as "D…". The
 * stylesheet's OWN two-line rescue (`app-quick-add.css`'s
 * `@media (max-width: 640px)` block, "five things do not fit in 375px …
 * the pickers take a line of their own") never reaches a normal desktop
 * browser at all: that query reads the BROWSER'S viewport, and the dialog is
 * capped to 580px regardless of how wide the window around it is — a
 * container question a viewport media query cannot ask. This file asks the
 * container question instead: `styles.pickersRow` is `flexWrap: 'wrap'`
 * with no `minWidth: 0`/forced shrink on any pill, so the row reflows onto a
 * second line the instant five pills stop fitting, at ANY window width,
 * rather than compressing a label below what it needs. The cost is exactly
 * the row height the Blade's own phone layout already paid when it did not
 * fit on one line — never an illegible label.
 *
 * ⚠️ LINE-HEIGHT IS THE ONE INVERSION IN THIS TREE'S OWN RULE. Every other
 * Tier A file pins `lineHeight` to the body's 1.5 or react-native-web draws
 * it short; here the opposite mistake is the one on record — see
 * `dev-docs`'s own note on a previous round setting `lineHeight = fontSize ×
 * 1.5` everywhere and drawing a dialog head 9px taller across eighteen
 * states. `app-quick-add.css` only overrides `line-height` on THREE
 * elements: `.tasks-qa-input`/`.tasks-qa-mirror`/`.tasks-qa-note-input`, all
 * three explicitly `1.5`. Every pill, every button and the keys span carry
 * NO `line-height` rule at all in that stylesheet, which means the
 * browser's own form-control default, `normal` — measured for this
 * product's own `font-sans` (Hanken Grotesk) at ~1.125×. So `styles.input`/
 * `styles.mirrorText`/`styles.noteInput` below state `lineHeight` at 1.5×
 * their font size, in pixels, matching the stylesheet's explicit rule; every
 * button label (`pickText`, `goText`, `keys`, the clear/attach/close glyphs)
 * states it at 1.125× instead, matching what the Blade used to leave the
 * browser to decide.
 */

import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { BoardPanel } from './panels/BoardPanel';
import { DatePanel } from './panels/DatePanel';
import { LabelPanel } from './panels/LabelPanel';
import { PriorityPanel } from './panels/PriorityPanel';
import { SectionPanel } from './panels/SectionPanel';
import { QuickAddMenu } from './QuickAddMenu';
import { destinationName, durationLabel, lengthsFrom, timeFaces } from './quickAddCalc';
import type { Label, Mark } from './quickAddSpec';
import type { QuickAddBoxProps, QuickAddPanel } from './quickAddView';

export interface QuickAddBoxComponentProps extends QuickAddBoxProps {
  /**
   * Not part of `quickAddView.ts`'s contract, and nothing on screen reads it:
   * a prefix this file hangs a `testID` off every control it draws from, so
   * one box's controls can be told from another's.
   */
  testID?: string;
  /**
   * ⚠️ MOBILE ONLY, FOR ONE THING: `CaptureSheet` calling `.focus()` on the
   * title field once its `Modal` has actually appeared. Not part of
   * `quickAddView.ts`'s contract either — the web host raises its own
   * keyboard with a DOM query against its own overlay ref
   * (`QuickAddHost.tsx`) and has no use for this. A callback ref, not a
   * `RefObject`: it is handed straight to whichever field is drawing the
   * title this render (the single sentence field, or row 0 in many-lines
   * mode), and only one of those two ever mounts at a time.
   *
   * ⚠️ `isFocused` WIDENED IN (CaptureSheet's own Android `onShow` fallback
   * retries only when the field is NOT actually focused, rather than
   * trusting `Keyboard.isVisible()` alone).
   */
  titleInputRef?: (instance: { focus: () => void; blur: () => void; isFocused?: () => boolean } | null) => void;
  /**
   * ⚠️ PHONE ONLY: A HOST THAT CAN DRAW A NATIVE MENU DRAWS THE BAR'S ⋯ AND
   * PRIORITY SLOTS (owner — a system popover over the page, keys still up;
   * Tier A cannot import one). `null` back means "draw your own".
   */
  barMenu?: (menu: QuickAddBarMenu) => React.ReactNode;
  /** PHONE ONLY: the host opens Due as its own sheet instead of the panel. */
  onOpenDue?: () => void;
}

/** One row of a native bar menu; `name` is the action or the priority rank. */
export interface QuickAddBarMenuItem {
  name: string;
  label: string;
  glyph: string;
  chosen?: boolean;
  onPress: () => void;
}

/** A bar slot the host may draw as a native menu. */
export interface QuickAddBarMenu {
  name: 'more' | 'priority';
  /** The slot's own accessible name, value included. */
  label: string;
  glyph: string;
  lit: boolean;
  items: QuickAddBarMenuItem[];
  testID?: string;
}

/** A plus-menu row's height, for "is there room above it". */
const MORE_ROW = 40;

/** Date then destination stay on the row; the rest wait behind the plus menu. */
const PICKS: ReadonlyArray<{ name: Exclude<QuickAddPanel, null | 'more'>; glyph: string }> = [
  { name: 'date', glyph: 'fas fa-calendar-day' },
  { name: 'board', glyph: 'fas fa-table-columns' },
  { name: 'priority', glyph: 'fas fa-flag' },
  { name: 'label', glyph: 'fas fa-tag' },
  { name: 'section', glyph: 'fas fa-layer-group' },
];

const ALWAYS_PILLS: ReadonlySet<string> = new Set(['date', 'board']);

/** The parse marks each pick pill already says, so the phone draws them once. */
const PILL_KINDS: Readonly<Record<string, readonly string[]>> = {
  date: ['date', 'time', 'duration'],
  board: ['board'],
  priority: ['priority'],
  label: ['label', 'new-label'],
  section: ['section'],
};

const MORE_ACTIONS: ReadonlyArray<{
  name: 'note' | 'attachment' | 'priority' | 'label' | 'section' | 'repeat' | 'assignee';
  glyph: string;
  label: keyof Pick<QuickAddBoxComponentProps['labels'], 'note' | 'attachment' | 'pickPriority' | 'pickLabel' | 'pickSection' | 'repeat' | 'pickAssignee'>;
}> = [
  { name: 'note', glyph: 'fas fa-align-left', label: 'note' },
  { name: 'attachment', glyph: 'fas fa-paperclip', label: 'attachment' },
  { name: 'priority', glyph: 'fas fa-flag', label: 'pickPriority' },
  { name: 'section', glyph: 'fas fa-layer-group', label: 'pickSection' },
  { name: 'repeat', glyph: 'fas fa-repeat', label: 'repeat' },
  { name: 'label', glyph: 'fas fa-tag', label: 'pickLabel' },
  { name: 'assignee', glyph: 'fas fa-user', label: 'pickAssignee' },
];

/**
 * ⚠️ THE PHONE'S BAR, DOCKED ON THE KEYBOARD (owner, 2026-09-23 — TickTick's
 * shape): when, how much, where, then ⋯. Priority is on the bar, so it leaves
 * the phone's ⋯ menu; the web and the desktop have no bar and keep it there.
 */
const BAR: ReadonlyArray<{ name: 'date' | 'priority' | 'board'; glyph: string }> = [
  { name: 'date', glyph: 'fas fa-calendar-day' },
  { name: 'priority', glyph: 'fas fa-flag' },
  { name: 'board', glyph: 'fas fa-table-columns' },
];

/** One bar slot — a 44pt touch target, Apple's floor. */
const BAR_SLOT = 44;
const BAR_PAD = 8;

const PRIORITY_LABEL_KEY: Record<string, keyof QuickAddBoxComponentProps['labels']> = {
  urgent: 'priorityUrgent',
  high: 'priorityHigh',
  medium: 'priorityMedium',
  low: 'priorityLow',
};

/**
 * Finding 6 — the description's own heights, ported off `box.ts`'s
 * `growNote()`/`shutNote()`/`NOTE_MIN`/`NOTE_MAX` (`:4238-4282`, `417-432`).
 *
 * - `NOTE_COLLAPSED` is what `app-quick-add.css` used to state as
 *   `.tasks-qa-note-input { height: 1.3125rem }` (`:218` — that file was
 *   deleted in round 6, 2026-09-18, so the line is history) — the ONE line
 *   the box shows at rest, which `shutNote()` returns to by deleting its
 *   own inline height.
 * - `NOTE_MIN` is `growNote()`'s own floor: `Math.max(note.scrollHeight,
 *   NOTE_MIN)`, applied from the moment the field takes focus (its own
 *   `focus` listener calls `growNote()` before a single character is typed),
 *   so an empty-but-focused box is already three lines tall, not one.
 * - `NOTE_MAX` is `growNote()`'s own ceiling constant. `box.ts`'s actual cap
 *   was `Math.min(NOTE_MAX, window.innerHeight * NOTE_SHARE)` — DISCLOSED, NOT
 *   REPRODUCED: Tier A has no `window` to read (this file's own top
 *   docblock), so the viewport-relative half of that formula has no route
 *   here and this box takes the constant alone, which is the tighter of the
 *   two on any screen over 629px tall (`176 / 0.28`) — every desktop window
 *   this product runs in.
 */
const NOTE_COLLAPSED = 21;
const NOTE_MIN = 63;
const NOTE_MAX = 176;

/** One run of the mirror: either a slice of plain text, or a marked span. */
interface MirrorRun {
  key: string;
  text: string;
  kind: string | null;
  pending: boolean;
}

/**
 * A run's text, for the mirror ONLY — every ordinary space swapped for
 * U+00A0. Fixes finding 1(b): `numberOfLines={1}` on the mirror (below) draws
 * `white-space: nowrap`, and CSS collapses a RUN of two or more ordinary
 * spaces into the width of one under `nowrap` exactly as it does under
 * `normal` — measured before this fix, "Buy  milk tomorrow" (two spaces)
 * drew the "tomorrow" mark 4px LEFT of where the real `<input>` draws the
 * word, because the input is `white-space: pre` (stated in
 * `app-quick-add.css:154` before that file's round 6, 2026-09-18 deletion —
 * the line is history; it is a native `<input>` behaviour regardless)
 * and never collapses anything. A non-breaking space is not "white space" for
 * CSS's collapsing algorithm — the browser keeps every one of them, at the
 * same advance width an ordinary space has in this product's own font — so
 * this is layout-only and invisible: the mirror's text is `color: transparent`
 * (`styles.mirrorLayer`) and no reader ever sees the character, only the
 * width it now correctly holds.
 *
 * ⚠️ NOT `white-space: 'pre'`, WHICH WOULD BE THE OTHER FIX. `@piju/ui`'s
 * style guard refuses `whiteSpace` outright (`packages/ui/style.ts`'s
 * `REFUSED` table: "React Native wraps by default — use `numberOfLines` to
 * clamp"), and `packages/ui` is out of this round's scope regardless. This is
 * the in-bounds fix: it changes the STRING the mirror draws, never a style
 * property react-native-web does not expose.
 */
function preserveSpaces(text: string): string {
  return text.replace(/ /g, ' ');
}

/** One of the piped first halves plus the fixed tail, picked on each mount. */
function examplePlaceholder(suffix: string, tasks: string): string {
  const list = (tasks ?? '').split('|').filter((part) => part !== '');

  if (list.length === 0) {
    return suffix;
  }

  return `${list[Math.floor(Math.random() * list.length)]} ${suffix}`;
}

/**
 * The mirror's runs — `box.ts:2520`'s `paint()`, read declaratively. Every
 * mark is `[cursor, mark.start)` of plain text then `[mark.start, mark.end)`
 * marked, in order; the pending token (the sigil under the caret) is drawn
 * the same way once every mark has been walked, exactly as `paint()` drew
 * it after its own `forEach`.
 */
function mirrorRuns(text: string, marks: readonly Mark[], pending: { start: number; end: number } | null): MirrorRun[] {
  const runs: MirrorRun[] = [];
  let cursor = 0;

  marks.forEach((mark, index) => {
    if (mark.start > cursor) {
      runs.push({ key: `plain-${index}`, text: preserveSpaces(text.slice(cursor, mark.start)), kind: null, pending: false });
    }

    runs.push({ key: `mark-${index}`, text: preserveSpaces(text.slice(mark.start, mark.end)), kind: mark.kind, pending: false });
    cursor = mark.end;
  });

  if (pending !== null && pending.start >= cursor) {
    if (pending.start > cursor) {
      runs.push({ key: 'plain-pending-lead', text: preserveSpaces(text.slice(cursor, pending.start)), kind: null, pending: false });
    }

    runs.push({ key: 'pending', text: preserveSpaces(text.slice(pending.start, pending.end)), kind: null, pending: true });
    cursor = pending.end;
  }

  runs.push({ key: 'plain-tail', text: preserveSpaces(text.slice(cursor)), kind: null, pending: false });

  return runs;
}

/**
 * What the label pill says — `box.ts:3704`'s `labelsSaid()`, read off props
 * instead of a live parse object's own array concat.
 *
 * ⚠️ THE FIRST PARAMETER IS `taken`, NOT `labels`, AND THE NAME IS LOAD-
 * BEARING. `QuickAddLabelsAgreeTest` reads this directory for `labels.<name>`
 * to answer "is every word the box draws one the server ships"; a local array
 * of `Label` called `labels` makes `labels.length` look like a seventy-fourth
 * word the bundle forgot, and the failure it reports names a key nobody wrote.
 */
function labelsSaid(taken: readonly Label[], newLabels: readonly string[], template: string): string | null {
  const count = taken.length + newLabels.length;

  if (count === 0) {
    return null;
  }

  if (count === 1) {
    return taken.length === 1 ? taken[0].name : newLabels[0];
  }

  return template.replace(':count', String(count));
}

export function QuickAddBox(props: QuickAddBoxComponentProps): React.ReactElement {
  const tokens = useTokens();
  const windowWidth = useWindowDimensions().width;
  const mobile = props.presentation === 'mobile';
  // ⚠️ THE KEYBOARD BAR IS THE NATIVE PHONE'S ALONE. A narrow browser is
  // `mobile` too, but its keyboard docks nothing — it keeps the inline foot.
  const phone = mobile && Platform.OS !== 'web';
  const { labels } = props;
  const placeholder = React.useMemo(
    () => examplePlaceholder(labels.placeholder, labels.placeholderTasks),
    [labels.placeholder, labels.placeholderTasks],
  );

  // ⚠️ ON A PHONE THE HINT IS DRAWN BY THE MIRROR, NOT THE FIELD: Android
  // wraps a long `placeholder` onto a second line the 28px field clips in
  // half, and ignores `numberOfLines` on a single-line input. A `Text` can
  // ellipsize; the web keeps its own placeholder.
  const nativeHint = Platform.OS !== 'web' && props.value === '';

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  /**
   * The prefix every ARIA RELATIONSHIP is spelt from, and it is deliberately
   * NOT `id()`.
   *
   * ⚠️ `id()` ANSWERS `undefined` WHENEVER `testID` IS UNSET, AND THE HOST SETS
   * NONE. So `aria-controls` on the sentence field and on all five pills was
   * written, reviewed, and absent from every rendered page — the pills said
   * `aria-haspopup` and `aria-expanded` and never named the panel they open,
   * where `quick-add-pick.blade.php:33` named it. Nothing failed: the id and
   * the reference are both spelt from the same helper, so they agreed on
   * `undefined` and the test comparing them passed.
   *
   * An accessibility relationship is production behaviour and may not hang off
   * a test hook. `useId()` is stable across renders and unique per instance,
   * which is what an `id` has to be.
   */
  const reactId = React.useId();
  const ariaId = (suffix: string): string => `${reactId}-${suffix}`;

  // ── uncontrolled fields behind a controlled prop — see this file's own top docblock
  const [sentenceResetToken, setSentenceResetToken] = React.useState(0);
  const lastSentence = React.useRef(props.value);

  if (props.value !== lastSentence.current) {
    lastSentence.current = props.value;
    setSentenceResetToken((n) => n + 1);
  }

  /**
   * ⚠️ `autoFocus` ONLY ON THE BOX'S OWN FIRST MOUNT, OR WHEN THE FIELD IT IS
   * REPLACING WAS FOCUSED (adversarial review). Every picker choice bumps
   * `sentenceResetToken` above and remounts this field — a plain `autoFocus`
   * there stole focus and raised the keyboard on EVERY token write, including
   * on web below 768px (`QuickAddHost`'s `'mobile'` presentation there too),
   * breaking arrow-key nav in the panels it opened. `sentenceFocused` is kept
   * live by the field's own `onFocus`/`onBlur` below; read here at the moment
   * the key changes, not in an effect, the same shape as the resets around it.
   */
  const isFirstMount = React.useRef(true);
  const sentenceFocused = React.useRef(false);

  React.useEffect(() => {
    isFirstMount.current = false;
  }, []);

  const autoFocusSentence = mobile && (isFirstMount.current || sentenceFocused.current);

  const sentenceInputRef = React.useRef<{ focus: () => void; blur: () => void; isFocused?: () => boolean } | null>(null);
  // ⚠️ ⋯ → Assignee writes an `@` and the field it lands in is a NEW one (the
  // reset key); the press left focus on a menu row that is gone, so the
  // remounted field takes it here, where it first exists.
  const focusNextField = React.useRef(false);
  // ⋯ → Description: the note field may not exist yet, so it takes focus where it mounts.
  const focusNote = React.useRef(false);
  const setNoteRef = React.useCallback((node: { focus: () => void } | null) => {
    if (node !== null && focusNote.current) {
      focusNote.current = false;
      node.focus();
    }
  }, []);
  // ⚠️ A MENU CHOICE THAT MOVES FOCUS ITSELF CLOSES THE PANEL WITHOUT THE
  // REFOCUS BELOW — else Description's keys went to the title, and
  // Attachment raised a keyboard under the file picker.
  const skipRefocus = React.useRef(false);
  // ⚠️ DOWN WHEN THERE IS NO ROOM ABOVE: a dialog pinned near the top has
  // ~66px over the plus, and a 280px menu rising from it ran off the page.
  const moreWrapRef = React.useRef<{ measureInWindow?: (callback: (x: number, y: number) => void) => void } | null>(null);
  const [moreDown, setMoreDown] = React.useState(false);
  const setSentenceRef = React.useCallback((node: { focus: () => void; blur: () => void; isFocused?: () => boolean } | null) => {
    sentenceInputRef.current = node;

    if (node !== null && focusNextField.current) {
      focusNextField.current = false;
      node.focus();
    }

    props.titleInputRef?.(node);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.titleInputRef]);

  // ⚠️ THE PHONE'S KEYBOARD COMES BACK WHEN A PANEL SHUTS. Opening one lets
  // the keys drop (the destination's filter takes them, or nothing holds
  // them); shut, the bar would float over nothing the reader asked for.
  const hadPanel = React.useRef(props.panel);

  React.useEffect(() => {
    if (phone && hadPanel.current !== null && props.panel === null && !skipRefocus.current) {
      sentenceInputRef.current?.focus();
    }

    skipRefocus.current = false;

    hadPanel.current = props.panel;
  }, [props.panel, phone]);

  // ⚠️ RE-TAKES FOCUS WHEN A SUBMIT FINISHES (adversarial review): `sending`
  // clears the value and remounts the field with `editable={false}` while it
  // is true — on mobile that remount does not ask for the keyboard back
  // (`autoFocusSentence` above is keyed off the FIELD's own prior focus, not
  // `sending`), so "add another" lost the keyboard. Fires once per
  // true→false edge, and only while this box (the sheet) is still mounted.
  const wasSending = React.useRef(props.sending);

  React.useEffect(() => {
    if (mobile && wasSending.current && !props.sending) {
      sentenceInputRef.current?.focus();
    }

    wasSending.current = props.sending;
  }, [props.sending, mobile]);

  /**
   * How far the sentence field has scrolled its own text to the left, and the
   * only thing that keeps the mirror's marks over the words they mark.
   *
   * ⚠️ IT LIVES HERE AND NOT IN THE CONTRACT. `QuickAddBoxProps.caret` is the
   * other shape — a number the container reads off the real field and hands
   * back as a prop — and it is right THERE because the caret is parser input:
   * it decides the pending sigil token, so it has to reach the state that
   * parses. This decides nothing outside this component's own paint, and it
   * changes on every scroll; sending it out to the store and back would put
   * the marks a frame behind the words, which is the defect rather than the
   * fix. `@piju/ui`'s `TextInputProps.onScroll` (added for this) is the
   * channel, and its own docblock carries the same argument from that side.
   *
   * ⚠️ AND IT IS RESET WITH THE FIELD, NOT BY ONE. A sentence replaced from
   * outside remounts the input (`sentenceResetToken` above), and a brand-new
   * element starts at zero WITHOUT firing a `scroll` event — so nothing would
   * tell this number to come back, and the mirror would stay shifted under a
   * sentence that no longer scrolls. Adjusted during render, the same shape
   * the three resets around it use.
   */
  const [sentenceScrollLeft, setSentenceScrollLeft] = React.useState(0);
  const lastScrolledToken = React.useRef(sentenceResetToken);

  if (sentenceResetToken !== lastScrolledToken.current) {
    lastScrolledToken.current = sentenceResetToken;

    if (sentenceScrollLeft !== 0) {
      setSentenceScrollLeft(0);
    }
  }

  const [noteResetToken, setNoteResetToken] = React.useState(0);
  const lastNote = React.useRef(props.note);

  if (props.note !== lastNote.current) {
    lastNote.current = props.note;
    setNoteResetToken((n) => n + 1);
  }

  const [boardFilter, setBoardFilter] = React.useState('');
  const lastPanel = React.useRef(props.panel);

  // ⚠️ PANELS-AGENT FINDING 2 (THE OTHER HALF) — `box.ts:2693`'s own
  // `showPanel()` emptied the term on EVERY open, "every open starts on the
  // whole list"; this box's `boardFilter` never did. `BoardPanel.tsx`'s
  // filter field is uncontrolled (`defaultValue={props.filter}`), and
  // `<BoardPanel>` itself only mounts fresh when `props.panel` becomes
  // `'board'` (it is absent from the tree otherwise) — so the reset has to
  // land in `boardFilter` BEFORE that mount reads it as its start value, not
  // after, or the field paints the stale term for one frame and then keeps
  // it, `defaultValue` never being read again post-mount. Adjusting state
  // during render — this file's own top docblock names the shape and why it
  // is `useState`/`useRef` rather than a `useEffect` — is what lands the
  // reset in the SAME render that first shows the panel, matching
  // `sentenceResetToken`/`noteResetToken` above. Measured before this fix:
  // filter "mar", pick Marketing, close, reopen the destination panel — 1 of
  // 9 boards still showing, "mar" still in the field.
  if (props.panel !== lastPanel.current) {
    lastPanel.current = props.panel;

    if (boardFilter !== '') {
      setBoardFilter('');
    }
  }

  // Finding 6 — `growNote()` floors the description at `NOTE_MIN` from the
  // moment it takes FOCUS, before a single character is typed
  // (`box.ts`'s own `note.addEventListener('focus', growNote)`); this is the
  // one piece of that behaviour `sizesToContent` (a pure function of
  // CONTENT) cannot reproduce on its own, so it is tracked here instead.
  const [noteFocused, setNoteFocused] = React.useState(false);
  const [noteExpanded, setNoteExpanded] = React.useState(props.note !== '');

  const parsed = props.parsed;

  const pillSaid: Record<string, string | null> = {
    board: destinationName(props.destination),
    // ⚠️ THE FINISHED WORD, NOT THE RAW ISO — `props.datePillLabel`, which
    // the contract gained for exactly this pill (`quickAddView.ts`'s own
    // docblock on `QuickAddBoxProps.datePillLabel`). An earlier draft of this
    // file read `parsed?.dueDate` here on the theory it was copying
    // `box.ts:3661-3663`'s own fallback to the bare ISO date — but that
    // fallback fired only when `window.TasksDueLabel` is ABSENT, and it never
    // is: `web/dueLabel.ts` publishes it on every page and `seams.ts:1603`
    // reads it. Copying the branch the Blade took only when something was
    // broken shipped that broken state as the normal one — measured: typing
    // "tomorrow" read "2026-09-18" here where the Blade read "Tomorrow".
    // Tier A cannot reach the seam itself, so the container spells the finished
    // word and this box only draws it.
    date: props.datePillLabel,
    label: parsed ? labelsSaid(parsed.labels, parsed.newLabels, labels.labels) : null,
    section: parsed?.section?.name ?? null,
    priority: parsed?.priority
      ? labels[PRIORITY_LABEL_KEY[parsed.priority] ?? 'pickPriority']
      : null,
  };

  const pillWords: Record<string, string> = {
    date: labels.pickDate,
    priority: labels.pickPriority,
    label: labels.pickLabel,
    section: labels.pickSection,
    board: labels.pickBoard,
  };

  // ⚠️ ONE OBJECT, THREE LAYERS. `.tasks-qa-input`/`.tasks-qa-mirror` share
  // every metric to the pixel — the Blade's own warning above them in
  // `app-quick-add.css` — and since the mirror became a clip box with the text
  // inside it (see `mirrorClip` below), there are three places those metrics
  // have to be identical rather than two. They are spread from here so the
  // three can never drift apart the way that warning describes.
  const FIELD_METRICS = {
    fontFamily: tokens['font-sans'],
    fontSize: 18,
    fontWeight: '500',
    // ⚠️ 1.5, EXPLICIT — the one field the stylesheet itself overrides away
    // from `normal`. See this file's own top docblock. WEB ONLY: a native
    // single-line field given a lineHeight draws its text low in the box, and
    // the 28px field sheared the descenders ("g", owner, iOS). Natively the
    // mirror and the field both take the font's own height, so they agree.
    lineHeight: Platform.OS === 'web' ? 28 : undefined,
    // ⚠️ ANDROID ELSE CLIPS THE TITLE. `TextInput` there adds its own vertical
    // padding on top of `lineHeight`, which in a fixed `height: 28` box pushes
    // the placeholder up and shears its top half off. `paddingVertical: 0`
    // removes it; `verticalAlign: 'middle'` (RN 0.86 maps this to Android's
    // `textAlignVertical: 'center'`) re-centers the glyph in what is left.
    // Its horizontal padding goes too, or the mirror's marks and the phone
    // hint sit a few pixels left of the typed words.
    // Every place this box is used is either `position: 'absolute'` or a flex
    // item, and CSS `vertical-align` does not apply to either — so both are
    // no-ops on web and iOS, which already center correctly.
    paddingVertical: 0,
    paddingHorizontal: 0,
    verticalAlign: 'middle' as const,
  };

  // One paste-preview row ≈ the title field's own height. Cap at five so a
  // long list does not shove the foot off the dialog; the rest scrolls.
  const LINE_ROW = 36;
  const LINES_VISIBLE = 5;

  const styles = StyleSheet.create({
    root: {
      backgroundColor: tokens.surface,
      borderRadius: 16,
    },
    rootMobile: {
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
    },
    // `.tasks-qa-head` (`app-quick-add.css:62-76`, before that file's round 6,
    // 2026-09-18 deletion — the line is history).
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9.6,
      paddingTop: 13.6,
      paddingInline: 16,
      paddingBottom: 6.4,
    },
    headMany: {
      alignItems: 'flex-start',
    },
    manyBlock: {
      flex: 1,
      minWidth: 0,
    },
    manyTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: '600',
      lineHeight: 18,
      color: tokens['ink-soft'],
      marginBottom: 6,
    },
    headMobile: {
      gap: 12,
      paddingTop: 18,
      paddingBottom: 10,
    },
    linesScroll: {
      flex: 1,
      minWidth: 0,
      maxHeight: LINE_ROW * LINES_VISIBLE,
    },
    lineRow: {
      minHeight: LINE_ROW,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    lineRowMore: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.line,
    },
    lineText: {
      ...FIELD_METRICS,
      color: tokens.ink,
    },
    lineInput: {
      ...FIELD_METRICS,
      flex: 1,
      minWidth: 0,
      color: tokens.ink,
      padding: 0,
      margin: 0,
      backgroundColor: 'transparent',
    },
    lineRemove: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    lineRemoveGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    // Same stacking shape as `pickWrap` + `panel`: the row is raised, and the
    // menu RISES over the plus (owner, Todoist's shape) — the foot is the last
    // row, so a dropdown had nothing under it to open onto.
    moreWrap: { position: 'relative', flexShrink: 0, zIndex: 10 },
    moreButton: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
    },
    moreButtonOpen: { backgroundColor: tokens['accent-tint'] },
    moreGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens['ink-soft'],
    },
    moreGlyphOpen: { color: tokens['accent-deep'] },
    moreMenu: {
      position: 'absolute',
      bottom: 34,
      left: 0,
      zIndex: 3,
      minWidth: 180,
      flexDirection: 'column',
      gap: 2,
      padding: 6,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 12,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.14,
      shadowRadius: 24,
    },
    // ⚠️ IN FLOW ON THE PHONE, STANDING ON THE ⋯. A formSheet clips to its own
    // height, and a sheet one bar tall has no room for an absolute card above
    // it — so the card takes its own rows and the sheet grows up to hold it,
    // left edge over the ⋯ slot. No `Modal`: that would take the keyboard.
    moreMenuDown: { bottom: 'auto', top: 34 },
    moreMenuPhone: {
      position: 'relative',
      bottom: 0,
      alignSelf: 'flex-start',
      width: 'auto',
      minWidth: 200,
      // ⚠️ CLAMPED: at 320pt a 200pt card from the ⋯ slot ran off the right.
      maxWidth: '100%',
      marginLeft: Math.max(0, Math.min(BAR_PAD + BAR_SLOT * BAR.length, windowWidth - 200 - BAR_PAD)),
      marginBottom: 4,
    },
    moreMenuMobile: {
      position: 'relative',
      top: 0,
      left: 0,
      width: '100%',
      marginTop: 2,
    },
    moreOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 38,
      paddingInline: 10,
      borderRadius: 9,
    },
    moreOptionGlyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens.muted,
    },
    moreOptionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    // ⚠️ NO FIXED `height` ANY MORE (adversarial review, "larger" text size).
    // A `28` here was the field's height at the product's default text size
    // only; at "larger" (125%) `FIELD_METRICS.lineHeight` scales past it (28
    // to 35 by `remify()`, see that constant's own docblock) and the field
    // clipped its own text. `mirrorClip` below is the one child left in
    // normal flow — see ITS docblock — so its line box is what gives this
    // View its height now, at every text size.
    field: {
      position: 'relative',
      flex: 1,
      minWidth: 0,
    },
    // `.tasks-qa-input`/`.tasks-qa-mirror` share every metric to the pixel —
    // see the Blade's own warning above `.tasks-qa-input, .tasks-qa-mirror`
    // in `app-quick-add.css`, and `FIELD_METRICS` above.
    fieldLayer: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      ...FIELD_METRICS,
    },
    // ⚠️ THE MIRROR IS NOW TWO BOXES, AND THE OUTER ONE IS WHY THE MARKS
    // FOLLOW THE WORDS. A single-line field scrolls its own text horizontally
    // under the caret; the layer painting the coloured marks has to scroll
    // with it or every mark is drawn where its word USED to be — measured at
    // 344px on a sentence one and a half fields long, which puts every mark
    // off the box entirely. `box.ts:2557`/`:5262` answered that with
    // `mirror.scrollLeft = input.scrollLeft`, an imperative write Tier A has
    // no route to; the portable equivalent is a clip box that stays put and a
    // text inside it that MOVES — `transform: [{ translateX }]`, which is a
    // real React Native transform step, against a real React Native
    // `overflow: 'hidden'`.
    //
    // ⚠️ `flexDirection: 'row'` IS LOAD-BEARING AND IS NOT DECORATION. The
    // text inside has to be as wide as the SENTENCE, not as wide as the field,
    // or translating it merely slides an already-clipped copy sideways. A
    // `View` is a flex box, and a flex item with `flexShrink: 0` takes its
    // max-content width and overflows its parent — which is exactly the box
    // the clip above then reveals one field-width of.
    // ⚠️ NO LONGER `styles.fieldLayer` — the absolute stretch that used to put
    // this box exactly over `field`'s fixed `height: 28` (adversarial review).
    // Left in NORMAL FLOW instead, this is the one child whose line box sets
    // `field`'s own height, so the field grows with `FIELD_METRICS.lineHeight`
    // at every text size rather than clipping past a constant. `position:
    // 'relative'` gives `hintText`'s own `position: 'absolute'` a box to
    // anchor to that is this one, not a stretched ancestor.
    mirrorClip: {
      position: 'relative',
      zIndex: 0,
      overflow: 'hidden',
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    // ⚠️ NO `numberOfLines={1}` ANY MORE, AND THAT IS PART OF THE SAME FIX.
    // react-native-web's own `textOneLine` is `maxWidth: '100%'` +
    // `overflow: hidden` + `white-space: nowrap`, and the first of those
    // three caps this text at the FIELD's width, which is the one thing it
    // must not be. Dropping it also hands back `white-space: pre-wrap` (the
    // package's default for `Text`), so runs of spaces are preserved by the
    // renderer as well as by `preserveSpaces()` above — the two agree, where
    // `nowrap` collapsed them and `preserveSpaces()` alone had to stand
    // against it. Clipping is the box above's job now; nothing is lost.
    hintText: {
      ...FIELD_METRICS,
      position: 'absolute',
      left: 0,
      right: 0,
    },
    mirrorText: {
      flexShrink: 0,
      color: 'transparent',
      ...FIELD_METRICS,
    },
    inputLayer: {
      zIndex: 1,
      color: tokens.ink,
      backgroundColor: 'transparent',
    },
    linkChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      maxWidth: 144,
      paddingTop: 2.4,
      paddingBottom: 2.4,
      paddingLeft: 7.2,
      paddingRight: 4.8,
      borderRadius: 999,
      backgroundColor: tokens['paper-deep'],
    },
    // ⚠️ FINDING 2 — `1.5×`, NOT THE BUTTON/ICON RATIO. This file's own top
    // docblock states the rule half right: form controls and icons do NOT
    // inherit `line-height`, but `<p>`, `<span>`, `<li>` and `<div>` DO — and
    // the Blade's link chip was a `<span>` (`quick-add.blade.php:85`) with no
    // `line-height` rule of its own in `app-quick-add.css`, so it inherited the
    // body's `1.5` like any other paragraph text. An earlier draft applied
    // this tree's BUTTON ratio (~1.125×, `fontSize × 1.125`) here instead,
    // which is the inversion finding 2 names — same mistake repeated at every
    // site below carrying this comment.
    linkChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: '600',
      color: tokens['ink-soft'],
      lineHeight: 17.76,
    },
    headIconButton: {
      paddingBlock: 1.6,
      paddingInline: 3.2,
    },
    headGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 17.1,
      color: tokens.faint,
    },
    headGlyphSet: {
      color: tokens.accent,
    },
    // `.tasks-qa-note` (`app-quick-add.css:159-164`, before that file's
    // round 6, 2026-09-18 deletion — the line is history).
    note: {
      paddingTop: 0,
      paddingRight: 16,
      paddingBottom: 12,
      paddingLeft: 39.6,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    noteMobile: {
      paddingTop: 4,
      paddingRight: 20,
      paddingBottom: 16,
      paddingLeft: 20,
    },
    noteInput: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: '400',
      // ⚠️ 1.5, EXPLICIT — same override, same reason as the sentence field.
      lineHeight: 21,
      color: tokens.ink,
      // Finding 6 — the ceiling half of `growNote()`'s clamp. See
      // `NOTE_MAX`'s own docblock for what is and is not reproduced.
      maxHeight: NOTE_MAX,
    },
    // The floor while blurred and empty — `.tasks-qa-note-input`'s own CSS
    // default, and `shutNote()`'s target.
    noteInputCollapsed: {
      minHeight: NOTE_COLLAPSED,
    },
    // The floor from focus onward, or the moment there is anything to keep —
    // `growNote()`'s own `Math.max(note.scrollHeight, NOTE_MIN)`.
    noteInputGrown: {
      minHeight: NOTE_MIN,
    },
    // One chip per parse mark, each with its "Keep as text" ✕ — the way out of
    // a token the parser took (or a sigil the reader wrote and no longer wants).
    marks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5.6,
      paddingTop: 1.6,
      paddingRight: 16,
      paddingBottom: 8,
      paddingLeft: 16,
    },
    // The suggestions sit in flow, never absolute: the Mine scroller and the
    // quick window's fit() would clip or miss a popover.
    suggestions: {
      paddingBlock: 5.6,
      paddingInline: 5.6,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    suggestionsHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: '700',
      lineHeight: 17.76,
      color: tokens.muted,
      paddingBlock: 2.4,
      paddingInline: 8.8,
    },
    suggestion: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      paddingBlock: 7.2,
      paddingInline: 8.8,
      borderRadius: 9,
    },
    suggestionText: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      color: tokens.ink,
    },
    suggestionHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      color: tokens.muted,
    },
    files: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5.6,
      paddingTop: 1.6,
      paddingRight: 16,
      paddingBottom: 8,
      paddingLeft: 16,
    },
    fileChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      maxWidth: 224,
      paddingTop: 2.4,
      paddingBottom: 2.4,
      paddingLeft: 7.2,
      paddingRight: 4.8,
      borderRadius: 999,
      backgroundColor: tokens['paper-deep'],
    },
    // Finding 2 — see `linkChipText`'s own comment above.
    fileChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: '600',
      lineHeight: 17.76,
      color: tokens['ink-soft'],
    },
    status: {
      paddingBlock: 9.6,
      paddingInline: 16,
      backgroundColor: tokens['brick-tint'],
    },
    // Finding 8 — the Blade's own `.tasks-qa-status[hidden] { display: none }`
    // (`app-quick-add.css:774`, before that file's round 6, 2026-09-18
    // deletion — the line is history), applied to a permanently-mounted live region
    // instead of standing in for not rendering it at all. See the `View`'s
    // own docblock below.
    statusHidden: {
      display: 'none',
    },
    statusQuiet: {
      backgroundColor: tokens['surface-2'],
    },
    // Split-paste offer (quiet + undo, no open). Surface-2 + muted hid
    // "Make N tasks instead" under the orange Add button.
    statusAsk: {
      backgroundColor: tokens['accent-tint'],
    },
    statusDone: {
      backgroundColor: tokens['forest-tint'],
    },
    // Finding 2 — the Blade's `<p role="status">` (`quick-add.blade.php:184`)
    // carried no `line-height` rule, so it inherited the body's `1.5` like any
    // other paragraph. Measured before this fix: the whole band painted
    // 33.6px tall where the Blade's was 38.4 (`9.6` padding × 2 + `14.4`, the
    // wrong 1.125× line-height, instead of `9.6 × 2 + 19.2`).
    statusText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.brick,
    },
    statusTextQuiet: {
      color: tokens.muted,
    },
    statusTextAsk: {
      color: tokens.ink,
    },
    statusTextDone: {
      color: tokens.forest,
    },
    // Finding 2 — `.tasks-qa-open-task`/the undo control are `font: inherit`
    // in the Blade (`app-quick-add.css:797`, before that file's round 6,
    // 2026-09-18 deletion — the line is history), which inherits the SAME `<p>`'s
    // 1.5 line-height this status text now states explicitly.
    statusAction: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: '700',
      textDecorationLine: 'underline',
      color: 'inherit',
    },
    statusActionAsk: {
      color: tokens['accent-deep'],
    },
    // `.tasks-qa-foot` (`app-quick-add.css:390`, before that file's round 6,
    // 2026-09-18 deletion — the line is history) — raised over the note/files/menu/status
    // bands beneath it whenever a panel is open. See this file's own top
    // docblock: the ROW is raised, never the popup.
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 9.6,
      paddingInline: 12,
      position: 'relative',
      zIndex: 0,
    },
    footMobile: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 12,
      paddingTop: 14,
      paddingRight: 16,
      paddingBottom: 20,
      paddingLeft: 16,
    },
    footRaised: {
      zIndex: 5,
    },
    pickersRow: {
      flexDirection: 'row',
      // ⚠️ WRAP, NO `minWidth: 0` ANYWHERE BELOW — the pill-clipping fix.
      // See this file's own top docblock.
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
      flex: 1,
      marginRight: 'auto',
    },
    pickersRowMobile: {
      flex: 0,
      width: '100%',
      gap: 8,
    },
    pickWrap: {
      position: 'relative',
    },
    pickWrapMobile: {
      width: '48%',
    },
    pickWrapPanelMobile: {
      width: '100%',
    },
    pick: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingTop: 4.8,
      paddingBottom: 4.8,
      paddingLeft: 8.8,
      paddingRight: 8.8,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 999,
      backgroundColor: tokens.surface,
    },
    pickMobile: {
      justifyContent: 'flex-start',
      minHeight: 42,
      paddingTop: 9,
      paddingBottom: 9,
      paddingLeft: 12,
      paddingRight: 12,
    },
    // ⚠️ FINDING 5 — `[aria-expanded="true"]` (`app-quick-add.css:502-506`,
    // before that file's round 6, 2026-09-18 deletion — both line numbers in
    // this comment are now history):
    // the one that is OPEN reads as pressed, which is what says the panel
    // below belongs to it. Measured before this fix: background and border
    // were identical open and shut, on every `qa--panel-*.png`. Placed BEFORE
    // `pickSet`/`pickSetLabel`/`pickSetSection` in the style arrays below, on
    // purpose — the stylesheet declared `.is-set` AFTER `[aria-expanded]`
    // (`:515`, after `:502`), so at equal specificity a pill that is BOTH set
    // and open stays the SET colour, cascade order decides it, and putting
    // `pickOpen` first in the array reproduces exactly that: a later entry in
    // a `@piju/ui` style array wins, the same as a later rule in a
    // stylesheet.
    pickOpen: {
      backgroundColor: tokens['accent-tint'],
      borderColor: tokens.accent,
    },
    // ⚠️ ONE ACCENT FOR "SET", EVERY PICKER (owner, 2026-09-23 — TickTick's
    // bar, Todoist's chips): the outline stays, the glyph takes the accent.
    // The per-kind gold/forest/paper fills are the MIRROR's marks' colours and
    // stay there.
    pickGlyphSet: {
      color: tokens.accent,
    },
    pickGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.98,
      // ⚠️ NO EXPLICIT lineHeight — see this file's own top docblock: a
      // pill's own text carries no `line-height` rule in the stylesheet.
      color: tokens.muted,
    },
    // `.tasks-qa-pick[aria-expanded="true"] > i { color: inherit; }`.
    pickGlyphOpen: {
      color: tokens['accent-deep'],
    },
    pickText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    pickTextOpen: {
      color: tokens['accent-deep'],
    },
    pickTextSet: {
      color: tokens.ink,
    },
    // The phone's chips under the title — the same pill, set by definition.
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      paddingTop: 2,
      paddingBottom: 10,
      paddingInline: 20,
    },
    phonePanel: {
      width: 'auto',
      marginInline: 12,
      marginBottom: 6,
    },
    // ⚠️ THE DESTINATION'S FILTER RAISES THE KEYBOARD, and at 470 the sheet
    // outgrew the room above it and put the bar under the keys. Its list
    // scrolls inside (`BoardPanel`'s own root shrinks), so a lower cap costs
    // rows, never reach.
    phonePanelBoard: {
      maxHeight: 300,
    },
    // ⚠️ NO BOTTOM PADDING TO SPEAK OF: this row sits ON the keyboard, and
    // `CaptureSheet` takes iOS's own home-indicator pad back while it is up.
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingInline: BAR_PAD,
      paddingTop: 4,
      paddingBottom: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.line,
      position: 'relative',
      zIndex: 0,
    },
    barSlot: {
      width: BAR_SLOT,
      height: BAR_SLOT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    barSlotOpen: {
      backgroundColor: tokens['accent-tint'],
    },
    barGap: {
      flex: 1,
    },
    send: {
      width: 36,
      height: 36,
      marginRight: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      backgroundColor: tokens.accent,
    },
    // Muted, not dead — the same rule as `goDisabled`, see the `go` button. Still
    // the accent circle, faded: a grey one read as no button at all (owner, 2026-10-01).
    sendDisabled: {
      opacity: 0.4,
    },
    // ⚠️ PANELS-AGENT FINDING 1 — `overflowY: 'auto'`, MATCHING
    // `app-quick-add.css:552-566`'s own `overflow-y: auto` on
    // `.tasks-qa-panel` (that file was deleted in round 6, 2026-09-18; the
    // line range is history). Measured with 16 boards before this fix: the last
    // row's bottom edge sat 208px past the panel's own bottom edge — a
    // `maxHeight` with no `overflow` clips nothing, so the content simply
    // spilled out unclipped and unreachable rather than scrolling. Checked
    // against every panel this wraps (`BoardPanel.tsx`'s own top docblock,
    // "FINDING 1": no `position: 'absolute'`, `'fixed'` or `'sticky'`
    // descendant anywhere in its output, so a scroll box here clips nothing
    // it should not) before adding it.
    //
    // ⚠️ AND THE DESTINATION PANEL'S FILTER FIELD DOES NOT SCROLL AWAY WITH
    // ITS ROWS, THOUGH THIS SCROLLER WOULD TAKE IT WITH THEM IF IT REACHED IT.
    // The Blade pinned that field over the same scroll with
    // `.tasks-qa-panel-filter { position: sticky; top: 0; }`, which
    // `@piju/ui`'s `StyleSheet.create` refuses outright (`position: 'sticky'`
    // is in `REFUSED_VALUES`) — so `BoardPanel.tsx` answers it by structure
    // instead: the field in plain flow, a `ScrollView` under it holding the
    // rows, and a root that is `flexShrink: 1, minHeight: 0` so the cap above
    // squeezes THAT root and the scroller inside it gives. No prop, no
    // render-prop and no contract change on `BoardPanelProps` was needed, and
    // none was added; this wrapper composes `<BoardPanel>` exactly as it
    // composes the other four. Read that file's own top docblock, "FINDING 1",
    // for the argument from its side.
    //
    // ⚠️ SO THE TWO SCROLLERS DO NOT FIGHT, AND THAT WAS MEASURED RATHER THAN
    // REASONED — real Chrome, the real box, 2026-09-18. At 16 boards this
    // panel sits at its 470px cap with `scrollHeight === clientHeight` (468 /
    // 468) and a `scrollTop` that never leaves 0, while the inner scroller
    // runs 576 over 418 and carries the wheel; the field's own top stays at
    // 180.3px through every one of those 158px. At 40 boards the inner one
    // runs 1443 over 418 and the field still does not move. Drop
    // `BoardPanel.tsx`'s two root properties and it inverts: THIS box scrolls
    // 1025px, the inner one never scrolls at all, and the field leaves the
    // panel entirely (top 180.3 → -844.8). Every test in both suites stays
    // green through that, which is why `QuickAddBox.test.tsx` now names the
    // pair — see "the destination panel is composed to scroll from the inside"
    // there.
    panel: {
      position: 'absolute',
      top: 27.2,
      left: 0,
      zIndex: 3,
      minWidth: 220,
      maxWidth: 320,
      maxHeight: 470,
      overflowY: 'auto',
      padding: 8,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 12,
      backgroundColor: tokens.surface,
    },
    panelMobile: {
      position: 'relative',
      top: 0,
      left: 0,
      width: '100%',
      maxWidth: '100%',
      marginTop: 2,
    },
    // ⚠️ PANELS-AGENT FINDING 3 — `.tasks-qa-panel--date { width: 300px }`
    // (`app-quick-add.css:585`, before that file's round 6, 2026-09-18
    // deletion — the line is history) is stated on the SAME element that carries
    // the padding and border above, so a `width` here (which already
    // includes them, the same box this wrapper always draws) is the matching
    // override — not a width stated on `DatePanel.tsx`'s own root, which
    // would sit INSIDE this padding and land at 318px, not 300.
    panelDate: {
      width: 300,
    },
    go: {
      // ⚠️ `row`, AND NOT BECAUSE OF WIDTH. A react-native-web `View` is
      // `flexDirection: 'column'` by default, so the chord stacked UNDER the
      // word at every width — "Add task" on one line and "⌘↵" on the next —
      // where `.tasks-qa-go` is an inline-flex row. Nothing measured it: the
      // button's own width and height both looked reasonable, and the only
      // evidence was the picture.
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
      borderRadius: 9,
      paddingTop: 6.7,
      paddingBottom: 6.7,
      paddingLeft: 15.2,
      paddingRight: 15.2,
      backgroundColor: tokens.accent,
    },
    action: {
      flexShrink: 0,
    },
    actionMobile: {
      width: '100%',
      paddingTop: 4,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
    goMobile: {
      justifyContent: 'center',
      width: '100%',
      minHeight: 46,
    },
    goDisabled: {
      opacity: 0.5,
    },
    goText: {
      fontFamily: tokens['font-sans'],
      fontWeight: '700',
      fontSize: 13.44,
      color: tokens['on-accent'],
    },
    keys: {
      marginLeft: 7.2,
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      fontWeight: '600',
      opacity: 0.72,
      color: tokens['on-accent'],
    },
    drop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 3,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5.6,
      borderRadius: 16,
      borderWidth: 2,
      // `border: 2px dashed` — the dash is the whole signal that this is a
      // drop target rather than a panel, and a shorthand port that reads the
      // width and the colour drops it in silence.
      borderStyle: 'dashed',
      borderColor: tokens.accent,
      backgroundColor: tokens.surface,
      padding: 16,
    },
    dropGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 25.6,
      color: tokens.accent,
    },
    // Finding 2 — the drop overlay's two lines are `<span>`s
    // (`quick-add.blade.php:290-291`) with no `line-height` rule, same as the
    // chips and the status line above.
    dropLead: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.72,
      fontWeight: '700',
      lineHeight: 22.08,
      color: tokens.ink,
      textAlign: 'center',
    },
    dropSub: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
      textAlign: 'center',
    },
    // ⚠️ `padding: 0`, MATCHING THE BLADE EXACTLY — `app-quick-add.css:248-256`
    // (deleted in round 6, 2026-09-18; the line range is history) carried this
    // own comment: "Padding would move every character after it. The box is
    // grown with a shadow instead, which paints outside the layout" (a
    // `box-shadow: 0 0 0 2px` ring, spread but no blur). Measured before this
    // fix: `paddingHorizontal: 1` cost 2px of width per mark — invisible on
    // one mark, 8px of rightward drift by the fifth mark in a sentence, 10px
    // by the Blade's own placeholder example.
    //
    // DISCLOSED, NOT REPRODUCED — `ColourDot.tsx`'s own `dotHovered` docblock
    // is the precedent and the argument, read in full there: `@piju/ui`'s
    // style guard refuses `boxShadow` outright (`packages/ui/style.ts`'s own
    // `REFUSED` table), and the `shadowColor`/`shadowOffset`/`shadowRadius`/
    // `shadowOpacity` quartet it allows in its place exposes only BLUR, with
    // no spread control — it can paint a soft halo, never this rule's crisp,
    // uniformly-offset ring, and a run of inline `Text` marks has no border to
    // grow the way a fixed-size dot can either (see that same docblock's
    // `border*` fallback and why it does not apply here: any padding OR
    // border added to an inline mark, however placed, is exactly the layout
    // cost measured above). What is fixed is the regression that is
    // MEASURABLE — the drift — by matching the Blade's own `padding: 0`; what
    // is left undrawn is the 2px glow that cost the Blade no width at all.
    mark: {
      backgroundColor: tokens['paper-deep'],
      borderRadius: 4,
      paddingHorizontal: 0,
    },
    markDate: {
      backgroundColor: tokens['gold-tint'],
    },
    markAssignee: {
      backgroundColor: tokens['accent-tint'],
    },
    markLabel: {
      backgroundColor: tokens['forest-tint'],
    },
    markPriority: {
      backgroundColor: tokens['brick-tint'],
    },
    markRepeat: {
      backgroundColor: tokens['gold-tint'],
    },
    markPending: {
      backgroundColor: 'transparent',
      borderBottomWidth: 2,
      borderBottomColor: tokens.accent,
    },
  });

  /**
   * ⚠️ THE CARET THIS REPORTS IS `null`, AND THE CONTAINER FILLS IT IN.
   * `@piju/ui`'s `TextInput` hands back the text alone — `onChangeText` has no
   * selection in it — and `QuickAddBoxProps.caret`'s own docblock is where the
   * answer lives: the container reads `selectionStart` off the real field on
   * every change and supplies it as a prop. A `null` here is this file saying
   * "I do not know", never "there is no caret".
   */
  const handleChangeValue = (text: string): void => {
    lastSentence.current = text;
    props.onChangeValue(text, null);
  };

  const handleChangeNote = (text: string): void => {
    lastNote.current = text;
    props.onChangeNote(text);
  };

  const togglePanel = (name: Exclude<QuickAddPanel, null>): void => {
    if (name === 'date' && phone && props.onOpenDue) {
      props.onOpenDue();

      return;
    }

    props.onOpenPanel(props.panel === name ? null : name);
  };

  // Measured on mount and again on every press (the dialog may have moved);
  // the open itself never waits for the answer.
  const measureMore = (): void => {
    moreWrapRef.current?.measureInWindow?.((_x, y) => setMoreDown(y < moreActions.length * MORE_ROW + 16));
  };

  const toggleMore = (): void => {
    if (props.panel !== 'more') measureMore();
    togglePanel('more');
  };

  const markStyle = (kind: string): StyleProp => {
    if (kind === 'date' || kind === 'time' || kind === 'duration' || kind === 'reminder') return [styles.mark, styles.markDate];
    if (kind === 'assignee') return [styles.mark, styles.markAssignee];
    if (kind === 'label' || kind === 'new-label') return [styles.mark, styles.markLabel];
    if (kind === 'priority') return [styles.mark, styles.markPriority];
    if (kind === 'repeat') return [styles.mark, styles.markRepeat];

    return [styles.mark];
  };

  const runs = mirrorRuns(props.value, parsed?.marks ?? [], parsed?.pending ?? null);

  /** What a mark's chip says: the words as typed, but a reminder is spelt out by its own label. */
  const markSaid = (mark: Mark): string => {
    if (mark.kind !== 'reminder') return props.value.slice(mark.start, mark.end);

    const when = typeof mark.value === 'number'
      ? durationLabel(mark.value, { hour: labels.durationUnitHour, minute: labels.durationUnitMinute })
      : String(mark.value);

    return labels.reminderChip.replace(':when', when);
  };
  const markList = parsed?.marks ?? [];
  // ⚠️ THE PHONE'S PILLS SAY THE SAME TOKENS, so there a typed one is drawn as
  // its ✕ chip and the pill it duplicates goes; a picked value keeps its pill.
  const typedPill = (name: string): boolean => phone && markList.some((mark) => (PILL_KINDS[name] ?? []).indexOf(mark.kind) !== -1);

  const manyLines = (props.lines?.length ?? 0) > 1;
  const taskCount = (props.lines ?? []).filter((line) => line.trim() !== '').length;
  const noteVisible = !manyLines && (noteExpanded || props.note !== '');
  const submitDisabled = props.sending || (
    manyLines
      ? taskCount === 0
      : parsed === null || parsed.title === ''
  );
  // Paste-many opt-out: only while the multi draft is open — not every
  // quiet+undo status (e.g. promote-note from sayNoName).
  const splitOffer =
    manyLines
    && props.status !== null
    && props.status.tone === 'quiet'
    && props.status.undo != null
    && props.status.open == null;

  const dueTime = parsed?.dueTime ?? null;
  const dueDuration = parsed?.dueDuration ?? null;

  const chooseMore = (name: typeof MORE_ACTIONS[number]['name']): void => {
    if (name === 'note') {
      focusNote.current = true;
      skipRefocus.current = true;
      setNoteExpanded(true);
      props.onOpenPanel(null);

      return;
    }

    if (name === 'attachment') {
      skipRefocus.current = true;
      props.onOpenFilePicker?.();
      props.onOpenPanel(null);

      return;
    }

    // Repeat is the date panel's third layer; open straight onto it.
    if (name === 'repeat') {
      props.onOpenPanel('date');
      props.onOpenWhen('repeat');

      return;
    }

    // ⚠️ NO ASSIGNEE PANEL EXISTS — the `@` sigil's menu IS the roster, so the
    // row writes the sigil and the caret after it, and that menu opens.
    if (name === 'assignee') {
      // "Buy @" already has its sigil — never a second one.
      const written = props.value.endsWith('@') ? props.value
        : props.value === '' || props.value.endsWith(' ') ? `${props.value}@` : `${props.value} @`;

      // The new `value` coming back remounts the field (the reset key above);
      // an unchanged one does not, so the field is focused here instead.
      focusNextField.current = written !== props.value;
      if (written === props.value) sentenceInputRef.current?.focus();
      props.onOpenPanel(null);
      props.onChangeValue(written, written.length);

      return;
    }

    props.onOpenPanel(name);
  };

  // Priority rides the phone's bar; Assignee needs somebody to assign.
  // ⚠️ MANY LINES: THE SENTENCE IS GONE, so there is no `@` to write, and no note.
  const moreActions = MORE_ACTIONS.filter((action) =>
    !(phone && action.name === 'priority')
    && (action.name !== 'assignee' || (props.people.length > 0 && !manyLines))
    && !(manyLines && action.name === 'note')
    && (action.name !== 'attachment' || props.onOpenFilePicker !== undefined));

  // ⚠️ THE PERSONAL SPACE IS THE DEFAULT, SO ITS BAR ICON STAYS GREY — any
  // other destination was chosen (or opened over) and lights it.
  // ⚠️ THE DEFAULT IS THE ENGINE'S TO NAME — the page's own board on a board
  // page, not always the personal space.
  const boardLit = props.destination !== null && !props.destinationIsDefault;

  // One panel's card — hung under its pill on the web and the desktop, in flow
  // over the bar on the phone. Same body, same ids, wherever it is drawn.
  const panelView = (name: Exclude<QuickAddPanel, null | 'more'>): React.ReactElement => (
    <View
      id={ariaId(`panel-${name}`)}
      role="group"
      accessibilityLabel={pillWords[name]}
      style={[styles.panel, name === 'date' && styles.panelDate, mobile && styles.panelMobile, phone && styles.phonePanel, phone && name === 'board' && styles.phonePanelBoard]}
      testID={id(`panel-${name}`)}
    >
      {name === 'date' && (
        <DatePanel
          labels={labels}
          icon={props.icon}
          month={props.month}
          monthLabel={props.monthLabel}
          cells={props.cells}
          weekdays={props.weekdays}
          dueDate={parsed?.dueDate ?? null}
          dueTime={dueTime}
          dueDuration={dueDuration}
          // ⚠️ THE PARSE'S OWN FLAG, NEVER GUESSED FROM A REPEAT
          // RULE — see `DatePanelProps.dueDateImplied`. `false`
          // before the first parse is what an unparsed sentence
          // means: no date at all, so nothing is implied.
          dueDateImplied={parsed?.dueDateImplied ?? false}
          repeatRule={parsed?.repeat ?? null}
          // ⚠️ STRAIGHT THROUGH, NEVER COMPUTED HERE. This file
          // holds `value` and `parsed.marks`, so it CAN slice the
          // sentence — and an earlier draft did, and was wrong for
          // every rule the panel's own five rows can tick: those
          // read as a translated label in `box.ts`, not as the
          // reader's own words, and the label is a `js`-group word
          // no Tier A file can reach. `QuickAddBoxProps.repeatText`
          // carries that decision already made.
          repeatText={props.repeatText}
          when={props.when}
          timeFaces={timeFaces()}
          timeFormat={props.timeFormat}
          lengths={lengthsFrom(dueTime)}
          // The box owns the words — `DatePanelProps.lengthLabel`.
          // They arrive on the bundle like every other word in
          // this box; `durationLabel()` takes them as a required
          // argument precisely so no Tier A file invents `h`/`m`.
          lengthLabel={(minutes) => durationLabel(minutes, {
            hour: labels.durationUnitHour,
            minute: labels.durationUnitMinute,
          })}
          onOpenWhen={props.onOpenWhen}
          onStepMonth={props.onStepMonth}
          onPickDay={props.onPickDay}
          onPickQuickDay={props.onPickQuickDay}
          onPickTime={props.onPickTime}
          onPickLength={props.onPickLength}
          onPickRepeat={props.onPickRepeat}
          onClearDate={props.onClearDate}
        />
      )}
      {name === 'priority' && (
        <PriorityPanel
          labels={labels}
          chosen={parsed?.priority ?? null}
          onPick={props.onPickPriority}
          icon={props.icon}
          testID={id('panel-priority-body')}
        />
      )}
      {name === 'label' && (
        <LabelPanel
          labels={labels}
          known={props.vocabularyKnown}
          available={props.availableLabels}
          chosen={parsed?.labels ?? []}
          onToggle={props.onToggleLabel}
          icon={props.icon}
          testID={id('panel-label-body')}
        />
      )}
      {name === 'section' && (
        <SectionPanel
          labels={labels}
          known={props.vocabularyKnown}
          sections={props.sections}
          chosen={parsed?.section ?? null}
          onPick={props.onPickSection}
          icon={props.icon}
          testID={id('panel-section-body')}
        />
      )}
      {name === 'board' && (
        <BoardPanel
          labels={labels}
          groups={props.boardGroups}
          chosen={props.destination}
          filter={boardFilter}
          onChangeFilter={setBoardFilter}
          onPick={props.onPickBoard}
          icon={props.icon}
          testID={id('panel-board-body')}
        />
      )}
    </View>
  );

  const pillSet = (name: Exclude<QuickAddPanel, null | 'more'>): boolean =>
    name === 'board' ? boardLit : pillSaid[name] !== null;

  /**
   * One picker pill — Todoist's chip: an outline, the glyph, the word; the
   * glyph takes the accent once set. The desktop and the web draw it on the
   * foot, the phone as a chip under the title. No chevron: `aria-haspopup`
   * already says it opens something, and the chip reads as a value.
   */
  const pill = (name: Exclude<QuickAddPanel, null | 'more'>, glyph: string, test: string): React.ReactElement => (
    <Pressable
      key={test}
      role="button"
      aria-haspopup="true"
      accessibilityState={{ expanded: props.panel === name }}
      aria-controls={ariaId(`panel-${name}`)}
      onPress={() => togglePanel(name)}
      style={[
        styles.pick,
        mobile && !phone && styles.pickMobile,
        props.panel === name && styles.pickOpen,
      ]}
      testID={id(test)}
    >
      <Text style={[styles.pickGlyph, pillSet(name) && styles.pickGlyphSet, props.panel === name && styles.pickGlyphOpen]}>
        {props.icon(glyph, { color: pillSet(name) ? tokens.accent : tokens.muted, size: 13 })}
      </Text>
      <Text
        numberOfLines={1}
        style={[
          styles.pickText,
          pillSet(name) && styles.pickTextSet,
          props.panel === name && styles.pickTextOpen,
        ]}
      >
        {pillSaid[name] ?? pillWords[name]}
      </Text>
    </Pressable>
  );

  const moreMenuView = (): React.ReactElement => (
    <View id={ariaId('more-menu')} testID={id('more-menu')} style={[styles.moreMenu, moreDown && styles.moreMenuDown, mobile && styles.moreMenuMobile, phone && styles.moreMenuPhone]}>
      {moreActions.map((action) => (
        <Pressable
          key={action.name}
          role="button"
          onPress={() => chooseMore(action.name)}
          // ⚠️ THE DROP HINT LIVES HERE SINCE fa41efd7 moved the
          // paperclip into this menu — without it nothing says a
          // file can simply be dropped on the box.
          title={action.name === 'attachment' ? labels.filesHint : undefined}
          style={styles.moreOption}
          testID={id(`more-${action.name}`)}
        >
          <Text style={styles.moreOptionGlyph}>{props.icon(action.glyph, { color: tokens.muted, size: 18 })}</Text>
          <Text style={styles.moreOptionText}>{labels[action.label]}</Text>
        </Pressable>
      ))}
    </View>
  );

  return (
    <View testID={props.testID} style={[styles.root, mobile && styles.rootMobile]}>
      {/* `.tasks-qa-head` — quick-add.blade.php:62-136 */}
      <View style={[styles.head, manyLines && styles.headMany, mobile && styles.headMobile]}>
        {(() => {
          const titleField = (
            <View testID={id('field')} style={styles.field}>
              {/* ⚠️ THE CLIP BOX AND THE TEXT THAT MOVES INSIDE IT — the mirror's
                  answer to `box.ts:2557`/`:5262`'s `mirror.scrollLeft =
                  input.scrollLeft`. See `styles.mirrorClip` for why it is two
                  boxes and `styles.mirrorText` for why the inner one no longer
                  clamps itself to one line; `sentenceScrollLeft` for where the
                  number comes from. */}
              <View aria-hidden pointerEvents="none" testID={id('mirror-clip')} style={styles.mirrorClip}>
                {nativeHint ? (
                  <Text numberOfLines={1} style={[styles.hintText, { color: tokens.faint }]}>{placeholder}</Text>
                ) : null}
                <Text
                  testID={id('mirror')}
                  style={[
                    styles.mirrorText,
                    sentenceScrollLeft !== 0 && { transform: [{ translateX: -sentenceScrollLeft }] },
                  ]}
                >
                  {/* ⚠️ AN EMPTY SENTENCE STILL HOLDS ONE LINE: this text is
                      what gives `field` its height now, and an empty one is 0
                      tall — so was the absolute field over it, and the quick
                      window drew no field at all (owner). Zero-width. */}
                  {props.value === '' ? '\u200B' : null}
                  {runs.map((run) =>
                    run.kind !== null || run.pending ? (
                      <Text key={run.key} style={run.pending ? styles.markPending : markStyle(run.kind as string)}>
                        {run.text}
                      </Text>
                    ) : (
                      <Text key={run.key}>{run.text}</Text>
                    )
                  )}
                </Text>
              </View>

              <TextInput
                key={`sentence-${sentenceResetToken}`}
                ref={setSentenceRef}
                // First mount only, or a token write that replaced a FOCUSED
                // field — see `autoFocusSentence`'s own docblock above.
                autoFocus={autoFocusSentence}
                onFocus={() => { sentenceFocused.current = true; }}
                onBlur={() => { sentenceFocused.current = false; }}
                testID={id('input')}
                // ⚠️ THE HINT RIDES ALONG ON NATIVE (adversarial review): the
                // mirror draws it as a `Text` there (`nativeHint` above) and a
                // screen reader never sees that layer, so the placeholder it
                // replaces has to reach it some other way.
                accessibilityLabel={nativeHint ? `${labels.title}. ${placeholder}` : labels.title}
                placeholder={nativeHint ? undefined : placeholder}
                placeholderTextColor={tokens.faint}
                defaultValue={props.value}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                editable={!props.sending}
                // ⚠️ THE QUARTET `quick-add.blade.php:72-73` DRAWS, AND IT IS THE
                // ONLY THING THAT ANNOUNCES THE SIGIL MENU. Without it the `@`,
                // `#`, `/` and `>` completion list works with the keyboard and
                // does not exist for a screen reader — there is no landmark, no
                // "expanded", and nothing saying the field completes at all.
                // `aria-controls` names the menu's own root, which `QuickAddMenu`
                // renders as `${testID}-root` off the `testID` this box hands it
                // one line below — the same id, spelled from this side, and there
                // is a test that renders both and compares the two strings rather
                // than trusting this comment.
                role="combobox"
                aria-autocomplete="list"
                aria-controls={ariaId('menu-root')}
                // `drawMenu()`'s own pair: true the moment there are rows to show,
                // false when it empties (`box.ts:3853`, `:3910`).
                aria-expanded={props.options.length > 0}
                onChangeText={handleChangeValue}
                // ⚠️ THE MIRROR FOLLOWS THE WORDS FROM HERE. `@piju/ui`'s
                // `TextInputProps.onScroll` reports this field's own offsets as
                // two numbers; the clip box above moves its text by the first of
                // them. It is held in this component rather than pushed in by the
                // container — see that prop's own docblock for why this one is not
                // shaped like `caret`.
                onScroll={(offset) => setSentenceScrollLeft(offset.x)}
                // ⚠️ THE PRESS THAT UN-MATCHES A TOKEN, AND IT READS A CARET
                // RATHER THAN HIT-TESTING A MARK. The mirror above is
                // `pointerEvents="none"` and sits BEHIND this field, so no press
                // ever lands on a coloured span; what says which token was pressed
                // is the caret a plain press leaves behind — `box.ts`'s
                // `rejectMarkUnderCaret()`, and `QuickAddBoxProps.onRejectMark`'s
                // own docblock. `@piju/ui`'s `onPressCaret` stays silent for a
                // press that ended a drag across a range, which is the one case
                // `box.ts` guarded by hand before calling in.
                onPressCaret={props.onRejectMark}
                onSubmitEditing={props.onSubmit}
                style={[styles.fieldLayer, styles.inputLayer]}
              />
            </View>
          );

          if (!manyLines) {
            return titleField;
          }

          // ⚠️ PLAIN ROWS, NOT THE SENTENCE FIELD. The mirror+absolute layers
          // paint fine in the head; inside this ScrollView the first row's
          // text went invisible (empty to the eye, lines[0] still set). Same
          // uncontrolled+linesEpoch remount as every other row.
          return (
            <View style={styles.manyBlock}>
              <Text testID={id('many-title')} style={styles.manyTitle}>
                {labels.titleMany}
              </Text>
              <ScrollView style={styles.linesScroll} testID={id('lines')}>
                {props.lines!.map((line, index) => (
                  <View
                    key={`line-${props.linesEpoch}-${index}`}
                    style={[styles.lineRow, index > 0 && styles.lineRowMore]}
                    testID={id(`line-${index}`)}
                  >
                    <TextInput
                      key={`line-input-${props.linesEpoch}-${index}`}
                      ref={index === 0 ? setSentenceRef : undefined}
                      defaultValue={line}
                      // Row 0 keeps `labels.title` — Host's focus/caret find it.
                      // Rows 2+ must not share that name (stole focus).
                      accessibilityLabel={index === 0 ? labels.title : `${labels.title} ${index + 1}`}
                      placeholderTextColor={tokens.faint}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      editable={!props.sending}
                      onChangeText={(text) => (
                        index === 0
                          ? handleChangeValue(text)
                          : props.onChangeLine(index, text)
                      )}
                      onSubmitEditing={props.onSubmit}
                      style={styles.lineInput}
                    />
                    <Pressable
                      role="button"
                      accessibilityLabel={labels.removeLine}
                      onPress={() => props.onRemoveLine(index)}
                      style={styles.lineRemove}
                      testID={id(`line-remove-${index}`)}
                    >
                      <Text style={styles.lineRemoveGlyph}>{props.icon('fas fa-xmark')}</Text>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </View>
          );
        })()}

        {props.link !== null && (
          <View testID={id('link')} style={styles.linkChip}>
            <Text style={styles.linkChipText}>{props.icon('fas fa-link')}</Text>
            <Text numberOfLines={1} style={styles.linkChipText}>
              {props.link.title}
            </Text>
            <Pressable
              role="button"
              accessibilityLabel={labels.remove.replace(':name', props.link.title)}
              onPress={props.onDropLink}
              testID={id('link-drop')}
            >
              <Text style={styles.linkChipText}>{props.icon('fas fa-xmark')}</Text>
            </Pressable>
          </View>
        )}

        {props.filePicker}

        {/* ⚠️ THE BRIEF AND THE FILES COUNT AS SOMETHING TO THROW AWAY TOO —
            `box.ts:4240`'s own `drawClear()`: `input.value === '' &&
            noteText() === '' && state.files.length === 0`. Gating on
            `props.value` alone (as this read) left a box holding only a
            description, or only dropped files, with no clear button at
            all — and since closing keeps the draft, there was then no way to
            throw either away. `props.note` and `props.files` are already
            members of `QuickAddBoxProps`; `clearQuickAdd()` already empties
            all three, so this reads the predicate off props rather than
            recomputing a narrower one from `value` by itself. */}
        {(props.value !== '' || props.note !== '' || props.files.length > 0 || manyLines) && (
          <Pressable
            role="button"
            accessibilityLabel={labels.clear}
            title={labels.clear}
            onPress={props.onClear}
            style={styles.headIconButton}
            testID={id('clear')}
          >
            <Text style={styles.headGlyph}>{props.icon('fas fa-delete-left')}</Text>
          </Pressable>
        )}

        <Pressable
          role="button"
          accessibilityLabel={labels.close}
          onPress={props.onClose}
          style={styles.headIconButton}
          testID={id('close')}
        >
          <Text style={styles.headGlyph}>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      </View>

      {/* The description stays out of the composing surface until requested. */}
      {noteVisible && <View style={[styles.note, mobile && styles.noteMobile]}>
        {/* ⚠️ FINDING 6 — `sizesToContent` (`field-sizing: content`,
            `@piju/ui`'s own escape for exactly this, already proven at
            `Mast.tsx`) grows and shrinks the box with its OWN CONTENT with no
            `scrollHeight` read of any kind — Tier A has no DOM to read one
            from. `minHeight` supplies the one thing content-sizing cannot:
            `growNote()`'s FOCUS-gated floor (`NOTE_MIN` from focus or from
            having anything typed, `NOTE_COLLAPSED` only once both are false —
            see `noteFocused`'s own docblock); `maxHeight` is `noteInput`'s
            own `NOTE_MAX`. Measured before this fix: 42px empty, 42px at five
            lines — the browser's bare `<textarea>` default of two rows,
            because neither `rows` nor any height was ever stated. */}
        <TextInput
          key={`note-${noteResetToken}`}
          ref={setNoteRef}
          testID={id('note')}
          accessibilityLabel={labels.note}
          placeholder={labels.notePlaceholder}
          placeholderTextColor={tokens.faint}
          defaultValue={props.note}
          multiline
          editable={!props.sending}
          onChangeText={handleChangeNote}
          onFocus={() => setNoteFocused(true)}
          onBlur={() => setNoteFocused(false)}
          sizesToContent
          style={[
            styles.noteInput,
            noteFocused || props.note !== '' ? styles.noteInputGrown : styles.noteInputCollapsed,
          ]}
        />
      </View>}

      {/* ⚠️ A ✕ ON EVERY PARSE MARK, on every client (owner, 2026-10-12): the
          mirror is `pointerEvents: none` behind the field, so the words
          themselves can never be pressed, and a caret press reaches only the
          date, time, priority and repeat marks. A chip per mark, by `mark.key`,
          reaches all of them — the `#label` and `@person` included, whose own
          press must go on reopening their completion menu. */}
      {!manyLines && markList.length > 0 && (
        <View testID={id('marks')} style={styles.marks}>
          {markList.map((mark, index) => (
            <View key={mark.key} testID={id(`mark-${index}`)} style={styles.fileChip}>
              <Text numberOfLines={1} style={styles.fileChipText}>{markSaid(mark)}</Text>
              <Pressable
                role="button"
                accessibilityLabel={`${labels.keepText}: ${props.value.slice(mark.start, mark.end)}`}
                title={labels.keepText}
                onPress={() => props.onKeepAsText(mark.key)}
                testID={id(`mark-keep-${index}`)}
              >
                <Text style={styles.fileChipText}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* The reader's own finished tasks — never while a sigil menu has rows. */}
      {!manyLines && props.suggestions.length > 0 && props.options.length === 0 && (
        <View testID={id('suggestions')} style={styles.suggestions}>
          <Text style={styles.suggestionsHeading}>{labels.suggestionsHeading}</Text>
          {props.suggestions.map((one, index) => (
            <Pressable
              key={`${index}-${one.title}`}
              role="button"
              onPress={() => props.onPickSuggestion(index)}
              testID={id(`suggestion-${index}`)}
              style={styles.suggestion}
            >
              <Text numberOfLines={1} style={styles.suggestionText}>{one.title}</Text>
              {one.labelNames.length > 0 && (
                <Text numberOfLines={1} style={styles.suggestionHint}>{one.labelNames.map((name) => `#${name}`).join(' ')}</Text>
              )}
            </Pressable>
          ))}
        </View>
      )}

      {/* ⚠️ THE PHONE SAYS WHAT IS SET UNDER THE TITLE (owner): the bar's
          icons only light up, so the words live here, one tap from their
          panel — which is where each one is changed or cleared. */}
      {/* ⚠️ SET VALUES ONLY (owner): the default space says nothing. */}
      {phone && PICKS.some((one) => pillSet(one.name) && !typedPill(one.name)) && (
        <View testID={id('chips')} style={styles.chips}>
          {PICKS.filter((one) => pillSet(one.name) && !typedPill(one.name)).map((one) => pill(one.name, one.glyph, `chip-${one.name}`))}
        </View>
      )}

      {/* `.tasks-qa-files` — quick-add.blade.php:177 */}
      {props.files.length > 0 && (
        <View style={styles.files} testID={id('files')}>
          {props.files.map((file) => (
            <View key={file.key} style={styles.fileChip}>
              <Text style={styles.fileChipText}>{props.icon('fas fa-paperclip')}</Text>
              <Text numberOfLines={1} style={styles.fileChipText}>
                {file.name}
              </Text>
              <Pressable
                role="button"
                accessibilityLabel={labels.remove.replace(':name', file.name)}
                onPress={() => props.onRemoveFile(file.key)}
                testID={id(`file-remove-${file.key}`)}
              >
                <Text style={styles.fileChipText}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* the sigil menu — quick-add.blade.php:180 */}
      <QuickAddMenu
        options={props.options}
        active={props.activeOption}
        icon={props.icon}
        onAccept={props.onAcceptOption}
        onActivate={props.onActivateOption}
        labels={{ createLabel: labels.createLabel }}
        testID={id('menu')}
        // The sentence field's `aria-controls` names this, so the id has to
        // come from the same place the reference does — see `ariaId`.
        rootID={ariaId('menu-root')}
      />

      {/* `.tasks-qa-status` — quick-add.blade.php:184 */}
      {/* ⚠️ FINDING 8 — ALWAYS MOUNTED, NEVER CONDITIONAL. The Blade kept ONE
          `<p role="status" aria-live="polite">` in the DOM for the life of the
          dialog (`quick-add.blade.php:184`) and only ever toggled its `hidden`
          attribute and rewrote its text; a live region has to already be
          present, and already have been given a moment to register with
          assistive tech, BEFORE its text changes, or nothing is announced —
          that is what `aria-live` means. An earlier draft of this file
          mounted the `View` and its text TOGETHER, on the same render that
          first has something to say, which announces nothing: the region and
          its content arrive in the reader's tree in the same breath, with
          nothing "changing" from the screen reader's point of view. Hidden by
          `styles.statusHidden` (`display: none`, the Blade's own `[hidden]`
          rule) rather than by not rendering, exactly the swap `NotesView.tsx`
          and `TaskDetailView.tsx` already make for the same reason — see
          either one's own docblock on `display: 'none'` vs conditional
          rendering. */}
      <View
        role="status"
        testID={id('status')}
        style={[
          styles.status,
          props.status === null && styles.statusHidden,
          props.status?.tone === 'quiet' && !splitOffer && styles.statusQuiet,
          splitOffer && styles.statusAsk,
          props.status?.tone === 'done' && styles.statusDone,
        ]}
      >
          {/* ⚠️ `aria-live` LIVES HERE, NOT ON THE `View` ABOVE — `ViewProps`
              carries no such member (only `TextProps` does; checked against
              `packages/ui/primitives.tsx`). `role="status"` on the wrapper
              already implies `aria-live="polite"` per the ARIA spec, and this
              states it explicitly on the element that can actually say so,
              matching the Blade's own `role="status" aria-live="polite"`
              pair on one node as closely as this package's split props
              allow. */}
          <Text
            aria-live="polite"
            style={[
              styles.statusText,
              props.status?.tone === 'quiet' && !splitOffer && styles.statusTextQuiet,
              splitOffer && styles.statusTextAsk,
              props.status?.tone === 'done' && styles.statusTextDone,
            ]}
          >
            {/* Split offer: CTA first. Post-save keeps Open · Undo order. */}
            {splitOffer && props.status?.undo != null && (
              <Text
                onPress={props.status.undo.onPress}
                style={[styles.statusAction, styles.statusActionAsk]}
                testID={id('status-undo')}
              >
                {props.status.undo.label}
              </Text>
            )}
            {splitOffer && props.status?.text ? ' · ' : null}
            {props.status?.text ?? ''}
            {/* ⚠️ OPEN FIRST, THEN THE MIDDLE DOT, THEN UNDO — `announceSaved`
                at `box.ts:2054-2057` was `said + ' '`, `openControl()`, `' · '`,
                `undoControl()`, in that order. An earlier draft of this file
                drew undo first and no separator at all: two controls running
                into each other with the wrong one under the reader's hand. */}
            {!splitOffer && props.status?.open != null && (
              <Text
                href={props.status.open.href}
                onPress={props.status.open.onPress}
                style={styles.statusAction}
                testID={id('status-open')}
              >
                {' '}
                {props.status.open.label}
              </Text>
            )}
            {!splitOffer && props.status?.open != null && props.status?.undo != null && ' · '}
            {!splitOffer && props.status?.undo != null && (
              <Text
                onPress={props.status.undo.onPress}
                style={styles.statusAction}
                testID={id('status-undo')}
              >
                {props.status?.open === null || props.status?.open === undefined ? ' ' : ''}
                {props.status.undo.label}
              </Text>
            )}
          </Text>
      </View>

      {/* `.tasks-qa-foot` — quick-add.blade.php:197-270 */}
      {!phone && (
        <View
          testID={id('foot')}
          style={[styles.foot, mobile && styles.footMobile, props.panel !== null && styles.footRaised]}
        >
          <View testID={id('metadata')} style={[styles.pickersRow, mobile && styles.pickersRowMobile]}>
            <View
              ref={(node) => {
                const first = moreWrapRef.current === null && node !== null;

                moreWrapRef.current = node as unknown as typeof moreWrapRef.current;
                if (first) measureMore();
              }}
              testID={id('more-wrap')}
              style={styles.moreWrap}
            >
              <Pressable
                role="button"
                accessibilityLabel={labels.moreOptions}
                accessibilityState={{ expanded: props.panel === 'more' }}
                aria-controls={ariaId('more-menu')}
                onPress={toggleMore}
                style={[styles.moreButton, props.panel === 'more' && styles.moreButtonOpen]}
                testID={id('more')}
              >
                <Text style={[styles.moreGlyph, props.panel === 'more' && styles.moreGlyphOpen]}>
                  {props.icon('fas fa-plus')}
                </Text>
              </Pressable>
              {props.panel === 'more' && moreMenuView()}
            </View>

            {PICKS.filter((pick) => ALWAYS_PILLS.has(pick.name) || props.panel === pick.name || pillSaid[pick.name] !== null).map((pick) => (
              <View
                key={pick.name}
                testID={pick.name === 'board' ? id('destination') : undefined}
                style={[
                  styles.pickWrap,
                  // ⚠️ TWO-UP IS THE NARROW BROWSER'S LAYOUT, NOT THE PHONE'S. A
                  // native pill at 48% beside the `+` wraps the second one onto
                  // its own row, each nearly the sheet's width; there the pills
                  // size to their words and share one wrapping row.
                  mobile && Platform.OS === 'web' && styles.pickWrapMobile,
                  mobile && props.panel === pick.name && styles.pickWrapPanelMobile,
                ]}
              >
                {pill(pick.name, pick.glyph, `pick-${pick.name}`)}

                {props.panel === pick.name && panelView(pick.name)}
              </View>
            ))}
          </View>


          {/* ⚠️ NEVER `disabled`, AND NEVER `aria-disabled` EITHER — the
              Blade's own `.tasks-qa-go[aria-disabled="true"]` rule in
              `app-quick-add.css` says why: "MUTED, NOT DEAD, AND THE CURSOR IS
              THE DIFFERENCE… it keeps the pointer and keeps the click" — a
              press on an "empty" box is how `drawNameHint()` tells the reader
              every word they typed was eaten by a sigil. `@piju/ui` cannot
              draw that state: `TextProps['aria-disabled']`'s own docblock
              records that react-native-web upgrades ANY `aria-disabled` on an
              element that renders as a real `<button>` into the NATIVE
              `disabled` attribute too (`createDOMProps`'s "enhance with native
              semantics" branch), which removes it from the tab order and
              blocks the very click this button needs to keep. So this Pressable
              carries neither prop and stays a plain, always-clickable button;
              only the visual mute (`styles.goDisabled`) tracks `submitDisabled`.
              A screen reader is therefore not told the button is "unavailable"
              — a real loss, reported rather than hidden behind a native
              `disabled` that would have cost the click. */}
          <View testID={id('action')} style={[styles.action, mobile && styles.actionMobile]}>
            <Pressable
              role="button"
              title={labels.submitKeys}
              onPress={props.onSubmit}
              style={[styles.go, mobile && styles.goMobile, submitDisabled && styles.goDisabled]}
              testID={id('go')}
            >
              <Text style={styles.goText}>
                {manyLines
                  ? labels.addTasks.replace(':count', String(taskCount))
                  : labels.addTask}
              </Text>
            {/* ⚠️ DRAWN FROM `props.keysChord`, NOT LEFT EMPTY. The contract
                gained this member for exactly this control (`quickAddView.ts`'s
                own docblock on `QuickAddBoxProps.keysChord`): the Blade's span
                started empty and `box.ts:4324`'s `writeKeys()` filled it from a
                `navigator` read Tier A has no route to, so the container reads
                it instead and hands the finished glyph pair down — "⌘↵" or
                "Ctrl ↵". An earlier draft of this file rendered an always-empty
                `Text` here with a comment saying a host would fill it in; no
                host did, and every screenshot read "Add task" with no chord at
                all. Still present when `keysChord` is `''`, which draws nothing
                and matched the Blade's own first paint before `writeKeys()` had
                run. */}
              {!mobile && <Text style={styles.keys} testID={id('keys')}>{props.keysChord}</Text>}
            </Pressable>
          </View>
        </View>
      )}

      {/* The phone's foot — panels and the ⋯ card in flow over the bar, the
          bar on the keyboard. */}
      {phone && props.panel !== null && props.panel !== 'more' && panelView(props.panel)}
      {phone && props.panel === 'more' && moreMenuView()}
      {phone && (
        <View testID={id('bar')} style={[styles.bar, props.panel !== null && styles.footRaised]}>
          {BAR.map((item) => {
            const open = props.panel === item.name;
            // The control AND its value: "Due: Tomorrow", never just "Tomorrow".
            const said = pillSaid[item.name] !== null && pillSet(item.name) ? `${pillWords[item.name]}: ${pillSaid[item.name]}` : pillWords[item.name];
            const native = item.name === 'priority' ? props.barMenu?.({
              name: 'priority',
              label: said,
              glyph: item.glyph,
              lit: pillSet('priority'),
              testID: id('bar-priority'),
              items: [
                ...(['urgent', 'high', 'medium', 'low'] as const).map((rank) => ({
                  name: rank,
                  label: labels[PRIORITY_LABEL_KEY[rank]],
                  glyph: item.glyph,
                  chosen: parsed?.priority === rank,
                  onPress: () => props.onPickPriority(rank),
                })),
                { name: 'none', label: labels.clearPriority, glyph: item.glyph, chosen: !parsed?.priority, onPress: () => props.onPickPriority(null) },
              ],
            }) : null;

            if (native) return <React.Fragment key={item.name}>{native}</React.Fragment>;

            return (
              <Pressable
                key={item.name}
                role="button"
                aria-haspopup="true"
                accessibilityLabel={said}
                accessibilityState={{ expanded: open }}
                aria-controls={ariaId(`panel-${item.name}`)}
                onPress={() => togglePanel(item.name)}
                style={[styles.barSlot, open && styles.barSlotOpen]}
                testID={id(`bar-${item.name}`)}
              >
                {props.icon(item.glyph, { size: 22, color: pillSet(item.name) || open ? tokens.accent : tokens.muted })}
              </Pressable>
            );
          })}
          {props.barMenu?.({
            name: 'more',
            label: labels.moreOptions,
            glyph: 'fas fa-ellipsis',
            lit: false,
            testID: id('more'),
            items: moreActions.map((action) => ({
              name: action.name,
              label: labels[action.label],
              glyph: action.glyph,
              onPress: () => chooseMore(action.name),
            })),
          }) ?? (
            <Pressable
              role="button"
              aria-haspopup="true"
              accessibilityLabel={labels.moreOptions}
              accessibilityState={{ expanded: props.panel === 'more' }}
              aria-controls={ariaId('more-menu')}
              onPress={() => togglePanel('more')}
              style={[styles.barSlot, props.panel === 'more' && styles.barSlotOpen]}
              testID={id('more')}
            >
              {props.icon('fas fa-ellipsis', { size: 22, color: props.panel === 'more' ? tokens.accent : tokens.muted })}
            </Pressable>
          )}
          <View style={styles.barGap} />
          {/* ⚠️ MUTED, NEVER `disabled` — the `go` button's own rule below. */}
          <Pressable
            role="button"
            accessibilityLabel={manyLines ? labels.addTasks.replace(':count', String(taskCount)) : labels.addTask}
            onPress={props.onSubmit}
            style={[styles.send, submitDisabled && styles.sendDisabled]}
            testID={id('go')}
          >
            {props.icon('fas fa-arrow-up', { size: 18, color: tokens['on-accent'] })}
          </Pressable>
        </View>
      )}

      {/* `.tasks-qa-drop` — quick-add.blade.php:288-292 */}
      {props.dragging && (
        <View aria-hidden style={styles.drop} testID={id('drop')}>
          <Text style={styles.dropGlyph}>{props.icon('fas fa-cloud-arrow-up')}</Text>
          <Text style={styles.dropLead}>{labels.dropLead}</Text>
          <Text style={styles.dropSub}>{labels.dropLimit}</Text>
        </View>
      )}
    </View>
  );
}
