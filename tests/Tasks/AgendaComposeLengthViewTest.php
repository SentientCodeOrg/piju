<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskComposeDefaults;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * How long the composer standing on the agenda's clock draws a block.
 *
 * The number reaches agenda.js as one attribute on the canvas, and everything
 * that file does with it — the height it draws, the length it sends, how far the
 * composer walks on afterwards — is checked in tests/js/. What can only be
 * checked from here is whether the attribute is on the page at all, and there
 * are three ways for it not to be:
 *
 *  - the reader has chosen no default, and an ABSENT attribute is the point:
 *    agenda.js then draws DayAgenda::DEFAULT_MINUTES and sends NO length, which
 *    is a different task from one stored at sixty minutes. A `0` written out
 *    would be a length the composer had to special-case;
 *  - the mode is not the day. Nothing else draws a clock, and the read that
 *    resolves the answer is skipped rather than thrown away;
 *  - the reader may not write to this board, so there is no composer to size —
 *    and asking would be a query whose answer is drawn nowhere.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/AgendaComposeLengthViewTest.php
 */
final class AgendaComposeLengthViewTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * What the CROSS-BOARD day needs on top of the shared fixture.
     *
     * ⚠️ HERE RATHER THAN IN BuildsTaskSchema, deliberately. My tasks keys its
     * views on the personal space and reads four preference tables on the way
     * to a page; the boards this file is otherwise about need none of them, and
     * widening the shared list to suit one test of one page is how a fixture
     * every suite pays for grows. {@see SavedViewPageTest} carries the same
     * five for the same page.
     */
    private const MY_TASKS_MIGRATIONS = [
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ AND THE GOOGLE TABLES, because My tasks' calendar reads the
        // reader's connected calendars on every window — unlike a board's,
        // which does not. That read is NOT caught: a fixture without them
        // answers the whole page with a 500.
        '2026_08_26_225447_create_task_google_calendar_tables',
        // ⚠️ AND THE SECOND CALENDAR SOURCE. My Tasks' grid asks both on every
        // render — the Google account and the subscribed addresses — and each
        // query is unconditional, so a reader with neither simply matches no
        // rows. Without the tables the page is a 500.
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;

    private User $owner;
    private User $reader;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::MY_TASKS_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->reader = $this->admin('reader', ['module_tasks_view']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ A MEMBER, OR THE PAGE IS A 404 AND THE RULE BELOW IS VACUOUS. The
        // question is what somebody who may SEE this board but not write to it
        // is given, which is a different thing from being kept out of it.
        $spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    /**
     * ⚠️ CONVERTED FOR THE INERTIA FLIP. `SpaceController::show()` no longer
     * writes `data-agenda-minutes` onto a Blade partial — the same fact rides
     * as the top-level `newTaskMinutes` prop, read by `MineAgendaComposer.tsx`.
     * Measured directly off the flipped route (see `SpaceController.php`
     * around `'newTaskMinutes' =>`): it is `$composeDefaults['duration']` when
     * the reader may edit this board and the window is a clock, else `null`.
     */
    public function test_the_day_carries_the_length_this_reader_composes_at(): void
    {
        $this->chooses((int) $this->owner->id, 30);

        $this->assertSame(30, $this->props('day')['newTaskMinutes']);
    }

    /**
     * ⚠️ ABSENT, NOT NOUGHT — still true on the wire. "Nobody has chosen" has
     * to reach the composer as `null`: `TaskComposeDefaults::forAdmin()`
     * answers `'duration' => null` when there is no row, which is a different
     * task from one stored at sixty minutes. The key itself is always present
     * (this is a top-level prop, not a conditional row field) — it is the
     * VALUE that must be null.
     */
    public function test_a_reader_who_has_chosen_nothing_is_given_no_attribute(): void
    {
        $props = $this->props('day');

        $this->assertArrayHasKey('newTaskMinutes', $props);
        $this->assertNull($props['newTaskMinutes']);
    }

    /**
     * ⚠️ A LENGTH NO SCREEN OFFERS IS NO LENGTH. 37 is not one of
     * `TaskComposeDefaults::DURATIONS` (15/30/45/60), so
     * `TaskComposeDefaults::durationOrNull()` clamps it to null on the way
     * out — the prop says nothing rather than sizing a composer nobody can
     * reproduce.
     */
    public function test_a_stored_length_nothing_offers_never_reaches_the_page(): void
    {
        DB::table('compose_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'default_duration_minutes' => 37,
        ]);

        $this->assertNull($this->props('day')['newTaskMinutes']);
    }

    /**
     * ⚠️ RE-POINTED AT THE `newTaskMinutes` PROP — `/mine` answers Inertia
     * unconditionally now (`config('tasks.react_mine')` and
     * `my-tasks.blade.php` are both deleted; `BoardPageReactTest`'s own fix
     * records the same premise going stale). `MyTasksController::mine()`
     * carries the identical `newTaskMinutes` key `SpaceController::show()`
     * does, from the same {@see \App\Services\TaskComposeDefaults}, so this
     * is `self::props()`'s own idiom, over `/mine` rather than a board.
     */
    public function test_the_cross_board_day_carries_it_too(): void
    {
        $this->chooses((int) $this->owner->id, 15);

        $url = '/mine?' . http_build_query(
            ['view' => 'calendar', 'cal' => 'day', 'day' => '2026-08-19']
        );

        $props = $this->actingAs($this->owner)->get($url)->assertOk()->inertiaProps();

        $this->assertSame(15, $props['newTaskMinutes']);
    }

    /**
     * ⚠️ THE DAY AND NOWHERE ELSE. `$composeDefaults` in `SpaceController::
     * show()` is null unless `$calendarWindow->isDay() || isDays()`, so
     * `newTaskMinutes` is null on every other mode whatever the reader chose.
     */
    public function test_no_other_mode_carries_it(): void
    {
        $this->chooses((int) $this->owner->id, 30);

        $this->assertNull($this->props('week')['newTaskMinutes']);
        $this->assertNull($this->props('month')['newTaskMinutes']);
    }

    /**
     * ⚠️ AND NO OTHER VIEW PAYS FOR THE READ. The calendar WINDOW is resolved
     * on every view — the board, the list, the timeline and the bin all carry
     * one — so a gate on `isDay()` alone charged a reader whose last calendar
     * mode was the day an extra query on every page in the product, for a canvas
     * none of them draw. It is the waste `$plan` beside it already refuses.
     */
    public function test_no_view_but_the_calendar_reads_the_preference(): void
    {
        $this->chooses((int) $this->owner->id, 30);

        $this->assertSame(0, $this->composeReads('list'));
        $this->assertSame(0, $this->composeReads('board'));

        // ⚠️ AND THE COUNTERPART, or the three above pass on a page that stopped
        // reading it at all.
        $this->assertSame(1, $this->composeReads('calendar'));
    }

    /**
     * ⚠️ AND ONLY WHERE THERE IS A COMPOSER TO SIZE. There is no separate
     * "the composer is offered" prop on the wire — the composer's own gate is
     * `canEdit` (a viewer draws no composer at all) — so this reader must be
     * refused BOTH the top-level `canEdit` a composer would need to exist and
     * the `newTaskMinutes` that would size it, or the two could drift apart
     * silently.
     */
    public function test_a_reader_who_may_not_write_is_given_neither(): void
    {
        $this->chooses((int) $this->reader->id, 45);

        $props = $this->props('day', $this->reader);

        $this->assertFalse($props['canEdit'], 'a viewer must not be offered the board-wide edit right a composer needs.');
        $this->assertNull($props['newTaskMinutes']);
    }

    /**
     * How many times one view's render reads `task_compose_preferences`.
     *
     * @param string $view
     * @return int
     */
    private function composeReads(string $view): int
    {
        $url = '/spaces/' . $this->spaceId . '?' . http_build_query(
            ['view' => $view, 'cal' => 'day', 'day' => '2026-08-19']
        );

        DB::flushQueryLog();
        DB::enableQueryLog();

        $this->actingAs($this->owner)->get($url)->assertStatus(200);

        $reads = array_filter(
            DB::getQueryLog(),
            static fn (array $query): bool => str_contains($query['query'], 'compose_preferences')
        );

        DB::disableQueryLog();

        return count($reads);
    }

    /**
     * @param int $adminId
     * @param int $minutes
     * @return void
     */
    private function chooses(int $adminId, int $minutes): void
    {
        app(TaskComposeDefaults::class)->remember($adminId, null, null, $minutes, null, null);
    }

    /**
     * @param string $mode 'week' | 'month' | 'day'
     * @param User|null $as
     * @return string
     */
    /**
     * The flipped board route's Inertia props for one calendar mode.
     *
     * @param string $mode 'week' | 'month' | 'day'
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function props(string $mode, ?User $as = null): array
    {
        $window = match ($mode) {
            'week' => ['week' => '2026-08-17'],
            'month' => ['month' => '2026-08'],
            default => ['day' => '2026-08-19'],
        };

        $url = '/spaces/' . $this->spaceId . '?' . http_build_query(
            ['view' => 'calendar', 'cal' => $mode] + $window
        );

        return $this->actingAs($as ?? $this->owner)->get($url)->assertOk()->inertiaProps();
    }
}
