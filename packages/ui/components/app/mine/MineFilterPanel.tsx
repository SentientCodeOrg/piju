/**
 * `/mine`'s filter panel — the Tier A twin of
 * `resources/views/app/partials/filters.blade.php` (977 lines), the largest
 * of the toolbar's five pickers: eleven dimensions (`filter-caption.blade.php`
 * for the ✕ every one of them shares, `filter-people.blade.php` for the two
 * that ask about a person) plus the custom-field trio, five quick chips and a
 * roving "+ Add filter" menu.
 *
 * ⚠️ EVERY DIMENSION-SHAPED DECISION IS THE HOST'S, NOT THIS FILE'S. Which
 * eleven dimensions this board even HAS (labels? custom fields? more than one
 * board?), which of them are currently drawn, covered by a lit quick chip, or
 * manually revealed, and what each one's options are — all of that needs
 * `MineFilters`/`MineLabelOption`/`MineFieldDefinition`/`MineToolbarChrome`,
 * which live in `resources/js/web/app/mine/props.ts` and which this file may
 * not import even as a type (`TierAStaysPortableTest`'s specifier check
 * matches `/web/` in the text, not the type). So `FilterPicker.tsx` resolves
 * all of it into the small, already-decided shape below — `MineFilterGroup`s
 * of `MineFilterField`s — and this file only draws what it is handed.
 *
 * ⚠️ `MineInlinePicker` STANDS IN FOR EVERY `<select>` IN THIS PANEL,
 * INCLUDING THE TWO PEOPLE PICKERS — priority, label, space, the four date
 * windows, and (via `MineOption.avatarUrl`/`initials`) assignee and creator.
 * The plan that assigned this batch also names `MineLabelMenu` as a reuse;
 * measured against that file directly, it is a MULTI-select "toggle this
 * row's labels" menu (`role="menuitemcheckbox"`, stays open across a toggle)
 * — the wrong shape for a filter that offers Any/Unlabelled/one label and
 * commits on the first press. `MineInlinePicker`'s own single-select,
 * `MineOption.color`-swatched shape is what the label FILTER actually is.
 * Reported as a correction, not used.
 *
 * The custom-field value stays a free-text input. Its data marker lets the
 * web host attach Blade's native datalist without bringing HTML into Tier A.
 *
 * ⚠️ `hidden` IS NOT ACHIEVABLE FROM TIER A, CHECKED AGAINST THE PACKAGE, NOT
 * ASSUMED. `packages/ui/primitives.tsx`'s `View`/`Text`/`Pressable` each
 * destructure a CLOSED prop list and forward exactly those names to
 * react-native-web — there is no `hidden` in `ViewProps`, `TextProps` or
 * `PressableProps`, and none of the three spreads an arbitrary `...rest`. So
 * an unset dimension is not rendered at all here, rather than rendered with a
 * `hidden` attribute this package cannot emit. This is the RN-idiomatic
 * equivalent already established one level up, in this very file's siblings
 * (`MineBoardDetails.tsx`'s own panel is `{open && (<View data-picker-panel…`,
 * never an always-mounted node with a toggled attribute) — and it is
 * observably equivalent for the one consumer that matters,
 * `app.css:10347`'s `.tasks-filter-group:not(:has([data-filter-field]:not([hidden])))`:
 * a field this file never renders can never match `[data-filter-field]` at
 * all, hidden or not, which is exactly what the selector needs to collapse an
 * empty group. The one thing Blade's `hidden`-but-ENABLED trick buys that
 * omission would not — a covered field's value still reaching a native form
 * submit — does not apply here either: this port has no native `<form>`, and
 * every navigation is built from `MineFilters` directly (see
 * `FilterPicker.tsx`), never read back off a control's own DOM value.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { MineInlinePicker, type MineOption } from '@piju/ui/components/app/mine/MineInlinePicker';
import { useMinePickerGroup, type MinePickerId } from './MinePickerGroup';

export type MineFilterOption = MineOption;

/** One of the five quick chips — `toolbarChrome.quickChips`, restated locally (see this file's own top docblock on why). */
export interface MineFilterQuickChip {
  key: string;
  /** Already the full class, `fas ` included. */
  icon: string;
  label: string;
  href: string;
  isOn: boolean;
}

interface MineFilterFieldBase {
  /** The dimension key — matches `data-filter-field`/`-show`/`-drop`. */
  dimension: string;
  /** Whether this dimension's own wrapper draws at all right now. */
  drawn: boolean;
  /** Whether "+ Add filter" offers this dimension right now. */
  offered: boolean;
  /** The caption word — also the Add-filter row's own word. */
  caption: string;
  /** The Add-filter row's own glyph, e.g. `fas fa-user`. */
  offerIcon: string;
  /** The caption's own ✕ — clears this dimension and folds it away. */
  onRemove: () => void;
  /** The Add-filter row's own press — reveals this dimension. */
  onReveal: () => void;
}

export interface MineFilterSelectField extends MineFilterFieldBase {
  kind: 'select';
  value: string;
  options: readonly MineFilterOption[];
  placeholder?: string;
  searchLabel?: string;
  noMatchLabel?: string;
  onChange: (next: string) => void;
}

export interface MineFilterToggleField extends MineFilterFieldBase {
  kind: 'toggle';
  checked: boolean;
  /** `app.hide_completed` — the switch's own inline word, distinct from `caption` ("Completion status"). */
  toggleLabel: string;
  onChange: (next: boolean) => void;
}

/** One control of the custom-field trio — `field`, `fvop` or `fv`. */
interface MineFilterTrioSelect {
  value: string;
  options: readonly MineFilterOption[];
  accessibilityLabel: string;
  onChange: (next: string) => void;
}

