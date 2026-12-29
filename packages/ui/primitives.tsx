/**
 * `View`, `Text`, `Pressable`, `ScrollView` — react-native-web's own
 * components, behind the same four names and the same prop shapes this
 * package has always exported.
 *
 * ⚠️ THIS USED TO BE A HAND-ROLLED DOM IMPLEMENTATION OF ALL FOUR, WRITTEN TO
 * LOOK LIKE REACT NATIVE'S. It no longer is: `dev-docs/2026-09-05-pijuapp-
 * react-frontend.md` §18 measured the swap against `TrashRow`'s tests, and
 * `export * from 'react-native-web'` — the sentence `index.ts` used to promise
 * as a someday move — is now what three of these four components ARE. The one
 * exception is `Pressable`, and the two shims below are the entire reason this
 * file still exists rather than being deleted in favour of that one line.
 *
 * ⚠️ REACT NATIVE'S OWN BOX RESET TRAVELS WITH THE REAL COMPONENTS NOW, so the
 * `VIEW_RESET` / `TEXT_RESET` / `PRESSABLE_RESET` objects this file used to
 * carry are gone — react-native-web applies its own, and it is the same reset
 * these were copied from.
 *
 * ⚠️ `SWITCH` AND `IMAGE`, ADDED FOR THE SETTINGS DIALOG (plan
 * `dev-docs/2026-09-05-react-settings-dialog.md` §4), ARE THIN WRAPPERS OVER
 * REAL `react-native-web`, NOT NEW SHIMS — checked against
 * `packages/ui/node_modules/react-native-web/dist/exports/{Switch,Image}/`.
 * Each narrows the upstream prop set to what a Tier A caller may pass, the
 * same allow-list discipline `TextInput` below already follows: `Switch`
 * takes `value`, `onValueChange`, `disabled`, `accessibilityLabel`, `testID`
 * (no bare `style` — a settings toggle never needs one); `Image` takes
 * `source: {uri}`, `style`, `accessibilityLabel`, `testID`. `Image` is what
 * the phone keeps as-is.
 *
 * ⚠️ `SWITCH` ALSO TAKES `trackColor`, `thumbColor` AND `activeThumbColor` —
 * added 2026-09-06 so a settings toggle can follow the live accent instead of
 * drawing react-native-web's default blue. These are exactly the prop names
 * `packages/ui/node_modules/react-native-web/dist/exports/Switch/index.js`
 * itself reads (`_excluded` list, its own `trackCurrentColor`/
 * `thumbCurrentColor` branches) — passed straight through, not renamed or
 * reshaped. Every other Switch prop upstream (`activeTrackColor`, the bare
 * string form of `trackColor`) stays off the allow-list: nothing in this
 * product needs a track colour independent of on/off state.
 */

import React from 'react';
import {
  Image as RNImage,
  Pressable as RNPressable,
  ScrollView as RNScrollView,
  Switch as RNSwitch,
  Text as RNText,
  TextInput as RNTextInput,
  View as RNView,
} from 'react-native-web';

import { flatten } from './style';
import type { Style } from './style';
import type { LayoutEvent, ViewProps, TextProps, PressableState, PressableProps, ScrollViewProps, TextInputProps, SwitchProps, ImageProps } from './primitive-types';
export type { LayoutEvent, ViewProps, TextProps, PressableState, PressableProps, ScrollViewProps, TextInputProps, SwitchProps, ImageProps } from './primitive-types';

/**
 * What `onLayout` hands back — React Native's own shape, not the DOM's.
 *
 * ⚠️ `width`/`height` ARE THE CONTENT BOX IN CSS PIXELS and `x`/`y` are
 * relative to the PARENT, not the viewport. A caller wanting viewport
 * coordinates is asking a Tier B question and must not ask it here.
 */




/**
 * `fontSize`/`lineHeight` in `rem`, so the "text size" appearance setting
 * (`:root[data-text-size]`, a root font-size percent) scales them —
 * react-native-web appends `px` to a bare number, which ignores the root
 * entirely. 16px is the base, matching `Theme::textSizeBlocks()`'s own
 * "default" — the identity at the product's ordinary size. Every other
 * property, and a string caller already wrote, passes through untouched.
 *
 * ⚠️ WEB ONLY — `primitives.native.tsx` NEVER CALLS THIS. React Native has no
 * root font-size to answer to; `fontSize`/`lineHeight` stay plain pixels
 * there, as everywhere else in this package.
 *
 * ⚠️ NOT MEMOIZED. `flatten()` above it already allocates a fresh object
 * every render when `style` is an array; this is one more shallow spread over
 * a handful of keys, cheap enough that memoizing it would spend more on the
 * cache than the work it replaces.
 */
function remify(style: Style): Style {
  const { fontSize, lineHeight } = style;

  if (typeof fontSize !== 'number' && typeof lineHeight !== 'number') return style;

  return {
    ...style,
    ...(typeof fontSize === 'number' ? { fontSize: `${fontSize / 16}rem` } : {}),
    ...(typeof lineHeight === 'number' ? { lineHeight: `${lineHeight / 16}rem` } : {}),
  };
}

/**
 * A no-op here, on purpose — `primitives.native.tsx`'s own twin, kept so both
 * platform files answer to the same `@piju/ui` export. `remify()` above is
 * this file's whole answer to "text size": the browser scales `rem` off
 * `:root[data-text-size]`'s font-size percent, which is a CSS mechanism this
 * file already has no JS-side knob for.
 */
export function setTextScale(_scale: number): void {
  // See above.
}

