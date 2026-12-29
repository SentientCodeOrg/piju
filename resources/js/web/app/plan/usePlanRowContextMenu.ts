/**
 * Right-click on a backlog row opens that row's menu — `web/menu/row.ts`'s
 * own `contextmenu` branch, ported to a React `/plan`.
 *
 * ⚠️ IT IS A REGRESSION AGAINST BLADE, NOT A NEW FEATURE. `web/menu/row.ts` binds
 * `contextmenu` on `document` and routes it by selector; the backlog's branch
 * asks `event.target.closest(PLAN_TARGETS)`, and `PLAN_TARGETS` is
 * `'.tasks-plan-row[data-plan-task]'` (`:258`). `PlanBacklogRow.tsx` writes the
 * ATTRIBUTE and never the CLASS, so that branch has matched nothing since the
 * flip and a right-click on a backlog row has done nothing at all. The ⋯ on the
 * same row is the other door to the same panel and is fixed separately
 * (`openPlanRowMenu`, `seams.ts`); fixing one and not the other would be half a
 * repair of one control.
 *
 * ⚠️ AND THE FIX IS NOT TO STAMP THE CLASS, which is the obvious move and the
 * wrong one. `.tasks-plan-row` is a live stylesheet hook, not a neutral
 * selector: `app.css:14113` gives it padding, a border, a background, a
 * `.is-lifted` lift, a `.is-settled` fade with its own hover/focus-within
 * overrides and a ≤640px media query, and `app.css:12684` hangs the ⋯'s hover
 * reveal off it — all of which would land on top of the row's own
 * `react-native-web` inline styles. And a second consumer would start
 * answering too: `task-drawer.js:5825` counts `.tasks-plan-row:not([hidden])`
 * per group. Tier A may not draw a class name in any case
 * (`TierAStaysPortableTest`). So the press is answered here instead, off the
 * `data-plan-task` marker the row really writes.
 *
 * ⚠️ A SENTENCE HERE USED TO SAY `web/menu/row.ts` "titles the menu from
 * `.tasks-plan-row-title`", AND IT WAS WRONG ABOUT BOTH THE FILE AND THE ACT.
 * Corrected rather than deleted, because the claim is what made that class
 * look like a settled dead end. `web/menu/row.ts` titles no menu at all; its one
 * read of the class is `planStateOf()`, which takes the title link's `href`
 * as "Open task"'s destination — and it now reads `data-plan-open` beside it,
 * so a React row answers that question without the class, which is what put
 * the two lost rows back. The only other file in the product keyed on the
 * class is `task-drawer.js:763`, whose rename table repaints a backlog row's
 * name through it; that module is not loaded on an Inertia document at all
 * (`inertia.blade.php` deliberately drops `app.partials.task-drawer`, and no
 * entry imports it), so it is not a consumer here in either direction.
 *
 * ⚠️ RIGHT-CLICK ONLY, AND LONG-PRESS IS NOT MISSING — it was never there.
 * `PLAN_TARGETS`'s own docblock (`web/menu/row.ts:593-599`) states the rule: a
 * backlog row is a drag target first ("a finger held on one is a drag being
 * paid for at 300ms rather than a menu at 500"), the ⋯ is what a finger reaches
 * the panel by, and "a mouse keeps both gestures: right-click never enters the
 * drag's button-0 path". `web/menu/row.ts`'s own long-press is gated on
 * `MENU_TARGETS` + `data-task-id`, which a backlog row deliberately never
 * carries. Adding one here would be a behaviour Blade refused on purpose.
 *
 * ⚠️ ON `document`, LIKE THE MODULE IT REPLACES, NOT ON THE BACKLOG'S OWN NODE.
 * The list re-renders per day and per tab; a listener bound to a container this
 * hook would have to find and re-find is a second thing to keep current for no
 * gain. `closest('[data-plan-task]')` is already the whole scope, and the
 * vanilla branch this ports is document-bound for the same reason. It cannot
 * collide with `web/menu/row.ts`'s own listener: that file's plan branch resolves
 * `.tasks-plan-row`, matches nothing here, and falls through without preventing
 * the default.
 */

