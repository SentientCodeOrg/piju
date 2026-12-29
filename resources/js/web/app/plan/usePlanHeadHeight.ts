/**
 * How tall `/plan`'s chrome band is, published as `--tasks-plan-head-h` —
 * `planner.js:446-490`'s `publishHeadHeight()`, which the flip deleted with
 * the rest of that module and which the flip's own commit message recorded
 * as a disclosed gap ("`--tasks-plan-head-h` is not republished").
 *
 * ⚠️ IT EXISTS BECAUSE CSS CANNOT MEASURE A SIBLING, and three rules in
 * app.css read it: `.tasks-plan-backlog`'s `top` and its `max-height`
 * (`:14384-14392`) and `.tasks-plan-clock .tasks-agenda-allday`'s `top`
 * (`:14402`). The band holds still at the top of the pane while the clock
 * scrolls; the backlog beside it holds still BELOW it, and the all-day row
 * inside the clock does too — so all three need the band's height as an
 * offset and none of them can ask for it.
 *
 * ⚠️ AND WITHOUT IT THE FALLBACK IS A GUESS THAT WAS MEASURABLY WRONG.
 * `8.5rem` is 136px; measured on the React page at 1440×900 the band is
 * 123px, so the backlog pinned 13px below the band's own bottom with a strip
 * of clock scrolling through the gap, and its cap ran 13px past the
 * scrollport. The fallback stays what it is — a page whose JavaScript never
 * ran sticks a few pixels out rather than under the band — but it is the
 * fallback, not the answer.
 *
 * ⚠️ ResizeObserver AND NOT A `resize` LISTENER, `planner.js`'s own choice
 * and its own reason: what moves this number most is the head REFLOWING — a
 * font arriving, a longer sentence, the "Today" button coming and going with
 * the day on screen, three translated figures at a different width in every
 * language — and none of that fires a window event.
 *
 * ⚠️ DESKTOP-ONLY BY CONSEQUENCE, NOT BY A WIDTH CHECK HERE. The stylesheet
 * consumes the value inside `min-width: 960px`; a breakpoint in this file
 * would be a second number to keep in step with that one.
 *
 * ⚠️ AND NOTHING IS REMOVED ON CLEANUP, WHICH IS DELIBERATE. An Inertia visit
 * runs the LEAVING page's passive cleanup after the ARRIVING page's layout
 * effects (`web/seams.ts:1273`'s own note on the same ordering), so
 * a cleanup that removed the property would wipe the value a second `/plan`
 * had already published one commit earlier and leave the new page on the
 * fallback. A stale number on `<body>` costs nothing: the only three readers
 * of it are `/plan`'s own, and the next mount overwrites it before paint.
 */

import { useLayoutEffect, type RefObject } from 'react';

/** The property the three `app.css` rules read. */
const HEAD_HEIGHT_PROPERTY = '--tasks-plan-head-h';

/**
 * ⚠️ ROUNDED TO NEAREST, ERRING INTO THE BAND — `planner.js`'s own rule, and
 * `chrome-height.js`'s before it. The band measures fractionally; rounding UP
 * leaves a hairline of clock between it and what stands under it, which reads
 * as a rendering fault, while a sub-pixel overlap is invisible.
 */
function publish(band: HTMLElement): void {
  document.body.style.setProperty(
    HEAD_HEIGHT_PROPERTY,
    `${Math.round(band.getBoundingClientRect().height)}px`
  );
}

/**
 * Publish the band's height for as long as the head is mounted.
 *
 * `useLayoutEffect` rather than `useEffect`, `AppBar.tsx`'s own call for
 * `--tasks-chrome-h`: the backlog's `top` is read on the very first paint,
 * and a value published a commit late is a column drawn once in the wrong
 * place.
 */
export function usePlanHeadHeight(band: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = band.current;

    if (element === null) return undefined;

    publish(element);

    if (typeof ResizeObserver !== 'function') {
      // Old engine: what is published above is right until the head reflows,
      // which is where a hard-coded number would have been.
      return undefined;
    }

    const observer = new ResizeObserver(() => publish(element));

    observer.observe(element);

    return () => observer.disconnect();
  }, [band]);
}
