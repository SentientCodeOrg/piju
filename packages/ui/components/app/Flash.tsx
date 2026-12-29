/**
 * The product's own toast — the box only, the Tier A twin of
 * `resources/js/app/flash.js`'s `.uk-notification-message`. See that file's
 * own docblock for the sessionStorage machinery this file has no part in —
 * this draws whatever `chrome/flashStore.ts` hands it, nothing more.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * `window`, no transport. `position: 'fixed'` is a hard refusal in
 * `@piju/ui`'s `StyleSheet.create` (`packages/ui/style.ts`), so the
 * viewport-anchored wrapper — left/right, bottom, the layer — is
 * `resources/js/web/chrome/FlashHost.tsx`'s own raw `<div>`, exactly the split
 * `ConfirmDialog.tsx`/`ConfirmDialogHost.tsx` already draw the same line
 * between. This file only lays out the STACK inside that wrapper and draws
 * each box; it has no opinion on where the wrapper sits.
 *
 * ⚠️ MEASURED AGAINST THE RUNNING VANILLA APP (`flash-ref/SPEC.md`), WITH
 * THREE AUTHORISED CORRECTIONS:
 *  1. `#f8f8f8` — the vanilla's own neutral surface — is painted in BOTH
 *     themes today, a light-theme white slab over the dark one. This file
 *     reads `tokens.surface` instead, which answers in both.
 *  2. UIkit's own `.uk-notification-message` is 20px/28px; this draws the
 *     product's own body size, 14px/20px — the same 1.4 ratio, and the exact
 *     pairing `ConfirmDialog.tsx`'s own `question` style already uses. The
 *     measured 58px box height was 15+15 padding plus that 28px line; at
 *     14/20 the honest height is 50px, and this file does not force the old
 *     number back — a size correction that left the height alone would not
 *     be the correction.
 *  3. Layering is `FlashHost.tsx`'s to draw, not this file's; see its own
 *     docblock for why 1250, not the vanilla's 1040.
 *
 * ⚠️ THE STATUS COLOUR IS THE TEXT COLOUR, ON ONE NEUTRAL SURFACE — measured
 * fact, not a simplification this file made. All four vanilla statuses paint
 * the identical background and differ only in the text. Mapped onto this
 * product's own words for the four (`resources/js/tokens.ts`), not UIkit's:
 * `primary`→`accent`, `success`→`forest`, `warning`→`gold`, `danger`→`brick`.
 *
 * ⚠️ NO `dangerouslySetInnerHTML`, AND NO CALLER NEEDS IT ANY MORE.
 * `TierAStaysPortableTest` refuses the prop outright and Tier A has no such
 * capability regardless — `@piju/core/prose` exists for exactly this reason.
 * `message` draws as one `Text`, always. `resources/js/web/undo.ts`'s
 * `offer()` used to build a `message` carrying a literal `<button>` tag and
 * find it afterwards by id — a trick that worked only because
 * `window.TasksFlash.say` used to hand the string to `UIkit.notification`,
 * which renders `message` as HTML. Now `offer()`, and
 * `web/app/mine/childMoveUndo.ts` beside it, pass the button as `action`
 * below — a first-class prop, not a string to parse out of the message.
 *
 * ⚠️ AND THE LINK IS THE SAME SHAPE AGAIN, MINUS THE `href`. "Follow-up
 * created." ends in a pressable "Open it", which the vanilla wrote as a real
 * `<a href>` inside a `UIkit.notification` message — markup this file refuses
 * to render, so that tag has been printing as literal characters since the
 * flash seam shipped. It arrives as `{ label, onPress }` now, exactly as
 * `action` does: Tier A cannot navigate, has no origin to resolve a path
 * against and no business holding one, so `chrome/FlashHost.tsx` keeps the
 * `href` and hands down the callback. `chrome/flashStore.ts`'s own
 * `normalizeLink` is what decides which paths are allowed to become one of
 * these at all.
 *
 * ⚠️ AND IT WEARS THE ACTION'S CLOTHES, DELIBERATELY. `press` below is one
 * style for both, because this product has one vocabulary for a pressable
 * word inside a flash sentence — `.tasks-undo-press`'s bold underline in the
 * sentence's own colour — and a link drawn in a second one would be a new
 * thing the reader has to learn. What differs is the announcement: the link
 * says `role="link"`, the action says `role="button"`, because one goes
 * somewhere and the other does something.
 *
 * ⚠️ THE ACTION IS A NESTED `Text`, NOT A SIBLING `Pressable`. React Native's
 * own nesting rule refuses a `Pressable` inside a `Text` — `primitives.tsx`'s
 * own note on `TextProps.onPress` (`:356`) is the sanctioned shape for a
 * pressable word inside a running sentence, the same one `ActivityRow.tsx`
 * uses for its actor name.
 *
 * ⚠️ PRESSING THE ACTION NEVER DISMISSES THE BOX, AND THAT IS NOW TRUE OF
 * THE KEYBOARD TOO — IT WAS NOT WHEN THIS FILE FIRST CLAIMED IT. The claim
 * was read off the CLICK path alone: `Text`'s own `handleClick` calls
 * `e.stopPropagation()` unconditionally whenever `onPress` is set, before
 * invoking it (`node_modules/react-native-web/dist/exports/Text/index.js`),
 * so a mouse press really was contained. The Enter path was not. `@piju/ui`'s
 * own Enter/Space shim on `Text` — the thing that makes a nested pressable
 * word answer a keyboard at all — called `onPress()` and let the keydown
 * carry on up, where the surrounding `Pressable`'s `PressResponder.onKeyDown`
 * registered a `document` `keyup` that then fired the BOX's own press. So
 * ENTER ran the action AND dismissed the toast while a CLICK ran the action
 * alone: one control, two answers, and five docblocks in this port asserting
 * the tidier one. Fixed where it belonged, in `packages/ui/primitives.tsx`'s
 * shim (2026-09-15) — it stops the key at the same point in the same
 * component the click path stops — so the contract below now holds for every
 * nested pressable `Text` this package draws, not just for the mouse. See
 * that file's own note, and `primitives.test.tsx`'s own nested-press block,
 * which pins all three gestures because the bug was that they disagreed.
 *
 * So the two presses are cleanly independent: the action's own `onPress`
 * fires and stops there; a press anywhere else on the box still reaches the
 * surrounding `Pressable` and dismisses it (`onDismiss` below). That split is
 * what lets EACH CALLER DECIDE what happens to ITS OWN toast once the action
 * has run, with the id `flashSay`/`showFlash` handed back — `web/undo.ts`'s
 * `offer()` dismisses on press (vanilla parity: UIkit closed its own
 * notification on any click inside it, message or button, which is exactly
 * why `web/app/mine/childMoveUndo.ts`'s OLD, pre-port version had to call
 * `stopPropagation()` by hand to stop that); `childMoveUndo.ts` does not,
 * because the write the press starts is still in flight and the toast is its
 * own retry surface — see that file's own docblock for both.
 *
 * ⚠️ THE BOX IS CLICKABLE, NOT FOCUSABLE, AND NOT A BUTTON — the vanilla's
 * own shape, restored. `@piju/ui`'s `Pressable` defaults `role` to `'button'`,
 * and react-native-web turns that role into a REAL `<button>` element
 * (`modules/AccessibilityUtil/propsToAccessibilityComponent.js`'s own
 * `roleComponents` table) carrying `tabindex="0"`. Drawn straight, this toast
 * was therefore a `<button>` wrapping a `tabindex`-bearing `<span>` — invalid
 * HTML, and assistive tech flattens a button to its accessible name, so
 * "Undo" was likely unreachable as a control and the only thing a screen
 * reader could press was the box, whose act is DISMISS. The vanilla was a
 * plain `div.uk-notification-message` with a click listener — no role, no
 * tab stop — and its only focusable thing was the `<button
 * class="tasks-undo-press">` inside it. `role="presentation"` (which is what
 * `'none'` resolves to on the DOM) plus `tabIndex={-1}` says exactly that
 * here: the box keeps its press for a mouse, stops being announced, and
 * leaves the tab order to the action. `tabIndex={-1}` rather than no
 * attribute at all because react-native-web's own `Pressable` always writes
 * one (`exports/Pressable/index.js`: `disabled ? -1 : 0` whenever the caller
 * leaves it `undefined`) — `-1` is the strongest "not a tab stop" this
 * package can express without a change to react-native-web itself.
 *
 * ⚠️ AND THE ACTION SAYS `role="button"`, which is what restores the
 * vanilla's own `<button class="tasks-undo-press">`: the same table above
 * draws a nested `Text` carrying that role as a real `<button>` element
 * rather than a bare `<span tabindex="0">`, so the one control in this box
 * is announced as a control instead of as a run of text that happens to be
 * reachable. It is legal only because the box above it is no longer a button
 * itself — the two corrections are one correction.
 *
 * ⚠️ STACKED, OLDEST FIRST, IN CALL ORDER — `FlashHost.tsx` hands this file
 * `chrome/flashStore.ts`'s own array untouched; this file never reorders it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export type FlashStatus = 'primary' | 'success' | 'warning' | 'danger';

export interface FlashItem {
  id: number;
  message: string;
  status: FlashStatus;
  /**
   * A pressable word after the message — "Open it" — that takes the reader
   * somewhere.
   *
   * ⚠️ NO `href`, AND THAT IS THE SPLIT, NOT AN OMISSION. Tier A cannot
   * navigate; `chrome/FlashHost.tsx` holds the validated path and hands down
   * the callback that uses it. See this file's own docblock.
   */
  link?: {
    label: string;
    onPress: () => void;
  };
  /** A pressable word after the message — "Undo". Pressing it never dismisses the toast; see this file's own docblock. */
  action?: {
    label: string;
    onPress: () => void;
    /**
     * The press has gone to the server and has not answered yet, so the word
     * goes quiet: `opacity: .6` and nothing left to press.
     *
     * ⚠️ IT IS THE PAINT, NOT THE GUARD. `.tasks-undo-press[disabled]`
     * (`app.css:24486`) is the rule this restates — the vanilla set the real
     * `disabled` attribute on its own `<button>` for the round trip, which
     * both greyed the word AND refused the second press. A caller still owns
     * the refusing (`childMoveUndo.ts`'s own `running` flag, which is the
     * only thing standing between a fast double press and two writes); this
     * flag is what the reader sees while that is true. Two jobs, and a Tier
     * A view can only do one of them.
     *
     * ⚠️ NOT A CURSOR. The CSS rule also says `cursor: default`, which this
     * gets for free rather than by asking: `cursor` is refused outright by
     * `packages/ui/style.ts`, and react-native-web only adds its own pointer
     * cursor to a `Text` that HAS an `onPress` — which a busy one does not.
     *
     * ⚠️ AND IT IS NOT A SECOND WAY OF SAYING "no action". An action with
     * `busy` is still drawn, still occupies its place in the sentence and
     * still says what it would do; leaving `action` off entirely draws no
     * word at all. A caller that means "the offer is over" dismisses the
     * toast.
     */
    busy?: boolean;
  };
}

