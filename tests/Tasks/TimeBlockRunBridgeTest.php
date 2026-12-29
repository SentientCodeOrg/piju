<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Stopping a clock inside an hour you had set aside for the same work —
 * phase 7 of dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md, the
 * "Focus ↔ block" line in "Semantics with the existing trio".
 *
 * ⚠️ IT IS AN OFFER AND NEVER AN ACT, which is the whole design and the whole
 * of what this file pins. `POST /tasks/timer/stop` writes the entry and clears
 * the run exactly as it always did, and ADDITIVELY carries `time_block` when
 * this reader has an open block of their own whose window covers the moment
 * they stopped. Nothing here ticks anything: the run may have been a false
 * start, and the client asks.
 *
 * ⚠️ ADDITIVE IN BOTH DIRECTIONS, INSIDE ONE DEPLOY. The key is ABSENT when
 * there is nothing to offer, never present and null — a cached client from
 * before this shipped and one from after it read the same sentence out of the
 * same response.
 *
 * ⚠️ AND THE STOP MUST SURVIVE A TABLE THAT IS NOT THERE YET. The entry is
 * already written by the time the block is looked for, so an instance in a
 * deploy's code-before-migrate gap has to lose the QUESTION and never the 200
 * that tells the reader their afternoon was recorded. The write the offer
 * leads to keeps the loud posture every block endpoint has — this file only
 * pins the read.
 *
 * {@see TaskTimeBlockServiceTest} covers `openBlockCovering()`'s own
 * boundaries exhaustively — start inclusive, end exclusive, overlaps, bare
 * blocks, other days. This file is the layer on top: that the endpoint asks
 * the right question at the right moment and shapes the answer additively.
 *
 * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — the rule
 * TimeBlockEndpointsTest states at length. postAs() below is the one place it
 * is done, so every request goes through it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeBlockRunBridgeTest.php
 */
final class TimeBlockRunBridgeTest extends TestCase
{
    // For dropTableForTest(), which puts the schema back afterwards — see
    // the trait for why nothing else may drop a table in this suite.
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        // The clock this file stops, and the provenance it leaves behind.
        '2026_08_27_210000_create_task_time_runs_table',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        // The table the offer is about.
        '2026_08_27_235500_create_task_time_blocks_table',
        // ⚠️ ITS MIGRATION GUARDS ON THE TABLE ABOVE EXISTING, so the order
        // here is load-bearing rather than tidy.
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // ⚠️ AND THE COLUMN THE OTHER DIRECTION LANDS IN — phase T1 of
        // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. The
        // offer above travels back with the ANSWER; a `block_id` in the stop's
        // BODY travels out with the press, and without this column every one of
        // those cases would pass by writing nothing anywhere.
        '2026_08_28_091000_add_block_id_to_task_time_entries',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /** 09:30 on the day every block below is planned for. */
    private const NOW = '2026-08-28 09:30:00';
    private const TODAY = '2026-08-28';

    private TaskAccessService $access;
    private TaskTimeBlockService $blocks;
    private TaskTimeService $time;

    /**
     * ⚠️ HOLDS `module_tasks_edit` AS WELL AS VIEW, unlike
     * TimeBlockEndpointsTest's actor. `/tasks/timer/stop` is gated
     * `module:module_tasks,edit` — the module's own bare grant, which
     * TaskTimeService then narrows to comment rights on the board — so the
     * reader who stops a clock is not the view-only admin that file exists to
     * prove blocks are open to. The BLOCK half of this bridge still carries no
     * edit gate; that is TimeBlockEndpointsTest's subject, not this one's.
     */
    private User $reader;
    private User $otherAdmin;