/**
 * `width`/`minWidth`/`maxWidth` in `rem` — `remify()`'s own mechanism, a
 * second, narrower pass over the three sizing keys `TextInputProps.
 * widthFollowsText` opts a field into (that prop's own docblock has the
 * regression this exists to fix). Not folded into `remify()` itself:
 * `View`/`Text`/`Pressable` also call that function for `fontSize`
 * inheritance (this file's own note beside `View`'s `remify()` call), and a
 * `View` sized by a plain numeric `width` — a fixed-width card, an avatar —
 * has never been expected to grow with the root font-size the way its type
 * does; only a `TextInput` that asks for this by name gets its box scaled
 * too.
 */
function remifyWidth(style: Style): Style {
  const { width, minWidth, maxWidth } = style;

  if (typeof width !== 'number' && typeof minWidth !== 'number' && typeof maxWidth !== 'number') return style;

  return {
    ...style,
    ...(typeof width === 'number' ? { width: `${width / 16}rem` } : {}),
    ...(typeof minWidth === 'number' ? { minWidth: `${minWidth / 16}rem` } : {}),
    ...(typeof maxWidth === 'number' ? { maxWidth: `${maxWidth / 16}rem` } : {}),
  };
}

/**
 * `onFocusWithin`: something INSIDE this box took focus — a `:focus-within`
 * for a box whose children the caller does not own (a pane handed in as a
 * node). React's `onFocus` bubbles; the handler gets no event. View-only, not
 * a `ViewProps` member: `Pressable` has its own `onFocus` meaning "I took it".
 * Native drops it — React Native focus does not bubble.
 */
export type ViewWithFocusProps = ViewProps & { onFocusWithin?: () => void };

export const View = React.forwardRef<HTMLElement, ViewWithFocusProps>(function View(
  {
    style,
    children,
    testID,
    role,
    accessibilityLabel,
    id,
    onLayout,
    dataSet,
    'aria-hidden': ariaHidden,
    'aria-disabled': ariaDisabled,
    'aria-labelledby': ariaLabelledBy,
    'aria-rowcount': ariaRowCount,
    'aria-rowindex': ariaRowIndex,
    onPointerEnter,
    onPointerLeave,
    pointerEvents,
    tabIndex,
    onFocusWithin,
  },
  ref
) {
  return (
    <RNView
      onFocus={onFocusWithin === undefined ? undefined : () => onFocusWithin()}
      ref={ref}
      id={id}
      role={role}
      tabIndex={tabIndex}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onLayout={onLayout}
      dataSet={dataSet}
      aria-hidden={ariaHidden}
      aria-disabled={ariaDisabled}
      aria-labelledby={ariaLabelledBy}
      aria-rowcount={ariaRowCount}
      aria-rowindex={ariaRowIndex}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      pointerEvents={pointerEvents}
      // ⚠️ `remify()`, HERE TOO — NOT ONLY ON `Text`/`TextInput` (adversarial
      // review). A `View`'s own `fontSize` is not text, but CSS inherits it
      // to every descendant that names none of its own — a button-shaped
      // `View` sizing itself so its glyph or label inherits the number is
      // exactly `MineFilterPanel.tsx`'s own `.tasks-picker-btn` trigger,
      // measured as a real `<button>` carrying its own `fontSize` directly.
      // Left unconverted, that box would go on handing every descendant a
      // fixed pixel size the reader's "text size" setting could never reach.
      style={remify(flatten(style))}
    >
      {children}
    </RNView>
  );
});

/**
 * ⚠️ `title` IS SET THROUGH A REF, NOT A PROP. React Native has no hover
 * tooltip, so react-native-web's prop allowlist does not carry a plain `title`
 * attribute through to the element — passed as a prop, it is silently dropped
 * before it reaches the DOM (`modules/pick` keeps only what the allowlist
 * names). This is what keeps "hover a truncated title to read the rest"
 * working; the alternative was losing every tooltip in the product with
 * nothing failing to say so.
 */
function useTitledRef<T extends HTMLElement>(
  title: string | undefined,
  forwardedRef: React.ForwardedRef<T>
): (node: T | null) => void {
  return React.useCallback(
    (node: T | null) => {
      // An empty `title=""` is not the same DOM state as no attribute at all —
      // some browsers show an empty tooltip bubble on hover for the former.
      if (node !== null) {
        if (title === undefined) node.removeAttribute('title');
        else node.title = title;
      }

      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef !== null) forwardedRef.current = node;
    },
    [title, forwardedRef]
  );
}



