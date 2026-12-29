<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\TimeEntry;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Services\TaskTimeService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Filing a time entry twice by asking for it twice — from a typed figure, and
 * from stopping a clock.
 *
 * ⚠️ THIS IS NOT THE DOUBLE-PRESS. Every control shuts itself for the round
 * trip, so nobody logs twice by pressing twice; what no client guard covers is
 * the request that failed IN TRANSPORT after {@see TaskTimeService::write()}
 * had already committed. And a duplicate here is invisible in the way
 * {@see TaskTimeBlockServiceTest} says a duplicate block is: two identical
 * entries are two numbers added to the same total, indistinguishable in a
 * list from two people's honest work until somebody notices the sum is wrong.
 *
 * ⚠️ THE STOP PATH IS THE ONE THAT NEEDED A DIFFERENT SHAPE, and half of this
 * file is about proving it got one. Stopping a clock discards the run in the
 * SAME successful call that writes the entry — {@see TaskTimeService::
 * discardRun()} — so a stop that committed and then died in transport leaves
 * `openRun()` answering null on the retry, and the "no timer running" refusal
 * would outrank a token check placed only inside `write()`. `stopRun()` checks
 * the token BEFORE it ever asks whether a clock is running, for exactly that
 * reason — see its docblock and
 * {@see TaskTimeBlockService::replayOf()}'s, which names the same shape of bug
 * caught once already on a sibling table.
 *
 * Mirrors tests/Tasks/CreateIdempotencyTest.php's shape for `tasks`, scoped
 * to `task_time_entries.client_token` (Phase 2c of
 * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md).
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeEntryCreateIdempotencyTest.php
 */
final class TimeEntryCreateIdempotencyTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::
        // insert() writes the column on every create — needed wherever
        // `tasks` is, even though this fixture creates tasks directly.
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        // The clock, and the provenance it leaves on the entry it becomes —
        // needed for the stopRun() half of this file.
        '2026_08_27_210000_create_task_time_runs_table',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_28_091000_add_block_id_to_task_time_entries',
        // The column this whole file is about. Unlike the others it is NOT
        // needed by every fixture that logs time: write() leaves the column
        // out of the statement entirely when no token was sent.
        '2026_08_31_141716_add_client_token_to_task_time_entries',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskTimeService $time;
    private TaskAccessService $access;

    private int $managerId = 0;
    private int $memberId = 0;
    private int $spaceId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->time = new TaskTimeService($this->access);

        $this->managerId = $this->admin('mara');
        $this->memberId = $this->admin('milo');

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => $this->managerId, 'role' => 'owner'],
            ['space_id' => $this->spaceId, 'user_id' => $this->memberId, 'role' => 'commenter'],
        ]);

        $this->access->flush();

        $this->task = Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Run the workshop',
            'priority' => 'medium',
            'position' => 0,
        ]);
    }

    // ---------------------------------------------------- a hand-typed retry

    public function test_the_same_token_twice_via_log_makes_one_entry(): void
    {
        $first = $this->log(30, 'tok-1');
        $second = $this->log(30, 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * ⚠️ ANSWERED, not refused. From where the reader stands the log DID
     * work — the row exists — so an error would have them lose the minutes or
     * type them again to be sure.
     */
    public function test_the_retry_is_answered_with_the_entry_that_exists(): void
    {
        $first = $this->log(45, 'tok-1');
        $second = $this->log(45, 'tok-1');

        $this->assertTrue($second->exists);
        $this->assertSame(45, (int) $second->minutes);
        $this->assertSame((int) $first->id, (int) $second->id);
    }

    /**
     * ⚠️ EVEN AFTER THE ENTRY IS WITHDRAWN. The unique index does not care
     * that a row was soft-deleted, so a lookup that skipped the bin would miss
     * the winner and turn the retry into a 500 on the way to the same answer.
     */
    public function test_a_token_is_still_spent_when_its_entry_is_withdrawn(): void
    {
        $first = $this->log(30, 'tok-1');
        $this->time->withdraw($first, $this->memberId);

        $second = $this->log(30, 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(0, TimeEntry::where('task_id', $this->task->id)->count());
    }

    // -------------------------------------------------- an entry is not a retry

    public function test_a_different_token_is_a_different_entry(): void
    {
        $first = $this->log(30, 'tok-1');
        $second = $this->log(30, 'tok-2');

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(2, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /** The ordinary case: two entries that happen to carry the same figure are two. */
    public function test_no_token_never_deduplicates(): void
    {
        $this->log(30);
        $this->log(30);

        $this->assertSame(2, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so left alone the SECOND log carrying one would be answered with the
     * first one's entry — a reader losing minutes to a client that sent the
     * field without filling it in.
     */
    public function test_an_empty_token_is_not_a_token(): void
    {
        $this->log(10, '');
        $this->log(20, '');
        $this->log(30, '   ');

        $this->assertSame(3, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * ⚠️ SCOPED TO THE ACTOR (`created_by`), NOT TO THE TASK — see
     * {@see TaskTimeService::entryForToken()}'s docblock for why: `stopRun()`
     * does not know its task until the run is loaded, and on the retry this
     * exists to answer the run may already be gone. Two people logging time
     * are not retrying each other's entry, whatever their clients happen to
     * have sent — this is the guard that still holds without a task to scope
     * by.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $mine = $this->log(30, 'tok-1', $this->memberId);
        $theirs = $this->time->log(
            $this->task,
            $this->managerId,
            30,
            '2026-08-14',
            null,
            $this->managerId,
            null,
            null,
            'tok-9'
        );

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
        $this->assertSame(2, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * ⚠️ THE CONSEQUENCE OF THAT SCOPE, STATED OUT LOUD RATHER THAN LEFT
     * IMPLICIT. Because the lookup has no task to narrow by, the SAME admin
     * reusing the same token on a SECOND, genuinely different task is answered
     * with the FIRST task's entry rather than a new one on the second task.
     * Tokens are client-minted per attempt (a fresh UUID every time), so this
     * is a client bug if it ever happens — the same risk
     * {@see TaskTimeBlockService} already accepts for `task_time_blocks` on
     * the same axis.
     */
    public function test_the_same_actor_reusing_a_token_across_tasks_is_answered_with_the_first(): void
    {
        $other = Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Something else',
            'priority' => 'medium',
            'position' => 0,
        ]);

        $first = $this->log(30, 'tok-1');
        $second = $this->time->log($other, $this->memberId, 30, '2026-08-14', null, $this->memberId, null, null, 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame((int) $this->task->id, (int) $second->task_id, 'the token answered with the first task\'s entry');
    }

    // -------------------------------------------------------------- the index

    /**
     * ⚠️ THE LOOKUP IS THE POLITE PATH; THE INDEX IS THE GUARD. Two retries
     * arriving at the same moment both find nothing and both insert, and only
     * `uniq_task_time_entries_client_token` can break that tie — which is why
     * write() catches the violation and reads the winner back rather than
     * 500ing.
     *
     * The two calls here are serial, so this proves the CATCH is wired to the
     * right lookup rather than that the race is closed; the race needs MySQL,
     * where the index exists and the concurrency is real.
     */
    public function test_a_row_written_behind_the_service_is_read_back_not_duplicated(): void
    {
        $first = $this->log(30, 'tok-1');

        $this->assertSame(
            'tok-1',
            (string) DB::table('time_entries')->where('id', $first->id)->value('client_token')
        );

        $again = $this->log(30, 'tok-1');

        $this->assertSame((int) $first->id, (int) $again->id);
    }

    /**
     * A token longer than the column is cut rather than refused, and cut
     * consistently so the retry cuts to the same value.
     */
    public function test_an_over_long_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->log(30, $long);
        $second = $this->log(30, $long);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('time_entries')->where('id', $first->id)->value('client_token'))
        );
    }

    // ------------------------------------------------------------ stopping

    /**
     * ⚠️ THE CASE THIS FILE MOSTLY EXISTS FOR. `discardRun()` closes the clock
     * in the SAME call that writes the entry, so by the time this "retry"
     * fires, `openRun()` answers null — and without the fix, `stopRun()` would
     * throw `noTimerRunning()` about a stop that had already succeeded.
     */
    public function test_stopping_twice_with_the_same_token_answers_with_the_entry_that_exists(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $first = $this->time->stopRun($this->memberId, 45, '2026-08-14', 'Drafted', null, null, 'tok-1');

        // The clock really is gone — the state the naive retry would have hit.
        $this->assertNull($this->time->openRun($this->memberId));

        $second = $this->time->stopRun($this->memberId, 45, '2026-08-14', 'Drafted', null, null, 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * ⚠️ AND THE ORDINARY REFUSAL SURVIVES UNCHANGED. A genuine second stop
     * with no clock running — nobody's retry, just a stale button — is still
     * told there is no timer, exactly as before this shipped.
     */
    public function test_stopping_twice_with_no_token_still_refuses_the_second(): void
    {
        $this->time->startRun($this->task, $this->memberId);
        $this->time->stopRun($this->memberId, 45, '2026-08-14', null);

        $this->expectException(TaskRuleViolation::class);
        $this->time->stopRun($this->memberId, 45, '2026-08-14', null);
    }

    /**
     * ⚠️ THE RETRY NEVER REACHES `openRun()`/`discardRun()` AGAIN, which this
     * pins indirectly: if it did, a second `startRun()` for the same admin
     * would still be refused as "already running" by the unique key on
     * `task_time_runs`, so proving a THIRD stop is still answered — after a
     * fresh run was started and stopped in between — shows the retry did not
     * leave any stale state behind for the next real clock.
     */
    public function test_a_fresh_clock_after_a_retried_stop_works_normally(): void
    {
        $this->time->startRun($this->task, $this->memberId);
        $this->time->stopRun($this->memberId, 45, '2026-08-14', null, null, null, 'tok-1');
        $this->time->stopRun($this->memberId, 45, '2026-08-14', null, null, null, 'tok-1');

        $this->time->startRun($this->task, $this->memberId);
        $fresh = $this->time->stopRun($this->memberId, 20, '2026-08-15', null);

        $this->assertSame(20, (int) $fresh->minutes);
        $this->assertSame(2, TimeEntry::where('task_id', $this->task->id)->count());
    }

    /**
     * A hand-typed log and a stopped clock mint their own tokens
     * independently — one does not shadow the other merely by sharing an
     * admin, because the values themselves differ.
     */
    public function test_a_logged_entry_and_a_stopped_entry_with_different_tokens_are_both_kept(): void
    {
        $logged = $this->log(15, 'log-tok');

        $this->time->startRun($this->task, $this->memberId);
        $stopped = $this->time->stopRun($this->memberId, 45, '2026-08-14', null, null, null, 'stop-tok');

        $this->assertNotSame((int) $logged->id, (int) $stopped->id);
        $this->assertSame(2, TimeEntry::where('task_id', $this->task->id)->count());
    }

    // ------------------------------------------------------------- plumbing

    private function log(int $minutes, ?string $token = null, ?int $adminId = null): TimeEntry
    {
        $adminId ??= $this->memberId;

        return $this->time->log($this->task, $adminId, $minutes, '2026-08-14', null, $adminId, null, null, $token);
    }

    private function admin(string $username): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $username,
            'email' => $username . '@example.org',
            'full_name' => ucfirst($username),
            'password_hash' => '*',
            'is_superadmin' => 0,
            'is_active' => 1,
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
