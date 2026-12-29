/**
 * The front page's pane, and everything that has to touch its DOM.
 *
 * One element, one owner: the shell and pane wrappers React renders itself
 * and the single capture-phase click listener that four of this page's
 * gestures need. `HomeView` (Tier A) is its
 * child and knows none of it.
 *
 * ⚠️ THE PANE'S HORIZONTAL PADDING IS ZEROED HERE AND `HomeView` DRAWS ITS
 * OWN. In Blade, `.tasks-pane.tasks-pane--stack.tasks-home` was ONE element:
 * `body.app .tasks-pane`'s `padding: 0 var(--app-pane-pad) var(--app-pane-pad)`
 * beat `.tasks-home`'s own 2px, so the content box was `clientWidth - 40` and
 * that is what the container query resolved against (§8.1 of the props
 * contract). In React the two are separate elements — the pane has to stay,
 * because `body.app .tasks-pane` is the page's ONE scroll container and its
 * `position: relative` is what keeps an absolutely-positioned descendant from
 * lengthening the root's scroll (page 5 shipped a screen without a pane and it
 * took a browser pass to find) — and `HomeView`'s root already carries
 * `paddingHorizontal: 20` of its own. Left alone the gutter doubles to 40px a
 * side AND every column step lands 40px late. Zeroing the pane's horizontal
 * padding restores both: 20px of gutter, and a measured width that is the
 * shell's own less 40.
 *
 * ⚠️ AND THE PANE IS NOT GIVEN THE `tasks-home` CLASS. Deliberately: §11 of
 * the props contract turns on there being no `.tasks-home` root on an Inertia
 * Home, so that `web/viewRefresh.ts`'s `rootOf()` answers null and `refresh()`
 * is a no-op — this page's live path is `useLive`, and a page that answered to
 * both would swap its own React tree's `innerHTML` out from under it. The
 * class buys nothing here either: it carries `container-type: inline-size`,
 * which `HomeView` replaces with one `onLayout`.
 *
 * ⚠️ THE ARRANGE MODE'S `MutationObserver` IS GONE AND NOTHING REPLACES IT.
 * `home-links.js:200-207` watched `.tasks-home`'s class list because two
 * scripts had to agree about one press, and the module says at length why a
 * second `document` click handler would have raced. In React `arranging` is
 * one piece of container state passed to the cards and the pills in the same
 * render: there is no observer, no class to watch and no race. What must
 * survive is the behaviour that bought — one press flipping every grip and ✕
 * at once, the button's label and both ARIA states moving with it, the panel
 * unhiding on the same press, the ✕ entering and leaving the tab order —
 * and all of them are `HomeView`/`FoldCard`/`CustomisePanel`'s, from that one
 * prop. The click listener below is this file's.
 */

import React, { useEffect, useRef } from 'react';

import { navigates } from '../../nav';
import { openDrawer } from '../../seams';

export interface HomeArrangeProps {
  /**
   * Written on every press: whether it was an unmodified primary click.
   *
   * ⚠️ THE ROW CALLBACKS CANNOT ASK THE EVENT THEMSELVES. `@piju/ui`'s
   * `onPress` is zero-argument by design (`primitives.tsx`'s own docblock), so
   * a Tier A row that fires `onOpen(id)` has no way to tell a ⌘-click from a
   * plain one — and both of the rows this matters for keep a REAL `href` that
   * a ⌘-click must open in a new tab rather than peek in place. This ref is
   * written in the capture phase of the same click dispatch that will call
   * `onPress` a moment later, so the container's handler reads the answer for
   * the press it is handling.
   */
  plainPress: React.MutableRefObject<boolean>;
  children: React.ReactNode;
}

