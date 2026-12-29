/**
 * The board's view switch — `app.partials.view-switch` (176 lines, five
 * pages), reproduced class for class so the existing `.tasks-segmented`
 * rules style it.
 * Tier B, not Tier A: a `<Link>` has no React Native counterpart, and the
 * whole point of this control from page 2 onward is that a tab is either a
 * real navigation or an Inertia visit, decided per tab by `item.inertia` — see
 * `ActivityView.tsx`'s own docblock for why the masthead pieces live outside
 * it, and `dev-docs/2026-09-06-pijuapp-work-surfaces.md` §3.4 for why this
 * file, not `ui/app/`, is where a later page sharing it (Files, Notes, My
 * tasks) will import it from.
 *
 * ⚠️ `item.inertia` DECIDES THE LINK, NEVER `Chrome::isReact()` OR A PATH
 * CHECK — this component does neither, on purpose, and takes nothing but
 * `tabs` to make sure of it. See the props contract's own note on
 * `ActivityTab.inertia` and work-surfaces §3.7: `isReact()` matches by URL
 * PREFIX and drops the query string, so it cannot tell `?view=board` from
 * `?view=activity` on the very same `/spaces/{id}` path — the day `/spaces`
 * itself joins `Chrome::REACT`, every tab on every board would answer `true`
 * in one line nobody touched here. `App\Services\ActivityScreen::tabs()`
 * builds the flag from `SpaceTabs::REACT_VIEWS` instead, and this component
 * only reads it.
 *
 * ⚠️ ONE SHAPE AT EVERY WIDTH, WEB AND DESKTOP — the tab strip. The phone's
 * "View ▾" dropdown twin is gone (owner, 2026-09-29): the toolbar's right
 * cluster wraps to a line of its own instead, and below 640px the tabs drop
 * their words to icons (`shared/mine.css`, `.tasks-segmented-label`, clipped
 * not hidden, with the word kept as each tab's `title`).
 *
 * ⚠️ THE CALENDAR TAB IS ALWAYS A DROPDOWN. On the calendar its host portals
 * `CalendarModeMenu` into `[data-mine-calendar-tab-slot]`; on every other
 * view the tab keeps its link and `item.modes` (`SpaceTabStrip::for()`, the
 * tab's href plus `cal=`) adds a caret that opens the same mode list. There
 * the tab reads the reader's last-used mode, and a pick is remembered below.
 *
 * ⚠️ `data-view-switch` STAYS on the strip: `DesktopFiles.tsx` delegates its
 * tab clicks from it.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import { ViewSwitchTabs, type ViewSwitchProps } from './ViewSwitchTabs';
import { post } from '../write';

export type { ViewSwitchProps };

/**
 * The body is {@link ViewSwitchTabs}; this hands it Inertia's `<Link>`, and
 * remembers a Calendar-dropdown pick (mode only, keepalive) so the tab reads
 * it next time. A bare `?cal=` visit — a shared link — writes nothing.
 */
export function ViewSwitch(props: ViewSwitchProps): React.ReactElement {
  return <ViewSwitchTabs {...props} link={Link}
    onCalendarMode={(mode) => { void post('/preferences/calendar', { mode }, undefined, true); }} />;
}
