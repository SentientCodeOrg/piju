/**
 * The hand-rolled `<details>/<summary>` every card on the front page needs.
 * Nine of the ten cards are `<details class="tasks-home-card tasks-home-fold"
 * data-home-fold="{name}" open>` today (`home-card-files.blade.php:20-48` is
 * the pattern) — the browser gives the open state, the keyboard and the ARIA
 * for nothing, and react-native-web has no equivalent, so this draws all
 * three by hand. See the props contract §7.
 *
 * ⚠️ `data-home-fold`, NEVER `data-fold`. The drawer marks its own six
 * collapsible blocks with a bare `data-fold` (`home-collapse.js:157-163`),
 * and a card wearing that spelling would be claimed by the drawer instead.
 *
 * ⚠️ ENTER AND SPACE MUST EACH TOGGLE EXACTLY ONCE, NOT TWICE AND NOT ZERO
 * TIMES — the props contract's own warning (§7.2). This file's own test
 * fires both keys against the real DOM rather than trusting a description,
 * per the contract's "do not take that on trust" — and doing so caught a
 * real defect the contract's §9.4 got backwards (see the next note).
 *
 * ⚠️ §9.4 OF THE CONTRACT SAYS THE ✕ IS "NESTED INSIDE THE SUMMARY
 * PRESSABLE" — MEASURED FALSE, AND THE GRIP AND THE SUMMARY ITSELF ARE
 * SIBLINGS HERE INSTEAD, NOT NESTED. `role="button"` on any `@piju/ui`
 * element renders a REAL `<button>` — react-native-web's own
 * `AccessibilityUtil.propsToAccessibilityComponent()` maps the ARIA role to
 * a native tag (the same mechanism `role="heading"` already relies on to
 * become a real `<hN>`, elsewhere in this barrel) — so a `Pressable
 * role="button"` inside another is a `<button>` inside a `<button>`, which
 * is invalid HTML `validateDOMNesting` refuses at the console, and it did
 * worse than warn: with the grip and the ✕ nested inside it, the summary's
 * OWN Enter/Space handling stopped firing `onToggleFold` at all (measured —
 * 0 calls, not 1). `TaskRow.tsx`'s own precedent — sibling `Pressable`s, "no
 * way to `stopPropagation()` a click on a menu button nested inside an ‘open
 * the drawer' `Pressable`" — is followed here instead of the contract's
 * text, and is what the tests below actually pin. Reported for the contract
 * to correct.
 *
 * ⚠️ THE BODY IS NOT RENDERED WHEN CLOSED, unlike Blade's `<details>`, which
 * keeps its children in the DOM and merely paints them `display: none`. A
 * folded card whose body still fetched, ticked and menu-bound its rows would
 * be work for nothing the reader can see; `aria-controls` still names the id
 * so a screen reader knows what would appear, exactly as any disclosure
 * button does over content it does not yet own.
 *
 * ⚠️ THE ✕ STAYS IN THE DOM AT ALL TIMES *ON A HOST THAT HAS ONE*, tabIndex
 * toggling between -1 and 0 with `arranging` — never conditionally unmounted
 * by the arrange mode. Blade renders it `hidden role="button" tabindex="-1"`
 * and drops `hidden` on arrange (`home-arrange.js:227-232`); the port keeps
 * the same "always present, sometimes reachable" shape because a drag engine
 * binds its handle selector once, not once per arrange toggle.
 * Visibility (not presence) is what `arranging` changes.
 *
 * ⚠️ THE WHOLE CONTROL IS ABSENT ON A HOST WITH NO CUSTOMISE, WHICH IS NOT
 * THE SAME RULE. `hideLabel`/`onHide` are optional AS A PAIR (see
 * {@link FoldCardHide}); with neither, no ✕ is rendered at all, because there
 * is no card-hiding feature on that client to be hidden or revealed. The web
 * passes both and is unchanged.
 *
 * ⚠️ THE COUNT BADGE'S HIDING IS THE CALLER'S DECISION, NOT THIS FILE'S.
 * `chrome.count === null` draws no badge — `CardChrome`'s own rule — and a
 * caller wanting "hide the badge while open and it is nought" (§7 of the
 * contract) passes `null` in exactly that case rather than this file
 * re-deriving it from `open`, which would need the same rule written twice.
 *
 * ⚠️ TIER A.
 *
 * ⚠️ MOVED FROM `resources/js/ui/app/home/FoldCard.tsx` (batch 2 of the
 * web-components-on-the-phone plan), unchanged apart from its imports and the
 * optional hide control above — that path now re-exports this file.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';
import { CardChrome, type CardChromeShape } from './CardChrome';

export interface FoldCardShape {
  /** The registry key — `today_plan`, `badges`, `space1`, … — `data-home-fold`'s value. */
  name: string;
  chrome: CardChromeShape;
  open: boolean;
  onToggleFold: () => void;
  /**
   * Whether the reader is rearranging the page — the ✕'s visibility and its
   * place in the tab order. Absent on a host with no customise mode.
   */
  arranging?: boolean;
  /** A card drawn outside the stack grid (Today, top-right): no `data-home-card`, so the drag engine cannot pick it up. Still foldable and hideable. */
  pinned?: boolean;
  /** No surface, border or padding: the day sheet's Waiting and New for you sit on the page itself. */
  flat?: boolean;
  icon: (glyph: string) => React.ReactNode;
  /** The card's body — rendered only while `open`. */
  children: React.ReactNode;
  testID?: string;
}

