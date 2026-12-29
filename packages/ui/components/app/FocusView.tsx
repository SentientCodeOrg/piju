/**
 * Focus — one task, and nothing else. The Blade page
 * `resources/views/app/focus.blade.php` (307 lines) is being replaced by;
 * `resources/js/web/screens/App/Focus.tsx` is the container that will own
 * Inertia, `fetch`, the timer's `localStorage` and the cheer, and hand this
 * file props and callbacks. See
 * `/private/tmp/…/focus-props-contract.md` for the shape both sides build
 * against — every interface below is copied from it verbatim, the discipline
 * `ActivityView.tsx` followed for page 2 and `StatsView.tsx` for page 1.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/system/`'s shared
 * vocabulary only. Every sentence, date and href already arrived finished —
 * this file prints what it is given and decides only which callback a press
 * fires; it composes no URL and pluralises nothing.
 *
 * ⚠️ THE ABSENCE IS THE FEATURE, and it is the only thing here worth
 * protecting — Blade's own opening comment, carried over rather than
 * paraphrased. Every other work surface answers "what is on my plate" by
 * showing all of it; this one answers it by showing exactly one thing. So
 * nothing here may print a count, a queue or a badge: `more` stays a
 * BOOLEAN even though it is typed as one in TypeScript too, because the
 * next reader who "helpfully" plumbed a number through would be rebuilding
 * the front page this component exists not to be.
 *
 * The next card peeks in from the right on web and desktop with a faint
 * content on hover; `more` only promises another task. The phone's animated
 * deck still supplies its own pieces. Neither preview appears while immersed.
 *
 * ⚠️ `leaving` DRAWS NOTHING OF ITS OWN ANY LONGER. It used to dim the card to
 * opacity .55 as the one resting state this file could draw while
 * `@piju/ui`'s `Style` refuses `transition` outright — a stand-in for the
 * travel `swapTo()` gave Blade's swap. The container now plays the real
 * motion on the DOM node itself, through `web/cheer/`'s `leave()`/`arrive()`
 * (WAAPI, not a style this file could express), so a second, cruder fade
 * drawn here at the same time would fight it. `leaving` stays as a prop for
 * one reason only: it disables "Show me another" while the write and the
 * animation are in flight, same as `busy` disables Done.
 *
 * ⚠️ THIS FILE HOLDS NO STATE AT ALL — NOT EVEN THE DEFER PANEL'S OPEN FLAG.
 * `TrashView.tsx`'s own rule: `selected` is a prop there and not local state
 * because it reflects an ASYNC OUTCOME — a write's success, a queued outbox
 * entry — which is knowledge that belongs to whatever ran the request.
 * `doneSteps`, `busySteps`, `busy` and `leaving` are exactly that kind of
 * fact here too, so all four are props the container owns. Whether the "Not
 * now" panel is open looked like a plain UI toggle with nobody outside this
 * render needing to know — until the review found it could not be dismissed
 * by clicking away or pressing Escape, which is the container's job (a
 * document-level listener), and a container cannot own dismissal of state it
 * cannot see. So `deferOpen`/`onDeferToggle` are REQUIRED props, same as
 * `doneSteps` and the rest, and this file keeps no `useState` of its own.
 *
 * ⚠️ THE DEFER PANEL IS NOT `ui/system`'s `Button`, THOUGH THE OTHER FOUR
 * PRESSES ON THIS CARD ARE. `Button.tsx` (a file this batch does not own)
 * takes no `accessibilityState`, so a caller cannot ask it for
 * `aria-expanded` — and the "Not now" toggle needs one, the same way
 * `ActivityRow.tsx`'s "N more changes" disclosure does. So this file draws
 * "Not now" as a plain `Pressable` styled to match `Button`'s own
 * `tone="ghost" size="md"` look (the same padding, radius, border and text
 * this file cannot import from the component that owns them) rather than
 * leaving the toggle's open/closed state unannounced to a screen reader.
 *
 * ⚠️ THE CARD'S SHADOW IS `ui/auth/AuthCard.tsx`'S RECIPE, SCALED DOWN FOR
 * `--shadow-sm` RATHER THAN THE `--shadow-md` THAT RECIPE APPROXIMATES.
 * Blade's `.tasks-focus-card` carries `box-shadow: var(--shadow-sm)`, a
 * lighter two-layer shadow than the sign-in card's; `@piju/ui`'s `Style`
 * refuses `boxShadow` outright and react-native-web's `shadow*` quartet
 * has no second layer, so this keeps only the token's own far half —
 * `shadow-sm`'s `0 4px 14px` at 6% — as `shadowOffset: { width: 0, height:
 * 4 }`, `shadowOpacity: 0.06`, `shadowRadius: 14`, with `shadowColor:
 * tokens['shade-deep']` rather than a bare CSS string (`shadow-sm` itself is
 * a `var()`/`color-mix()` string baked in `resources/js/tokens.ts`, which is
 * exactly the shape the `rnw-shadow` lesson says never to hand `shadowColor`
 * — it is a compound value, not a colour, and would draw at full strength
 * with `shadowOpacity` silently doing nothing).
 *
 * ⚠️ NO `fontVariant: ['tabular-nums']` ON THE CLOCK, THOUGH
 * `.tasks-focus-clock` CARRIES `font-variant-numeric: tabular-nums`.
 * `packages/ui/style.ts`'s `Style` type is `Record<string, string | number |
 * ShadowOffset | undefined>` — no array in the union — so `fontVariant`'s
 * array form fails `npx tsc` before the runtime denylist is ever reached,
 * exactly as `ActivityRow.tsx`'s own docblock records for the same property.
 * `@piju/ui` does not, in fact, admit it; the digits may shift width by a
 * hair as they change, which Blade's clock does not.
 *
 * ⚠️ THE DECK'S `transform` IS A LITERAL CSS STRING, NOT REACT NATIVE'S ARRAY
 * FORM. `transform: [{ translateY }, { scaleX }]` — the shape the contract
 * and Blade's own `transform: translateY(20px) scaleX(.92)` both suggest —
 * is an array, and `Style`'s value union has no array member either, the
 * same wall `fontVariant` hits above. A plain CSS string (`'translateY(20px)
 * scaleX(0.92)'`) IS a `string`, which `Style` admits, and it is exactly
 * what react-native-web's own style compiler hands to the DOM unchanged for
 * a property it has no special-cased handling for (`createReactDOMStyle.js`
 * has branches for `flex`, `font`, `textDecorationLine` and a few others,
 * and falls through to a plain assignment for everything else it does not
 * recognise) — so the string form paints the lips exactly as Blade's own
 * rule does, at the cost of not being the form real React Native reads.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useBreakpoint, View, type Breakpoint } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '../system/index';
import { FocusStart } from './focus/FocusStart';
import { FOCUS_CLAMPS } from '@piju/core/view/focus';
import type { ProseWire } from '@piju/core/prose/html';
import { DeferChoices } from './DeferChoices';
import { StepList } from './StepList';

export interface FocusLink {
  label: string;
  href: string;
}

/** One OPEN sub-task, in sibling order — `$task->subtasks()->open()->inSiblingOrder()`. */
export interface FocusStep {
  id: number;
  title: string;
  /** route('app.items.complete', $step->id) and route('app.items.reopen', $step->id) — absolute URLs. */
  writes: { complete: string; reopen: string };
}

