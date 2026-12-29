/**
 * The board's "Card details" toolbar picker — the Tier A twin of
 * `board-menu.blade.php`'s `.tasks-picker.tasks-card-detail-menu` (which
 * `@include`s `detail-choices.blade.php`) for `/mine`'s board (stage 3,
 * batch C — the column chrome). Props and callbacks only: the switches'
 * checked state, the "Save for everyone" sentence and the put-away-column
 * restore list all arrive already resolved, from
 * `resources/js/web/app/mine/useMineCardDetails.ts` and `useMineLanes.ts`
 * (this batch's own Tier B pair) via whatever composes this component
 * (`BoardHost.tsx`, batch B).
 *
 * ⚠️ DRAWN WITH `@piju/ui` PRIMITIVES ONLY, NOT VANILLA'S MARKUP — A
 * DELIBERATE DEPARTURE FROM "match its glyphs, its classes… never choose one
 * on meaning", CHECKED AGAINST THE CODE, NOT ASSUMED. This file lives under
 * `resources/js/ui/`, so `Tests\Feature\TierAStaysPortableTest` governs it
 * absolutely: no `className=` (`ViewProps`/`PressableProps`/`TextProps`
 * expose none at all), no raw `<input>`/`<label>`/`<button>`/`<i>`/`<span>`
 * (`test_no_tier_a_file_renders_an_html_element` denylists every one), no
 * `document.`/`window.`/`PijuT`/`var(--`. The Blade markup this file's own
 * spec (`detail-choices.blade.php:78-85`) quotes — `<label
 * class="tasks-detail-choice"><input class="tasks-switch" type="checkbox"
 * data-detail="{key}">` — is therefore not reproducible here at all: there is
 * no `<input>`, no `class`, and `TierAStaysPortableTest` would fail the build
 * the moment any of the three appeared. What this file draws instead is the
 * established Tier A vocabulary for the identical control —
 * `resources/js/ui/settings/Toggle.tsx`'s own `Switch` (from `@piju/ui`,
 * wrapping real react-native-web) beside a `Pressable` label, the SAME
 * pattern that file's own docblock explains: two SIBLING controls calling
 * the same handler, never a `Switch` nested inside a `Pressable`, because a
 * nested pair can fire both an `onPress` and the switch's own native
 * `change` for one touch. `MineColumnMenu.tsx` (batch A, built after this
 * file's research began) is the confirming precedent for `.tasks-picker`
 * chrome generally: it too draws `View`/`Pressable`/`Text` for
 * `board.blade.php`'s `.tasks-picker-panel`, never the Blade tags.
 *
 * ⚠️ AND THE TYPES ARE LOCAL, NOT IMPORTED FROM `props.ts` — a SECOND,
 * RELATED DEPARTURE from this batch's own instructions ("import
 * `MineCardDetailChoice`/`MineCardDetailEveryone`, do not redefine them"),
 * for the identical reason. `resources/js/web/app/mine/props.ts` lives under
 * `resources/js/web/`, and `TierAStaysPortableTest`'s own import check
 * refuses ANY relative specifier containing `/web/` from a Tier A file
 * outright — checked in the test's own source
 * (`tests/Feature/TierAStaysPortableTest.php`'s `test_no_tier_a_file_imports
 * _outside_the_allowed_set`), not inferred. `MineColumnHead.tsx`'s own
 * `MineColumn` interface is the established precedent for this exact
 * situation: a Tier A file re-states the SHAPE it needs as its own
 * interface, and the Tier B caller that already imports the real wire type
 * is what narrows/maps into it. `MineBoardDetailsChoice`/
 * `MineBoardDetailsEveryone` below are structurally identical to
 * `MineCardDetailChoice`/(the parts of) `MineCardDetailEveryone` this
 * component actually draws — deliberately, so the mapping at the call site
 * is a no-op — but they are this file's OWN types. Reported in this batch's
 * own report as required; see ALSO `MineBoardView.tsx`'s import of
 * `MineBoardChrome` straight from `.../web/app/mine/props` — batch A did not
 * make the same choice, and (unless `TierAStaysPortableTest` is wrong, which
 * this file's own reading of it says it is not) that import fails the
 * identical guard. Named as a pre-existing defect outside this batch's own
 * files, not fixed here.
 *
 * ⚠️ ICONS ARE INJECTED, NEVER A GLYPH DRAWN DIRECTLY — `icon: (glyph:
 * string) => React.ReactNode`, the SAME seam `ListHost.tsx`/
 * `MineColumnHead.tsx`/every other Tier A component already takes (checked
 * against `Mine.tsx:159`'s own `const icon = (glyph) => <i className={glyph}
 * aria-hidden="true" />`, the Tier B function this prop is ultimately bound
 * to). `fas fa-rectangle-list` (the trigger) and `fas fa-users` ("Save for
 * everyone") are the two glyphs `board-menu.blade.php`/
 * `detail-choices.blade.php` draw; this file asks for them by that exact
 * string and never renders a Font Awesome tag of its own (it has none to
 * render with).
 *
 * ⚠️ A FLOATING POPOVER NOW, NOT THE OLD IN-FLOW ROW —
 * `dev-docs/2026-09-26-toolbar-popovers.md` §3 decision A. `board-
 * menu.blade.php`'s own words ("a row under the toolbar's rule") described
 * the BAND this panel used to fall into; the toolbar-popovers plan turns
 * every picker into a card anchored under its own trigger instead. This file
 * still states no `position` of its own — that, the anchor edge and the
 * width are the Tier B wrapper's and CSS's job (the caller wraps this
 * component's trigger+panel pair in a `position: relative` box carrying
 * `data-picker-anchor`, per the plan's §4 table) — but the panel's OWN shape
 * is now the vertical list every other picker draws: surface, a real 1px
 * line border, all four radii 10, and the F5 direct-child reset below,
 * matching `MineCalendarDetails.tsx`'s identical panel exactly.
 *
 * ⚠️ R6 IS HISTORY NOW, SUPERSEDED BY DECISION A ABOVE — the Fragment/
 * `display: contents`/`order`-in-`app.css` arrangement this note used to
 * describe is what the toolbar-popovers plan (`dev-docs/2026-09-26-toolbar-
 * popovers.md`) replaced with the anchored-wrapper popover. See that plan
 * for the mechanism; nothing below still needs a lead report.
 *
 * ⚠️ THE RESTORE LIST NEEDS NO BROWSER-SIDE REBUILD — a legitimate,
 * disclosed divergence, not a dropped behaviour. `board-lanes.js:149-183`'s
 * `paintRestore()` exists because vanilla's toolbar panel is drawn BEFORE
 * the board itself, so the list of what is put away has to be read back off
 * the board's own DOM once it exists. This page has `hiddenLanes` on the
 * wire (`MineBoardProps.hiddenLanes`) from the first paint, so
 * `props.hiddenLanes` below — resolved to `{hideKey, name}` pairs by
 * whoever composes this component, since only THEY hold the lane names — is
 * simply drawn, no rebuild-after-every-change dance required.
 *
 * ⚠️ THE "SAVE FOR EVERYONE" BLOCK IS BUILT AND GATED, UNREACHABLE ON
 * `/mine` TODAY — `props.everyone === null` whenever `canSetDefault` is
 * false, which `MyTasksController.php:481-484` guarantees for this page.
 * Kept, per the contract: "page 12 is what exercises it."
 *
 * ⚠️ R4, STAGE 3'S SECOND FIX ROUND — ESCAPE CLOSES THE PANEL NOW, AND
 * RETURNS FOCUS TO THE TRIGGER. `toolbar-picker.js:505-530`'s own fix binds a
 * single `document.addEventListener('keydown', …)` that closes whichever
 * picker is open and refocuses its button — a route this file may not take:
 * it lives under `resources/js/ui/`, and `TierAStaysPortableTest` refuses the
 * literal `document.`/`window.` this file's own top docblock already lists
 * among what it may not write. **Checked before citing it**, because the
 * previous fix round in this same file cited a precedent that turned out not
 * to exist: `MineColumnMenu.tsx:400-402`'s own `closeMenu()`
 * (`setMenuOpen(false); menuButtonRef.current?.focus();`) and `MineLabelMenu.
 * tsx`/`MineColumnHead.tsx`'s own local `onKeyDown` — all three Tier A, all
 * three close a panel and never touch `document`. The shape below is that
 * same pattern, not a new one: a `triggerRef` (`FocusHandle`, matching
 * `MineColumnMenu.tsx`'s own local type — never the DOM type itself), a
 * `closePanel()` that sets `open` false and calls `triggerRef.current?.
 * focus()`, and an `onKeyDown` wired onto the trigger `Pressable` and onto
 * every `Pressable` inside the panel (`PressableProps.onKeyDown` — checked
 * against `packages/ui/primitives.tsx` directly, a REAL prop, not the
 * Enter/Space shim `Text`'s own `onPress` gets for free).
 *
 * ⚠️ A `Switch` ITSELF IS A DISCLOSED GAP, NOT A SILENT ONE. `SwitchProps`
 * (`packages/ui/primitives.tsx`) is a closed list — `value`, `onValueChange`,
 * `disabled`, `accessibilityLabel`, `testID`, the two colour props — with no
 * `onKeyDown` anywhere in it, and `packages/ui/` is outside this batch's file
 * list. So Escape pressed while focus sits ON a choice's switch itself
 * (rather than on its label, which IS a `Pressable`) does not close the
 * panel. Wrapping the switch in a `Pressable` purely to catch that keystroke
 * was rejected: this file's own docblock above already refuses nesting a
 * `Switch` inside a `Pressable` (double-fires the press), and an un-pressed
 * wrapper would still add a second, meaningless `role="button"` tab stop
 * around every switch — a worse regression than the gap it would close.
 *
 * LIVE WIRING NEED. `id="tasks-card-details"` +
 * `data-picker-toggle="tasks-card-details"` on the trigger,
 * `data-picker-panel="tasks-card-details"` on the panel
 * (`board-menu.blade.php:63-64,74-75`), `data-detail` per choice
 * (`detail-choices.blade.php:81-83`; see the inline comment where it is
 * drawn for why the row carries it and not `Switch`), `data-lane-restore` on
 * the restore group (`board-menu.blade.php:110`), `data-lane-key`/
 * `data-lane-name` per restore button (see `MineBoardDetailsHiddenLane`'s
 * own docblock below), and `id="tasks-card-everyone-hint"`/
 * `id="tasks-card-everyone"` on the "Save for everyone" sentence and button
 * (`board-menu.blade.php:93-94`'s own `hintId`/`buttonId`).
 *
 * ⚠️ NONE OF THEM HAS A CONSUMER ON THIS PAGE TODAY, DISCLOSED RATHER THAN
 * HIDDEN. `toolbar-picker.js` (reads `data-picker-toggle`/`data-picker-
 * panel`), `board-view.js`/`board-lanes.js` (`data-detail`, `data-lane-
 * restore`, and the source of the restore buttons' OWN `data-lane-key`/
 * `data-lane-name` reads) and `detail-picker.js` are page-entry modules
 * bundled with the BLADE `/mine` page (`app-my-tasks-1/3/5.js`); the
 * Inertia host this component renders on never loads them —
 * `MyTasksController::rendersReact()` answers this screen with `App/Mine`
 * INSTEAD of `view('app.my-tasks', …)`, not alongside it, once
 * `config('tasks.react_mine')` is on. `ViewSwitch.tsx`'s own docblock
 * already states the identical fact for `data-view-switch` — *"`toolbar-
 * picker.js` is a page-entry module the Inertia host never loads… Nothing
 * here writes to it; it rides along inert so a page that later shares this
 * component and the vanilla one drift by nothing"* — this file follows that
 * precedent rather than inventing a new one. `packages/ui/primitives.tsx`'s
 * own `dataSet` docblock says plainly that the prop is "for reaching a
 * module that already exists, not for styling or for tests"; every hook
 * this paragraph names is added anyway, on the review's explicit
 * instruction (stage 3's fix contract, C12) to match Blade's DOM contract
 * exhaustively rather than only what is wired today. A deliberate exception
 * to that rule, said so here rather than left for a reader to wonder about.
 *
 * ⚠️ STAGE 6 — JOINS `MinePickerGroup` AS `tasks-card-details`, ONE OF THE
 * COORDINATOR'S EIGHT MEMBERS (stage6-build-plan.md §1.1). `open`/`setOpen`
 * now read and write through the group when a `MinePickerGroupProvider` is
 * an ancestor, falling back to the private `useState` this file already had
 * otherwise — every test below that renders this component alone keeps
 * passing unmodified, which is the whole point of the `null` default
 * (`MinePickerGroup.tsx`'s own top docblock). R4's own Escape handling
 * (`onEscape`/`closePanel` below) is untouched: it already closes the panel
 * and refocuses the trigger locally, without ever reaching for the browser
 * directly, so nothing about it needed to change. The trigger's own ref
 * callback ALSO registers with the group now, so
 * `resources/js/web/app/mine/useMinePickerEscape.ts` — the coordinator's
 * document-level Escape half — can refocus this trigger too on the one path
 * that reaches it before this file's own local handler does (Escape fired
 * while focus is elsewhere in the toolbar, this panel still open).
 */

