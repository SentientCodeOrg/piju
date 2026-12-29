/**
 * The order picker — the Tier A twin of
 * `resources/views/app/partials/sort-menu.blade.php`'s `.tasks-picker.tasks-sort-menu`,
 * for `/mine`'s toolbar. Stage 6, batch 4.
 *
 * ⚠️ THE STACKED SHAPE ONLY. `sort-menu.blade.php` draws a second shape —
 * one row per order, the current one lit, no add/remove — whenever
 * `TaskSort::stacks()` is false; the partial's own comment says that shape
 * has no caller outside Home ("Home was the one screen that groups this
 * way... treat it as untested when you change anything under it"), and
 * `stacks()` is true on every view `/mine` draws. This file does not build
 * the untested branch.
 *
 * ⚠️ NO GRIP, AND NO `.tasks-sort-move`-STYLE POINTER HANDLE AT ALL —
 * SETTLED WITH THE USER. `sort-drag.js` swaps two chevron links for a grip
 * only after binding a drag engine (`window.TasksDrag`) that this page never
 * loads (`app-my-tasks-1.js`'s own bundle, not the Inertia host's); a static
 * grip glyph with nothing behind it would be a handle that does nothing.
 * Reordering here is the SAME pair `sort-drag.js:89` degrades to when its
 * engine is absent: two ordinary links, one up, one down, each carrying the
 * href the server already computed for that exact move
 * (`MineScreen::toolbarChrome()`'s `upHref`/`downHref` — see this file's own
 * `MineSortPanelRow` docblock). The drag half — `.tasks-sort-grip`,
 * `.is-draggable`, `window.TasksDrag` — is stage 6b.
 *
 * ⚠️ THE ✕ AND THE TWO CHEVRONS ARE OMITTED EXACTLY WHERE BLADE OMITS THEM,
 * AND THE SERVER HAS ALREADY DECIDED. `sort-menu.blade.php:190,199` gates the
 * up/down chevrons on `$at > 0` / `$at < $sortCount - 1`;
 * `MineScreen::toolbarChrome()` (`app/Services/Mine/MineScreen.php:938-946`)
 * bakes that same test into whether `upHref`/`downHref` are PRESENT on the
 * row at all. This file reads presence, not position — it does not count
 * `rows` itself or re-derive "first"/"last", which is how a client copy and
 * the server's own answer come to disagree.
 *
 * ⚠️ A DISCLOSURE, NOT A MENU — dev-docs/vanilla-maps/stage6-build-plan.md
 * §1.4(b). `role="menuitem"` may hold no interactive descendant, and one
 * order's own row carries two chevrons, a direction toggle and a ✕ — four —
 * so this panel wears no menu role at all and every control is its own Tab
 * stop in ordinary DOM order. The ONE part of this file that IS a menu is
 * "Add sort" (§1.4(a)), because each of ITS rows is a single plain link with
 * nothing else on it.
 *
 * ⚠️ ESCAPE IS NOT HANDLED HERE. §1.3 row 5 gives document-level Escape to
 * the coordinator's Tier B half (`useMinePickerEscape.ts`, batch 1) — this
 * file's own `onKeyDown` answers ONLY the roving keys `MineColumnMenu.tsx`
 * already established (`ArrowDown`/`ArrowUp`/`Home`/`End`) for "Add sort",
 * and touches nothing that would stop that document listener from also
 * seeing the same keystroke.
 *
 * ⚠️ EVERY CAPTION ARRIVES AS A PLAIN FINISHED STRING — THIS COMPONENT CALLS
 * NO TRANSLATOR ITSELF (`TierAStaysPortableTest` refuses `PijuT` outright).
 * `sort`/`sort_manual` happen to live in the `js` lang group (a sub-tasks
 * menu reuses them); `group`, `clear_sorts`, `clear_grouping`, `add_sort`,
 * `remove_sort`, `move_sort_up`, `move_sort_down` and the `sorts_count`
 * choice string are root-scope only (checked directly against
 * `lang/{en,it,es}/app.php`, not assumed) and are resolved server-side into
 * `toolbarChrome.labels`/`toolbarChrome.sortsCountLabel`
 * (`MineScreen::toolbarChrome()`, stage 6 fix round `6c04441d`) —
 * `SortPicker.tsx` reads both and hands this file the finished words, never
 * a key. This file's own props document exactly which `lang/en/app.php` key
 * backs each, the way `MineCalendarNavStep`'s own docblock already does for
 * a same-shape gap.
 */

