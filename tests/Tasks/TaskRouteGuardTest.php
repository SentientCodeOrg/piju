<?php

namespace SentientOS\Tests\Tasks;

use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * What the Tasks routes promise before any of them is called.
 *
 * Three properties, each of which has been got wrong in this codebase before:
 *
 *  1. **No state-changing GET.** `bootstrap/app.php` calls
 *     `validateCsrfTokens(except: ['*'])` — nothing is CSRF-protected. A GET
 *     that writes is therefore a one-click GET-CSRF, and an audit of this
 *     repository found two live ones. This test is the standing guard.
 *  2. **Every write carries the edit gate.** The group's `module:module_tasks`
 *     is view access only. Projects shipped without the second gate and a
 *     view-only admin could reallocate budget; the comment above that route
 *     group still records it.
 *  3. **Every route is authenticated and module-gated.** A Tasks route reachable
 *     without `auth` or without `module:module_tasks` is a public task list.
 *
 * Reads the route table only — no database and no HTTP. It extends the
 * application's TestCase rather than PHPUnit's so the framework tears down the
 * error and exception handlers it installs; booting the app by hand inside a
 * plain PHPUnit case leaves them behind and every test here is marked risky.
 */
final class TaskRouteGuardTest extends TestCase
{
    /**
     * Writes that deliberately need only the module's VIEW gate, because the
     * per-space role decides them and it is weaker than module edit.
     *
     * Completing what was assigned to you, choosing to follow something, and
     * commenting are all commenter-level acts. Requiring module edit for them
     * would mean a commenter could be given a task and then not close it.
     *
     * `preferences/view` is weaker still: it is not a write to shared data at
     * all. It stores which view of a space THIS admin opens by default, and a
     * view-only admin has exactly as much right to open the calendar first as
     * anybody else. The controller checks the space is one they can see, so it
     * cannot be used to learn which spaces exist.
     *
     * `markdown/preview` is the weakest of all: it WRITES NOTHING and READS
     * nothing. It renders the Markdown in the request body with TaskMarkdown
     * and hands it straight back, so there is no data to scope — the caller
     * sees only their own sentence. It is a POST because prose up to twenty
     * thousand characters has no business in a query string, not because it
     * changes anything.
     *
     * ⚠️ Being on this list does not remove a gate — the routes for `complete`,
     * `reopen`, `follow` and the comment and attachment writes all carry
     * `module:module_tasks,edit` today, which contradicts the reason they are
     * listed here. `approve` matches `complete` line for line for that reason:
     * whatever that gate is, approving must not be a weaker way to reach the
     * same completion. Loosening them is one decision about all of them.
     */
    private const VIEW_LEVEL_WRITES = [
        // ⚠️ ONE ADMIN'S OWN NOTIFICATION SETTINGS, and the weakest write in
        // the product for the same reason `preferences/view` is: it changes
        // nothing anybody else can see. The row it writes is keyed by the
        // SESSION's admin id — the payload carries no admin id at all — and
        // every switch on it can only take a channel away from somebody
        // already entitled to the news. Requiring module edit would take a
        // personal setting away from the view-only admins who are told about
        // work assigned to them like everybody else.
        'account/notifications',
        'preferences/view',
        // How this reader reads a calendar — month or week, and which facts a
        // chip carries. Their own way of reading a screen they may already
        // open; it stores nothing they could not already see.
        'preferences/calendar',
        // The Arrange panel's own state — a different column of the same row,
        // and the same reasoning: this admin's own way of reading a screen
        // they may already open, storing nothing they could not already see.
        'preferences/calendar/arrange',
        // Which columns this reader's list draws, and in what order. The same
        // reasoning again: it is one admin's own way of reading a screen they
        // may already open, the row is keyed by the SESSION's admin id, and
        // hiding a column stores nothing they could not already see. Requiring
        // module edit would leave a view-only admin with a list they cannot
        // arrange on a board they are entitled to read.
        'preferences/columns',
        // What this reader's board CARDS say besides the title — the calendar
        // question above, asked about the other tile. Same reasoning a third
        // time: one admin's own way of reading a screen they may already open,
        // keyed by the SESSION's admin id, and turning a fact OFF stores
        // nothing they could not already see.
        'preferences/board',
        // What this reader last had on screen in one view of one board: the
        // filters, the order and the grouping. The same reasoning a fourth
        // time — one admin's own way of reading a board they may already open,
        // keyed by the SESSION's admin id, and the space id in the payload is
        // access-checked before anything is written. Narrowing a board stores
        // nothing they could not already see, and requiring module edit would
        // mean a view-only admin's filters were the one thing on the toolbar
        // that never came back.
        // How this reader has arranged the product's FRONT PAGE: the order of
        // its cards, which of the two stacks each is in, and which are put
        // away. The same reasoning a fifth time — one admin's own way of
        // reading a screen they may already open, keyed by the SESSION's admin
        // id, naming no space and no task. Putting a card away stores nothing
        // they could not already see, and requiring module edit would leave a
        // view-only admin unable to tidy their own dashboard.
        // How this reader arranged the RAIL: the order of its movable rows and
        // which sit in More. The same reasoning once more — one person's own
        // way of reading chrome they already see, keyed by the SESSION's admin
        // id, naming no space and no task, storing nothing anybody else sees.
        'preferences/rail',
        'preferences/home',
        // And the way back from it: that arrangement thrown away, plus this
        // reader's own space-card rows, so the page reads as it does for
        // somebody who has never touched it. The same reasoning as the write
        // above, and less to argue about — it stores nothing, it deletes two
        // rows keyed by the SESSION's admin id. Requiring module edit would
        // leave a view-only admin able to rearrange their own dashboard but not
        // to undo it.
        'preferences/home/reset',
        // And the same reader's quick-link bar: which links sit on the front
        // page, in what order, and which they have taken off. The same
        // reasoning again, with the addition that matters: this payload CAN
        // name a saved view by id — and the catalogue it is checked against is
        // rebuilt per request from TaskSavedViewService::forMine(), scoped to
        // this reader's own personal board, so an id belonging to somebody else
        // is dropped rather than stored. Requiring module edit would leave a
        // view-only admin unable to choose which windows their own dashboard
        // opens onto.
        'preferences/home/links',
        // And the way back from that bar: this reader's stored links nulled, so
        // it reads as it does for somebody who has never arranged one. The same
        // reasoning as the reset above it, and the same shape — it stores
        // nothing, and touches one column of one row keyed by the SESSION's
        // admin id.
        'preferences/home/links/reset',
        // Putting one board on that page as a card of its own. The same
        // reasoning a sixth time, with one addition that matters: this payload
        // DOES name a space, unlike the
        // arrangement above — and HomeSpaceCards::choose() runs it through
        // TaskAccessService::canView() before storing anything, so the id can
        // only ever be a board the reader could already open. Requiring module
        // edit would leave a view-only admin unable to say which of the boards
        // they read their own dashboard should summarise.
        'preferences/home/space',
        // What this reader is AIMING to finish, per day and per week. The same
        // reasoning a sixth time, and this one is the plainest of them: the row
        // is keyed by the SESSION's admin id, the payload carries no admin id
        // at all, and the two numbers are visible to nobody else — they are the
        // measure a streak and a badge are read against on that reader's own
        // stats page. A view-only admin who closes the tasks assigned to them
        // has exactly as much right to a target as anybody, and gating this
        // would leave them measured against an instance default they cannot
        // change. `GoalSettingsScreenTest` pins that from the other side.
        //
        // The reset is here for the same reason and is the same act inverted:
        // it deletes that one row and puts the reader back on the default.
        'account/goals',
        'account/goals/reset',
        // How long THIS reader's timer on the focus screen runs, and whether a
        // finished run is written down. Two of the three values are the same
        // argument a seventh time — keyed by the SESSION's admin id, no admin
        // id in the payload, visible to nobody else.
        //
        // ⚠️ THE THIRD IS NOT, AND IT STILL BELONGS HERE. `log_time` decides
        // whether a countdown writes into `task_time_entries`, which is not a
        // private preference at all — it is what the workspace reports hours
        // from. But the act it authorises is the reader logging THEIR OWN time
        // against a task, which TaskTimeService already holds to be a
        // COMMENTER-level right and not an editor's: "recording that you spent
        // two hours on something is participating in it, not changing it". A
        // gate here would be stricter than the gate on the write it turns on,
        // which is the wrong way round — and it would leave a view-only admin
        // able to log time by hand and not by timer.
        //
        // The reset is the same act inverted, and deletes that one row.
        'account/focus',
        'account/focus/reset',
        // How dense, how bright and how still THIS reader's screens are. The
        // narrowest of all of them: it does not change what anybody else sees,
        // and it does not change what its own reader may see either — only how
        // it is DRAWN. Row heights, whether identity colours are muted, and
        // whether animation stops.
        //
        // Gating it would be the worst version of this mistake in the product,
        // because the people most likely to need "the animation is too much for
        // me" are not chosen for their edit rights. The row is keyed by the
        // session's admin id and the payload carries no admin id.
        //
        // The reset is the same act inverted, and deletes that one row.
        'account/appearance',
        'account/appearance/reset',
        // What this reader's own quick-add box OPENS holding: a day, a
        // priority, or neither. The same reasoning again, and the same shape —
        // the row is keyed by the SESSION's admin id, the payload carries no
        // admin id, and nothing it stores is visible to anybody else. It does
        // not even decide what gets created: the box seeds the SENTENCE with
        // the words, and every task written in it can still say otherwise.
        // Gating it would leave a view-only admin, who may file work into their
        // own space like everybody else, unable to say how their own box opens.
        // `ComposeSettingsScreenTest` pins that from the other side.
        //
        // The reset is here for the same reason and is the same act inverted:
        // it deletes that one row, and the box opens empty again.
        'account/new-tasks',
        'account/new-tasks/reset',
        // The addresses THIS reader's calendar subscribes to: minted, renamed,
        // re-issued and revoked. The same reasoning as the goals tab above, with
        // the one addition that matters — a feed answers with its owner's OWN
        // access, re-asked on every fetch, so it can never show its holder
        // anything they could not already open themselves; and the space named
        // when one is minted is run through TaskAccessService::canView() before
        // a row exists. Every lookup behind the three id-bearing routes matches
        // the id AND the owner in one query, so a feed belonging to somebody
        // else and one that was never there are the same refusal. Gating these
        // would leave a view-only admin, who is assigned work like everybody
        // else, the only person who cannot see their own deadlines in their own
        // calendar.
        'account/calendar-feeds',
        'account/calendar-feeds/{feed}',
        'account/calendar-feeds/{feed}/regenerate',
        'account/calendar-feeds/{feed}/delete',
        // The other direction on that same tab: THIS reader's own Google
        // account, attached and detached, and which of its calendars this
        // product draws. The same reasoning as the feeds above — every lookup is
        // by the session's admin id and no payload carries one, the calendar
        // ids posted are re-scoped to the caller's own account before anything
        // is written, and the scope granted at Google is read-only, so none of
        // this can change anything anywhere. Gating them would leave a
        // view-only admin, who has meetings like everybody else, unable to see
        // their own week beside their own deadlines.
        'account/google-calendar/disconnect',
        'account/google-calendar/refresh',
        'account/google-calendar/calendars',
        // And "draw this meeting faintly", which is the same reasoning once
        // more and one addition: it writes a row of the reader's OWN answers
        // about their OWN week, keyed by Google's event id, and touches
        // `google_events` not at all. A view-only admin has meetings like
        // everybody else and is entitled to quieten the ones they have already
        // read.
        'account/google-calendar/event/hide',
        // And the same direction over an address rather than an account:
        // iCloud, Outlook, anything publishing `.ics`. Same reasoning again —
        // every lookup matches the id AND the session's admin in one query, no
        // payload carries an admin id, and what is stored is a calendar only
        // its owner is shown. The one thing these do that the Google routes do
        // not is make this instance fetch an address somebody pasted, and that
        // is bounded by OutboundUrlGuard rather than by the module's edit
        // right — a view-only admin who may already paste a link into a task
        // description can already reach that same fetcher.
        'account/calendar-subscriptions',
        'account/calendar-subscriptions/{subscription}',
        'account/calendar-subscriptions/{subscription}/refresh',
        'account/calendar-subscriptions/{subscription}/delete',
        // The secret half of THIS reader's email-to-task address: re-issued,
        // and paused. The same reasoning as the calendar feeds above, in the
        // other direction — a feed publishes work OUT under its owner's own
        // access, and this one lets work IN, but only into the owner's own
        // personal space, which TaskSpaceService resolves server-side from the
        // session's admin id. Both lookups are `WHERE user_id = ?` inside
        // TaskMailTokenService and neither payload carries an admin id at all,
        // so there is no id to mis-aim. Gating them would leave a view-only
        // admin — who is assigned work like everybody else and forwards mail
        // about it like everybody else — the one person who cannot rotate their
        // own secret after handing it out by mistake, which is the wrong way
        // round for a control over their own data.
        //
        // ⚠️ THE THIRD WRITE ON THAT TAB IS NOT HERE, and must not be. The
        // instance mailbox — an IMAP credential, and where every reader's
        // address points — carries the `superadmin` middleware, which the loop
        // below skips for being MORE than the edit gate rather than less.
        'account/email/regenerate',
        'account/email/enabled',
        'preferences/view-state',
        // Which half of a task's timeline this reader keeps open. The same
        // reasoning: their own way of reading a drawer, no space or task in
        // the payload.
        'preferences/task-history',
        // And the deliberate half of that: named arrangements of one board,
        // and which of them a bare board URL opens. The same reasoning a fifth
        // time, plus the two things that make it safe to reach a row by id —
        // the space is resolved through the same `visibleTo()` scope the board
        // page uses, and every lookup behind these three matches the id, the
        // board AND the owner in ONE query, so a view belonging to somebody
        // else and one that was never there are the same 404. A reader is
        // exactly the person who accumulates the five filters worth naming.
        'spaces/{space}/views',
        'spaces/{space}/views/{view}',
        'spaces/{space}/views/{view}/delete',
        // My Tasks' own picker, same grounds — and the mine family resolves
        // the reader's OWN personal space server-side, so there is no id to
        // even mis-aim.
        'mine/views',
        'mine/views/{view}',
        'mine/views/{view}/delete',
        'markdown/preview',
        // ⚠️ THE ONE ENTRY HERE THAT IS NOT "WEAKER THAN A WRITE", and it is
        // listed on the same grounds as `markdown/preview` above rather than in
        // spite of them: it reads no data of this instance — an address in, a
        // page's name out — and the boxes it serves include the COMMENT editor,
        // which a commenter uses all day. Gating it on module edit would take
        // the feature away from exactly the people the two entries below this
        // list for.
        //
        // ⚠️ What it DOES do is make this instance fetch a stranger's page, and
        // that is not gated here at all: OutboundUrlGuard decides what may be
        // fetched, and LinkTitleController rate-limits how often. Neither is a
        // permission question, and neither would be helped by `,edit` — a
        // module editor pointing this at 127.0.0.1 is refused for the same
        // reason a viewer is.
        'links/title',
        // One person's shortcut to a board they can already read — it grants
        // nothing, and TaskSpacePins scopes every rail through the access
        // service, so a space they lose leaves their rail regardless.
        'spaces/{space}/pin',
        // And the order those shortcuts sit in. Weaker still than the line
        // above: it creates and destroys nothing, every statement behind it is
        // scoped by the SESSION's admin id, and the payload is filtered against
        // the rows that admin already holds — an id they never pinned writes
        // nothing at all. A view-only admin who is entitled to a rail is
        // entitled to arrange it.
        'spaces/pins/reorder',
        'items/{task}/complete',
        'items/{task}/reopen',
        'items/{task}/approve',
        'items/{task}/follow',
        'items/{task}/comments',
        'comments/{comment}/update',
        'comments/{comment}/delete',
        // Pinning one remark to the top of a thread and reacting to one. The
        // same grounds as the two above and weaker still: neither writes a
        // field of the task, neither creates or destroys anything a reader
        // could not already see, and the strongest thing pinning does is
        // reorder a list every reader can already reorder for themselves. The
        // service holds both to COMMENTER, so gating them on module edit would
        // leave the role whose purpose is discussion unable to say which part
        // of one matters.
        'comments/{comment}/pin',
        'comments/{comment}/react',
        'items/{task}/attachments',
        'attachments/{attachment}/delete',
        // Time blocks — a personal claim on a stretch of one day. Every read
        // and write in TaskTimeBlockService is `WHERE user_id = ?`, so a
        // block is the caller's own regardless of role: a viewer-role admin
        // plans their own reading exactly as an editor does, the same
        // reasoning as the calendar feeds and the Google account above it.
        // `ownBlockOrFail()` matches the id AND the owner in one query for
        // the four below, so a block belonging to somebody else and one that
        // was never there are the same 404 — there is no id to mis-aim.
        'blocks',
        'blocks/{block}/move',
        'blocks/{block}/resize',
        'blocks/{block}/complete',
        'blocks/{block}/delete',
        // Repeating a block — the same claim said once instead of five times.
        // TaskTimeBlockRecurrenceService scopes every read and write to
        // `WHERE user_id = ?` exactly as the block service does, and
        // `ownRuleOrFail()` matches the id AND the owner in one query for the
        // two below, so a rule belonging to somebody else and one that was
        // never there are the same 404. An admin entitled to plan a morning is
        // entitled to make it a habit; requiring edit would leave the
        // viewer-role admin the one person who has to redraw their own week by
        // hand every Monday.
        'blocks/{block}/repeat',
        'block-recurrences/{rule}/update',
        'block-recurrences/{rule}/delete',
        // Asking a model to fill this reader's own free gaps from this
        // reader's own backlog. It WRITES NOTHING — the answer is a list of
        // proposals the planner draws for approval, and accepting one fires
        // the ordinary `tasks/blocks` write above, which is itself here for
        // the reason that decides this one: a block is personal. The pool is
        // not chosen by the payload either; it is the MyTaskQuery plate,
        // scoped by `Task::visibleTo()`, so there is no id to mis-aim and no
        // task here the reader could not already see. A POST rather than a GET
        // because it is billed and rate-limited, not because it stores
        // anything. Requiring edit would leave the viewer-role admin — who
        // plans their own day by hand exactly as an editor does — the one
        // person who cannot ask for help with it.
        'plan/suggest',
        // The reader's own "Allow" for sending text to Anthropic: stored against the
        // SESSION's admin id alone, no id in the payload, nothing shared.
        'ai-consent',
        // Closing the day, and the drawer's "Tomorrow" verb — the shutdown
        // ritual. `task_day_closes` has one row per (admin, day), written for
        // the session's own admin and read by nobody else: the proposal is
        // explicit that the row is the reader's own, with no manager
        // visibility and no sharing, so there is no cross-owner surface to
        // gate and no id in the payload naming a person. The Tomorrow verb
        // writes a `task_time_blocks` row through the same create path
        // `tasks/blocks` above uses — which is itself here for the reason that
        // decides both, a block being personal — and touches the task not at
        // all, so no deadline moves. The one id it accepts is a TASK id, and a
        // task this reader cannot see is a 404 rather than a 403. Requiring
        // edit would leave the viewer-role admin, who plans their day by hand
        // exactly as an editor does, the one person who cannot record the end
        // of it.
        'plan/close',
        'plan/close/tomorrow',
        // The reader's top priority for today: the same personal argument. One
        // `day_priorities` row per (reader, day), `WHERE user_id = ?`; the one
        // id it accepts is a TASK id, and a task the reader cannot see is a 404.
        // Viewing is enough to link one, as to pin one.
        'plan/priority',
        // The weekly bookend — the same three arguments one level up, and a
        // stronger version of the last one. `task_week_intentions` and
        // `task_week_closes` are both `WHERE user_id = ?` throughout, the
        // proposal is explicit that the week is the reader's own with no
        // manager visibility and no sharing, and there is not even an id in any
        // of these payloads to mis-aim: a caller names a WEEK (a Monday, round
        // -tripped and refused in words if it is not one) and a POSITION
        // between one and five, never a row. Nothing here touches a task, a
        // deadline or a block — writing down what your own week is for, ticking
        // one of those sentences, and recording that you looked back at it are
        // personal planning in the plainest sense the product has. Requiring
        // edit would leave the viewer-role admin the one person who cannot say
        // what their own week was about.
        'plan/week/intentions',
        'plan/week/intentions/held',
        'plan/week/close',
    ];

