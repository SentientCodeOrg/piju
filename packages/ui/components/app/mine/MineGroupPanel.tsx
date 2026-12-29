/**
 * The grouping picker — the Tier A twin of
 * `resources/views/app/partials/group-menu.blade.php`'s
 * `.tasks-picker.tasks-group-menu`, for `/mine`'s toolbar. Stage 6, batch 4.
 *
 * ⚠️ STRUCTURALLY `MineColumnMenu.tsx` — a menu of one-choice rows is exactly
 * what this is (dev-docs/vanilla-maps/stage6-build-plan.md §2.1). `role="menu"`
 * on the panel, `role="menuitem"` per row, an `itemRefs` array of
 * `FocusHandle` (never a DOM type), `focusAt()` wrapping modulo,
 * `ArrowDown`/`ArrowUp`/`Home`/`End` and a mount-time
 * `itemRefs.current[0]?.focus()` — all copied from `MineColumnMenu.tsx:155-210`,
 * which the plan names as "the only menu in the tree that implements
 * Home/End". Two differences the source dictates rather than this file:
 *
 * - Every row here is a real `<a role="menuitem">` (§2.0a), not a
 *   `Pressable` with `onPress` — group options are ordinary links in Blade
 *   too (`group-menu.blade.php`'s own top docblock: "EVERY CONTROL IN HERE
 *   IS AN ORDINARY LINK"), and rule 4 of §0 forbids a control from carrying
 *   both `href` and `onPress`.
 * - The row already in force is not a link at all — `group-menu.blade.php:
 *   118-119` draws it as a bare `<span aria-current="true">`, because there
 *   is nowhere for it to go. It is therefore left OUT of the roving order:
 *   there is no press for a keyboard reader to land on and find inert, and
 *   Blade's own version was never a Tab stop either.
 *
 * ⚠️ `MineColumnMenu.tsx` ITSELF DOES NOT YET SET AN EXPLICIT `tabIndex`
 * ANYWHERE — CHECKED, NOT ASSUMED (`grep tabIndex` on that file matches only
 * a comment). Copying it "exactly" for the roving mechanism therefore does
 * NOT extend to its tabIndex handling, because §1.4(a)'s own warning (dated
 * the same day as this contract) is what says every inactive row needs an
 * explicit `tabIndex={-1}` and the active one `tabIndex={0}` — a rule
 * `MineColumnMenu.tsx`'s three plain buttons happen not to need answered
 * today (three independent Tab stops is a smaller defect on a 3-row panel
 * than on a page with many of them), but this panel's row COUNT is
 * data-driven and answers it properly: `activeIndex` is tracked as state,
 * updated by both the roving keys and by focus arriving any other way (a
 * mouse click), so the one tab stop always follows whichever row was last
 * reached. See this batch's own report — this is worth fixing in
 * `MineColumnMenu.tsx` too, which is why it is flagged there rather than
 * copied silently.
 *
 * ⚠️ ESCAPE IS NOT HANDLED HERE, UNLIKE `MineColumnMenu.tsx`'s OWN
 * `onClose()` BRANCH. That file is a floating, independently-toggled
 * dropdown with no shared coordinator; this panel's Escape is §1.3 row 5's —
 * the coordinator's Tier B half (`useMinePickerEscape.ts`, batch 1) closes
 * it and refocuses the trigger from a single document-level listener, so a
 * second, local Escape handler here would be a second mechanism for the
 * same fact.
 *
 * ⚠️ A VERTICAL MENU, ONE ROW PER OPTION — THE POPOVER'S OWN FINAL SHAPE
 * (`dev-docs/2026-09-26-toolbar-popovers.md` §3 decision A, §4's per-picker
 * table). The old in-flow band drew these as a wrapping strip of pill-like
 * choices (`.tasks-group-row { display: inline-flex; flex: 0 0 auto }`,
 * overriding the panel's own "every direct child is 100% wide" default); now
 * that the panel is a free-standing card under its own trigger, each option
 * is a full-width row instead, stacked in the panel's own column flow — the
 * same shape `MineBoardDetails.tsx`'s choice rows and `MineCalendarDetails
 * .tsx`'s choice rows already draw. `styles.panel` sets no `flexWrap` any
 * more; a `View`'s default cross-axis `stretch` is what gives each row the
 * panel's own full width with no extra style needed. Every direct panel
 * child (the head, every option row) carries the F5 reset — `flexBasis:
 * 'auto', flexGrow: 0, flexShrink: 0` — so the panel's own `max-height`/
 * `overflow-y` (CSS, step 2) can scroll the list without any row shrinking.
 *
 * ⚠️ EVERY CAPTION ARRIVES AS A PLAIN FINISHED STRING — see
 * `MineSortPanel.tsx`'s own top docblock. `close_panel` is the only one of
 * this panel's four chrome words in the `js` lang group; `group` and
 * `clear_grouping` are root-scope only and are resolved server-side into
 * `toolbarChrome.labels` (`MineScreen::toolbarChrome()`, stage 6 fix round
 * `6c04441d`) — `GroupPicker.tsx` reads it and hands this file the finished
 * words, never a key.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useMinePickerGroup } from './MinePickerGroup';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

const ID = 'tasks-group-btn' as const;

/** One grouping to choose from — structurally `MineToolbarGroupOption` (`resources/js/web/app/mine/props.ts`), restated locally. */
export interface MineGroupPanelOption {
  key: string;
  name: string;
  icon: string;
  /** Absent on the row already in force — `group-menu.blade.php:118-119` draws that one as a `<span>`, not a link. */
  href?: string;
  isCurrent: boolean;
}