export interface MineFilterTrioField extends MineFilterFieldBase {
  kind: 'trio';
  field: MineFilterTrioSelect;
  condition: MineFilterTrioSelect & { caption: string };
  value: {
    text: string;
    accessibilityLabel: string;
    placeholder: string;
    caption: string;
    disabled: boolean;
    maxLength: number;
    onChangeText: (next: string) => void;
    /** Blur or Enter — Blade's own "waits for a blur or an Enter". */
    onCommit: () => void;
    /**
     * Bumped by the host whenever `text` changes for a reason OTHER than
     * this reader's own typing — a clear, a saved view landing, a value
     * echoed back after a commit. `TextInput` here is uncontrolled (see
     * `MineInlinePicker.tsx`'s own precedent for why), so remounting is the
     * only way an externally-changed value ever reaches an already-mounted
     * field: without this, pressing this dimension's own ✕ would clear the
     * STATE but leave stale characters sitting in the box.
     */
    resetToken: string | number;
  };
}

export type MineFilterField = MineFilterSelectField | MineFilterToggleField | MineFilterTrioField;

export interface MineFilterGroup {
  /** `who` / `what` / `when` / `where` — Blade's own retired legends, kept as an internal key. Not drawn as a heading. */
  key: string;
  fields: readonly MineFilterField[];
}

export interface MineFilterPanelProps {
  /**
   * `__('app.filter')` or `trans_choice('app.filters_count', n)` — computed
   * ONCE by the host and used here for both the trigger's tooltip and its
   * visible word (`filters.blade.php:164-180`'s own "one string, two
   * places").
   */
  label: string;
  /** Whether any filter is active — `data-picker-on`, and the accent look. */
  isOn: boolean;
  /** `toolbarChrome.filtersClearHref` — `null` exactly when `!isOn`. */
  clearHref: string | null;
  /** `app.clear_filters` — the off-✕'s aria-label/tooltip AND the panel's own "Clear" link text. */
  clearLabel: string;
  /** `app.filter` — the panel's own heading. */
  panelTitle: string;
  /** `app.quick_filters`. */
  quickFiltersLabel: string;
  /**
   * `app.quick_on` — said inside a LIT quick chip so its state is announced,
   * not only coloured (`filters.blade.php:381-383`, `props.ts`'s own
   * `MineToolbarLabels.quickOn` docblock). Restated locally (see this file's
   * own top docblock on why).
   */
  quickOnLabel: string;
  quickChips: readonly MineFilterQuickChip[];
  groups: readonly MineFilterGroup[];
  /** `app.add_filter`. */
  addFilterLabel: string;
  /** `app.no_more_filters`. */
  noMoreFiltersLabel: string;
  /** `app.remove_filter` — every field's own ✕ shares this one word. */
  removeLabel: string;
  /**
   * `app.js.close_panel` — the ✕ `toolbar-picker.js`'s own `fitClose()`
   * (`resources/js/app/toolbar-picker.js:239-284`) injects into every
   * panel's head at runtime, including this one (it iterates every
   * `[data-picker-panel]`, and `filters.blade.php`'s own static markup
   * never carries `tasks-picker-close` — that is why an earlier read of
   * the partial alone concluded this panel had none). Drawn here for real,
   * matching `MineSavedViews.tsx`/`MineSortPanel.tsx`/`MineGroupPanel.tsx`'s
   * own identical prop.
   *
   * ⚠️ OPTIONAL, UNLIKE ITS THREE SIBLINGS — `FilterPicker.tsx` (Tier B,
   * outside this batch's file list) does not pass it yet; making it
   * required would type-error that file's existing `<MineFilterPanel>`
   * call, which this batch may not edit. The button below renders only
   * once a caller supplies the label, so passing this file's own
   * `close_panel` word — the same `js`-group key `FilterPicker.tsx`'s three
   * siblings already resolve — into the `closeLabel` prop (one line) is the
   * one step left to surface it live.
   */
  closeLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /**
   * A finger cannot hover — `ListHost.tsx`'s own `coarsePointer`
   * (`window.matchMedia('(pointer: coarse)')`, asked once on mount), threaded
   * through so `drop`'s own resting `opacity: 0` (below) has somewhere else
   * to come from. See that style's own docblock for why `@media (pointer:
   * coarse) { [data-filter-drop] { opacity: 1 } }` cannot reach it on its
   * own.
   */
  pointerIsCoarse?: boolean;
  testID?: string;
  /**
   * Draw the Add-filter menu, and every field's own inline listbox, through
   * this instead of in place — step 9 of the toolbar-popovers plan.
   * `undefined` (every other caller) keeps both in flow, `position:
   * absolute`, exactly as before; this panel is the one with no scroll box
   * for precisely that reason. `FilterPicker.tsx` is the only caller that
   * passes it, wrapping the node in `HoistedPanel` (Tier B) so neither floats
   * inside a box `overflow-y: auto` would otherwise clip — see
   * `MineInlinePicker.tsx`'s identical prop for the mechanics.
   */
  renderFloating?: (node: React.ReactNode) => React.ReactNode;
}

/** The identity `renderFloating` — what a caller that hoists nothing gets. */
const inFlow = (node: React.ReactNode): React.ReactNode => node;

/** The coordinator id — `data-picker-toggle`/`-panel`/`-off`'s shared value. */
const TRIGGER_ID: MinePickerId = 'tasks-filters-btn';
/** The panel's own element id — what the trigger's `aria-controls` names. */
const PANEL_ELEMENT_ID = 'tasks-filters-panel';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

