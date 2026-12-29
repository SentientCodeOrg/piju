<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Section;
use App\Models\Space;
use App\Services\RegionPreference;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeline;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Reading `task_events`, which nothing read until now.
 *
 * ⚠️ The rows already in production were written by whatever the recorder
 * looked like on the day, and they are never going to be migrated. So the tests
 * that matter here are the ugly ones: a payload missing a key, an event type
 * this code has never seen, an actor whose account is gone, a section that was
 * deleted after the move through it. Every one of those must produce a vaguer
 * sentence — never an exception on a drawer somebody just opened.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskTimelineTest.php
 */
final class TaskTimelineTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskTimeline $timeline;

    private int $ownerId = 0;
    private int $spaceId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->timeline = new TaskTimeline();

        $this->ownerId = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->ownerId)->id;
        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Close the books'], $this->ownerId);
    }

    public function test_creating_a_task_already_left_a_line(): void
    {
        $rows = $this->timeline->for($this->task, $this->ownerId, $this->ownerId);

        $this->assertCount(1, $rows);
        $this->assertSame(__('app.event_created'), $rows[0]['text']);
        $this->assertSame('Owner', $rows[0]['actor']);
    }

    public function test_a_row_carries_its_type_and_an_iso_stamp(): void
    {
        $row = $this->timeline->for($this->task, $this->ownerId, $this->ownerId)[0];

        $this->assertSame('created', $row['type']);
        $this->assertSame(
            Activity::where('task_id', $this->task->id)->first()->created_at->toIso8601String(),
            $row['stamp']
        );
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/', $row['stamp']);
    }

    /**
     * Newest first: a drawer is opened to answer "what just happened", and the
     * answer should not be at the bottom of a list that grows forever.
     */
    public function test_the_newest_line_comes_first(): void
    {
        $this->tasks->complete($this->task, $this->ownerId);

        $rows = $this->timeline->for($this->task->fresh(), $this->ownerId);

        $this->assertSame(__('app.event_completed'), $rows[0]['text']);
        $this->assertSame(__('app.event_created'), $rows[1]['text']);
    }

    public function test_a_move_names_both_sections(): void
    {
        $from = $this->spaces->createSection(Space::find($this->spaceId), 'To do', $this->ownerId);
        $to = $this->spaces->createSection(Space::find($this->spaceId), 'Doing', $this->ownerId);

        $this->tasks->move($this->task, (int) $from->id, $this->ownerId, anchor: TaskService::AT_START);
        $this->tasks->move($this->task->fresh(), (int) $to->id, $this->ownerId, anchor: TaskService::AT_START);

        $this->assertSame(
            __('app.event_moved', ['from' => 'To do', 'to' => 'Doing']),
            $this->timeline->for($this->task->fresh(), $this->ownerId)[0]['text']
        );
    }

    /**
     * ⚠️ A move THROUGH a section that was later deleted still happened.
     * Rendering it as "no section" would make the timeline disagree with itself
     * two lines apart.
     */
    public function test_a_deleted_section_is_still_named(): void
    {
        $section = $this->spaces->createSection(Space::find($this->spaceId), 'Blocked', $this->ownerId);
        $this->tasks->move($this->task, (int) $section->id, $this->ownerId, anchor: TaskService::AT_START);
        $this->spaces->deleteSection(Section::find($section->id), $this->ownerId);

        $this->assertStringContainsString('Blocked', $this->timeline->for($this->task->fresh(), $this->ownerId)[0]['text']);
    }

    public function test_an_actor_whose_account_is_gone_reads_as_someone(): void
    {
        DB::table('activity')->where('task_id', $this->task->id)->update(['user_id' => null]);

        $this->assertSame(__('app.event_someone'), $this->timeline->for($this->task, $this->ownerId, $this->ownerId)[0]['actor']);
    }

    /**
     * The row shape from an older release: a moved event whose payload never
     * carried the keys this code reads.
     */
    public function test_a_payload_missing_its_keys_does_not_throw(): void
    {
        Activity::create([
            'task_id' => $this->task->id,
            'user_id' => $this->ownerId,
            'event_type' => Activity::TYPE_MOVED,
            'payload' => [],
            'created_at' => now()->addMinute(),
        ]);

        $rows = $this->timeline->for($this->task, $this->ownerId, $this->ownerId);

        $this->assertNotSame('', $rows[0]['text']);
    }

    /**
     * A type written by a later release, read by this one.
     */
    public function test_an_unknown_event_type_gets_a_line_rather_than_an_error(): void
    {
        Activity::create([
            'task_id' => $this->task->id,
            'user_id' => $this->ownerId,
            'event_type' => 'teleported',
            'payload' => ['whatever' => true],
            'created_at' => now()->addMinute(),
        ]);

        $rows = $this->timeline->for($this->task, $this->ownerId, $this->ownerId);

        $this->assertSame('fas fa-circle', $rows[0]['icon']);
        $this->assertNotSame('', $rows[0]['text']);
    }

    /**
     * The label event stores names precisely so this line survives the label
     * being deleted afterwards.
     */
    public function test_a_label_line_survives_the_label_being_deleted(): void
    {
        $label = $this->spaces->createLabel(Space::find($this->spaceId), 'Finance', null, $this->ownerId);
        $this->tasks->setLabels($this->task, [(int) $label->id], $this->ownerId);
        $this->spaces->deleteLabel($label, $this->ownerId);

        $this->assertSame(
            __('app.event_labels_added', ['labels' => 'Finance']),
            $this->timeline->for($this->task->fresh(), $this->ownerId)[0]['text']
        );
    }

    /**
     * ⚠️ THE LABEL IS A DATE AND A CLOCK, NOT A CLOCK ALONE — a timeline spans
     * more than one day, and `Formatter::clockOf()` on its own drew two rows a
     * week apart identically. {@see \App\Services\TaskTimeline::for()}'s
     * `label` is {@see inReaderZone()}'s own default format instead: this
     * reader's zone and this reader's own 12h/24h clock, date and time
     * together.
     */
    public function test_the_label_carries_the_date_and_a_12h_readers_own_clock(): void
    {
        $this->actingAs(User::find($this->ownerId));
        app(RegionPreference::class)->remember($this->ownerId, RegionPreference::WEEK_MONDAY, RegionPreference::FORMAT_12H);

        Activity::create([
            'task_id' => $this->task->id,
            'user_id' => $this->ownerId,
            'event_type' => Activity::TYPE_REOPENED,
            'payload' => ['comment_id' => 1],
            'created_at' => Carbon::create(2030, 9, 25, 14, 30, 0, 'UTC'), // after the task's own creation row, whenever the suite runs
        ]);

        $this->assertSame('25 Sep 2030, 2:30 PM', $this->timeline->for($this->task->fresh(), $this->ownerId)[0]['label']);
    }

    /** The same row, for a 24h reader. */
    public function test_the_label_carries_the_date_and_a_24h_readers_own_clock(): void
    {
        $this->actingAs(User::find($this->ownerId));
        app(RegionPreference::class)->remember($this->ownerId, RegionPreference::WEEK_MONDAY, RegionPreference::FORMAT_24H);

        Activity::create([
            'task_id' => $this->task->id,
            'user_id' => $this->ownerId,
            'event_type' => Activity::TYPE_REOPENED,
            'payload' => ['comment_id' => 1],
            'created_at' => Carbon::create(2030, 9, 25, 14, 30, 0, 'UTC'), // after the task's own creation row, whenever the suite runs
        ]);

        $this->assertSame('25 Sep 2030, 14:30', $this->timeline->for($this->task->fresh(), $this->ownerId)[0]['label']);
    }

    /**
     * ⚠️ A `commented` ROW IS THE COMMENT CARD AGAIN, which the drawer never
     * draws. It is left out before the cap, so fifty means fifty changes and
     * `hadMore` is about changes.
     */
    public function test_commented_rows_are_left_out_before_the_cap(): void
    {
        for ($i = 0; $i < 12; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_COMMENTED,
                'payload' => ['comment_id' => $i],
                'created_at' => now()->addMinutes($i + 10),
            ]);
        }

        $rows = $this->timeline->for($this->task, $this->ownerId, 5);

        $this->assertSame(['created'], array_column($rows, 'type'));
        $this->assertFalse($this->timeline->hadMore(), 'twelve comments are not twelve hidden changes');
    }

    public function test_the_timeline_is_capped(): void
    {
        for ($i = 0; $i < 12; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_REOPENED,
                'payload' => ['comment_id' => $i],
                'created_at' => now()->addMinutes($i + 1),
            ]);
        }

        $this->assertCount(5, $this->timeline->for($this->task, $this->ownerId, 5));
        $this->assertTrue($this->timeline->hadMore());
    }

    /**
     * ⚠️ A LIST EXACTLY AS LONG AS THE CAP IS NOT NECESSARILY A CUT ONE, and
     * the length cannot tell the two apart — which is why the query reads one
     * row more than it answers with. Without that, the panel drew "only the
     * last 50 entries are shown" under a task whose entire history was in front
     * of the reader, and that note also qualifies the "oldest first" caption
     * beside it: on a capped list "oldest" means the oldest of the most recent
     * fifty, so a true caption was made to read as false.
     */
    public function test_a_timeline_that_exactly_fills_the_cap_was_not_cut(): void
    {
        // One already exists — the `created` line every task is born with — so
        // four more make exactly five.
        for ($i = 0; $i < 4; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_REOPENED,
                'payload' => ['comment_id' => $i],
                'created_at' => now()->addMinutes($i + 1),
            ]);
        }

        $this->assertCount(5, $this->timeline->for($this->task, $this->ownerId, 5));
        $this->assertFalse($this->timeline->hadMore(), 'nothing was hidden, but the panel would have said so');
    }

    /**
     * ⚠️ AND IT IS ABOUT THE LAST CALL, not about the task. The flag is state on
     * a service the controller resolves once and reads straight after building
     * the list; a second read after a shorter timeline must answer for that one.
     */
    public function test_the_flag_answers_for_the_call_just_made(): void
    {
        for ($i = 0; $i < 12; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_REOPENED,
                'payload' => ['comment_id' => $i],
                'created_at' => now()->addMinutes($i + 1),
            ]);
        }

        $this->timeline->for($this->task, $this->ownerId, 5);
        $this->assertTrue($this->timeline->hadMore());

        $this->timeline->for($this->task, $this->ownerId, 500);
        $this->assertFalse($this->timeline->hadMore(), 'the flag is stuck on the earlier, capped call');
    }

    /**
     * "Load older": pages walk the same (created_at, id) order with no gap and no overlap, rows
     * that share an instant included, and `commented` rows never appear.
     */
    public function test_a_cursor_pages_the_whole_history_without_overlap(): void
    {
        $same = now()->addMinutes(5);

        for ($i = 0; $i < 12; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => $i % 4 === 0 ? Activity::TYPE_COMMENTED : Activity::TYPE_REOPENED,
                'payload' => ['n' => $i],
                // Three rows share one instant: the id breaks the tie.
                'created_at' => in_array($i, [5, 6, 7], true) ? $same : now()->addMinutes($i + 10),
            ]);
        }

        $all = array_column($this->timeline->for($this->task, $this->ownerId, 500), 'id');
        $this->assertCount(10, $all, 'the created line and nine reopened');

        $seen = [];
        $before = null;

        do {
            $page = $this->timeline->for($this->task, $this->ownerId, 4, $before);
            $seen = array_merge($seen, array_column($page, 'id'));
            $before = $page === [] ? null : end($page)['id'];
            $more = $this->timeline->hadMore();
        } while ($more);

        $this->assertSame($all, $seen);
        $this->assertFalse($this->timeline->hadMore(), 'the last page says so');
        $this->assertCount(2, $page);
    }

    public function test_an_unknown_or_foreign_cursor_is_an_empty_page(): void
    {
        $other = $this->tasks->create($this->spaceId, ['title' => 'Elsewhere'], $this->ownerId);
        $foreign = (int) Activity::where('task_id', $other->id)->value('id');

        $this->assertNotSame(0, $foreign);
        $this->assertSame([], $this->timeline->for($this->task, $this->ownerId, 5, $foreign));
        $this->assertFalse($this->timeline->hadMore());
        $this->assertSame([], $this->timeline->for($this->task, $this->ownerId, 5, 999999999));
    }

    /** Walks every page of 3 and returns the ids seen, in order. */
    private function walk(int $size): array
    {
        $seen = [];
        $before = null;
        $at = null;

        do {
            $page = $this->timeline->for($this->task, $this->ownerId, $size, $before, $at);
            $seen = array_merge($seen, array_column($page, 'id'));
            $before = $page === [] ? null : end($page)['id'];
            $at = $page === [] ? null : end($page)['stamp'];
        } while ($this->timeline->hadMore());

        return $seen;
    }

    /**
     * `created_at` is nullable and was never backfilled: an unstamped row sorts after every stamped one
     * (the activity feed's own NULLS LAST) and paging must reach each exactly once, in order.
     */
    public function test_unstamped_rows_are_paged_after_the_stamped_ones_without_a_gap(): void
    {
        $unstamped = [];

        for ($i = 0; $i < 7; $i++) {
            $unstamped[] = Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_REOPENED,
                'created_at' => now()->addMinutes($i + 10),
            ])->id;
        }

        Activity::whereIn('id', array_slice($unstamped, 0, 5))->update(['created_at' => null]);

        $all = array_column($this->timeline->for($this->task, $this->ownerId, 500), 'id');
        $this->assertCount(8, $all, 'the created line and seven reopened');
        // Stamped first (newest first), then the unstamped by id descending.
        $this->assertSame([$unstamped[6], $unstamped[5]], array_slice($all, 0, 2));
        $this->assertSame(array_reverse(array_slice($unstamped, 0, 5)), array_slice($all, -5));

        $this->assertSame($all, $this->walk(3));
    }

    /** A retention sweep can remove the cursor row between two pages: its stamp lets the next one go on. */
    public function test_a_purged_cursor_row_still_continues_from_its_stamp(): void
    {
        for ($i = 0; $i < 6; $i++) {
            Activity::create([
                'task_id' => $this->task->id,
                'user_id' => $this->ownerId,
                'event_type' => Activity::TYPE_REOPENED,
                'created_at' => now()->subHours(10)->addMinutes($i * 5)->startOfSecond(),
            ]);
        }

        $first = $this->timeline->for($this->task, $this->ownerId, 3);
        $cursor = end($first);
        $rest = array_column($this->timeline->for($this->task, $this->ownerId, 3, $cursor['id']), 'id');
        $this->assertNotEmpty($rest);

        Activity::whereKey($cursor['id'])->delete();

        $this->assertSame([], $this->timeline->for($this->task, $this->ownerId, 3, $cursor['id']), 'no stamp, no way to continue');
        $this->assertSame($rest, array_column($this->timeline->for($this->task, $this->ownerId, 3, $cursor['id'], $cursor['stamp']), 'id'));
        $this->assertSame([], $this->timeline->for($this->task, $this->ownerId, 3, $cursor['id'], 'not a date'));
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @return int
     */
    private function admin(string $name): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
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
}