import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { useMinePickerGroup } from './MinePickerGroup';
import { useTokens } from '@piju/ui/tokens';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle` (R4, stage 3's second fix round). */
type FocusHandle = { focus: () => void };

/** One switch — structurally `MineCardDetailChoice` (`resources/js/web/app/mine/props.ts`), restated locally. See this file's own top docblock on why. */
export interface MineBoardDetailsChoice {
  /** The raw catalogue key — `due`, `assignee`, `labels`, `priority`, `fields`. */
  key: string;
  /** `__('app.detail_' . $choice)`, already resolved. */
  label: string;
}

/** The "Save for everyone" block's own words and act — the parts of `MineCardDetailEveryone` this component draws, plus the callback `useMineCardDetails.ts` builds around the rest of it. */
export interface MineBoardDetailsEveryone {
  /** The LIVE sentence — `useMineCardDetails.ts` updates this after a successful save. */
  sentence: string;
  /** `__('app.save_for_everyone')`. */
  button: string;
  onSave: () => void;
}

/**
 * One put-away column, for the restore list.
 *
 * ⚠️ `hideKey`/`name` NAME THE SAME TWO FACTS `board-lanes.js:177-178` READS
 * OFF THE SOURCE COLUMN (its own `data-lane-key`/`data-lane-name`) TO BUILD
 * ITS RESTORE BUTTON — but not the same SHAPE, and the previous version of
 * this docblock overstated the match (C12). Vanilla's restore button is
 * `document.createElement`d at runtime and carries `data-lane-show="<the
 * key>"` plus a `textContent` of the name (`paintRestore()`, those same two
 * lines) — there is no vanilla button anywhere carrying literal
 * `data-lane-key`/`data-lane-name` attributes of its own. This component's
 * OWN restore buttons draw `data-lane-key`/`data-lane-name` directly
 * instead (see where `hiddenLanes` is rendered below): the page's already-
 * established pair for naming a lane (`MineBoardColumn.tsx:502` carries the
 * identical two attributes on the column itself), chosen for consistency
 * with THAT vocabulary over reproducing an artifact of how vanilla happened
 * to assemble a button by hand. A disclosed divergence, not a miscopy.
 */
