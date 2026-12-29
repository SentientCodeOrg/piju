/** Shared contract only: this module has no renderer runtime. */
import type React from 'react';
import type { StyleProp } from './style';

export interface LayoutEvent {
  nativeEvent: { layout: { x: number; y: number; width: number; height: number } };
}

export interface ViewProps {
  style?: StyleProp;
  children?: React.ReactNode;
  testID?: string;
  /** ARIA role. Named as React Native names it. */
  role?: string;
  accessibilityLabel?: string;
  id?: string;
  /**
   * The element's size changed — **the only portable way a Tier A component
   * may measure itself.**
   *
   * ⚠️ IT IS NOT A ONE-SHOT. react-native-web backs this with a
   * `ResizeObserver`, so it fires on mount AND on every later resize — a
   * window drag, a rail opening, a font finishing loading. That is the whole
   * reason it exists here: `FileGrid` reproduces
   * `repeat(auto-fill, minmax(190px, 1fr))`, which a CSS grid re-flows
   * continuously and a measure-once port does not. `StatRow` recorded the same
   * gap on page 1 and worked around it with a bare `.measure()` on mount; that
   * workaround is what this prop replaces.
   *
   * ⚠️ AND IT MUST BE DESTRUCTURED AND FORWARDED BY EVERY COMPONENT WHOSE
   * PROPS EXTEND `ViewProps`, not merely declared here. These wrappers each
   * pass an explicit allowlist to the real component, so a prop that is typed
   * but not forwarded is accepted by TypeScript and then silently dropped —
   * the failure this file's own `accessibilityState` and `title` notes are
   * both about. All four forward it below.
   *
   * ⚠️ A FIRST CALL CAN CARRY WIDTH 0 — a hidden ancestor, a `display: none`
   * tab, jsdom. A caller that divides by the width guards for it rather than
   * rendering `Infinity` columns.
   */
  onLayout?: (event: LayoutEvent) => void;
  /**
   * Data attributes, spelled as React Native spells them — **the one way a
   * Tier A component may wear a `data-*` hook**, and the only escape hatch in
   * this file that exists for a vanilla module rather than for the DOM.
   *
   * ⚠️ IT IS NOT A DOM PROP AND IT IS NOT A LEAK. react-native-web reads
   * `dataSet` in `createDOMProps` and writes `data-` + `hyphenateString(key)`,
   * so `dataSet={{ quickAddOpen: '' }}` reaches the document as
   * `data-quick-add-open=""` — checked against
   * `node_modules/react-native-web/dist/modules/createDOMProps/index.js` (its
   * own `_excluded` list and the "dataSet replaced with data-*" branch), not
   * assumed. On native the prop is simply ignored, which is why this is
   * portable where a raw `data-quick-add-open` prop is not: these wrappers
   * hand the real component a closed allowlist, so an arbitrary `data-*` prop
   * type-checks and is then dropped without a word.
   *
   * ⚠️ AN EMPTY STRING IS RENDERED, `undefined`/`null` IS NOT — the branch
   * guards on `!= null`. That is what a BARE attribute needs: Blade writes
   * `data-quick-add-open` with no value, and `''` is how to say that here.
   *
   * ⚠️ THIS IS FOR REACHING A MODULE THAT ALREADY EXISTS ON A VANILLA PAGE,
   * NOT FOR STYLING OR FOR TESTS — AND IT NEVER WORKED FOR A `Pressable`.
   * `web/quickAdd/box.ts` (deleted in round 4b-ii, 2026-09-18;
   * `web/chrome/QuickAddHost.tsx` owns the `[data-quick-add-open]` delegate
   * now) and `web/planWithAi.ts` (deleted in round 6, 2026-09-18;
   * `web/app/plan/PlanWithAiHost.tsx` owns the `[data-plan-ai-open]` delegate
   * now) used to delegate on the document, on the theory
   * that a bare `dataSet={{ quickAddOpen: '' }}` was the whole of what made
   * the mast's two quick-add controls work. Checked against the vendored
   * source and proven in a browser (`Mast.tsx`'s own "FIX ROUND" docblock is
   * the full story): react-native-web's `PressResponder` calls
   * `event.stopPropagation()` unconditionally, before `onPress` is even
   * inspected, so a click starting inside ANY `Pressable` never reached
   * either delegate — the mast's primary action was inert on Files and Notes
   * from the day that file crossed to React. `Mast.tsx`/`MineMast.tsx` take
   * real `onQuickAdd`/`onAiAssist` callback props now, fired from a real
   * `onPress`, and do not use this attribute for that purpose any more. The
   * escape hatch stays — a genuinely vanilla, un-Pressable DOM hook is still
   * real for other callers — but reaching a document-level delegate FROM A
   * `Pressable` specifically is not one of them. Use `testID` for a
   * test hook and `style` for appearance.
   */
  dataSet?: Record<string, string | number>;
  /**
   * Hide this element and everything inside it from a screen reader while
   * leaving it fully visible and interactive — a decorative glyph beside a
   * label that already says the same thing, the now-line's gutter, a
   * separator dot between two facts that are announced on their own.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED: `'aria-hidden'` is in its
   * `accessibilityProps` table, so this is an allowlist entry and not a
   * feature. Forwarded by every primitive built on `ViewProps` below —
   * `View`, `Text`, `Pressable`, `ScrollView` — for the reason this file's
   * own `dataSet`/`onLayout` docblocks already give: a prop typed here but
   * not destructured by one of them would type-check and then be silently
   * dropped by that one.
   */
  'aria-hidden'?: boolean;
  /** Announce this box as unavailable (a locked group); a real `disabled` is `TextProps`'s, below. */
  'aria-disabled'?: boolean;
  /**
   * Which element on the page describes this one — a `role="tabpanel"`
   * panel's own heading, a `<section>` that names itself instead of
   * repeating the text as an `aria-label`. React Native has no name for
   * this; it exists here because these are the primitives with no text of
   * their own to become the label.
   *
   * ⚠️ SAME TABLE, SAME CHECK: `'aria-labelledby'` is in `accessibilityProps`
   * too, and is forwarded everywhere `aria-hidden` above is, for the same
   * reason.
   */
  'aria-labelledby'?: string;
  /**
   * The pointer entered or left this element — **the only way a non-pressable
   * box here can answer a hover**, and it exists for exactly that: a region
   * that must change under the pointer without becoming a button.
   *
   * ⚠️ WHY NOT `Pressable`'s `onHoverIn`/`onHoverOut`. Wrapping something in a
   * `Pressable` to borrow its hover makes it a button — it takes a `role`, it
   * takes focus, and (see that component's own note below) it stops click and
   * Enter/Space before they reach anything outside it, which is fatal around
   * a `TextInput`: the field is what the reader is trying to type into.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED, the same check `aria-hidden`
   * above records: `onPointerEnter`/`onPointerLeave` are in its `clickProps`
   * table (`:126`/`:129`) and reach the element. They are React
   * Native's own W3C pointer events (0.71+), not a DOM escape hatch, so this
   * stays portable — `TierAStaysPortableTest` sees no `window`, no
   * `document`, no `MouseEvent`.
   *
   * ⚠️ FORWARDED BY EVERY PRIMITIVE BUILT ON `ViewProps`, for the reason this
   * file has now recorded three times: typed here and not destructured there
   * is a prop that type-checks and is then dropped without a word.
   *
   * ⚠️ AND THAT SENTENCE WAS FALSE FOR TWO OF THE FOUR UNTIL 2026-09-15.
   * `View` and `Text` forwarded the pair; `Pressable` and `ScrollView` never
   * destructured it, so a caller writing it on either got a handler that
   * compiled and never fired — the same failure this line claims to prevent,
   * in the file that claims it. Fixed in both, and audited across the WHOLE of
   * `ViewProps` rather than these two names: `aria-hidden`, `aria-labelledby`,
   * `aria-rowcount` and `aria-rowindex` were dropped by `Pressable` too, and
   * the `aria-row*` pair by `Text` and `ScrollView` alike. All four primitives
   * now destructure and forward every member of this interface — a claim a
   * script checked against this file, not one anybody read off.
   */
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  /**
   * Whether this box answers the pointer at all — `'none'` on a face that is
   * turned away, `'box-none'` on a wrapper whose children are still pressable.
   * React Native's own prop, spelled and valued exactly as it spells it.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/exports/` BEFORE
   * BEING TYPED, the check this file records for `aria-hidden`,
   * `aria-labelledby` and `onPointerEnter`: `pointerEvents` is its own entry
   * in `View`'s `forwardPropsList` (`View/index.js:31`) and in `Text`'s
   * (`Text/index.js:32`), and `Pressable`/`ScrollView` each render a `View`
   * with the rest of their props spread onto it — so it reaches the element
   * through all four.
   *
   * ⚠️ `HabitsView` HAS PASSED IT SINCE THE FLIP CARD SHIPPED AND IT WAS
   * DROPPED HERE. Both faces of a habit card are `position: absolute` and
   * inset 0 once the stage is measured, the diary back is drawn AFTER the
   * front, and at rest the back is hidden by `opacity: 0` alone — under
   * reduced motion it is not even rotated. `pointerEvents={flipped ? 'auto' :
   * 'none'}` was the only thing keeping that invisible sheet from swallowing
   * every press meant for the card under it, and this file's closed allowlist
   * threw it away without a word. Exactly the silent-prop failure the
   * `dataSet`, `accessibilityState` and `title` notes all describe; found by
   * `tsc` on 2026-09-15, not by a reader. Forwarded by all four below.
   */
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  /**
   * Where this box sits in the tab order — `0` makes a plain region a stop,
   * `-1` makes it focusable only by script.
   *
   * ⚠️ IT EXISTS FOR A ROW, WHICH IS THE ONE CASE `Pressable` CANNOT SERVE. A
   * list row that answers the keyboard has to hold the focus, and a `Pressable`
   * around it would take the press as well — which is exactly wrong on a row
   * full of controls (see `onPointerEnter`'s own note directly above: the
   * responder stops click and Enter/Space before they reach the field the
   * reader is typing into). Blade writes `tabindex="0"` on the `<tr>` itself
   * for the same reason (`list-row.blade.php:181`).
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED, the check this file records
   * for `aria-hidden`, `aria-labelledby` and `onPointerEnter`: `tabIndex` is
   * in its `defaultProps` table (`:17`) and reaches the element unchanged.
   *
   * ⚠️ AND A NATIVE HOST IGNORES IT RATHER THAN BREAKING ON IT — React Native
   * has no tab order, so a portable component that asks for one degrades to
   * nothing there, which is the same bargain `aria-rowindex` already makes.
   */
  tabIndex?: number;
  /**
   * How many rows the grid holds in total, heading rows included — and how
   * far down it this row sits.
   *
   * ⚠️ THESE ARE WHAT MAKE A WINDOWED GRID HONEST. A list that mounts forty
   * of five thousand rows tells assistive technology it has forty unless it
   * says otherwise, and `aria-rowcount="-1"` is the convention for "there are
   * more and this page cannot say how many" — which is exactly the shape
   * `MineListGroup.total` already carries on a windowed response. Added
   * 2026-09-10 for `/mine`'s list; before that they type-checked and were
   * dropped here without a word, which is the failure this file's own note
   * above warns about.
   *
   * ⚠️ AND THEY WENT ON BEING DROPPED BY THE OTHER THREE UNTIL 2026-09-15 —
   * that round added them to `View` alone. A row that IS a `Pressable` (a
   * whole-row control, not a region with buttons in it) therefore still told
   * assistive technology nothing about where it sat, and neither did a cell
   * drawn as a `Text`. See `onPointerEnter` above for the audit that closed
   * this class.
   */
  'aria-rowcount'?: number;
  'aria-rowindex'?: number;
}

