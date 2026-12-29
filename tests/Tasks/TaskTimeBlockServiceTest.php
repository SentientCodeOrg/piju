<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Services\ColumnPreference;
use App\Services\DurationLabel;
use App\Services\TaskAccessService;
use App\Services\TaskPurgeService;
use App\Services\TaskSavedViewService;
use App\Services\TaskTimeBlockService;
use App\Services\ViewPreference;
use App\Services\ViewState;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use Tests\TestCase;

/**
 * The plan, sitting beside the deadline rather than inside it.
 *
 * See dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md. This covers
 * {@see TaskTimeBlockService} alone — phase 1 of that doc's build order.
 *
 * ⚠️ EVERY BLOCK IS OWNED. There is no cross-admin read path for this table
 * at all, so the fixture below carries two admins mainly to prove a wrong
 * owner is refused exactly like a missing block.
 *
 * ⚠️ "ACTOR STILL HOLDS THE MODULE" IS THE POINT OF THE INVISIBLE-TASK CASE.
 * `admin()` below grants `module_tasks_view`/`_edit` to every fixture admin,
 * so the owner's refusal on `$invisibleTaskId` is caused purely by not being
 * on that private space — not by lacking the module at all.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskTimeBlockServiceTest.php
 */
final class TaskTimeBlockServiceTest extends TestCase
{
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
        '2026_08_27_210000_create_task_time_runs_table',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        // The table this whole file is about.
        '2026_08_27_235500_create_task_time_blocks_table',
        // ⚠️ AND THE COLUMN THAT MAKES A CREATE IDEMPOTENT, phase 5. Its
        // migration guards on the table above existing, so the order here
        // is load-bearing rather than tidy.
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskTimeBlockService $service;

    private int $ownerId = 0;
    private int $otherId = 0;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $visibleTaskId = 0;
    private int $invisibleTaskId = 0;
    private int $trashedTaskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Storage::fake('local');

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->service = new TaskTimeBlockService();

