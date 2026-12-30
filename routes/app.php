<?php

/**
 * Tasks routes.
 *
 * Lifted whole out of Sentient OS's 474 KB `routes/web.php`, where they were
 * 612 lines inside one file holding every module's routes.
 *
 * ⚠️ THE `module:` GATES ARE GONE, and their absence is deliberate rather than
 * an oversight in the lift. Sentient OS gated this block twice — `module_tasks`
 * for view and `module_tasks,edit` on every write — because the module was one
 * of twenty and an instance might not have bought it. Here the whole
 * application IS the module, so a gate on "may this person reach Tasks" is a
 * gate on reaching the product, which `auth` already answers.
 *
 * What the gates never decided was which SPACE a person may read: that was
 * always per-row, inside the controllers, via TaskAccessService — and it still
 * is. Nothing about access moved.
 */

use App\Support\SpacePath;
use Illuminate\Support\Facades\Route;

use App\Http\Controllers\ConfirmEmailDialogController;
use App\Http\Controllers\WorkspaceDangerController;
use App\Http\Controllers\WorkspacePaymentsController;
use App\Http\Controllers\ExportController;
use App\Http\Controllers\GuideController;
use App\Http\Controllers\WorkspaceNonprofitController;
use App\Http\Controllers\SystemAuditController;
use App\Http\Controllers\SystemBugReportsController;
use App\Http\Controllers\SystemAppsController;
use App\Http\Controllers\SystemJobsController;
use App\Http\Controllers\SystemNonprofitsController;
use App\Http\Controllers\SystemOverviewController;
use App\Http\Controllers\SystemSpacesController;
use App\Http\Controllers\SystemWorkspacesController;
use App\Http\Controllers\WorkspacePeopleController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\NoteImportController;
use App\Http\Controllers\NoteShareController;
use App\Http\Controllers\SpacePublishController;
use App\Http\Controllers\AccountDangerController;
use App\Http\Controllers\SecurityController;
use App\Http\Controllers\SystemUsersController as TasksSystemUsersController;
use App\Http\Controllers\ActivityController as TasksActivityController;
use App\Http\Controllers\AiSettingsController as TasksAiSettingsController;
use App\Http\Controllers\AppearanceSettingsController as TasksAppearanceSettingsController;
use App\Http\Controllers\AttachmentController as TasksAttachmentController;
use App\Http\Controllers\BugReportController;
use App\Http\Controllers\CalendarFeedController as TasksCalendarFeedController;
use App\Http\Controllers\CalendarSubscriptionController as TasksCalendarSubscriptionController;
use App\Http\Controllers\CommentController as TasksCommentController;
use App\Http\Controllers\ComposeSettingsController as TasksComposeSettingsController;
use App\Http\Controllers\DayCloseController as TasksDayCloseController;
use App\Http\Controllers\DeviceTokenController as TasksDeviceTokenController;
use App\Http\Controllers\FocusController as TasksFocusController;
use App\Http\Controllers\HabitsController;
use App\Http\Controllers\HabitSettingsController as TasksHabitSettingsController;
use App\Http\Controllers\FocusSettingsController as TasksFocusSettingsController;
use App\Http\Controllers\GoalSettingsController as TasksGoalSettingsController;
use App\Http\Controllers\GoogleCalendarController as TasksGoogleCalendarController;
use App\Http\Controllers\HomeController as TasksHomeController;
use App\Http\Controllers\LinkTitleController as TasksLinkTitleController;
use App\Http\Controllers\MailSettingsController as TasksMailSettingsController;
use App\Http\Controllers\MarkdownController as TasksMarkdownController;
use App\Http\Controllers\MyTasksController as TasksMyTasksController;
use App\Http\Controllers\NoteController as TasksNoteController;
use App\Http\Controllers\NotificationSettingsController as TasksNotificationSettingsController;
use App\Http\Controllers\PlannerController as TasksPlannerController;
use App\Http\Controllers\PreferenceController as TasksPreferenceController;
use App\Http\Controllers\PublicCalendarFeedController as TasksPublicCalendarFeedController;
use App\Http\Controllers\ReminderSettingsController as TasksReminderSettingsController;
use App\Http\Controllers\SavedViewController as TasksSavedViewController;
use App\Http\Controllers\SearchController as TasksSearchController;
use App\Http\Controllers\SpaceController as TasksSpaceController;
use App\Http\Controllers\SpaceSettingsController as TasksSpaceSettingsController;
use App\Http\Controllers\SpaceTemplateController;
use App\Http\Controllers\StatsController as TasksStatsController;
use App\Http\Controllers\TaskAiController as TasksTaskAiController;
use App\Http\Controllers\TaskController as TasksTaskController;
use App\Http\Controllers\AiUsageController as TasksAiUsageController;
use App\Http\Controllers\InvitationController;
use App\Http\Controllers\WorkspaceController as TasksWorkspaceController;
use App\Http\Controllers\SystemLogController as TasksSystemLogController;
use App\Http\Controllers\SystemMailboxController as TasksSystemMailboxController;
use App\Http\Controllers\TeamController as TasksTeamController;
use App\Http\Controllers\TimeBlockController as TasksTimeBlockController;
use App\Http\Controllers\TimeBlockRecurrenceController as TasksTimeBlockRecurrenceController;
use App\Http\Controllers\TrashController as TasksTrashController;
use App\Http\Controllers\UsageController as TasksUsageController;
use App\Http\Controllers\WeekCloseController as TasksWeekCloseController;
use App\Http\Controllers\MineItemController;

    // --- Tasks ---
    // ⚠️ THE GATE IS `auth`, AND THERE IS NO MODULE PERMISSION. This block used
    // to say the group carried `module:module_tasks` with every write adding
    // `module:module_tasks,edit` on top. Neither middleware exists here:
    // bootstrap/app.php registers `superadmin`, `tenant.admin`, `idempotent`
    // and Sanctum's two ability aliases, and nothing else — so a route naming
    // `module:` would not be ignored, it would throw when matched, which
    // `RouteMiddlewareResolvesTest` is what proves.
    //
    // The module view/edit split was one of twenty modules' worth of Sentient
    // OS permissions and did not survive the extraction. What is left answers a
    // narrower question: `App\Support\Directory::editorIds()` returns
    // `viewerIds()` — "the grant is the gate, not a permission" — so
    // `canEditApp()` and `canViewApp()` both mean "an active member of
    // the active workspace". They separate a member from a stranger, never a
    // viewer from an editor, and THERE IS NO VIEW-ONLY READER to protect
    // anything from.
    //
    // ⚠️ SO THE THREE REAL GATES ARE ELSEWHERE. `auth` on this group;
    // TaskAccessService per space inside the controllers, which resolve every
    // id through `visibleTo()` so an invisible space is a 404 rather than a 403
    // that would confirm it exists; and `tenant.admin` on the workspace's
    // own settings, which is the one that says who runs the place.
    //
    // ⚠️ EVERY STATE-CHANGING ROUTE HERE IS A POST. Laravel's
    // `PreventRequestForgery` runs on the `web` group and `config/session.php`
    // sets `same_site => 'lax'` — `bootstrap/app.php` adds ONE exception to
    // that check, it does not switch it off — so a cross-site POST is refused
    // twice over: no session cookie is attached, and the middleware wants
    // `Sec-Fetch-Site: same-origin` or a matching token. NONE OF THAT COVERS A
    // GET. `isReading()` exempts a GET outright and `SameSite=Lax` hands a
    // top-level navigation the cookie, so a GET that writes is a one-click
    // GET-CSRF nothing looks at. `TaskRouteGuardTest` fails the build over a
    // route answering a GET and a write verb both.
    //
    // ⚠️ THE SECOND ENTRY IS NOT A GATE. `SeedTasksDemoSpace` admits nobody and
    // refuses nobody: it gives an admin arriving at a Tasks PAGE the demo board
    // they have never had, once, and is last in the list so it only ever runs
    // behind `auth`. It is the one thing in this group that writes without a
    // POST, argued in the middleware itself.
    // ⚠️ OUTSIDE THE AUTH GROUP, AND IT HAS TO BE. A calendar client — Apple
    // Calendar, Google, Outlook — fetches this on a schedule with no session
    // and no cookie; the URL's own token is the credential, which is why
    // regenerating one is how a subscription is revoked.
    //
    // ⚠️ AND IT WAS MISSING ENTIRELY. The controller survived the move and is
    // even imported at the top of this file; the route was not. Meanwhile
    // `CalendarFeed::feedPath()` still builds `/feed/{token}.ics`, the settings
    // screen still shows it, and it still offers the `webcal://` form of it —
    // so every subscription anybody created pointed at a 404. Found by
    // TaskRouteGuardTest, which asks whether this route exists and had been
    // asking it of an empty list.
    // ⚠️ THE TOKEN'S SHAPE IS PART OF THE GATE. Constrained here, a guess that
    // is not 64 hex characters never reaches the application at all — and the
    // service checks the same shape again before it queries, because a route
    // constraint is not a validator.
    //
    // ⚠️ AND THROTTLED, BECAUSE NOTHING ELSE STANDS IN FRONT OF IT. This is the
    // one route in the product with no session behind it, so the URL is the
    // credential and the only cost of guessing is this limit.
    Route::get('/feed/{token}.ics', [TasksPublicCalendarFeedController::class, 'show'])
        ->where('token', '[a-f0-9]{64}')
        ->middleware('throttle:60,1')
        ->name('app.feed');

    // ⚠️ OUTSIDE THE AUTH GROUP, LIKE THE FEED: Google sends the PHONE'S
    // browser here (D23 (c)), which holds no session. The credential is the
    // single-use `state` nonce bound to a person and a live device token —
    // GoogleCalendarDeviceController. Throttled because nothing else stands
    // in front of it; the only answer is a redirect to a constant `piju://` URL.
    Route::get('/account/google-calendar/device-callback', [\App\Http\Controllers\GoogleCalendarDeviceController::class, 'callback'])
        ->middleware('throttle:30,1')
        ->name('app.account.google-calendar.device-callback');

    // The application opens on overview. WordPress owns the public root.
    Route::get('/', [TasksHomeController::class, 'show'])
        ->middleware([
            'auth',
            \App\Http\Middleware\CrossOriginIsolation::class,
            \App\Http\Middleware\SeedTasksDemoSpace::class,
            // ⚠️ ON ALL FIVE PAGES THAT WEAR `?workspace=`, or the filter is
            // forgotten the moment the reader leaves this one. See
            // RemembersWorkspaceLens.
            'workspace.lens',
        ])
        ->name('app');

    Route::group([
        'middleware' => [
            'auth',
            \App\Http\Middleware\CrossOriginIsolation::class,
            \App\Http\Middleware\SeedTasksDemoSpace::class,
        ],
    ], function () {
        // ⚠️ Before the /tasks/{space} rule below, which matches a numeric id —
        // these are literal segments and would otherwise be shadowed.
        Route::get('/spaces', [TasksSpaceController::class, 'index'])
            ->middleware('workspace.lens')
            ->name('app.spaces');

        // Bug reports from any signed-in person — the floating widget's POST.
        Route::post('/bug-reports', [BugReportController::class, 'store'])
            ->name('bug-reports.store');

        // "Report" on somebody's comment or note: to the workspace's admins, or
        // to the product's team. One budget with the API mirror, as it mails people.
        Route::post('/content-reports', [\App\Http\Controllers\ContentReportController::class, 'store'])
            ->middleware('throttle:10,1,content-report')
            ->name('app.content-reports.store');

        // ⚠️ WHAT THE "NEW SPACE" DIALOG MAY OFFER, for ONE workspace, and a
        // literal segment for the reason the picture route below gives. It
        // answers JSON — the teams of that workspace and the module's roster in
        // it — because both lists are per workspace and the reader may be in
        // several: rendering them all onto the spaces page is a directory read
        // per workspace on every load, for a dialog most readers never open.
        // See SpaceController::createOptions().
        Route::get('/spaces/new', [TasksSpaceController::class, 'createOptions'])
            ->name('app.spaces.new');

        // ⚠️ THE BOARD'S PICTURE IS SERVED, NOT PUBLISHED. The file lives on
        // the `local` disk outside the document root and comes back through
        // this route, which resolves the board with `findSpaceOr404()` — so it
        // is readable by exactly the people the BOARD is readable by. A
        // directory under `public/` could never say that. Same shape as the
        // avatar route and task attachments.
        //
        // ⚠️ A LITERAL SEGMENT UNDER `/spaces`, so it is nowhere near the
        // `/{space}` board rule and cannot be shadowed by it.
        // ⚠️ WITHOUT THE DEMO SEEDER, WHICH THIS GROUP CARRIES. That middleware
        // fires on any GET that is not XHR and does not ask for JSON — which is
        // exactly what an <img> is — and it answers with two queries
        // (`canEditApp`, `alreadySeeded`) per request. A boards page showing
        // twelve pictures paid twenty-four of them to re-answer a question its
        // own page load had already settled. Its docblock says PAGES ONLY; a
        // picture is not a page.
        Route::get('/spaces/{space}/icon', [TasksSpaceController::class, 'showIcon'])
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->where('space', SpacePath::PATTERN)
            ->name('app.spaces.icon.show');

        // ⚠️ THE WORKSPACE'S PICTURE IS SERVED THE SAME WAY, and its gate is
        // MEMBERSHIP rather than `tenant.admin`: the mark is drawn in the
        // rail's switcher on every page, for every workspace the reader is in
        // — most of which they are merely a member of. The controller checks
        // the id against `app.tenant_ids` and 404s otherwise, which says
        // nothing about whether the workspace exists.
        //
        // ⚠️ AND IT IS HERE, NOT IN THE COLLABORATION GROUP, because that
        // group's every route is an admin's. Without the demo seeder for the
        // reason above: an <img> is not a page.
        Route::get('/workspace/{tenant}/image', [TasksWorkspaceController::class, 'showImage'])
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->whereNumber('tenant')
            ->name('app.workspace.image.show');
        // ⚠️ The rail's link to the reader's own board, and the ONE GET in this
        // product that may write: the personal space is made on first use, so
        // something has to resolve it before it exists. Argued in
        // SpaceController::mine() — what a crafted link can make somebody do is
        // own an empty private space of their own, idempotently. It needs
        // `,edit` because making one does.
        //
        // ⚠️ It RENDERS rather than redirecting, so the board keeps this path
        // instead of bouncing to an id — the reader's own board is the one
        // whose URL nobody should have to learn.
        Route::get('/mine', [TasksMyTasksController::class, 'mine'])
                // ⚠️ THE SIXTH PAGE THAT WEARS `?workspace=`. It always read
                // the parameter — SpaceFilters has narrowed the task list by
                // workspace since the lens landed — but it was the one page
                // asking in a panel rather than in the pill row, and so the one
                // page whose choice was forgotten the moment the reader stepped
                // onto Home or Spaces. The pills are drawn now; this is what
                // makes them remembered like everybody else's.
                ->middleware('workspace.lens')
                ->name('app.mine');
        // ⚠️ THE PERSONAL BOARD'S SETTINGS, AT A PATH THAT SAYS "MINE". The
        // same screen is reachable at /tasks/{id}/settings and always was —
        // this is not a second screen, it is the same controller with the id
        // looked up. What it buys is the RAIL: `/tasks/{id}` lights Spaces,
        // and the prefix table cannot tell the reader's own board from anybody
        // else's because that id differs per admin, so the gear on My tasks
        // walked people out of My tasks and into a rail that said Spaces.
        //
        // ⚠️ Literal segment, so it must stay above `/tasks/{space}/settings`
        // — which is `whereNumber` and would not match "mine" anyway, but the
        // day that constraint is relaxed this ordering is what saves it.
        //
        // ⚠️ AND IT IS A GET THAT CAN WRITE, which is ordinarily forbidden for
        // exactly this reason: the CSRF check exempts a GET outright, so a
        // state-changing route reachable by GET is a one-click GET-CSRF.
        // This is the SAME exception `/tasks/mine` above already takes and
        // argues, not a second one: personalFor() is idempotent, and the whole
        // of what a crafted link can make somebody do is own an empty private
        // space of their own. It carries the same `,edit` for the same reason.
        // A third route wanting this exemption should be a redirect to one of
        // these two rather than a third place that creates.
        Route::get('/mine/settings', [TasksSpaceSettingsController::class, 'mine'])
                // ⚠️ AND IT WEARS THE LENS TOO, because the board this screen
                // shapes is a personal board and there is one per workspace.
                // Without it, narrowing My tasks to a workspace and pressing
                // the gear opened the ACTIVE workspace's board — the labels and
                // fields of a board the reader was not looking at.
                ->middleware('workspace.lens')
                ->name('app.mine.settings');
        // ⚠️ The product's settings are TABS, not a landing page: the rail links
        // straight at the first of them, and this bare path only exists for
        // somebody who typed it. Both segments are literal, so they must stay
        // above the /tasks/{space} rule below.
        //
        // ⚠️ GET ONLY, spelled out. `Route::redirect()` is `any()` underneath,
        // and registered here — above the writes — an `any` route on
        // `/tasks/teams` would answer POST /tasks/teams itself and silently
        // take "create a team" away from TeamController::store(). This is what
        // Router::redirect() does, minus the verbs nothing should reach.
        Route::get('/settings', '\Illuminate\Routing\RedirectController')
            ->defaults('destination', '/workspace/teams')
            ->defaults('status', 302)
                ->name('app.settings.index');

        // ⚠️ THE SAME FOR THE ACCOUNT, whose rail item points at its first tab
        // for the reason above: a screen that only lists the tabs below it is a
        // click nobody wanted.
        Route::get('/account', '\Illuminate\Routing\RedirectController')
            ->defaults('destination', '/account/profile')
            ->defaults('status', 302)
                ->name('app.account.index');

        // ⚠️ WHERE THE PERSONAL TABS LIVED UNTIL 2026-09-02, the shape
        // /settings/usage already uses for its own move into /system.
        // Bookmarks still work and nothing new points here.
        //
        // ⚠️ 301, NOT 302, AND ONLY BECAUSE THESE ARE GONE FOR GOOD. The two
        // /system ones are 302 because that pair could plausibly come back to
        // Settings; an account tab cannot, since what makes it an account tab
        // is who owns the row. A 301 is cached by the browser for ever, so it
        // is the right answer exactly when the move is permanent and the wrong
        // one every other time.
        //
        // ⚠️ GET ONLY, for the reason the redirect above spells out:
        // Route::redirect() is any() underneath, and an any() route here would
        // answer the POSTs these paths used to take.
        foreach ([
            'profile',
            'security',
            'notifications',
            'new-tasks',
            'goals',
            'focus',
            'appearance',
            'calendar-feeds',
            'email',
        ] as $movedTab) {
            Route::get('/settings/' . $movedTab, '\Illuminate\Routing\RedirectController')
                ->defaults('destination', '/account/' . $movedTab)
                ->defaults('status', 301);
        }
        // ⚠️ A LITERAL SEGMENT, SO IT MUST STAY ABOVE /tasks/{space} — the rule
        // below matches a number, and one added to this product later that did
        // not would resolve `stats` to a board id.
        //
        // ⚠️ NO `,edit`, AND NO ADMIN ID ANYWHERE. It answers about the session's
        // own admin and nobody else: reading what you have already finished
        // changes nothing and tells nobody anything they could not already see.
        // A `/tasks/stats/{id}` would be a league table over boards its reader
        // cannot open; the instance-wide question is the Usage tab's, and that
        // one is superadmin-gated and returns no work at all.
        // ⚠️ A LITERAL SEGMENT, SO IT MUST STAY ABOVE /tasks/{space}, for the
        // reason stats does: the rule below matches a number, and one added to
        // this product later that did not would resolve `focus` to a board id.
        //
        // ⚠️ NO `,edit`, AND NO ADMIN ID ANYWHERE — the same pair of reasons
        // /tasks/stats carries none. It answers about the session's own admin
        // and reads what that reader can already see; the two acts it offers
        // post to /complete and /schedule, which carry their own gates.
        //
        // ⚠️ AND IT IS A GET THAT DOES NOT WRITE, unlike /tasks/mine above it.
        // That route and /tasks/mine/settings take the product's documented
        // exemption for a GET that creates the personal board, and both say a
        // third should not — so this one looks the board up (personalIdFor())
        // and accepts 0 for a reader who has none.
        Route::get('/focus', [TasksFocusController::class, 'show'])
            ->middleware('workspace.lens')
            ->name('app.focus');

        Route::get('/stats', [TasksStatsController::class, 'show'])
            ->name('app.stats');

        // The in-app guide. Literal segments, so they sit above /{space}.
        Route::get('/guide/{page?}', [GuideController::class, 'show'])
            ->name('app.guide');

        // Personal habits — streak, check-in, optional Reward-mode stash.
        // ⚠️ A LITERAL SEGMENT ABOVE /{space}, same reason focus and stats give.
        Route::get('/habits', [HabitsController::class, 'show'])
            ->name('app.habits');
        Route::post('/habits', [HabitsController::class, 'store'])
            ->name('app.habits.store');
        Route::post('/habits/{habit}', [HabitsController::class, 'update'])
            ->whereNumber('habit')
            ->name('app.habits.update');
        Route::post('/habits/{habit}/archive', [HabitsController::class, 'archive'])
            ->whereNumber('habit')
            ->name('app.habits.archive');
        Route::post('/habits/{habit}/checkin', [HabitsController::class, 'checkin'])
            ->whereNumber('habit')
            ->name('app.habits.checkin');
        Route::post('/habits/{habit}/uncheck', [HabitsController::class, 'uncheck'])
            ->whereNumber('habit')
            ->name('app.habits.uncheck');
        Route::post('/habits/{habit}/note', [HabitsController::class, 'note'])
            ->whereNumber('habit')
            ->name('app.habits.note');
        Route::post('/habits/reorder', [HabitsController::class, 'reorder'])
            ->name('app.habits.reorder');
        Route::post('/habits/{habit}/skip', [HabitsController::class, 'skip'])
            ->whereNumber('habit')
            ->name('app.habits.skip');
        Route::post('/habits/{habit}/pause', [HabitsController::class, 'pause'])
            ->whereNumber('habit')
            ->name('app.habits.pause');
        Route::post('/habits/{habit}/restore', [HabitsController::class, 'restore'])
            ->whereNumber('habit')
            ->name('app.habits.restore');

        // What happened, across every task the reader may see — the product's
        // record, as opposed to the bell, which is its triage. Phase 3 of
        // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
        //
        // ⚠️ A LITERAL SEGMENT, SO IT MUST STAY ABOVE /tasks/{space}, for the
        // reason /tasks/stats and /tasks/focus above it give: that rule matches
        // a numeric id and this word is not one, but the router takes the first
        // match and a rule below it would never be reached.
        //
        // ⚠️ NO `,edit`, LIKE /tasks/focus AND /tasks/stats. The page reads;
        // its one write is the reader's own "I have looked" mark, which is a
        // scroll position and belongs to nobody else.
        //
        // ⚠️ AND IT WEARS `?workspace=` LIKE THE OTHER FOUR. The record spans
        // every workspace the reader belongs to, which is where "one of these
        // is not ours" is asked — and the choice has to be INHERITED rather
        // than made again here, or narrowing Home and pressing Activity in the
        // rail widens straight back out. See RemembersWorkspaceLens.
        Route::get('/activity', [TasksActivityController::class, 'index'])
            ->middleware('workspace.lens')
            ->name('app.activity');

        // How much of the record this reader has not seen, for the rail's
        // badge. A request of its own rather than a figure in the rail's
        // markup: the rail is on every page in the product, and a count rendered
        // with it would be an access-scoped query in front of every render and
        // a stale number on every page served out of the offline cache.
        //
        // ⚠️ A LITERAL SEGMENT ABOVE /{space}, for the reason the two rules
        // above it give.
        //
        // ⚠️ AND NO `,edit`: it writes nothing, the mark included. Asking what
        // is new is not looking at it.
        Route::get('/activity/unseen', [TasksActivityController::class, 'unseen'])
            ->name('app.activity.unseen');

        // The planner: the backlog on the left, one day's clock on the right,
        // and dragging between them writes a TIME BLOCK rather than a
        // deadline. Phase 5 of
        // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
        //
        // ⚠️ A LITERAL SEGMENT, SO IT MUST STAY ABOVE /tasks/{space}, for the
        // reason focus and stats both give: the rule below matches a number,
        // and an order that only works because of somebody else's constraint
        // breaks the day that constraint is relaxed.
        //
        // ⚠️ NO `,edit`, LIKE THE FIVE `/tasks/blocks` WRITES IT DRIVES. A
        // block is personal planning — every read and write of the table is
        // `WHERE user_id = ?` — so a viewer-role admin plans their own
        // reading exactly as an editor does, and gating the PAGE would leave
        // them able to POST a block and unable to see one.
        //
        // ⚠️ AND IT IS A GET THAT DOES NOT WRITE, unlike /tasks/mine above.
        // That route takes the product's documented exemption for a GET that
        // creates the personal board; this one looks it up (personalIdFor())
        // and accepts 0, exactly as /tasks/focus does.
        Route::get('/plan', [TasksPlannerController::class, 'show'])
            ->middleware('workspace.lens')
            ->name('app.plan');

        // The same page's HEAD — the capacity line and the seven day pills —
        // asked for again after a block is created, so the two figures the
        // browser cannot honestly recompute ("Free before HH:MM" and the bars,
        // which normalise against the week's own busiest day) stop going stale
        // on a drop. Phase 10.
        //
        // ⚠️ A GET AND A READ, SO NEITHER WRITE-GATE ALLOWLIST HAS A ROW FOR
        // IT. `TaskRouteGuardTest`'s VIEW_LEVEL_WRITES and
        // ModuleWritesRequireEditTest are both scoped to routes answering
        // POST/PUT/PATCH/DELETE; this answers GET and writes nothing, which is
        // what `test_no_route_writes_on_a_get` is there to keep true. It
        // carries the same gate the page above does and no `,edit`, for the
        // same reason: a block is personal.
        Route::get('/plan/head', [TasksPlannerController::class, 'head'])
            ->name('app.plan.head');

        // Where a stretch of work would actually FIT on the day on screen —
        // what the row menu's "Plan the next slot" asks before it books.
        //
        // ⚠️ IT WRITES NOTHING, and that is the whole shape of it: the block is
        // still made by `/tasks/blocks`, so the idempotency token, the
        // one-attempt guard and everything planner.js draws after a create stay
        // in one place. A "find a gap and book it" route would have been a
        // second writer of that table.
        //
        // ⚠️ A GET AND A READ, SO NEITHER WRITE-GATE ALLOWLIST HAS A ROW FOR
        // IT — the head endpoint's argument one line up, verbatim, including
        // why it carries no `,edit`.
        Route::get('/plan/slot', [TasksPlannerController::class, 'slot'])
            ->name('app.plan.slot');

        // "Plan my day for me" — the same page's free gaps, filled from the
        // same backlog by a model, as a proposal nobody has accepted yet. See
        // dev-docs/proposals/2026-08-28-tasks-auto-plan-design.md.
        //
        // ⚠️ IT WRITES NOTHING. The answer is a list of proposed blocks the
        // planner draws as editable, droppable rows; accepting them fires the
        // ordinary /tasks/blocks writes above. There is no AI-specific write
        // path in this product.
        //
        // ⚠️ A POST DESPITE THAT, because it is billed and rate-limited — the
        // reason /tasks/items/{task}/steps is one. A GET would be prefetchable,
        // retried on a back button and cacheable by anything in front of it,
        // each of which spends the instance's monthly AI cap.
        //
        // ⚠️ NO `,edit`, UNLIKE /steps, AND THE DIFFERENCE IS WHAT IT ENDS IN.
        // Steps end in creating sub-tasks on somebody's board, so that route
        // gates on edit and its controller re-asks per task. This ends in
        // creating BLOCKS, which are personal — the five /tasks/blocks writes
        // carry no edit gate for the same reason — and the tasks it reasons
        // about are the reader's own plate, scoped by `Task::visibleTo()`
        // inside MyTaskQuery. There is no id in the payload to mis-aim: the
        // reader does not choose the pool at all. Listed with its reason in
        // `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and in
        // ModuleWritesRequireEditTest.
        //
        // ⚠️ AND IT SITS BESIDE THE PLANNER'S OWN ROUTES rather than with the
        // AI one, because `/tasks/plan/*` is the surface; the handler is
        // TaskAiController because the gate, the rate-limit budget and the
        // error mapping are shared with /steps and must stay single.
        Route::post('/plan/suggest', [TasksTaskAiController::class, 'planDay'])
            ->name('app.plan.suggest');

        // "Plan with AI" — notes, a brief or a dropped PDF turned into the
        // tasks it is asking for. The third AI surface, and the third that
        // WRITES NOTHING: the answer is a list of proposals the review panel
        // draws as editable, droppable rows, and every one the reader keeps is
        // created afterwards through `POST /tasks/spaces/{space}/items` above.
        // There is still no AI-specific write path in this product.
        //
        // ⚠️ MULTIPART, because the material is the point: a brief is a PDF and
        // a whiteboard is a photograph, and both go to the model as themselves.
        //
        // ⚠️ AND IT NAMES ITS BOARD IN THE BODY RATHER THAN THE PATH, which is
        // the one place this diverges from the product's habit. The board is
        // chosen inside the panel and changed without leaving it — the sections
        // and labels a proposal may carry belong to whichever board is picked —
        // so a path segment would be a URL the panel rewrites between two
        // presses of one button. `TaskAiController::planFromMaterial()` resolves
        // it through `findSpaceOr404()` exactly as a bound route would, which is
        // also what moves the active workspace onto the row.
        //
        // ⚠️ NO `,edit` TO ADD — this module has no permission middleware, the
        // membership IS the gate — but the controller asserts EDIT on the
        // destination board before spending anything, because this ends in
        // creating tasks there. See its docblock.
        Route::post('/plan/extract', [TasksTaskAiController::class, 'planFromMaterial'])
            ->name('app.plan.extract');

        // "Allow" on the sheet that names Anthropic (App Store 5.1.2(i)): the
        // server refuses every AI send until the reader has said yes once, on
        // any client. NO `,edit` — it is the reader's own yes, stored against
        // them alone (`TaskRouteGuardTest::VIEW_LEVEL_WRITES`).
        Route::post('/ai-consent', [\App\Http\Controllers\AiConsentController::class, 'store'])
            ->name('app.ai-consent');
        Route::delete('/ai-consent', [\App\Http\Controllers\AiConsentController::class, 'destroy'])
            ->name('app.ai-consent.withdraw');

        // "Close the day" — the shutdown ritual, phase S2 of
        // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md. The
        // evening's counterpart to the planning above it: what was planned,
        // what happened to each piece, and one row saying the day was closed.
        //
        // ⚠️ THE READ FIRST, AND IT IS A GET THAT WRITES NOTHING — the same
        // shape /tasks/plan/head takes, and neither write-gate allowlist has a
        // row for it because both are scoped to POST/PUT/PATCH/DELETE. It looks
        // the personal board up rather than minting one, so the product's
        // documented GET-that-creates exemption is not being claimed here
        // either.
        Route::get('/plan/close/facts', [TasksDayCloseController::class, 'facts'])
            ->name('app.plan.close.facts');

        // Closing the day: one row per (admin, day), idempotent, note and all.
        //
        // ⚠️ NO `,edit`, AND THERE IS NO CROSS-OWNER SURFACE TO GATE. The row is
        // written for `Auth::id()` and read by nobody else — the proposal is
        // explicit that it is the reader's own, with no manager visibility and
        // no sharing — so a viewer-role admin ends their day exactly as an
        // editor does. Gating it would leave the one person who cannot move
        // anybody's deadlines as the one person who cannot record their own
        // evening. The same argument /tasks/plan and the five /tasks/blocks
        // writes already make; listed with its reason in
        // `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and in
        // ModuleWritesRequireEditTest.
        Route::post('/plan/close', [TasksDayCloseController::class, 'close'])
            ->name('app.plan.close');

        // The reader's top priority for today: a sentence, optionally pointing
        // at a task (dev-docs/2026-10-19-home-week-and-day-focus.md). Personal,
        // so no `,edit`, for `/plan/close`'s argument; listed with its reason
        // in `TaskRouteGuardTest::VIEW_LEVEL_WRITES`.
        Route::post('/plan/priority', [TasksDayCloseController::class, 'priority'])
            ->name('app.plan.priority');

        // The drawer's "Tomorrow" verb: what is left of one task, set aside in
        // tomorrow's first free gap that fits.
        //
        // ⚠️ IT WRITES A BLOCK AND NEVER A DEADLINE, through the very
        // `TaskTimeBlockService::create()` path a drag on the clock takes — so
        // the step, the midnight clamp, the task-visibility check and the
        // `client_token` retry are one implementation. The task is not touched
        // at all; `plan_drag_hint`'s promise holds in the drawer too.
        //
        // ⚠️ NO `,edit` FOR /tasks/blocks' OWN REASON — a block is personal —
        // and the only id in the payload is a TASK id, which is refused with a
        // 404 rather than a 403 when the reader cannot see it. Both allowlists
        // carry the row.
        Route::post('/plan/close/tomorrow', [TasksDayCloseController::class, 'tomorrow'])
            ->name('app.plan.close.tomorrow');

        // The weekly bookend — phase W2 of
        // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. The
        // shutdown ritual's shape one level up: three sentences on Monday about
        // what the week is for, and one look at the end of it.
        //
        // ⚠️ THE READ FIRST, AND IT IS A GET THAT WRITES NOTHING — the same
        // shape /tasks/plan/close/facts takes, and neither write-gate allowlist
        // has a row for it because both are scoped to POST/PUT/PATCH/DELETE. It
        // reads two ledgers, the blocks, the entries and the two calendar feeds,
        // and creates nothing at all.
        //
        // ⚠️ `?monday=` IS NORMALISED, NEVER REFUSED. PlannerWeek::mondayOf()
        // answers the Monday of whatever day it is handed and falls back to this
        // week for anything else — CalendarWindow::from()'s bargain for the
        // page's own `?day=`. The three writes below cannot make that bargain
        // and do not.
        Route::get('/plan/week/facts', [TasksWeekCloseController::class, 'facts'])
            ->name('app.plan.week.facts');

        // The opening bookend: up to five sentences about what this week is for,
        // saved as one list.
        //
        // ⚠️ NO `,edit`, AND THERE IS NOT EVEN AN ID IN THE PAYLOAD TO GATE. A
        // caller names a WEEK and sends LINES; both tables are `WHERE user_id
        // = ?` inside TaskWeekCloseService, the proposal is explicit that the
        // week is the reader's own with no manager visibility, and nothing here
        // touches a task, a deadline or a block. The same argument
        // /tasks/plan/close and the five /tasks/blocks writes already make;
        // listed with its reason in `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
        // in ModuleWritesRequireEditTest.
        Route::post('/plan/week/intentions', [TasksWeekCloseController::class, 'intentions'])
            ->name('app.plan.week.intentions');

        // One intention, ticked or unticked in the closing drawer.
        //
        // ⚠️ IT IS THE DRAWER'S OWN STATE AND NOT TASK COMPLETION — an intention
        // was never a task, so this writes one boolean on one row of the
        // reader's own and can reach nothing else. No `,edit` for the reason
        // above; a slot with no row is a 404 rather than a 403, which is the
        // product's rule for anything a reader may not see.
        Route::post('/plan/week/intentions/held', [TasksWeekCloseController::class, 'held'])
            ->name('app.plan.week.intentions.held');

        // Closing the week: one row per (admin, monday), idempotent, note and
        // all — /tasks/plan/close's shape a level up, and no `,edit` for its
        // reason. Closing a WEEK closes none of the DAYS in it.
        Route::post('/plan/week/close', [TasksWeekCloseController::class, 'close'])
            ->name('app.plan.week.close');

        // ⚠️ THIS PERSON'S OWN ACCOUNT, and the FIRST settings tab: who you
        // are comes before who else is here. Nothing on it carries an id —
        // the subject is always the session's user, so a crafted POST has
        // nobody else to name.
        //
        // ⚠️ `/profile` IS A REDIRECT, NOT A SECOND PAGE. The SSO callback
        // sends somebody here after attaching an identity, and a short address
        // people can type is worth having; two routes rendering one screen is
        // not.
        Route::get('/profile', fn () => redirect('/account/profile'))->name('profile');

        Route::get('/account/profile', [ProfileController::class, 'show'])
            ->name('app.account.profile');

        // ⚠️ TAKING YOUR DATA WITH YOU — everything this person owns or wrote,
        // from every workspace, as one JSON file. Drawn on the Account tab but
        // NOT under /account: settings-modal.js opens every href carrying that
        // segment as a dialog, and a download link wants the browser. Named
        // `app.account.export` because that is what it is; PublicFacts checks
        // the name to draw the export bullet on the product page. One an hour:
        // it walks every workspace the person is in.
        Route::get('/export/personal', [ExportController::class, 'personal'])
            ->middleware('throttle:1,60')
            ->name('app.account.export');
        Route::post('/account/profile', [ProfileController::class, 'update'])
            ->name('app.account.profile.store');

        // ⚠️ AN ADDRESS CHANGE IS NO LONGER PART OF THE SAVE ABOVE — it
        // writes nothing to `users.email` until the link mailed to the new
        // address is opened. These two exist only so the tab's "waiting for
        // confirmation" block can resend or cancel that pending row without
        // resubmitting the whole form: dev-docs/2026-09-06-pijuapp-email-
        // confirmation.md §3.5 and §4 row 9.
        Route::post('/account/profile/email/resend', [ProfileController::class, 'resendEmailChange'])
            ->name('app.account.profile.email.resend');
        Route::post('/account/profile/email/cancel', [ProfileController::class, 'cancelEmailChange'])
            ->name('app.account.profile.email.cancel');

        // ⚠️ THE SAME TWO ERRANDS AS THE PAIR ABOVE, FOR A DIFFERENT SURFACE,
        // AND NOT A DUPLICATE OF THEM. Those two belong to the address tab's
        // "waiting for confirmation" block and answer about a CHANGE that is
        // already in flight. These belong to the dialog the banner on every
        // page opens — the reader has not asked for a change at all yet, and
        // the whole point of the surface is that neither errand takes them off
        // the page they are on. `App\Http\Controllers\ConfirmEmailDialogController`
        // says at length why they cannot simply be `/verify-email/resend`:
        // that route is on the SIGN-IN host, so a `fetch` from here is
        // cross-origin and `RouteByHost` answers it with a 307 before any
        // controller runs.
        Route::post('/account/confirm-email/resend', [ConfirmEmailDialogController::class, 'resend'])
            ->name('app.account.confirm_email.resend');
        Route::post('/account/confirm-email/address', [ConfirmEmailDialogController::class, 'address'])
            ->name('app.account.confirm_email.address');

        // ⚠️ ITS OWN POST, AND NOT PART OF SAVING THE PROFILE. A Save that also
        // quietly set a password would be the wrong shape for an act somebody
        // should have to mean — and this one signs every other session out.
        Route::post('/account/profile/password', [ProfileController::class, 'password'])
            ->middleware(\App\Http\Middleware\DenyPaneSession::class)
            ->name('app.account.profile.password');

        // ⚠️ NOT A FORM AND NOT A SETTING SOMEBODY CHOSE. This is the browser
        // telling the application which zone it is in, posted once by
        // tasks/learn-timezone.js when the reader has none — which is how a
        // person who arrived through SSO gets one, since that door redirects
        // from another host and posts no form of ours.
        //
        // ⚠️ AND IT OVERWRITES ON TWO PATHS NOW, WHICH THIS COMMENT USED TO
        // DENY. It said "it fills a null and never overwrites, so it cannot
        // undo a choice made on the tab above", and that was the whole of it
        // while `remember()` was the only writer. Two doors were added since:
        // a `consent: true` body, sent when a reader presses "update my time
        // zone" on the bar `resources/js/web/chrome/TimezoneBanner.tsx` draws,
        // and the standing `timezone_auto` preference, which consents in
        // advance for every later post. Both route to
        // `BrowserTimezone::rememberConsented()` and both replace a zone
        // already on the row. A BARE `{timezone}` body with the preference off
        // still cannot undo anything, and that is still the default for
        // everybody — see `ProfileController::timezone()` for the whole of the
        // reasoning.
        //
        // ⚠️ SO IT IS THROTTLED, AND IT DID NOT NEED TO BE BEFORE. The
        // `whereNull` made hammering this free after the first fill: every
        // later post matched no row and wrote nothing. `rememberConsented()`
        // is an unconditional `UPDATE users`, so a signed-in session could
        // loop it for unbounded row writes — the same shape of gap
        // `ProfileController::update()` spells out for the email-change mail,
        // at a fraction of the blast radius: one column on the caller's own
        // row, never anybody else's. The budget is per authenticated caller
        // (Laravel keys `throttle` on the user id for a signed-in request) and
        // is set well above what a reader can produce — this fires at most
        // once per full document load, and a page that has learnt the zone
        // fires nothing at all.
        //
        // ⚠️ `/account`, BECAUSE THE ROW IS THE READER'S. One column on one
        // `users` row is the account's, by the same rule every personal tab
        // moved under.
        //
        // ⚠️ IT BRIEFLY ANSWERED THE OLD PATH TOO, so a browser still running
        // yesterday's JavaScript out of the service worker kept learning zones
        // across the move. That alias is gone: a stale worker now posts to a
        // 404, which is silent — the caller is fire-and-forget by design — and
        // costs that reader their zone until the next load brings fresh
        // JavaScript. Nothing is lost by the miss, only deferred: the old
        // module only ever posted for an empty column, and the bar that posts
        // for a moved one ships with the bundle the fresh load brings.
        Route::post('/account/timezone', [ProfileController::class, 'timezone'])
            ->middleware('throttle:30,1')
            ->name('app.account.timezone');

        // ⚠️ NOT UNDER `/account/profile`, BECAUSE IT IS NOT PART OF THAT PAGE.
        // The account menu in the app bar carries a language list, and that bar
        // is on every screen in the application — a path under the profile tab
        // would say this belonged to a page the reader is almost never on.
        //
        // ⚠️ THE SAME COLUMN THE PROFILE FORM WRITES, and the same set of
        // languages: `App\Support\Locales` answers for the picker, the
        // validator and `SetUserLocale` alike, so there is one language list in
        // this application rather than three that can disagree.
        Route::post('/account/language', [ProfileController::class, 'language'])
            ->name('profile.language');

        // ⚠️ THE PHOTO IS SERVED BY A ROUTE, NOT FROM public/. It lives on the
        // `local` disk outside the document root, and this is the only way to
        // it — a directory under public/ is one the web server executes the
        // rules of, and a staff photograph is not something to publish to the
        // open internet because it was convenient.
        //
        // ⚠️ `{user}`, AND THE GATE IS ONLY `auth`. A face appears beside every
        // task an assignee holds; scoping this to a shared workspace would
        // mean the same photograph loading on one screen and 404ing on the next.
        Route::get('/account/profile/avatar/{user}', [ProfileController::class, 'avatar'])
            ->whereNumber('user')
            ->name('profile.avatar.show');

        // ⚠️ THE DEFAULT WORKSPACE, AND ITS GATE IS `auth` AND NOTHING MORE.
        // See the note where it used to live, in the Collaboration group below.
        Route::post('/account/workspaces/default', [ProfileController::class, 'chooseWorkspace'])
            ->name('app.account.workspaces.default');

        // ⚠️ ENDING YOUR OWN ACCOUNT, gated on `auth` and nothing more. It acts
        // on no workspace — it acts on the reader — so a tenant role is the
        // wrong question, and the person most likely to want it is somebody who
        // is only a member of the one they are in. `AccountDeletion` refuses
        // while they are the last admin of a company with people in it: every
        // route that could appoint another asks `tenant.admin`, so an
        // workspace demoted to nobody is stranded for good.
        Route::post('/account/delete', [AccountDangerController::class, 'destroy'])
            ->middleware(\App\Http\Middleware\DenyPaneSession::class)
            ->name('app.account.delete');

        Route::post('/account/profile/avatar', [ProfileController::class, 'storeAvatar'])
            ->name('app.account.profile.avatar.store');
        Route::post('/account/profile/avatar/remove', [ProfileController::class, 'removeAvatar'])
            ->name('app.account.profile.avatar.remove');

        // ⚠️ AND SO IS UNLINKING. It can take away the only way somebody has of
        // getting back in, which is why the controller refuses when it would.
        Route::post('/account/profile/identities/{identity}/unlink', [ProfileController::class, 'unlink'])
            ->whereNumber('identity')
            ->name('app.account.profile.identities.unlink');

        // ⚠️ CHOOSING THE DEFAULT WORKSPACE AND MINTING AN INVITATION BOTH
        // MOVED TO `/settings/workspace`, with the table and the form that
        // drew them. They were on this tab because there was nowhere else to
        // put them; there is now, and it is the tab whose subject they are.

        // ⚠️ SECOND IN THE SETTINGS BAR, RIGHT AFTER THE ACCOUNT ITSELF. Who
        // you are, then how you prove it; both are about the person rather than
        // about the product, and both are things somebody arrives at this screen
        // looking for rather than stumbles into.
        //
        // ⚠️ ON THE APPLICATION HOST, unlike the challenge. `/two-factor-challenge`
        // is part of signing in and is listed in `config('piju.auth_paths')`;
        // this is a settings page for somebody already signed in, and belongs
        // with the rest of them.
        Route::middleware(\App\Http\Middleware\DenyPaneSession::class)->group(function () {
            Route::get('/account/security', [SecurityController::class, 'show'])
                ->name('security.show');

            Route::post('/account/security/totp', [SecurityController::class, 'startTotp'])
                ->name('security.totp.start');
            Route::post('/account/security/totp/confirm', [SecurityController::class, 'confirmTotp'])
                ->name('security.totp.confirm');
            Route::post('/account/security/totp/disable', [SecurityController::class, 'disableTotp'])
                ->name('security.totp.disable');

            Route::post('/account/security/email', [SecurityController::class, 'email'])
                ->name('security.email');

            Route::post('/account/security/recovery', [SecurityController::class, 'recovery'])
                ->name('security.recovery');

            // ⚠️ FORGETTING A DEVICE IS THE ONLY VERB, because it is also how trust
            // is revoked — see SecurityController::forgetDevice(). Both are POSTs
            // for the reason every control on this screen is: a GET that untrusted
            // a browser, or forgot the lot, would be a one-click CSRF against the
            // one screen where that matters most.
            Route::post('/account/security/devices/{device}/delete', [SecurityController::class, 'forgetDevice'])
                ->whereNumber('device')
                ->name('security.devices.delete');
            Route::post('/account/security/devices/forget-others', [SecurityController::class, 'forgetOtherDevices'])
                ->name('security.devices.forget-others');
            Route::post('/account/security/sessions/logout-others', [SecurityController::class, 'logoutOtherSessions'])
                ->name('security.sessions.logout-others');

            // ⚠️ THE TWO JSON ONES ARE POSTS, INCLUDING THE ONE THAT ONLY READS.
            // Building the options WRITES a challenge into the session, and a GET
            // would additionally be cacheable — a cached challenge is the same as
            // no challenge at all.
            Route::post('/account/security/passkeys/options', [SecurityController::class, 'passkeyOptions'])
                ->name('security.passkeys.options');
            Route::post('/account/security/passkeys', [SecurityController::class, 'storePasskey'])
                ->name('security.passkeys.store');
            Route::post('/account/security/passkeys/{passkey}/delete', [SecurityController::class, 'deletePasskey'])
                ->whereNumber('passkey')
                ->name('security.passkeys.delete');
        });

        // ⚠️ `tenant.admin` ON THE READ TOO, WHICH IT DID NOT USED TO BE. The
        // old posture was that a viewer may see how the product is set up and is
        // shown no control that would be refused — right for a bar of eleven
        // mixed tabs, wrong now that this bar is the workspace's alone and
        // billing is joining it. The roster is the business of whoever pays.

        // ⚠️ A SECTION OF ITS OWN, AND IT USED TO BE ONE SETTINGS TAB. That tab
        // was a single scroll carrying the workspace list, a create form,
        // the name, the plan, the payments note, the roster and the
        // invitations — and the roster alone now has five verbs on it. A
        // settings tab is where you change one setting; running a company is
        // not that, so this is `/workspace` with three pages under it and a
        // rail item of its own, the shape `/system` already proves out.
        //
        // ⚠️ `tenant.admin` ON THE WHOLE GROUP, READS INCLUDED. The rule the
        // settings bar arrived at: presentation hides the rail item and the
        // tabs, and a link that is not drawn is still a URL that can be typed.
        //
        // ⚠️ AND THE MIDDLEWARE IS NOT THE WHOLE GATE. It answers about the
        // ACTIVE workspace, and this section can be pointed at any of them —
        // `?workspace=` on every read, the PATH on every write, both checked against
        // `app.tenant_ids`. Whether the reader RUNS that one is asked again in
        // the controller, per payload: the case the middleware cannot see is
        // somebody who is an admin of workspace A, arrives through it, and
        // aims a form at workspace B where they are only a member. Two
        // questions, two answers, neither replacing the other.
        // ⚠️ THE SECTION'S FRONT DOOR IS NOT IN THE GROUP BELOW, and it is the
        // rail item that makes that necessary rather than any doubt about the
        // gate. `/workspace` is the fixed path `TasksNavigation` registers,
        // so gating the route and the rail item together left a member with no
        // Collaboration item at all — and the one page in the section written
        // for them, the ungated create, sat behind an item they could not see.
        // The GET admits everybody and hands a non-admin straight to that page;
        // every route that acts ON a workspace is still `tenant.admin`,
        // including the POST to this same path.
        Route::get('/workspace', [TasksWorkspaceController::class, 'show'])
            ->name('app.workspace');

        // Board vocabulary templates — any workspace member may list; rename
        // and delete are gated in SpaceTemplateService (creator or admin).
        Route::get('/workspace/templates', [SpaceTemplateController::class, 'index'])
            ->name('app.workspace.templates');
        Route::post('/workspace/templates/{id}/update', [SpaceTemplateController::class, 'update'])
            ->whereNumber('id')
            ->name('app.workspace.templates.update');
        Route::post('/workspace/templates/{id}/delete', [SpaceTemplateController::class, 'destroy'])
            ->whereNumber('id')
            ->name('app.workspace.templates.delete');

        Route::middleware('tenant.admin')->group(function () {
            // ── General: what it is called, what it costs, which is default ──
            Route::post('/workspace', [TasksWorkspaceController::class, 'update'])
                ->name('app.workspace.store');
            Route::post('/workspace/plan', [TasksWorkspaceController::class, 'plan'])
                ->name('app.workspace.plan');
            // ⚠️ THE WORKSPACE'S DEFAULT LANGUAGE, NOT ANYBODY'S OWN. The
            // reader's is `/account/language`, gated on `auth` because it is a
            // fact about them; this one is `tenant.admin` because it is a fact
            // about the workspace, and it only ever answers for somebody who
            // has chosen nothing.
            Route::post('/workspace/language', [TasksWorkspaceController::class, 'language'])
                ->name('app.workspace.language');
            // ⚠️ THE WORKSPACE'S PICTURE: the mark the rail's switcher draws
            // beside its name, in place of `fa-building`. A multipart form,
            // not a fetch(), because it carries a file — and its own pair of
            // endpoints rather than a field on the rename, because a file
            // input in that form would make every name change an upload and a
            // save with no file chosen indistinguishable from one meaning to
            // clear the picture. The same argument the profile's photo makes.
            Route::post('/workspace/image', [TasksWorkspaceController::class, 'storeImage'])
                ->name('app.workspace.image.store');
            Route::post('/workspace/image/remove', [TasksWorkspaceController::class, 'removeImage'])
                ->name('app.workspace.image.remove');
            // ⚠️ THE NOT-FOR-PROFIT WAIVER: an admin applies, with proof, for
            // ONE workspace named in the form and checked against the
            // membership list — WorkspacePlanRequest's rule. A multipart form,
            // not a fetch(), because it carries a file. Decided under /system.
            Route::post('/workspace/nonprofit', [WorkspaceNonprofitController::class, 'apply'])
                ->name('app.workspace.nonprofit.apply');
            // The whole workspace, for its admin: JSON, or a zip with one CSV
            // per board (`?format=csv`). A GET that writes nothing.
            Route::get('/export/workspace/{tenant}', [ExportController::class, 'workspace'])
                ->whereNumber('tenant')
                ->middleware('throttle:6,60')
                ->name('app.workspace.export');

            // ⚠️ THE DEFAULT WORKSPACE LEFT THIS GROUP for the Account tab —
            // `/account/workspaces/default`, gated by `auth` and nothing
            // more. Every route in here is `tenant.admin`, which asks about the
            // ACTIVE workspace, so a person whose default is one they are
            // only a member of could not reach the one control that would move
            // it: they were locked in by the gate on the way out. A form about
            // which of YOUR workspaces is yours by default is a fact about
            // the reader rather than about any workspace.
            //
            // ⚠️ THE SWITCH IN THIS SECTION'S HEADER IS A DIFFERENT THING and
            // deliberately so: it carries `?workspace=` and changes what these five
            // tabs are ABOUT, without touching where the reader's next task
            // lands. Looking at a company and filing work into it are two
            // decisions, and conflating them is what made the trap above.

            // ── People: the roster, and the one way in ───────────────────────
            Route::get('/workspace/people', [WorkspacePeopleController::class, 'show'])
                ->name('app.workspace.people');

            // ⚠️ EVERY WRITE BELOW NAMES THE WORKSPACE IN ITS PATH, and the
            // segment is numeric so none of them can collide with `people`,
            // `danger`, `plan`, `switch` or `new` above. Unlike a create, these
            // must not fall back to the session's workspace: a roster change
            // that guessed would act on the wrong company and nothing on screen
            // would have said so.
            // ⚠️ THE RATE LIMIT IS NOT HERE, AND IT WAS. `throttle:30,60` sat on
            // this route because the add form posts mail to a hand-typed
            // address — but the route is also how a colleague who already has
            // an account is added, which sends nothing, and an admin onboarding
            // a company met a 429 on their thirty-first COLLEAGUE. The limit
            // belongs to the branch that reaches a stranger's inbox, and lives
            // in {@see \App\Http\Controllers\WorkspacePeopleController::mintLink()}.
            Route::post('/workspace/{tenant}/people/add', [WorkspacePeopleController::class, 'add'])
                ->whereNumber('tenant')
                ->name('app.workspace.people.add');
            Route::post('/workspace/{tenant}/people/role', [WorkspacePeopleController::class, 'role'])
                ->whereNumber('tenant')
                ->name('app.workspace.people.role');
            // ⚠️ ONE ROUTE FOR BOTH DIRECTIONS, with `suspended` in the body.
            // Suspending and lifting it are the same decision read two ways,
            // and two endpoints would be two places to forget the last-admin
            // rule.
            Route::post('/workspace/{tenant}/people/suspend', [WorkspacePeopleController::class, 'suspend'])
                ->whereNumber('tenant')
                ->name('app.workspace.people.suspend');
            Route::post('/workspace/{tenant}/people/remove', [WorkspacePeopleController::class, 'remove'])
                ->whereNumber('tenant')
                ->name('app.workspace.people.remove');

            // ⚠️ THERE IS NO SECOND ENDPOINT THAT MINTS A LINK. There was —
            // `POST /workspace/{tenant}/invite` — and it asked `people/add`'s
            // three questions over again, differing only in always ending in a
            // link, which `add` already did for an address with no account
            // behind it. One control, one route: {@see \App\Http\Controllers\WorkspacePeopleController::add()}.
            //
            // ⚠️ A MINTED LINK CAN BE PUT OUT AGAIN. It lives fourteen days
            // and is a way in for whoever holds it, so "I sent that to the
            // wrong address" needed an answer that is not "wait two weeks".
            Route::post('/workspace/{tenant}/invitations/{invitation}/revoke', [InvitationController::class, 'revoke'])
                ->whereNumber('tenant')
                ->whereNumber('invitation')
                ->name('app.workspace.invitation.revoke');

            // ── Teams: who works together, and on what ───────────────────────
            // ⚠️ IT MOVED HERE FROM THE SETTINGS BAR, and it belongs here for
            // the reason the roster does: a team is a group of the
            // workspace's people, its size is what the plan sells, and "why
            // can I not make another team" is answered one tab along by the
            // plan's allowance. It was on a bar with Reminders because that bar
            // was "the product's setup"; this section is the workspace, and a
            // team is nothing else.
            Route::get('/workspace/teams', [TasksTeamController::class, 'index'])
                ->name('app.workspace.teams');

            // ── AI assist: whether this workspace spends on it ────────────
            // ⚠️ THE SAME MOVE AND THE SAME REASON. These two write `settings`
            // rows, which are tenant-scoped, so the answer follows the active
            // workspace and one admin's change is everybody's Monday — and
            // the cap they set is the workspace's money. That is billing's
            // neighbour, not a preference.
            //
            // ⚠️ THE API KEY IS STILL NOT WRITTEN HERE. It is global and lives
            // in the environment; this pair writes exactly `ai_tasks_enabled`
            // and `ai_tasks_instructions`.
            Route::get('/workspace/ai', [TasksAiSettingsController::class, 'show'])
                ->name('app.workspace.ai');
            Route::post('/workspace/ai', [TasksAiSettingsController::class, 'update'])
                ->name('app.workspace.ai.store');

            // ── Reminders: the clock everybody shares ────────────────────
            // ⚠️ THE LAST TAB OF THE SETTINGS BAR, AND THE BAR WENT WITH IT.
            // These three numbers write `settings` rows, tenant-scoped, so an
            // admin's change is everybody's Monday — which is what every page
            // in this section is. Inside the `tenant.admin` group like its
            // neighbours; the controller then follows `?workspace=` on both
            // halves, so the section's switch points it at another company the
            // reader runs and the save lands there rather than in the
            // session's.
            Route::get('/workspace/reminders', [TasksReminderSettingsController::class, 'show'])
                ->name('app.workspace.reminders');
            Route::post('/workspace/reminders', [TasksReminderSettingsController::class, 'update'])
                ->name('app.workspace.reminders.store');

            // ── Payments: what it costs, and that nothing charges yet ────────
            // ⚠️ A TAB RATHER THAN A PARAGRAPH under the plan picker, which is
            // where this lived. Billing is its own subject and it is what
            // somebody arrives at this section looking for; a sentence at the
            // foot of another page is not something anybody navigates to.
            Route::get('/workspace/payments', [WorkspacePaymentsController::class, 'show'])
                ->name('app.workspace.payments');

            // ── The end of a workspace ───────────────────────────────────
            // ⚠️ NO PAGE OF ITS OWN ANY MORE. It was a third tab holding one
            // control, and a tab is a place you can arrive at by accident —
            // while the control it held is the one thing in this product with
            // no undo. It is a dialog opened from the row of the workspace
            // it would end, so the question and the company it is about are on
            // screen together and neither can be got to by mis-clicking a tab.
            //
            // ⚠️ NEITHER OF THESE DELETES ANYTHING. The first writes the date
            // the purge may run, the second clears it, and the workspace
            // works normally throughout — see App\Services\WorkspaceDeletion
            // for why a soft-deleted workspace is not on offer.
            Route::post('/workspace/{tenant}/delete', [WorkspaceDangerController::class, 'schedule'])
                ->whereNumber('tenant')
                ->name('app.workspace.delete');
            Route::post('/workspace/{tenant}/delete/cancel', [WorkspaceDangerController::class, 'cancel'])
                ->whereNumber('tenant')
                ->name('app.workspace.delete.cancel');
        });

        // ⚠️ OUTSIDE THE `tenant.admin` GROUP ABOVE, AND DELIBERATELY. Every
        // route in it acts ON a workspace, so requiring the tenant role is
        // the right question twice over — once about the active workspace
        // and again, in the controller, about the one in the payload. This one
        // has no workspace to ask about: it MAKES one, and whoever makes it
        // is its first admin by construction. Gating it on a role held in some
        // OTHER workspace would mean that somebody who works at a company as
        // a member cannot start a company of their own — and there was no other
        // way to get one, which is the gap this route closes. Registration
        // makes a personal workspace and stops; `TenantProvisioner::workspace()`
        // had a single caller, reached only by arriving over SSO.
        //
        // ⚠️ THE SEGMENT IS A WORD, and every `{tenant}` above is numeric, so
        // `/workspace/new` cannot be read as a tenant id.
        //
        // ⚠️ AND THE FORM IS NOW ON A PAGE OF THIS SECTION RATHER THAN ON THE
        // ACCOUNT TAB, which is only safe because the GET is ungated too. It
        // draws the section's own header with a workspace that does not
        // exist yet — the picker gains "Unnamed workspace", chosen, and the
        // name is open to be typed — so starting one reads as the thing every
        // other page here does rather than as a form filed under the reader's
        // photo and password. A member who runs no workspace at all sees
        // this page and nothing else in the section, which is the whole point:
        // it is the one page here that is not ABOUT a workspace.
        Route::get('/workspace/new', [TasksWorkspaceController::class, 'blank'])
            ->name('app.workspace.new');

        // ⚠️ TAKING AN INVITATION WITHOUT THE LINK, and it is ungated for the
        // same reason the create is: it acts on no workspace the reader is
        // in. The link is shown once and only its hash is stored, so a person
        // who missed the one redirect sign-in spends on it has nothing to go
        // back to — {@see \App\Services\Invitations::awaiting()} is why an
        // address-bound invitation may be listed and an unbound one never can.
        Route::post('/invitations/{invitation}/accept', [InvitationController::class, 'take'])
            ->whereNumber('invitation')
            ->name('app.invitation.take');
        Route::post('/invitations/{invitation}/decline', [InvitationController::class, 'decline'])
            ->whereNumber('invitation')
            ->name('app.invitation.decline');
        Route::post('/workspace/new', [TasksWorkspaceController::class, 'create'])
            ->name('app.workspace.create');

        // ⚠️ THE OLD TAB'S URLS, KEPT AS REDIRECTS AND NOTHING MORE. This
        // section lived at `/settings/workspace` until it outgrew the
        // settings bar, and those paths are in people's history, in bookmarks
        // and in every flash message this product has ever redirected to. A
        // GET that 404s reads as the feature having been removed.
        //
        // ⚠️ GETS ONLY. A POST cannot be redirected without losing its body,
        // and there is nothing outside this application that posts to them —
        // every form that did is in the views this commit rewrote.
        Route::redirect('/settings/workspace', '/workspace');
        Route::redirect('/settings/workspace/{any}', '/workspace')
            ->where('any', '.*');

        // ⚠️ AND THE TWO TABS THAT LEFT THE SETTINGS BAR FOR THIS SECTION.
        // `/settings/teams` in particular is the destination of three redirects
        // in this very file — the bare `/settings` and `/teams` both land on it
        // — so it is in muscle memory and in every link anybody has kept.
        Route::redirect('/settings/teams', '/workspace/teams');
        Route::redirect('/settings/ai', '/workspace/ai');
        // ⚠️ AND THE LAST TAB THAT BAR HAD. Reminders followed the other two
        // into the section, and the Settings rail item went with it.
        Route::redirect('/settings/reminders', '/workspace/reminders');

        // The Danger tab was a page for about a day. Its URL redirects to the
        // row the control lives in now.
        Route::redirect('/workspace/danger', '/workspace');
        // ⚠️ ONE ADMIN'S OWN PREFERENCES, and that is why neither of these
        // carries `,edit`: they change nothing anybody else can see, and a
        // view-only admin hears about the work assigned to them like everyone
        // else. The reader is the session's admin — there is deliberately no
        // admin id in the path or the payload.
        Route::get('/account/notifications', [TasksNotificationSettingsController::class, 'show'])
            ->name('app.account.notifications');
        Route::post('/account/notifications', [TasksNotificationSettingsController::class, 'update'])
            ->name('app.account.notifications.store');

        // ⚠️ PERSONAL TOO, so neither of these carries `,edit` either — the
        // paragraph above covers all four. What one admin is aiming to finish
        // in a day changes nothing anybody else can see.
        //
        // ⚠️ THE RESET IS ITS OWN POST, not a sentinel value in the form.
        // "Put me back on the instance default" is a different act from "store
        // these two numbers", and spelling it as a blank or a nought would
        // collide with the floor GoalSettingsRequest exists to enforce.
        Route::get('/account/goals', [TasksGoalSettingsController::class, 'show'])
            ->name('app.account.goals');
        Route::post('/account/goals', [TasksGoalSettingsController::class, 'update'])
            ->name('app.account.goals.store');
        Route::post('/account/goals/reset', [TasksGoalSettingsController::class, 'reset'])
            ->name('app.account.goals.reset');

        // ⚠️ PERSONAL TOO, and the paragraph above Goals covers these three as
        // well: how long this one reader's timer runs changes nothing anybody
        // else can see, so no `,edit`.
        //
        // ⚠️ AND ONE OF THE THREE VALUES BEHIND THEM DECIDES WHETHER A
        // COUNTDOWN WRITES INTO `task_time_entries` — the table TaskTimeService
        // calls "a claim about a named person's day". It is off until this
        // screen turns it on, which is why it is a stored preference rather
        // than an instance default: nobody's timesheet starts being written by
        // a deploy.
        Route::get('/account/focus', [TasksFocusSettingsController::class, 'show'])
            ->name('app.account.focus');
        Route::post('/account/focus', [TasksFocusSettingsController::class, 'update'])
            ->name('app.account.focus.store');
        Route::post('/account/focus/reset', [TasksFocusSettingsController::class, 'reset'])
            ->name('app.account.focus.reset');

        // Personal habits tracker on/off and play-money currency — beside
        // Focus, same posture (auth only, no `,edit`).
        Route::get('/account/habits', [TasksHabitSettingsController::class, 'show'])
            ->name('app.account.habits');
        Route::post('/account/habits', [TasksHabitSettingsController::class, 'update'])
            ->name('app.account.habits.store');

        // ⚠️ PERSONAL, LIKE FOCUS AND GOALS, so no `,edit` on either half. This
        // one does not even change what its reader may SEE — only how it is
        // drawn — and gating "the animation is too much for me" behind an edit
        // right would take it from the people most likely to need it.
        Route::get('/account/appearance', [TasksAppearanceSettingsController::class, 'show'])
            ->name('app.account.appearance');
        Route::post('/account/appearance', [TasksAppearanceSettingsController::class, 'update'])
            ->name('app.account.appearance.store');
        Route::post('/account/appearance/reset', [TasksAppearanceSettingsController::class, 'reset'])
            ->name('app.account.appearance.reset');

        // ⚠️ ONE ANSWER FROM THE AVATAR MENU, AND STILL THE WHOLE ROW. The
        // Theme row beside Language on every page posts here rather than to
        // the store above, because the store takes all five answers each time
        // and a menu row knows one: the action reads the other four back and
        // writes the set. Personal, like the three above, so `auth` and
        // nothing more — and it goes `back()`, like `/account/language`,
        // because a theme change that also moved you to Settings would be a
        // navigation nobody asked for.
        Route::post('/account/appearance/theme', [TasksAppearanceSettingsController::class, 'theme'])
            ->name('app.account.appearance.theme');

        // ⚠️ ORG-WIDE, LIKE TEAMS AND REMINDERS. It decides whether a billed
        // feature exists for everybody on this instance, so the POST carries
        // `,edit` where the four personal tabs deliberately do not. The GET
        // stays open to anybody who can read the product — the Teams tab's
        // posture: a viewer may see how the product is set up and is shown no
        // control that would be refused.
        //
        // ⚠️ THE API KEY IS NOT WRITTEN HERE. It is global and lives on
        // Settings › AI, encrypted at rest; this pair writes exactly
        // `ai_tasks_enabled` and `ai_tasks_instructions`.

        // Email to task — one tab, two audiences. See
        // dev-docs/modules/tasks/email-to-task.md.
        //
        // ⚠️ THE READ MINTS. Opening this page issues the reader's own address
        // if they have never had one, which is a write inside a GET and is the
        // shape TaskSpaceService::personalFor() already has on every rail
        // render: idempotent, keyed by the SESSION's admin id, carrying no
        // payload a caller could aim, and creating nothing anybody else can
        // see. The GET-CSRF this product guards against is a write an attacker
        // can DIRECT; a forged load of this page mints the victim their own
        // secret, which the attacker cannot read. It mints nothing at all on an
        // instance with no mailbox configured.
        Route::get('/account/email', [TasksMailSettingsController::class, 'show'])
            ->name('app.account.email');

        // ⚠️ NO `,edit` ON EITHER OF THESE TWO, like Goals, Focus, Appearance,
        // New tasks and the calendar feeds above. Both are keyed by the
        // SESSION's admin id — neither payload carries an admin id at all — and
        // what they change is one row nobody else can see: the secret half of an
        // address that answers into the reader's OWN personal space and nowhere
        // else. A view-only admin is assigned work like everybody else and
        // forwards mail about it like everybody else; gating these would leave
        // them the one person who cannot rotate their own secret after handing
        // it out by mistake, which is the wrong way round for a control over
        // their own data. `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
        // `ModuleWritesRequireEditTest` both record why.
        //
        // ⚠️ AND THE REGENERATE IS ITS OWN POST, not a value in the switch's
        // form. "Give me a new address" and "stop accepting mail" are two
        // decisions — the service deliberately refuses to fold them together —
        // and one form with two buttons would make the first of them the one
        // Enter presses.
        Route::post('/account/email/regenerate', [TasksMailSettingsController::class, 'regenerate'])
            ->name('app.account.email.regenerate');
        Route::post('/account/email/enabled', [TasksMailSettingsController::class, 'enabled'])
            ->name('app.account.email.enabled');

        // The product's mailbox used to be written from here, superadmin-gated
        // on this one POST under everybody's tab. It is /system/mailbox now.


        // Calendar feeds — the addresses a third-party calendar subscribes to.
        //
        // ⚠️ NO `,edit` GATE, like Notifications and Goals beside it: every row
        // belongs to the signed-in admin and answers with that admin's own
        // access, so a view-only admin subscribes to their own week like
        // everybody else. `TaskRouteGuardTest::VIEW_LEVEL_WRITES` records why.
        //
        // ⚠️ THE FEED ITSELF IS NOT HERE. It is registered above this group,
        // unauthenticated, because a calendar client cannot log in.
        Route::get('/account/calendar-feeds', [TasksCalendarFeedController::class, 'show'])
            ->name('app.account.calendar-feeds');
        Route::post('/account/calendar-feeds', [TasksCalendarFeedController::class, 'store'])
            ->name('app.account.calendar-feeds.store');
        // ⚠️ `whereNumber`, so a stray /account/calendar-feeds/abc is a
        // router 404 rather than a controller asked to act on feed 0. It is NOT
        // about shadowing: `{feed}`, `{feed}/regenerate` and `{feed}/delete` are
        // three different path DEPTHS, and no order between them can make one
        // match another's URI.
        Route::post('/account/calendar-feeds/{feed}', [TasksCalendarFeedController::class, 'update'])
            ->whereNumber('feed')
            ->name('app.account.calendar-feeds.update');
        Route::post('/account/calendar-feeds/{feed}/regenerate', [TasksCalendarFeedController::class, 'regenerate'])
            ->whereNumber('feed')
            ->name('app.account.calendar-feeds.regenerate');
        Route::post('/account/calendar-feeds/{feed}/delete', [TasksCalendarFeedController::class, 'destroy'])
            ->whereNumber('feed')
            ->name('app.account.calendar-feeds.delete');

        // Google Calendar — the other direction, on the same tab: the events
        // this product READS, where the feeds above are what it writes.
        //
        // ⚠️ NO `,edit` GATE, like the feeds above: a reader's own meetings are
        // seen by nobody else, and a view-only admin has a calendar like
        // everybody else. `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
        // `ModuleWritesRequireEditTest` both record why.
        //
        // ⚠️ `connect` IS A GET BECAUSE IT ONLY REDIRECTS, and `callback` is a
        // GET because GOOGLE DECIDES IT IS. The CSRF check reaches neither:
        // `isReading()` exempts a GET, and `SameSite=Lax` lets a top-level
        // navigation carry the session — so the callback's safety rests
        // entirely on the `state` nonce minted by connect and burned on first
        // use. Without it, a link could attach the sender's Google account to a
        // signed-in admin's calendar. See GoogleCalendarOAuth.
        Route::get('/account/google-calendar/connect', [TasksGoogleCalendarController::class, 'connect'])
            ->name('app.account.google-calendar.connect');
        Route::get('/account/google-calendar/callback', [TasksGoogleCalendarController::class, 'callback'])
            ->name('app.account.google-calendar.callback');
        Route::post('/account/google-calendar/disconnect', [TasksGoogleCalendarController::class, 'disconnect'])
            ->name('app.account.google-calendar.disconnect');
        // ⚠️ THROTTLED ON ITS OWN PREFIX: a bare `throttle:N,1` keys on the
        // user id alone, so every bare-throttled route shares one bucket. The
        // same prefix on the API mirror makes web + API one budget.
        Route::post('/account/google-calendar/refresh', [TasksGoogleCalendarController::class, 'refresh'])
            ->middleware('throttle:10,1,google-refresh')
            ->name('app.account.google-calendar.refresh');
        Route::post('/account/google-calendar/calendars', [TasksGoogleCalendarController::class, 'calendars'])
            ->name('app.account.google-calendar.calendars');

        // ⚠️ THE TWO ROUTES THE CHIP STOPPED BEING A LINK FOR. A Google event
        // on the grid used to be an `<a>` to calendar.google.com, so every
        // question a reader has about a meeting — who else is coming, what it
        // is about, where the call is — cost them the month they were reading.
        // The first of these answers all of that from the cache the grid is
        // already drawn from; Google is still one row on the menu away.
        //
        // ⚠️ THE ID IS A QUERY PARAMETER, NOT A PATH SEGMENT. Google's ids
        // carry `_` and a whole `_R20260826T090000` tail on a recurring
        // instance, and a `where()` pattern here would be this product's guess
        // at somebody else's format — wrong once and one kind of meeting can
        // never be opened. See GoogleCalendarController::eventId().
        Route::get('/account/google-calendar/event', [TasksGoogleCalendarController::class, 'event'])
            ->name('app.account.google-calendar.event');
        Route::post('/account/google-calendar/event/hide', [TasksGoogleCalendarController::class, 'hideEvent'])
            ->name('app.account.google-calendar.event.hide');

        // Subscribed calendars — the same direction as Google above, over an
        // address instead of an account: iCloud, Outlook, Fastmail, anything
        // that publishes `.ics`. Needs nothing configured on the instance.
        //
        // ⚠️ NO `,edit` GATE, like everything else on this tab: a reader's own
        // calendar is seen by nobody else. Both write-gate allowlists carry the
        // reason — `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
        // `ModuleWritesRequireEditTest`.
        //
        // ⚠️ EVERY ONE IS A POST, INCLUDING REFRESH. The CSRF check exempts a
        // GET, and `store` is the one route in the product that makes this
        // instance fetch an address somebody else chose — as a GET it would be
        // a one-click way to aim our outbound requests, past that check
        // entirely. What is fetched is still bounded by OutboundUrlGuard
        // either way.
        // ⚠️ ONE BUDGET FOR ALL FOUR, shared with the API mirror by prefix: a
        // store or a re-show fetches a stranger's server, and `mayRefresh()`
        // only limits a row, not a script that makes new ones.
        Route::middleware('throttle:10,1,calendar-subscriptions')->group(function (): void {
            Route::post('/account/calendar-subscriptions', [TasksCalendarSubscriptionController::class, 'store'])
                ->name('app.account.calendar-subscriptions.store');
            // ⚠️ `whereNumber`, so a stray /calendar-subscriptions/abc is a router
            // 404 rather than a controller asked to act on subscription 0.
            Route::post('/account/calendar-subscriptions/{subscription}', [TasksCalendarSubscriptionController::class, 'update'])
                ->whereNumber('subscription')
                ->name('app.account.calendar-subscriptions.update');
            Route::post('/account/calendar-subscriptions/{subscription}/refresh', [TasksCalendarSubscriptionController::class, 'refresh'])
                ->whereNumber('subscription')
                ->name('app.account.calendar-subscriptions.refresh');
            Route::post('/account/calendar-subscriptions/{subscription}/delete', [TasksCalendarSubscriptionController::class, 'destroy'])
                ->whereNumber('subscription')
                ->name('app.account.calendar-subscriptions.delete');
        });

        // ⚠️ PERSONAL LIKE THE TWO ABOVE, and ungated for the same reason:
        // what a reader's own quick-add box starts out holding is seen by
        // nobody else, and a view-only admin who files tasks into their own
        // space has as much right to a default as anybody. The reset is its own
        // POST, the split the goals routes make just above.
        Route::get('/account/new-tasks', [TasksComposeSettingsController::class, 'show'])
            ->name('app.account.new-tasks');
        Route::post('/account/new-tasks', [TasksComposeSettingsController::class, 'update'])
            ->name('app.account.new-tasks.store');
        Route::post('/account/new-tasks/reset', [TasksComposeSettingsController::class, 'reset'])
            ->name('app.account.new-tasks.reset');

        // ⚠️ REMINDERS IS IN THE WORKSPACE SECTION'S GROUP ABOVE. It sat here
        // as the last tab of the Settings bar, gated by hand; the old path
        // redirects beside /settings/teams and /settings/ai.

        // ⚠️ SUPERADMIN, AND NOTHING NARROWER COULD DO IT. This is the one read in
        // the product that is NOT access-scoped: it counts every space on the
        // instance, including the private ones its reader cannot open, because
        // "is anybody using this product" cannot be answered from inside one
        // person's view of it. A module permission could not gate it either —
        // superadmins hold every grant without being given one, so `,edit`
        // would hand the page to every editor.
        //
        // What it returns is counts, dates and the names of colleagues. No
        // space name, no task title, no id: see TaskUsageReport.
        //
        // ⚠️ AND IT DOES NOT SEED. This group's third middleware is
        // ⚠️ THE SYSTEM SECTION: THE PRODUCT'S OWN SCREENS, SUPERADMIN-ONLY AS
        // A GROUP. The gate is on the group, not remembered per route, so a
        // page added here tomorrow is gated by being here. What it is being
        // used for, and what it is costing — across every workspace, which
        // is exactly what a customer must never see once billing lands.
        //
        // SeedTasksDemoSpace fires on any authenticated non-XHR GET and hands a
        // reader who has never been here a private space full of example
        // tasks. On every other page that is the point. Here it means the one
        // screen that answers "is anybody using this product" CREATES USE and
        // then counts it: a superadmin who arrives by bookmark reads a first
        // report with spaces, tasks and people_active each one higher than the
        // truth, because of the visit.
        Route::middleware(['superadmin', \App\Http\Middleware\DenyPaneSession::class])
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->prefix('system')
            ->group(function () {
                // ⚠️ FIRST IN THE GROUP, BECAUSE `/system` IS THE BARE PREFIX
                // AND EVERY ROUTE BELOW IT IS A LONGER PATH. Ten pages used to
                // live under this prefix with no index between them, so
                // arriving here was the rail or a bookmark, never a screen
                // that said whether anything needed a superadmin at all. It
                // MUST sit inside this group and not beside it: the group's
                // gate is `superadmin`, and its second, easy-to-miss
                // middleware line is what keeps this landing page from being
                // the very thing it reports on — see the comment above the
                // group, and SystemOverviewController's own class header.
                Route::get('/', [SystemOverviewController::class, 'show'])
                    ->name('app.system.overview');
                Route::get('/usage', [TasksUsageController::class, 'show'])
                    ->name('app.system.usage');
                // ⚠️ EVERY ACCOUNT IN THE PRODUCT, AND THE TWO THINGS A
                // SUPERADMIN MAY DO TO ONE. `users.is_active` was read by four
                // gates — sign-in, passkeys, the password reset and the
                // directory — and written by no request at all, so suspending
                // somebody meant a shell on the production database. Gated by
                // being here, like every page in this section.
                Route::get('/users', [TasksSystemUsersController::class, 'show'])
                    ->name('app.system.users');
                // ⚠️ ONE ACCOUNT, WHOLE — the three tickets a superadmin
                // actually gets. Registered above the two POSTs on purpose:
                // nothing here shadows them (they carry their own verbs in the
                // path), and reading the section top-down should meet the page
                // before the things it can do.
                Route::get('/users/{user}', [TasksSystemUsersController::class, 'person'])
                    ->whereNumber('user')
                    ->name('app.system.users.person');
                Route::post('/users/{user}/suspend', [TasksSystemUsersController::class, 'suspend'])
                    ->whereNumber('user')
                    ->name('app.system.users.suspend');
                // ⚠️ NO GRACE PERIOD, unlike a workspace's deletion — that
                // one waits seven days because an admin is deciding for other
                // people. `App\Services\AccountDeletion` spans every tenant
                // and proves it, which is the rule AGENTS.md states for erasure.
                Route::post('/users/{user}/delete', [TasksSystemUsersController::class, 'destroy'])
                    ->whereNumber('user')
                    ->name('app.system.users.delete');
                // ⚠️ ONE ROUTE, FIVE VERBS IN THE BODY — the same shape
                // `suspend()`'s own docblock states the case for, harder here:
                // clearing a second factor, clearing passkeys, ending every
                // session and flipping the superadmin flag in either direction
                // share their refusals, their audit shape and their answer far
                // more than a route per verb would ever keep in step. See
                // `SystemUsersController::recovery()`.
                Route::post('/users/{user}/recovery', [TasksSystemUsersController::class, 'recovery'])
                    ->whereNumber('user')
                    ->name('app.system.users.recovery');
                // The not-for-profit waiver queue: read over reporting, decided
                // through provisioning, the proof streamed from the private disk.
                Route::get('/non-profits', [SystemNonprofitsController::class, 'show'])
                    ->name('app.system.nonprofits');
                Route::post('/non-profits/{tenant}/grant', [SystemNonprofitsController::class, 'grant'])
                    ->whereNumber('tenant')
                    ->name('app.system.nonprofits.grant');
                Route::post('/non-profits/{tenant}/refuse', [SystemNonprofitsController::class, 'refuse'])
                    ->whereNumber('tenant')
                    ->name('app.system.nonprofits.refuse');
                Route::get('/non-profits/{tenant}/proof', [SystemNonprofitsController::class, 'proof'])
                    ->whereNumber('tenant')
                    ->name('app.system.nonprofits.proof');
                // ⚠️ WHAT AN ERASURE LEAVES BEHIND. A board whose every member
                // was deleted is reachable by nobody and listed nowhere else in
                // the product — no error, no owner, no bin it can be drawn in,
                // because the bin is drawn from the boards a reader can reach.
                // See App\Services\OrphanedSpaces for the four ways in.
                Route::get('/spaces', [SystemSpacesController::class, 'show'])
                    ->name('app.system.spaces');
                // ⚠️ REFUSED FOR A BOARD WHOSE PEOPLE ARE MERELY SUSPENDED, in
                // the controller and not only in the markup: a suspension keeps
                // every row so that lifting it puts somebody back exactly where
                // they were, and that board is one somebody comes back to.
                Route::post('/spaces/{space}/trash', [SystemSpacesController::class, 'trash'])
                    ->where('space', SpacePath::PATTERN)
                    ->name('app.system.spaces.trash');
                // ⚠️ WHAT AN ERASURE LEAVES BEHIND, ONE FLOOR UP. A workspace
                // whose every member has been deleted or suspended is reachable
                // by nobody, and nobody can wind it up either: every route that
                // would carries `tenant.admin` and there is no admin left to
                // hold it. See App\Services\OrphanedWorkspaces.
                Route::get('/workspaces', [SystemWorkspacesController::class, 'show'])
                    ->name('app.system.workspaces');
                // ⚠️ IT SCHEDULES RATHER THAN DELETES, which is the product's
                // own shape for this: `tenants.delete_after` is a deadline, the
                // workspace goes on working until it, and PurgeWorkspaces is
                // the only thing that ever issues the DELETE.
                // ⚠️ NUMERIC, WHICH IS WHAT KEEPS `/system/workspaces/picker`
                // reachable below. The picker is a literal segment under the
                // same prefix, so without `whereNumber` this rule would eat it
                // — and the failure would be silent rather than a 404: the
                // picker's caller swallows a failed fetch into an empty list.
                Route::get('/workspaces/{tenant}', [SystemWorkspacesController::class, 'workspace'])
                    ->whereNumber('tenant')
                    ->name('app.system.workspaces.workspace');
                Route::post('/workspaces/{tenant}/schedule', [SystemWorkspacesController::class, 'schedule'])
                    ->whereNumber('tenant')
                    ->name('app.system.workspaces.schedule');
                // ⚠️ AND THE ONLY PLACE THE CLOCK CAN BE STOPPED. The
                // workspace's own danger page can, and asks `tenant.admin` to
                // do it — which an empty workspace has nobody to satisfy.
                Route::post('/workspaces/{tenant}/cancel', [SystemWorkspacesController::class, 'cancel'])
                    ->whereNumber('tenant')
                    ->name('app.system.workspaces.cancel');
                // What the Usage page's workspace picker offers, as JSON,
                // asked for again as somebody types into it. Gated by being
                // here: it names every customer and the address each personal
                // workspace signed up with.
                //
                // ⚠️ IT MOVED UNDER `/picker` when the page above took the bare
                // path. One `data-endpoint` in usage-body.blade.php names it;
                // workspace-select.js reads that attribute rather than a path
                // of its own.
                Route::get('/workspaces/picker', [TasksUsageController::class, 'workspaces'])
                    ->name('app.system.workspaces.picker');
                // Read over the reporting role: it answers for the product,
                // not for the workspaces the reader happens to be in.
                Route::get('/ai-usage', [TasksAiUsageController::class, 'show'])
                    ->name('app.system.ai_usage');
                // Where forwarded mail arrives for everybody, and what the
                // poller found there. The one settings form in this section.
                Route::get('/mailbox', [TasksSystemMailboxController::class, 'show'])
                    ->name('app.system.mailbox');
                Route::post('/mailbox', [TasksSystemMailboxController::class, 'save'])
                    ->name('app.system.mailbox.save');
                // The tail of the application log, rendered.
                Route::get('/log', [TasksSystemLogController::class, 'show'])
                    ->name('app.system.log');
                // ⚠️ AND THE ONE WRITE ON IT. The log is the one place a secret
                // can land by accident — a bound query parameter, a bearer
                // token in a dumped request — and until now the only way to
                // remove one was a shell on the production host: the page that
                // showed the accident had no way to end it. It truncates rather
                // than unlinks; see the controller for why that distinction is
                // the whole of it.
                Route::post('/log/purge', [TasksSystemLogController::class, 'purge'])
                    ->name('app.system.log.purge');
                // ⚠️ WHAT THE OTHER PAGES IN THIS SECTION DID. Nine verbs here
                // are irreversible or near it and none of them left a trace —
                // the sharpest being the purge directly above, which recorded
                // itself in the file it had just emptied. No write of its own,
                // deliberately: there is nothing on this page to acknowledge,
                // hide or delete. See App\Services\SystemAudit.
                Route::get('/audit', [SystemAuditController::class, 'show'])
                    ->name('app.system.audit');
                // Bug reports from signed-in people. Before Jobs — the queue of
                // things a person filed, not background health.
                Route::get('/bugs', [SystemBugReportsController::class, 'show'])
                    ->name('app.system.bugs');
                Route::get('/bugs/{id}', [SystemBugReportsController::class, 'showOne'])
                    ->whereNumber('id')
                    ->name('app.system.bugs.show');
                Route::post('/bugs/{id}/resolve', [SystemBugReportsController::class, 'resolve'])
                    ->whereNumber('id')
                    ->name('app.system.bugs.resolve');
                Route::post('/bugs/{id}/archive', [SystemBugReportsController::class, 'archive'])
                    ->whereNumber('id')
                    ->name('app.system.bugs.archive');
                Route::delete('/bugs/{id}', [SystemBugReportsController::class, 'destroy'])
                    ->whereNumber('id')
                    ->name('app.system.bugs.destroy');
                Route::get('/bugs/{id}/attachments/{index}', [SystemBugReportsController::class, 'attachment'])
                    ->whereNumber('id')
                    ->whereNumber('index')
                    ->name('app.system.bugs.attachment');
                // ⚠️ WHETHER THE BACKGROUND HALF OF THE PRODUCT IS RUNNING AT
                // ALL. The Log page above answers "what went wrong"; a
                // scheduler that is not running writes nothing to a log and a
                // queue with no worker raises nothing, so for those two
                // failures the healthy screen and the broken one were the same
                // screen. Twelve commands run nightly and nothing recorded that
                // any of them had.
                Route::get('/jobs', [SystemJobsController::class, 'show'])
                    ->name('app.system.jobs');
                // ⚠️ THE ID IS IN THE BODY, NOT THE PATH. A failed job's uuid
                // is not a resource anybody navigates to — there is no page for
                // one — and putting it in the path would invite a GET that
                // retried it, which is a side-effecting operation behind a link
                // a browser may prefetch.
                Route::post('/jobs/retry', [SystemJobsController::class, 'retry'])
                    ->name('app.system.jobs.retry');
                Route::post('/jobs/forget', [SystemJobsController::class, 'forget'])
                    ->name('app.system.jobs.forget');
                // Which desktop and phone installs are signed in, on which
                // build — see App\Services\System\AppInstalls.
                Route::get('/apps/{kind}', [SystemAppsController::class, 'show'])
                    ->where('kind', 'desktop|mobile')
                    ->name('app.system.apps');
            });

        // Where the two lived until 2026-09-02, as the last tabs of Settings.
        // Bookmarks still work; nothing new points here. The gate is on the
        // destination, so the redirect itself needs none.
        Route::get('/settings/usage', '\Illuminate\Routing\RedirectController')
            ->defaults('destination', '/system/usage')
            ->defaults('status', 302);
        Route::get('/settings/ai-usage', '\Illuminate\Routing\RedirectController')
            ->defaults('destination', '/system/ai-usage')
            ->defaults('status', 302);

        // ⚠️ READING THE BIN IS A VIEW-LEVEL ACT, so no `,edit`. Everything
        // listed is a task this reader could already see before it was deleted,
        // scoped through the same visibleTo() as every other read — a deleted
        // SPACE is invisible, so its tasks never appear here for anybody.
        // RESTORING is the write, and it is gated below.
        Route::get('/trash', [TasksTrashController::class, 'index'])
            ->name('app.trash');

        // Where Teams used to live. Bookmarks and the links already in people's
        // notes still work; nothing new points here. GET only — see above.
        Route::get('/teams', '\Illuminate\Routing\RedirectController')
            // ⚠️ NO `/tasks` PREFIX. The module was served under one inside Sentient
            // OS; this product serves from the root, so the bare Settings link
            // redirected to an address nothing answers — a 302 into a 404.
            ->defaults('destination', '/workspace/teams')
            ->defaults('status', 302)
                ->name('app.teams.index');

        Route::get('/search', [TasksSearchController::class, 'index'])
            ->name('app.search');
        // The same search, for the modal that opens over whatever page the
        // reader is on. A read, scoped exactly like the page it mirrors.
        Route::get('/search/results', [TasksSearchController::class, 'results'])
            ->name('app.search.results');
        // What the modal's two picking pills may offer — the people and the
        // boards this reader can see. A read, fetched once when the box is first
        // opened rather than rendered into a partial the layout includes on
        // every page in the product.
        Route::get('/search/facets', [TasksSearchController::class, 'facets'])
            ->name('app.search.facets');
        // Every note the reader can see, across every workspace — see
        // dev-docs/2026-09-23-notes-page.md. ⚠️ ABOVE /notes/{note}/open and
        // /notes/{note}/card, and it must stay a literal ahead of both: this
        // is `Chrome::REACT_EXACT`, not `REACT` (D5 of that plan), because
        // `REACT` matches by prefix and would also claim those two.
        Route::get('/notes', [TasksNoteController::class, 'index'])
            ->middleware('workspace.lens')
            ->name('app.notes');

        // The daily note (D1 of dev-docs/2026-10-29-daily-note.md). Both REDIRECT AND WRITE
        // NOTHING: to the day's note when it exists, else to the notes composer pre-seeded
        // for the day. Not Inertia entries, so neither joins `Chrome::REACT`.
        // ⚠️ ABOVE /notes/{note}/… and the segment is literal, for the reason /notes/{note}/open gives.
        Route::get('/notes/today', [TasksNoteController::class, 'today'])
            ->name('app.notes.today');
        Route::get('/notes/day/{day}', [TasksNoteController::class, 'day'])
            ->where('day', '\d{4}-\d{2}-\d{2}')
                ->name('app.notes.day');

        // ⚠️ ABOVE /tasks/{space}, AND THE SEGMENT IS LITERAL. `whereNumber`
        // on that rule means "notes" would not match it today — but a rule that
        // only works because of somebody else's constraint breaks the day the
        // constraint is relaxed, and the order costs nothing.
        //
        // The product's one stable link to a NOTE, the counterpart of
        // /tasks/items/{task}/open: a note is a panel beside its board's list
        // rather than a page, so a mention email needs something that resolves
        // an id to a place. A GET that redirects and writes nothing.
        Route::get('/notes/{note}/open', [TasksNoteController::class, 'open'])
            ->whereNumber('note')
                ->name('app.notes.open');

        // The note as a file (.md, or a zip with the attachments it names),
        // and a shelf as a zip — plain downloads, read-gated like `open`.
        Route::get('/notes/{note}/download', [TasksNoteController::class, 'download'])
            ->whereNumber('note')
                ->name('app.notes.download');
        Route::get('/notes/folders/{folder}/download', [TasksNoteController::class, 'downloadFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folder-download');

        // The same note, as a PANEL instead of a place: the post-it a press on
        // a note opens on the front page and in a search result. A GET that
        // writes nothing and needs no `,edit` — a viewer on the board is handed
        // a post-it with no editor in it, and `update()` refuses regardless.
        //
        // ⚠️ LITERAL AND ABOVE /tasks/{space} for the reason the rule above
        // gives, and it must also sit above /tasks/notes/{note}/update and its
        // siblings for nothing at all — they are POSTs. It is here so the two
        // ways to resolve a note id read as one pair.
        Route::get('/notes/{note}/card', [TasksNoteController::class, 'card'])
            ->whereNumber('note')
                ->name('app.notes.card');
        // A note's History (D2): reads, view rights. Restore is with the writes.
        Route::get('/notes/{note}/versions', [\App\Http\Controllers\NoteVersionController::class, 'index'])
            ->whereNumber('note')
                ->name('app.notes.versions');
        Route::get('/notes/{note}/versions/{version}', [\App\Http\Controllers\NoteVersionController::class, 'show'])
            ->whereNumber(['note', 'version'])
                ->name('app.notes.versions.show');
        // Presence and fresh text (D5): view rights, a POST that writes only the cache.
        Route::post('/notes/{note}/presence', [\App\Http\Controllers\NotePresenceController::class, 'ping'])
            ->whereNumber('note')
                ->name('app.notes.presence');
        // A ticket for the live room of a note body or a task description (collaborative-editing
        // plan §5.2): view rights get `ro`, edit rights `rw`; the grant rule is the controller's.
        Route::post('/notes/{note}/collab-ticket', [\App\Http\Controllers\CollabTicketController::class, 'note'])
            ->whereNumber('note')->middleware('throttle:60,1')
                ->name('app.notes.collab-ticket');
        Route::post('/items/{task}/collab-ticket', [\App\Http\Controllers\CollabTicketController::class, 'task'])
            ->whereNumber('task')->middleware('throttle:60,1')
                ->name('app.items.collab-ticket');
        // Note templates (D3): the web's list, per workspace. Writes are with the writes.
        Route::get('/notes/templates', [\App\Http\Controllers\NoteTemplateController::class, 'index'])
            ->name('app.notes.templates');

        // A task as a page of its own — the third way to look at one, beside
        // the side drawer and the centred panel.
        //
        // ⚠️ ABOVE /tasks/{space}, AND THE SEGMENT IS LITERAL, for the reason
        // the notes rule above gives: `whereNumber` on that rule means "t"
        // would not match it today, but a rule that only works because of
        // somebody else's constraint breaks the day the constraint is relaxed.
        //
        // ⚠️ SHORT ON PURPOSE. This URL is meant to be pasted into a chat, and
        // /tasks/items/{id}/open — the product's long-standing stable link — now
        // redirects here rather than dropping the reader on a board.
        Route::get('/t/{task}', [TasksTaskController::class, 'page'])->whereNumber('task')
            ->name('app.task.page');

        // Time blocks — a personal claim on a stretch of one day, sitting
        // beside the deadline chip rather than inside it. See
        // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
        //
        // ⚠️ NO `,edit` ON ANY OF THE FIVE, like the pins, the goals tab and
        // the Google account above: TaskTimeBlockService scopes every read
        // and write to `WHERE user_id = ?`, so a block is the caller's own
        // regardless of role — a viewer-role admin plans their own reading
        // exactly as an editor does. `TaskRouteGuardTest::VIEW_LEVEL_WRITES`
        // and `ModuleWritesRequireEditTest` both carry the reason.
        //
        // ⚠️ ABOVE /tasks/{space}, AND THE FIRST SEGMENT IS LITERAL, for the
        // reason the notes and task-page rules just above give: `whereNumber`
        // on that rule means "blocks" would not match it today, but an order
        // that only works because of somebody else's constraint breaks the
        // day that constraint is relaxed.
        //
        // ⚠️ {block} IS NOT ROUTE-MODEL-BOUND. TimeBlockController passes the
        // raw id through — TaskTimeBlockService::ownBlockOrFail() matches the
        // id AND the owner in one query, the single gate every one of these
        // relies on, and binding to the model here would 404 a missing id
        // without ever checking the owner of one that exists.
        Route::post('/blocks', [TasksTimeBlockController::class, 'store'])
            ->name('app.blocks.store');
        Route::post('/blocks/{block}/move', [TasksTimeBlockController::class, 'move'])
            ->whereNumber('block')
            ->name('app.blocks.move');
        Route::post('/blocks/{block}/resize', [TasksTimeBlockController::class, 'resize'])
            ->whereNumber('block')
            ->name('app.blocks.resize');
        Route::post('/blocks/{block}/complete', [TasksTimeBlockController::class, 'complete'])
            ->whereNumber('block')
            ->name('app.blocks.complete');
        Route::post('/blocks/{block}/delete', [TasksTimeBlockController::class, 'destroy'])
            ->whereNumber('block')
            ->name('app.blocks.delete');

        // Repeating time blocks — "Deep work, weekdays 9–11". See
        // dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
        //
        // ⚠️ NO `,edit` ON ANY OF THE THREE, the five above it for its reason:
        // TaskTimeBlockRecurrenceService scopes every read and write to
        // `WHERE user_id = ?`, so a series is the caller's own regardless of
        // role — an admin who may plan a morning may repeat it.
        //
        // ⚠️ THE `repeat` RULE SITS WITH THE BLOCK ROUTES because its subject
        // is `{block}`, while what it CREATES is a rule — which is why its
        // handler is the recurrence controller and not the block one.
        //
        // ⚠️ NEITHER ID IS ROUTE-MODEL-BOUND, the block rules' own reason:
        // implicit binding would 404 a missing id without ever checking the
        // owner of one that exists.
        //
        // ⚠️ AND THERE IS NO `scope` PARAM ON THE BLOCK DELETE ABOVE. "Just
        // this block" is that endpoint, unchanged; "the whole series" is the
        // rule delete below. TimeBlockRecurrenceController's docblock carries
        // the full argument.
        Route::post('/blocks/{block}/repeat', [TasksTimeBlockRecurrenceController::class, 'store'])
            ->whereNumber('block')
            ->name('app.blocks.repeat');
        // ⚠️ NO `/tasks` PREFIX, AND THESE TWO WERE THE ONLY ROUTES IN THE FILE
        // THAT STILL CARRIED ONE. The module was moved to the root of its own
        // product — `/blocks`, `/items`, `/plan` — and these were left behind
        // at `/tasks/block-recurrences/...`, which is nowhere: web/menu/row.ts
        // posts to `/block-recurrences/{rule}/update` and `/delete`, so editing
        // a repeating time block and stopping a series were a 404 for every
        // reader. Measured against `route:list`, which is what named the two.
        Route::post(
            '/block-recurrences/{rule}/update',
            [TasksTimeBlockRecurrenceController::class, 'update']
        )
            ->whereNumber('rule')
            ->name('app.block_recurrences.update');
        Route::post(
            '/block-recurrences/{rule}/delete',
            [TasksTimeBlockRecurrenceController::class, 'destroy']
        )
            ->whereNumber('rule')
            ->name('app.block_recurrences.delete');

        Route::get('/spaces/{space}', [TasksSpaceController::class, 'show'])->where('space', SpacePath::PATTERN)
            ->name('app.show');
        Route::get('/spaces/{space}/settings', [TasksSpaceSettingsController::class, 'show'])->where('space', SpacePath::PATTERN)
            ->name('app.settings.index.space');

        // Reads that answer JSON
        Route::get('/items/{task}', [TasksTaskController::class, 'show'])->whereNumber('task')
            ->name('app.items');
        // Which boards the quick-add box may file into, and the reader's own.
        //
        // ⚠️ NO `,edit`, and the list is narrowed instead: the answer already
        // holds only boards this admin may write in, so a view-only reader is
        // told "nowhere" rather than refused. Gating the route would make the
        // box fail with a 403 where it should say what it cannot do.
        //
        // ⚠️ A GET THAT DOES NOT WRITE, unlike /tasks/mine above it. The
        // personal space is LOOKED UP here, never created — see
        // SpaceController::quickAddBoards().
        Route::get('/quick-add/boards', [TasksSpaceController::class, 'quickAddBoards'])
            ->name('app.quick-add.boards');
        // The reader's OWN finished tasks that match what they are typing, for
        // quick add. A read, so no `,edit`; empty when they switched it off.
        Route::get('/quick-add/suggestions', [TasksSpaceController::class, 'quickAddSuggestions'])
            ->name('app.quick-add.suggestions');
        Route::get('/spaces/{space}/assignable', [TasksSpaceController::class, 'assignable'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.assignable');

        // What the `/` picker inside a note offers: this board's tasks and its
        // other notes, grouped. A read, so no `,edit`, though a reader who
        // cannot write on the board never sees the box.
        Route::get('/spaces/{space}/notes/link-options', [TasksNoteController::class, 'linkOptions'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.link-options');
        // One board's sections, labels and assignable people in a single
        // answer. Three round trips would be three chances for the quick-add
        // menu to filter against the board before last — all three are resolved
        // against ONE board and all three change together when it does.
        Route::get('/spaces/{space}/quick-add', [TasksSpaceController::class, 'quickAdd'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.quick-add.space');

        // What a label menu on one ROW may offer: this space's own labels plus
        // the org-wide ones, which is exactly the allowlist
        // TaskService::setLabels() builds. My tasks is the page that needs it —
        // its own vocabulary is every board the reader can see, which is right
        // for a filter panel and wrong for a menu on one task.
        Route::get('/spaces/{space}/labels', [TasksSpaceController::class, 'labels'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.labels.index');

        // Time logged against a task. The entry route is keyed by the entry
        // and resolves its task through the visibility scope first, so an
        // entry id on an invisible task answers 404 like every other id here.
        //
        // Gated like `complete` and `comments`: the module's `,edit` middleware
        // says this admin may write in Tasks at all — and it accepts the legacy
        // bare key, so it is not as narrow as it reads — while WHICH write they
        // may make is the space role, and TaskTimeService decides that. Logging
        // your own time needs comment rights there, not edit.
        Route::post('/items/{task}/time', [TasksTaskController::class, 'logTime'])
            ->whereNumber('task')
                ->name('app.items.time');
        Route::post('/time/{entry}/delete', [TasksTaskController::class, 'deleteTime'])
            ->whereNumber('entry')
                ->name('app.time.delete');

        // The running clock. Gated exactly like `time` above and for the same
        // reason: the module's `,edit` says this admin may write in Tasks at
        // all, and TaskTimeService decides that timing your own work needs
        // comment rights on the board rather than edit.
        //
        // ⚠️ STOP AND DISCARD CARRY NO TASK ID, because the run knows which
        // task it is on and one admin has at most one. An id in the path would
        // be a second opinion about the same fact, free to disagree with the
        // row — and the only thing it could add is a way to stop somebody
        // else's clock.
        Route::post('/items/{task}/timer/start', [TasksTaskController::class, 'startTimer'])
            ->whereNumber('task')
                ->name('app.items.timer.start');
        // ⚠️ PAUSE AND RESUME CARRY NO TASK ID EITHER, for the same reason as
        // stop and discard just below: the run knows which task it is on.
        Route::post('/timer/pause', [TasksTaskController::class, 'pauseTimer'])
                ->name('app.timer.pause');
        Route::post('/timer/resume', [TasksTaskController::class, 'resumeTimer'])
                ->name('app.timer.resume');
        Route::post('/timer/stop', [TasksTaskController::class, 'stopTimer'])
                ->name('app.timer.stop');
        Route::post('/timer/discard', [TasksTaskController::class, 'discardTimer'])
                ->name('app.timer.discard');

        // What the "make this a sub-task" picker offers. A read, and scoped by
        // the same 404 rule as everything else here.
        Route::get('/items/{task}/parent-options', [TasksTaskController::class, 'parentOptions'])
            ->whereNumber('task')
                ->name('app.items.parent-options');
        // And what the "waiting for" picker offers — a read, on the same terms.
        Route::get('/items/{task}/dependency-options', [TasksTaskController::class, 'dependencyOptions'])
            ->whereNumber('task')
                ->name('app.items.dependency-options');

        // The activity timeline a page at a time ("Load older"): changes strictly older than
        // `?before=<event id>`. A read, scoped by the same 404 rule as everything else here.
        Route::get('/items/{task}/history', [TasksTaskController::class, 'history'])
            ->whereNumber('task')
                ->name('app.items.history');

        // What this task could absorb. A SEARCH rather than a list: a
        // duplicate is very often on another space, so the haystack is every
        // task the reader may see and the only way to draw it is to type.
        Route::get('/items/{task}/merge-options', [TasksTaskController::class, 'mergeOptions'])
            ->whereNumber('task')
                ->name('app.items.merge-options');

        // What folding another task into this one would move — the confirm
        // dialog's numbers.
        //
        // ⚠️ NO `,edit`, though the write it precedes needs it twice over. The
        // service asserts edit on BOTH tasks and this calls the very same
        // assertion, so a reader who may not merge is told so by name rather
        // than by a 403 with nothing in it.
        Route::get('/items/{task}/merge-preview', [TasksTaskController::class, 'mergePreview'])
            ->whereNumber('task')
                ->name('app.items.merge-preview');

        // Who can see this task, and through which spaces — the Access popover.
        //
        // ⚠️ NO `,edit`. Reading who else can read a task is a read, and the
        // reader who most needs the answer is often the one who cannot change
        // it. The write it offers — "Add to space" — is the existing
        // /spaces endpoint, gated there.
        Route::get('/items/{task}/access', [TasksTaskController::class, 'accessPanel'])
            ->whereNumber('task')
                ->name('app.items.access');

        // ⚠️ The product's ONE stable link to a task, and the only new GET.
        // A task has no page of its own — it is a drawer over whichever view
        // you were in — so "copy link", "open in a new tab", and a link pasted
        // into an email all need something that resolves an id to a place.
        // It redirects and changes nothing, which is why a GET is right here
        // and wrong for every other route in this block.
        Route::get('/items/{task}/open', [TasksTaskController::class, 'open'])
            ->whereNumber('task')
                ->name('app.items.open');

        // Attachment download — scoped through the owning task's space, never
        // by the module permission alone. Leak surface #5.
        Route::get('/attachments/{attachment}', [TasksAttachmentController::class, 'download'])
            ->whereNumber('attachment')
                ->name('app.attachments');

        // Inline, not saved-to-disk. A SECOND gate on top of the same 404
        // scoping: only the types AttachmentPreview allows are served this way,
        // because inline is the browser running the bytes as a document on our
        // own origin.
        Route::get('/attachments/{attachment}/preview', [TasksAttachmentController::class, 'preview'])
            ->whereNumber('attachment')
                ->name('app.attachments.preview');

        // The same scoping again, for the ONE type this product renders rather
        // than streams: a Markdown file comes back as HTML this application
        // made (`TaskMarkdown`, `html_input => strip`), never as bytes the
        // browser parses. Everything else on this route 404s — see the
        // controller's own note.
        Route::get('/attachments/{attachment}/markdown', [TasksAttachmentController::class, 'markdown'])
            ->whereNumber('attachment')
                ->name('app.attachments.markdown');

        // The reader's own view preference. A POST rather than a write on the
        // GET that renders the space: the CSRF check exempts a GET, so a
        // state-changing GET is a one-click CSRF by construction.
        //
        // ⚠️ NO `,edit`. A view-only admin has the same right to open the
        // calendar by default as anybody else, and this stores nothing they
        // could not already read.
        Route::post('/preferences/view', [TasksPreferenceController::class, 'remember'])
            ->name('app.preferences.view');

        // What this reader last had on screen in ONE view of ONE board: the
        // filters, the order and the grouping. Same reasoning as the view
        // preference above — a POST rather than a write on the GET that renders
        // the space, and no `,edit`, because how somebody narrows a board they
        // may already open stores nothing they could not already see.
        Route::post('/preferences/view-state', [TasksPreferenceController::class, 'viewState'])
            ->name('app.preferences.view-state');

        // Whether this reader's task timeline shows everything or only the
        // comments. Same reasoning as the view state above: their own way of
        // reading a drawer they may already open, no `,edit`.
        Route::post('/preferences/task-history', [TasksPreferenceController::class, 'taskHistory'])
            ->name('app.preferences.task-history');

        // How this reader reads a calendar: month or week, and which facts a
        // chip carries besides the title. Same reasoning as the view
        // preference above — no `,edit`, because it is this admin's own way of
        // reading a screen they may already open, and it stores nothing they
        // could not already see.
        Route::post('/preferences/calendar', [TasksPreferenceController::class, 'calendar'])
            ->name('app.preferences.calendar');

        // The Arrange panel's own state — the "no date" filter, the grouping,
        // the space narrowed to, whether it is open, and hierarchy. A
        // DIFFERENT column from the route above's, so a mode/details save and
        // an Arrange save can never overwrite each other. Same reasoning, no
        // `,edit`: this admin's own way of reading a screen they may already
        // open, storing nothing they could not already see.
        Route::post('/preferences/calendar/arrange', [TasksPreferenceController::class, 'calendarArrange'])
            ->name('app.preferences.calendar.arrange');

        // Which columns this reader's list draws, and in what order. Same
        // reasoning as the two above — no `,edit`: it is this admin's own way
        // of reading a screen they may already open, and hiding a column
        // stores nothing they could not already see.
        Route::post('/preferences/columns', [TasksPreferenceController::class, 'columns'])
            ->name('app.preferences.columns');

        // Which facts a board CARD carries besides its title. The calendar's
        // question, asked about the other view that draws a task as a tile —
        // and stored apart from it, because a card is three times the width of
        // a chip and the two answers are allowed to differ. No `,edit`, for
        // the same reason as the three above.
        Route::post('/preferences/board', [TasksPreferenceController::class, 'board'])
            ->name('app.preferences.board');

        // Which COLUMNS OF THE BOARD this reader has put away — the vertical
        // stacks, not the list's table columns, which the route above stores.
        // ⚠️ NO EDIT RIGHT: it changes this reader's view and nobody else's
        // board, so it is a preference like every other one in this group.
        Route::post('/preferences/board-lanes', [TasksPreferenceController::class, 'boardLanes'])
                ->name('app.preferences.board.lanes');

        // How this reader has arranged the product's FRONT PAGE: the order of
        // its cards, which of the two stacks each is in, and which are put
        // away. The fifth time the reasoning above applies — one admin's own
        // way of reading a screen they may already open, keyed by the SESSION's
        // admin id, naming no space and no task. Putting a card away stores
        // nothing they could not already see, and requiring `,edit` would leave
        // a view-only admin unable to tidy their own dashboard.
        //
        // ⚠️ POST, NEVER GET. The CSRF check covers a POST and exempts a GET,
        // so a state-changing route reachable by GET is a one-click CSRF — the
        // rule the whole product follows, and the reason this is not folded into
        // the front page's own URL as a query parameter.
        Route::post('/preferences/home', [TasksHomeController::class, 'arrange'])
            ->name('app.preferences.home');

        // How this reader has arranged the RAIL: the order of its movable rows
        // and which sit in More. The same reasoning once more — their own way
        // of reading chrome they already see, keyed by the SESSION's admin id,
        // no `,edit`. POST for the CSRF reason above.
        Route::post('/preferences/rail', [TasksPreferenceController::class, 'rail'])
            ->name('app.preferences.rail');

        // And the way back from all of it: this reader's arrangement thrown
        // away, so their front page reads as it does for somebody who has never
        // touched it. The same reasoning as the write above — one admin's own
        // screen, keyed by the SESSION's admin id, naming no space and no task
        // — and it stores nothing at all: it DELETES two rows of this reader's
        // own preferences. No `,edit`, for the reason the arrangement gives.
        //
        // ⚠️ POST, NEVER GET, and this one would be the worst of the group as a
        // GET: the CSRF check exempts a GET outright, so a one-click GET here
        // would let any page the reader visits wipe their dashboard layout.
        Route::post('/preferences/home/reset', [TasksHomeController::class, 'resetHome'])
            ->name('app.preferences.home.reset');

        // And the same reader's QUICK-LINK BAR: which links are on the front
        // page, in what order, and which they have taken off. The seventh time
        // the reasoning above applies — one admin's own way of reading a screen
        // they already open, keyed by the SESSION's admin id, naming no task.
        //
        // ⚠️ IT NAMES A SAVED VIEW BY ID AND STILL GRANTS NOTHING. The
        // catalogue the write is checked against is rebuilt per request from
        // TaskSavedViewService::forMine(), which is scoped to this reader's own
        // personal board — a posted `saved:7` belonging to somebody else is not
        // in it and is dropped, so the bar can only ever point where its owner
        // could already go. No `,edit`: a view-only admin arranges their own
        // dashboard as much as anybody.
        //
        // ⚠️ POST, NEVER GET, for the reason the two above give: the CSRF
        // check exempts a GET, so a state-changing GET is a one-click CSRF
        // nothing looks at.
        Route::post('/preferences/home/links', [TasksHomeController::class, 'arrangeLinks'])
            ->name('app.preferences.home.links');

        // And the way back from THAT: the bar put back to the links everybody
        // starts with. A second button rather than a second half of the card
        // reset above, because a card is a box of work and a link is a door —
        // one press throwing both away would leave no way to fix the bar
        // without losing an arrangement of the cards that had nothing wrong
        // with it. It stores nothing: it nulls one column of this reader's own
        // row, keyed by the SESSION's admin id.
        //
        // ⚠️ POST, NEVER GET, for the reason the whole group gives.
        Route::post('/preferences/home/links/reset', [TasksHomeController::class, 'resetHomeLinks'])
            ->name('app.preferences.home.links.reset');

        // Putting one board on the front page as a card of its own. The sixth
        // time the reasoning above applies: a
        // card names a board this admin can ALREADY open — HomeSpaceCards
        // re-checks that with canView() and refuses anything else — so the
        // write stores a preference and grants nothing. No `,edit`, or a
        // view-only admin could not choose what their own dashboard says.
        //
        // ⚠️ POST, NEVER GET, for the same reason as the arrangement above:
        // the CSRF check exempts a GET outright, and a GET that writes is a
        // one-click CSRF nothing looks at. `/add` is a POST with no body at
        // all rather than a GET for exactly that reason.
        Route::post('/preferences/home/space', [TasksHomeController::class, 'addSpaceCard'])
            ->name('app.preferences.home.space');

        // Home's first-weeks checklist put away, the phone-swipe switch, the
        // "Still relevant?" read and the card-gesture counter. All four are
        // one reader's own screen, keyed by the SESSION's admin id, naming no
        // task they could not already open — no `,edit`. POSTs, never GETs,
        // for the CSRF reason above; the one GET only reads.
        Route::post('/preferences/home/checklist', [TasksHomeController::class, 'dismissChecklist'])
            ->name('app.preferences.home.checklist');
        Route::post('/preferences/tour', [TasksHomeController::class, 'tour'])
            ->name('app.preferences.tour');
        Route::post('/preferences/home/swipes', [TasksHomeController::class, 'swipes'])
            ->name('app.preferences.home.swipes');
        Route::get('/home/stale', [TasksHomeController::class, 'stale'])
            ->name('app.home.stale');
        Route::post('/home/usage', [TasksHomeController::class, 'usage'])
            ->middleware('throttle:60,1')
            ->name('app.home.usage');

        // Slide this reader's whole overdue backlog forward, keeping the gaps
        // between the tasks. Their oldest late task lands on the day they pick
        // and everything else lands as many days later as it already was.
        //
        // ⚠️ `,edit` HERE, unlike the preference above it. This one writes to
        // TASKS — it is a bulk reschedule, not a fact about a screen — and
        // TaskService re-checks every single one against the board it is on,
        // because this page spans boards the reader holds different roles on.
        Route::post('/items/overdue/shift', [TasksHomeController::class, 'shiftOverdue'])
            ->name('app.items.overdue.shift');

        // ⚠️ And the SAME preference for everybody in one workspace who has
        // never chosen one. It changes a screen for people who did not open
        // the control, so the controller gates it on being an admin of the
        // posted space's workspace — strictly more than the module's edit
        // right, not less.
        Route::post('/preferences/calendar/default', [TasksPreferenceController::class, 'calendarDefault'])
                ->name('app.preferences.calendar.default');

        // ⚠️ And the same for a board's cards, gated in the controller for
        // exactly the reason above.
        Route::post('/preferences/board/default', [TasksPreferenceController::class, 'boardDefault'])
                ->name('app.preferences.board.default');

        // A board's named arrangements — "my overdue", "the design team's
        // week" — and which of them a bare board URL opens. The deliberate
        // half of what the view state above remembers by accident.
        //
        // ⚠️ NO `,edit`, for the same reason as every preference above it: a
        // saved view is one reader's own row, it stores nothing they could not
        // already see, and a view-only admin arranges a board as much as
        // anybody. The SPACE is checked in the controller through the same
        // `visibleTo()` scope the board page uses.
        //
        // ⚠️ POST FOR THE DELETE TOO, the shape /tasks/spaces/{space}/delete
        // below already takes: the CSRF check exempts a GET, so a
        // state-changing GET is a one-click CSRF by construction.
        Route::post('/spaces/{space}/views', [TasksSavedViewController::class, 'store'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.spaces.views.store');

        // Rename it, point it at what is on screen now, or make it the one a
        // bare board URL opens. Three acts on one route because they are three
        // buttons on one row — see the controller.
        Route::post('/spaces/{space}/views/{view}', [TasksSavedViewController::class, 'update'])
            ->where('space', SpacePath::PATTERN)->whereNumber('view')
                ->name('app.spaces.views.update');

        Route::post('/spaces/{space}/views/{view}/delete', [TasksSavedViewController::class, 'destroy'])
            ->where('space', SpacePath::PATTERN)->whereNumber('view')
                ->name('app.spaces.views.delete');

        // My Tasks' own saved views — the same three acts on the other picker.
        //
        // ⚠️ A ROUTE FAMILY OF ITS OWN, NOT A PAYLOAD FLAG. /tasks/mine and
        // the personal board's own page post the same space id for the same
        // admin, so with one family the only thing separating the two pickers
        // was which Blade template rendered a data-saved-scope attribute — a
        // one-line template change away from silently rerouting every save.
        // The surface is the route; the controller resolves the personal
        // space itself and the board family never reads a scope at all.
        Route::post('/mine/views', [TasksSavedViewController::class, 'storeMine'])
            ->name('app.mine.views.store');

        Route::post('/mine/views/{view}', [TasksSavedViewController::class, 'updateMine'])
            ->whereNumber('view')
                ->name('app.mine.views.update');

        Route::post('/mine/views/{view}/delete', [TasksSavedViewController::class, 'destroyMine'])
            ->whereNumber('view')
                ->name('app.mine.views.delete');

        Route::post('/mine/items/{task}/place', [MineItemController::class, 'place'])
            ->whereNumber('task')
            ->name('app.mine.items.place');

        Route::post('/mine/items/{task}/labels', [MineItemController::class, 'labels'])
            ->whereNumber('task')
            ->name('app.mine.items.labels');

        Route::post('/mine/items/{task}/flags', [MineItemController::class, 'flags'])
            ->whereNumber('task')
            ->name('app.mine.items.flags');

        // A board kept in the rail. Like the view preference above and for the
        // same reason: it is the READER's shortcut to a space they can already
        // open, it grants nothing, and TaskSpacePins reads every rail through
        // the access service — so no `,edit`, and a viewer gets it too.
        // ⚠️ ABOVE `/tasks/spaces/{space}/pin`, and it does not collide with it
        // today — four segments each, but the last one differs — which is
        // exactly the kind of thing that stops being true when somebody renames
        // an action. A literal path goes above a parameterised one.
        Route::post('/spaces/pins/reorder', [TasksSpaceController::class, 'reorderPins'])
            ->name('app.pins.reorder');
        Route::get('/spaces/visits', [TasksSpaceController::class, 'visits'])->name('app.spaces.visits');
        Route::post('/spaces/visits/forget', [TasksSpaceController::class, 'forgetVisits'])->name('app.spaces.visits.forget');
        Route::post('/spaces/{space}/visit', [TasksSpaceController::class, 'visit'])
            ->where('space', SpacePath::PATTERN)->name('app.spaces.visit');
        Route::post('/spaces/{space}/pin', [TasksSpaceController::class, 'pin'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.spaces.pin');

        // Showing somebody their own Markdown as it will look, while they type.
        //
        // ⚠️ NO `,edit`, and no space. It reads NOTHING — it renders the text in
        // the request and hands it back — so there is nothing here to scope and
        // nothing a commenter may not already do: writing a comment is a
        // view-plus-comment right, and previewing one's own sentence is less
        // than that.
        //
        // ⚠️ Rendered by the SERVER on purpose. A parser in the browser would
        // be a second renderer to keep in step with TaskMarkdown's `strip` and
        // `allow_unsafe_links: false`, and a second opinion about what a piece
        // of Markdown means — a preview that disagrees with the save.
        Route::post('/markdown/preview', [TasksMarkdownController::class, 'preview'])
            ->name('app.markdown.preview');

        // Names for the `<@id>` chips of a pasted body — MentionNames::forIds(),
        // so only people this reader shares a workspace with. Reads only.
        Route::get('/mentions/names', [\App\Http\Controllers\MentionNameController::class, 'show'])
            ->name('app.mentions.names');

        // ⚠️ NO `,edit`, AND IT READS NOTHING OF THIS INSTANCE — an address in,
        // a page title out. It is beside the preview above because it serves
        // the same boxes, the comment editor included, and a commenter who
        // could not resolve a link would not have the feature at all.
        //
        // ⚠️ WHAT IT DOES DO IS MAKE THIS INSTANCE TALK TO A STRANGER, which is
        // why it is a POST (the CSRF check exempts a GET, so a fetching GET
        // would be a one-click CSRF nothing looks at), why it is rate-limited
        // per admin, and why every address it is given goes through
        // OutboundUrlGuard first. This container shares a
        // network with the database and the other two instances; the host is
        // administered over Tailscale. An unguarded version of this route is a
        // probe into all of it.
        Route::post('/links/title', [TasksLinkTitleController::class, 'resolve'])
            ->name('app.links.title');

        // Spaces
        Route::post('/spaces', [TasksSpaceController::class, 'store'])
                ->name('app.spaces.store');
        Route::post('/spaces/{space}/update', [TasksSpaceController::class, 'update'])
                ->name('app.spaces.update');
        Route::post('/spaces/{space}/visibility', [TasksSpaceController::class, 'visibility'])
                ->name('app.spaces.visibility');
        Route::post('/spaces/{space}/archive', [TasksSpaceController::class, 'archive'])
                ->name('app.spaces.archive');
        Route::post('/spaces/{space}/duplicate', [TasksSpaceController::class, 'duplicate'])
                ->name('app.spaces.duplicate');
        Route::post('/spaces/{space}/template', [TasksSpaceController::class, 'saveTemplate'])
                ->name('app.spaces.template');
        Route::post('/spaces/{space}/restore', [TasksSpaceController::class, 'restore'])
                ->name('app.spaces.restore');
        Route::post('/spaces/{space}/delete', [TasksSpaceController::class, 'destroy'])
                ->name('app.spaces.delete');

        // ⚠️ PUBLISHING A BOARD TO THE WEB, WHICH IS THE ONE WRITE HERE THAT
        // CHANGES WHO CAN READ IT WITHOUT ADDING ANYBODY TO IT. Every other
        // grant in this product names a person — a member, a team, an
        // invitation — and can be listed, audited and taken away one by one; a
        // publication is an address, and whoever holds it is a reader nobody
        // wrote down. So it is the OWNER's decision and not an editor's
        // (SpacePublication::assertMayPublish), never a personal board, and the
        // pane that draws it says out loud what the address is.
        //
        // ⚠️ POST FOR THE REVOKE TOO, the shape /spaces/{space}/delete above
        // already sets. Taking a board off the web on a prefetched GET would be
        // the one destructive act in this product reachable by hovering.
        //
        // ⚠️ THE PUBLIC HALF IS NOT HERE. `/p/{token}` is in routes/web.php
        // with the other unauthenticated pages, because everything in this file
        // carries `auth` and TaskRouteGuardTest asserts that every `app*` route
        // does.
        Route::post('/spaces/{space}/publish', [SpacePublishController::class, 'store'])
                ->name('app.spaces.publish');
        Route::post('/spaces/{space}/publish/regenerate', [SpacePublishController::class, 'regenerate'])
                ->name('app.spaces.publish.regenerate');
        Route::post('/spaces/{space}/publish/delete', [SpacePublishController::class, 'destroy'])
                ->name('app.spaces.publish.delete');

        // ── A board's picture ────────────────────────────────────────────
        // ⚠️ ITS OWN ENDPOINT RATHER THAN A FIELD ON `update`. It is multipart
        // and everything else on that panel is JSON, and there is nothing to
        // stage: a file has either been sent or it has not. `update` therefore
        // never learns what a picture is, and this never learns what a name is.
        Route::post('/spaces/{space}/icon', [TasksSpaceController::class, 'storeIcon'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.spaces.icon.store');
        Route::post('/spaces/{space}/icon/remove', [TasksSpaceController::class, 'removeIcon'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.spaces.icon.remove');

        // Tasks
        //
        // ⚠️ ABOVE EVERY /tasks/items/{task}/… RULE, and the segment is
        // literal. Those rules carry `whereNumber('task')` and so would not
        // match "bulk" today — but a rule that only works because of somebody
        // else's constraint is one that breaks the day the constraint is
        // relaxed, and the order costs nothing.
        //
        // ⚠️ It applies ONE act to MANY tasks and answers 200 with a tally
        // rather than a status: the rows may sit on boards the reader holds
        // different roles on, so "nineteen of twenty" is the honest answer and
        // no status code says it. See TaskBulkService.
        Route::post('/items/bulk', [TasksTaskController::class, 'bulk'])
                ->name('app.items.bulk');

        Route::post('/spaces/{space}/items', [TasksTaskController::class, 'store'])
                ->name('app.spaces.items');
        Route::post('/items/{task}/update', [TasksTaskController::class, 'update'])
                ->name('app.items.update');
        // ⚠️ ITS OWN ROUTE RATHER THAN `update`, and it is not a shortcut. A
        // screen that only RENDERS a description has no editor to serialise, so
        // it cannot post the prose — it posts which box was pressed, and
        // TaskChecklist turns that into one changed character. `,edit` because
        // it writes the description like any other edit of it.
        Route::post('/items/{task}/description/box', [TasksTaskController::class, 'checkDescriptionBox'])
                ->name('app.items.description.box');
        Route::post('/items/{task}/assign', [TasksTaskController::class, 'assign'])
                ->name('app.items.assign');
        Route::post('/items/{task}/labels', [TasksTaskController::class, 'labels'])
                ->name('app.items.labels');
        // The viewer's own reminders — R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md. PUT because it
        // replaces the whole set, `task.labels`'/`labels()`'s own shape.
        Route::put('/items/{task}/reminders', [TasksTaskController::class, 'reminders'])
                ->whereNumber('task')
                ->name('app.items.reminders');
        Route::post('/items/{task}/move', [TasksTaskController::class, 'move'])
                ->name('app.items.move');
        Route::post('/items/{task}/move-to-space', [TasksTaskController::class, 'moveToSpace'])
                ->name('app.items.move-to-space');
        Route::post('/items/{task}/transfer', [TasksTaskController::class, 'transfer'])
                ->name('app.items.transfer');

        // ⚠️ MEMBERSHIP IS AN ACCESS DECISION. Adding a task to a board hands
        // everyone who can see that board its description, its comments, its
        // attachments and its whole timeline; removing it takes all of that
        // away again, possibly from its own assignee. Both are `,edit` here and
        // both are re-checked per board in TaskSpaceLinkService, which demands
        // editor on the task AND on the board being touched.
        //
        // ⚠️ ALL THREE ARE POST. The CSRF check exempts a GET, so a
        // state-changing GET is a one-click GET-CSRF — and "add this task to
        // that board" is precisely the link somebody would be sent.
        Route::post('/items/{task}/spaces', [TasksTaskController::class, 'linkSpace'])
                ->name('app.items.spaces.link');
        Route::post('/items/{task}/spaces/remove', [TasksTaskController::class, 'unlinkSpace'])
                ->name('app.items.spaces.unlink');
        Route::post('/items/{task}/spaces/home', [TasksTaskController::class, 'homeSpace'])
                ->name('app.items.spaces.home');
        // The typeahead behind the add control. A read, so no `,edit` — but it
        // returns only boards the actor may WRITE on, because offering one they
        // can merely read is offering a refusal.
        Route::get('/items/{task}/spaces/options', [TasksTaskController::class, 'spaceOptions'])
            ->whereNumber('task')
                ->name('app.items.spaces.options');
        // Undoing a delete is gated exactly like the delete it undoes.
        Route::post('/items/{task}/restore', [TasksTrashController::class, 'restore'])
            ->whereNumber('task')
                ->name('app.items.restore');

        // ⚠️ THE THREE IRREVERSIBLE ONES. These close the retention window
        // early — the same hard delete `tasks:purge-deleted` performs, files
        // and all, with nothing left to restore afterwards. Gated on `,edit`
        // like the delete they finalise, and re-checked per task in
        // TaskTrashService because a selection spans boards this admin holds
        // different roles on.
        //
        // ⚠️ POST, and never Route::any() or a GET. The CSRF check exempts a
        // GET outright, so a GET here would be a one-click delete with no undo
        // of any kind, past every check there is — the worst version of the
        // rule the whole product
        // follows.
        //
        // ⚠️ REGISTERED ABOVE `/tasks/{space}/…`. `/tasks/trash/bulk` and
        // `/tasks/{space}/members` are both three segments; the first rule to
        // match wins, so these two literals must come first.
        Route::post('/trash/bulk', [TasksTrashController::class, 'bulk'])
                ->name('app.trash.bulk');
        Route::post('/trash/empty', [TasksTrashController::class, 'empty'])
                ->name('app.trash.empty');
        Route::post('/items/{task}/purge', [TasksTrashController::class, 'purge'])
            ->whereNumber('task')
                ->name('app.items.purge');
        // A note in the bin: the same two acts, gated the same way.
        Route::post('/notes/{note}/restore', [TasksTrashController::class, 'restoreNote'])
            ->whereNumber('note')
                ->name('app.notes.restore');
        Route::post('/notes/{note}/purge', [TasksTrashController::class, 'purgeNote'])
            ->whereNumber('note')
                ->name('app.notes.purge');

        // ⚠️ TWO ROUTES, NOT ONE TOGGLE. Drawing a dependency and cutting one
        // are different acts with different refusals — a link can be refused
        // for making a ring, and a cut never can — and a single endpoint that
        // inferred which from the current state would do the opposite of what
        // the reader asked whenever two of them acted at once.
        Route::post('/items/{task}/depends-on', [TasksTaskController::class, 'dependOn'])
            ->whereNumber('task')
                ->name('app.items.depend');
        Route::post('/items/{task}/depends-on/remove', [TasksTaskController::class, 'undependOn'])
            ->whereNumber('task')
                ->name('app.items.undepend');

        Route::post('/items/{task}/delete', [TasksTaskController::class, 'destroy'])
                ->name('app.items.delete');
        // What that delete would take, so the dialog can ask about the
        // sub-tasks rather than guess. A read, but gated like the delete it
        // prepares — see the controller method for why.
        Route::get('/items/{task}/delete-preview', [TasksTaskController::class, 'deletePreview'])
            ->whereNumber('task')
                ->name('app.items.delete-preview');

        // ⚠️ NO {space} IN THE PATH, and that is the point. The space is the
        // reader's own, resolved from the session — a space id in the payload
        // would let anybody post work into anybody else's personal space by
        // guessing a number. It is also created here on first use, so nobody
        // who never adds a personal task gets an empty board.
        Route::post('/personal/items', [TasksTaskController::class, 'storePersonal'])
                ->name('app.personal.items');

        // The right-click menu's writes. Each one is a distinct act with its
        // own refusals, which is why none of them is a flag on /update.
        Route::post('/items/{task}/duplicate', [TasksTaskController::class, 'duplicate'])
                ->name('app.items.duplicate');
        // ⚠️ THE TASK IN THE URL SURVIVES; the payload names the one that goes
        // to the bin. There is no flag to reverse it — two ids and a direction
        // is a shape a caller can send backwards, and backwards here bins the
        // task the reader meant to keep.
        //
        // ⚠️ `,edit` IS THE MODULE GATE AND NOT THE WHOLE CHECK. The service
        // asserts edit on both tasks; this route can only ask about the module.
        Route::post('/items/{task}/merge', [TasksTaskController::class, 'merge'])
                ->name('app.items.merge');
        Route::post('/items/{task}/follow-up', [TasksTaskController::class, 'followUp'])
                ->name('app.items.follow-up');
        Route::post('/items/{task}/type', [TasksTaskController::class, 'convert'])
                ->name('app.items.type');

        // ⚠️ NOT A FOURTH VALUE ON /type, THOUGH IT SITS IN THE SAME MENU. The
        // three kinds that endpoint switches between are all TASKS — the row
        // stays, its shape changes — while this one takes the work off the
        // board entirely: it writes a row in another table and bins the task.
        // A `type=note` would be an endpoint whose refusals, whose result and
        // whose undo all depend on which value was passed.
        // ⚠️ THE OTHER CONVERSION THAT LEAVES THE BOARD, beside the note one
        // below. Both bin the task and answer with somewhere to go.
        Route::post('/items/{task}/to-space', [TasksTaskController::class, 'toSpace'])
            ->whereNumber('task')
                ->name('app.items.to-space');
        Route::post('/items/{task}/to-note', [TasksNoteController::class, 'fromTask'])
            ->whereNumber('task')
                ->name('app.items.to-note');

        // ⚠️ Approving IS completing, with an answer attached — so this gate is
        // whatever /complete's is, and it is deliberately the SAME LINE rather
        // than a considered second opinion. TaskService::approve() calls the
        // same assertCanCompleteThis(), so if this carried a weaker gate than
        // /complete, approving would be a way to close a task the module gate
        // had just refused to let you close.
        //
        // (That gate is `,edit` today and arguably should not be: the comment
        // on /complete says a commenter may close what was assigned to them,
        // and the middleware here means they cannot. Changing it widens access,
        // so it is one decision taken once for all of them — not one taken
        // quietly here.)
        Route::post('/items/{task}/approve', [TasksTaskController::class, 'approve'])
                ->name('app.items.approve');

        // A board's own fields, answered on a task.
        Route::post('/items/{task}/fields', [TasksTaskController::class, 'field'])
                ->name('app.items.fields');

        // Make a label and put it on this task in one act — two round trips
        // from the browser leave a window in which a label exists attached to
        // nothing.
        Route::post('/items/{task}/labels/create', [TasksTaskController::class, 'createLabel'])
                ->name('app.items.labels.create');
        // Setting how a task repeats is an edit to the task, and needs the same
        // gate. SPAWNING an occurrence does not — see TaskRecurrenceService.
        Route::post('/items/{task}/recurrence', [TasksTaskController::class, 'recurrence'])
                ->name('app.items.recurrence');

        // Dragging a task onto another day. Its own endpoint because update()
        // requires a title, and a date change is not an edit to the text.
        Route::post('/items/{task}/schedule', [TasksTaskController::class, 'schedule'])
                ->name('app.items.schedule');

        // ⚠️ THE PRODUCT'S ONE AI SURFACE, and it CREATES NOTHING. It answers
        // with a list of strings the drawer shows for approval; the reader's
        // accepted ones are written through the ordinary sub-task create
        // afterwards. Named /steps rather than /break-down because what comes
        // back is steps — the endpoint says what it returns.
        //
        // ⚠️ IT IS A POST DESPITE READING NOTHING BACK INTO THE DATABASE,
        // because it is billed and rate-limited: a GET would be prefetchable by
        // a browser, retried on a back button, and cacheable by anything in
        // front of it, each of which spends somebody's monthly cap.
        //
        // ⚠️ AND THE EDIT GATE IS BOTH HERE AND IN THE CONTROLLER. This one
        // answers "may they use the module at all"; the controller asserts edit
        // on the task itself through canEditTask(), because a task lives on
        // several spaces and the module gate knows nothing about which.
        Route::post('/items/{task}/steps', [TasksTaskAiController::class, 'steps'])
                ->name('app.items.steps');

        // Indenting a task under another, or promoting it back to the top.
        // Separate from /move, which is about position within a section.
        Route::post('/items/{task}/parent', [TasksTaskController::class, 'reparent'])
                ->name('app.items.parent');

        // Completing and following are NOT edit-gated: a commenter may close
        // what was assigned to them, and anybody who can read a task may choose
        // to hear about it. The service decides both.
        //
        // ⚠️ AND THESE TWO ARE THE ONES THE OFFLINE OUTBOX MAY REPLAY, so they
        // carry `idempotent`. They are the only pair on the product's allowlist
        // (resources/js/web/offline/offline.ts), and a replay can arrive twice
        // however careful that queue is — a reply lost on the way back looks
        // exactly like a request that never arrived. Completing twice is the
        // case with teeth: on a REPEATING task each completion spawns a
        // successor, so a duplicate grows a row nobody added.
        //
        // ⚠️ THE MIDDLEWARE IS INERT WITHOUT THE HEADER. The board, the drawer,
        // every test and every curl call reach these routes exactly as before.
        Route::post('/items/{task}/complete', [TasksTaskController::class, 'complete'])
            ->middleware(['idempotent'])
                ->name('app.items.complete');
        Route::post('/items/{task}/reopen', [TasksTaskController::class, 'reopen'])
            ->middleware(['idempotent'])
                ->name('app.items.reopen');
        Route::post('/items/{task}/follow', [TasksTaskController::class, 'follow'])
                ->name('app.items.follow');

        // ⚠️ SOMEBODY ELSE'S FOLLOW, which /follow above never is. The two are
        // separate routes because they are separate acts with separate rights:
        // that one is "tell me about this" and needs only reading, these act on
        // another person and take editor — plus a refusal for anybody who
        // cannot already see the task, because following is not access.
        // TaskService::addFollower() and removeFollower() hold both rules.
        Route::post('/items/{task}/followers', [TasksTaskController::class, 'addFollower'])
                ->name('app.items.followers.add');
        Route::post('/items/{task}/followers/remove', [TasksTaskController::class, 'removeFollower'])
                ->name('app.items.followers.remove');

        // Comments and attachments — commenter-level, so module edit is not
        // required here either.
        Route::post('/items/{task}/comments', [TasksCommentController::class, 'store'])
                ->name('app.items.comments');
        Route::post('/comments/{comment}/update', [TasksCommentController::class, 'update'])
                ->name('app.comments.update');
        Route::post('/comments/{comment}/delete', [TasksCommentController::class, 'destroy'])
                ->name('app.comments.delete');
        // Holding one remark at the top of a thread, and nodding at one without
        // writing a sentence. Both are commenter-level for the same reason
        // posting is: they are ways of taking part in a discussion, and the
        // role whose purpose is taking part must not be the one that cannot.
        // Neither touches a field of the task. TaskCommentService decides.
        Route::post('/comments/{comment}/pin', [TasksCommentController::class, 'pin'])
                ->name('app.comments.pin');
        Route::post('/comments/{comment}/react', [TasksCommentController::class, 'react'])
                ->name('app.comments.react');
        Route::post('/items/{task}/attachments', [TasksAttachmentController::class, 'store'])
                ->name('app.items.attachments');
        Route::post('/attachments/{attachment}/delete', [TasksAttachmentController::class, 'destroy'])
                ->name('app.attachments.delete');
        // A file in a note's prose — editor-level, like the note's words.
        Route::post('/notes/{note}/attachments', [TasksAttachmentController::class, 'storeOnNote'])
            ->whereNumber('note')
                ->name('app.notes.attachments');

        // Notes — a board's shared knowledge. Editor-level, like sections and
        // labels, and for the same reason: what is written here is the board's
        // rather than any one person's, so anybody who may edit the board may
        // edit its notes. Re-checked per board in TaskNoteService.
        //
        // ⚠️ POST, LIKE EVERYTHING ELSE THAT WRITES HERE. The CSRF check
        // exempts a GET, so a GET that saved or deleted a note would be a
        // one-click CSRF.
        //
        // ⚠️ THE LITERAL `notes` RULES COME FIRST, above /tasks/{space}/… for
        // the reason the trash rules give: first match wins, and a literal that
        // sits below a parameter is a rule waiting to be shadowed.
        Route::post('/notes/{note}/update', [TasksNoteController::class, 'update'])
            ->whereNumber('note')
                ->name('app.notes.update');
        Route::post('/notes/{note}/versions/{version}/restore', [\App\Http\Controllers\NoteVersionController::class, 'restore'])
            ->whereNumber(['note', 'version'])
                ->name('app.notes.versions.restore');
        // AI on notes (D6): billed proposals, POST for the cap's sake. Summary
        // needs view rights, rewrite edit rights — both in NoteAiController.
        Route::post('/notes/{note}/ai/summary', [\App\Http\Controllers\NoteAiController::class, 'summary'])
            ->whereNumber('note')
                ->name('app.notes.ai.summary');
        Route::post('/notes/{note}/ai/rewrite', [\App\Http\Controllers\NoteAiController::class, 'rewrite'])
            ->whereNumber('note')
                ->name('app.notes.ai.rewrite');
        // Rename and delete are gated in NoteTemplateService (creator or admin).
        Route::post('/notes/templates', [\App\Http\Controllers\NoteTemplateController::class, 'store'])
            ->name('app.notes.templates.store');
        Route::post('/notes/templates/{id}/update', [\App\Http\Controllers\NoteTemplateController::class, 'update'])
            ->whereNumber('id')
                ->name('app.notes.templates.update');
        Route::post('/notes/templates/{id}/delete', [\App\Http\Controllers\NoteTemplateController::class, 'destroy'])
            ->whereNumber('id')
                ->name('app.notes.templates.delete');
        Route::post('/notes/{note}/delete', [TasksNoteController::class, 'destroy'])
            ->whereNumber('note')
                ->name('app.notes.delete');
        // ⚠️ THE STATE IT WANTS, NOT A TOGGLE. Two readers pressing pin on the
        // same note at the same moment both mean "pinned"; a toggle would make
        // the second an unpin, for reasons neither of them could see.
        Route::post('/notes/{note}/pin', [TasksNoteController::class, 'pin'])
            ->whereNumber('note')
                ->name('app.notes.pin');
        // The note menu's other acts, JSON like the pin: a copy beside it, a
        // move to another board of its workspace (and the list it picks from),
        // and the way back to a task. Write on both ends — TaskNoteService.
        Route::post('/notes/{note}/duplicate', [TasksNoteController::class, 'duplicate'])
            ->whereNumber('note')
                ->name('app.notes.duplicate');
        Route::get('/notes/{note}/space-options', [TasksNoteController::class, 'spaceOptions'])
            ->whereNumber('note')
                ->name('app.notes.space-options');
        Route::post('/notes/{note}/move', [TasksNoteController::class, 'move'])
            ->whereNumber('note')
                ->name('app.notes.move');
        Route::post('/notes/{note}/to-task', [TasksNoteController::class, 'toTask'])
            ->whereNumber('note')
                ->name('app.notes.to-task');
        // ⚠️ THE WHOLE SET, AND JSON. Fired from the row's own menu over a list
        // that has already drawn the chips, so a redirect would reload the
        // board under the reader's pointer to tell them what they can see.
        // Editor-level like everything else a note's words are: a label is part
        // of how the board is arranged, not one person's filing.
        // ── Bringing documents in as notes ──────────────────────────────
        //
        // ⚠️ TWO ENDPOINTS BECAUSE THE WORDS GO TO TWO DIFFERENT PLACES, not
        // because there are two kinds of file: `import` makes one note per
        // file, `convert` hands the Markdown back for the editor to insert
        // into the note somebody already has open. One converter behind both.
        //
        // ⚠️ `,edit` ON BOTH. Importing writes notes to the board — see the
        // notes rules above, which every write here already carries.
        Route::post('/spaces/{space}/notes/import', [NoteImportController::class, 'store'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.import');
        Route::post('/spaces/{space}/notes/convert', [NoteImportController::class, 'convert'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.convert');

        // ── Sharing a note, or a folder of them, to the web ─────────────
        //
        // ⚠️ THE KIND IS THE PATH, never a posted field. What is being shared
        // is a fact about which button was pressed, and a `kind` in the body
        // would be a value the route cannot check — the shape that lets a note
        // id be published as a folder.
        //
        // ⚠️ POST FOR THE REVOKE TOO, the shape every destructive act in this
        // file already has: taking somebody's prose off the web on a
        // prefetched GET would be reachable by hovering.
        //
        // ⚠️ AND THE PUBLIC HALF IS NOT HERE. `/n/{token}` is in
        // routes/web.php with the other unauthenticated pages, because
        // everything in this file carries `auth`.
        Route::post('/notes/{note}/share', [NoteShareController::class, 'storeNote'])
            ->whereNumber('note')
                ->name('app.notes.share');
        Route::post('/notes/{note}/share/regenerate', [NoteShareController::class, 'regenerateNote'])
            ->whereNumber('note')
                ->name('app.notes.share.regenerate');
        Route::post('/notes/{note}/share/delete', [NoteShareController::class, 'destroyNote'])
            ->whereNumber('note')
                ->name('app.notes.share.delete');

        // ⚠️ ABOVE `/notes/{note}/…`? No — `folders` is a literal segment in a
        // DIFFERENT position, so these cannot collide with the note rules: the
        // note rules match a NUMBER in the first slot. The folder rules for
        // rename and delete below make the same claim.
        Route::post('/notes/folders/{folder}/share', [NoteShareController::class, 'storeFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folders.share');
        Route::post('/notes/folders/{folder}/share/regenerate', [NoteShareController::class, 'regenerateFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folders.share.regenerate');
        Route::post('/notes/folders/{folder}/share/delete', [NoteShareController::class, 'destroyFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folders.share.delete');

        Route::post('/notes/{note}/labels', [TasksNoteController::class, 'labels'])
            ->whereNumber('note')
                ->name('app.notes.labels');
        // Folders — shelves on one board's notes screen. Editor-level like the
        // notes themselves: a heading is part of how the board is arranged, not
        // one person's filing.
        //
        // ⚠️ THE LITERAL `folders` RULES SIT ABOVE /tasks/notes/{note}/… only
        // by convention — that rule carries whereNumber('note') — but a rule
        // that works because of somebody else's constraint breaks the day the
        // constraint is relaxed.
        Route::post('/notes/folders/{folder}/update', [TasksNoteController::class, 'renameFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folders.update');
        Route::post('/notes/folders/{folder}/delete', [TasksNoteController::class, 'destroyFolder'])
            ->whereNumber('folder')
                ->name('app.notes.folders.delete');
        // Dragging. ⚠️ THESE TWO ANSWER JSON where every other write on the
        // notes screen is a browser form: they are fired by a pointer gesture
        // that has already moved the rows, and a redirect would reload the page
        // under the reader's hand.
        //
        // ⚠️ ABOVE /tasks/{space}/notes/folders, which is three segments where
        // this is four — registered first anyway, because a literal that sits
        // below a shorter rule is a rule waiting to be shadowed.
        Route::post('/spaces/{space}/notes/folders/reorder', [TasksNoteController::class, 'reorderFolders'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.folders.reorder');
        Route::post('/spaces/{space}/notes/reorder', [TasksNoteController::class, 'reorder'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.reorder');
        Route::post('/spaces/{space}/notes/folders', [TasksNoteController::class, 'storeFolder'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.folders.store');
        Route::post('/spaces/{space}/notes', [TasksNoteController::class, 'store'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.notes.store');

        // Space settings: membership needs the space's owner role, sections and
        // labels its editor role. Both are per-row and checked in the service.
        Route::post('/spaces/{space}/members', [TasksSpaceSettingsController::class, 'addMember'])
                ->name('app.members');
        Route::post('/spaces/{space}/members/remove', [TasksSpaceSettingsController::class, 'removeMember'])
                ->name('app.members.remove');
        Route::post('/spaces/{space}/teams', [TasksSpaceSettingsController::class, 'grantTeam'])
                ->name('app.teams.store.space');
        Route::post('/spaces/{space}/teams/remove', [TasksSpaceSettingsController::class, 'revokeTeam'])
                ->name('app.teams.remove');
        Route::post('/spaces/{space}/sections', [TasksSpaceSettingsController::class, 'createSection'])
                ->name('app.sections');
        // ⚠️ WHICH SCREENS THIS BOARD OFFERS — and `/{space}/tabs`, NOT
        // `/spaces/{space}/views`, which is already a different feature: the
        // reader's own NAMED ARRANGEMENTS (SavedViewController). Two things
        // called "views" one path segment apart is the kind of collision that
        // is obvious today and invisible in six months.
        //
        // ⚠️ THE OWNER'S ROLE, not the editor's that the sections and labels
        // below carry. Turning a tab off changes what every reader of the board
        // is offered without touching a task — see the controller.
        Route::post('/spaces/{space}/tabs', [TasksSpaceSettingsController::class, 'tabs'])
            ->where('space', SpacePath::PATTERN)
                ->name('app.tabs');
        Route::post('/spaces/{space}/sections/reorder', [TasksSpaceSettingsController::class, 'reorderSections'])
                ->name('app.sections.reorder');
        // ⚠️ ITS OWN ROUTE, and gated exactly like the rename beside it. How
        // many cards a column is meant to hold is a fact about how the team
        // means to work, stated on a heading everybody on the board reads — an
        // editor's act, not a personal preference. It refuses nothing: nothing
        // anywhere reads the stored number to decide whether a write may
        // happen.
        Route::post('/sections/{section}/limit', [TasksSpaceSettingsController::class, 'setSectionLimit'])
            ->whereNumber('section')
                ->name('app.sections.limit');
        // ⚠️ AND ITS OWN ROUTE FOR THE SAME REASON THE LIMIT HAS ONE, which is
        // the second time this argument has been made and so is now the rule:
        // `SectionRequest` has `name` required because it also creates, so a
        // description folded into /update would post a name it did not mean to
        // change. What the column is FOR, on a heading everybody on the board
        // reads — an editor's act, like the name and the limit beside it.
        // How a column is recognised in a row of six — a LABEL, not a rule, so
        // it is the editor's like the name and the description beside it. Its
        // own route for the third time, for the reason /limit gives.
        Route::post('/sections/{section}/colour', [TasksSpaceSettingsController::class, 'setSectionColour'])
            ->whereNumber('section')
                ->name('app.sections.colour');
        Route::post('/sections/{section}/description', [TasksSpaceSettingsController::class, 'setSectionDescription'])
            ->whereNumber('section')
                ->name('app.sections.description');
        Route::post('/sections/{section}/update', [TasksSpaceSettingsController::class, 'updateSection'])
                ->name('app.sections.update');
        Route::post('/sections/{section}/duplicate', [TasksSpaceSettingsController::class, 'duplicateSection'])
                ->name('app.sections.duplicate');
        Route::post('/sections/{section}/delete', [TasksSpaceSettingsController::class, 'deleteSection'])
                ->name('app.sections.delete');
        Route::post('/spaces/{space}/labels', [TasksSpaceSettingsController::class, 'createLabel'])
                ->name('app.labels.store');
        Route::post('/labels/{label}/update', [TasksSpaceSettingsController::class, 'updateLabel'])
                ->name('app.labels.update');
        Route::post('/labels/{label}/delete', [TasksSpaceSettingsController::class, 'deleteLabel'])
                ->name('app.labels.delete');

        // Custom fields — defined per board, like sections and labels, and at
        // the same edit level for the same reason: it changes how the board
        // works for everybody in it.
        Route::post('/spaces/{space}/fields', [TasksSpaceSettingsController::class, 'createField'])
                ->name('app.fields');
        // ⚠️ ITS OWN ENDPOINT, not a flag on the one above. The catalog decides
        // the name, the type and the choices; a `template=` on the create
        // endpoint would mean a request carrying a name that is ignored.
        Route::post('/spaces/{space}/fields/template', [TasksSpaceSettingsController::class, 'addTemplateField'])
                ->name('app.fields.template');
        Route::post('/spaces/{space}/fields/reorder', [TasksSpaceSettingsController::class, 'reorderFields'])
                ->name('app.fields.reorder');
        Route::post('/fields/{field}/update', [TasksSpaceSettingsController::class, 'updateField'])
                ->name('app.fields.update');
        Route::post('/fields/{field}/delete', [TasksSpaceSettingsController::class, 'deleteField'])
                ->name('app.fields.delete');

        // Teams are workspace-level: a roster change moves access on every space
        // the team is granted on at once.
        //
        // ⚠️ `tenant.admin` ON ALL SEVEN, AND NOT ONLY ON THE TAB THAT SHOWS
        // THEM. The Teams screen is gated as part of the Settings group now,
        // and a gate that hides a page while leaving its writes open is the
        // exact failure app/Helpers/gates.php names: a link that is not drawn
        // is still a URL that can be typed, and these are the seven URLs the
        // hidden page would have posted to.
        //
        // ⚠️ IT IS A SECOND GATE, NOT A REPLACEMENT.
        // TaskTeamService::assertCanManageTeams() still asks
        // canEditApp() — a different axis, about what somebody may do on a
        // board — and both must pass. Which is a TIGHTENING: an editor who
        // does not run the workspace could create and delete teams before
        // this, though AGENTS.md's tenancy model has always said creating
        // teams is the tenant admin's.
        Route::middleware('tenant.admin')->group(function () {
        Route::post('/teams', [TasksTeamController::class, 'store'])
                ->name('app.teams.store');
        Route::post('/teams/{team}/update', [TasksTeamController::class, 'update'])
                ->name('app.teams.update');
        // Archiving is the reversible one — the team keeps every grant it
        // carries and only leaves the pickers. Delete cascades those grants
        // away, which is why the screen offers archive first.
        Route::post('/teams/{team}/archive', [TasksTeamController::class, 'archive'])
                ->name('app.teams.archive');
        Route::post('/teams/{team}/restore', [TasksTeamController::class, 'restore'])
                ->name('app.teams.restore');
        Route::post('/teams/{team}/delete', [TasksTeamController::class, 'destroy'])
                ->name('app.teams.delete');
        Route::post('/teams/{team}/members', [TasksTeamController::class, 'addMember'])
                ->name('app.teams.members');
        Route::post('/teams/{team}/members/remove', [TasksTeamController::class, 'removeMember'])
                ->name('app.teams.members.remove');
        });

        // --- Where the board used to live ---
        //
        // A board was served from the ROOT: `/13`, and `/13/settings`,
        // `/13/sections`, `/13/notes` and sixteen others under it. Every link
        // anybody pasted, bookmarked or mailed has that shape, and a browser
        // still running the previous service worker is holding a cached page
        // whose forms post to it. So the old paths answer, permanently, and
        // redirect.
        //
        // ⚠️ REGISTERED LAST, WHICH IS THE POINT AND NOT AN ACCIDENT OF
        // TIDINESS. `/{space}` at the root is why fifteen rules in this file
        // carried "⚠️ A LITERAL SEGMENT, SO IT MUST STAY ABOVE /{space}" — an
        // ordering contract enforced by comments rather than by the router,
        // where adding `/trash/bulk` in the wrong place silently made it a
        // board id. Below everything, it shadows nothing, and the constraint
        // is gone rather than merely satisfied.
        //
        // ⚠️ 301 FOR THE READ, 308 FOR THE WRITE. A browser turns a 301 on a
        // POST into a GET and drops the body, so a stale page's save would
        // arrive at the new URL as a page request and answer HTML to a
        // `fetch()` expecting JSON. 308 is the permanent redirect that keeps
        // the method and the body.
        //
        // ⚠️ AND THE TARGET IS THE BARE NUMBER, NOT THE CANONICAL SLUG. Naming
        // the board here would mean reading `spaces.name` before anything has
        // asked whether this reader may see the board — a Location header that
        // spells out the name of a board they are about to be 404'd from.
        // SpaceController::show() adds the slug, after the access check.
        Route::get('/{space}', function (int $space) {
            return redirect(SpacePath::for($space), 301);
        })
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->where('space', '[0-9]+')
            ->name('app.show.legacy');
        Route::get('/{space}/{tail}', function (int $space, string $tail) {
            return redirect(SpacePath::for($space) . '/' . $tail, 301);
        })
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->where(['space' => '[0-9]+', 'tail' => '.*']);
        Route::post('/{space}/{tail}', function (int $space, string $tail) {
            return redirect(SpacePath::for($space) . '/' . $tail, 308);
        })
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->where(['space' => '[0-9]+', 'tail' => '.*']);

        // Devices — pairing a phone with the offline outbox's own API. See
        // App\Services\Api\DeviceTokens for why this exists instead of the
        // account-wide `$user->createToken('name')`.
        //
        // ⚠️ PERSONAL, LIKE NOTIFICATIONS AND GOALS ABOVE: no `,edit` gate.
        // Every row belongs to the signed-in admin and DeviceTokenController
        // scopes every read and write to `Auth::user()` alone — pairing or
        // revoking a device changes nothing anybody else can see, the same
        // rule that keeps `,edit` off a reader's own calendar feeds.
        //
        // ⚠️ EVERY ONE OF THESE IS A POST, INCLUDING THE REVOKES. CSRF is
        // enforced on the `web` group this file runs in — see AGENTS.md's
        // rule that a state-changing route must never be a GET or
        // `Route::any()`: `isReading()` exempts read verbs before any
        // exemption list is even consulted, so a GET write here would be
        // unprotected no matter what. Revocation is the one irreversible act
        // on this tab (the mint above it can be undone by revoking the row it
        // just made; a revoke cannot be undone at all), so it gets the same
        // treatment as the calendar feed's regenerate/delete.
        //
        // ⚠️ /revoke-all IS REGISTERED BEFORE /{token}/revoke, AND BOTH
        // GUARDS ARE HERE ON PURPOSE — either one alone would already stop
        // "revoke-all" being swallowed as a token id, and this checks out
        // both rather than trusting one:
        //   1. Registration order: Laravel's router tries routes in the
        //      order they were declared and stops at the first URI match, so
        //      the literal `/revoke-all` below is matched before the router
        //      ever tries `{token}` against it.
        //   2. `whereNumber('token')` on the route below: "revoke-all" is not
        //      `\d+`, so even reordered, that constraint alone would make the
        //      router skip past `{token}/revoke` and keep looking — which is
        //      exactly what would let it reach `/revoke-all` regardless of
        //      order.
        // Without EITHER guard, `{token}` is unconstrained and sits at the
        // same segment position as `revoke-all`
        // (`/account/devices/<here>`), so a request for
        // "/devices/revoke-all" would bind `$token = 'revoke-all'`; PHP's
        // implicit string-to-int coercion on the controller's `int $token`
        // parameter then turns that into `destroy(0)` — a 404 that reads as
        // "device 0 doesn't exist" instead of the revoke-everything action the
        // caller asked for. Not assumed: confirmed by asking the booted
        // router which route actually matches
        // `POST /account/devices/revoke-all` — it resolves to
        // `app.account.devices.revoke-all` with no route parameters.
        Route::get('/account/devices', [TasksDeviceTokenController::class, 'index'])
            ->name('app.account.devices');
        Route::post('/account/devices', [TasksDeviceTokenController::class, 'store'])
            ->name('app.account.devices.store');
        Route::post('/account/devices/revoke-all', [TasksDeviceTokenController::class, 'destroyAll'])
            ->name('app.account.devices.revoke-all');
        Route::post('/account/devices/{token}/revoke', [TasksDeviceTokenController::class, 'destroy'])
            ->whereNumber('token')
            ->name('app.account.devices.revoke');
    });