export const Text = React.forwardRef<HTMLElement, TextProps>(function Text(
  {
    style,
    children,
    testID,
    role,
    accessibilityLabel,
    id,
    onLayout,
    dataSet,
    numberOfLines,
    title,
    'aria-level': ariaLevel,
    onPress,
    href,
    hrefAttrs,
    'aria-hidden': ariaHidden,
    'aria-labelledby': ariaLabelledBy,
    'aria-rowcount': ariaRowCount,
    'aria-rowindex': ariaRowIndex,
    'aria-live': ariaLive,
    'aria-disabled': ariaDisabled,
    onPointerEnter,
    onPointerLeave,
    pointerEvents,
    tabIndex,
  },
  ref
) {
  // Space also scrolls the page on a plain `<span>`/`<div>` — a real
  // `<button>` suppresses that itself, which is exactly what this shim
  // stands in for. Enter and Space are the two keys a native press responder
  // (and a real `<button>`) both answer to.
  //
  // ⚠️ AND THE PRESS IS CONTAINED, EXACTLY AS THE MOUSE PRESS ALREADY WAS.
  // react-native-web's own `Text` stops the click before it runs the handler —
  // `handleClick` calls `e.stopPropagation()` unconditionally whenever
  // `onPress` is set (`exports/Text/index.js`, its own `handleClick`) — so a
  // nested pressable `Text` inside a `Pressable` fires its own `onPress` and
  // nothing else. This shim did not, and the two halves of ONE component
  // therefore disagreed: measured on the flash toast's "Undo" (a nested
  // pressable `Text` inside the box's own `Pressable`), a click ran the
  // action alone and Enter ran the action AND the box's dismiss. The keydown
  // reached the surrounding `Pressable`, whose `PressResponder.onKeyDown`
  // registers a `document` `keyup` listener that then calls the ANCESTOR's
  // `onPress` (`modules/usePressEvents/PressResponder.js`, its own
  // `keyupHandler` — the ancestor wins because `_responderElement === target`
  // and a `<span>` is not one of the native interactive elements it skips).
  // Stopped here, at the same point in the same component the click path
  // stops, so keyboard and mouse agree for every caller rather than for the
  // one that noticed.
  //
  // ⚠️ ONLY FOR THE TWO KEYS THIS SHIM ACTUALLY HANDLES — the early return
  // above is what keeps it honest. A `Pressable` that reads arrow keys,
  // Escape or Home/End through its own `onKeyDown` (the month grid, the
  // inline pickers) still sees every one of them while a nested pressable
  // `Text` has the focus; what it no longer sees is the Enter or Space that
  // something inside it has already answered.
  //
  // ⚠️ AND IT STANDS DOWN FOR A REAL LINK. With `href` set the element IS an
  // `<a>` (see `TextProps.href`), which the browser already activates on Enter
  // — by synthesising a click, which reaches the `onPress` wrapper below. The
  // shim on top of that would call the handler TWICE for one keystroke. Space
  // on an anchor scrolls the page and does not activate it, which is what a
  // reader expects from a link and is what leaving this off restores.
  const onKeyDown =
    onPress === undefined || href !== undefined
      ? undefined
      : (event: React.KeyboardEvent<HTMLElement>): void => {
          if (event.key !== 'Enter' && event.key !== ' ') return;

          if (event.key === ' ') event.preventDefault();

          event.stopPropagation();

          onPress();
        };

  return (
    <RNText
      ref={useTitledRef(title, ref)}
      id={id}
      role={role}
      aria-level={ariaLevel}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onLayout={onLayout}
      dataSet={dataSet}
      numberOfLines={numberOfLines}
      aria-hidden={ariaHidden}
      aria-labelledby={ariaLabelledBy}
      // ⚠️ A GRID CELL IS A `Text` AS OFTEN AS IT IS A `View`, and these two
      // were added to `View` alone on 2026-09-10 — see their own docblock on
      // `ViewProps`. `Text/index.js:29` builds its allow-list from the same
      // `forwardedProps.accessibilityProps` table `View` does, so both reach
      // the element here too.
      aria-rowcount={ariaRowCount}
      aria-rowindex={ariaRowIndex}
      aria-live={ariaLive}
      aria-disabled={ariaDisabled}
      // ⚠️ THESE TYPE-CHECKED ON `Text` FOR MONTHS AND WERE THROWN AWAY HERE.
      // `TextProps extends ViewProps`, so a caller could always WRITE
      // `onPointerEnter` on a `<Text>` and the compiler accepted it — this
      // function simply never destructured the pair, so nothing was ever
      // forwarded and the handler never fired. Exactly the silent-prop failure
      // this file warns about twice already (`TextInputProps.onPaste`, and
      // `onKeyDown`, which react-native-web overwrites); found when a port
      // could not restore `.tasks-section-note-text:hover` because the control
      // Blade styles is a `Text` and not a `Pressable`.
      //
      // `View` has forwarded them all along and its own docblock explains why
      // the pair and not `Pressable`'s `onHoverIn`/`onHoverOut`: they are in
      // react-native-web's `clickProps` allow-list, so they survive
      // `createDOMProps` on a non-pressable element.
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      // `Text/index.js:32` carries the identical `pointerEvents: true` entry
      // `View`'s list does — see this prop's own docblock on `ViewProps`.
      pointerEvents={pointerEvents}
      // ⚠️ THE ANCHOR, AND THE ONE PRESS IT DOES NOT ANSWER. See
      // `TextProps.href`'s own docblock: a plain, unmodified left press on a
      // linked run of text is prevented and handed to `onPress`, so the caller
      // opens the destination in place; every modified press — ⌘, ctrl, shift,
      // alt, middle — is left alone and the browser does what the reader asked.
      // `PressableProps.href` cannot do this and says so: its `onPress` is
      // zero-argument and never sees the event, so a caller wired to both
      // navigates twice.
      href={href}
      hrefAttrs={hrefAttrs}
      // react-native-web's own `onPress` hands the handler a SyntheticEvent;
      // ours never has, the same wrapper `Pressable.onPress` below uses.
      onPress={
        onPress === undefined
          ? undefined
          : (event?: { preventDefault?: () => void; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; button?: number }) => {
              const modified = event !== undefined
                && (event.metaKey === true || event.ctrlKey === true
                  || event.shiftKey === true || event.altKey === true
                  || (typeof event.button === 'number' && event.button !== 0));

              if (href !== undefined && !modified && event?.preventDefault !== undefined) {
                event.preventDefault();
              }

              if (href !== undefined && modified) return;

              onPress();
            }
      }
      // ⚠️ AN EXPLICIT `tabIndex` WINS OVER THE DERIVED ONE. The fallback below
      // is what makes a pressable `Text` a tab stop at all (see the keyboard
      // shim above); a caller that states its own — `-1` on a glyph that is
      // reachable another way — is answering a question this component cannot,
      // and dropping it would be the silent-prop failure this file's own
      // `dataSet` docblock warns about.
      tabIndex={tabIndex ?? (onPress === undefined ? undefined : 0)}
      onKeyDown={onKeyDown}
      style={remify(flatten(style))}
    >
      {children}
    </RNText>
  );
});