/**
 * The ✕'s words and its verb — `customise.hideCard` and the card's own
 * removal. Both, or neither.
 *
 * ⚠️ A UNION RATHER THAN TWO OPTIONAL PROPS, BECAUSE THE HALF-STATE DRAWS
 * NOTHING AND SAYS NOTHING. They were independently optional and the ✕
 * rendered only when both arrived, so a host that passed a label and forgot
 * the callback — or passed the callback and forgot the label — got a card
 * with no control on it, silently, with every type checking out. The pair is
 * one decision; it is one shape here.
 *
 * ⚠️ OPTIONAL AS A PAIR, AND THE CONTROL IS ABSENT WITHOUT IT RATHER THAN
 * INERT. Customise is a web-only mode: the phone has no arrange gesture, no
 * hidden-cards drawer and no `home.layout` command to write the result, so
 * there is nothing for a ✕ to do there.
 * `dev-docs/2026-09-21-client-ui-parity.md` forbids representing an
 * unavailable feature as a callback that does nothing, which is exactly what
 * a required `onHide` would force a native host to pass. Hand both in and the
 * card draws the ✕ exactly as the web's Home always has; leave both out and
 * it draws no ✕ at all — not a disabled one, not a hidden one.
 */
export type FoldCardHide =
  | { hideLabel: string; onHide: () => void }
  | { hideLabel?: undefined; onHide?: undefined };

export type FoldCardProps = FoldCardShape & FoldCardHide;