export interface FlashProps {
  flashes: FlashItem[];
  /** Fired by a click anywhere on the box — the vanilla's own behaviour, point 1. */
  onDismiss: (id: number) => void;
  /** The ✕'s accessible name; with it, each toast draws a visible close control beside its words. */
  closeLabel?: string;
  testID?: string;
}

export function Flash(props: FlashProps): React.ReactElement | null {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    stack: {
      gap: 8,
    },
    boxRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    words: {
      flex: 1,
      minWidth: 0,
    },
    close: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      color: tokens.muted,
    },
    box: {
      // Point: `padding: 15px`, `border-radius: 0`, no border, no shadow —
      // the measured reference, untouched by the three corrections.
      padding: 15,
      borderRadius: 0,
      backgroundColor: tokens.surface,
      // `cursor: pointer` is refused as a raw style property
      // (`packages/ui/style.ts`'s own `REFUSED.cursor`) because `Pressable`
      // already paints it on the web — nothing to set here.
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: 400,
    },
    // `.tasks-undo-press` (`app.css:24468`), the vanilla's own rule —
    // `color: inherit` (no colour named here, so the status colour above
    // carries), `font-weight: 700`, `text-decoration: underline`,
    // `margin-left: .25rem` (4px at the CSS default root size).
    // `fontFamily`/`fontSize`/`lineHeight` repeat `text` above rather than
    // trusting inheritance — a nested `Text` that does not name them is the
    // 10-14%-short-row defect this codebase has already paid for once
    // (`app/ActivityRow.tsx`'s own `actor` style).
    //
    // ⚠️ ONE STYLE FOR BOTH PRESSABLE WORDS — the link and the action — which
    // is why it is not called `action`. See this file's own docblock.
    press: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: 700,
      textDecorationLine: 'underline',
      marginLeft: 4,
    },
    // `.tasks-undo-press[disabled] { cursor: default; opacity: .6 }`
    // (`app.css:24486`), the other half of that same rule — the vanilla's own
    // answer to "this press is on its way to the server". Its own comment
    // says why it is an opacity and not a second shape: *"the whole control
    // is two words long — so it says so by going quiet rather than by
    // changing shape."* Only an action is ever busy: a link goes nowhere
    // slowly, it goes or the document is already leaving.
    pressBusy: {
      opacity: 0.6,
    },
    textPrimary: {
      color: tokens.accent,
    },
    textSuccess: {
      color: tokens.forest,
    },
    textWarning: {
      color: tokens.gold,
    },
    textDanger: {
      color: tokens.brick,
    },
  });

  if (props.flashes.length === 0) return null;

  const colorStyleFor = (status: FlashStatus): typeof styles.textPrimary => {
    switch (status) {
      case 'success':
        return styles.textSuccess;
      case 'warning':
        return styles.textWarning;
      case 'danger':
        return styles.textDanger;
      case 'primary':
      default:
        return styles.textPrimary;
    }
  };

  // ⚠️ `role="status"`, NO `aria-live` — `aria-live` is `TextProps`' own
  // member (`packages/ui/primitives.tsx:383`), never `ViewProps`', so a
  // stack-level `View` cannot carry it. `role="status"` alone still marks
  // this a polite live region under the ARIA mapping for that role, which is
  // enough for a toast nobody has to type an answer into.
  return (
    <View style={styles.stack} role="status" testID={props.testID}>
      {props.flashes.map((item) => (
        // `role="presentation"` and `tabIndex={-1}` are the vanilla's own
        // `div.uk-notification-message`, not a preference — see this file's
        // own docblock for what the defaulted `role="button"` drew instead.
        <Pressable
          key={item.id}
          onPress={() => props.onDismiss(item.id)}
          role="presentation"
          tabIndex={-1}
          style={props.closeLabel === undefined ? styles.box : [styles.box, styles.boxRow]}
          testID={props.testID === undefined ? undefined : `${props.testID}-${item.id}`}
        >
          <Text style={props.closeLabel === undefined ? [styles.text, colorStyleFor(item.status)] : [styles.text, styles.words, colorStyleFor(item.status)]}>
            {item.message}
            {item.link !== undefined && ' '}
            {item.link !== undefined && (
              // ⚠️ `role="link"`, NOT `role="button"` — and it is NOT drawn as
              // an `<a>` by that role, which is a thing to know rather than a
              // thing to fix. react-native-web's `roleComponents` table
              // (`modules/AccessibilityUtil/propsToAccessibilityComponent.js`)
              // has no `link` entry, so this stays the nested `<span>` a
              // `Text` inside a `Text` renders, carrying `role="link"` and the
              // `tabIndex={0}` `@piju/ui` derives for any pressable `Text`.
              // Announced as a link, reachable by Tab, answers Enter through
              // that package's own shim — which is the whole of what the
              // vanilla's `<a href>` gave a reader here. An `<a>` with no
              // `href` would be none of those things, and an `href` is not
              // Tier A's to hold.
              <Text
                onPress={item.link.onPress}
                role="link"
                style={styles.press}
                testID={props.testID === undefined ? undefined : `${props.testID}-${item.id}-link`}
              >
                {item.link.label}
              </Text>
            )}
            {item.action !== undefined && ' '}
            {item.action !== undefined && (
              // ⚠️ BUSY IS THE VANILLA'S `button.disabled = true`, AND IT
              // REALLY IS THAT ATTRIBUTE — measured off the drawn markup, not
              // approximated. Dropping `onPress` makes the word unpressable
              // and silences the Enter/Space shim; `aria-disabled` on a `Text`
              // that `role="button"` has drawn as a real `<button>` makes
              // react-native-web write the native `disabled` attribute
              // alongside it ("enhance with native semantics",
              // `modules/createDOMProps/index.js`), which is what takes it out
              // of the tab order and announces it as unavailable; and
              // `pressBusy` is the `opacity: .6` the CSS painted beside it.
              // One flag, the same four consequences the vanilla bought with
              // one attribute.
              <Text
                onPress={item.action.busy === true ? undefined : item.action.onPress}
                role="button"
                aria-disabled={item.action.busy === true ? true : undefined}
                style={item.action.busy === true ? [styles.press, styles.pressBusy] : styles.press}
                testID={props.testID === undefined ? undefined : `${props.testID}-${item.id}-action`}
              >
                {item.action.label}
              </Text>
            )}
          </Text>
          {props.closeLabel !== undefined && (
            // A visible way out; the whole box still dismisses on a click, as before.
            <Text
              onPress={() => props.onDismiss(item.id)}
              role="button"
              accessibilityLabel={props.closeLabel}
              style={styles.close}
              testID={props.testID === undefined ? undefined : `${props.testID}-${item.id}-close`}
            >
              ✕
            </Text>
          )}
        </Pressable>
      ))}
    </View>
  );
}