/**
 * What a `Pressable` knows about itself while it is being pointed at, pressed
 * or focused — react-native-web's own three, unrenamed.
 *
 * ⚠️ `hovered` IS ALWAYS FALSE ON NATIVE, and that is the whole reason this is
 * safe in Tier A. React Native has no hover; react-native-web raises it from
 * real `mouseenter`/`mouseleave` (and suppresses it for a touch that merely
 * happens to fire them). A style written against it degrades to the resting
 * style on a phone rather than needing a `Platform.OS` branch — which is
 * exactly what a `:hover` rule does in a browser that has no pointer.
 */




/**
 * ⚠️ THE ROLE PICKS THE ELEMENT, AND THE DEFAULT ROLE IS `'button'` — SO BY
 * DEFAULT THIS RENDERS A REAL `<button type="button" tabindex="0">`. An
 * earlier version of this docblock said the opposite ("renders a `<div
 * role="…">`, NOT a `<button>`… there is no way to ask it for real button
 * semantics") and callers were written against it; the flash toast was drawn
 * as a whole-box `Pressable` on that reading and came out a `<button>`
 * wrapping a focusable `<span>`, which is invalid HTML and hides the control
 * inside it from assistive tech. Measured instead of read:
 * react-native-web's `createElement` asks
 * `AccessibilityUtil.propsToAccessibilityComponent` what element a role
 * wants, and its `roleComponents` table maps `button` → `<button>`,
 * `list` → `<ul>`, `listitem` → `<li>`, `heading` → `<h1>`…`<h6>`, and a
 * dozen more (`modules/AccessibilityUtil/propsToAccessibilityComponent.js`);
 * `href` separately makes it a real `<a href>` through `View`'s own branch.
 * A role that is NOT in that table — `'presentation'`/`'none'`, `'status'`,
 * `'checkbox'` — falls through to `View`'s own `<div>`, which is the shape
 * the old docblock described and is only ONE of the cases.
 *
 * ⚠️ WHICH IS WHY `role` IS WORTH SAYING EXPLICITLY, and not only for the
 * announcement. A caller that wants a clickable surface WITHOUT button
 * semantics — a whole toast, a card whose real controls are inside it — asks
 * for `role="presentation"` and gets a `<div>`; a caller that wants the
 * button says nothing and gets a real one. Keyboard reach is there either
 * way: react-native-web sets `tabIndex` itself and answers Enter/Space
 * through its own press responder, on the real `click` event, so
 * `fireEvent.click` in a test is the same path a mouse takes.
 */