        $this->ownerId = $this->admin('owner');
        $this->otherId = $this->admin('other');

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);

        // ⚠️ NO MEMBERSHIP FOR $ownerId HERE. This is the fixture the
        // invisible-task test exists for: a private space the owner holds no
        // role on at all, while still holding the module grant everywhere
        // else — see the class docblock.
        $this->otherSpaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Somewhere else',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => $this->ownerId, 'role' => 'owner'],
        ]);

        $this->access->flush();

        $this->visibleTaskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Visible task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $this->invisibleTaskId = (int) Task::create([
            'space_id' => $this->otherSpaceId,
            'title' => 'Hidden task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $this->trashedTaskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Trashed task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;
        Task::find($this->trashedTaskId)->delete();
    }

    // -------------------------------------------------------------- create()

    public function test_a_bare_block_can_be_created(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $this->assertNull($block->task_id);
        $this->assertSame('Email triage', $block->title);
        $this->assertSame($this->ownerId, $block->user_id);
        $this->assertSame('2026-08-28', $block->block_date->format('Y-m-d'));
        $this->assertSame('09:00:00', $block->start_time, 'start_time must normalise with seconds');
        $this->assertSame(30, $block->duration_minutes);
        $this->assertNull($block->completed_at);
    }

    public function test_a_task_block_can_be_created_on_a_visible_task(): void
    {
        $block = $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $this->assertSame($this->visibleTaskId, $block->task_id);
        $this->assertNull($block->title, 'a task block stores no title of its own');
    }

    public function test_creating_with_both_a_task_and_a_title_is_refused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'title' => 'Also a title',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
    }

    public function test_creating_with_neither_a_task_nor_a_title_is_refused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service->create($this->ownerId, [
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
    }

    /**
     * ⚠️ THE OWNER HOLDS THE MODULE. The refusal here is caused solely by
     * `$otherSpaceId` carrying no membership row for the owner — see the
     * class docblock — so this is not merely "a stranger is refused".
     */
    public function test_a_task_on_a_space_the_actor_cannot_see_is_refused_without_confirming_it_exists(): void
    {
        $this->expectException(ModelNotFoundException::class);

        $this->service->create($this->ownerId, [
            'task_id' => $this->invisibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
    }

    /**
     * ⚠️ SAME EXCEPTION AS THE INVISIBLE-SPACE CASE, on purpose — the product
     * rule that existence is never confirmed by a different response shape.
     * This task lives on the owner's OWN visible space, so the refusal here
     * is caused purely by being in the bin.
     */
    public function test_a_trashed_task_is_refused_the_same_way(): void
    {
        $this->expectException(ModelNotFoundException::class);

        $this->service->create($this->ownerId, [
            'task_id' => $this->trashedTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
    }

    /**
     * A title that is not text is refused, never coerced — the blind cast
     * this pins against accepted an array as the literal word "Array".
     */
    public function test_a_non_string_title_is_refused(): void
    {
        foreach ([['an', 'array'], 123, 4.5, true] as $bad) {
            try {
                $this->service->create($this->ownerId, [
                    'title' => $bad,
                    'block_date' => '2026-08-28',
                    'start_time' => '09:00',
                    'duration_minutes' => 30,
                ]);
                $this->fail(gettype($bad) . ' was accepted as a title.');
            } catch (InvalidArgumentException $e) {
                // Expected.
            }
        }

        $this->assertSame(0, DB::table('time_blocks')->count(), 'a refused title must not have written a row');
    }

    public function test_an_off_step_start_time_is_refused(): void
    {
        foreach (['09:07', '09:03', '9:00', 'noon', ''] as $bad) {
            try {
                $this->service->create($this->ownerId, [
                    'title' => 'Bad start',
                    'block_date' => '2026-08-28',
                    'start_time' => $bad,
                    'duration_minutes' => 30,
                ]);
                $this->fail("'{$bad}' was accepted as a start time.");
            } catch (InvalidArgumentException $e) {
                // Expected.
            }
        }

        $this->assertSame(0, DB::table('time_blocks')->count(), 'a refused start time must not have written a row');
    }

    public function test_an_off_step_or_out_of_range_duration_is_refused(): void
    {
        // 3 and 22: not a 5-minute step. 0 and -5: below the floor. 1441 and
        // 1445: past a full day.
        foreach ([3, 22, 0, -5, 1441, 1445] as $bad) {
            try {
                $this->service->create($this->ownerId, [
                    'title' => 'Bad length',
                    'block_date' => '2026-08-28',
                    'start_time' => '09:00',
                    'duration_minutes' => $bad,
                ]);
                $this->fail("{$bad} minutes was accepted.");
            } catch (InvalidArgumentException $e) {
                // Expected.
            }
        }

        $this->assertSame(0, DB::table('time_blocks')->count(), 'a refused duration must not have written a row');
    }

    public function test_a_block_that_would_cross_midnight_is_refused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service->create($this->ownerId, [
            'title' => 'Past midnight',
            'block_date' => '2026-08-28',
            'start_time' => '23:55',
            'duration_minutes' => 10,
        ]);
    }

    /**
     * The other edge of the same rule: ending exactly at midnight is not
     * crossing it.
     */
    public function test_a_block_ending_exactly_at_midnight_is_allowed(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Ends at midnight',
            'block_date' => '2026-08-28',
            'start_time' => '23:55',
            'duration_minutes' => 5,
        ]);

        $this->assertSame('23:55:00', $block->start_time);
    }

    // -------------------------------------------------------- idempotency

    /**
     * ⚠️ A RETRY IS NOT A SECOND BLOCK. Every control shuts itself for the
     * round trip, so nobody plans twice by pressing twice; what no client
     * guard covers is the request that failed IN TRANSPORT after this method
     * committed. And a duplicate here is invisible in a way a duplicate task
     * is not: two identical blocks are drawn one behind the other at the same
     * minute and the same height.
     */
    public function test_the_same_token_twice_answers_with_the_block_that_exists(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'one-attempt',
        ];

        $first = $this->service->create($this->ownerId, $payload);
        $second = $this->service->create($this->ownerId, $payload);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ THE LOOKUP RUNS BEFORE VALIDATION, and this is what that buys. The
     * attempt already succeeded, so the answer is the row it made — whatever a
     * re-validation of a payload that has since drifted would say about it.
     * The alternative refuses the second half of a create that worked.
     */
    public function test_a_retry_carrying_a_payload_that_would_now_be_refused_still_answers(): void
    {
        $first = $this->service->create($this->ownerId, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'one-attempt',
        ]);

        $second = $this->service->create($this->ownerId, [
            // Off the five-minute step and past midnight — both refusals.
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '23:58',
            'duration_minutes' => 7,
            'client_token' => 'one-attempt',
        ]);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame('09:00:00', $second->start_time);
        $this->assertSame(1, DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It would be a perfectly good unique
     * value, so the SECOND tokenless-but-present create would collide with the
     * first and be answered with a block nobody asked for. Normalised to null,
     * which the unique index lets any number of rows share.
     */
    public function test_an_empty_or_blank_token_never_deduplicates(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ];

        $this->service->create($this->ownerId, $payload + ['client_token' => '']);
        $this->service->create($this->ownerId, $payload + ['client_token' => '   ']);
        $this->service->create($this->ownerId, $payload);

        $this->assertSame(3, DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ CUT TO THE COLUMN, DETERMINISTICALLY, so an over-long token's RETRY
     * truncates to the same value and still matches. The tasks column takes
     * the same 64.
     */
    public function test_an_over_long_token_is_cut_to_the_column_and_still_matches(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => str_repeat('a', 100),
        ];

        $first = $this->service->create($this->ownerId, $payload);
        $second = $this->service->create($this->ownerId, $payload);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('time_blocks')->where('id', $first->id)->value('client_token'))
        );
    }

    /**
     * ⚠️ SCOPED TO THE ADMIN, AND THE INDEX AGREES. A token is one client
     * retrying one create, and that retry carries the same signed-in admin —
     * anything else bearing it is not the attempt being retried, and handing
     * it back would be the only cross-admin answer this table has ever given.
     *
     * ⚠️ AND THE SECOND ADMIN IS NOT REFUSED EITHER, which is where this
     * parts from `tasks`. That table's unique key is the token ALONE, so two
     * admins sharing one would collide in the database and the loser would get
     * an exception; here the key is `(user_id, client_token)` — the table's
     * one axis — so the guard IS the lookup and there is nothing to collide
     * with.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'shared-by-accident',
        ];

        $mine = $this->service->create($this->ownerId, $payload);
        $theirs = $this->service->create($this->otherId, $payload);

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
        $this->assertSame(2, DB::table('time_blocks')->count());
        $this->assertSame(
            $this->ownerId,
            (int) DB::table('time_blocks')->where('id', $mine->id)->value('user_id')
        );
        $this->assertSame(
            $this->otherId,
            (int) DB::table('time_blocks')->where('id', $theirs->id)->value('user_id')
        );
    }

    /**
     * ⚠️ NO SOFT DELETE MEANS NO RESURRECTION. A block removed is gone — see
     * TimeBlock — so a retry after a delete correctly makes a NEW block
     * rather than answering with the id of one that no longer exists. The
     * opposite of TaskService, whose taskForToken() looks withTrashed()
     * precisely because a task's row survives.
     */
    public function test_a_token_whose_block_was_removed_makes_a_new_one(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'one-attempt',
        ];

        $first = $this->service->create($this->ownerId, $payload);
        $this->service->delete($this->ownerId, (int) $first->id);

        $second = $this->service->create($this->ownerId, $payload);

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, DB::table('time_blocks')->count());
    }

    // ------------------------------------------------- move / resize / etc.

    public function test_move_changes_the_day_and_time_but_not_the_length(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Movable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $moved = $this->service->move($this->ownerId, (int) $block->id, '2026-08-29', '14:30');

        $this->assertSame('2026-08-29', $moved->block_date->format('Y-m-d'));
        $this->assertSame('14:30:00', $moved->start_time);
        $this->assertSame(30, $moved->duration_minutes, 'move must not change the length');
    }

    /**
     * The fit-in-day guard applies to a move too — the length is the
     * block's own, unchanged, but the new start still has to leave room.
     */
    public function test_moving_a_block_past_midnight_is_refused(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Thirty minutes',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $this->expectException(InvalidArgumentException::class);

        $this->service->move($this->ownerId, (int) $block->id, '2026-08-28', '23:50');
    }

    public function test_resize_changes_the_length_but_not_the_start_time(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Resizable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $resized = $this->service->resize($this->ownerId, (int) $block->id, 90);

        $this->assertSame(90, $resized->duration_minutes);
        $this->assertSame('09:00:00', $resized->start_time, 'resize must not change the start time');
    }

    public function test_resizing_a_block_past_midnight_is_refused(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Late block',
            'block_date' => '2026-08-28',
            'start_time' => '23:30',
            'duration_minutes' => 10,
        ]);

        $this->expectException(InvalidArgumentException::class);

        $this->service->resize($this->ownerId, (int) $block->id, 60);
    }

    /**
     * The clock's OTHER resize edge, in one write.
     *
     * Pulling the head holds the far end still and moves the beginning, so both
     * numbers change together. A move followed by a resize would be two saves
     * for one drag that can half-succeed — and the half that lands first leaves
     * the block an hour earlier at its old length.
     */
    public function test_resize_moves_the_start_when_the_head_was_the_edge_dragged(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Started earlier',
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        // 11:00 stands still; the head goes back to 09:30.
        $resized = $this->service->resize($this->ownerId, (int) $block->id, 90, '09:30');

        $this->assertSame('09:30:00', $resized->start_time);
        $this->assertSame(90, $resized->duration_minutes);
        $this->assertSame(
            '2026-08-28',
            $resized->block_date->format('Y-m-d'),
            'a head resize does not move the block to another day'
        );
    }

    /**
     * ⚠️ THE NEW START IS WHAT THE FIT IS MEASURED FROM, not the stored one.
     * Asking the model would ask where the block WAS — so a head dragged LATER,
     * the direction that shortens from the top, could be checked against an
     * earlier start than the one about to be written, and a pair that runs past
     * midnight would be saved rather than refused.
     */
    public function test_a_head_resize_past_midnight_is_refused_on_the_start_it_is_writing(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Early block',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // 09:00 + 60 fits the day; 23:30 + 60 does not, and 23:30 is the value
        // this call is writing.
        $this->expectException(InvalidArgumentException::class);

        $this->service->resize($this->ownerId, (int) $block->id, 60, '23:30');
    }

    /**
     * The start is held to the same rules {@see move()} holds it to — the same
     * private assertion, so a clock face this endpoint takes is one that one
     * takes too.
     */
    public function test_a_head_resize_refuses_a_start_that_is_not_on_the_step(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Off the step',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $this->expectException(InvalidArgumentException::class);

        // ⚠️ A LENGTH THAT IS ITSELF LEGAL, so the refusal can only be the
        // start's. assertDuration() runs first and would have swallowed the
        // assertion whole if this were 33.
        $this->service->resize($this->ownerId, (int) $block->id, 30, '09:03');
    }

    public function test_completing_then_uncompleting_a_block(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Completable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $done = $this->service->complete($this->ownerId, (int) $block->id, true);
        $this->assertNotNull($done->completed_at);

        $undone = $this->service->complete($this->ownerId, (int) $block->id, false);
        $this->assertNull($undone->completed_at);
    }

    public function test_delete_removes_the_block(): void
    {
        $block = $this->service->create($this->ownerId, [
            'title' => 'Doomed',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $this->service->delete($this->ownerId, (int) $block->id);

        $this->assertSame(0, DB::table('time_blocks')->where('id', $block->id)->count());
    }

    /**
     * ⚠️ WRONG OWNER, INDISTINGUISHABLE FROM MISSING. Every by-id operation
     * is checked here, and none of them may leave a trace — the loop asserts
     * the block is still exactly as it started after all four refusals.
     */
    public function test_by_id_operations_on_another_admins_block_throw_not_found(): void
    {
        $block = $this->service->create($this->otherId, [
            'title' => "Not the caller's",
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
        $blockId = (int) $block->id;

        foreach (['move', 'resize', 'complete', 'delete'] as $operation) {
            try {
                match ($operation) {
                    'move' => $this->service->move($this->ownerId, $blockId, '2026-08-29', '10:00'),
                    'resize' => $this->service->resize($this->ownerId, $blockId, 45),
                    'complete' => $this->service->complete($this->ownerId, $blockId, true),
                    'delete' => $this->service->delete($this->ownerId, $blockId),
                };
                $this->fail("{$operation}() on another admin's block was allowed.");
            } catch (ModelNotFoundException $e) {
                // Expected.
            }
        }

        $untouched = DB::table('time_blocks')->where('id', $blockId)->first();
        $this->assertNotNull($untouched, 'the block was deleted by a refused call');
        $this->assertSame('2026-08-28', $untouched->block_date);
        $this->assertSame('09:00:00', $untouched->start_time);
        $this->assertNull($untouched->completed_at);
    }

    // ------------------------------------------------------------- forDay()

    public function test_for_day_returns_only_the_owners_rows_for_that_date_ordered_by_start_time(): void
    {
        $this->service->create($this->ownerId, [
            'title' => 'Later', 'block_date' => '2026-08-28', 'start_time' => '14:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'title' => 'Earlier', 'block_date' => '2026-08-28', 'start_time' => '08:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'title' => 'A different day', 'block_date' => '2026-08-29', 'start_time' => '08:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->otherId, [
            'title' => "Not the owner's", 'block_date' => '2026-08-28', 'start_time' => '07:00', 'duration_minutes' => 30,
        ]);

        $blocks = $this->service->forDay($this->ownerId, '2026-08-28');

        $this->assertSame(['Earlier', 'Later'], $blocks->pluck('title')->all());
    }

    /**
     * ⚠️ COVERS TWO RULES AT ONCE. A task block hides while its task is in
     * the bin and reappears once it is restored; a bare block sitting on the
     * same day is untouched by any of it, at every step.
     */
    public function test_for_day_hides_a_block_whose_task_went_to_the_bin_and_shows_it_again_after_restore(): void
    {
        $taskBlock = $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
        $bareBlock = $this->service->create($this->ownerId, [
            'title' => 'Bare and unaffected',
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 30,
        ]);

        $this->assertCount(2, $this->service->forDay($this->ownerId, '2026-08-28'));

        Task::find($this->visibleTaskId)->delete();

        $whileTrashed = $this->service->forDay($this->ownerId, '2026-08-28');
        $this->assertCount(1, $whileTrashed, 'a block whose task went to the bin still drew');
        $this->assertSame(
            (int) $bareBlock->id,
            (int) $whileTrashed->first()->id,
            'the bare block must be unaffected by any task state'
        );

        Task::withTrashed()->find($this->visibleTaskId)->restore();

        $afterRestore = $this->service->forDay($this->ownerId, '2026-08-28');
        $this->assertCount(2, $afterRestore, 'restoring the task did not bring its block back');
        $this->assertEqualsCanonicalizing(
            [(int) $taskBlock->id, (int) $bareBlock->id],
            $afterRestore->pluck('id')->map(fn ($id) => (int) $id)->all()
        );
    }

    // ----------------------------------------------------------- forRange()

    public function test_for_range_groups_blocks_by_date_ordered_within_each_day(): void
    {
        $this->service->create($this->ownerId, [
            'title' => 'Day one, later', 'block_date' => '2026-08-28', 'start_time' => '14:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'title' => 'Day one, earlier', 'block_date' => '2026-08-28', 'start_time' => '08:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'title' => 'Day two', 'block_date' => '2026-08-29', 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'title' => 'Out of range', 'block_date' => '2026-09-05', 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);

        $grouped = $this->service->forRange($this->ownerId, '2026-08-28', '2026-08-29');

        $this->assertSame(['2026-08-28', '2026-08-29'], $grouped->keys()->all());
        $this->assertSame(
            ['Day one, earlier', 'Day one, later'],
            $grouped->get('2026-08-28')->pluck('title')->all()
        );
        $this->assertSame(['Day two'], $grouped->get('2026-08-29')->pluck('title')->all());
    }

    // -------------------------------------------------- plannedMinutesFor()

    /**
     * ⚠️ EVERY DAY, NOT THE DAY ON SCREEN. "40m planned of 1h" is a fact about
     * the TASK — a fortnight of writing split across five mornings is planned
     * in full while four of those mornings are not being looked at. This is
     * the number behind the planner's sliver.
     */
    public function test_planned_minutes_sums_a_tasks_blocks_across_every_day(): void
    {
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-09-14', 'start_time' => '14:00', 'duration_minutes' => 45,
        ]);

        $this->assertSame(
            [$this->visibleTaskId => 75],
            $this->service->plannedMinutesFor($this->ownerId, [$this->visibleTaskId])
        );
    }

    /**
     * ⚠️ ABSENT, NOT ZERO. The caller decides what "nothing planned" draws,
     * and a zero coming back from a query would look like a measured answer.
     */
    public function test_a_task_with_no_blocks_is_absent_from_the_answer(): void
    {
        $this->assertSame([], $this->service->plannedMinutesFor($this->ownerId, [$this->visibleTaskId]));
        $this->assertSame([], $this->service->plannedMinutesFor($this->ownerId, []));
    }

    /**
     * ⚠️ `WHERE user_id = ?` LIKE EVERY OTHER READ OF THIS TABLE. Somebody
     * else's plan for a task we share is not this reader's plan for it, and
     * the sliver must not say it is.
     */
    public function test_planned_minutes_counts_only_this_admins_own_blocks(): void
    {
        // ⚠️ WRITTEN STRAIGHT INTO THE TABLE, because create() would refuse it:
        // $otherId is not on that space and cannot SEE the task. What is being
        // tested is the READ's scope, and arranging the row through a path that
        // enforces a different rule would make the case unreachable rather than
        // safe.
        DB::table('time_blocks')->insert([
            'user_id' => $this->otherId,
            'task_id' => $this->visibleTaskId,
            'title' => null,
            'block_date' => '2026-08-28',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '11:00', 'duration_minutes' => 20,
        ]);

        $this->assertSame(
            [$this->visibleTaskId => 20],
            $this->service->plannedMinutesFor($this->ownerId, [$this->visibleTaskId])
        );
    }

    /**
     * ⚠️ A BARE BLOCK IS NOT PLANNED TIME FOR ANY TASK. Its `task_id` is null,
     * so it belongs to no row's sliver — "lunch" is an hour of the day and not
     * an hour of anybody's estimate.
     */
    public function test_bare_blocks_belong_to_no_tasks_total(): void
    {
        $this->service->create($this->ownerId, [
            'title' => 'Lunch', 'block_date' => '2026-08-28', 'start_time' => '13:00', 'duration_minutes' => 60,
        ]);

        $this->assertSame([], $this->service->plannedMinutesFor($this->ownerId, [$this->visibleTaskId]));
    }

    // ------------------------------------------------- openBlockCovering()

    /**
     * ⚠️ THE HALF-OPEN WINDOW, AND BOTH ENDS OF IT IN ONE CASE. A block
     * 09:00–10:00 covers 09:00 and does NOT cover 10:00 — otherwise two
     * back-to-back blocks both claim the minute between them and the offer
     * after a stopped run names whichever the sort happened to reach first.
     */
    public function test_the_covering_window_takes_its_start_and_not_its_end(): void
    {
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);

        $at = fn (int $minute): ?int => ($found = $this->service->openBlockCovering(
            $this->ownerId,
            $this->visibleTaskId,
            '2026-08-28',
            $minute
        )) === null ? null : (int) $found->id;

        $this->assertNull($at(539), 'the minute before it started was covered');
        $this->assertNotNull($at(540), 'the first minute is inside the block');
        $this->assertNotNull($at(599), 'the last minute is inside the block');
        $this->assertNull($at(600), 'the block claimed the minute it ends on');
        $this->assertNull($at(601), 'a minute after it ended was covered');
    }

    /**
     * ⚠️ OPEN ONLY. A block already ticked has nothing to offer, and asking
     * "mark it done?" about something already done is a question with no
     * answer that changes anything.
     */
    public function test_a_completed_block_covers_nothing(): void
    {
        $block = $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);

        $this->assertNotNull(
            $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570)
        );

        $this->service->complete($this->ownerId, (int) $block->id, true);

        $this->assertNull(
            $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570)
        );
    }

    /**
     * ⚠️ `WHERE user_id = ?` LIKE EVERY OTHER READ OF THIS TABLE. Two people
     * working the same task each plan their own hours, and a clock one of
     * them stops must never be offered the other's morning.
     */
    public function test_another_admins_block_is_never_covering(): void
    {
        // Written straight into the table for the reason
        // test_planned_minutes_counts_only_this_admins_own_blocks() gives:
        // $otherId cannot see the task, so create() would refuse it and the
        // case being tested — the READ's scope — would be unreachable.
        DB::table('time_blocks')->insert([
            'user_id' => $this->otherId,
            'task_id' => $this->visibleTaskId,
            'title' => null,
            'block_date' => '2026-08-28',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->assertNull(
            $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570)
        );
    }

    /**
     * ⚠️ THE DAY IS PART OF THE QUESTION. A block at 09:00 yesterday is not a
     * stretch anybody is standing in this morning, however well the minute
     * lines up.
     */
    public function test_a_block_on_another_day_is_never_covering(): void
    {
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-27', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);

        $this->assertNull(
            $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570)
        );
    }

    /**
     * ⚠️ A BARE BLOCK HAS NO TASK, so it can never be the answer to "which
     * block am I in on THIS task" — "lunch" from 09:00 to 10:00 is an hour of
     * the day, not an hour of the work whose clock just stopped.
     */
    public function test_a_bare_block_is_never_covering(): void
    {
        $this->service->create($this->ownerId, [
            'title' => 'Lunch',
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);

        $this->assertNull(
            $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570)
        );
    }

    /**
     * ⚠️ THE EARLIEST COVERING BLOCK WINS. Overlapping blocks are legal — the
     * agenda draws them in lanes — so "which one" has to be DECIDED rather
     * than left to whatever order the database felt like handing rows back.
     */
    public function test_overlapping_blocks_answer_with_the_earlier_one(): void
    {
        $early = $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 120,
        ]);
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:30', 'duration_minutes' => 60,
        ]);

        $found = $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 580);

        $this->assertNotNull($found);
        $this->assertSame((int) $early->id, (int) $found->id);
    }

    /**
     * ⚠️ AND THE SAME START IS STILL A TIE, which `ORDER BY start_time` alone
     * leaves to the engine. A 30 and a 60 both at 09:00 is a shape the
     * composer will happily make; without a second key the offer after a
     * stopped run names whichever row came back first, which is stable on
     * SQLite in practice, promised by neither engine, and free to differ
     * between the two — so the answer would be one thing in the tests and
     * possibly another in production.
     */
    public function test_two_blocks_at_the_same_minute_answer_with_the_lower_id(): void
    {
        $first = $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);
        $this->service->create($this->ownerId, [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);

        $found = $this->service->openBlockCovering($this->ownerId, $this->visibleTaskId, '2026-08-28', 570);

        $this->assertNotNull($found);
        $this->assertSame((int) $first->id, (int) $found->id, 'the same-start tie was left to row order');
    }

    // ---------------------------------------------------------- windowLabel()

    /**
     * ⚠️ IT NAMES THE WINDOW, NOT THE WORK. The offer it appears in is
     * already about a task the reader just stopped a clock on, so the title
     * would be the sentence saying the same thing twice; what they need to
     * recognise is WHICH stretch is being ticked.
     *
     * ⚠️ LITERALS, NOT `DurationLabel::short()` AS ITS OWN ORACLE. Asserting
     * `'09:00 · ' . DurationLabel::short(60)` compares the code against
     * itself: swap the separator, drop the clock, reverse the two halves, and
     * every one of those assertions still passes. HomeTodayCardTest's own
     * lesson, applied here — the only honest check of a formatter is the
     * string it is supposed to produce.
     *
     * ⚠️ WHICH MEANS PINNING THE LOCALE, because these literals are English
     * and `phpunit.xml` runs the suite under `APP_LOCALE=it`, where a minute
     * is "min" rather than "m". No HTTP request happens here, so nothing
     * re-resolves the locale behind this call the way `Authenticate` does on
     * a rendered page.
     *
     * ⚠️ AND THE LENGTH STILL COMES THROUGH DurationLabel::short() IN THE
     * CODE, never a second spelling of one — that class is the product's one
     * answer to "how long is this", with `agenda.js`'s `durationLabel()` as
     * its browser twin. What is being refused here is using it as the TEST'S
     * expectation, not using it in the implementation.
     */
    public function test_the_window_label_says_a_start_and_a_length(): void
    {
        $this->app->setLocale('en');

        $hour = $this->service->create($this->ownerId, [
            'title' => 'Round', 'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 60,
        ]);
        $awkward = $this->service->create($this->ownerId, [
            'title' => 'Odd', 'block_date' => '2026-08-28', 'start_time' => '14:05', 'duration_minutes' => 90,
        ]);
        $midnight = $this->service->create($this->ownerId, [
            'title' => 'Early', 'block_date' => '2026-08-28', 'start_time' => '00:00', 'duration_minutes' => 15,
        ]);

        $this->assertSame('09:00 · 1h', TaskTimeBlockService::windowLabel($hour));
        $this->assertSame('14:05 · 1h 30m', TaskTimeBlockService::windowLabel($awkward));
        // ⚠️ `00:00` IS A TIME, the same trap TimeBlockChip's own clock test
        // is written against — a block really can start at midnight.
        $this->assertSame('00:00 · 15m', TaskTimeBlockService::windowLabel($midnight));

        // And the unit words really are the product's own, not two spellings
        // that happen to agree today. This is the half DurationLabel::short()
        // legitimately answers: whether the LABEL uses it.
        $this->assertSame('1h 30m', DurationLabel::short(90));
    }

    // -------------------------------------------------------------- purge

    /**
     * ⚠️ THE REAL PURGE PATH, the same one the trash screen's "delete
     * permanently" drives — see TaskPurgeTest. `task_time_blocks` has no
     * foreign key to fall back on, so this sweep in TaskPurgeService::
     * TASK_CHILD_TABLES is the only thing that ever removes a block whose
     * task was hard-deleted.
     */
    public function test_task_purge_service_hard_purge_deletes_the_blocks(): void
    {
        $taskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Purge me',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $block = $this->service->create($this->ownerId, [
            'task_id' => $taskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        Task::find($taskId)->delete();

        $purge = new TaskPurgeService(new ViewPreference(), new ColumnPreference(), new ViewState(), new TaskSavedViewService());
        $result = $purge->purgeTaskIds([$taskId]);

        $this->assertSame([$taskId], $result['purged_ids']);
        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(0, DB::table('time_blocks')->where('id', $block->id)->count());
    }

    // ------------------------------------------------------------ fixtures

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