export interface FocusDeferChoice {
  key: 'today' | 'tomorrow' | 'next_week';
  /** __('app.focus_defer_' . $key) */
  label: string;
  /** 'Y-m-d' — the day "Not now" writes as the new due_date. */
  date: string;
}

export interface FocusTask {
  id: number;
  title: string;
  /** __('app.focus_on_space', ['space' => $task->space->name]) — the finished "on Demo board"; null when $task->space is null (Blade: @if ($task->space)). */
  space: string | null;
  /** label: $task->due_date === null ? __('app.focus_no_date') : DueLabel::forDate($task->due_date). late: $task->isOverdue(). */
  due: { label: string; late: boolean };
  /** url('/t/' . $task->id) — a Blade destination ("Open as a page"). */
  openHref: string;
  /**
   * The four endpoints this task is written through, built with route():
   *  complete: route('app.items.complete', $task->id)      — Done
   *  schedule: route('app.items.schedule', $task->id)      — Not now, body { due_date }
   *  update:   route('app.items.update', $task->id)        — a checkbox in the brief, body { description, base: { description } }
   *  time:     route('app.items.time', $task->id)          — a finished run, body { minutes, entry_date, note }
   */
  writes: { complete: string; schedule: string; update: string; time: string };
}

export interface FocusTimer {
  /** $timer['focus'] — minutes of one run. */
  minutes: number;
  /** $timer['break'] — minutes of the break offered after a run; 0 means none. */
  breakMinutes: number;
  /** $timer['log_time'] — whether a finished run files a time entry. */
  logTime: boolean;
  /** $readerNow->format('Y-m-d') — this reader's own today, off HostClock; the entry_date a run files. */
  today: string;
  /** __('app.focus_timer_start', ['minutes' => $timer['focus']]) — "Start 25 min". */
  startLabel: string;
}