export const Pressable = React.forwardRef<HTMLElement, PressableProps>(function Pressable(
  {
    style,
    children,
    testID,
    role,
    accessibilityLabel,
    accessibilityState,
    title,
    id,
    onLayout,
    dataSet,
    onPress,
    onLongPress,
    onPressOut,
    delayLongPress,
    disabled,
    'aria-current': ariaCurrent,
    'aria-describedby': ariaDescribedBy,
    href,
    hrefAttrs,
    'aria-controls': ariaControls,
    'aria-pressed': ariaPressed,
    'aria-haspopup': ariaHaspopup,
    'aria-activedescendant': ariaActiveDescendant,
    tabIndex,
    onKeyDown,
    onHoverIn,
    onHoverOut,
    onFocus,
    onBlur,
    pointerEvents,
    'aria-hidden': ariaHidden,
    'aria-labelledby': ariaLabelledBy,
    'aria-rowcount': ariaRowCount,
    'aria-rowindex': ariaRowIndex,
    onPointerEnter,
    onPointerLeave,
    onPressDown,
  },
  ref
) {
  // ⚠️ `onPressDown` ATTACHES ITS OWN LISTENER — see that prop's docblock.
  // `localRef` resolves to the same host node the caller's own `ref` (and
  // `useTitledRef`'s title write) does; merging the three here is invisible
  // to every existing caller, which passes no `onPressDown` and sees this
  // effect do nothing at all.
  const localRef = React.useRef<HTMLElement | null>(null);
  const titledRef = useTitledRef(title, ref);

  const setRef = React.useCallback(
    (node: HTMLElement | null) => {
      localRef.current = node;
      titledRef(node);
    },
    [titledRef]
  );

  React.useEffect(() => {
    const node = localRef.current;

    if (onPressDown === undefined || node === null) return undefined;

    const listener = (event: Event): void => {
      // ⚠️ THE ORDER IS THE FEATURE. Preventing the default first is what
      // keeps focus in the field behind this control; calling the handler
      // after it means the handler already runs with that focus intact.
      event.preventDefault();
      onPressDown();
    };

    node.addEventListener('mousedown', listener);

    return () => node.removeEventListener('mousedown', listener);
  }, [onPressDown]);

  return (
    <RNPressable
      ref={setRef}
      id={id}
      // ⚠️ 'link' ONLY WHEN `href` IS SET AND NOBODY SAID OTHERWISE. `<a
      // role="button">` (the default before `href` existed) would announce a
      // real link as a button; an explicit `role` from the caller always
      // beats this guess.
      role={role ?? (href === undefined ? 'button' : 'link')}
      href={href}
      hrefAttrs={hrefAttrs}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      aria-checked={accessibilityState?.checked}
      // ⚠️ `expanded`, NOT `selected`, IS WHAT A DISCLOSURE NEEDS. `aria-selected`
      // is not announced on `role="button"` at all — a summary/details pair
      // ported to a `Pressable` said nothing about being open or closed until
      // this line existed (the two-factor challenge's recovery form, 2026-09-06).
      aria-expanded={accessibilityState?.expanded}
      aria-selected={accessibilityState?.selected}
      aria-current={ariaCurrent}
      aria-describedby={ariaDescribedBy}
      aria-controls={ariaControls}
      aria-pressed={ariaPressed}
      aria-haspopup={ariaHaspopup}
      aria-activedescendant={ariaActiveDescendant}
      // ⚠️ THESE FOUR TYPE-CHECKED ON A `Pressable` FROM THE DAY THEY WERE
      // DECLARED AND WERE THROWN AWAY HERE, exactly as `Text`'s own
      // `onPointerEnter` note below records for that component. Their
      // docblocks on `ViewProps` each say "forwarded by every primitive built
      // on `ViewProps`", and `PressableProps extends Omit<ViewProps, 'style'>`
      // — so a caller could always WRITE them, and this function simply never
      // destructured them. Added 2026-09-15, after `tsc` turned up the same
      // silent-drop shape in `View`'s missing `pointerEvents`.
      aria-hidden={ariaHidden}
      aria-labelledby={ariaLabelledBy}
      aria-rowcount={ariaRowCount}
      aria-rowindex={ariaRowIndex}
      testID={testID}
      onLayout={onLayout}
      // ⚠️ EVERY PRESSABLE CARRIES `data-piju-pressable`, AND IT IS NOT A TEST
      // HOOK — it is the only stable handle a stylesheet has on a control this
      // package drew. react-native-web's own class names are content hashes
      // (`css-g5y9jx`, `r-1loqt21`), so a rule keyed on one would break on the
      // next upgrade of a dependency nobody touched.
      //
      // What needs it is the keyboard focus ring. `:focus-visible` — "focused,
      // and the reader got there by keyboard" — has no React Native equivalent
      // and none of the three flags in `PressableState` means it: `focused` is
      // plain focus, so drawing a ring from it would put an accent rectangle
      // round every button the moment a mouse clicked it. So this follows the
      // rule this codebase already settled for the coarse-pointer branch:
      // portable owns the base, and the stylesheet owns the conditional the
      // platform cannot express. `resources/css/piju-ui.css` holds the one
      // rule; a native implementation of this package draws the platform's own
      // focus indicator and ignores the attribute, which is correct there.
      //
      // ⚠️ MERGED UNDER THE CALLER'S OWN `dataSet`, NEVER OVER IT: a caller
      // that needs its own `data-*` hook (the notes pane's title field, the
      // board's drop targets) keeps it, and a caller could even override this
      // one deliberately.
      dataSet={{ pijuPressable: '', ...dataSet }}
      // react-native-web's own `onPress` hands the handler a SyntheticEvent;
      // ours never has, so a raw passthrough here would leak one the moment
      // a caller destructures an argument that used to always be undefined.
      onPress={onPress === undefined ? undefined : () => onPress()}
      onLongPress={onLongPress === undefined ? undefined : () => onLongPress()}
      onPressOut={onPressOut === undefined ? undefined : () => onPressOut()}
      delayLongPress={delayLongPress}
      // ⚠️ FORWARDED AS-IS, NOT DEFAULTED HERE. react-native-web's own
      // `Pressable` already falls back to `disabled ? -1 : 0` when this is
      // `undefined` (`exports/Pressable/index.js`) — repeating that fallback
      // in this wrapper would only be able to get out of sync with it.
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onFocus={onFocus === undefined ? undefined : () => onFocus()}
      onBlur={onBlur === undefined ? undefined : () => onBlur()}
      // ⚠️ THE PAIR IS NOT `onHoverIn`/`onHoverOut` IN DISGUISE, and both
      // now fire on a `Pressable` that asks for both. react-native-web's
      // hover is bound to the NODE (`modules/useHover` adds real
      // `pointerenter`/`pointerleave` listeners through `useEvent`), never
      // through a prop, and `usePressEvents` returns only
      // `onStartShouldSetResponder`/`onKeyDown`/`onClick`/`onContextMenu` —
      // checked in `modules/usePressEvents/PressResponder.js` before this
      // line, because that object is spread AFTER `rest` upstream and would
      // silently win any name it shared.
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      // react-native-web's own `Pressable` renders a `View` with the rest of
      // its props spread onto it (`exports/Pressable/index.js`), so this
      // reaches the same allow-list `View` forwards it to — see the prop's
      // own docblock on `ViewProps`.
      pointerEvents={pointerEvents}
      // ⚠️ THE FUNCTION IS HANDED ON AS A FUNCTION, not called once here.
      // react-native-web re-invokes it whenever `hovered`/`pressed`/`focused`
      // change; flattening its answer eagerly would freeze the control in
      // whatever state it happened to mount in. `remify()` composes fine
      // with that — it runs on each call's own flattened result, exactly as
      // it does everywhere else, so a state-dependent `fontSize` (there are
      // none today, but nothing here assumes there cannot be) would scale
      // correctly too.
      style={
        typeof style === 'function'
          ? (state: PressableState) => remify(flatten(style(state)))
          : remify(flatten(style))
      }
    >
      {children}
    </RNPressable>
  );
});



