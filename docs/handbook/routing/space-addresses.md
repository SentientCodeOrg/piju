# A space's address

A space is at **`/spaces/13-marketing-site`**, and `/` is My Tasks.

> **THE NUMBER IS THE ADDRESS AND THE NAME IS DECORATION.**
> `App\Support\SpacePath::id()` reads the leading digits and throws the rest
> away, so `/spaces/13`, the current slug and every slug the space ever had all
> resolve to it — which is what keeps a link sent before a rename working, and
> why `spaces` needs no slug column that could drift from `spaces.name`. A
> STALE name is corrected with a 301 (`canonicalSpaceRedirect()`), **after**
> `findSpaceOr404()`, because a `Location` header naming a space is the one fact
> a 404 exists to withhold.
>
> ⚠️ **BUT `/spaces/13` IS SERVED, NOT BOUNCED.** It is what `$spaceRoot`
> builds — every form action and fetch on a space page — and where the legacy
> `/13` rules land, so redirecting it would put a round trip in front of a great
> deal of ordinary traffic to correct an address nobody reads. Every link a
> reader NAVIGATES by is built with `space_path()` and carries the name already.
> Making the bare number redirect turned 238 green tests red, which is a fair
> measure of how much traffic uses it.
>
> Build it with `SpacePath::for()` in PHP and `space_path()` in Blade. Never by
> hand: twelve `href="/{{ $space->id }}"`s are why the helper exists.

> ⚠️ **IT USED TO BE `/13`, AT THE ROOT, AND THAT COST MORE THAN IT LOOKED.**
> The root was a shared namespace, so every literal top-level path had to be
> registered ABOVE the space rule or be swallowed by it — fifteen ⚠️ comments in
> `routes/app.php` existed only to say so, an ordering contract enforced by
> prose rather than by the router, where adding `/trash/bulk` in the wrong place
> silently made it a space id. The space moved under `/spaces`, where the list
> (`GET /spaces`) and seventeen of its own endpoints — update, archive, icon,
> items — already were. **Not `/space/`**: one noun with two prefixes a
> character apart is worse than either.
>
> The old paths are registered LAST and redirect — **301 for a read, 308 for a
> write**, because a browser turns a 301 on a POST into a GET and drops the
> body, and a page cached by the previous service worker still posts to them.
> Registered last, they shadow nothing, so the ordering constraint is gone
> rather than merely satisfied.

> ⚠️ **`whereNumber('space')` IS WRONG ON A SPACE ROUTE** — use
> `where('space', SpacePath::PATTERN)`. Both spellings have to match the same
> rule: a page reached at its canonical path builds its own form actions from
> that path, so a numeric-only write route is a 404 on every save from a slugged
> page. And because the pattern demands leading digits, a literal segment under
> `/spaces` can no longer be shadowed by a space id at all.

> ⚠️ **AND PHP WILL NOT COERCE THE SEGMENT FOR YOU.** `f("13-marketing-site")`
> against an `int` parameter is a **TypeError**, not a coercion, so every
> handler would have had to take a string. `Route::bind('space', …)` in
> `TasksServiceProvider` turns the segment into an id before the controller is
> entered and every `int $space` signature stands. It returns a scalar and
> reads no database — this is **not** route-model binding, which these routes
> refuse on purpose.
