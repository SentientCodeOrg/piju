/**
 * `/mine`'s own page-state gatherer — turns the CURRENT page (`MineProps`)
 * into the params `mineFilterQuery()` needs to build a URL that keeps
 * everything a filter/sort/search/grouping change must not reset: the view,
 * the scope, the sort stack, the grouping, every set filter, and — where
 * `page.view === 'calendar'` — the whole calendar window.
 *
 * ⚠️ WHY THIS EXISTS AT ALL — HOISTED, THE SAME RULE `nav.ts`'s OWN TOP
 * DOCBLOCK ALREADY NAMES: "FOUR COPIES BECAME ONE." `MineSearchBox.tsx`'s own
 * `keepsParams()` was, by its own top docblock's admission, "the first of
 * what risks becoming three independent copies of one rule" once the sort,
 * group and filter pickers needed the identical thing. `FilterPicker.tsx`
 * built the second copy (its own `keeps()`) before this module existed to
 * stop it — and, worse, built it WRONG (see below). This is the shared
 * module written once, so a third and fourth site never get the chance to
 * disagree with each other, or with Blade, about what "the whole state"
 * means.
 *
 * ⚠️ `FilterPicker.tsx`'s OWN `keeps()` DROPS THE CALENDAR WINDOW, WHICH IS
 * WHY THIS MODULE PORTS `MineSearchBox.tsx`'s VERSION AND NOT ITS. `keeps()`
 * builds `view`/`scope`/`sort`/`group` only and never reads the calendar at
 * all — so pressing a filter while reading next March's calendar answers
 * with THIS month, the exact defect `my-tasks.blade.php:110-118`'s own
 * comment already records fixing once, in Blade, for the identical reason:
 * "Nothing here carried it at all: a bare URL resolves the MODE against the
 * saved preference and the DATE against today, so filtering or searching
 * while reading next March answered with this month under the same
 * heading." `MineSearchBox.tsx`'s own `keepsParams()` is the one of the two
 * that reads `page.calendar` (`calendarParams()` below), and is therefore
 * the one hoisted here, verbatim.
 *
 * ⚠️ `FilterPicker.tsx` IS NOT TOUCHED BY THIS MODULE'S ARRIVAL. This
 * batch's hard constraints forbid editing that file; adopting
 * `mineFilterKeeps()` there in place of its own narrower `keeps()` is the
 * filters batch's own move to make, on its own file.
 *
 * ⚠️ `my-tasks.blade.php:94-137`'s `$keepsWithFilters` + `$calendarKeeps`,
 * ported — not a guess at what "the whole state" means. `$keepsWithFilters`
 * is view/scope/sort/group; `$calendarKeeps` is one key per calendar mode
 * (`cal`, plus `day`, `day`+`span`, `week` or `year` — never a bare `month`
 * alone off the day/days/week/year modes). BOTH HALVES ARE THE CONTRACT, not
 * an extra a caller may drop: any toolbar control that visits `/mine` while
 * the calendar is on screen and forgets the second half reproduces the
 * defect above, silently, on every filter/sort/group/search press it makes.
 */

import type { MineFilterQueryParams } from './mineFilterQuery';
import type { MineCalendarWindow, MineFilters, MineGrouping, MineProps, MineSort } from './props';

/** `SpaceFilters::toArray()` (app/Services/SpaceFilters.php:1004-1021), minus `q` — a caller adds its own search term back (a submit) or leaves it off entirely (a "Clear" link). */
function filterParams(filters: MineFilters): MineFilterQueryParams {
  return {
    assignee: filters.assignee,
    creator: filters.creator,
    priority: filters.priority,
    kind: filters.kind,
    label: filters.label,
    done: filters.hideDone === (filters.hideDoneByDefault === true) ? undefined : filters.hideDone ? 'hide' : 'show',
    due: filters.due,
    created: filters.created,
    modified: filters.modified,
    completed: filters.completed,
    space: filters.space,
    workspace: filters.workspace,
    field: filters.field,
    fvop: filters.fieldOp,
    fv: filters.fieldValue,
  };
}

/** `TaskSort::toParam()` (app/Services/TaskSort.php:895-902), ported — the whole stack, comma-joined, `key` or `key:desc`. */
function sortParam(sort: MineSort): string {
  return sort.sorts.map((entry) => entry.key + (entry.direction === 'desc' ? ':desc' : '')).join(',');
}

/** `TaskGrouping::toParam()` (app/Services/TaskGrouping.php:382-385), ported — empty for the board's own sections. */
function groupParam(grouping: MineGrouping): string {
  return grouping.key === 'section' ? '' : grouping.key;
}

/**
 * `my-tasks.blade.php:110-136`'s `$calendarKeeps`, ported. `anchor`/
 * `gridStart` are Carbon ISO strings ("never a nested object", `props.ts`'s
 * own note on `MineCalendarWindow`), and ISO 8601 is lexicographically
 * prefixed, so a plain slice reads the same `Y-m-d`/`Y-m`/`Y` Blade's own
 * `->format()` calls do — no date library needed for this.
 */
function calendarParams(calendar: MineCalendarWindow): MineFilterQueryParams {
  switch (calendar.mode) {
    case 'day':
      return { cal: 'day', day: calendar.anchor.slice(0, 10) };
    case 'days':
      return { cal: 'days', day: calendar.anchor.slice(0, 10), span: String(calendar.span) };
    case 'week':
      return { cal: 'week', week: calendar.gridStart.slice(0, 10) };
    case 'year':
      return { cal: 'year', year: calendar.anchor.slice(0, 4) };
    default:
      return { cal: calendar.mode, month: calendar.anchor.slice(0, 7) };
  }
}

/**
 * Everything `/mine` keeps in its query string EXCEPT the search itself —
 * `$keepsWithFilters` merged with `$filters->toArray()` (minus `q`), plus
 * the calendar's window where `page.view === 'calendar'`. Feed the result to
 * `mineFilterQuery()`, adding `q` back in for a submit or leaving it off for
 * a "Clear" ✕ — `MineSearchBox.tsx` does both, and is this function's own
 * proof: it ported this shape first, verbatim, before the module existed.
 *
 * ⚠️ THE CALENDAR WINDOW IS NOT OPTIONAL — see this file's own top docblock.
 * A caller on the calendar view that skips this and hand-rolls
 * `view`/`scope`/`sort`/`group` alone reproduces the defect this module
 * exists to close.
 *
 * @param page The CURRENT page's whole props — never `window.location`, so
 *        this holds whether the load's own state was explicit or answered
 *        from storage.
 */
export function mineFilterKeeps(page: MineProps): MineFilterQueryParams {
  const params: MineFilterQueryParams = {
    // `$view === 'board' ? null : $view` — board is the bare, unnamed view.
    view: page.view === 'board' ? undefined : page.view,
    // `MyTaskQuery::queryScope()` — `null`/`'all'` both mean "say nothing".
    scope: page.scope === 'all' ? undefined : page.scope,
    sort: sortParam(page.sort),
    group: groupParam(page.grouping),
    ...filterParams(page.filters),
  };

  return page.view === 'calendar' ? { ...params, ...calendarParams(page.calendar) } : params;
}