export const ScrollView = React.forwardRef<HTMLElement, ScrollViewProps>(function ScrollView(
  {
    style,
    contentContainerStyle,
    children,
    testID,
    role,
    accessibilityLabel,
    id,
    onLayout,
    dataSet,
    horizontal,
    'aria-hidden': ariaHidden,
    'aria-labelledby': ariaLabelledBy,
    'aria-rowcount': ariaRowCount,
    'aria-rowindex': ariaRowIndex,
    tabIndex,
    pointerEvents,
    onPointerEnter,
    onPointerLeave,
  },
  ref
) {
  return (
    <RNScrollView
      ref={ref}
      id={id}
      role={role}
      tabIndex={tabIndex}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onLayout={onLayout}
      dataSet={dataSet}
      aria-hidden={ariaHidden}
      aria-labelledby={ariaLabelledBy}
      // ⚠️ SAME GAP `Pressable` ABOVE HAD, AND THE SAME FIX. Typed on
      // `ViewProps`, never destructured here, so a scroller that stated its
      // own row bounds or answered the pointer was doing neither. Added
      // 2026-09-15. react-native-web's `ScrollView` passes the rest of its
      // props through `ScrollViewBase` (neither `_excluded` list names any of
      // these) onto the `View` it renders, so all four land on the element.
      aria-rowcount={ariaRowCount}
      aria-rowindex={ariaRowIndex}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      horizontal={horizontal}
      // Same route as `Pressable` above: react-native-web's `ScrollView`
      // spreads the rest of its props onto the `View` it renders.
      pointerEvents={pointerEvents}
      style={flatten(style)}
      contentContainerStyle={flatten(contentContainerStyle)}
    >
      {children}
    </RNScrollView>
  );
});



/**
 * What `RNTextInput` (`react-native-web@0.21.2`'s own `TextInput/index.js`)
 * derives its `type` attribute from, on every render, WHEN THIS PACKAGE'S OWN
 * `type` prop is not asking for something else — `secureTextEntry` first,
 * then `inputMode`'s `email`/`tel`/`search`/`url`, else `'text'` whenever
 * `inputMode` is set at all. This component never exposes `keyboardType`
 * (upstream's other input to the same derivation), so that branch is not
 * reproduced here — nothing that reaches this file can ever set it.
 *
 * ⚠️ EXISTS SO `TextInput`'s OWN EFFECT CAN HAND THE ATTRIBUTE BACK IN THE
 * SAME STATE `RNTextInput` WOULD HAVE LEFT IT IN, not so this component can
 * second-guess `RNTextInput`'s choice — see that effect's own docblock for
 * the regression this closes.
 */
function rnwDerivedType(
  secureTextEntry: boolean | undefined,
  inputMode: TextInputProps['inputMode']
): string | undefined {
  if (secureTextEntry === true) return 'password';

  if (inputMode === 'email') return 'email';
  if (inputMode === 'tel') return 'tel';
  if (inputMode === 'search') return 'search';
  if (inputMode === 'url') return 'url';
  if (inputMode != null) return 'text';

  return undefined;
}

/**
 * ⚠️ UNCONTROLLED ONLY — NO `value` PROP, ON PURPOSE. Every real `TextInput`
 * usage in `piju-mobile` is uncontrolled via a ref, for a reason its own
 * `EmailSignInScreen.tsx` states outright: a controlled input's `onChangeText`
 * can drop a keystroke under React's own scheduling, and a search box that
 * silently lost a character is worse than the pattern this avoids. Read the
 * field through `onChangeText`, set its initial text with `defaultValue`, and
 * never reach for `value`.
 */