export interface TextProps extends ViewProps {
  /**
   * Make this run of text a real link — react-native-web's `Text` renders an
   * `<a>` when it is set (`exports/Text/index.js`, `if (props.href != null) {
   * component = 'a' }`), which restores ⌘-click, middle-click and "copy link
   * address".
   *
   * ⚠️ IT IS ON `Text` AND NOT ONLY ON `Pressable` BECAUSE A LINK INSIDE A
   * SENTENCE HAS NOWHERE ELSE TO GO. `Pressable` cannot sit inside a `Text` —
   * React Native's own nesting rule, stated on `TextProps.onPress` below — so
   * a sentence with a link in the middle of it (quick add's "Added to
   * Marketing. Open it · Undo") has exactly one portable shape: a nested
   * `Text`. A `Pressable` there renders on the web and is invalid on a phone.
   *
   * ⚠️ AND `onPress` BESIDE IT TAKES THE PLAIN PRESS INSTEAD OF NAVIGATING,
   * which is the opposite of what `PressableProps.href` does and is stated
   * here because the two must not be read as one rule. That prop's own
   * docblock records that a `Pressable` wired to both navigates TWICE, because
   * this package's zero-argument `onPress` cannot reach the event to prevent
   * the anchor. This one CAN, because the anchor and the handler are the same
   * element: a plain, unmodified left press is prevented and handed to
   * `onPress`; a ⌘-, ctrl-, shift- or middle-click is left entirely alone and
   * opens the address the way the reader asked. That was `box.ts:2168`'s own
   * pair of controls — an `<a href>` where the drawer was absent, a `<button>`
   * where it was present, until round 4b-ii (2026-09-18) deleted that file —
   * collapsed into the one control that does both, and
   * it is why quick add's "Open it" can be middle-clicked AND still open the
   * task in place on a plain press.
   *
   * ⚠️ NATIVE READS NOTHING FROM IT. React Native's `Text` has no `href`; a
   * native implementation of this package answers `onPress` alone, which is
   * the plain press — the only press a touch has.
   */
  href?: string;
  /** `download` for a byte stream; `rel`/`target` for an outward link. Only read when `href` is set. */
  hrefAttrs?: { download?: boolean | string; rel?: string; target?: string };
  /** Clamp to N lines, as React Native's `numberOfLines` does. */
  numberOfLines?: number;
  /** Title text. The web has tooltips; native ignores this. */
  title?: string;
  /**
   * How deep a `role="heading"` sits — 1 for the page's own title.
   *
   * ⚠️ THIS IS WHAT TURNS THE ELEMENT INTO A REAL `<h1>`…`<h6>`, not merely
   * an announcement: react-native-web reads `role="heading"` plus this level
   * in `propsToAccessibilityComponent` and renders the matching tag (a
   * heading with no level renders `<h1>`). Spelled as React Native spells it
   * since 0.71; on native the platform reads the level directly.
   */
  'aria-level'?: number;
  /**
   * ⚠️ THIS IS WHAT AN INLINE LINK INSIDE A PARAGRAPH IS IN REACT NATIVE. A
   * `Pressable` cannot sit inside a `Text` — that is React Native's own
   * nesting rule, not something this package chose — so the one portable way
   * to make part of a running sentence clickable (a name, then a space, then
   * the rest of the sentence, wrapping as ONE block the way `<p><a>…</a>
   * …</p>` does) is a nested `Text` that takes its own `onPress`, the shape
   * `ActivityRow`'s actor line uses. react-native-web's own `Text` already
   * wires most of this for free: `onClick` calls it and `styles.pressable`
   * adds the pointer cursor (`exports/Text/index.js`, its own `handleClick`
   * and the `onPress && styles.pressable` line), and a nested `Text` renders
   * as a `<span>` that inherits the parent's font (`hasTextAncestor`) — but
   * it stops at the mouse. A `<span>` does not answer Enter or Space the way
   * a `<button>` or `<a>` does, which `Pressable` gets for free from
   * react-native-web's own press responder; `Text` has no such responder.
   * `tabIndex`/`onKeyDown` below are the keyboard shim that closes that gap,
   * scoped to exactly the instances that opt into `onPress` — both are
   * plain, checked against `modules/forwardedProps`: `tabIndex` is in its
   * `defaultProps`, `onKeyDown` in its `keyboardProps`, so react-native-web's
   * own `pick()` lets both through unchanged; nothing here reimplements its
   * prop allowlist.
   */
  onPress?: () => void;
  /**
   * A live region's politeness — a month heading repainted in place, without
   * a page navigation a screen reader would otherwise stay silent through.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED, exactly as this file's other
   * `aria-*` entries were: `'aria-live'` is in its `accessibilityProps`
   * table, so this is an allowlist entry, not a feature — added because it
   * is really there, not on a document's say-so.
   */
  'aria-live'?: 'off' | 'polite' | 'assertive';
  /**
   * This pressable word is standing down — its press has gone to the server
   * and has not answered. The flash toast's "Undo" while its write is in
   * flight, which the vanilla drew as a real `<button disabled>`.
   *
   * ⚠️ IT DOES NOT REMOVE THE HANDLER — a caller standing a word down still
   * drops its own `onPress`, which is what takes the keyboard shim and the
   * derived `tabIndex` above with it. What this adds is the announcement, and
   * — measured, not assumed — a REAL `disabled` attribute whenever the
   * element the role drew is one that has one: `createDOMProps`'s own
   * `if (disabled === true)` branch writes `aria-disabled`, then "enhance
   * with native semantics" writes `disabled` too for `button`/`input`/
   * `select`/`textarea`/`form` (`modules/createDOMProps/index.js`). So a
   * `Text role="button" aria-disabled` renders exactly the
   * `<button disabled>` a Blade page would have written by hand — which is
   * the whole of what the flash toast's busy "Undo" needs, tab order
   * included, since a disabled button is not focusable.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED, like every other `aria-*`
   * entry in this file: `'aria-disabled'` is in its `accessibilityProps`
   * table, so `Text`'s own `pickProps` lets it through unchanged. An
   * allowlist entry, not a feature.
   */
  'aria-disabled'?: boolean;
}