export interface FocusLabels {
  run?: { duration: string; hint: string; invalid: string; start: string; custom?: string };
  done: string;
  notNow: string;
  notNowHint: string;
  another: string;
  openInPage: string;
  steps: string;
  descriptionMore: string;
  descriptionLess: string;
  wrapped: string;
  askedDone: string;
  timerStop: string;
  timerFocusPhase: string;
  timerBreakPhase: string;
  timerDone: string;
  timerBreakOver: string;
  timerNote: string;
  timerLogFailed: string;
  failed: string;
}

export interface FocusPreview {
  title: string;
  space: string | null;
  due: { label: string; late: boolean };
  steps: { id: number; title: string }[];
}

export interface FocusProps {
  /** The masthead chip: __('app.focus_lead') — "One thing at a time." */
  chips: { lead: string };
  /** The one to do, or null when the plate is empty. */
  task: FocusTask | null;
  /** Its OPEN sub-tasks in sibling order; [] when task is null. */
  steps: FocusStep[];
  /** $task->description as stored (Markdown), or null — the container draws it with `toHtml()` and `prose`. */
  description: string | null;
  /** ProseContext::for([description], NoteWikiLinks::forTask()) — what `toHtml()` needs beside the Markdown. */
  prose: ProseWire;
  /** $task !== null && access()->canEditTask($task, $adminId) — whether the boxes in it are controls. */
  descriptionCanTick: boolean;
  /** Every candidate had been skipped; this is the first again. */
  wrapped: boolean;
  /** ⚠️ A BOOLEAN, NEVER A COUNT — another candidate exists under this one (the peeking next card). */
  more: boolean;
  nextTitle?: string | null;
  nextPreview?: (FocusPreview & { description: string | null; prose: ProseWire }) | null;
  /** The task named in ?task= has been finished; this is another. */
  askedIsDone: boolean;
  /** '/focus?skip=…' (+ the lens query) — where "Show me another" goes; null when task is null. */
  skipHref: string | null;
  /** The three days "Not now" offers, in order: today, tomorrow, next_week. */
  deferChoices: FocusDeferChoice[];
  timer: FocusTimer;
  /** null when task !== null. title __('app.focus_none'), hint __('app.focus_none_hint'). */
  empty: { title: string; hint: string } | null;
  /** Closure. app.partials.workspace-lens as data. */
  lensNote: { text: string; clear: FocusLink } | null;
  labels: FocusLabels;
}

/** What `FocusView` draws with — `FocusController`/`web/screens/App/Focus.tsx`'s own shape, see the file's own docblock for why `chips`, `description`, `prose`, `skipHref` and `lensNote` are on the wire but not here (the app bar, `RenderedProse` and the container's own hooks own them instead). */
export interface FocusViewProps {
  task: FocusTask | null;
  steps: FocusStep[];
  wrapped: boolean;
  more: boolean;
  nextTitle?: string | null;
  nextPreview?: (FocusPreview & { description: React.ReactNode }) | null;
  askedIsDone: boolean;
  deferChoices: FocusDeferChoice[];
  timer: FocusTimer;
  empty: { title: string; hint: string } | null;
  labels: FocusLabels;
  /** The rendered brief (Tier B), or null when the description draws nothing. */
  description: React.ReactNode | null;
  /** A focus run is on screen: the card becomes the page. */
  immersed: boolean;
  /** The countdown, already formatted, and the phase word; null = no run. */
  running: { clock: string; phase: string } | null;
  /** Step ids ticked since the page arrived (drawn struck). */
  doneSteps: readonly number[];
  /** Step ids with a write in flight (drawn disabled). */
  busySteps: readonly number[];
  /** Done or Not now has been pressed and the page is about to reload: both stay disabled. */
  busy: boolean;
  /** "Show me another" is in flight. */
  leaving: boolean;
  /** Whether the "Not now" panel is open — the container's, so it can dismiss it on an outside click or Escape. */
  deferOpen: boolean;
  /** Fires with the panel's NEXT state: `true` on the "Not now" press, `false` after a choice or an outside dismissal. */
  onDeferToggle: (open: boolean) => void;
  icon: (glyph: string) => React.ReactNode;
  onDone: () => void;
  onDefer: (date: string) => void;
  onAnother: () => void;
  /** A host can move navigation into its fixed app bar; null hides the card control. */
  navigationSlot?: React.ReactNode;
  onOpen: (href: string) => void;
  /** `done` is the step's state ON SCREEN when pressed: true means the press is a reopen. */
  onStep: (id: number, done: boolean) => void;
  onStart: (minutes?: number) => void;
  onStop: () => void;
  /**
   * ⚠️ THE PHONE'S DECK MOVE — ABSENT ON THE WEB AND THE DESKTOP. The web plays
   * `web/cheer/`'s WAAPI on the DOM nodes; a native host has no node to hand
   * it, so it wraps each piece in its own animated view instead. `title` is the
   * heading, handed over so the phone can hang the swipe's screen-reader action
   * on the one element VoiceOver and TalkBack actually focus; `preview` is the
   * peeking next card, which the wrapper moves with the finger. Given, it needs
   * `cardSize` too.
   */
  deckPiece?: (piece: 'card' | 'title' | 'preview', node: React.ReactElement) => React.ReactNode;
  /**
   * ⚠️ A NATIVE HOST'S CARD SIZE, IN POINTS — the web gets both from CSS
   * (`calc(100% - 68px)` and `focus-gestures.css`'s height clamp), which no
   * native view can read. `deckWidth` is the deck's own width; the card takes
   * the web's share of it (`focusPeek`). Given WITH `deckPiece`, the phone
   * draws the web's layout: a fixed-size card whose body scrolls over a pinned
   * footer, and the next card peeking in at the right.
   */
  cardSize?: { deckWidth: number; height: number };
  /**
   * ⚠️ A HOST'S OWN START, FOR THE WHOLE RUN — the phone's Liquid Glass button,
   * which morphs into the clock and so must stay ONE mounted view from idle to
   * running. It takes the footer's Start slot (the typed minutes handed to it)
   * and the body draws no timer of its own.
   */
  startSlot?: (chosen: { minutes: number; valid: boolean }) => React.ReactNode;
  /**
   * ⚠️ PHONE-ONLY — web and desktop pass none; output unchanged. Duration chips
   * for `FocusStart` (with a "Custom" one that reveals the number field); Start
   * turns primary, Done ghost, and Start takes a row of the footer to itself.
   */
  durations?: readonly number[];
  testID?: string;
}

