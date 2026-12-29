/**
 * The viewport-anchored wrappers around `Flash` — the fixed positioning, the
 * phone-width geometry, the layer. `ConfirmDialogHost.tsx` is this file's
 * template for the split: the box's own look is Tier A (`ui/app/Flash.tsx`),
 * everything `@piju/ui` refuses to draw (`position: 'fixed'` — see that
 * file's own top docblock) is a raw `<div>` here.
 *
 * ⚠️ ONE HOST, MOUNTED ONCE, LIKE EVERY OTHER ONE ON `Shell.tsx`'s LIST — see
 * `ConfirmDialogHost.tsx`'s own docblock for the shape of defect a second
 * mount causes. Nothing here answers to being open or shut the way a dialog
 * does — it draws whatever `flashStore.ts` currently holds and nothing more —
 * so the risk a second instance would carry is a duplicate stack rather than
 * a duplicate backdrop, but the rule is the same rule: `Shell.tsx` owns
 * saying there is exactly one.
 *
 * ⚠️ ONE WRAPPER PER POSITION THAT HAS RECORDS — NOT ONE WRAPPER, AND NOT
 * THREE ALWAYS-PRESENT ONES. This is UIkit's own shape, read off its source
 * rather than guessed at: its notification's `created()` builds the container
 * class from the position (`` `${clsContainer}-${pos}` ``), looks for an
 * existing `.uk-notification-<pos>[data-uk-notification-container]`, and
 * creates one ONLY when that lookup finds nothing — so a corner nobody has
 * raised a toast in has no container in the document at all. A wrapper here is
 * `position: fixed` with `pointerEvents: 'none'`, so three of them standing
 * empty would be three invisible boxes over the page for the entire life of
 * every screen — harmless in theory and exactly the kind of thing that turns
 * out not to be. `POSITIONS` below fixes the DRAW ORDER so that a wrapper
 * never changes its place in the tree when a neighbouring corner appears or
 * empties; which of the three are drawn at all is whatever the store holds.
 *
 * ⚠️ GEOMETRY, READ OFF UIKIT'S OWN RULES
 * (`public/assets/css/uikit.min.css`), NOT GUESSED, AND WITH THE ONE
 * CORRECTION BELOW:
 *
 *   .uk-notification{position:fixed;top:10px;left:10px;z-index:1040;box-sizing:border-box;width:350px}
 *   .uk-notification-bottom-right,.uk-notification-top-right{left:auto;right:10px}
 *   .uk-notification-bottom-center,.uk-notification-top-center{left:50%;margin-left:-175px}
 *   .uk-notification-bottom-center,.uk-notification-bottom-left,.uk-notification-bottom-right{top:auto;bottom:10px}
 *   @media (max-width:639px){.uk-notification{left:10px;right:10px;width:auto;margin:0}}
 *
 * Cascaded out, the three corners this product writes are:
 *   `bottom-center` — `left: 50%`, `margin-left: -175px`, `width: 350px`, `bottom: 10px`.
 *   `bottom-right`  — `right: 10px`, `width: 350px`, `bottom: 10px` (no `left`, no margin).
 *   `top-center`    — `left: 50%`, `margin-left: -175px`, `width: 350px`, `top: 10px`.
 * `bottom-center` is the one the port already drew and measured against the
 * running app (`flash-ref/SPEC.md`), and the CSS agrees with that measurement
 * to the pixel — which is the check that says the other two may be read off
 * the same rules rather than measured again.
 *
 * ⚠️ AND THE PHONE RULE COLLAPSES ALL THREE HORIZONTALLY WHILE LEAVING THE
 * VERTICAL ALONE, which is a cascade fact, not a simplification made here.
 * The media query sets `left`/`right`/`width`/`margin` on `.uk-notification`
 * itself and says nothing about `top` or `bottom`; it is later in the file
 * than the modifier rules and carries equal specificity, so it wins the four
 * properties it names and loses the two it does not. A phone therefore draws
 * every corner full-width less a 10px gutter — and a `top-center` toast is
 * still at `top: 10px`, a `bottom-*` one still at `bottom: 10px`.
 * (Measured at 390px: `left: 10px`, `right: 10px`, no margin, no fixed width.)
 * `useBreakpoint()` (`@piju/ui`) rather than the measured 390px itself: this
 * product already has one phone/desktop line (`BREAKPOINTS.regular`, 768 —
 * `packages/ui/platform.ts`'s own words, "the widths the product already
 * thinks in"), and 390 was the device under test, not a second threshold this
 * component is asserting. `useBreakpoint() === 'compact'` is that same line.
 *
 * ⚠️ LAYER 1250, NOT THE VANILLA'S 1040 — the authorised correction, and
 * `ConfirmDialogHost.tsx`'s own reasoning reused rather than re-derived: at
 * 1040 a flash sits BELOW `.piju-plan-ai-backdrop` (1050,
 * `app-plan-with-ai.css:35`) and below the React confirm dialog itself
 * (1250, that file's own `LAYER`). A flash raised while either is open — a
 * refusal inside the AI planner, a flash a screen raises while a confirm is
 * still open above it — must still be readable, so this sits at the SAME
 * ceiling the confirm dialog clears rather than inventing a third number.
 * Nothing in this product raises a flash from inside a TinyMCE dialog, so
 * that band (10099–10101) is not this file's to clear either — see
 * `ConfirmDialogHost.tsx`'s own note on why stopping there is deliberate.
 */