import { useEffect } from 'react';

import { openPlanRowMenu } from '../../seams';

/**
 * Whether the press belongs to a control that owns its own menu —
 * `web/menu/row.ts:standsDownFor()`, ported rather than assumed away.
 *
 * ⚠️ IT LOOKS DEAD ON TODAY'S ROW, FOR A NARROWER REASON THAN "THE TITLE IS
 * A `Pressable`" — AND THAT NARROWER REASON IS WHAT WILL RE-BREAK THIS.
 * Vanilla stands down inside an `input`, `textarea`, `select` or `a` unless
 * that element carries `data-menu-through` and sits within the row — the
 * escape hatch existed because the Blade row's TITLE was an `<a>`, and a
 * title with no menu would have left the ⋯ as the only way in.
 * `PlanBacklogRow.tsx:286-287` draws the title as `<Pressable role="link">`,
 * which is NOT the same thing as not being a link: `closest('input,
 * textarea, select, a')` still runs against whatever DOM node that Pressable
 * actually renders, and it escapes match only because react-native-web's
 * `propsToAccessibilityComponent.js` has no `link` entry in its
 * `roleComponents` map — `role="link"` resolves to `undefined` there and the
 * Pressable falls back to a plain `<div>`. That is an accident of
 * react-native-web's OWN role table, not a property of "using `Pressable`",
 * and it holds only as long as nothing renders that title as a real anchor.
 *
 * THE ROW-STAMP HALF OF THAT WARNING HAS SINCE HAPPENED, AND IT DELIBERATELY
 * DREW NO ANCHOR. "Open task" and "Open in focus" are back:
 * `PlanBacklogRow.tsx` stamps `data-plan-open`/`data-plan-focus` — two
 * server-built URLs off `PlannerController::show()` — and `web/menu/row.ts`'s
 * `planStateOf()` reads them, which restores both menu rows without touching
 * the title's markup, so nothing below changed. The ANCHOR half is still
 * open (fix batch C's finding C5, the one thing a marker cannot buy:
 * middle-click, cmd-click and copy-link-address), and it is still the exact
 * change this guard warns about. The moment the title becomes a real anchor
 * — or any element `propsToAccessibilityComponent` DOES map to `a` —
 * `closest('a')` matches it, and, unlike the Blade title, which carried
 * `data-menu-through`, the React row stamps no such attribute anywhere: so
 * `standsDownFor` returns `true` and a right-click on the row's NAME
 * silently stands down again, exactly as it did before this file existed.
 * WHOEVER MAKES THAT CHANGE MUST STAMP `data-menu-through` ON THE NEW
 * ANCHOR, WITHIN THE ROW, IN THE SAME COMMIT.
 *
 * Dropping the guard would still be wrong regardless of any of the above:
 * the day a row gains a rename field or a real link, a right-click inside it
 * must get that control's own menu, not this one.
 */
function standsDownFor(target: Element, within: Element): boolean {
  const passive = target.closest('input, textarea, select, a');

  if (passive === null) {
    return false;
  }

  return !(passive.hasAttribute('data-menu-through') && within.contains(passive));
}

/**
 * Bind the backlog's right-click for as long as the screen is mounted.
 *
 * Takes nothing: the row states its own identity, and `openPlanRowMenu` reads
 * the rest off the element exactly as `openPlanMenu(planRow, {x, y})` does for
 * a Blade one.
 */
export function usePlanRowContextMenu(): void {
  useEffect(() => {
    function onContextMenu(event: MouseEvent): void {
      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      const row = target.closest('[data-plan-task]');

      if (row === null || standsDownFor(target, row)) {
        return;
      }

      event.preventDefault();
      openPlanRowMenu(row, { x: event.clientX, y: event.clientY });
    }

    document.addEventListener('contextmenu', onContextMenu);

    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, []);
}