import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useMinePickerGroup } from './MinePickerGroup';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

const ID = 'tasks-sort-btn' as const;
const PANEL_ID = 'tasks-sort-btn-panel';

/**
 * One order already in the stack — structurally `MineToolbarSortRow`
 * (`resources/js/web/app/mine/props.ts`), restated locally per
 * `TierAStaysPortableTest`'s import guard (`MineBoardDetails.tsx:232` is the
 * precedent: a Tier A file may not import `/web/` even as a type).
 */
export interface MineSortPanelRow {
  key: string;
  /** The team's own field name, or the resolved translation — `sort-menu.blade.php:85-86`'s `$sortName`, already run. */
  name: string;
  /** A full Font Awesome class, `fas`/`far` prefix included. */
  icon: string;
  /** `sort-menu.blade.php:220`'s `$sortDirection(...)`, already resolved — the direction toggle's own visible word. */
  dirLabel: string;
  dirHref: string;
  /** Absent at the top of the stack — `$at === 0`. */
  upHref?: string;
  /** Absent at the bottom of the stack — `$at === $sortCount - 1`. */
  downHref?: string;
  dropHref: string;
}

/** One order not yet in the stack — structurally `MineToolbarSortAddOption`. */
export interface MineSortPanelAddOption {
  key: string;
  name: string;
  icon: string;
  href: string;
}