export interface PressableState {
  hovered: boolean;
  pressed: boolean;
  focused: boolean;
}

export interface PressableProps extends Omit<ViewProps, 'style'> {
  /**
   * The resting style, or a function of the control's own state.
   *
   * ⚠️ THE FUNCTION FORM IS HOW TIER A GETS `:hover` AT ALL. `@piju/ui` wraps
   * real react-native-web, which has no pseudo-selectors, so every port so far
   * has simply dropped the hover states its Blade twin had —
   * `SpaceCard.tsx:85` records one such loss in its own docblock ("a hover
   * simulation this file has no portable way to build"), and the front page's
   * quick links lost `.tasks-home-jump-link:hover`'s accent the same way.
   * react-native-web's `Pressable` has carried `{ hovered, pressed, focused }`
   * all along (`exports/Pressable/index.js` — `onHoverIn`/`onHoverOut` feed a
   * `useForceableState`); this wrapper was flattening the function away before
   * it ever reached it.
   *
   * ⚠️ A CALLER USING IT MUST STILL RETURN THE RESTING STYLE for the false
   * case. The function is called on every state change and its answer is the
   * WHOLE style, not a patch over the resting one.
   */
  style?: StyleProp | ((state: PressableState) => StyleProp);
  /**
   * The pointer arrived over / left this control — react-native-web's own
   * names, forwarded unchanged (`exports/Pressable/index.js` maps them to
   * `onHoverStart`/`onHoverEnd`).
   *
   * ⚠️ FOR THE CASE THE STYLE FUNCTION CANNOT REACH: a control whose hover
   * has to redress a SIBLING or an ANCESTOR rather than itself. The quick-link
   * pill is exactly that — Blade's `.tasks-home-jump-link` is one `<a>`
   * carrying the border, the label and the icon, but the port draws the border
   * on a wrapper so the drag grip and the ✕ can sit outside the link. Prefer
   * the style function whenever the control styles only itself.
   *
   * ⚠️ NEVER FIRED ON NATIVE, and on the web react-native-web suppresses the
   * pair for a touch that merely raised `mouseenter` — so a caller must not use
   * them to hold state a press then depends on.
   */
  onHoverIn?: () => void;
  onHoverOut?: () => void;
  /**
   * This control took or lost keyboard focus — the other half of a
   * `:focus-within`, which no style callback here can express: `hovered` and
   * `focused` reach a `Pressable`'s OWN style, and a PARENT that has to stay
   * visible while any of its buttons is focused cannot see either.
   *
   * ⚠️ ZERO-ARGUMENT, like `onPress` above and for the same reason:
   * react-native-web hands its own handler a SyntheticEvent, and passing one
   * through would leak a DOM event into Tier A. `exports/Pressable/index.js`
   * calls both, and `forwardedProps`' `focusProps` table carries them.
   */
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
  /**
   * Extra touchable margin, in points, outside the drawn control.
   *
   * ⚠️ IT IS HOW A SMALL BOX GETS A THUMB-SIZED TARGET WITHOUT GROWING. A
   * row's completion tick is 20 points because that is what it should look
   * like next to a title; 44 is what a finger needs. Sizing the box to the
   * target is the mistake this prop exists to stop — it draws a tile where the
   * row wanted a tick.
   *
   * ⚠️ THE WEB READS NOTHING FROM IT. react-native-web's `Pressable` has no
   * `hitSlop` at all (`dist/exports/Pressable/index.js` never mentions it), so
   * the shim leaves it out of its allow-list and a pointer gets the drawn box.
   * That is the right answer for a mouse and the wrong one for a touch screen:
   * a control whose reach MUST grow on the web needs padding and a negative
   * margin instead, which is layout and belongs to the caller.
   */
  hitSlop?: number;
  /** A hold action; the renderer suppresses the ordinary press after it fires. */
  onLongPress?: () => void;
  /** The finger leaving the control, however it left — a hold's let-go, for a touch host. */
  onPressOut?: () => void;
  /** Milliseconds before the hold action fires. Uses the renderer default when absent. */
  delayLongPress?: number;
  /**
   * Named screen-reader actions (VoiceOver rotor, TalkBack menu) — React
   * Native's `accessibilityActions`, answered by `onAccessibilityAction` with
   * the chosen name. ⚠️ NATIVE ONLY: the web shim reads neither.
   */
  accessibilityActions?: readonly { name: string; label?: string }[];
  onAccessibilityAction?: (name: string) => void;
  /**
   * The press taken at POINTER-DOWN, with the focus left where it was.
   *
   * ⚠️ IT IS NOT `onPress` FIRING EARLIER — it is the only shape a control
   * that must not steal focus can have. A row in a completion menu is the
   * case: the caret the accepted option is written at lives in the field the
   * press is about to blur, and a `click` fires AFTER that blur, so by the
   * time `onPress` runs the offset it needed is gone. Blade's own menus bind
   * `mousedown` and `preventDefault()` it for exactly this reason
   * (`resources/js/web/quickAdd/box.ts`'s `drawMenu()` did, hand-rolled,
   * until round 4b-ii, 2026-09-18, deleted that file — its React
   * replacement, `ui/app/quickAdd/QuickAddMenu.tsx`, consumes this very
   * `onPressDown` instead of hand-rolling it — and `web/schedule/picker.ts`
   * carries the same note).
   *
   * ⚠️ AND THE `preventDefault()` IS THIS PACKAGE'S, NOT THE CALLER'S.
   * react-native-web's `Pressable` does offer `onPressIn` at pointer-down,
   * but it hands the handler a responder event this package has never let
   * out (`onPress`'s own docblock above), and preventing the default focus
   * move is the whole point — an `onPressIn` stripped to zero arguments
   * would fire at the right moment and change nothing. So the listener is
   * attached to the host node directly, the same bypass
   * `TextInputProps.onPaste` documents and for the same reason: a prop
   * react-native-web would carry cannot express what this needs.
   *
   * ⚠️ `mousedown`, NOT `pointerdown`. Preventing the default of a
   * `pointerdown` does not stop the focus move — the browser derives focus
   * from the compatibility `mousedown` that follows it — and this was
   * measured in a real browser, not read. A touch raises `mousedown` too,
   * so a phone takes the row on first contact, which is what a native
   * `onPressIn` would have given.
   *
   * ⚠️ NATIVE READS THIS AS `onPressIn` AND OWES NO `preventDefault`: a
   * touch on a React Native row does not move focus in the first place, so
   * the promise "take the press early and leave focus alone" is satisfied
   * there by the early half alone.
   */
  onPressDown?: () => void;
  disabled?: boolean;
  /**
   * What a screen reader should be told about this control's state, spelled as
   * React Native spells it. On the web each key becomes the matching `aria-`
   * attribute; on native the platform reads the object directly.
   *
   * ⚠️ REACT-NATIVE-WEB DOES NOT READ THIS SHAPE AT ALL — it knows only the
   * flat `aria-checked` / `aria-expanded` / `aria-selected` props (see
   * `modules/forwardedProps`), so the object below is translated by hand
   * rather than merely passed through.
   * Handed to the real component unchanged, it is not under-translated, it is
   * silently dropped: the Trash tick's checked state was invisible to a screen
   * reader for exactly this reason the first time these primitives pointed at
   * real react-native-web.
   */
  accessibilityState?: { checked?: boolean; disabled?: boolean; expanded?: boolean; selected?: boolean };
  /** A hover/long-press hint. The web draws a tooltip; native ignores it. */
  title?: string;
  /**
   * Which item in a set is the one the reader is on — the live tab, the
   * current page, today's date.
   *
   * ⚠️ A FLAT `aria-` PROP, LIKE `Text`'S `aria-level` ABOVE, AND NOT A MEMBER
   * OF `accessibilityState`. react-native-web reads `'aria-current'` directly
   * from its `forwardedProps` list and **deprecates `accessibilityCurrent`**
   * with a console warning (`modules/createDOMProps/index.js:277-280`), so the
   * modern spelling is the only one worth having here.
   *
   * ⚠️ IT IS NOT `accessibilityState.selected`. `aria-selected` says "this one
   * of several is picked" inside a listbox or a tablist; `aria-current` says
   * "this is where you are" — which is what a sort tab, a rail link and a
   * pagination control mean, and what `index.blade.php` marks its live sort
   * tab with. A screen reader announces them differently, and `aria-selected`
   * is not announced on `role="button"` at all.
   *
   * The value is the ARIA one: `'page' | 'step' | 'location' | 'date' |
   * 'time' | 'true'`. It is a string rather than a boolean on purpose — the
   * spec's own default, `'true'`, is the least informative of them.
   */
  /** Connect explanatory prose to a control without announcing a dialog. */
  'aria-describedby'?: string;
  'aria-current'?: 'page' | 'step' | 'location' | 'date' | 'time' | 'true';
  /**
   * Make this a real link. react-native-web's `View` renders an `<a>` when
   * this is set (`exports/View/index.js`, `if (props.href != null) { component
   * = 'a' }`), which restores ⌘-click, middle-click and "copy link address" —
   * all three of which a `Pressable` with only an `onPress` loses, because
   * `onPress` fires on a real `View`/`div` with a click handler and nothing
   * else. `role` defaults to `'link'` below when this is set: `<a
   * role="button">` announces a link as a button, which is the mismatch this
   * prop exists to fix — a caller that needs a different announcement (a
   * live tab, a toggle) still says `role` explicitly and wins.
   *
   * ⚠️ `onPress` DOES NOT SUPPRESS THE ANCHOR'S OWN NAVIGATION. This package's
   * `onPress` is deliberately zero-argument (see `Pressable`'s own docblock
   * below), so a caller wired to both `href` and `onPress` cannot reach the
   * click event to `preventDefault()` it — pressing a `Pressable href` that
   * also runs an Inertia `router.visit` in `onPress` would navigate TWICE
   * (once via the SPA visit, once via the real anchor a moment later). This
   * package does not resolve that here: a caller whose href is a same-app
   * destination reads the DOM node off the `ref` this component already
   * forwards and binds its own plain, unmodified-left-click listener there
   * (`search-props-contract.md` §9 names this as one of two acceptable
   * shapes) rather than being handed a second callback shape by this file.
   */
  href?: string;
  /** `download` for a byte stream; `rel`/`target` for an outward link. Only read when `href` is set — see `exports/View/index.js`'s own `hrefAttrs` branch. */
  hrefAttrs?: { download?: boolean | string; rel?: string; target?: string };
  /**
   * The id of the element this control expands, opens or reveals — a fold
   * summary naming its own body, a tab naming its panel, the Customise
   * button naming the panel it unhides.
   *
   * ⚠️ CHECKED AGAINST `node_modules/react-native-web/dist/modules/
   * forwardedProps/index.js` BEFORE BEING TYPED: `'aria-controls'` is in its
   * `accessibilityProps` table, so this is an allowlist entry, not a
   * feature — react-native-web already reads and forwards it unchanged.
   */
  'aria-controls'?: string;
  /**
   * Whether a toggle button is currently "on" — the Customise button, which
   * draws this alongside `accessibilityState.expanded` at once, because
   * Blade draws both `aria-pressed` and `aria-expanded` on the same element.
   *
   * ⚠️ SAME TABLE, SAME CHECK: `'aria-pressed'` is in `accessibilityProps`
   * too.
   */
  'aria-pressed'?: boolean;
  /**
   * What kind of thing a press opens — a row's ⋯ menu (`'true'`), a dialog
   * (the shift-open button, a Google-event row). The ARIA spec's own token
   * set — a string, like `aria-current` above, not a boolean — because
   * `'dialog'` is a value this page's own rows need and `'true'`/`'false'`
   * are themselves tokens in that set, not JavaScript booleans.
   *
   * ⚠️ SAME TABLE: `'aria-haspopup'` is in `accessibilityProps`.
   */
  'aria-haspopup'?: 'true' | 'false' | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog';
  /**
   * Which option a listbox's keyboard focus is on, while the DOM focus stays
   * on the control itself — the roving pattern a real `<select>` gets free
   * and a `Pressable` has to be given. Added 2026-09-10 for `/mine`'s inline
   * pickers, where the map recorded losing arrow keys, type-ahead and
   * listbox announcement as a real regression against Blade.
   */
  'aria-activedescendant'?: string;
  /**
   * Take this control out of, or put it into, the tab order — a card's grip
   * or a pill's ✕, unreachable by keyboard until arrange mode, exactly as
   * Blade renders them `hidden role="button" tabindex="-1"` today.
   *
   * ⚠️ CHECKED AGAINST THE TABLE, NOT ASSUMED: `tabIndex` is in
   * `forwardedProps`'s `defaultProps`.
   *
   * ⚠️ AN EXPLICIT VALUE WINS, VERIFIED AGAINST REACT-NATIVE-WEB'S OWN
   * `exports/Pressable/index.js` AND NOT MERELY THE ALLOWLIST TABLE: its
   * component reads `tabIndex` off its own props and falls back to
   * `disabled ? -1 : 0` only when the caller left it `undefined` — a caller
   * that passes `-1` gets `-1` on the DOM regardless of `disabled`/`onPress`.
   * (A prior draft of this plan asserted that this file "hard-codes" a
   * derived `tabIndex` on `Pressable`; that is false — the hard-coded
   * `tabIndex={onPress === undefined ? undefined : 0}` is on `Text` above,
   * not here, and `Pressable` forwarded no `tabIndex` at all before this
   * prop existed. See this file's own forwarding test for the assertion
   * that an explicit `-1` survives to the DOM.)
   */
  tabIndex?: number;
  /**
   * A key went down while this control had focus — the roving grid a month
   * calendar needs for ←/→/↑/↓/Home/End/PageUp/PageDown.
   *
   * ⚠️ THE REAL EVENT, NOT A ZERO-ARGUMENT WRAPPER LIKE `onPress`/`onFocus`
   * ELSEWHERE IN THIS FILE — a caller navigating a grid needs to know which
   * key was pressed. react-native-web's own `Pressable` already reads a
   * caller's `onKeyDown` this way (`exports/Pressable/index.js`'s
   * `keyDownHandler`, which calls it *alongside* its own internal
   * press-key handling, not instead of it), and `onKeyDown` is in
   * `forwardedProps`'s `keyboardProps` table — checked, not assumed.
   */
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
}