export function MineFilterPanel(props: MineFilterPanelProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // ── The disclosure's own open state — §1.2's retrofit shape
  // (`ViewSwitch.tsx:54`), not a prop: `MinePickerGroup` is importable from
  // Tier A precisely so the component that draws a trigger owns the
  // coordinator call itself, the same choice `MineBoardDetails.tsx` already
  // made. `solo` is the uncontrolled fallback the `null` default buys — a
  // test rendering this component alone (no provider) keeps working.
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  const open = group !== null ? group.isOpen(TRIGGER_ID) : solo;
  const triggerRef = useRef<FocusHandle | null>(null);

  const setOpen = (next: boolean): void => {
    if (group !== null) {
      if (next) group.open(TRIGGER_ID);
      else group.close(TRIGGER_ID);
    } else {
      setSolo(next);
    }
  };

  // The panel's own ✕ — `MineSavedViews.tsx:167-170` is the matching,
  // already-landed precedent: this file already holds `triggerRef` itself,
  // so its close button uses it directly rather than the coordinator's
  // `focusTrigger` (which is for closing from OUTSIDE this component).
  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  // ── The nested "Add filter" menu — §1.4(a), a real menu: `MineColumnMenu.tsx:155-210`'s
  // roving shape, flattened to one flat list with no submenu.
  const [addOpen, setAddOpen] = useState(false);
  const [activeAddIndex, setActiveAddIndex] = useState(0);
  // `.tasks-picker-off:hover` (app.css:9647) and `.tasks-picker-close:hover,
  // :focus-visible` (app.css:9718-9722) — self-contained, one flag each;
  // both recolour a child `Text` a `Pressable`'s own callback cannot reach.
  const [offHovered, setOffHovered] = useState(false);
  const [closeHovered, setCloseHovered] = useState(false);
  const [closeFocused, setCloseFocused] = useState(false);
  const closeActive = closeHovered || closeFocused;
  // `.tasks-quick-chip:hover` (app.css:10350-10354) — never wins over
  // `.is-on` (equal specificity, `.is-on`'s rule comes later in the
  // cascade), so gated on `!chip.isOn` below; keyed by chip since each is
  // its own instance in a `.map()`.
  const [hoveredChipKey, setHoveredChipKey] = useState<string | null>(null);
  // `.tasks-filter-add-option:hover` (app.css:10536-10537) — turns the glyph
  // `--accent` too, unlike its own `:focus-visible` (outline only, already
  // centrally handled) — keyed by dimension for the same reason as the chip.
  const [hoveredAddOptionDim, setHoveredAddOptionDim] = useState<string | null>(null);
  // `.tasks-filter-add-btn:hover` (app.css:10491) — single instance, so a
  // plain flag rather than a keyed one.
  const [addBtnHovered, setAddBtnHovered] = useState(false);
  // `.tasks-picker-clear:hover` (app.css:9740) — the "Clear" link inside the
  // panel head, a single instance.
  const [clearLinkHovered, setClearLinkHovered] = useState(false);
  // `.tasks-filter-field:hover > .tasks-filter-caption > .tasks-filter-drop`
  // / `.tasks-filter-trio:hover …` / `:focus-within …` / `.tasks-filter-drop
  // :focus-visible` all raise the ✕'s opacity (app.css:10417-10421); its OWN
  // `:hover`/`:focus-visible` separately turns it `--brick` (app.css:10423-
  // 10424). `renderField()` below is a plain function, not a component (it
  // is called from two nested `.map()`s), so the three signals are keyed by
  // `field.dimension` here rather than as local state inside it. Plain focus
  // stands in for the ancestor's `:focus-within` too — the caption's only
  // OTHER focusable descendant is this same button, so a caller tabbing onto
  // it already reveals it by that route.
  const [hoveredFieldDim, setHoveredFieldDim] = useState<string | null>(null);
  const [dropHoveredDim, setDropHoveredDim] = useState<string | null>(null);
  const [dropFocusedDim, setDropFocusedDim] = useState<string | null>(null);
  const addTriggerRef = useRef<FocusHandle | null>(null);
  const itemRefs = useRef<Array<FocusHandle | null>>([]);

  const offerable = props.groups.flatMap((g) => g.fields).filter((f) => f.offered);
  const anyOffered = offerable.length > 0;

  useEffect(() => {
    if (addOpen) {
      setActiveAddIndex(0);
      itemRefs.current[0]?.focus();
    }
  }, [addOpen]);

  function closeAddMenu(): void {
    setAddOpen(false);
    addTriggerRef.current?.focus();
  }

  function focusAddItemAt(index: number): void {
    const count = offerable.length;

    if (count === 0) return;

    const next = ((index % count) + count) % count;

    setActiveAddIndex(next);
    itemRefs.current[next]?.focus();
  }

  /**
   * ⚠️ STOPS PROPAGATION ON ESCAPE, UNLIKE `MineColumnMenu.tsx`'s OWN
   * onKeyDown — a deliberate divergence the contract did not settle. This
   * menu is NESTED inside the disclosure panel the toolbar's coordinator
   * tracks (`useMinePickerEscape.ts`, bound on `document`), and that listener
   * is not scoped to any one picker: an Escape that reaches `document`
   * unanswered closes the WHOLE filter panel, not just this menu, which is a
   * worse answer than a real `<select>`'s own dropdown gives. Stopping it
   * here confines Escape to "close the thing nearest the cursor", matching
   * what a native listbox does.
   */
  function onAddKeyDown(event: { key: string; preventDefault: () => void; stopPropagation: () => void }, index: number): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAddMenu();

      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAddItemAt(index + 1);

      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAddItemAt(index - 1);

      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusAddItemAt(0);

      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusAddItemAt(offerable.length - 1);

      return;
    }

    // ⚠️ TAB CLOSES THE MENU AND RETURNS FOCUS TO THE TRIGGER — REVIEW ROUND.
    // The menu is portaled to `<body>` through `renderFloating` (step 9), so
    // a Tab from a menuitem now leaves the panel's own DOM subtree entirely
    // instead of landing on the next in-flow control; left unhandled, the
    // reader tabs out to whatever `<body>` happens to render after the
    // portal and the menu stays open behind them. Matches `Escape`'s own
    // shape (`closeAddMenu()`, which already returns focus to
    // `addTriggerRef`), but never `stopPropagation()` — a real Tab must still
    // move focus, only the menu's own state needs closing first.
    if (event.key === 'Tab') {
      event.preventDefault();
      closeAddMenu();
    }
  }

  const styles = StyleSheet.create({
    // ── The trigger — `.tasks-picker-btn`, narrowed by `.tasks-toolbar
    // .tasks-picker-btn` (no border, transparent ground) and the two states
    // it can carry independently, `.is-on` (accent tint) and `.is-open`
    // (an inset shadow, plus a neutral wash while not `.is-on`).
    // `app.css:9527-9584`/`:9393-9430` — resolved values, since a stylesheet
    // rule cannot be twinned onto a node with no class (§9's own closing
    // note).
    // ⚠️ FE FIX ROUND — `paddingHorizontal`/`gap` here were the STANDALONE
    // `.tasks-picker-btn` values (`.7rem`/`.4rem` = 11.2/6.4,
    // `app.css:9562-9577`), not the toolbar-narrowed ones this row actually
    // draws with (`.tasks-toolbar .tasks-picker-btn`, `app.css:9449-9454`:
    // `gap: .35rem; padding: 0 .45rem` = 5.6/7.2). See this batch's own
    // report for why the two rules disagree.
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      height: 32,
      paddingHorizontal: 7.2,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      // `.tasks-picker-btn` states font-family/size/weight/color on the
      // BUTTON itself (not a nested span), so Blade's label inherits them
      // for free; this node never carried them and fell to the UA default
      // button font (Arial 13.3333px/400, measured black) — see
      // `rnw-text-default-font`.
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: '600',
      color: tokens.ink,
    },
    triggerHovered: {
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-picker-btn.is-on { color: var(--accent) }` (stated on the
    // button, same reason as `trigger.color` above) plus the corner weld:
    // `.tasks-picker:has(.tasks-picker-off) .tasks-picker-btn { border-
    // radius: 9px 0 0 9px }` (`app.css:9629`) — `isOn` and `clearHref !==
    // null` are the same fact here (`MineFilterPanelProps.clearHref`'s own
    // docblock: "null exactly when !isOn"), so the ✕ below always renders
    // exactly when this style applies, and the right corners can flatten
    // unconditionally, matching `MineSortPanel.tsx`/`MineGroupPanel.tsx`'s
    // own already-landed `triggerOn` (6c2aeefb).
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
      color: tokens.accent,
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    triggerOpenNotOn: {
      backgroundColor: tokens['surface-2'],
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
    },
    triggerGlyphOn: {
      color: tokens.accent,
    },
    triggerLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: '600',
      color: tokens.ink,
    },
    triggerLabelOn: {
      color: tokens.accent,
    },
    // `.tasks-picker-off` — the ✕ beside the trigger, never inside it.
    // ⚠️ THE RIGHT TWO CORNERS ONLY — `app.css:9640`, `border-radius: 0 9px
    // 9px 0` (top-left top-right bottom-right bottom-left): the left edge
    // welds to the trigger's own now-square right edge
    // (`app.css:9629`, `.tasks-picker:has(.tasks-picker-off) .tasks-picker-btn
    // { border-radius: 9px 0 0 9px }`), so the pair reads as one pill. Four
    // discrete longhands, not the `borderRadius` shorthand — RNW has no
    // per-side shorthand and a uniform value rounded all four corners here
    // before this fix.
    // ⚠️ FE FIX ROUND — the remaining `.tasks-picker-off` properties
    // (`app.css:9631-9645`) this file's own docblock above already flagged
    // as unconfirmed: a REAL accent border (`border: 1px solid var(--accent);
    // border-left: 0` — width 0 on the left only, not a transparent 1px
    // border on every side), the accent-tint ground, and the toolbar's own
    // `margin-left: calc(-1px - var(--toolbar-gap))` (`app.css:9425`, and
    // `--toolbar-gap` resolves to its base `.5rem` = 8px at every width this
    // batch was measured at — no narrower `--toolbar-gap` override applies
    // above 640px, `app.css:11430`/`:11596`/`:11662`) — welding the ✕ to
    // the trigger's now-square right edge by overlapping their two 1px
    // borders instead of leaving the row's own gap between them.
    off: {
      width: 26,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: -9,
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
      borderTopRightRadius: 9,
      borderBottomRightRadius: 9,
      borderTopWidth: 1,
      borderRightWidth: 1,
      borderBottomWidth: 1,
      borderLeftWidth: 0,
      borderStyle: 'solid',
      // ⚠️ TRANSPARENT, NOT `accent` — THE SAME TRAP AS THE TRIGGER'S PADDING.
      // `app.css:9631`'s standalone `.tasks-picker-off` really is
      // `1px solid var(--accent)`, and the toolbar overrides it at `:9550`
      // with `border-color: transparent`; its own comment says why — the
      // negative margin welds this to the button, and "an outline on one half
      // of a control whose other half has none is a seam down the middle of
      // it." The WIDTHS stay, because they are what keeps the two halves the
      // same height. Measured on both pages: Blade answers `rgba(0, 0, 0, 0)`
      // here, and this file answered accent until it was.
      borderColor: 'transparent',
      backgroundColor: tokens['accent-tint'],
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.accent,
    },
    offGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.accent,
    },
    offHover: {
      backgroundColor: tokens.accent,
    },
    offGlyphHover: {
      color: tokens['on-accent'],
    },
    // The popover's own final shape (decision A): a vertical list, not the
    // old in-flow wrapping row. `position`/width (Filter gets no max-height —
    // a scroll box would clip its Add-filter menu and inline listboxes,
    // step 9) are CSS's job; this file owns only the look — surface, border,
    // radii, padding — and the F5 direct-child reset below.
    panel: {
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      gap: 9.6,
    },
    // F5 — every direct panel child is `flexBasis: 'auto', flexGrow: 0,
    // flexShrink: 0`, so a `max-height`/`overflow-y` CSS rule can scroll the
    // list without any row itself shrinking (not applied to THIS panel per
    // the note above, but stated for consistency with its four siblings).
    head: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 9.6,
    },
    // `.tasks-picker-head > :first-child { margin-right: auto }`
    // (`app.css:9731`) — the actual mechanism that keeps the title pinned
    // left with "Clear" and the ✕ bunched together at the far right,
    // whatever their count. Not `justify-content: space-between` alone: with
    // three children that would spread all three evenly instead, putting
    // "Clear" in the geometric middle.
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: '800',
      letterSpacing: 0.86,
      textTransform: 'uppercase',
      color: tokens.faint,
      marginRight: 'auto',
    },
    clear: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: '600',
      color: tokens.brick,
    },
    // `.tasks-picker-clear:hover` (app.css:9740) — `color: var(--brick)` is
    // already this text's own rest colour; only the underline is new.
    clearHover: {
      textDecorationLine: 'underline',
    },
    // `.tasks-picker-close` (`app.css:9701-9715`) — injected by
    // `toolbar-picker.js`'s `fitClose()` on every Blade panel; drawn here for
    // real since a page entry's own runtime script never runs on an Inertia
    // screen (`resources/js/web/screens/App/Files.tsx`'s own identical
    // precedent and rationale, `Picker()`'s top docblock there).
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      // `margin: -.2rem -.25rem -.2rem 0` — pulls the glyph's own box back
      // into the head's padding on three sides so the injected control
      // costs the row no extra height. `marginLeft` stays at the default 0.
      marginTop: -3.2,
      marginRight: -4,
      marginBottom: -3.2,
      borderRadius: 6,
      backgroundColor: 'transparent',
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeHover: {
      backgroundColor: tokens['surface-2'],
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeGlyphHover: {
      color: tokens.ink,
    },
    // F5 — see `head` above.
    quick: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'column',
      gap: 4.8,
    },
    legend: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: '800',
      letterSpacing: 0.86,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    quickRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5.6,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 4,
      paddingHorizontal: 11.2,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    chipOn: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    // `.tasks-quick-chip:hover` (app.css:10350-10354) — never wins over
    // `.is-on` (see this file's own `hoveredChipKey` note); the icon keeps
    // its own unconditional `--faint` either way (`.tasks-quick-chip i` has
    // no `:hover` rule of its own).
    chipHover: {
      borderColor: tokens['ink-soft'],
    },
    chipGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.faint,
    },
    chipGlyphOn: {
      color: tokens.accent,
    },
    chipLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    chipLabelOn: {
      color: tokens.accent,
    },
    chipLabelHover: {
      color: tokens.ink,
    },
    // F5 — see `head` above.
    group: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
    },
    grid: {
      // `[data-filter-grid]` is one grid column now (F14, the popover's own
      // final shape) — this was already a plain column pre-popover, so
      // nothing here changed; it only stopped needing a CSS Grid twin to
      // agree with it.
      flexDirection: 'column',
      gap: 8,
    },
    field: {
      flexDirection: 'column',
      gap: 3.2,
    },
    fieldWide: {
      // `data-filter-field-wide` — `grid-column: 1 / -1`, RN has no such
      // axis; nothing to add beyond the marker.
    },
    caption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6.4,
      minHeight: 16.8,
    },
    captionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: '700',
      letterSpacing: 0.56,
      color: tokens.muted,
    },
    // ⚠️ `opacity: 0` IS THE BASE STATE, NOT AN OMISSION. The lead's CSS twin
    // (`app.css:10382-10386`, five arms per §9's "executed" note — hover AND
    // focus-within on the field, PLUS the trio's own hover/focus-within
    // since it is a direct child of the group rather than a grid cell, plus
    // `:focus-visible` on the ✕ itself) raises this to `opacity: 1`; with no
    // `0` stated here the twin has nothing to raise FROM and the ✕ is
    // permanently visible. `StyleSheet.create` is the identity function in
    // `@piju/ui` (no atomic-CSS rewrite), so every Tier A style resolves
    // inline and beats every `app.css` selector on specificity.
    //
    // ⚠️ AND THAT CUTS THE OTHER WAY TOO, for the SIXTH arm this file's own
    // `dataSet={{ filterDrop: ... }}` below exists for: `@media (pointer:
    // coarse) { [data-filter-drop] { opacity: 1 } }` (app.css:10429-10434)
    // is the Blade twin's own escape for a pointer that cannot hover at all
    // — "a control the reader cannot reveal is a control they cannot use,
    // and 'remove this filter' has no other way in" (app.css's own words,
    // just above that block). An inline `opacity: 0` beats that selector
    // exactly as it beats the other five, so stating the base here does not
    // merely leave this sixth arm a no-op the way it did before this pass —
    // it actively defeats a rule several inches of CSS were written to
    // guarantee. `dropRevealed` below now folds in `props.pointerIsCoarse`
    // for exactly this reason, the same signal `MineBoardColumn.tsx`/
    // `MineListRow.tsx` already take for their own hover-revealed tools.
    drop: {
      opacity: 0,
      paddingHorizontal: 1.6,
      minHeight: 20,
      minWidth: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dropRevealed: {
      opacity: 1,
    },
    dropGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    dropGlyphActive: {
      color: tokens.brick,
    },
    check: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    checkLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.muted,
    },
    trio: {
      flexBasis: 'auto',
      flexDirection: 'column',
      gap: 3.2,
      marginTop: 8,
    },
    trioGrid: {
      flexDirection: 'column',
      gap: 8,
    },
    valueInput: {
      width: '100%',
      height: 32,
      paddingHorizontal: 8.8,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.ink,
    },
    valueInputDisabled: {
      opacity: 0.45,
    },
    // F5 — see `head` above. "Add filter" sits directly under the quick
    // chips now (F14, the popover's own final shape), not in a footer row
    // after the sections.
    addWrap: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      zIndex: 30,
      position: 'relative',
    },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 4.8,
      paddingHorizontal: 8.8,
      borderRadius: 8,
    },
    addBtnGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.faint,
    },
    addBtnLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    // `.tasks-filter-add-btn:hover` (app.css:10491) — background self-only;
    // the glyph keeps its own unconditional `--faint` (no `i:hover` rule).
    addBtnHover: {
      backgroundColor: tokens['surface-2'],
    },
    addBtnLabelHover: {
      color: tokens.ink,
    },
    addCaret: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.faint,
    },
    // ⚠️ DOWNWARD — SETTLED WITH THE USER, DO NOT RE-LITIGATE (plan §10.1
    // item 5). `filters.blade.php:922` is `pos: bottom-left; offset: 6`: the
    // drop's top-left corner meets the trigger's bottom-left, 6px below. An
    // earlier draft opened it upward, which is a choice, not a copy, and it
    // covered the very fields the reader had just come from.
    addMenu: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 6,
      zIndex: 25,
      minWidth: 220,
      maxWidth: 280,
      paddingVertical: 6.4,
      paddingHorizontal: 6.4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.14,
      shadowRadius: 20,
    },
    // See `renderFloating`'s own docblock — cancels `addMenu`'s absolute
    // offsets for the one caller that hoists this box out to `HoistedPanel`'s
    // own `position: fixed` wrapper, which already places itself correctly.
    // `marginTop` stays `addMenu`'s own 6 — the gap under the Add-filter
    // button is settled with the user (see `addMenu`'s own docblock) and does
    // not depend on how this box is positioned.
    addMenuHoisted: {
      position: 'relative',
      top: 'auto',
      left: 'auto',
    },
    addList: {
      flexDirection: 'column',
      gap: 0.8,
    },
    addOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 5.6,
      paddingHorizontal: 6.4,
      borderRadius: 7,
    },
    addOptionFocused: {
      backgroundColor: tokens['surface-2'],
    },
    addOptionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      width: 16,
      textAlign: 'center',
      color: tokens.faint,
    },
    // `.tasks-filter-add-option:hover, :hover i` (app.css:10536-10537) —
    // unlike its own `:focus-visible` (an outline only, centrally handled),
    // hover turns both the glyph and the label `--accent`.
    addOptionGlyphHover: {
      color: tokens.accent,
    },
    addOptionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.ink,
    },
    addOptionLabelHover: {
      color: tokens.accent,
    },
    addEmpty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.muted,
      paddingVertical: 5.6,
      paddingHorizontal: 6.4,
    },
  });

  function renderField(field: MineFilterField): React.ReactElement | null {
    if (!field.drawn) return null;

    const dropRevealed = hoveredFieldDim === field.dimension || dropFocusedDim === field.dimension || props.pointerIsCoarse === true;
    const dropActive = dropHoveredDim === field.dimension || dropFocusedDim === field.dimension;

    const caption = (
      <View style={styles.caption} dataSet={{ filterCaption: '' }} testID={part(`field-${field.dimension}-caption`)}>
        <Text style={styles.captionLabel}>{field.caption}</Text>
        <Pressable
          role="button"
          accessibilityLabel={props.removeLabel}
          title={props.removeLabel}
          onPress={field.onRemove}
          onHoverIn={() => setDropHoveredDim(field.dimension)}
          onHoverOut={() => setDropHoveredDim((was) => (was === field.dimension ? null : was))}
          onFocus={() => setDropFocusedDim(field.dimension)}
          onBlur={() => setDropFocusedDim((was) => (was === field.dimension ? null : was))}
          style={[styles.drop, dropRevealed && styles.dropRevealed]}
          dataSet={{ filterDrop: field.dimension }}
          testID={part(`drop-${field.dimension}`)}
        >
          <Text style={[styles.dropGlyph, dropActive && styles.dropGlyphActive]}>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      </View>
    );

    if (field.kind === 'select') {
      return (
        <View
          key={field.dimension}
          style={styles.field}
          onPointerEnter={() => setHoveredFieldDim(field.dimension)}
          onPointerLeave={() => setHoveredFieldDim((was) => (was === field.dimension ? null : was))}
          dataSet={{ filterField: field.dimension }}
          testID={part(`field-${field.dimension}`)}
        >
          {caption}
          <MineInlinePicker
            value={field.value}
            options={[...field.options]}
            accessibilityLabel={field.caption}
            onChange={field.onChange}
            placeholder={field.placeholder}
            searchLabel={field.searchLabel}
            noMatchLabel={field.noMatchLabel}
            icon={props.icon}
            renderFloating={props.renderFloating}
            testID={part(`select-${field.dimension}`)}
          />
        </View>
      );
    }

    if (field.kind === 'toggle') {
      return (
        <View
          key={field.dimension}
          style={styles.field}
          onPointerEnter={() => setHoveredFieldDim(field.dimension)}
          onPointerLeave={() => setHoveredFieldDim((was) => (was === field.dimension ? null : was))}
          dataSet={{ filterField: field.dimension }}
          testID={part(`field-${field.dimension}`)}
        >
          {caption}
          <View style={styles.check}>
            <Switch
              value={field.checked}
              onValueChange={field.onChange}
              accessibilityLabel={field.toggleLabel}
              testID={part(`toggle-${field.dimension}`)}
            />
            <Pressable role="button" onPress={() => field.onChange(!field.checked)} testID={part(`toggle-${field.dimension}-label`)}>
              <Text style={styles.checkLabel}>{field.toggleLabel}</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    // The custom-field trio.
    return (
      <View
        key={field.dimension}
        style={styles.trio}
        onPointerEnter={() => setHoveredFieldDim(field.dimension)}
        onPointerLeave={() => setHoveredFieldDim((was) => (was === field.dimension ? null : was))}
        dataSet={{ filterField: field.dimension, filterTrio: '' }}
        testID={part(`field-${field.dimension}`)}
      >
        {caption}
        <View style={styles.trioGrid} dataSet={{ filterGrid: '' }}>
          <View style={styles.field}>
            <MineInlinePicker
              value={field.field.value}
              options={[...field.field.options]}
              accessibilityLabel={field.field.accessibilityLabel}
              onChange={field.field.onChange}
              icon={props.icon}
              renderFloating={props.renderFloating}
              testID={part('trio-field')}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.captionLabel}>{field.condition.caption}</Text>
            <MineInlinePicker
              value={field.condition.value}
              options={[...field.condition.options]}
              accessibilityLabel={field.condition.accessibilityLabel}
              onChange={field.condition.onChange}
              icon={props.icon}
              renderFloating={props.renderFloating}
              testID={part('trio-condition')}
            />
          </View>
          <View style={[styles.field, styles.fieldWide]} dataSet={{ filterFieldWide: '' }}>
            <Text style={styles.captionLabel}>{field.value.caption}</Text>
            <FieldInput
              defaultValue={field.value.text}
              key={`${field.dimension}-${field.value.resetToken}`}
              accessibilityLabel={field.value.accessibilityLabel}
              placeholder={field.value.placeholder}
              // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT — `color` on this
              // field is `--ink` (`styles.valueInput` above), which
              // `FieldInput` otherwise reuses for the placeholder too. Every
              // field Blade draws greys its placeholder the same way
              // (`app-drawer.css:3160`).
              placeholderTextColor={tokens.faint}
              maxLength={field.value.maxLength}
              editable={!field.value.disabled}
              onChangeText={field.value.onChangeText}
              onBlur={field.value.onCommit}
              onSubmitEditing={field.value.onCommit}
              style={[styles.valueInput, field.value.disabled && styles.valueInputDisabled]}
              dataSet={{ fieldValue: '' }}
              testID={part('trio-value')}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <>
      <Pressable
        ref={(node) => {
          triggerRef.current = node;
          group?.register(TRIGGER_ID, node);
        }}
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: open }}
        aria-controls={PANEL_ELEMENT_ID}
        onPress={() => setOpen(!open)}
        id={TRIGGER_ID}
        dataSet={props.isOn ? { pickerToggle: TRIGGER_ID, pickerOn: '', tip: props.label } : { pickerToggle: TRIGGER_ID, tip: props.label }}
        style={(state) => [
          styles.trigger,
          state.hovered && styles.triggerHovered,
          props.isOn && styles.triggerOn,
          open && !props.isOn && styles.triggerOpenNotOn,
        ]}
        testID={part('trigger')}
      >
        <Text style={[styles.triggerGlyph, props.isOn && styles.triggerGlyphOn]}>{props.icon('fas fa-filter')}</Text>
        <Text style={[styles.triggerLabel, props.isOn && styles.triggerLabelOn]} dataSet={{ pickerLabel: '' }}>
          {props.label}
        </Text>
      </Pressable>

      {props.isOn && props.clearHref !== null && (
        <Pressable
          role="link"
          href={props.clearHref}
          accessibilityLabel={props.clearLabel}
          title={props.clearLabel}
          onHoverIn={() => setOffHovered(true)}
          onHoverOut={() => setOffHovered(false)}
          style={[styles.off, offHovered && styles.offHover]}
          dataSet={{ pickerOff: TRIGGER_ID }}
          testID={part('clear')}
        >
          <Text style={[styles.offGlyph, offHovered && styles.offGlyphHover]}>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      )}

      {open && (
        <View
          id={PANEL_ELEMENT_ID}
          style={styles.panel}
          dataSet={{ pickerPanel: TRIGGER_ID }}
          testID={part('panel')}
        >
          <View style={styles.head}>
            <Text style={styles.title}>{props.panelTitle}</Text>
            {props.isOn && props.clearHref !== null && (
              <Pressable
                role="link"
                href={props.clearHref}
                onHoverIn={() => setClearLinkHovered(true)}
                onHoverOut={() => setClearLinkHovered(false)}
                testID={part('clear-link')}
              >
                <Text style={[styles.clear, clearLinkHovered && styles.clearHover]}>{props.clearLabel}</Text>
              </Pressable>
            )}
            {props.closeLabel !== undefined && (
              <Pressable
                onPress={closePanel}
                accessibilityLabel={props.closeLabel}
                title={props.closeLabel}
                onHoverIn={() => setCloseHovered(true)}
                onHoverOut={() => setCloseHovered(false)}
                onFocus={() => setCloseFocused(true)}
                onBlur={() => setCloseFocused(false)}
                style={[styles.close, closeActive && styles.closeHover]}
                testID={part('close')}
              >
                <Text style={[styles.closeGlyph, closeActive && styles.closeGlyphHover]} aria-hidden>
                  {props.icon('fas fa-xmark')}
                </Text>
              </Pressable>
            )}
          </View>

          <View style={styles.quick} dataSet={{ quickFilters: '' }}>
            <Text style={styles.legend}>{props.quickFiltersLabel}</Text>
            <View style={styles.quickRow}>
              {props.quickChips.map((chip) => (
                <Pressable
                  key={chip.key}
                  role="link"
                  href={chip.href}
                  aria-current={chip.isOn ? 'true' : undefined}
                  onHoverIn={() => setHoveredChipKey(chip.key)}
                  onHoverOut={() => setHoveredChipKey((was) => (was === chip.key ? null : was))}
                  dataSet={{ quick: chip.key }}
                  style={[styles.chip, !chip.isOn && hoveredChipKey === chip.key && styles.chipHover, chip.isOn && styles.chipOn]}
                  testID={part(`quick-${chip.key}`)}
                >
                  <Text style={[styles.chipGlyph, chip.isOn && styles.chipGlyphOn]}>{props.icon(chip.icon)}</Text>
                  <Text
                    style={[styles.chipLabel, !chip.isOn && hoveredChipKey === chip.key && styles.chipLabelHover, chip.isOn && styles.chipLabelOn]}
                  >
                    {chip.label}
                  </Text>
                  {chip.isOn && (
                    // `filters.blade.php:381-383` — inside the chip, beside
                    // the label, said out loud whether or not the accent
                    // colour reaches the reader. Item 6, stage 6 fix round.
                    <Text style={[styles.chipLabel, styles.chipLabelOn]} testID={part(`quick-${chip.key}-state`)}>
                      {props.quickOnLabel}
                    </Text>
                  )}
                </Pressable>
              ))}
            </View>
          </View>

          {/* F14 — "Add filter" sits directly under the quick chips, before
              the set sections (the popover's own final shape). */}
          <View style={styles.addWrap} dataSet={{ filterAdd: '' }}>
            {anyOffered && (
              <Pressable
                ref={(node) => {
                  addTriggerRef.current = node;
                }}
                role="button"
                aria-haspopup="menu"
                accessibilityState={{ expanded: addOpen }}
                onPress={() => setAddOpen((was) => !was)}
                onHoverIn={() => setAddBtnHovered(true)}
                onHoverOut={() => setAddBtnHovered(false)}
                style={[styles.addBtn, addBtnHovered && styles.addBtnHover]}
                testID={part('add')}
              >
                <Text style={styles.addBtnGlyph}>{props.icon('fas fa-plus')}</Text>
                <Text style={[styles.addBtnLabel, addBtnHovered && styles.addBtnLabelHover]}>{props.addFilterLabel}</Text>
                <Text style={styles.addCaret}>{props.icon('fas fa-chevron-down')}</Text>
              </Pressable>
            )}

            {addOpen && (props.renderFloating ?? inFlow)(
              <View
                role="menu"
                accessibilityLabel={props.addFilterLabel}
                style={[styles.addMenu, props.renderFloating !== undefined && styles.addMenuHoisted]}
                testID={part('add-panel')}
              >
                {/**
                 * `role="presentation"` — STAGE 6 FIX ROUND. `role="menu"`'s
                 * owned children are `menuitem`/`group`/`separator`
                 * (`filters.blade.php`'s own `.tasks-filter-add-list` is the
                 * same structural wrapper, styling only); a plain `View`
                 * between the `menu` and its `menuitem` rows, with no role
                 * of its own, breaks that owned-elements relationship for
                 * assistive tech. `role="presentation"` strips this box out
                 * of the accessibility tree so the menu connects straight
                 * to its rows — the same idiom `Meter.tsx:55`/`StatsView
                 * .tsx:756` already use for a purely structural box.
                 */}
                <View style={styles.addList} role="presentation">
                  {offerable.length === 0 && <Text style={styles.addEmpty}>{props.noMoreFiltersLabel}</Text>}
                  {offerable.map((field, index) => (
                    <Pressable
                      key={field.dimension}
                      ref={(node) => {
                        itemRefs.current[index] = node;
                      }}
                      role="menuitem"
                      tabIndex={index === activeAddIndex ? 0 : -1}
                      onPress={() => {
                        field.onReveal();
                        closeAddMenu();
                      }}
                      onFocus={() => setActiveAddIndex(index)}
                      onKeyDown={(event) => onAddKeyDown(event, index)}
                      onHoverIn={() => setHoveredAddOptionDim(field.dimension)}
                      onHoverOut={() => setHoveredAddOptionDim((was) => (was === field.dimension ? null : was))}
                      style={(state) => [styles.addOption, (state.focused || state.hovered) && styles.addOptionFocused]}
                      testID={part(`add-${field.dimension}`)}
                    >
                      <Text style={[styles.addOptionGlyph, hoveredAddOptionDim === field.dimension && styles.addOptionGlyphHover]}>
                        {props.icon(field.offerIcon)}
                      </Text>
                      <Text style={[styles.addOptionLabel, hoveredAddOptionDim === field.dimension && styles.addOptionLabelHover]}>
                        {field.caption}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>

          {props.groups.map((g) => (
            <View key={g.key} style={styles.group} dataSet={{ filterGroup: g.key }} testID={part(`group-${g.key}`)}>
              <View style={styles.grid} dataSet={{ filterGrid: '' }}>
                {g.fields.filter((f) => f.kind !== 'trio').map((f) => renderField(f))}
              </View>
              {g.fields.filter((f) => f.kind === 'trio').map((f) => renderField(f))}
            </View>
          ))}
        </View>
      )}
    </>
  );
}
