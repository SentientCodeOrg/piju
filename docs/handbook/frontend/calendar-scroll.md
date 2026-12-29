# The scrolling calendar: pages, not visits

`/mine`'s calendar scrolls through a **page store** (`resources/js/web/app/mine/calendarPages.ts`) —
one page per window (a month, a year, a week, a days span). Why each rule exists:
[2026-09-26-calendar-scroll-and-arrange](../../2026-09-26-calendar-scroll-and-arrange.md).

- **Fetch, not `router.visit`.** A neighbour page is a `fetch` with Inertia's partial headers for `MineWire::calendarPageOnly()`'s keys. A sync visit cancels the reader's own; an async one is the stale-merge trap. Accept a response only if it is not `redirected`, carries `X-Inertia` and its `component` is `App/Mine`; anything else stops extending. One request in flight, 300 ms apart, at most 7 pages.
- **Chrome follows the visible page.** Nav row, Today, mode hrefs, keys and the truncated note read the visible store page's `calendarChrome`, never `page.props`. The URL follows at page granularity through `router.replace`, so `redraw()`'s `location.href` always names a stored page.
- **Stale, not refetched.** `redraw()` replaces the visible page only; every other page is marked stale and refetches when scrolled near. A write costs one request, as before.
- **Merge ownership.** `mergeCalendarPages()` gives a date or week row to the page whose window owns it (month: the month holding the week's first day); a padding day whose owner is not mounted comes from whichever page has it. An override is cleared only once no stale page holds its item or target day.
- **A seed is new only when its `calendar` object changes** — Inertia's `replace` re-renders with the same data.
- **Anchor on a day row.** Prepends hold `[data-mine-cal-day]` / `[data-mine-year-day]` at the same screen y; the viewport top is below the sticky banner and nav row. Day/days hold the first open hour when a fold or the all-day band grows.
- **Head and band live outside the body strip** in day/days, mirrored both ways on `scrollLeft`; one ruler is pinned.
- **`flipStrip` runs in both drag loops** (the chip engine and `spanDrag`/`agendaDrag`), with `groundX()` re-aiming after a flip.
- **Frozen while dragging.** Under `body.tasks-dragging` or `[data-mine-cal-span-dragging]` the store loads, evicts, refetches and replaces nothing; results apply on drop.
- **The Arrange panel sits inside the drag scope**, so chips drop both ways between it and the grid.