import { t } from '../t';
import React, { useSyncExternalStore } from 'react';
import { useBreakpoint } from '@piju/ui';

import { Flash, type FlashItem } from '@piju/ui/components/app/Flash';

import { dismissFlash, readFlashes, subscribeFlash, type FlashPosition } from './flashStore';

/** See this file's own top docblock. Matches `ConfirmDialogHost.tsx`'s own `LAYER`. */
const LAYER = 1250;

const TEST_ID = 'piju-flash';

/**
 * The draw order for the wrappers, fixed — NOT the order corners happened to
 * be asked for in. All three sit at the same `LAYER`, so among wrappers that
 * overlap it is tree order that decides which paints on top; deriving that
 * order from the store would make it depend on which corner a reader happened
 * to trigger first. Fixing it here also means React reconciles a wrapper
 * against itself when a neighbouring corner appears or empties, rather than
 * re-keying a live toast onto a different `<div>` mid-life.
 *
 * ⚠️ THIS IS THE ORDER OF THE WRAPPERS, NEVER OF THE TOASTS INSIDE ONE. Order
 * within a stack is `flashStore.ts`'s array order — oldest first, call order,
 * never re-sorted — which is measured behaviour `ui/app/Flash.tsx` documents
 * and `filter` below preserves by construction.
 */
const POSITIONS: readonly FlashPosition[] = ['bottom-center', 'bottom-right', 'top-center'];

/**
 * UIkit's own cascade for one corner, resolved — see this file's top docblock
 * for the rules themselves and for why the phone branch touches the
 * horizontal axis only.
 */
function anchorFor(position: FlashPosition, phone: boolean): React.CSSProperties {
  // `.uk-notification` is `top: 10px` by default and the `bottom-*` rule
  // flips it to `top: auto; bottom: 10px`. Naming exactly one of the two here
  // is the same thing said without an `auto` to carry.
  const vertical: React.CSSProperties = position === 'top-center' ? { top: 10 } : { bottom: 10 };

  if (phone) return { ...vertical, left: 10, right: 10 };

  // `bottom-right` is `left: auto; right: 10px` — again, said by naming
  // `right` and leaving `left` unwritten rather than by setting it `auto`.
  return position === 'bottom-right'
    ? { ...vertical, right: 10, width: 350 }
    : { ...vertical, left: '50%', marginLeft: -175, width: 350 };
}