export interface MineSortPanelProps {
  /**
   * The trigger's own word and tooltip ONLY — `sort-menu.blade.php:103-106`'s
   * `$sortLabel`: `app.sort` ("Sort") when `rows` is empty, else the
   * server's own resolved `trans_choice('app.sorts_count', count)` ("2
   * sorts"), already finished by the host; see this file's own top docblock
   * on `sorts_count`.
   *
   * ⚠️ NOT the panel head's title too — CORRECTED, THIS FILE'S OWN EARLIER
   * DOCBLOCK HAD THAT WRONG. `sort-menu.blade.php:139` draws the head's own
   * title as the UNCONDITIONAL `__('app.sort')`, regardless of `rows`'
   * count; `title` below is that separate, unchanging word. Conflating the
   * two made the panel head read "2 sorts" instead of "Sort" the moment
   * anything was stacked.
   */
  label: string;
  /**
   * The panel head's own title — ALWAYS "Sort", unconditionally, however
   * many `rows` there are (`sort-menu.blade.php:139` — unlike `label`
   * above, which the trigger and its tooltip read and which DOES vary with
   * the count). `MineGroupPanelProps.title` is the matching precedent.
   */
  title: string;
  rows: readonly MineSortPanelRow[];
  addOptions: readonly MineSortPanelAddOption[];
  /** Absent when nothing is sorted — `sort-menu.blade.php:123`'s own gate on the outside ✕ and the head's own "Clear" link. */
  clearHref?: string;
  /** `app.clear_sorts` — the outside ✕'s aria-label/tooltip AND the panel head's "Clear" link text, one string in both places, exactly as Blade uses it twice. */
  clearLabel: string;
  /** `app.js.close_panel` — the ✕ `toolbar-picker.js:252-290` injects into every panel's own head at runtime; drawn here for real. */
  closeLabel: string;
  /** `app.sort_manual` — the empty state's own sentence, drawn when `rows` is empty (`sort-menu.blade.php:230-238`). */
  manualLabel: string;
  /** `app.add_sort` — the caption above the add-list, drawn only when `addOptions` is non-empty. */
  addCaption: string;
  /** `app.remove_sort` — every row's own ✕. */
  removeLabel: string;
  /** `app.move_sort_up`. */
  moveUpLabel: string;
  /** `app.move_sort_down`. */
  moveDownLabel: string;
  /** `app.reorder_sort` — the grip's accessible instruction. */
  reorderLabel: string;
  /** `(glyph: string) => React.ReactNode` — the seam every Tier A component injects icons through; see `MineBoardDetails.tsx`'s own top docblock. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = {
  trigger: 'fas fa-arrow-down-short-wide',
  off: 'fas fa-xmark',
  close: 'fas fa-xmark',
  direction: 'fas fa-right-left',
  drop: 'fas fa-xmark',
  up: 'fas fa-chevron-up',
  down: 'fas fa-chevron-down',
  grip: 'fas fa-grip-vertical',
  add: 'fas fa-plus',
  // `TaskSort::ICONS[TaskSort::MANUAL]` (`app/Services/TaskSort.php:230`) — a
  // design constant, not a translated string, so it is safe to name here the
  // same way every other glyph in this table is.
  manual: 'fas fa-grip-vertical',
};

export function MineSortPanel(props: MineSortPanelProps): React.ReactElement {
  const tokens = useTokens();
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  const open = group ? group.isOpen(ID) : solo;
  const triggerRef = useRef<FocusHandle | null>(null);
  const isOn = props.clearHref !== undefined;

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  function setOpen(next: boolean): void {
    if (group) {
      if (next) {
        group.open(ID);
      } else {
        group.close(ID);
      }
    } else {
      setSolo(next);
    }
  }

  // §1.3 row 4 — the panel's own ✕. `useMinePickerEscape.ts`'s own
  // `focusTrigger` is for the coordinator to call from OUTSIDE this
  // component (§1.3 row 5); this file already holds `triggerRef` itself, so
  // its own close button uses it directly — `MineSavedViews.tsx:167-170` is
  // the matching, already-landed precedent.
  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  // ---- "Add sort" — §1.4(a)'s menu shape, roving flattened from `MineColumnMenu.tsx:155-210` ----
  const addRefs = useRef<Array<FocusHandle | null>>([]);
  const addCount = props.addOptions.length;
  const [addActive, setAddActive] = useState(0);
  // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459).
  const [triggerHovered, setTriggerHovered] = useState(false);
  // `.tasks-picker-off:hover` (app.css:9647).
  const [offHovered, setOffHovered] = useState(false);
  // `.tasks-picker-clear:hover` (app.css:9740).
  const [clearLinkHovered, setClearLinkHovered] = useState(false);
  // `.tasks-picker-close:hover, :focus-visible` (app.css:9718-9722).
  const [closeHovered, setCloseHovered] = useState(false);
  const [closeFocused, setCloseFocused] = useState(false);
  const closeActive = closeHovered || closeFocused;
  // `.tasks-sort-move a:hover` (app.css:9791) — keyed per row since each is
  // its own `Pressable` in a `.map()`.
  const [hoveredMoveKey, setHoveredMoveKey] = useState<string | null>(null);
  // `.tasks-sort-dir:hover` (app.css:10256).
  const [hoveredDirKey, setHoveredDirKey] = useState<string | null>(null);
  // `.tasks-sort-drop:hover` (app.css:10264).
  const [hoveredDropKey, setHoveredDropKey] = useState<string | null>(null);
  // `.tasks-sort-add-option:hover, :hover i` (app.css:10301-10302).
  const [hoveredAddKey, setHoveredAddKey] = useState<string | null>(null);

  function focusAddAt(index: number): void {
    if (addCount === 0) {
      return;
    }

    const next = ((index % addCount) + addCount) % addCount;

    setAddActive(next);
    addRefs.current[next]?.focus();
  }

  function onAddKeyDown(event: { key: string; preventDefault: () => void }, index: number): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAddAt(index + 1);

      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAddAt(index - 1);

      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusAddAt(0);

      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusAddAt(addCount - 1);
    }
  }

  const styles = StyleSheet.create({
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
      // ⚠️ FE FIX ROUND — `app.css:9562-9577`'s `.tasks-picker-btn` states
      // font-family/size/weight/color on the BUTTON itself, not on a nested
      // span; Blade's label then inherits them for free. A react-native-web
      // `Pressable` renders a real `<button>` too, but `StyleSheet.create` is
      // the identity function (`packages/ui/style.ts:171-182`) — nothing
      // here was ever forwarded to THIS node, only to the nested `label`
      // Text below, so the button itself fell to the UA default button font
      // (Arial 13.3333px/400, measured black). Named here to match the CSS
      // rule at the same node it is written on, matching `rnw-text-default-
      // font`'s own lesson: a Tier A node draws in the wrong face unless it
      // names `tokens['font-sans']` itself.
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
    },
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
      // `.tasks-picker-btn.is-on { color: var(--accent) }` — stated on the
      // button for the same reason the base `trigger.color` above is.
      color: tokens.accent,
      // ⚠️ WELDS TO THE CLEAR ✕ — app.css's `.tasks-picker:has(.tasks-picker-off)
      // .tasks-picker-btn { border-radius: 9px 0 0 9px }` fires in exactly
      // this state (a clear ✕ beside the trigger — see `isOn` above, which
      // is defined by the identical condition `props.clearHref !==
      // undefined`), and no CSS twin for it exists in `app.css`'s stage 6
      // tail block (`:has()` needs one — dev-docs/vanilla-maps/
      // stage6-build-plan.md §9's own principle). Even if one existed it
      // would lose: `StyleSheet.create` is the identity function, so this
      // file's own inline `borderRadius: 9` always wins over `app.css`. So
      // it is stated here instead, the only place that can win.
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    triggerOpen: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens['ink-soft'],
    },
    // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459) — placed
    // after `triggerOn`/`triggerOpen` in the style array below, matching
    // `MineBoardDetails.tsx`'s own identical `triggerHover`.
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
    },
    glyphOn: {
      color: tokens.accent,
    },
    glyphOpen: {
      color: tokens['ink-soft'],
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
      lineHeight: 18,
    },
    labelOn: {
      color: tokens.accent,
    },
    off: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 26,
      height: 32,
      borderTopRightRadius: 9,
      borderBottomRightRadius: 9,
      backgroundColor: tokens['accent-tint'],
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
    // old in-flow wrapping row. `position`/width/max-height are CSS's job
    // (step 2); this file owns only the look — surface, border, radii,
    // padding — and the F5 direct-child reset below.
    panel: {
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      gap: 4,
    },
    // F5 — every direct panel child is `flexBasis: 'auto', flexGrow: 0,
    // flexShrink: 0`, so a `max-height`/`overflow-y` CSS rule (step 2) can
    // scroll the list without any row itself shrinking.
    head: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 9.6,
      paddingBottom: 4,
    },
    headStart: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9.6,
      marginRight: 'auto',
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      letterSpacing: 1.4,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    clearLink: {},
    clearLinkLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: 600,
      color: tokens.brick,
    },
    // `.tasks-picker-clear:hover` (app.css:9740) — `color: var(--brick)` is
    // already this text's own rest colour; only the underline is new.
    clearLinkLabelHover: {
      textDecorationLine: 'underline',
    },
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      // `margin: -.2rem -.25rem -.2rem 0` (`app.css:9701-9715`,
      // `.tasks-picker-close`) — pulls the glyph's own box back into the
      // head's padding on three sides so the injected control costs the row
      // no extra height. `marginLeft` is left at the default 0.
      marginTop: -3.2,
      marginRight: -4,
      marginBottom: -3.2,
      borderRadius: 6,
      backgroundColor: 'transparent',
      // ⚠️ FE FIX ROUND — same button-level fix as `trigger` above:
      // `.tasks-picker-close` states font-size/color on the button itself
      // (`font-size: .82rem`, `color: var(--faint)`), which this node never
      // carried, falling to the UA default (measured black/13.3333px).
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
    empty: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.faint,
    },
    emptyLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.muted,
    },
    // F5 — see `head` above.
    rows: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'column',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 4.8,
      paddingHorizontal: 4,
      borderRadius: 8,
    },
    rowRule: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderTopColor: tokens.line,
    },
    move: {
      flexDirection: 'column',
      justifyContent: 'center',
      width: 14,
      minHeight: 22,
    },
    moveLink: {
      alignItems: 'center',
    },
    moveGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.faint,
    },
    // `.tasks-sort-move a:hover` (app.css:9791).
    moveGlyphHover: {
      color: tokens.ink,
    },
    grip: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 22,
    },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    fieldGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      width: 14,
      textAlign: 'center',
      color: tokens.faint,
    },
    fieldLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.ink,
    },
    dir: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingVertical: 2.4,
      paddingHorizontal: 7.2,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 8,
    },
    // `.tasks-sort-dir:hover` (app.css:10256) — `border-color`/`color`, both
    // to `--accent`.
    dirHover: {
      borderColor: tokens.accent,
    },
    dirGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      color: tokens.muted,
    },
    dirGlyphHover: {
      color: tokens.accent,
    },
    dirLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      color: tokens.muted,
    },
    dirLabelHover: {
      color: tokens.accent,
    },
    drop: {
      paddingVertical: 2.4,
      paddingHorizontal: 4,
    },
    dropGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
    },
    // `.tasks-sort-drop:hover` (app.css:10264).
    dropGlyphHover: {
      color: tokens.brick,
    },
    // F5 — see `head` above. "Add sort" is a column menu now (§4's own
    // table), not a wrapping row of pill chips.
    add: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'column',
      gap: 4,
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderTopColor: tokens.line,
    },
    addLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingBottom: 2,
    },
    addGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      color: tokens.faint,
    },
    addLabelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    addMenu: {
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
    // `.tasks-sort-add-option:hover, :hover i` (app.css:10301-10302) —
    // `border-color`/`color`, both to `--accent`, on the chip AND its glyph.
    // Restated as a background wash now the row is full-width, not a pill.
    addOptionHover: {
      backgroundColor: tokens['surface-2'],
    },
    addOptionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    addOptionGlyphHover: {
      color: tokens.accent,
    },
    addOptionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.ink,
    },
    addOptionLabelHover: {
      color: tokens.accent,
    },
  });

  return (
    <>
      <Pressable
        ref={(node) => {
          triggerRef.current = node;
          group?.register(ID, node);
        }}
        onPress={(): void => setOpen(!open)}
        accessibilityLabel={props.label}
        role="button"
        accessibilityState={{ expanded: open }}
        aria-controls={PANEL_ID}
        id={ID}
        dataSet={isOn ? { pickerToggle: ID, pickerOn: '', tip: props.label } : { pickerToggle: ID, tip: props.label }}
        onHoverIn={() => setTriggerHovered(true)}
        onHoverOut={() => setTriggerHovered(false)}
        style={[
          styles.trigger,
          isOn ? styles.triggerOn : undefined,
          open && !isOn ? styles.triggerOpen : undefined,
          triggerHovered && styles.triggerHover,
        ]}
        testID={part('trigger')}
      >
        <Text style={[styles.glyph, isOn ? styles.glyphOn : undefined, open && !isOn ? styles.glyphOpen : undefined]} aria-hidden>
          {props.icon(GLYPH.trigger)}
        </Text>
        <Text style={[styles.label, isOn ? styles.labelOn : undefined]} dataSet={{ pickerLabel: '' }}>
          {props.label}
        </Text>
      </Pressable>

      {props.clearHref !== undefined && (
        <Pressable
          href={props.clearHref}
          role="link"
          accessibilityLabel={props.clearLabel}
          title={props.clearLabel}
          onHoverIn={() => setOffHovered(true)}
          onHoverOut={() => setOffHovered(false)}
          dataSet={{ pickerOff: ID }}
          style={[styles.off, offHovered && styles.offHover]}
          testID={part('off')}
        >
          <Text style={[styles.offGlyph, offHovered && styles.offGlyphHover]} aria-hidden>
            {props.icon(GLYPH.off)}
          </Text>
        </Pressable>
      )}

      {open && (
        <View id={PANEL_ID} style={styles.panel} dataSet={{ pickerPanel: ID }} testID={part('panel')}>
          <View style={styles.head}>
            <View style={styles.headStart}>
              <Text style={styles.title}>{props.title}</Text>
              {props.clearHref !== undefined && (
                <Pressable
                  href={props.clearHref}
                  role="link"
                  onHoverIn={() => setClearLinkHovered(true)}
                  onHoverOut={() => setClearLinkHovered(false)}
                  style={styles.clearLink}
                  testID={part('clear')}
                >
                  <Text style={[styles.clearLinkLabel, clearLinkHovered && styles.clearLinkLabelHover]}>{props.clearLabel}</Text>
                </Pressable>
              )}
            </View>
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
                {props.icon(GLYPH.close)}
              </Text>
            </Pressable>
          </View>

          {props.rows.length === 0 ? (
            <View style={styles.empty} testID={part('empty')}>
              <Text style={styles.emptyGlyph} aria-hidden>
                {props.icon(GLYPH.manual)}
              </Text>
              <Text style={styles.emptyLabel}>{props.manualLabel}</Text>
            </View>
          ) : (
            <View
              style={styles.rows}
              dataSet={props.rows.length > 1 ? { sortRows: '', sortMany: '' } : { sortRows: '' }}
              testID={part('rows')}
            >
              {props.rows.map((row, index) => (
                <View
                  key={row.key}
                  style={[styles.row, index > 0 ? styles.rowRule : undefined]}
                  dataSet={{ sortRow: '', sortKey: row.key, sortDirHref: row.dirHref }}
                  testID={part(`row-${row.key}`)}
                >
                  <View style={styles.move}>
                    <Pressable
                      role="button"
                      accessibilityLabel={props.reorderLabel}
                      title={props.reorderLabel}
                      dataSet={{ sortGrip: '' }}
                      style={styles.grip}
                      testID={part(`grip-${row.key}`)}
                    >
                      <Text style={styles.moveGlyph} aria-hidden>{props.icon(GLYPH.grip)}</Text>
                    </Pressable>
                    {row.upHref !== undefined && (
                      <Pressable
                        href={row.upHref}
                        role="link"
                        dataSet={{ sortMoveLink: 'up' }}
                        accessibilityLabel={props.moveUpLabel}
                        title={props.moveUpLabel}
                        onHoverIn={() => setHoveredMoveKey(`${row.key}:up`)}
                        onHoverOut={() => setHoveredMoveKey((was) => (was === `${row.key}:up` ? null : was))}
                        style={styles.moveLink}
                        testID={part(`up-${row.key}`)}
                      >
                        <Text style={[styles.moveGlyph, hoveredMoveKey === `${row.key}:up` && styles.moveGlyphHover]} aria-hidden>
                          {props.icon(GLYPH.up)}
                        </Text>
                      </Pressable>
                    )}
                    {row.downHref !== undefined && (
                      <Pressable
                        href={row.downHref}
                        role="link"
                        dataSet={{ sortMoveLink: 'down' }}
                        accessibilityLabel={props.moveDownLabel}
                        title={props.moveDownLabel}
                        onHoverIn={() => setHoveredMoveKey(`${row.key}:down`)}
                        onHoverOut={() => setHoveredMoveKey((was) => (was === `${row.key}:down` ? null : was))}
                        style={styles.moveLink}
                        testID={part(`down-${row.key}`)}
                      >
                        <Text style={[styles.moveGlyph, hoveredMoveKey === `${row.key}:down` && styles.moveGlyphHover]} aria-hidden>
                          {props.icon(GLYPH.down)}
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  <View style={styles.field}>
                    <Text style={styles.fieldGlyph} aria-hidden>
                      {props.icon(row.icon)}
                    </Text>
                    <Text style={styles.fieldLabel}>{row.name}</Text>
                  </View>

                  <Pressable
                    href={row.dirHref}
                    role="link"
                    onHoverIn={() => setHoveredDirKey(row.key)}
                    onHoverOut={() => setHoveredDirKey((was) => (was === row.key ? null : was))}
                    style={[styles.dir, hoveredDirKey === row.key && styles.dirHover]}
                    testID={part(`dir-${row.key}`)}
                  >
                    <Text style={[styles.dirGlyph, hoveredDirKey === row.key && styles.dirGlyphHover]} aria-hidden>
                      {props.icon(GLYPH.direction)}
                    </Text>
                    <Text style={[styles.dirLabel, hoveredDirKey === row.key && styles.dirLabelHover]}>{row.dirLabel}</Text>
                  </Pressable>

                  <Pressable
                    href={row.dropHref}
                    role="link"
                    accessibilityLabel={props.removeLabel}
                    title={props.removeLabel}
                    onHoverIn={() => setHoveredDropKey(row.key)}
                    onHoverOut={() => setHoveredDropKey((was) => (was === row.key ? null : was))}
                    style={styles.drop}
                    testID={part(`drop-${row.key}`)}
                  >
                    <Text style={[styles.dropGlyph, hoveredDropKey === row.key && styles.dropGlyphHover]} aria-hidden>
                      {props.icon(GLYPH.drop)}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {addCount > 0 && (
            <View style={styles.add} testID={part('add')}>
              <View style={styles.addLabel}>
                <Text style={styles.addGlyph} aria-hidden>
                  {props.icon(GLYPH.add)}
                </Text>
                <Text style={styles.addLabelText}>{props.addCaption}</Text>
              </View>
              <View role="menu" accessibilityLabel={props.addCaption} style={styles.addMenu}>
                {props.addOptions.map((option, index) => (
                  <Pressable
                    key={option.key}
                    ref={(node) => {
                      addRefs.current[index] = node;
                    }}
                    href={option.href}
                    role="menuitem"
                    tabIndex={index === addActive ? 0 : -1}
                    onFocus={(): void => setAddActive(index)}
                    onKeyDown={(event): void => onAddKeyDown(event, index)}
                    onHoverIn={() => setHoveredAddKey(option.key)}
                    onHoverOut={() => setHoveredAddKey((was) => (was === option.key ? null : was))}
                    style={[styles.addOption, hoveredAddKey === option.key && styles.addOptionHover]}
                    testID={part(`add-${option.key}`)}
                  >
                    <Text style={[styles.addOptionGlyph, hoveredAddKey === option.key && styles.addOptionGlyphHover]} aria-hidden>
                      {props.icon(option.icon)}
                    </Text>
                    <Text style={[styles.addOptionLabel, hoveredAddKey === option.key && styles.addOptionLabelHover]}>{option.name}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      )}
    </>
  );
}