const GLYPH = {
  empty: 'fas fa-mug-hot',
  play: 'fas fa-play',
  check: 'fas fa-check',
  clock: 'far fa-clock',
  rotate: 'fas fa-rotate',
  open: 'fas fa-arrow-up-right-from-square',
  /** The phone's idle Done tile, on the surface rather than the accent. */
  doneIdle: 'far fa-circle-check',
} as const;

/** `.tasks-focus-card`'s own `padding: clamp(1.5rem, 4vw, 2.5rem)`, read at each breakpoint. */
const CARD_PADDING: Record<Breakpoint, number> = { compact: 24, regular: 31, wide: 40 };

/** `.tasks-focus-title`'s own `font-size: clamp(1.5rem, 4vw, 2.1rem)`. */
const TITLE_SIZE: Record<Breakpoint, number> = { compact: 24, regular: 30.7, wide: 33.6 };

/** `body.tasks-focus-immersed .tasks-focus-title`'s `clamp(1.8rem, 5vw, 3rem)`. */
const TITLE_SIZE_IMMERSED: Record<Breakpoint, number> = { compact: 28.8, regular: 38.4, wide: 48 };

/** `focus-gestures.css`'s --focus-peek: how much of the next card shows, and the gap the current card leaves for it. */
export function focusPeek(breakpoint: Breakpoint): { peek: number; gutter: number } {
  return breakpoint === 'compact' ? { peek: 44, gutter: 68 } : { peek: 88, gutter: 120 };
}