    private int $spaceId = 0;
    private int $taskId = 0;
    private int $otherTaskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->blocks = new TaskTimeBlockService();
        $this->time = app(TaskTimeService::class);

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->otherAdmin = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);

        // ⚠️ BOTH ADMINS ARE ON THE BOARD, deliberately. The cross-admin case
        // below has to fail because of the block's OWNER and not because the
        // other admin could not see the task — a fixture where they cannot
        // proves the wrong rule.
        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => (int) $this->reader->id, 'role' => 'owner'],
            ['space_id' => $this->spaceId, 'user_id' => (int) $this->otherAdmin->id, 'role' => 'owner'],
        ]);
        $this->access->flush();

        $this->taskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Rebuild the donor welcome sequence',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $this->otherTaskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Something else entirely',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        // ⚠️ FROZEN, NOT REAL WALL-CLOCK TIME. The controller asks
        // Carbon::now() for both the day and the minute, and every block below
        // is placed against this — the pattern HomeTodayCardTest, StatsPageTest
        // and TaskOverdueTest all use.
        Carbon::setTestNow(self::NOW);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    // -------------------------------------------------------- the offer

    /**
     * ⚠️ THE WHOLE BRIDGE IN ONE CASE. A clock stopped at 09:30 inside a block
     * running 09:00–10:00 comes back with that block named — and named by its
     * WINDOW rather than by the task, because the reader has just stopped a
     * clock on the task and repeating its title would say the same thing
     * twice.
     */
    public function test_stopping_inside_an_open_block_carries_it_back_as_an_offer(): void
    {
        $block = $this->planBlock($this->taskId, '09:00', 60);

        $response = $this->stop();

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertSame((int) $block->id, (int) $response->json('time_block.id'));
        $this->assertSame(
            TaskTimeBlockService::windowLabel($block),
            $response->json('time_block.label')
        );
        // The label really does name a start and a length rather than an id.
        $this->assertStringStartsWith('09:00 · ', (string) $response->json('time_block.label'));
    }

    /**
     * ⚠️ AND THE STOP ITSELF IS UNCHANGED. The entry is written, the run is
     * gone, and the three keys the drawer has always read are still there —
     * the offer is a fourth, never a replacement.
     */
    public function test_the_offer_does_not_change_what_a_stop_already_answered(): void
    {
        $this->planBlock($this->taskId, '09:00', 60);

        $response = $this->stop(45);

        $response->assertStatus(200);
        $this->assertSame($this->taskId, (int) $response->json('task_id'));
        $this->assertSame(45, (int) $response->json('total_minutes'));
        $this->assertNotNull($response->json('entry_id'));
        $this->assertSame(45, (int) DB::table('time_entries')->value('minutes'));
        $this->assertNull($this->time->openRun((int) $this->reader->id));
    }

    /**
     * ⚠️ OFFERED, NEVER PERFORMED — the design doc's own "never silently: the
     * run may have been a false start". The block is untouched by the stop
     * whatever the client does next.
     */
    public function test_the_stop_never_ticks_the_block_itself(): void
    {
        $block = $this->planBlock($this->taskId, '09:00', 60);

        $this->stop()->assertStatus(200);

        $this->assertNull(
            DB::table('time_blocks')->where('id', $block->id)->value('completed_at'),
            'stopping a clock ticked the block on its own'
        );
    }

    // ------------------------------------------------- when there is none

    /**
     * ⚠️ ABSENT, NEVER PRESENT-AND-NULL. That is what makes the key additive
     * in both directions: a client that has never heard of it and one that
     * has read the same sentence out of the same response.
     */
    public function test_a_stop_outside_any_block_carries_no_key_at_all(): void
    {
        $response = $this->stop();

        $response->assertStatus(200);
        $this->assertArrayNotHasKey('time_block', (array) $response->json());
    }

    /**
     * ⚠️ A BLOCK ALREADY TICKED HAS NOTHING TO OFFER. Asking "mark it done?"
     * about something already done is a question with no answer that changes
     * anything.
     */
    public function test_a_completed_block_is_not_offered(): void
    {
        $block = $this->planBlock($this->taskId, '09:00', 60);
        $this->blocks->complete((int) $this->reader->id, (int) $block->id, true);

        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());
    }

    /**
     * ⚠️ `WHERE user_id = ?`, THE ONLY ACCESS MODEL THIS TABLE HAS. Two
     * people working the same task each plan their own hours, and a clock one
     * of them stops must never be offered the other's morning — even though
     * both can see the task perfectly well.
     */
    public function test_another_admins_block_is_never_offered(): void
    {
        $this->blocks->create((int) $this->otherAdmin->id, [
            'task_id' => $this->taskId,
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());
    }

    /**
     * ⚠️ BOTH ENDS OF THE WINDOW, OVER HTTP. `openBlockCovering()`'s own test
     * walks the minute boundaries; this is the same rule seen from where the
     * reader stands — a block that has not started and a block that ended on
     * the very minute the clock stopped are both "not the stretch I am in".
     */
    public function test_a_block_outside_the_stop_moment_is_not_offered(): void
    {
        // Ends at 09:30 exactly: the end is exclusive, so 09:30 is outside it.
        $ended = $this->planBlock($this->taskId, '08:30', 60);
        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());

        $this->blocks->delete((int) $this->reader->id, (int) $ended->id);

        // And one that has not started yet.
        $this->planBlock($this->taskId, '10:00', 60);
        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());
    }

    /**
     * ⚠️ THE BLOCK HAS TO BE ABOUT THE WORK THE CLOCK WAS ON. An hour set
     * aside for something else, running at the same moment, is a different
     * sentence — and offering it would tick a plan for work the reader has not
     * done.
     */
    public function test_a_block_on_another_task_is_not_offered(): void
    {
        $this->planBlock($this->otherTaskId, '09:00', 60);

        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());
    }

    /**
     * ⚠️ A BARE BLOCK HAS NO TASK TO BE ABOUT. "Lunch" from 09:00 to 10:00 is
     * an hour of the day, not an hour of the work whose clock just stopped.
     */
    public function test_a_bare_block_covering_the_same_hour_is_not_offered(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Lunch',
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertArrayNotHasKey('time_block', (array) $this->stop()->json());
    }

    // ---------------------------------------------------- the young table

    /**
     * ⚠️ THE ONE FAILURE THIS PATH CANNOT HAVE. A deploy checks out code
     * before it migrates, and inside that window every read of
     * `task_time_blocks` throws — but by the time this one runs the ENTRY IS
     * ALREADY WRITTEN and the run is gone. A 500 here would tell a reader
     * their afternoon was not recorded when it was, and the obvious next move
     * is to type it again.
     *
     * ⚠️ AND THE GUARD HAS TO BE AT THE CALL SITE, not in the service: the
     * service is the one reader of that table and its other callers want the
     * throw. TaskController::blockToOffer() carries it, with `Throwable`
     * IMPORTED — a bare `catch (Throwable)` inside that namespace resolves to
     * a class that does not exist, which is exactly the inert guard this test
     * would not have noticed.
     */
    public function test_a_stop_still_succeeds_when_the_blocks_table_is_not_there_yet(): void
    {
        $this->dropTableForTest('time_blocks');

        $response = $this->stop(30);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertArrayNotHasKey('time_block', (array) $response->json());
        $this->assertSame(30, (int) DB::table('time_entries')->value('minutes'));
        $this->assertNull($this->time->openRun((int) $this->reader->id));
    }

    // ------------------------------------------- the press names its block

    /**
     * ⚠️ THE OTHER DIRECTION ENTIRELY, and the two must not be confused. Every
     * case above is about the ANSWER carrying a block back as a question; this
     * is the PRESS carrying one out — phase T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "stop
     * writes the block's own linkage", which is what makes per-block actuals
     * possible in a later phase.
     *
     * ⚠️ IT RIDES `TimeEntryRequest`'s EXISTING `block_id` KEY, the one the
     * block menu's own log offer already sends to `/tasks/items/{task}/time`.
     * No new field, no new validation rule.
     */
    public function test_a_stop_that_names_its_block_files_the_entry_against_it(): void
    {
        $block = $this->planBlock($this->taskId, '09:00', 60);

        $response = $this->stop(30, (int) $block->id);

        $response->assertStatus(200);
        $this->assertSame(
            (int) $block->id,
            (int) DB::table('time_entries')->value('block_id')
        );
    }

    /**
     * ⚠️ AND IT IS STILL THE SAME STOP. The entry lands, the run is gone, and
     * the offer still comes back — naming the block on the way out does not
     * make it the answer's business on the way back.
     */
    public function test_naming_the_block_changes_nothing_else_about_the_stop(): void
    {
        $block = $this->planBlock($this->taskId, '09:00', 60);

        $response = $this->stop(45, (int) $block->id);

        $response->assertStatus(200);
        $this->assertSame(45, (int) $response->json('total_minutes'));
        $this->assertSame((int) $block->id, (int) $response->json('time_block.id'));
        $this->assertNull($this->time->openRun((int) $this->reader->id));
    }

    /** A stop that names nothing is exactly the stop that always shipped. */
    public function test_a_stop_that_names_no_block_files_no_linkage(): void
    {
        $this->planBlock($this->taskId, '09:00', 60);

        $this->stop()->assertStatus(200);

        $this->assertNull(DB::table('time_entries')->value('block_id'));
    }

    /**
     * ⚠️ `WHERE user_id = ?` AGAIN, FROM THE OTHER SIDE. The offer above never
     * NAMES somebody else's morning; this refuses to be FILED against one — and
     * a 404 rather than a 403, the family's answer for this table: a block that
     * is not yours and one that was never there are the same refusal.
     *
     * ⚠️ AND THE CLOCK IS STILL RUNNING AFTERWARDS, which is what makes
     * refusing safe here where `log()` degrades instead. Nothing had been
     * written when the id was weighed, so the reader presses stop again.
     */
    public function test_another_admins_block_is_a_404_and_the_clock_survives(): void
    {
        $foreign = $this->blocks->create((int) $this->otherAdmin->id, [
            'task_id' => $this->taskId,
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->stop(30, (int) $foreign->id)->assertStatus(404);

        $this->assertNotNull($this->time->openRun((int) $this->reader->id));
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ A BLOCK OF THE READER'S OWN THAT PLANS OTHER WORK IS REFUSED TOO. This
     * is the half `TaskTimeService::ownedBlockId()` cannot check: it asks only
     * whose the block is, so an hour set aside for something else would be
     * accepted and the afternoon would be attached to the wrong plan.
     */
    public function test_an_own_block_on_another_task_is_a_404(): void
    {
        $elsewhere = $this->planBlock($this->otherTaskId, '09:00', 60);

        $this->stop(30, (int) $elsewhere->id)->assertStatus(404);

        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /** A block id that names nothing at all is the same refusal. */
    public function test_a_block_that_was_never_there_is_a_404(): void
    {
        $this->stop(30, 987654)->assertStatus(404);

        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ AND THE YOUNG TABLE DEGRADES RATHER THAN REFUSING, which is the one
     * exception. Inside a deploy's code-before-migrate window the block table
     * cannot be asked, so there is no question to answer — and losing an
     * afternoon over a note about which morning it came from is the failure
     * this whole family is written against.
     */
    public function test_a_named_block_is_dropped_rather_than_refused_when_the_table_is_gone(): void
    {
        $this->dropTableForTest('time_blocks');

        $response = $this->stop(30, 4242);

        $response->assertStatus(200);
        $this->assertSame(30, (int) DB::table('time_entries')->value('minutes'));
        $this->assertNull(DB::table('time_entries')->value('block_id'));
        $this->assertNull($this->time->openRun((int) $this->reader->id));
    }

    // ------------------------------------------ the refusals, said in words

    /**
     * ⚠️ THE STATUS IS THE DESIGN'S AND THE BODY IS THE FAMILY'S. Both of the
     * stop's designed refusals reached the controller as a bare
     * `ModelNotFoundException`, which Laravel renders as
     * `{"message": "No query results for model [App\\Models\\…] 12"}` — a
     * sentence written for a stack trace, shown to somebody who pressed stop,
     * and which web/runChip.ts then dropped on the floor entirely (it read only
     * `error`) in favour of "Could not save".
     *
     * ⚠️ ONE SENTENCE FOR THREE CASES, unchanged: somebody else's block, a block
     * that was never there and a block about different work say the same thing,
     * because telling them apart would tell a caller which ids exist.
     */
    public function test_a_refused_block_says_so_in_the_readers_own_words(): void
    {
        $elsewhere = $this->planBlock($this->otherTaskId, '09:00', 60);

        $this->stop(30, (int) $elsewhere->id)
            ->assertStatus(404)
            ->assertJson([
                'success' => false,
                'error' => __('app.run_stop_block_unknown'),
            ]);
    }

    /**
     * ⚠️ AND THE BINNED TASK NAMES THE WAY OUT, which is the whole reason it
     * has a sentence of its own. A run on a task somebody has since deleted can
     * never be stopped — there is nowhere for the minutes to land — so without
     * being told, the reader presses a button that will never work, with a full
     * clock and no idea that throwing it away is allowed.
     */
    public function test_a_run_on_a_binned_task_says_the_way_out_is_to_discard(): void
    {
        $this->time->startRun(Task::query()->findOrFail($this->taskId), (int) $this->reader->id);
        Task::query()->findOrFail($this->taskId)->delete();

        $this->postAs($this->reader, '/timer/stop', [
            'minutes' => 30,
            'entry_date' => self::TODAY,
            'note' => null,
        ])->assertStatus(404)->assertJson([
            'success' => false,
            'error' => __('app.run_stop_task_gone'),
        ]);

        $this->assertNotNull($this->time->openRun((int) $this->reader->id));
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ THE STALE TAB, THROUGH THE ENDPOINT. One admin has at most one open
     * run, so `started_at` is that run's whole identity — and a tab left open
     * on last Tuesday holds it along with a figure computed from it. Without
     * the cross-check the server takes the figure and files it against whatever
     * is running now.
     */
    public function test_a_stop_naming_another_clock_is_refused_with_a_sentence(): void
    {
        $this->time->startRun(Task::query()->findOrFail($this->taskId), (int) $this->reader->id);

        $this->postAs($this->reader, '/timer/stop', [
            'minutes' => 30,
            'entry_date' => self::TODAY,
            'note' => null,
            'started_at' => Carbon::parse(self::TODAY . ' 09:00:00')->subDays(4)->toIso8601String(),
        ])->assertStatus(422)->assertJson([
            'success' => false,
            'error' => __('app.run_stop_moved'),
        ]);

        $this->assertNotNull($this->time->openRun((int) $this->reader->id), 'the clock was cleared');
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ AND THE CLOCK THE READER IS ACTUALLY LOOKING AT GOES THROUGH, spelt
     * the way the payload published it: the row holds a database datetime and
     * `runPayload()` publishes ISO 8601 with an offset, so this compares the
     * INSTANT and never the string.
     */
    public function test_a_stop_naming_the_open_clock_is_accepted(): void
    {
        $this->time->startRun(Task::query()->findOrFail($this->taskId), (int) $this->reader->id);

        $said = $this->time->runPayload($this->time->openRun((int) $this->reader->id))['started_at'];

        $this->postAs($this->reader, '/timer/stop', [
            'minutes' => 30,
            'entry_date' => self::TODAY,
            'note' => null,
            'started_at' => $said,
        ])->assertStatus(200)->assertJson(['success' => true]);

        $this->assertSame(30, (int) DB::table('time_entries')->value('minutes'));
        $this->assertNull($this->time->openRun((int) $this->reader->id));
    }

    // -------------------------------------------------------------- helpers

    /**
     * Start a clock on the reader's task and stop it through the endpoint.
     *
     * ⚠️ THE RUN IS STARTED THROUGH THE SERVICE, not through
     * `/tasks/items/{task}/timer/start`. What is under test is the STOP's
     * answer, and arranging the run over HTTP would put a second endpoint's
     * gates in front of every case here for nothing.
     *
     * @param int $minutes What the reader says the run was worth.
     * @param int|null $blockId The planned hour the press came out of — absent
     *        on every case that predates phase T1, which is the shape those
     *        cases are pinning.
     * @return TestResponse
     */
    private function stop(int $minutes = 25, ?int $blockId = null): TestResponse
    {
        $this->time->startRun(Task::query()->findOrFail($this->taskId), (int) $this->reader->id);

        $payload = [
            'minutes' => $minutes,
            'entry_date' => self::TODAY,
            'note' => null,
        ];

        // ⚠️ ABSENT RATHER THAN PRESENT-AND-NULL, so the unchanged cases post
        // the very body a client from before this shipped posts.
        if ($blockId !== null) {
            $payload['block_id'] = $blockId;
        }

        return $this->postAs($this->reader, '/timer/stop', $payload);
    }

    /**
     * One of the reader's own blocks on today, against a task.
     *
     * @param int $taskId
     * @param string $startTime `H:i`.
     * @param int $minutes
     * @return \App\Models\TimeBlock
     */
    private function planBlock(int $taskId, string $startTime, int $minutes)
    {
        return $this->blocks->create((int) $this->reader->id, [
            'task_id' => $taskId,
            'block_date' => self::TODAY,
            'start_time' => $startTime,
            'duration_minutes' => $minutes,
        ]);
    }

    /**
     * @param User $admin
     * @param string $uri
     * @param array<string, mixed> $payload
     * @return TestResponse
     */
    private function postAs(User $admin, string $uri, array $payload = []): TestResponse
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->postJson($uri, $payload);
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'password_hash' => '*',
            'is_superadmin' => 0,
            'is_active' => 1,
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