export interface MineGroupPanelProps {
  /** The trigger's own word and tooltip — `group-menu.blade.php:74`'s `$groupLabel`: `app.group` ("Group") while sections are in force, else the current option's own name. Already finished by the host. */
  label: string;
  /** The trigger's own glyph — `TaskGrouping::iconFor($grouping->key)`; the current option's own `icon`, already finished by the host so this file need not search `options` for it. */
  triggerIcon: string;
  /** `app.group` — the panel head's own title, ALWAYS "Group" regardless of state (`group-menu.blade.php:107`, unconditional — unlike the trigger's label). */
  title: string;
  options: readonly MineGroupPanelOption[];
  /** Absent while sections are in force — `group-menu.blade.php:94`'s own `@unless`, gating both the outside ✕ and the head's "Clear" link. */
  clearHref?: string;
  /** `app.clear_grouping` — the outside ✕'s aria-label/tooltip AND the panel head's "Clear" link text, one string in both places. */
  clearLabel: string;
  /** `app.js.close_panel` — the ✕ `toolbar-picker.js:252-290` injects into every panel's own head at runtime; drawn here for real. */
  closeLabel: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = {
  off: 'fas fa-xmark',
  close: 'fas fa-xmark',
};

export function MineGroupPanel(props: MineGroupPanelProps): React.ReactElement {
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

  // The panel's own ✕. `group.focusTrigger` is for the coordinator's own
  // Escape handler to call from outside this component (§1.3 row 5); this
  // file already holds `triggerRef` itself, so its close button uses it
  // directly — `MineSavedViews.tsx:167-170` is the matching precedent.
  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  // ---- roving, over the choosable options only — MineColumnMenu.tsx:155-210, flattened ----
  //
  // ⚠️ TESTS `href`, NOT `isCurrent` — HARDENED, FOUND WHILE VERIFYING
  // AGAINST BLADE. `group-menu.blade.php:118-119`'s own dichotomy is "does
  // this row have somewhere to go", and the render below already asks it
  // that way (`option.isCurrent || option.href === undefined`, the more
  // defensive of the two). `isCurrent` alone happens to answer the same
  // question TODAY only because `MineScreen::toolbarChrome()`'s own
  // `groupRows` loop sets the two complementarily — never both, never
  // neither — but that is an invariant one server-side loop keeps, not
  // something this file can see. Testing `href` here instead keeps
  // `choosable`'s own count in lockstep with how many rows the map below
  // actually turns into a focusable `Pressable`, whatever the server sends.
  const choosable = props.options.filter((option) => !option.isCurrent && option.href !== undefined);
  const rowCount = choosable.length;
  const itemRefs = useRef<Array<FocusHandle | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  // `.tasks-picker-off:hover` (app.css:9647) and `.tasks-picker-close:hover,
  // :focus-visible` (app.css:9718-9722) — see `MineBoardDetails.tsx`'s own
  // identical pair for the reasoning (one flag each; a Tier A `Text`'s
  // `color` cannot inherit from a hovered ancestor).
  const [offHovered, setOffHovered] = useState(false);
  const [closeHovered, setCloseHovered] = useState(false);
  const [closeFocused, setCloseFocused] = useState(false);
  const closeActive = closeHovered || closeFocused;
  const [clearLinkHovered, setClearLinkHovered] = useState(false);
  // `a.tasks-group-option:hover, :hover i` (app.css:9887-9891) — keyed by
  // option since each row is its own `Pressable` in a `.map()`.
  const [hoveredOptionKey, setHoveredOptionKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      itemRefs.current[0]?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function focusAt(index: number): void {
    if (rowCount === 0) {
      return;
    }

    const next = ((index % rowCount) + rowCount) % rowCount;

    setActiveIndex(next);
    itemRefs.current[next]?.focus();
  }

  function onRowKeyDown(event: { key: string; preventDefault: () => void }, index: number): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(index + 1);

      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(index - 1);

      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);

      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusAt(rowCount - 1);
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
      // ⚠️ WELDS TO THE CLEAR ✕ — see `MineSortPanel.tsx`'s own `triggerOn`
      // for the full account. `app.css`'s `.tasks-picker:has(.tasks-picker-off)
      // .tasks-picker-btn { border-radius: 9px 0 0 9px }` fires in exactly
      // this state (`isOn`, defined above by the identical condition
      // `props.clearHref !== undefined`) and has no CSS twin; even if it did,
      // this file's own inline `borderRadius: 9` would still win over it.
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
    // old in-flow wrapping strip. `position`/width/max-height are CSS's job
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
    row: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 4.8,
      paddingHorizontal: 4,
      borderRadius: 8,
    },
    rowCurrent: {
      backgroundColor: tokens['accent-tint'],
    },
    optionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      width: 14,
      textAlign: 'center',
      color: tokens.faint,
    },
    // `a.tasks-group-option:hover, :hover i` (app.css:9887-9891).
    optionGlyphHover: {
      color: tokens.accent,
    },
    optionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.ink,
    },
    optionLabelHover: {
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
        aria-haspopup="menu"
        accessibilityState={{ expanded: open }}
        id={ID}
        dataSet={isOn ? { pickerToggle: ID, pickerOn: '', tip: props.label } : { pickerToggle: ID, tip: props.label }}
        style={(state) => [
          styles.trigger,
          isOn ? styles.triggerOn : undefined,
          open && !isOn ? styles.triggerOpen : undefined,
          state.hovered && styles.triggerHover,
        ]}
        testID={part('trigger')}
      >
        <Text style={[styles.glyph, isOn ? styles.glyphOn : undefined, open && !isOn ? styles.glyphOpen : undefined]} aria-hidden>
          {props.icon(props.triggerIcon)}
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
        <View role="menu" accessibilityLabel={props.title} style={styles.panel} dataSet={{ pickerPanel: ID }} testID={part('panel')}>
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

          {props.options.map((option) => {
            if (option.isCurrent || option.href === undefined) {
              // `group-menu.blade.php:118-119` draws this row as a bare
              // `<span aria-current="true">` — nowhere to go, nothing to
              // press. `'aria-current'` is a `Pressable`-only prop in this
              // package (neither `View` nor `Text` carries it), so a
              // `disabled` `Pressable` with no `href`/`onPress` is what
              // reaches it: RNW's own disabled fallback already answers
              // `tabIndex="-1"` for it (`Pressable`'s docblock — the same
              // fallback `MineColumnMenu.tsx`'s disabled Hide row relies on),
              // so it costs this row no keyboard stop Blade's `<span>` did
              // not have either.
              return (
                <Pressable
                  key={option.key}
                  disabled
                  role="menuitem"
                  aria-current="true"
                  accessibilityState={{ disabled: true }}
                  style={[styles.row, styles.rowCurrent]}
                  testID={part(`option-${option.key}`)}
                >
                  <Text style={styles.optionGlyph} aria-hidden>
                    {props.icon(option.icon)}
                  </Text>
                  <Text style={styles.optionLabel}>{option.name}</Text>
                </Pressable>
              );
            }

            const rovingIndex = choosable.indexOf(option);

            return (
              <Pressable
                key={option.key}
                ref={(node) => {
                  itemRefs.current[rovingIndex] = node;
                }}
                href={option.href}
                role="menuitem"
                tabIndex={rovingIndex === activeIndex ? 0 : -1}
                onFocus={(): void => setActiveIndex(rovingIndex)}
                onKeyDown={(event): void => onRowKeyDown(event, rovingIndex)}
                onHoverIn={() => setHoveredOptionKey(option.key)}
                onHoverOut={() => setHoveredOptionKey((was) => (was === option.key ? null : was))}
                style={styles.row}
                testID={part(`option-${option.key}`)}
              >
                <Text style={[styles.optionGlyph, hoveredOptionKey === option.key && styles.optionGlyphHover]} aria-hidden>
                  {props.icon(option.icon)}
                </Text>
                <Text style={[styles.optionLabel, hoveredOptionKey === option.key && styles.optionLabelHover]}>{option.name}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </>
  );
}