export function FocusView(props: FocusViewProps): React.ReactElement {
  const tokens = useTokens();
  const breakpoint = useBreakpoint();
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: Stop's own label colour —
  // see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered` for the same fix.
  const [stopHovered, setStopHovered] = React.useState(false);

  // The web carousels without a deckPiece; a native host opts in with a size.
  const size = props.cardSize ?? null;
  const native = size !== null;
  const carousel = !props.immersed || native;
  const fixedCard = carousel;
  const { peek, gutter } = focusPeek(breakpoint);
  const CardBody = fixedCard ? ScrollView : View;
  const titleSize = (props.immersed ? TITLE_SIZE_IMMERSED : TITLE_SIZE)[breakpoint];

  const styles = StyleSheet.create({
    root: {
      gap: 0,
    },
    wrapped: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      color: tokens.muted,
      textAlign: 'center',
      marginBottom: 16,
      lineHeight: 20.4,
    },
    deck: {
      position: 'relative',
    },
    lip: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
    },
    carousel: { overflow: 'hidden', paddingBlock: 16 },
    carouselCard: { width: size ? (props.immersed ? undefined : size.deckWidth - gutter) : `calc(100% - ${gutter}px)`, borderRadius: 20, ...(size && { height: size.height }) },
    preview: {
      left: size ? size.deckWidth - peek : '100%', right: undefined, width: size ? size.deckWidth - gutter : `calc(100% - ${gutter}px)`, top: 16, bottom: undefined, padding: 0,
      borderRadius: 20, zIndex: 1, ...(size && { height: size.height }),
    },
    card: {
      position: 'relative',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
      padding: CARD_PADDING[breakpoint],
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 14,
    },
    cardFixed: { padding: 0 },
    scroll: { flex: 1, minHeight: 0 },
    body: { padding: CARD_PADDING[breakpoint] },
    footer: { marginTop: 0, padding: 16, borderTopWidth: 1, borderTopColor: tokens.line, flexShrink: 0, zIndex: 2 },
    rightActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9.6, marginLeft: 'auto', maxWidth: '100%', flexShrink: 1 },
    cardImmersed: {
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      shadowOpacity: 0,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      marginBottom: 12,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.muted,
      lineHeight: 19.7,
    },
    metaLate: {
      color: tokens.brick,
      fontWeight: 600,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 2,
      backgroundColor: tokens['line-strong'],
    },
    title: {
      fontFamily: tokens['font-display'],
      fontSize: titleSize,
      lineHeight: titleSize * 1.25,
      color: tokens.ink,
    },
    // ⚠️ NO `marginTop` HERE ON PURPOSE. `RenderedProse`'s root carries the
    // KEPT class `tasks-focus-description`, whose `app.css` rule is
    // `margin-top: 1.25rem` (20px) — a second 20px here stacked with it to
    // 40px against Blade's 20 (G3, `scratchpad/focus-visual-gaps.md`). The
    // class is the one that survives a stylesheet the Blade page shared, so
    // the margin belongs to it alone.
    description: {},
    timer: {
      marginTop: 28,
    },
    timerImmersed: {
      marginTop: 40,
    },
    // ⚠️ WRAPS THE START BUTTON ONLY. `focus-timer`'s own `View` stretches
    // its child on the web (a flex column's default `alignItems: 'stretch'`),
    // which is why Start had grown to the card's full width — G2,
    // `scratchpad/focus-visual-gaps.md`. Blade's `<button>` is inline and
    // content-wide (118.8px at both measured widths); this wrapper's own
    // `alignSelf: 'flex-start'` is the Tier A equivalent.
    startWrap: {
      alignSelf: 'flex-start',
    },
    running: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    clock: {
      fontFamily: tokens['font-display'],
      fontSize: 25.6,
      lineHeight: 26,
      color: tokens.accent,
    },
    clockImmersed: {
      fontSize: 56,
      lineHeight: 56,
    },
    phase: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.48,
      lineHeight: 18,
    },
    stop: {
      marginLeft: 'auto',
      paddingBlock: 3.2,
      paddingInline: 6.4,
    },
    stopText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      // Blade's `<button>` drew Stop at Arial's `normal` (~15px line box):
      // 21.4 tall with its padding, measured 2026-09-06.
      lineHeight: 15,
      color: tokens.muted,
      textDecorationLine: 'underline',
    },
    // `.tasks-focus-stop:hover { color: var(--brick); }` (`app.css:22737`).
    stopTextHovered: {
      color: tokens.brick,
    },
    acts: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 9.6,
      marginTop: 32,
    },
    deferWrap: {
      position: 'relative',
    },
    // ⚠️ PHONE ONLY (a native host, `cardSize`): Start on its own row, then one
    // row of equal tiles — the wrapped web row left Done alone on a third line.
    startRow: { width: '100%' },
    tiles: { flexDirection: 'row', gap: 8, width: '100%' },
    tileCell: { flex: 1 },
    tile: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      minHeight: 48,
      paddingBlock: 7,
      paddingInline: 4,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    // Alone (a focus phase leaves only Done): a full-width bar, icon beside the word.
    tileWide: { flexDirection: 'row', gap: 8, borderRadius: 999 },
    tilePrimary: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    tileDim: { opacity: 0.6 },
    tileText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 600,
      lineHeight: 16,
      color: tokens.ink,
      // Two lines rather than an ellipsis: three tiles leave ~73pt on a 393pt phone.
      textAlign: 'center',
    },
    tileTextWide: { fontSize: 15, lineHeight: 20 },
    tileTextPrimary: { color: tokens['on-accent'] },
    // ⚠️ MATCHES `Button.tsx`'s OWN `tone="ghost" size="md"` LOOK, BYTE FOR
    // BYTE — see this file's own docblock for why the toggle cannot BE a
    // `Button` and still carry `accessibilityState.expanded`.
    notNowButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingBlock: 10,
      paddingInline: 17,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    notNowDisabled: {
      opacity: 0.5,
    },
    // `ghostHovered` in `ui/system/Button.tsx` — this control matches that
    // component's `tone="ghost" size="md"` look byte for byte (see this
    // file's own docblock), so it matches its hover the same way:
    // `.nl-btn-ghost:hover`'s border darkens to `--faint`.
    notNowHovered: {
      borderColor: tokens.faint,
    },
    notNowIcon: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
    },
    notNowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    empty: {
      alignItems: 'center',
      textAlign: 'center',
      paddingBlock: 90,
      paddingInline: 16,
    },
    emptyIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 32,
      color: tokens.faint,
      marginBottom: 16,
      lineHeight: 32,
    },
    emptyTitle: {
      fontFamily: tokens['font-display'],
      fontSize: 20.8,
      color: tokens.ink,
      marginBottom: 6.4,
      textAlign: 'center',
      lineHeight: 31.2,
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      color: tokens.muted,
      textAlign: 'center',
      maxWidth: 416,
      lineHeight: 21,
    },
  });

  if (props.empty !== null) {
    return (
      <View testID={props.testID}>
        <View style={styles.empty} testID="focus-empty">
          <Text style={styles.emptyIcon} testID="focus-empty-icon">
            {props.icon(GLYPH.empty)}
          </Text>
          <Text style={styles.emptyTitle} testID="focus-empty-title">
            {props.empty.title}
          </Text>
          <Text style={styles.emptyHint} testID="focus-empty-hint">
            {props.empty.hint}
          </Text>
        </View>
      </View>
    );
  }

  const task = props.task;
  const preview = props.nextPreview;
  const piece = props.deckPiece ?? ((_piece: string, node: React.ReactElement) => node);

  // ⚠️ DEFENSIVE, NOT REACHABLE UNDER THE CONTRACT. `empty` is null exactly
  // when `task` is not (`FocusProps`'s own doc on `empty`); a payload that
  // broke that promise gets nothing drawn rather than a crash on `task.id`,
  // the same posture `ActivityView.tsx` takes on its own "both branches
  // somehow apply" case.
  if (task === null) {
    return <View testID={props.testID} />;
  }

  const tile = (one: { label: string; icon: React.ReactNode; onPress: () => void; testID: string; disabled?: boolean; primary?: boolean; wide?: boolean; expanded?: boolean }) => (
    <Pressable key={one.testID} role="button" accessibilityLabel={one.label} disabled={one.disabled} onPress={one.onPress} testID={one.testID}
      accessibilityState={{ disabled: one.disabled === true, ...(one.expanded !== undefined && { expanded: one.expanded }) }}
      style={({ pressed }) => [styles.tile, one.wide && styles.tileWide, one.primary && styles.tilePrimary, (one.disabled || pressed) && styles.tileDim]}>
      {one.icon}
      <Text numberOfLines={2} style={[styles.tileText, one.wide && styles.tileTextWide, one.primary && styles.tileTextPrimary]}>{one.label}</Text>
    </Pressable>
  );
  const deferPanel = (
    <DeferChoices
      placement={fixedCard ? 'above' : 'below'}
      open={props.deferOpen}
      hint={props.labels.notNowHint}
      choices={props.deferChoices}
      onChoose={(date) => {
        props.onDefer(date);
        props.onDeferToggle(false);
      }}
      testID="focus-defer-panel"
    />
  );
  // The phone's footer — see `startRow`'s note. Done is the one primary act once a run is live.
  const nativeActs = (start: React.ReactNode) => (
    <View style={[styles.acts, styles.footer]} testID="focus-acts">
      {start ? <View style={styles.startRow}>{start}</View> : null}
      <View style={styles.tiles} testID="focus-right-actions">
        {!props.immersed && (
          <View style={[styles.deferWrap, styles.tileCell]}>
            {tile({ label: props.labels.notNow, icon: props.icon(GLYPH.clock), onPress: () => props.onDeferToggle(!props.deferOpen), disabled: props.busy, expanded: props.deferOpen, testID: 'focus-not-now' })}
            {deferPanel}
          </View>
        )}
        {!props.immersed && (props.navigationSlot !== undefined ? props.navigationSlot
          : tile({ label: props.labels.another, icon: props.icon(GLYPH.rotate), onPress: props.onAnother, disabled: props.leaving, testID: 'focus-another' }))}
        {!props.immersed && tile({ label: props.labels.openInPage, icon: props.icon(GLYPH.open), onPress: () => props.onOpen(task.openHref), testID: 'focus-open' })}
        {tile({
          label: props.labels.done, icon: props.icon(props.running === null ? GLYPH.doneIdle : GLYPH.check), onPress: props.onDone, disabled: props.busy,
          primary: props.running !== null, wide: props.immersed, testID: 'focus-done',
        })}
      </View>
    </View>
  );

  const renderCard = (duration: React.ReactNode, start: React.ReactNode) => piece('card', <View style={[styles.card, carousel && styles.carouselCard, fixedCard && styles.cardFixed, props.immersed && styles.cardImmersed]} testID="focus-card">
          <CardBody key={task.id} style={fixedCard ? styles.scroll : undefined} {...(fixedCard && { keyboardShouldPersistTaps: 'handled' as const })} testID="focus-card-scroll">
          <View style={fixedCard ? styles.body : undefined} testID="focus-card-content">
          <View style={styles.meta} testID="focus-meta">
            {task.space !== null && (
              <>
                <Text style={styles.metaText} testID="focus-meta-space">
                  {task.space}
                </Text>
                <View style={styles.dot} />
              </>
            )}

            <Text style={[styles.metaText, task.due.late && styles.metaLate]} testID="focus-meta-due">
              {task.due.label}
            </Text>
          </View>

          {piece('title', <Text role="heading" aria-level={1} style={styles.title} testID="focus-title">
            {task.title}
          </Text>)}

          {props.description !== null && (
            <View style={styles.description} testID="focus-description">
              {props.description}
            </View>
          )}

          <StepList
            steps={props.steps}
            doneSteps={props.doneSteps}
            busySteps={props.busySteps}
            icon={props.icon}
            onStep={props.onStep}
            label={props.labels.steps}
          />

          <View style={[styles.timer, props.immersed && styles.timerImmersed]} testID="focus-timer">
            {duration ?? (props.startSlot ? null : props.running === null ? (
              <View style={styles.startWrap}>
                {props.labels.run ? <FocusStart key={`${task.id}:${props.timer.minutes}`} minutes={props.timer.minutes}
                  min={FOCUS_CLAMPS.minMinutes} max={FOCUS_CLAMPS.maxMinutes} labels={props.labels.run}
                  icon={props.icon(GLYPH.play)} busy={props.busy} onStart={props.onStart} choices={props.durations} /> : <Button
                  tone="ghost"
                  size="sm"
                  icon={props.icon(GLYPH.play)}
                  label={props.timer.startLabel}
                  onPress={() => props.onStart()}
                  testID="focus-timer-start"
                />}
              </View>
            ) : (
              <View style={styles.running} testID="focus-timer-running">
                <Text style={[styles.clock, props.immersed && styles.clockImmersed]} testID="focus-timer-clock">
                  {props.running.clock}
                </Text>
                <Text style={styles.phase} testID="focus-timer-phase">
                  {props.running.phase}
                </Text>
                <Pressable
                  onPress={props.onStop}
                  onHoverIn={() => setStopHovered(true)}
                  onHoverOut={() => setStopHovered(false)}
                  style={styles.stop}
                  testID="focus-timer-stop"
                >
                  <Text style={stopHovered ? [styles.stopText, styles.stopTextHovered] : styles.stopText}>
                    {props.labels.timerStop}
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>

          </View>
          </CardBody>
          {native ? nativeActs(start) : <View style={[styles.acts, fixedCard && styles.footer]} testID="focus-acts">
            {props.durations && props.running === null ? <View style={{ flexBasis: '100%', flexDirection: 'row' }}>{start}</View> : start}
            <View style={styles.rightActions} testID="focus-right-actions">
            {!props.immersed && (
              <View style={styles.deferWrap}>
                <Pressable
                  role="button"
                  accessibilityLabel={props.labels.notNow}
                  accessibilityState={{ expanded: props.deferOpen, disabled: props.busy }}
                  disabled={props.busy}
                  onPress={() => props.onDeferToggle(!props.deferOpen)}
                  style={({ hovered }) => [styles.notNowButton, hovered && styles.notNowHovered, props.busy && styles.notNowDisabled]}
                  testID="focus-not-now"
                >
                  <Text style={styles.notNowIcon}>{props.icon(GLYPH.clock)}</Text>
                  <Text style={styles.notNowText}>{props.labels.notNow}</Text>
                </Pressable>

                {deferPanel}
              </View>
            )}

            {!props.immersed && (props.navigationSlot !== undefined ? props.navigationSlot : <Button
                size="md"
                tone="ghost"
                icon={props.icon(GLYPH.rotate)}
                label={props.labels.another}
                disabled={props.leaving}
                onPress={props.onAnother}
                testID="focus-another"
              />
            )}

            {!props.immersed && <Button tone="ghost" size="md" icon={props.icon('fas fa-arrow-up-right-from-square')}
              label={props.labels.openInPage} onPress={() => props.onOpen(task.openHref)} testID="focus-open" />}
            <Button
              size="md"
              tone={props.durations && props.running === null ? 'ghost' : 'primary'}
              icon={props.icon(GLYPH.check)}
              label={props.labels.done}
              disabled={props.busy}
              onPress={props.onDone}
              testID="focus-done"
            />
            </View>
          </View>}
        </View>);

  return (
    <View style={styles.root} testID={props.testID}>
      {props.askedIsDone && (
        <Text style={styles.wrapped} testID="focus-asked-done">
          {props.labels.askedDone}
        </Text>
      )}

      {props.wrapped && (
        <Text style={styles.wrapped} testID="focus-wrapped">
          {props.labels.wrapped}
        </Text>
      )}

      <View style={[styles.deck, carousel && styles.carousel]} testID="focus-deck">
        {props.more && !props.immersed && (
          <>
            {piece('preview', <Pressable style={[styles.lip, styles.preview]} disabled={props.busy || props.leaving}
              accessibilityLabel={props.labels.another} onPress={props.onAnother} testID="focus-next-preview">
              <View pointerEvents="none" aria-hidden style={styles.scroll} testID="focus-next-content">
                <View style={[styles.scroll, { overflow: 'hidden' }]}><View style={styles.body}>
                {preview && <View style={styles.meta}>
                  {preview.space !== null && <><Text style={styles.metaText}>{preview.space}</Text><View style={styles.dot} /></>}
                  <Text style={[styles.metaText, preview.due.late && styles.metaLate]}>{preview.due.label}</Text>
                </View>}
                <Text style={styles.title} testID="focus-next-title">{preview?.title ?? props.nextTitle}</Text>
                {preview?.description && <View style={styles.description}>{preview.description}</View>}
                {!!preview?.steps.length && <View style={{ marginTop: 28 }}>
                  <Text style={styles.metaText}>{props.labels.steps}</Text>
                  {preview.steps.map(step => <View key={step.id} style={{ flexDirection: 'row', gap: 9.6, paddingBlock: 8, paddingInline: 6.4 }}>
                    <Text style={styles.metaText}>{props.icon('far fa-square')}</Text>
                    <Text style={styles.metaText}>{step.title}</Text>
                  </View>)}
                </View>}
                <View style={[styles.timer, { gap: 8 }]}>
                  {props.labels.run && <Text style={styles.metaText}>{props.labels.run.duration}</Text>}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    {props.labels.run && <View style={[styles.notNowButton, { width: 124 }]}><Text style={styles.notNowText}>{props.timer.minutes}</Text></View>}
                  </View>
                  {props.labels.run && <Text style={styles.metaText}>{props.labels.run.hint}</Text>}
                </View>
                </View></View>
                {native ? <View style={[styles.acts, styles.footer]}>
                  <View style={styles.startRow}><View style={styles.notNowButton}><Text style={styles.notNowText}>{props.icon(GLYPH.play)} {props.timer.startLabel}</Text></View></View>
                  <View style={styles.tiles}>
                    {([[GLYPH.clock, props.labels.notNow], [GLYPH.open, props.labels.openInPage], [GLYPH.doneIdle, props.labels.done]] as const).map(([glyph, label]) => (
                      <View key={glyph} style={styles.tile}>{props.icon(glyph)}<Text numberOfLines={2} style={styles.tileText}>{label}</Text></View>
                    ))}
                  </View>
                </View> : <View style={[styles.acts, styles.footer]}>
                  <View style={styles.notNowButton}><Text style={styles.notNowText}>{props.icon(GLYPH.play)} {props.timer.startLabel}</Text></View>
                  <View style={styles.rightActions}>
                  <View style={styles.notNowButton}><Text style={styles.notNowText}>{props.icon(GLYPH.clock)} {props.labels.notNow}</Text></View>
                  <View style={styles.notNowButton}><Text style={styles.notNowText}>{props.icon('fas fa-arrow-up-right-from-square')} {props.labels.openInPage}</Text></View>
                  <View style={[styles.notNowButton, { backgroundColor: tokens.accent }]}><Text style={[styles.notNowText, { color: tokens['on-accent'] }]}>{props.icon(GLYPH.check)} {props.labels.done}</Text></View>
                  </View>
                </View>}
              </View>
            </Pressable>)}
          </>
        )}

        {fixedCard && (props.running === null || props.startSlot) && props.labels.run
          ? <FocusStart key={`${task.id}:${props.timer.minutes}`} minutes={props.timer.minutes}
              min={FOCUS_CLAMPS.minMinutes} max={FOCUS_CLAMPS.maxMinutes} labels={props.labels.run}
              icon={props.icon(GLYPH.play)} busy={props.busy} onStart={props.onStart} choices={props.durations}
              renderStart={props.startSlot} running={props.running !== null}>{renderCard}</FocusStart>
          : renderCard(null, props.startSlot ? props.startSlot({ minutes: props.timer.minutes, valid: true }) : null)}
      </View>
    </View>
  );
}