export function HomeArrange(props: HomeArrangeProps): React.ReactElement {
  const pane = useRef<HTMLDivElement | null>(null);

  /**
   * The one capture-phase click listener this page needs, and the five things
   * it answers.
   *
   * ⚠️ CAPTURE, NOT BUBBLE, AND NOT A REACT `onClickCapture` EITHER.
   * `PressResponder.onClick` calls `stopPropagation()` unconditionally for
   * every `Pressable` in the path (page 6 measured capture 1 / bubble 0), so
   * a bubble listener never sees a press on a row at all. React's own
   * `onClickCapture` would do — React attaches at the root and dispatches its
   * capture pass before the target's handlers — but the rule below has to run
   * for presses inside a subtree Tier A owns, and a native listener on this
   * element is the same guarantee without depending on where React happens to
   * attach its root.
   */
  useEffect(() => {
    const element = pane.current;

    if (element === null) {
      return undefined;
    }

    function onClick(event: MouseEvent): void {
      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      // ⚠️ WRITTEN FOR EVERY PRESS, BEFORE ANY BRANCH RETURNS. See
      // `plainPress`: the row callbacks read it a moment later, in the same
      // dispatch, and a press that took an early exit here is still a press
      // they have to classify.
      props.plainPress.current = !navigates(event);

      // Everything below hands a plain left press to React and leaves every
      // other gesture — ⌘-click, shift-click, alt-click, a synthesised
      // non-primary button — to the browser, because all three of the rows
      // below keep a real `href` precisely so those work.
      if (!props.plainPress.current) {
        return;
      }

      // ⚠️ A MENTION/ASSIGNED ROW PEEKS IN PLACE — `task-drawer.js:14540`'s
      // `peekedEventRow()`, which `preventDefault()`s exactly this pair
      // (`[data-event-open][href]` inside `[data-event-row][data-task-id]`)
      // before opening the panel. Under Inertia that listener is on the
      // document and never hears the press, because the row is a `Pressable`;
      // so the container opens the drawer from `onOpenEvent` and this is the
      // half that stops the anchor navigating out from under it.
      const peeked = target.closest('[data-event-open]');

      if (peeked !== null && peeked.closest('[data-event-row][data-task-id]') !== null) {
        event.preventDefault();

        return;
      }

      // ⚠️ AND A TIME BLOCK'S ROW PEEKS AT THE TASK IT PLANS TIME FOR —
      // `task-drawer.js:14557`'s `peekedBlockRow()`, which matched an
      // `a[href]` inside `[data-block-task]`, called `preventDefault()` and
      // opened the id the wrapper names. `TodayRow.tsx`'s block branch draws
      // exactly that pair, and — unlike the two arms above — the OPEN is this
      // arm's too: `@piju/ui`'s `onPress` is zero-argument, so an `onPress` on
      // that anchor could neither suppress the href nor tell a ⌘-click from a
      // plain one — round 5 wrote one on the opposite belief and the review
      // that drove the real row measured it peeking AND navigating
      // (`onOpenTask` calls = 1, `defaultPrevented` = false). Nothing between
      // here and the row needs to know; see `TodayRow.tsx`'s own branch-3
      // docblock.
      //
      // ⚠️ THE VALUE, NOT THE PRESENCE — `peekedBlockRow()`'s own rule.
      // `TodayRow` stamps `data-block-task` only where the server resolved a
      // task the reader may see, so it is never empty today; reading the id
      // first is what keeps that a fact about the server rather than an
      // assumption here, instead of handing an empty string to the panel as
      // the task to fetch.
      //
      // ⚠️ AND NO `stopPropagation()`, WHERE THE VANILLA HAD ONE. Its was
      // for the old drawer's own backdrop listener, which closed on any click
      // outside the panel; `TaskPanelHost` owns that question itself now, and
      // stopping a CAPTURE-phase event here would take the press away from
      // every document-level listener below it — `web/menu/row.ts` and
      // `web/cursor/row.ts` among them — which neither arm above does either.
      const blocked = target.closest('a[href]')?.closest('[data-block-task]') ?? null;
      const blockTask = blocked === null ? null : blocked.getAttribute('data-block-task');

      if (blockTask !== null && blockTask !== '') {
        event.preventDefault();

        openDrawer(blockTask);

        return;
      }

      // ⚠️ AND A FILE ROW OPENS THE LIGHTBOX ONLY WHERE THERE IS SOMETHING TO
      // SEE. `HomeFileRow` draws `data-file-preview` and `data-file-kind` only
      // for a previewable attachment (`HomeScreen::filesCard()`'s answer, never
      // re-derived here); everything else keeps the plain download its `href`
      // already is.
      const previewed = target.closest('[data-file-preview]');

      if (previewed !== null && previewed.closest('[data-file-row][data-file-kind]') !== null) {
        event.preventDefault();
      }
    }

    element.addEventListener('click', onClick, true);

    return () => element.removeEventListener('click', onClick, true);
  }, []);

  return (
    <div className="tasks-shell tasks-shell--page">
      {/* See this file's docblock for the zeroed horizontal padding and for
          why this element does NOT wear `tasks-home`. */}
      <div
        ref={pane}
        className="tasks-pane tasks-pane--stack"
        style={{ paddingLeft: 0, paddingRight: 0 }}
        data-testid="home-surface"
      >
        {props.children}
      </div>
    </div>
  );
}