export const TextInput = React.forwardRef<HTMLElement, TextInputProps>(function TextInput(
  {
    style,
    testID,
    id,
    accessibilityLabel,
    role,
    'aria-expanded': ariaExpanded,
    'aria-controls': ariaControls,
    'aria-autocomplete': ariaAutoComplete,
    'aria-invalid': ariaInvalid,
    defaultValue,
    placeholder,
    placeholderTextColor,
    maxLength,
    autoFocus,
    onChangeText,
    onSubmitEditing,
    multiline,
    numberOfLines,
    secureTextEntry,
    inputMode,
    autoComplete,
    autoCapitalize,
    dataSet,
    spellCheck,
    autoCorrect,
    onFocus,
    onBlur,
    sizesToContent,
    widthFollowsText,
    editable,
    selectTextOnFocus,
    onPaste,
    onPressCaret,
    onKeyDown,
    onScroll,
    type,
    min,
    max,
  },
  ref
) {
  // ⚠️ `onPaste` ATTACHES ITSELF, RATHER THAN BEING HANDED TO
  // `RNTextInput` — see `TextInputProps.onPaste`'s own docblock on why a
  // bare prop would be silently dropped. `localRef` reads the same host
  // node the CALLER's own `ref` (if any) resolves to; merging the two here
  // is invisible to every existing caller, which passes no `onPaste` and
  // sees this effect do nothing at all.
  const localRef = React.useRef<HTMLElement | null>(null);

  const setRef = React.useCallback(
    (node: HTMLElement | null) => {
      localRef.current = node;

      if (typeof ref === 'function') {
        ref(node);
      } else if (ref !== null && ref !== undefined) {
        (ref as React.MutableRefObject<HTMLElement | null>).current = node;
      }
    },
    [ref]
  );

  React.useEffect(() => {
    const node = localRef.current;

    if (onPaste === undefined || node === null) return undefined;

    const listener = (event: Event): void => onPaste(event as ClipboardEvent);

    node.addEventListener('paste', listener);

    return () => node.removeEventListener('paste', listener);
  }, [onPaste]);

  // ⚠️ `onPressCaret` ATTACHES ITSELF TOO — see that prop's own docblock.
  // The node is described by the two members read off it rather than by a
  // DOM interface name, so nothing here depends on the field being an
  // `<input>` rather than a `<textarea>`.
  React.useEffect(() => {
    const node = localRef.current;

    if (onPressCaret === undefined || node === null) return undefined;

    const listener = (): void => {
      const field = node as unknown as { selectionStart: number | null; selectionEnd: number | null };
      const at = field.selectionStart;

      // A drag that selected a range is not a press — see the docblock.
      if (at === null || at !== field.selectionEnd) return;

      onPressCaret(at);
    };

    node.addEventListener('click', listener);

    return () => node.removeEventListener('click', listener);
  }, [onPressCaret]);

  // ⚠️ `type`/`min`/`max` SET ON THE NODE DIRECTLY, THE SAME BYPASS
  // `onPaste` USES ABOVE — see `TextInputProps.type`'s own docblock for what
  // was measured against `react-native-web@0.21.2` before this was written:
  // a bare prop would be picked up and then unconditionally overwritten by
  // `RNTextInput`'s own derived `type`, and `min`/`max` are not forwarded at
  // all.
  //
  // ⚠️ NO DEPENDENCY ARRAY, ON PURPOSE — SEE `TextInputProps.type`'s OWN
  // DOCBLOCK. React's `updateInput()` ends the mutation phase of every update
  // to an `<input>` with `element.removeAttribute("type")` whenever the props
  // it was handed carry no `type` of their own, which is this component's case
  // on every render. Keyed on `[type, min, max, secureTextEntry, inputMode]`
  // this effect fired once and never again, so the SECOND render of a
  // `type="date"` field drew a plain text box with no picker. Running after
  // every commit is what puts the attribute back.
  //
  // ⚠️ AND IT WRITES ONLY WHEN THE DOM DISAGREES. Re-setting `type` on an
  // input that already has it is not free in a real browser — it can re-create
  // the control and take its selection, its picker and its in-progress edit
  // with it — and the common case here is a render where React did not touch
  // the attribute at all. Reading first keeps that case a read.
  //
  // ⚠️ WHEN THIS PROP GOES BACK TO `undefined`, THE FALLBACK IS COMPUTED, NOT
  // A BLIND `removeAttribute`. A first draft did that and broke
  // `secureTextEntry`: `RNTextInput` derives its OWN `type="password"` with no
  // help from this prop, and `updateInput` re-applies that derived value in
  // the same commit's mutation phase — which is BEFORE this effect runs. So a
  // bare `removeAttribute('type')` here does not restore anything, it deletes
  // the `password` React had just put back, and the field renders in plain
  // text. `rnwDerivedType()` above is this component's own copy of exactly the
  // branches `TextInput/index.js` runs before it reaches the line that would
  // otherwise overwrite this prop (`secureTextEntry` first, then `inputMode`'s
  // `email`/`tel`/`search`/`url`, else `'text'` whenever `inputMode` is set at
  // all) — restated here only because this effect, not `RNTextInput`, is now
  // the one writing the attribute, and it has to hand the DOM back in the same
  // state `RNTextInput` would have left it in.
  React.useEffect(() => {
    const node = localRef.current;

    if (node === null) return undefined;

    const wanted = type ?? rnwDerivedType(secureTextEntry, inputMode);
    const applyType = () => {
      if (wanted === undefined) {
        if (node.hasAttribute('type')) node.removeAttribute('type');
      } else if (node.getAttribute('type') !== wanted) {
        node.setAttribute('type', wanted);
      }
    };
    applyType();
    // React restores RNW's derived type after input events, after our render
    // effect. Keep an explicit date/number type through typing and stepping.
    const observer = type === undefined ? null : new MutationObserver(applyType);
    observer?.observe(node, { attributes: true, attributeFilter: ['type'] });

    // `min`/`max` are never forwarded by `RNTextInput` under any prop
    // combination (checked against `forwardedProps/index.js`'s five tables —
    // see `TextInputProps.type`'s own docblock), so nothing else on this
    // component ever sets them — neither `RNTextInput` nor, as the same
    // `MutationObserver` record shows, React itself. They are re-asserted
    // alongside `type` rather than on their own schedule so that one read of
    // this effect answers for all three.
    const wantedMin = min === undefined ? null : String(min);
    const wantedMax = max === undefined ? null : String(max);

    if (node.getAttribute('min') !== wantedMin) {
      if (wantedMin === null) node.removeAttribute('min');
      else node.setAttribute('min', wantedMin);
    }

    if (node.getAttribute('max') !== wantedMax) {
      if (wantedMax === null) node.removeAttribute('max');
      else node.setAttribute('max', wantedMax);
    }

    return () => observer?.disconnect();
  });

  return (
    <RNTextInput
      ref={setRef}
      id={id}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      // ⚠️ PLAIN PROPS, AND THE ONLY FIVE ON THIS COMPONENT THAT NEEDED NO
      // BYPASS — see `TextInputProps.role`'s own docblock for the table they
      // are entries in and the block that does NOT overwrite them.
      role={role}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
      aria-autocomplete={ariaAutoComplete}
      aria-invalid={ariaInvalid}
      defaultValue={defaultValue}
      placeholder={placeholder}
      placeholderTextColor={placeholderTextColor}
      maxLength={maxLength}
      autoFocus={autoFocus}
      onChangeText={onChangeText}
      multiline={multiline}
      numberOfLines={numberOfLines}
      secureTextEntry={secureTextEntry}
      inputMode={inputMode}
      autoComplete={autoComplete}
      autoCapitalize={autoCapitalize}
      dataSet={{ ...dataSet, pijuTextInput: '' }}
      spellCheck={spellCheck}
      // react-native-web falls back to `autoCorrect` for `spellCheck` when the
      // latter is not given, so a caller that only says `spellCheck={false}`
      // still gets `autocorrect="on"`; defaulting it from the same value is
      // what makes one prop mean one thing.
      autoCorrect={autoCorrect ?? spellCheck}
      // react-native-web calls this with the triggering event (`nativeEvent.text`
      // carries the value instead) — the same passthrough leak `Pressable.onPress`
      // had, and this package's contract is zero arguments here too.
      onSubmitEditing={onSubmitEditing === undefined ? undefined : () => onSubmitEditing()}
      onFocus={onFocus === undefined ? undefined : () => onFocus()}
      onBlur={onBlur === undefined ? undefined : () => onBlur()}
      // ⚠️ NOT `disabled` — see `TextInputProps.editable`'s own docblock.
      // react-native-web maps this to `readOnly`, never to the DOM `disabled`
      // attribute, so a read-only field stays in the tab order.
      editable={editable}
      selectTextOnFocus={selectTextOnFocus}
      // ⚠️ `onKeyPress`, NOT `onKeyDown` — see `TextInputProps.onKeyDown`'s
      // own docblock. `RNTextInput` (the real react-native-web component)
      // overwrites whatever `onKeyDown` a caller hands it; `onKeyPress` is
      // the name it actually calls back on.
      onKeyPress={onKeyDown}
      // ⚠️ THE TWO OFFSETS, NEVER THE EVENT — `TextInputProps.onScroll`'s own
      // docblock. `currentTarget` rather than `target` because a `scroll`
      // event does not bubble in the delegating sense and this handler is
      // attached to the field itself; both name the same node here, and
      // `currentTarget` is the one that stays true if that ever changes.
      onScroll={
        onScroll === undefined
          ? undefined
          : (event: { currentTarget?: { scrollLeft?: number; scrollTop?: number } }) =>
              onScroll({
                x: event.currentTarget?.scrollLeft ?? 0,
                y: event.currentTarget?.scrollTop ?? 0,
              })
      }
      // ⚠️ `fieldSizing` IS SPELLED HERE AND NOWHERE ELSE. It is a CSS
      // property with no React Native equivalent, so it may not appear in a
      // Tier A style object; `createReactDOMStyle`'s own default branch passes
      // an unrecognised key straight through, hyphenated, so this reaches the
      // document as `field-sizing: content`. See `sizesToContent`'s docblock.
      style={remify(
        widthFollowsText === true
          ? remifyWidth(sizesToContent === true ? { ...flatten(style), fieldSizing: 'content' } : flatten(style))
          : sizesToContent === true
          ? { ...flatten(style), fieldSizing: 'content' }
          : flatten(style)
      )}
    />
  );
});