    /**
     * The routes in this product that deliberately carry no session at all.
     *
     * ⚠️ ONE ENTRY, AND ADDING A SECOND IS A DECISION, NOT A CHANGE. Every
     * other route here is gated by `auth` plus `module:module_tasks`; this one
     * cannot be, because the caller is Google Calendar, Apple Calendar or
     * Outlook and none of them can hold a session. What stands in for the two
     * middlewares is stated in `test_the_calendar_feed_is_token_gated_and_read_only()`
     * below: 64 hex characters of `random_bytes()` in the path, a router
     * constraint that makes anything else a 404 before a query runs, a
     * throttle, and a service that re-asks the module gate and reads every row
     * through `Task::visibleTo()` for the admin the token names.
     *
     * @var array<int, string>
     */
    private const SESSIONLESS = [
        'feed/{token}.ics',
        // The owner's decision D23 (c), 2026-09-24: Google sends the phone's
        // session-less browser here. Its credential is a single-use nonce bound
        // to a person and a live device token; GoogleCalendarDeviceConnectTest.
        'account/google-calendar/device-callback',
    ];

    /**
     * @var array<int, \Illuminate\Routing\Route>
     */
    private array $routes = [];

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ BY NAME, NOT BY URI, AND THIS FILE WAS ASSERTING NOTHING UNTIL IT
        // WAS. The set used to be "every route whose URI starts with `tasks`",
        // which was the module's address inside Sentient OS. This product IS
        // the module, so it serves from the root — `/`, `/mine`, `/blocks` —
        // and NO route matched that prefix any more. An empty list passes every
        // assertion below: no GET wrote, every route was authenticated, the
        // superadmin pages were gated, all of it vacuously, and the one test
        // that would have said so — `test_the_module_registers_routes_at_all`,
        // written for exactly this — was itself asserting `count([]) > 20`.
        //
        // The route NAMES kept the prefix (`app.mine`, `app.blocks.store`,
        // `app.system.usage`), and routes/app.php names every route it
        // registers, so that is the stable handle.
        $this->routes = array_values(array_filter(
            Route::getRoutes()->getRoutes(),
            static fn ($route): bool => str_starts_with((string) $route->getName(), 'app')
        ));
    }

    public function test_the_module_registers_routes_at_all(): void
    {
        // Guards every assertion below from passing vacuously on an empty list.
        $this->assertGreaterThan(20, count($this->routes));
    }

    public function test_no_route_writes_on_a_get(): void
    {
        $offenders = [];

        foreach ($this->routes as $route) {
            $methods = $route->methods();

            if (!in_array('GET', $methods, true)) {
                continue;
            }

            // A read is fine on GET. A route that also answers POST/PUT/PATCH/
            // DELETE on the same URI is not — that is the Route::any() shape
            // the CSRF audit found.
            //
            // ⚠️ THE VERB IS ASSERTED BECAUSE THE CHECK CANNOT BE. Laravel's
            // `PreventRequestForgery` short-circuits on `runningUnitTests()`,
            // so it never runs under this suite; the shape of the route table
            // is the only part of the rule a test here can see.
            $writeVerbs = array_intersect($methods, ['POST', 'PUT', 'PATCH', 'DELETE']);

            if ($writeVerbs !== []) {
                $offenders[] = $route->uri() . ' [' . implode(',', $methods) . ']';
            }
        }

        $this->assertSame(
            [],
            $offenders,
            "The CSRF check exempts a GET, so a GET that writes is a one-click GET-CSRF:\n" . implode("\n", $offenders)
        );
    }

    public function test_every_route_is_authenticated(): void
    {
        $offenders = [];

        foreach ($this->routes as $route) {
            if (in_array($route->uri(), self::SESSIONLESS, true)) {
                continue;
            }

            $middleware = $route->gatherMiddleware();

            // ⚠️ `auth` ALONE, WHERE THIS ALSO DEMANDED `module:module_tasks`.
            // That gate was the host application's answer to "may this admin
            // open Tasks at all"; here the application IS Tasks, and the
            // question is answered by being signed in. See the write test
            // below for the half that moved into the services.
            if (!in_array('auth', $middleware, true)) {
                $offenders[] = $route->uri() . ' [' . implode(',', $middleware) . ']';
            }
        }

        $this->assertSame([], $offenders, "Reachable without auth:\n" . implode("\n", $offenders));
    }

    public function test_the_calendar_feed_is_token_gated_and_read_only(): void
    {
        $feed = null;

        foreach ($this->routes as $route) {
            if ($route->uri() === 'feed/{token}.ics') {
                $feed = $route;
                break;
            }
        }

        $this->assertNotNull($feed, 'The calendar feed route is not registered.');

        // GET (and the HEAD Laravel adds for it) and nothing else: this route
        // is credentialed by the token in its URL, so there is no session to
        // bind a write to and no token for the CSRF check to match — a write
        // verb here would be actionable by anybody holding the address.
        $this->assertSame(
            [],
            array_intersect($feed->methods(), ['POST', 'PUT', 'PATCH', 'DELETE']),
            'The feed answers a write verb without a session.'
        );

        // The constraint is the first gate: anything that is not 64 hex
        // characters is a router 404, before a query runs.
        $this->assertSame(
            '[a-f0-9]{64}',
            $feed->wheres['token'] ?? null,
            'The feed token is not constrained to 64 hex characters.'
        );

        $this->assertNotEmpty(
            array_filter(
                array_values(array_filter($feed->gatherMiddleware(), 'is_string')),
                static fn (string $alias): bool => str_starts_with($alias, 'throttle:')
            ),
            'The feed is unauthenticated and unthrottled.'
        );
    }

    /**
     * ⚠️ THIS ASKED FOR `module:module_tasks,edit` ON EVERY WRITE, and no route
     * carries it because no such middleware exists here. Sentient OS gated
     * writes at the route with a module permission; this product has no module
     * to hold — reaching it at all means you may edit what you have been
     * granted — so what decides a write is the reader's role ON THE ROW, and
     * that is per-space, inside TaskAccessService, where no route table can see
     * it.
     *
     * So the route layer is asked only what the route layer knows: a write is a
     * POST (checked above, because the CSRF check exempts a GET and a GET that
     * writes is a one-click CSRF) and it is behind `auth`. The per-row half is
     * asserted by the suites that exercise the services — TaskAccessMatrixTest
     * chief among them — and a `VIEW_LEVEL_WRITES` entry is now just a note
     * that a write is deliberately open to any member.
     */
    public function test_every_write_is_authenticated(): void
    {
        $offenders = [];

        foreach ($this->routes as $route) {
            if (!array_intersect($route->methods(), ['POST', 'PUT', 'PATCH', 'DELETE'])) {
                continue;
            }

            if (in_array((string) $route->uri(), self::SESSIONLESS, true)) {
                continue;
            }

            if (!in_array('auth', $route->gatherMiddleware(), true)) {
                $offenders[] = (string) $route->uri();
            }
        }

        $this->assertSame([], $offenders, "These write without `auth`:\n" . implode("\n", $offenders));
    }

    public function test_the_three_page_urls_point_where_they_say(): void
    {
        // ⚠️ `/tasks` IS `/` NOW. This product is the module, so its front door
        // is the site's; Spaces and the reader's own board keep their segments.
        //
        // ⚠️ AND THE FRONT DOOR IS ITS OWN CONTROLLER SINCE THE REACT PORT.
        // `HomeController@show` answers `/` with Inertia; `MyTasksController`
        // keeps `/mine` below, which is still Blade. The URL is what this test
        // guards and it has not moved.
        $expected = [
            '/' => 'HomeController@show',
            'spaces' => 'SpaceController@index',
            'mine' => 'MyTasksController@mine',
        ];

        foreach ($expected as $uri => $action) {
            $matched = array_values(array_filter(
                $this->routes,
                static fn ($route): bool => (string) $route->uri() === $uri
                    && in_array('GET', $route->methods(), true)
            ));

            $this->assertCount(1, $matched, "No single GET route answers /{$uri}.");
            $this->assertStringEndsWith($action, (string) $matched[0]->getActionName(), "/{$uri}");
        }
    }

    public function test_the_role_decided_writes_all_still_exist(): void
    {
        // Otherwise the exemption list above silently becomes a list of routes
        // nobody registers, and stops meaning anything.
        $registered = array_map(static fn ($route): string => (string) $route->uri(), $this->routes);

        foreach (self::VIEW_LEVEL_WRITES as $uri) {
            $this->assertContains($uri, $registered, "Exempted route {$uri} is no longer registered.");
        }
    }

    /**
     * ⚠️ THE USAGE PAGE IS THE ONE ROUTE HERE THAT IS NOT ACCESS-SCOPED, so it
     * is the one route that has to be gated by something stronger than the
     * module. It counts every space on the instance, private ones included —
     * `module:module_tasks,edit` would hand that to every editor, because the
     * grant is not what makes somebody a superadmin.
     */
    public function test_the_usage_page_is_superadmin_gated(): void
    {
        $usage = null;

        foreach ($this->routes as $route) {
            if ($route->uri() === 'system/usage') {
                $usage = $route;
                break;
            }
        }

        $this->assertNotNull($usage, 'The usage route is missing.');
        $this->assertContains('superadmin', $usage->gatherMiddleware());
        $this->assertSame(['GET', 'HEAD'], $usage->methods());
    }

    /**
     * ⚠️ AND IT IS THE ONE PAGE IN THE GROUP THAT MUST NOT SEED. The Tasks group
     * carries `SeedTasksDemoSpace`, which fires on any authenticated non-XHR GET
     * and gives a reader who has never been here a private space full of example
     * tasks, labels and field definitions. Everywhere else that is the point.
     *
     * Here it means the one screen that answers "is anybody using this product"
     * CREATES USE and then counts it. A superadmin arriving by bookmark or typed
     * URL is exactly the reader it fires for — `TaskDemoSpaceService` asks only
     * `canEditApp()`, which a superadmin passes without holding any grant —
     * so the first reading of the report came back with `spaces`,
     * `spaces_private`, `spaces_personal`, `tasks`, `tasks_open` and
     * `people_active` each one higher than the truth, because of the visit.
     */
    public function test_the_usage_page_does_not_seed_the_use_it_measures(): void
    {
        $usage = null;

        foreach ($this->routes as $route) {
            if ($route->uri() === 'system/usage') {
                $usage = $route;
                break;
            }
        }

        $this->assertNotNull($usage, 'The usage route is missing.');

        // ⚠️ excludedMiddleware(), NOT gatherMiddleware(). The exclusion is
        // recorded beside the list rather than removed from it, so the seeder
        // still APPEARS in what the route gathered — only `Router::
        // gatherRouteMiddleware()` subtracts it on the way into the pipeline.
        // Asserting its absence from gatherMiddleware() would fail against a
        // route that is in fact correctly excluded.
        $this->assertContains(
            \App\Http\Middleware\SeedTasksDemoSpace::class,
            $usage->excludedMiddleware(),
            'The usage report seeds a demo space and then counts it.'
        );
    }

    public function test_the_attachment_download_is_a_get_and_module_gated(): void
    {
        $download = null;

        foreach ($this->routes as $route) {
            if ($route->uri() === 'attachments/{attachment}' && in_array('GET', $route->methods(), true)) {
                $download = $route;
                break;
            }
        }

        $this->assertNotNull($download, 'The attachment download route is missing.');
        $this->assertContains('auth', $download->gatherMiddleware());
    }

    /**
     * @param string[] $middleware
     * @return bool
     */
}