export function FoldCard(props: FoldCardProps): React.ReactElement {
  const tokens = useTokens();
  const bodyId = `tasks-home-fold-${props.name}-body`;
  const arranging = props.arranging === true;
  // Both halves or neither — {@link FoldCardHide} makes the other two states
  // unrepresentable, so this is the whole check.
  const hide = props.hideLabel === undefined ? null : { label: props.hideLabel, press: props.onHide };
  // ⚠️ THE ✕'s ONLY, now that the grip is gone — out of the tab order
  // until the reader is actually arranging, exactly as Blade has it.
  const hideTabIndex = arranging ? 0 : -1;
  // `.tasks-home-hide:hover` — see `hideOn`/`hideGlyphOn` below. The summary
  // itself (`.tasks-home-summary`, the `toggle` Pressable) has no `:hover`
  // rule in Blade at all, only `cursor: pointer`, so it stays without one here.
  const [hideHovered, setHideHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-home-card` (the card shell every card partial shares).
    card: {
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
      padding: 17.6,
      ...(props.flat === true ? { backgroundColor: 'transparent', borderWidth: 0, padding: 0 } : {}),
    },
    // `.tasks-home-summary` + `.tasks-home-title` together — the disclosure header.
    summary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      marginBottom: props.open ? 8 : 0,
    },
    // The toggle press — everything but the grip/hide/chevron, which are its siblings, not its children.
    toggle: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
    },
    hide: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: arranging ? 1 : 0,
    },
    hideGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 11.84,
      color: tokens.faint,
    },
    // `.tasks-home-grip:hover, .tasks-home-hide:hover { background:
    // --surface-2; color: --ink; }` is overridden right after, for
    // `.tasks-home-hide` alone, by `.tasks-home-hide:hover { background:
    // --brick-tint; color: --brick; }` (app.css:19534-19536) — the
    // later rule of equal specificity wins, so brick-tint/brick is what this
    // ✕ actually turns.
    hideOn: {
      backgroundColor: tokens['brick-tint'],
    },
    hideGlyphOn: {
      color: tokens.brick,
    },
    // `.tasks-home-fold-mark` (app.css:19356) — Blade rotates one glyph
    // 180deg shut; `@piju/ui`'s `Style` admits no `transform` array
    // (`NoteGroup.tsx`'s own note on the identical trade), so this swaps the
    // glyph instead — up while open, down while shut, the same reading.
    chevron: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 10.88,
      color: tokens.faint,
    },
    body: {
      gap: 4.8,
    },
  });

  return (
    <View
      style={styles.card}
      // ⚠️ `homeCard` (bare) IS THE DRAG ENGINE'S OWN MARK — §9.1 of the
      // contract translates `itemSelector: '.tasks-home-card'` to
      // `'[data-home-card]'`; without it a drag engine finds no
      // card to pick up at all. `homeFold` and `cardName` are unchanged from
      // Blade's `data-home-fold`/`data-card-name`.
      dataSet={props.pinned ? { homeFold: props.name, cardName: props.chrome.name } : { homeCard: '', homeFold: props.name, cardName: props.chrome.name }}
      testID={props.testID}
    >
      {/*
        ⚠️ THE WHOLE HEADER IS THE DRAG HANDLE (2026-09-07, the user's own
        call), which is why there is no grip beside the ✕ any more. Blade's
        `home-arrange.js:570` said "THE GRIP IS THE ONLY WAY IN. A card is full
        of controls — the summary folds it, every row opens a drawer, the ✕ puts
        it away — and a drag that started anywhere on it would swallow all of
        them." That objection is about the CARD; the header is not the card, and
        it holds only the fold toggle and the ✕. Neither is swallowed:
        `resources/js/web/drag/helpers.ts:161` needs 6px of travel before a gesture is a drag at all, and
        `resources/js/web/drag/helpers.ts:685` swallows the click that follows one — so a press-and-
        release still folds, and the ✕ still puts the card away.

        ⚠️ AND A TOUCH SWIPE STILL SCROLLS. `mayStart()` (`resources/js/web/drag/helpers.ts:182`) refuses
        a non-mouse gesture that did not begin on the handle, and `needsHold()`
        makes touch wait out `HOLD_MS` (300 ms) before the drag arms — the same
        contract the grip had, on a bigger target.
      */}
      <View style={styles.summary}>
        {/* ⚠️ THE ONLY WAY TO TOGGLE — role="button" without `href` — AND A
            SIBLING OF THE GRIP AND THE ✕, NOT THEIR PARENT. See this file's
            own top docblock: nesting these produced an invalid `<button>`
            inside a `<button>` and silently broke this control's own
            Enter/Space handling. */}
        <Pressable
          style={styles.toggle}
          role="button"
          accessibilityLabel={props.chrome.name}
          accessibilityState={{ expanded: props.open }}
          aria-controls={bodyId}
          onPress={props.onToggleFold}
          /*
            ⚠️ THE HANDLE MARK IS ON THIS BUTTON AND NOT ON THE HEADER AROUND
            IT, AND `resources/js/web/drag/engine.ts` IS WHY. Its `pointerdown` (`:923`) refuses a
            press whose nearest interactive ancestor sits inside the item —
            `var ownsHandle = handle && (interactive === handle || (interactive
            && interactive.contains(handle)))` — so a handle is honoured only
            when it IS the control under the finger, or CONTAINS it. Marking
            the summary made the handle the control's PARENT, which is neither,
            so every real press on the name was refused and the card would not
            move. (A synthetic event dispatched on the summary itself passes,
            which is exactly why the first round of tests said this worked.)
            The old grip escaped the guard by being a `<button>` that was also
            the handle; `flex: 1` on this one makes it the whole header bar
            anyway, so the reader's target is unchanged.

            ⚠️ AND THE ✕ STAYS A BUTTON, NOT A DRAG. It is a sibling, so a
            press on it finds no handle, `ownsHandle` is false and the same
            guard hands the press back to the control — which is the behaviour
            that guard exists for.
          */
          // `cardFold` is the click-only mark the offline governor lets through (`resources/js/web/offline/commands.ts`); a pinned card has no handle, so it needs its own.
          dataSet={props.pinned ? { cardFold: '' } : { cardHandle: '', cardFold: '' }}
        >
          <CardChrome chrome={props.chrome} icon={props.icon} />
        </Pressable>

        {/* ⚠️ THE GRIP IS GONE, AND NO KEYBOARD PATH WENT WITH IT. It was
            `role="button"` and focusable while arranging, but nothing was ever
            bound to its Enter or Space — neither arm has a keyboard reorder
            (`grep -n 'keydown\|ArrowUp' home-arrange.js` returns nothing) — so
            it was ten dead stops in the tab order of a page in arrange mode.
            The header it has been folded into is itself the fold toggle, and
            that IS reachable and does something. */}
        {hide !== null && (
          <Pressable
            style={hideHovered ? [styles.hide, styles.hideOn] : styles.hide}
            role="button"
            accessibilityLabel={hide.label}
            title={hide.label}
            tabIndex={hideTabIndex}
            dataSet={{ cardHide: '' }}
            onPress={hide.press}
            onHoverIn={() => setHideHovered(true)}
            onHoverOut={() => setHideHovered(false)}
          >
            <Text style={hideHovered ? [styles.hideGlyph, styles.hideGlyphOn] : styles.hideGlyph} aria-hidden>
              {props.icon('fas fa-xmark')}
            </Text>
          </Pressable>
        )}

        <Text style={styles.chevron} aria-hidden>
          {props.icon(props.open ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}
        </Text>
      </View>

      {props.open && (
        <View style={styles.body} id={bodyId}>
          {props.children}
        </View>
      )}
    </View>
  );
}