/**
 * ⚠️ THE VISIBLE TRACK/THUMB IS A DECORATION OVER A REAL `<input
 * type="checkbox" role="switch">`, WHICH IS WHAT ACTUALLY RECEIVES THE CLICK
 * AND THE `change` EVENT. `fireEvent.click` on the control it renders is
 * therefore the same path a pointer takes, exactly as `Pressable`'s own
 * `click` docblock notes for its button — no `onPress`-style unwrap is
 * needed here because react-native-web's `onValueChange` already hands back
 * a plain boolean rather than an event.
 */
export const Switch = React.forwardRef<HTMLElement, SwitchProps>(function Switch(
  { value, onValueChange, disabled, accessibilityLabel, testID, trackColor, thumbColor, activeThumbColor },
  ref
) {
  return (
    <RNSwitch
      ref={ref}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      trackColor={trackColor}
      thumbColor={thumbColor}
      activeThumbColor={activeThumbColor}
    />
  );
});



/**
 * ⚠️ THE ONLY WAY TIER A MAY DRAW A PICTURE. `TierAStaysPortableTest` refuses
 * a literal `<img>`, so an avatar or a TOTP QR code (itself a `data:image/
 * svg+xml;base64,…` URI — see the settings-dialog plan §3.5) has no other
 * route into a Tier A tree.
 *
 * ⚠️ `defaultSource` IS THE SAME URI AS `source`, AND THAT IS WHAT PUTS THE
 * PICTURE IN THE FIRST PAINT. react-native-web's `Image` starts in `IDLE` and
 * only draws once `ImageLoader` resolves the URI **in an effect** — an effect
 * that never runs under `renderToString`. So the server paint of a card with
 * a logo in it was an empty 34×34 div: no `background-image`, no `<img>`,
 * nothing for the browser's preload scanner to start fetching (measured on
 * `/login`, 2026-09-06, which is the page SSR was bought for). Upstream's own
 * `shouldDisplaySource` falls back to `defaultSource` while the real one is
 * still loading, so handing it the same URI makes the very first render carry
 * both the `background-image` and the accessibility `<img src>` — the state
 * this component reaches a moment later anyway, one round trip earlier, on
 * every path including the server's. Nothing about native changes: React
 * Native's own `Image` reads `defaultSource` the same way.
 */
export const Image = React.forwardRef<HTMLElement, ImageProps>(function Image(
  { source, style, accessibilityLabel, testID, onError },
  ref
) {
  return (
    <RNImage
      ref={ref}
      source={source}
      defaultSource={source}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={flatten(style)}
      onError={onError}
    />
  );
});