export interface ScrollViewProps extends ViewProps {
  horizontal?: boolean;
  contentContainerStyle?: StyleProp;
  /** Native only: `'handled'` lets a tap on a button through while a keyboard is up. */
  keyboardShouldPersistTaps?: 'never' | 'always' | 'handled';
}

export interface TextInputProps {
  style?: StyleProp;
  testID?: string;
  id?: string;
  accessibilityLabel?: string;
  /**
   * What KIND of field this is, when it is not merely a text box — `role=
   * "combobox"` on a field that completes what is typed into it. Named as
   * `ViewProps.role` above names it, and read by React Native under the same
   * name.
   *
   * ⚠️ THE OTHER FOUR PRIMITIVES HAD THIS AND THIS ONE DID NOT, which is the
   * whole reason it is here: `TextInputProps` is a closed list and does not
   * extend `ViewProps` (see `dataSet` below, which was added for the same
   * gap), so a field could say what it was NAMED and never what it WAS. Quick
   * add's sentence box is the case — `quick-add.blade.php:72-73` draws it
   * `role="combobox" aria-expanded aria-autocomplete="list" aria-controls`,
   * and that quartet is the only thing that tells a screen reader the sigil
   * menu below exists at all. Without it the menu works with the keyboard and
   * is invisible to assistive technology, which is worse than a menu that
   * does not work: nothing announces the gap.
   *
   * ⚠️ FORWARDED AS A PLAIN PROP, AND CHECKED RATHER THAN ASSUMED — the check
   * this file records for `onKeyDown` and `type`, both of which type-checked
   * and were then thrown away. `role` sits in react-native-web's own
   * `forwardedProps.accessibilityProps` table (`modules/forwardedProps/
   * index.js`), `TextInput/index.js:52` folds that whole table into its
   * `forwardPropsList`, and its `supportedProps` block (`:345-383`) never
   * writes `role` again — so unlike `type` there is nothing here to
   * overwrite what a caller says. The same is true of the three `aria-*`
   * names below, which are entries in the identical table.
   */
  role?: string;
  /**
   * Whether the thing this field controls is showing — `aria-expanded`.
   *
   * ⚠️ IT IS A SEPARATE PROP RATHER THAN `accessibilityState`, WHICH IS
   * `Pressable`'s. That prop carries a whole record (`disabled`, `expanded`,
   * `selected`, `checked`) and `createDOMProps` upgrades some of its members
   * into NATIVE attributes on an element that already has native semantics —
   * the `aria-disabled` → `disabled` promotion `TextProps['aria-disabled']`
   * records, which on an `<input>` would take the field out of the tab order
   * and stop it being typed into. One `aria-expanded` boolean cannot do that
   * to anything.
   */
  'aria-expanded'?: boolean;
  /** The value typed was refused — `aria-invalid`, an entry in the same `accessibilityProps` table as `role`. */
  'aria-invalid'?: boolean;
  /** Which element this field controls — the completion menu's own id. Same table, same check as `role`. */
  'aria-controls'?: string;
  /**
   * What kind of completion this field offers: a list below it, text
   * inserted inline, or both. Same table, same check as `role`.
   *
   * ⚠️ TYPED AS THE FOUR VALUES ARIA HAS, not as `string`. A misspelling here
   * is silent — the attribute lands, no browser complains, and the reader is
   * told nothing — so the allowlist is the only place it can be caught.
   */
  'aria-autocomplete'?: 'none' | 'inline' | 'list' | 'both';
  defaultValue?: string;
  placeholder?: string;
  /**
   * What the placeholder is drawn in — react-native-web's own prop, forwarded
   * unchanged (`exports/TextInput/index.js` writes it into the element's
   * `::placeholder` rule).
   *
   * ⚠️ IT NEEDS A PROP BECAUSE `style` CANNOT REACH IT. A placeholder is a
   * pseudo-element, so a Tier A caller styling the field itself has no way to
   * say what the greyed word looks like, and the browser's default is derived
   * from `color` — which is `--ink` on every field this package draws. Blade
   * says `--faint` (`app-drawer.css:3160`, and the same rule on the drawer's
   * two other fields at `:2202` and `:2470`), so a port that leaves this out
   * draws its placeholder several shades too dark and reads as a filled-in
   * value rather than an invitation.
   */
  placeholderTextColor?: string;
  maxLength?: number;
  autoFocus?: boolean;
  onChangeText?: (next: string) => void;
  /** Enter, on the web; the keyboard's "go"/"search" key on native. */
  onSubmitEditing?: () => void;
  /**
   * A multi-line field — react-native-web renders a `<textarea>` rather than
   * an `<input>` for this, exactly as its own `TextInput` already does; this
   * package only had to widen the prop type to let it through.
   */
  multiline?: boolean;
  /** A hint for how tall a multiline field starts. Ignored when `multiline` is not set. */
  numberOfLines?: number;
  /** A password field — react-native-web renders `type="password"` for this. */
  secureTextEntry?: boolean;
  /** The on-screen keyboard to show. react-native-web maps this to the DOM `inputmode` attribute (and, for most values, the `type` it implies). */
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'search' | 'tel' | 'url';
  /** The browser/platform autofill hint, passed straight through as the DOM `autocomplete` attribute. */
  autoComplete?: string;
  /**
   * Whether the soft keyboard capitalises what is typed.
   *
   * ⚠️ ADDED FOR A FIELD HOLDING AN IDENTIFIER RATHER THAN A SENTENCE — the
   * sign-in card's username mode. A phone capitalises the first letter of an
   * empty text field by default, `users.username` is matched exactly, and
   * `Dev` is not `dev`: the first sign-in attempt from every phone would fail
   * for a reason nobody can see on the screen. `inputMode="email"` suppresses
   * it as a side effect of the keyboard it asks for, which is why the same
   * field never needed this while it only took an address. React Native reads
   * the same name; react-native-web emits the DOM `autocapitalize` attribute.
   */
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  /**
   * Data attributes, exactly as {@link ViewProps.dataSet} describes them — read
   * that docblock, it is the whole explanation and it is not repeated here.
   *
   * ⚠️ ADDED FOR NOTES (work surfaces page 7), AND THE ABSENCE WAS THE BUG.
   * `TextInputProps` does not extend `ViewProps` — it is its own closed list —
   * so unlike `View`, `Text`, `Pressable` and `ScrollView`, a field could not
   * wear a `data-*` hook at all. The Notes pane's title input is found by
   * attribute, and without this the batch had to wrap the field in a marked
   * `View` and teach its container to query `[data-note-title-field] input`
   * instead: a second element and a second selector standing in for a prop the
   * other four primitives already had. react-native-web's own `TextInput`
   * forwards `dataSet` through the same `createDOMProps` path `View` uses, so
   * this is a widening of this file's allowlist and nothing more.
   */
  dataSet?: Record<string, string | number>;
  /**
   * Whether the platform may mark this field's text as misspelled.
   *
   * ⚠️ REACT-NATIVE-WEB EMITS `spellcheck="true"` UNLESS TOLD OTHERWISE, so a
   * field holding something that is not a word — a recovery code, a token, an
   * API key — is drawn with red squiggles under it and offered corrections a
   * reader might accept. There was no way for a Tier A caller to turn that off
   * until this prop existed. React Native reads the same name.
   */
  spellCheck?: boolean;
  /** The platform's own autocorrect. Off with `spellCheck` unless set separately. */
  autoCorrect?: boolean;
  /**
   * The field took focus, and lost it.
   *
   * ⚠️ ZERO ARGUMENTS, LIKE `onSubmitEditing` AND `Pressable.onPress` BEFORE
   * THEM. react-native-web hands both handlers a SyntheticEvent; this package
   * has never let one out, so both are called through a wrapper below.
   *
   * ⚠️ ADDED SO A FIELD CAN DRAW ITS OWN FOCUS RING (2026-09-06). Until this
   * pair existed the only focus a `Field` had was the browser's default
   * outline — a platform ring in a platform colour, on a card that draws
   * every other border from the theme, and nothing at all on a native
   * surface. React Native reads the same two names.
   */
  onFocus?: () => void;
  onBlur?: () => void;
  /**
   * The field is only as wide as the text in it — never as wide as the row.
   *
   * ⚠️ IT IS A PROP AND NOT A STYLE, BECAUSE IT IS A SIZING *MODE* AND REACT
   * NATIVE HAS NO NAME FOR IT. On the web it is `field-sizing: content`, which
   * `packages/ui` sets below; a bare `<input>` with no width falls back to its
   * default 20-character size instead, which is 231px for the masthead's font
   * against a name that measures 99.5. `resources/css/app.css`'s own rule says
   * why that matters and it is not decoration: *"A field stretching to the end
   * of the masthead means every press aimed at the empty half of the heading
   * puts a caret in a name nobody meant to rename."* On a phone the native
   * `TextInput` already lays out to its content inside a row, so a native
   * implementation of this package satisfies the same promise by doing
   * nothing — which is exactly why the promise is spelled as intent here
   * rather than as `fieldSizing` in a Tier A style file, where it would be a
   * CSS property React Native cannot honour.
   *
   * ⚠️ IT DOES NOT CAP THE WIDTH. Pair it with a `maxWidth` in the caller's
   * own style when the text can be long; Blade paired it with
   * `max-width: 100%` and an ellipsis for the same reason.
   */
  sizesToContent?: boolean;
  /**
   * A numeric `width`/`minWidth`/`maxWidth` in this field's own `style`
   * scales with the "text size" appearance setting, the same way
   * `fontSize`/`lineHeight` already do — `primitives.tsx`'s own `remify()`,
   * `n / 16` turned into `rem` rather than left as a bare pixel count.
   *
   * ⚠️ ADDED FOR A REGRESSION, NOT A NEW FEATURE. A bounded field — a
   * minutes count, a date, a hex colour, an emoji — used to carry a plain
   * pixel `width` sized to its OWN alphabet at the product's default text
   * size; "text size: larger" grew the glyphs past what that pixel width
   * fit, so an earlier round dropped `width` for `minWidth` alone to stop
   * the clipping — and a bare `<input>` with no `width` at all falls back
   * to the browser's own ~20-character default (`sizesToContent`'s own
   * docblock: "231px for the masthead's font against a name that measures
   * 99.5"), which is what turned four small, bounded fields into wide ones
   * at EVERY text size. This prop is the actual fix: keep `width` (the
   * field's own compact, product-default size) AND `minWidth`
   * (`sizesToContent`'s companion, `maxWidth`, if the caller pairs it),
   * and scale all three together with the words, rather than choosing
   * between "clips at larger" and "wide at every size".
   *
   * ⚠️ WEB ONLY — react-native has no root font-size to answer to, so the
   * native primitive accepts and ignores this prop entirely (`width` stays
   * a plain point count there, as every other native style does).
   */
  widthFollowsText?: boolean;
  /**
   * Whether the reader may change this field's text — a `canEdit` gate on a
   * setting a Blade page drew `@disabled(! $canEdit)`, added for work
   * surfaces page 14 (the AI and reminders screens' fields).
   *
   * ⚠️ NOT `disabled`, AND THIS IS DELIBERATE. `Pressable`'s own `disabled`
   * prop (above) reaches the DOM as a native `disabled` attribute on the
   * `role="button"` element react-native-web renders, which drops the control
   * out of the tab order entirely — the bug this package's own review caught
   * once already. `TextInput` had no equivalent prop at all until this one,
   * which is worse: a caller reaching for `disabled` here would either be
   * rejected by the type checker (it is not on this list) or, had it been
   * added under that name, reproduced the same loss for every read-only
   * field on this page. `editable={false}` maps to react-native-web's own
   * `readOnly` (`exports/TextInput/index.js`: `supportedProps.readOnly =
   * readOnly === true || editable === false`) — focusable, selectable and
   * copyable, and reachable by keyboard, which is strictly better than
   * Blade's `disabled` was and loses nothing `@disabled` bought there. React
   * Native reads the same prop name, so nothing here is web-only.
   *
   * ⚠️ WHERE BLADE HID A CONTROL RATHER THAN GREYING IT — every Save button
   * on this page's forms sits under `@if ($canEdit)`, never `@disabled` — the
   * React view hides it too, and does not reach for this prop or for
   * `Pressable disabled` to fake the same effect: a hidden-vs-disabled
   * decision made in Blade is not this prop's to overturn.
   */
  editable?: boolean;
  /**
   * Selects the whole value the moment the field takes focus — a keyboard-
   * only reader's one-keystroke copy, added for work surfaces page 14's
   * invite-link field (`people.blade.php:192`'s `onfocus="this.select()"`,
   * which `onFocus`'s own zero-argument contract above could not reach: no
   * event, and so no selection range, ever leaves this package).
   *
   * ⚠️ A REAL REACT NATIVE PROP, READ STRAIGHT THROUGH, NOT A WEB-ONLY
   * ADDITION. react-native-web's own `TextInput` already implements it
   * (`exports/TextInput/index.js`'s `handleFocus`: `if (selectTextOnFocus) {
   * … hostNode.select(); }`, deferred one tick for Safari) — this package
   * only had to widen `TextInputProps` to let the name through, exactly as
   * `editable` and `multiline` did before it. React Native reads the same
   * prop name on the native side.
   */
  selectTextOnFocus?: boolean;
  /**
   * The clipboard landed in this field — fixer-round batch F2 (work surfaces
   * page 10), added to restore `watchPastedLinkIn()` (`task-drawer.js:9149`):
   * pasting an address into the task's own name box turns it into the page's
   * title and files the address in `source_url`.
   *
   * ⚠️ A WEB-ONLY ADDITION, UNLIKE EVERY OTHER PROP ABOVE IT. react-native-web's
   * `TextInput` forwards a fixed allowlist of DOM event props
   * (`forwardedProps.clickProps`/`focusProps`/`keyboardProps`/…,
   * `react-native-web/dist/cjs/modules/forwardedProps`) and `paste` is in
   * none of them — a bare `onPaste` handed to the real component the way
   * `onFocus`/`onBlur` are above would be silently dropped by its own
   * `pickProps()`. So this package attaches the native listener itself,
   * directly on the host node this component already forwards a `ref` to,
   * rather than widening `TextInputProps` with a name react-native-web would
   * still refuse to carry. React Native has no clipboard EVENT to mirror
   * this with (`Clipboard` there is imperative, not a prop), so there is
   * nothing for the native side to read the same name from — the one prop
   * on this list that is web-only because the platform it isn't on has no
   * platform-appropriate equivalent to give it, not because nobody asked.
   *
   * ⚠️ THE REAL DOM `ClipboardEvent`, NEVER STRIPPED TO ZERO ARGUMENTS LIKE
   * `onFocus`/`onSubmitEditing` above. Those two exist only to say THAT
   * something happened; a paste handler exists to read WHAT was pasted
   * (`event.clipboardData.getData('text/plain')`) and where the caret was
   * (`event.currentTarget.selectionStart`) — `TasksLinkTitle.handlePaste()`'s
   * own two reads. Stripping the event would have made this addition useless
   * for the one caller it was added for.
   */
  onPaste?: (event: ClipboardEvent) => void;
  /**
   * A press landed in this field, reported as the caret offset it left
   * behind — never as an event, and never for a press that selected a range.
   *
   * ⚠️ IT EXISTS BECAUSE A CARET IS THE ONLY THING SOME PRESSES MEAN. Quick
   * add's "un-match this token" gesture is one: the coloured marks are
   * painted by a mirror layer that is `pointer-events: none` and sits BEHIND
   * the real field, so no press ever lands on a mark — what says which token
   * was pressed is the caret a plain press leaves behind
   * (`resources/js/web/quickAdd/box.ts`'s `rejectMarkUnderCaret()` was the
   * argument, until round 4b-ii, 2026-09-18, deleted that file;
   * `ui/app/quickAdd/QuickAddBox.tsx`'s own `onPressCaret` usage carries it
   * now). A view that must answer that gesture needs the
   * offset AT the press; `onSelectionChange` alone would also fire for every
   * arrow key, and a caret prop pushed in by a container arrives a render too
   * late.
   *
   * ⚠️ A PRESS THAT SELECTED TEXT IS NOT REPORTED AT ALL. A drag that
   * highlights a phrase fires `click` on release too, and `selectionStart`
   * there names where the drag BEGAN — acting on it would answer a gesture
   * the reader never made. Only `selectionStart === selectionEnd` is a press.
   *
   * ⚠️ ATTACHED TO THE HOST NODE, the same bypass `onPaste` above documents:
   * react-native-web does forward a bare `onClick`, but it would hand the
   * handler a DOM event this package has never let out, and the offset — not
   * the event — is what a portable caller can read. React Native's own
   * `TextInput` has `onPressIn` and `onSelectionChange`, which together are
   * how a native implementation of this package answers the same promise.
   */
  onPressCaret?: (caret: number) => void;
  /**
   * A key went down while this field had focus — added for the board
   * column's rename field, whose "Escape restores the last saved name and
   * abandons the edit" (`board-rename.js:175-178`) has no route through
   * `onChangeText`/`onSubmitEditing` alone: neither fires for a key that
   * commits nothing. Named and typed exactly like `PressableProps.onKeyDown`
   * above — the real event, never a zero-argument wrapper — for the
   * identical reason: a caller inspecting ONE specific key (`Escape`, at
   * this package's first call site) needs to read `event.key`, and a caller
   * that also wants to repaint the field synchronously (an uncontrolled
   * input has no other route to that) needs `event.currentTarget` too.
   *
   * ⚠️ WIRED TO react-native-web's OWN `onKeyPress`, NOT ITS `onKeyDown` —
   * MEASURED AGAINST THE INSTALLED PACKAGE, NOT ASSUMED, because this file's
   * neighbouring `TextInputProps.onPaste` already tells the story of a prop
   * that type-checks and is silently never called. `exports/TextInput/
   * index.js`'s own `supportedProps` is built by `pickProps(props)` (which
   * DOES copy a caller's `onKeyDown` through — `onKeyDown` sits in
   * `forwardedProps.keyboardProps`, so the allowlist alone says nothing is
   * wrong) and then, a few lines later, unconditionally OVERWRITES it:
   * `supportedProps.onKeyDown = handleKeyDown;`. A bare pass-through the way
   * `Pressable` does it above would therefore never fire, for ANY caller,
   * on the installed `react-native-web@0.21`. `onKeyPress`, by contrast, is
   * read straight off `props` (not through `pickProps` at all) and called
   * with the untouched event on every keydown — `handleKeyDown`'s own `if
   * (onKeyPress) { onKeyPress(e); }`, ahead of its Enter-specific branch, so
   * this fires for every key `onSubmitEditing`'s Enter does and more.
   * Confirmed with a throwaway render-and-`fireEvent.keyDown` check against
   * the installed package before writing this doc, not merely read — see
   * this package's own `onKeyDown` test below for the kept version of that
   * check. React Native's real `TextInput` reads the identical `onKeyPress`
   * name (`{nativeEvent: {key}}`, not a raw DOM event there) — which is
   * exactly why this package still spells the PUBLIC prop `onKeyDown`
   * rather than exposing react-native-web's own internal choice of name:
   * `onKeyDown` is what this prop IS on every platform this runs on, and a
   * native implementation would read `onKeyPress` on its own side to
   * satisfy it, the same translation this file already makes silently for
   * `onSubmitEditing`/`onFocus`/`onBlur`.
   */
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  /**
   * This field's own text scrolled inside it — reported as the two offsets,
   * never as an event.
   *
   * ⚠️ A SINGLE-LINE FIELD SCROLLS HORIZONTALLY AND NOTHING SAYS SO. A
   * sentence longer than the box slides left under the caret as it is typed,
   * and the only record of how far is `scrollLeft` on the host node. Anything
   * drawn to LINE UP with that text — a highlight layer behind it, a ruler, a
   * caret marker — is painted at the wrong place the moment the field scrolls,
   * and by exactly this many pixels. Quick add's mirror is the case:
   * `resources/js/web/quickAdd/box.ts:2557`/`:5262` kept `mirror.scrollLeft =
   * input.scrollLeft` on every one of this field's `scroll` events, until
   * round 4b-ii (2026-09-18) deleted that file — `ui/app/quickAdd/
   * QuickAddBox.tsx`'s own `onScroll` prop reads this same channel now, and
   * measured in a real Chrome against the port that had no such channel, an
   * input scrolled 344px left every coloured mark 344px away from its word —
   * off the field entirely.
   *
   * ⚠️ AND IT IS A CHANNEL ON THE FIELD RATHER THAN A PROP PUSHED IN FROM
   * OUTSIDE. `QuickAddBoxProps.caret` is the precedent for the other shape —
   * a container reading `selectionStart` off the real node and handing the
   * number back as a prop — and it is the right shape THERE because the caret
   * is parser input: it decides which sigil token is pending, so it has to
   * reach the state that parses. A scroll offset decides nothing; it is
   * presentation, local to the one component that draws the layer, and it has
   * to track at the speed of a scroll. Routing it out to a container and back
   * would send every scroll through the store and repaint the screen a frame
   * late, which on a mirror reads as the marks lagging the words.
   *
   * ⚠️ THE ONE PROP ON THIS LIST react-native-web FORWARDS WITH NO HELP AND
   * NO OVERWRITE — checked, not assumed, the same check `onKeyDown` and
   * `type` above record for the props where it went the other way. `onScroll`
   * is an explicit entry in `TextInput/index.js:62`'s own additions to
   * `forwardPropsList`, and its `supportedProps` block (`:345-383`) never
   * assigns `onScroll` again (`onScrollShouldSetResponder*` at `:114`/`:336`
   * are different names for the responder system, not this). So it reaches
   * the element as a real DOM handler; React attaches `scroll` directly to
   * the node rather than delegating it, which is what makes it fire at all.
   *
   * ⚠️ THE TWO NUMBERS, NEVER THE EVENT — this package's standing contract,
   * the one `onFocus`/`onBlur`/`onSubmitEditing` are all wrapped for. React
   * Native's own `TextInput` has `onScroll` under this very name and hands it
   * `nativeEvent.contentOffset`, which is `{x, y}`: the shape below is that
   * shape, so a native implementation of this package satisfies this prop by
   * passing `event.nativeEvent.contentOffset` straight through.
   */
  onScroll?: (offset: { x: number; y: number }) => void;
  /**
   * The DOM input `type` — a real date picker for `'date'`, a real spinner
   * with ↑/↓ stepping and paste-rejection for `'number'`. React Native has no
   * `type` prop at all (a native `TextInput` is not backed by an HTML
   * `<input>`), so this is a closed, web-only allowlist rather than a name
   * react-native-web already carries elsewhere on this component.
   *
   * ⚠️ ADDED FOR THE BLOCK-REPEAT WINDOW'S "Every N" AND "Until" FIELDS,
   * which `block-repeat.blade.php:94-95`/`:124-126` draw as `<input
   * type="number" min="1" max="365">` and `<input type="date">`, and the
   * first port of this dialog drew as two plain text boxes instead: an
   * Italian reader types `31/12/2027`, the format Blade taught them,
   * `refusalOf` compares that against `"2026-09-17"` as STRINGS
   * (`"31/12/2027" > "2026-09-17"`), and the 422 the server would have
   * caught the same mistake with never gets the chance to.
   *
   * ⚠️ APPLIED THROUGH THE REF, NEVER HANDED TO `RNTextInput` AS A PROP —
   * checked against the installed `react-native-web@0.21.2`, not assumed,
   * the same way this file's own `onKeyDown` docblock above checked
   * `onKeyPress`. `TextInput/index.js` DOES pick a caller's `type` off
   * `props` first (`type: true` sits in its own `forwardPropsList`) — but a
   * few lines later it unconditionally OVERWRITES `supportedProps.type` with
   * a variable *it* derives from `inputMode`/`keyboardType`/
   * `secureTextEntry`, and none of those three has a branch that ever
   * produces `'date'` or `'number'`: `inputMode` maps only
   * `email`/`tel`/`search`/`url` to a real `type`, and falls through to
   * `type = 'text'` for anything else — including a would-be `inputMode=
   * 'date'`, which is not even a real value in the HTML `inputmode`
   * vocabulary. A bare `type` prop passed straight through would therefore
   * type-check and then be silently thrown away, exactly the failure this
   * file's `onPaste` and `onKeyDown` docblocks already record for this same
   * component. `min`/`max` fare no better: neither name appears in any of
   * `forwardedProps/index.js`'s five prop tables, nor among
   * `TextInput/index.js`'s own explicit additions to them, so `pickProps`
   * drops both before either ever reaches the element.
   *
   * ⚠️ AND RE-ASSERTED AFTER EVERY RENDER, BECAUSE REACT STRIPS IT ON EVERY
   * ONE. An earlier draft of this prop set the attribute once, from an effect
   * keyed on `[type, min, max, secureTextEntry, inputMode]`, on the theory
   * that React leaves a DOM attribute alone while the prop it tracks is
   * `undefined` on both renders. That theory is wrong for `<input>`'s `type`
   * in particular, and the field it was written for is what proved it: a
   * repeat "Until" date in the past is rejected by the server, the dialog
   * re-renders to draw the message, and the date box the reader now has to
   * correct has turned into a plain text box with no calendar picker at all.
   *
   * `type` is one of the six props React DOES NOT DIFF on an `<input>`,
   * because it has to be applied atomically with `value`/`checked`. It is
   * collected into a local during the diff and then handed to `updateInput()`
   * (`react-dom/cjs/react-dom-client.development.js:1644`), which ends the
   * mutation phase of EVERY update with, verbatim:
   *
   *     null != type && … ? (element.type = type) : element.removeAttribute("type");
   *
   * — an unconditional `removeAttribute` whenever the props React was given
   * carry no `type`, which is exactly this component's case: `RNTextInput`'s
   * own derived `type` stays `undefined` whenever neither `inputMode` nor
   * `keyboardType` nor `secureTextEntry` is given, so `updateInput` is
   * reached with `type === null` on every update and clears the attribute.
   * Only the MOUNT path spares it — `initInput()` on the next line sets when
   * there is a `type` and never removes — which is why the first render of
   * the field looked right and every one after it did not.
   *
   * Measured, not read: a `MutationObserver` on the host node across one
   * re-render records `type: "date" -> null` on the SAME node (no remount),
   * bracketed by the `name` write and `removeAttribute("name")` that top and
   * tail `updateInput`'s own body. `min`/`max` are untouched in the same
   * record — React only removes attributes it was itself given, and it is
   * never given these.
   *
   * So the effect below carries NO dependency array. It runs after every
   * commit, which is after `updateInput` has run in that commit's mutation
   * phase, and puts back what that call took away.
   */
  type?: 'date' | 'number';
  /**
   * The DOM `min` — the least value a `type="number"` field accepts. Read
   * only when `type` is `'number'`; see `type`'s own docblock for why this
   * cannot be a plain prop to `RNTextInput` either.
   */
  min?: number;
  /** The DOM `max` — the greatest value a `type="number"` field accepts. Same route as `min`. */
  max?: number;
}

export interface SwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  /**
   * The track's fill for each state. react-native-web reads exactly this
   * `{false, true}` shape (see its own `trackCurrentColor`) — a bare string
   * is a different, narrower upstream prop this package does not expose.
   */
  trackColor?: { false?: string; true?: string };
  /** The thumb's fill when off — and, absent `activeThumbColor`, when on too. */
  thumbColor?: string;
  /** The thumb's fill when on, if it should differ from `thumbColor`. */
  activeThumbColor?: string;
}

export interface ImageProps {
  /** A remote or data URI. React Native's other source forms (a required asset number) have no web equivalent this package exposes. */
  source: { uri: string };
  style?: StyleProp;
  accessibilityLabel?: string;
  testID?: string;
  /**
   * The URI failed to decode — a broken link, a photo removed server-side
   * since the caller last asked. No argument: a caller that drew a picture
   * only cares that it did not arrive, never why.
   */
  onError?: () => void;
}
