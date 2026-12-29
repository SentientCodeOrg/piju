/**
 * The plan head's own hrefs — `/plan` carries no path segments
 * (`routes/app.php:466-468`, `Route::get('/plan', …)->name('app.plan')`), so
 * every day-nav link is `route('app.plan', ['day' => …] + $lensQuery)`
 * (`plan.blade.php:223,272`) or, for "Today", `route('app.plan', $lensQuery)`
 * with no `day` at all (`:278`) — a plain query string this file rebuilds
 * without Laravel's `route()` helper, which Tier B has no access to either.
 *
 * ⚠️ `lensQuery` IS THE CONTROLLER'S OWN {@see
 * \App\Http\Controllers\Concerns\NarrowsToWorkspace::workspaceLens()}
 * return, `{}` when nothing is narrowed or `{workspace: id}` when it is —
 * carried on EVERY nav link so stepping a day never drops the reader's
 * chosen workspace, exactly as the Blade's `+ $lensQuery` does.
 */

export interface PlanLensQuery {
  workspace?: number;
}

function withLensQuery(params: URLSearchParams, lensQuery: PlanLensQuery): void {
  if (lensQuery.workspace !== undefined) {
    params.set('workspace', String(lensQuery.workspace));
  }
}

/** `route('app.plan', ['day' => $day] + $lensQuery)` — the prev/next arrows and the jump form's target. */
export function planDayHref(day: string, lensQuery: PlanLensQuery): string {
  const params = new URLSearchParams();

  params.set('day', day);
  withLensQuery(params, lensQuery);

  return '/plan?' + params.toString();
}

/** `route('app.plan', $lensQuery)` with no `day` — "Today" (`plan.blade.php:278`). */
export function planTodayHref(lensQuery: PlanLensQuery): string {
  const params = new URLSearchParams();

  withLensQuery(params, lensQuery);

  const query = params.toString();

  return query === '' ? '/plan' : '/plan?' + query;
}

/**
 * The workspace lens's own ✕ — `workspace-lens.blade.php:38-47`'s
 * `$lensClear`: every current query param except `workspace`, plus
 * `workspace=all` (never a bare omission — `all` is what
 * `NarrowsToWorkspace::workspaceLens()` reads back as "not narrowed", and
 * omitting the key outright would only be safe if nothing else remembers a
 * choice). `/plan` carries no `ViewState::RESET` half of that partial: that
 * addition is gated on `request()->route()?->getName() === 'app.mine'`
 * (`:36`), which `/plan` never is — this page's own middleware does not
 * remember a lens across visits the way `/mine` does.
 *
 * ⚠️ READS `window.location.search` — THE URL'S OWN PARAMS, NOT A REBUILT
 * `day=`. Fix batch C's own finding C6: this used to `params.set('day',
 * shownDay)` unconditionally, which (1) invented a `day=` param on a bare
 * `/plan` visit (today, no `day` in the address at all) where Blade's own
 * `request()->query()` has none to carry forward, and (2) dropped any OTHER
 * param the URL might carry, which `request()->query()` never does. This
 * reads the CURRENT address (Inertia keeps it in sync via `pushState`, and
 * this only ever runs from a click handler, never render, so `window` is
 * always available) and edits only `workspace` — the same "everything else,
 * untouched" contract `$lensQueryLeft` keeps.
 */
export function planLensClearHref(): string {
  const params = new URLSearchParams(window.location.search);

  params.delete('workspace');
  params.set('workspace', 'all');

  return '/plan?' + params.toString();
}