/**
 * Go where a toast's link points — the one thing in this pair Tier A cannot
 * do, which is why `ui/app/Flash.tsx` takes a callback and this file keeps the
 * `href`.
 *
 * ⚠️ A WHOLE DOCUMENT, NOT `router.visit`, AND THAT IS THE VANILLA'S OWN
 * ANSWER RATHER THAN A SHORTCUT. The link this exists for is
 * `web/menu/row.ts`'s `madeSaid()`, whose destination is `/items/{id}/open` — a
 * server redirect onto whichever screen that task lives on, which is a Blade
 * page as often as an Inertia one. That menu already navigates there itself
 * with `window.location.href = linkTo(id)` for its own "Open" rows, and the
 * toast's `<a href>` was a plain anchor. An Inertia visit to a non-Inertia
 * 200 does not fall back to a full load; it opens the error dialog.
 *
 * ⚠️ AND THE PATH IS ALREADY VALIDATED. `chrome/flashStore.ts`'s
 * `normalizeLink` refuses anything that is not a same-origin absolute path
 * before a record can carry one, so there is nothing left for this line to
 * check and nothing it could usefully do if there were. Read that function's
 * docblock before giving this one a second caller.
 */
function go(href: string): void {
  window.location.assign(href);
}

export function FlashHost(): React.ReactElement | null {
  const flashes = useSyncExternalStore(subscribeFlash, readFlashes, readFlashes);
  const breakpoint = useBreakpoint();
  const phone = breakpoint === 'compact';

  if (flashes.length === 0) return null;

  return (
    <>
      {POSITIONS.map((position) => {
        const stack = flashes.filter((flash) => flash.position === position);

        // ⚠️ THE STORE'S `{ href, label }` BECOMES TIER A's `{ label,
        // onPress }` HERE, and nowhere else. A record whose link the store
        // refused simply has none, so this maps what is there rather than
        // testing anything: the decision about which paths are drawable was
        // taken in `normalizeLink`, on the way in.
        //
        // ⚠️ WRITTEN OUT FIELD BY FIELD RATHER THAN SPREAD. `FlashRecord` and
        // `FlashItem` agree on everything except the link, so a spread reads
        // shorter — and it also carries `position`, which is this file's
        // business and not the box's, into a type that does not declare it.
        // Naming the four is what makes the one difference the only thing a
        // reader has to look at.
        const items: FlashItem[] = stack.map((flash) => {
          // A `const`, so its `undefined` narrowing survives into the closure
          // below — a destructured parameter's would not.
          const link = flash.link;

          return {
            id: flash.id,
            message: flash.message,
            status: flash.status,
            action: flash.action,
            link: link === undefined ? undefined : { label: link.label, onPress: () => go(link.href) },
          };
        });

        // Nothing in this corner right now, so no wrapper for it at all —
        // see this file's own docblock on why three standing empty is not
        // the cheaper thing it looks like.
        if (stack.length === 0) return null;

        return (
          <div
            key={position}
            data-testid={`${TEST_ID}-wrapper-${position}`}
            style={{
              boxSizing: 'border-box',
              position: 'fixed',
              zIndex: LAYER,
              pointerEvents: 'none',
              ...anchorFor(position, phone),
            }}
          >
            {/*
             * ⚠️ `pointerEvents: 'none'` ON THE WRAPPER, `'auto'` ON THE STACK.
             * The wrapper's own box can be taller than its drawn content once
             * `flexbox` has sized it (it never is here, since the wrapper hugs the
             * stack exactly) — kept anyway as the same defensive pattern a
             * viewport-fixed wrapper with no visible chrome of its own should carry,
             * so an empty margin around the toasts never intercepts a click meant
             * for the page underneath. The stack itself re-enables pointer events,
             * since the boxes ARE the click target (point 1).
             */}
            <div style={{ pointerEvents: 'auto' }}>
              {/*
               * ⚠️ THE `testID` CARRIES THE CORNER. `Flash` puts its own
               * `testID` on the stack `View` and `${testID}-${id}` on each
               * box, so three stacks sharing one prefix would put the same
               * `data-testid` on three elements and make `getByTestId` throw
               * on whichever test drew two corners at once. Boxes read
               * `piju-flash-bottom-right-7` now — the corner a toast landed
               * in is a thing a test should have to name anyway.
               */}
              <Flash flashes={items} onDismiss={dismissFlash} closeLabel={t('flash_dismiss')} testID={`${TEST_ID}-${position}`} />
            </div>
          </div>
        );
      })}
    </>
  );
}