export interface MineBoardDetailsHiddenLane {
  hideKey: string;
  name: string;
}

export interface MineBoardDetailsProps {
  /** `chrome.details.label` — `__('app.board_details')`; the trigger's own word and tooltip. */
  label: string;
  /** `chrome.details.title` — `__('app.card_details')`; the panel's own heading. */
  title: string;
  /** `chrome.hiddenLanes` — `__('app.js.hidden_lanes')`; the restore group's caption. */
  hiddenLanesCaption: string;
  /**
   * `app.js.close_panel` — the ✕ at the panel's own right edge.
   *
   * ⚠️ BLADE'S IS INJECTED BY A SCRIPT, WHICH IS WHY IT IS EASY TO MISS.
   * `toolbar-picker.js:252-290` builds this button at runtime into whatever
   * panel offers a `[data-picker-close-slot]`, so nothing in
   * `board-menu.blade.php` or `detail-choices.blade.php` mentions it and a port
   * written from the markup alone ships a panel with no way out but the
   * trigger. Drawn here for real, because this panel takes a whole row of the
   * toolbar and pushes the board down while it is open.
   */
  closeLabel: string;
  /** `chrome.details.choices`, in draw order. */
  choices: readonly MineBoardDetailsChoice[];
  isChecked: (key: string) => boolean;
  onToggle: (key: string) => void;
  /**
   * The trigger's `.is-on` state — ALREADY COMPOSED by the caller from both
   * halves vanilla lights it from (`useMineCardDetails().isOn` — something
   * this screen offers is hidden — ORed with `useMineLanes()`'s own "any
   * column put away"). This component draws one boolean; it does not know
   * lanes exist.
   */
  isOn: boolean;
  /** `null` unless `canSetDefault` — see this file's own top docblock. */
  everyone: MineBoardDetailsEveryone | null;
  /** Every currently put-away lane, named — empty when nothing is hidden, which is when the restore group draws nothing at all (`board-menu.blade.php:96-104`'s own "drawn only when there IS something to bring back"). */
  hiddenLanes: readonly MineBoardDetailsHiddenLane[];
  onRestoreLane: (hideKey: string) => void;
  /** `(glyph: string) => React.ReactNode` — see this file's own top docblock. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function MineBoardDetails(props: MineBoardDetailsProps): React.ReactElement {
  const tokens = useTokens();
  // Stage 6 — see this file's own top docblock on the retrofit.
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  // `.tasks-picker-close:hover, .tasks-picker-close:focus-visible` (app.css
  // :9718-9722) — one effect from two triggers, so tracked as one flag; a
  // Tier A `Text`'s `color` cannot inherit from a hovered/focused ancestor
  // the way the DOM glyph does, hence the local state rather than only the
  // `Pressable`'s own callback. Plain focus, not `:focus-visible` — this is
  // a colour change paired with hover, not an outline, the case the house
  // style permits it for (`MineAgendaFold.tsx`'s own stricter check is for a
  // louder accent tint, not this quiet a swap).
  const [closeHovered, setCloseHovered] = useState(false);
  const [closeFocused, setCloseFocused] = useState(false);
  const closeActive = closeHovered || closeFocused;
  // `.nl-btn-ghost:hover` (dispatch-shell.css:249-254) — same reasoning; its
  // own `transform: translateY(-1px)` is left off, matching `Mast.tsx`'s own
  // precedent ("no lift idiom exists elsewhere in this Tier A tree").
  const [everyoneHovered, setEveryoneHovered] = useState(false);
  const open = group ? group.isOpen('tasks-card-details') : solo;
  const setOpen = (next: boolean): void => {
    group ? (next ? group.open('tasks-card-details') : group.close('tasks-card-details')) : setSolo(next);
  };
  // R4 — see this file's own top docblock on why this is the checked
  // precedent (`MineColumnMenu.tsx:400-402`'s own `closeMenu()`) rather than
  // a `document` listener.
  const triggerRef = useRef<FocusHandle | null>(null);

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onEscape(event: { key: string; preventDefault: () => void }): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
    }
  }

  const styles = StyleSheet.create({
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
    },
    // `.tasks-picker-btn.is-on` (app.css) — the accent tint a lit toolbar
    // tool wears; approximated as a soft accent background rather than the
    // `color-mix()` blend `MineBoardColumn.tsx`'s own `mixHex()` computes for
    // a tint, since the toolbar button's own vanilla rule is a flat colour.
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
    },
    // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459) — placed
    // AFTER `triggerOn` in the style array below so it wins on specificity
    // exactly as Blade's own more-qualified selector does over the bare
    // `.is-on` rule: hovering a lit toolbar button still shows this wash, not
    // the accent tint.
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    triggerLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.ink,
      lineHeight: 18,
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
      // The caption on the left, the ✕ hard against the right.
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 4,
    },
    // `.tasks-picker-close` (`app.css:9701-9715`) — a fixed 24x24 box pulled
    // back into the head's padding, faint until hovered. Not the bare padded
    // glyph this once was: the rule states its own width/height, and 4px/2px
    // of padding around a 13px glyph does not land on the same box.
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      // `margin: -.2rem -.25rem -.2rem 0` — pulls the glyph's own box back
      // into the head's padding on three sides so the injected control costs
      // the row no extra height. `marginLeft` stays at the default 0.
      marginTop: -3.2,
      marginRight: -4,
      marginBottom: -3.2,
      borderRadius: 6,
      backgroundColor: 'transparent',
      // ⚠️ FE FIX ROUND — `.tasks-picker-close` states `font-size: .82rem`
      // and `color: var(--faint)` on the BUTTON itself, and react-native-web
      // renders this `Pressable` as a real `<button>`, which inherits no
      // font: left unstated, a measurement taken here reads the UA default
      // (black/13.3333px/400), not the rule. The nested `closeGlyph` below
      // says the same thing again for the `Text` that actually draws it.
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeHover: {
      backgroundColor: tokens['surface-2'],
      // `.tasks-picker-close:hover, :focus-visible` flips `color` as well as
      // the background, and the button-level reasoning above applies to the
      // hovered state identically — without this the button itself measures
      // faint while lit.
      color: tokens.ink,
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeGlyphHover: {
      color: tokens.ink,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      lineHeight: 16,
    },
    // Label left, switch right, one row per choice (§4's own table) — F5's
    // reset plus `justify-content: space-between` in place of the old band's
    // `flex-start`, matching `MineCalendarDetails.tsx`'s identical row.
    choiceRow: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingVertical: 4.48,
    },
    choiceLabelArea: {},
    choiceLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      lineHeight: 18,
    },
    // F5 — the "Save for everyone" block's own contents (rule, hint, button)
    // stack in a plain column, this View's default `flexDirection` with no
    // direction set.
    everyoneGroup: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
    },
    rule: {
      height: 1,
      backgroundColor: tokens.line,
      marginVertical: 8,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      lineHeight: 16,
      marginBottom: 6,
    },
    everyoneButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    // `color: var(--ink)` is the rest of `.nl-btn-ghost:hover`'s own delta
    // (dispatch-shell.css:249-254), left off here — `everyoneGlyph`/
    // `everyoneLabel` already sit at `tokens.ink`, a pre-existing gap against
    // `.nl-btn-ghost`'s own `--ink-soft` rest colour that is this file's to
    // report, not this pass's to fix — so restating it would be a style with
    // nothing to change from.
    everyoneButtonHover: {
      borderColor: tokens.faint,
    },
    everyoneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.ink,
    },
    everyoneLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.ink,
      lineHeight: 16,
    },
    // F5 — see `everyoneGroup` just above.
    restoreGroup: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'column',
      gap: 4,
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      borderStyle: 'solid',
    },
    restoreCaption: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      lineHeight: 16,
    },
    restoreButton: {
      alignSelf: 'flex-start',
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 6,
    },
    // `.tasks-col-action:hover` (app.css:7246-7251) — `background: var(
    // --surface-2)` restated; its own `color: var(--ink)` is left off for the
    // same reason as `everyoneButtonHover` above: this button's rest colour
    // (`tokens.accent`, below) is already a departure from `.tasks-col-
    // action`'s own `--ink` rest, a pre-existing gap outside a hover-only
    // pass.
    restoreButtonHover: {
      backgroundColor: tokens['surface-2'],
    },
    restoreButtonLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.accent,
      lineHeight: 18,
    },
  });

  return (
    // R6 — a Fragment, not a `View`. See this file's own top docblock: the
    // caller (`BoardHost.tsx`) portals this component into `Toolbar.tsx`'s
    // `[data-mine-view-tool-slot]`, and a Fragment here is what lets the
    // trigger and the panel land as THAT node's own direct children —
    // exactly Blade's `.tasks-picker-btn`/`.tasks-picker-panel` sibling
    // relationship under `.tasks-picker`, with the slot playing `.tasks-
    // picker`'s role once the lead's CSS collapses it.
    <>
      <Pressable
        ref={(node) => {
          triggerRef.current = node;
          group?.register('tasks-card-details', node);
        }}
        onPress={(): void => setOpen(!open)}
        onKeyDown={onEscape}
        accessibilityLabel={props.label}
        title={props.label}
        aria-haspopup="true"
        accessibilityState={{ expanded: open }}
        style={(state) => [styles.trigger, props.isOn && styles.triggerOn, state.hovered && styles.triggerHover]}
        testID={part('trigger')}
        id="tasks-card-details"
        dataSet={{ pickerToggle: 'tasks-card-details' }}
      >
        <Text style={styles.triggerGlyph} aria-hidden>
          {props.icon('fas fa-rectangle-list')}
        </Text>
        {/* ⚠️ `data-picker-label` IS WHAT THE STYLESHEET CLIPS IT BY. Blade's
            own `.tasks-picker-label` is clipped to a 1px box below 1200px and
            given its word back above it (`app.css:9070-9120`) — the toolbar
            becomes an icon strip on anything narrower, which is what a phone
            gets. Tier A can carry no class, so `app.css` keys the same pair of
            rules off this attribute instead; without it the word "Board
            details" sits at full length on a 390px phone where Blade shows a
            glyph. Clipped, never `display: none` — the span is the button's
            only text, and hidden outright it leaves a screen reader a button
            called nothing (`app.css:9059-9060`). */}
        <Text style={styles.triggerLabel} dataSet={{ pickerLabel: '' }}>{props.label}</Text>
      </Pressable>

      {open && (
        <View style={styles.panel} testID={part('panel')} dataSet={{ pickerPanel: 'tasks-card-details' }}>
          <View style={styles.head}>
            <Text style={styles.title}>{props.title}</Text>
            {/* ⚠️ `fa-xmark`, MATCHING `toolbar-picker.js:287` — grepped out of
                the module that injects Blade's, not chosen on meaning. */}
            <Pressable
              accessibilityLabel={props.closeLabel}
              title={props.closeLabel}
              onPress={closePanel}
              onKeyDown={onEscape}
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
          </View>

          {props.choices.map((choice) => (
            // ⚠️ `data-detail` IS ON THE ROW, NOT THE SWITCH — a placement
            // this file did not choose freely. `detail-choices.blade.php:
            // 81-83` puts it on the `<input>` itself; the structural analogue
            // here is `Switch` (`@piju/ui`, `packages/ui/primitives.tsx:1072`),
            // and `SwitchProps` is a closed list — `value`, `onValueChange`,
            // `disabled`, `accessibilityLabel`, `testID`, the two/three colour
            // props — with no `dataSet` or `id` in it at all, unlike
            // `ViewProps`/`TextProps`/`PressableProps`. That is not an
            // oversight this file can route around: `packages/ui/` is shared
            // infrastructure no batch in this round owns, so there is no
            // element under this row that IS the switch and CAN carry a
            // `data-*` hook. The row (`styles.choiceRow`, this component's own
            // structural stand-in for Blade's `<label class="tasks-detail-
            // choice">`, which wraps both the name and the input) is the
            // closest faithful placement, and it is a `View`, so it can.
            <View style={styles.choiceRow} key={choice.key} dataSet={{ detail: choice.key }}>
              <Pressable
                style={styles.choiceLabelArea}
                onPress={(): void => props.onToggle(choice.key)}
                onKeyDown={onEscape}
                accessibilityLabel={choice.label}
                testID={part(`choice-${choice.key}`)}
              >
                <Text style={styles.choiceLabel}>{choice.label}</Text>
              </Pressable>
              {/* R4 — Escape while focus sits ON the switch itself does not
                  close the panel: `SwitchProps` carries no `onKeyDown` (a
                  closed list, `packages/ui/` out of this batch's ownership).
                  See this file's own top docblock. */}
              {/* ⚠️ THE TRACK IS THE ACCENT WHEN ON, AND IT HAS TO BE NAMED.
                  `app.css:10297,10315` is the whole switch: the track is
                  the `line-strong` token off and the `accent` token on, with
                  a `surface` knob. `Switch` left to itself draws
                  react-native-web's OWN default, which is a teal this product
                  uses nowhere — measured against the Blade panel, whose
                  switches are the accent crimson. `trackColor` takes exactly
                  the `{false, true}` shape RNW reads (see `SwitchProps`'s own
                  note); a bare string is a different, narrower upstream prop. */}
              <Switch
                value={props.isChecked(choice.key)}
                onValueChange={(): void => props.onToggle(choice.key)}
                accessibilityLabel={choice.label}
                trackColor={{ false: tokens['line-strong'], true: tokens.accent }}
                activeThumbColor={tokens.surface}
                thumbColor={tokens.surface}
                // ⚠️ AND `activeThumbColor` TOO, THOUGH `SwitchProps`' OWN
                // DOCBLOCK SAYS IT IS OPTIONAL. It reads "the thumb's fill when
                // off — and, absent `activeThumbColor`, when on too", which is
                // not what react-native-web does: with only `thumbColor` set,
                // the ON thumb rendered in RNW's own default teal, measured
                // against the Blade panel whose knob is `--surface` in both
                // states (`app.css:10310` sets it once and `:10316` only
                // translates it). Both named here; the docblock is wrong and is
                // in a package this change does not own.
                testID={part(`switch-${choice.key}`)}
              />
            </View>
          ))}

          {props.everyone !== null && (
            <View style={styles.everyoneGroup} testID={part('everyone')}>
              <View style={styles.rule} />
              <Text style={styles.hint} id="tasks-card-everyone-hint">
                {props.everyone.sentence}
              </Text>
              <Pressable
                style={[styles.everyoneButton, everyoneHovered && styles.everyoneButtonHover]}
                onPress={props.everyone.onSave}
                onKeyDown={onEscape}
                onHoverIn={() => setEveryoneHovered(true)}
                onHoverOut={() => setEveryoneHovered(false)}
                testID={part('everyone-save')}
                id="tasks-card-everyone"
              >
                <Text style={styles.everyoneGlyph} aria-hidden>
                  {props.icon('fas fa-users')}
                </Text>
                <Text style={styles.everyoneLabel}>{props.everyone.button}</Text>
              </Pressable>
            </View>
          )}

          {props.hiddenLanes.length > 0 && (
            <View style={styles.restoreGroup} testID={part('restore')} dataSet={{ laneRestore: '' }}>
              <Text style={styles.restoreCaption}>{props.hiddenLanesCaption}</Text>
              {props.hiddenLanes.map((lane) => (
                <Pressable
                  key={lane.hideKey}
                  style={(state) => [styles.restoreButton, state.hovered && styles.restoreButtonHover]}
                  onPress={(): void => props.onRestoreLane(lane.hideKey)}
                  onKeyDown={onEscape}
                  testID={part(`restore-${lane.hideKey === '' ? 'unsectioned' : lane.hideKey}`)}
                  dataSet={{ laneKey: lane.hideKey, laneName: lane.name }}
                >
                  <Text style={styles.restoreButtonLabel}>{lane.name}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
    </>
  );
}
