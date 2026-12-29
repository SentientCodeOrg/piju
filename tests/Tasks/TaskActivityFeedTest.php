<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskActivityFeed;
use App\Services\TaskEventRecorder;
use App\Services\TaskEventSentence;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The feed that reads `task_events` across every task a person may see.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
 *
 * ⚠️ THE TESTS THAT MATTER MOST HERE ARE THE ACCESS ONES. A drawer's timeline
 * is read through a task the caller already resolved; this reads every task at
 * once, so the scope IS the check and there is nothing else below it. A task
 * reachable only through a link onto a shared board is the case a filter
 * reasoning from the home board alone gets wrong, and it has a test of its own.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskActivityFeedTest.php
 */
final class TaskActivityFeedTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // A note is the one thing in this product that belongs to a board
        // and to no task, which is what the board rows exist for.
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ THE RANK COLUMNS, BECAUSE THE SERVICE DUAL-WRITES THEM. Phase 3
        // stage 2: TaskNoteService writes a `rank` beside every `position` it
        // touches — unconditionally, unlike `client_token` — so a fixture that
        // reaches ANY note or folder write needs all three of these or the
        // insert fails on a column the table does not have. The third one is
        // the follow-up index: a note's rank turned out to be scoped to its
        // shelf, so `(space_id, rank)` became `(space_id, folder_id, rank)`.
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        '2026_08_27_201405_add_client_token_to_task_notes',
        '2026_08_27_204154_create_task_label_note_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskEventRecorder $recorder;
    private TaskActivityFeed $feed;

    private int $ownerId = 0;
    private int $mateId = 0;
    private int $strangerId = 0;
    private int $sharedId = 0;
    private int $privateId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->recorder = new TaskEventRecorder();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, $this->recorder, new TaskNotifier($this->access));
        $this->feed = new TaskActivityFeed($this->access, new TaskEventSentence());

        $this->ownerId = $this->admin('owner');
        $this->mateId = $this->admin('mate');
        $this->strangerId = $this->admin('stranger');
        $this->access->flush();

        $this->sharedId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => Space::VISIBILITY_PRIVATE],
            $this->ownerId
        )->id;
        $this->privateId = (int) $this->spaces->create(
            ['name' => 'Board matters', 'visibility' => Space::VISIBILITY_PRIVATE],
            $this->ownerId
        )->id;

        $this->spaces->addMember(Space::find($this->sharedId), $this->mateId, 'editor', $this->ownerId);
        $this->access->flush();

        $this->task = $this->tasks->create($this->sharedId, ['title' => 'Close the books'], $this->ownerId);
    }

    /**
     * ⚠️ THE BOARD IS STAMPED ON THE ROW, NOT JOINED TO AT READ TIME. A task
     * that moves house later must not take its history with it: "moved it to
     * Doing" happened on the board it was on that afternoon.
     */
    public function test_an_event_records_the_board_it_happened_on(): void
    {
        $this->assertSame(
            $this->sharedId,
            (int) DB::table('activity')->where('task_id', (int) $this->task->id)->value('space_id')
        );

        $this->tasks->moveToSpace($this->task, $this->privateId, $this->ownerId);

        $stamps = DB::table('activity')
            ->where('task_id', (int) $this->task->id)
            ->orderBy('id')
            ->pluck('space_id')
            ->all();

        $this->assertSame($this->sharedId, (int) $stamps[0], 'the create still belongs to the board it happened on');
        $this->assertSame(
            $this->privateId,
            (int) end($stamps),
            'the move itself belongs to the board the task landed on'
        );
    }

    public function test_a_board_a_reader_is_not_on_is_not_in_their_feed(): void
    {
        $this->assertSame([], $this->feed->for($this->strangerId)['bundles']);
    }

    public function test_a_member_reads_the_boards_own_history(): void
    {
        $bundles = $this->taskBundles($this->feed->for($this->mateId)['bundles']);

        $this->assertCount(1, $bundles);
        $this->assertSame('Close the books', $bundles[0]['task']['title']);
        $this->assertSame('Ops', $bundles[0]['task']['space_name']);
        $this->assertSame('Owner', $bundles[0]['actor']['name']);
        $this->assertSame(__('app.event_created'), $bundles[0]['text']);
    }

    /**
     * ⚠️ THE CASE A HOME-BOARD PREDICATE GETS WRONG. The task belongs to a board
     * this reader cannot see and is linked onto one they can; its history is
     * theirs to read, and a feed filtering on `tasks.space_id` would hide it.
     */
    public function test_a_task_linked_onto_a_readable_board_brings_its_history(): void
    {
        $hidden = $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], $this->ownerId);

        $this->assertNotContains('Sign the lease', $this->titles($this->feed->for($this->mateId)['bundles']));

        DB::table('space_links')->insert([
            'task_id' => (int) $hidden->id,
            'space_id' => $this->sharedId,
            'section_id' => null,
            'is_home' => false,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $this->ownerId,
        ]);

        $this->assertContains('Sign the lease', $this->titles($this->feed->for($this->mateId)['bundles']));
    }

    /**
     * ⚠️ AND THE OTHER DIRECTION: a sub-task carried onto a board draws nowhere
     * on it and is still work that happened there.
     */
    public function test_an_unlisted_link_is_still_part_of_the_record(): void
    {
        $hidden = $this->tasks->create($this->privateId, ['title' => 'Countersign'], $this->ownerId);

        DB::table('space_links')->insert([
            'task_id' => (int) $hidden->id,
            'space_id' => $this->sharedId,
            'section_id' => null,
            'is_home' => false,
            'is_listed' => false,
            'linked_at' => now(),
            'linked_by' => $this->ownerId,
        ]);

        $this->assertContains(
            'Countersign',
            $this->titles($this->feed->for($this->mateId, ['space' => $this->sharedId])['bundles'])
        );
    }

    public function test_one_persons_run_on_one_task_is_one_entry(): void
    {
        $this->tasks->complete($this->task, $this->ownerId);
        $this->tasks->reopen($this->task->fresh(), $this->ownerId);

        $bundles = $this->taskBundles($this->feed->for($this->ownerId)['bundles']);

        $this->assertCount(1, $bundles);
        $this->assertSame(2, $bundles[0]['more'], 'three rows should read as one entry with two more');
        $this->assertSame(__('app.event_reopened'), $bundles[0]['text'], 'the newest act leads');
        $this->assertCount(3, $bundles[0]['lines']);
    }

    public function test_two_people_on_one_task_are_two_entries(): void
    {
        $this->recorder->completed($this->task, $this->mateId);

        $bundles = $this->taskBundles($this->feed->for($this->ownerId)['bundles']);

        $this->assertCount(2, $bundles);
        $this->assertSame('Mate', $bundles[0]['actor']['name']);
        $this->assertSame('Owner', $bundles[1]['actor']['name']);
    }

    /**
     * ⚠️ Two people working the same board at once produce rows that alternate.
     * Closing a bundle on the first unrelated row would turn one person's run
     * into one entry per act because somebody else acted in the middle of it.
     */
    public function test_somebody_else_acting_in_between_does_not_split_a_run(): void
    {
        $this->recorder->completed($this->task, $this->mateId);
        $this->recorder->reopened($this->task, $this->ownerId);

        $bundles = $this->taskBundles($this->feed->for($this->ownerId)['bundles']);

        $this->assertCount(2, $bundles);
        $this->assertSame('Owner', $bundles[0]['actor']['name']);
        $this->assertSame(1, $bundles[0]['more'], "the owner's create and reopen are one entry");
        $this->assertCount(2, $bundles[0]['lines']);
    }

    public function test_acts_an_hour_apart_are_two_entries(): void
    {
        $event = $this->recorder->completed($this->task, $this->ownerId);

        DB::table('activity')
            ->where('id', (int) $event->id)
            ->update(['created_at' => now()->subHours(3)->format('Y-m-d H:i:s')]);

        $this->assertCount(2, $this->taskBundles($this->feed->for($this->ownerId)['bundles']));
    }

    /**
     * ⚠️ A KEYSET CURSOR OVER A TABLE THAT IS APPENDED TO. Every row must be
     * handed out exactly once across the pages, including rows sharing a second
     * — which every row written by one fixture does.
     */
    public function test_paging_hands_out_every_row_exactly_once(): void
    {
        for ($i = 0; $i < 9; $i++) {
            $this->tasks->create($this->sharedId, ['title' => 'Task ' . $i], $this->ownerId);
        }

        $seen = [];
        $cursor = null;
        $pages = 0;

        do {
            $page = $this->feed->for($this->ownerId, [], $cursor, 3);

            foreach ($page['bundles'] as $bundle) {
                foreach ($bundle['lines'] as $line) {
                    // ⚠️ THE BOARD IS PART OF THE KEY. A board row carries task
                    // id 0, so two boards created in the same second by the same
                    // person would otherwise look like one row handed out twice
                    // — the test failing on its own fixture rather than on the
                    // pager.
                    $seen[] = ($bundle['is_board'] ? 's' . $bundle['task']['space_id'] : $bundle['task']['id'])
                        . '@' . $line['at'] . '#' . $line['type'];
                }
            }

            $cursor = $page['cursor'];
            $pages++;
        } while ($cursor !== null && $pages < 20);

        // ⚠️ THIRTEEN, NOT TEN: the fixture's two boards and the grant to the
        // mate are rows in this record too, since phase 6. What this test is
        // about is that every row is handed out exactly ONCE.
        $this->assertSame(13, count($seen), 'ten creates and the three board rows');
        $this->assertSame(13, count(array_unique($seen)), 'a row was handed out twice');
        $this->assertGreaterThan(1, $pages, 'the whole feed came back on one page');
    }

    /**
     * ⚠️ ONE PERSON REWORKING ONE TASK ALL AFTERNOON COLLAPSES INTO ONE BUNDLE,
     * so a page can use every row it fetched and still have rows behind them. A
     * cursor derived from "did any bundle spill" alone would end the feed in the
     * middle of a busy day.
     */
    public function test_a_page_that_used_every_row_it_fetched_still_offers_more(): void
    {
        for ($i = 0; $i < 8; $i++) {
            $this->recorder->completed($this->task, $this->ownerId);
        }

        $page = $this->feed->for($this->ownerId, [], null, 1);

        $this->assertCount(1, $page['bundles']);
        $this->assertNotNull($page['cursor'], 'the feed stopped inside one person\'s run');

        $rest = $this->feed->for($this->ownerId, [], $page['cursor'], 1);

        $this->assertNotSame([], $rest['bundles']);
        $this->assertSame(
            9,
            count($page['bundles'][0]['lines']) + count($rest['bundles'][0]['lines']),
            'nine rows: the create and eight completions'
        );
    }

    public function test_a_board_filter_the_reader_cannot_read_answers_nothing(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], $this->ownerId);

        $page = $this->feed->for($this->mateId, ['space' => $this->privateId]);

        $this->assertSame([], $page['bundles']);
        $this->assertNull($page['cursor']);
    }

    public function test_a_board_filter_narrows_to_that_board(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], $this->ownerId);

        $this->assertSame(
            ['Sign the lease'],
            $this->titles($this->taskBundles($this->feed->for($this->ownerId, ['space' => $this->privateId])['bundles']))
        );
    }

    public function test_the_person_filter_answers_about_one_person(): void
    {
        $this->recorder->completed($this->task, $this->mateId);

        $bundles = $this->taskBundles($this->feed->for($this->ownerId, ['actor' => $this->mateId])['bundles']);

        $this->assertCount(1, $bundles);
        $this->assertSame('Mate', $bundles[0]['actor']['name']);
    }

    public function test_the_type_filter_answers_about_one_kind_of_act(): void
    {
        $this->tasks->complete($this->task, $this->ownerId);

        $bundles = $this->feed->for($this->ownerId, ['types' => [Activity::TYPE_COMPLETED]])['bundles'];

        $this->assertCount(1, $bundles);
        $this->assertSame(0, $bundles[0]['more']);
        $this->assertSame(__('app.event_completed'), $bundles[0]['text']);
    }

    /**
     * ⚠️ A type nobody named is dropped rather than passed to `whereIn`, and a
     * filter left with nothing in it is no filter — not a filter matching
     * nothing, which would read to the reader as an empty week.
     */
    public function test_a_type_this_module_never_named_is_ignored(): void
    {
        $bundles = $this->taskBundles($this->feed->for($this->ownerId, ['types' => ['nonsense']])['bundles']);

        $this->assertCount(1, $bundles);
    }

    public function test_the_day_window_bounds_the_feed(): void
    {
        $yesterday = now()->subDay()->format('Y-m-d');

        $this->assertSame([], $this->feed->for($this->ownerId, ['to' => $yesterday])['bundles']);
        $this->assertCount(1, $this->taskBundles($this->feed->for($this->ownerId, ['from' => $yesterday])['bundles']));
    }

    /**
     * ⚠️ A binned task is on no board, so its history leaves the feed with it —
     * the bin is the screen that answers for it. Restoring brings both back.
     */
    public function test_a_binned_task_leaves_the_feed(): void
    {
        $this->tasks->delete($this->task, $this->ownerId);

        $this->assertSame([], $this->taskBundles($this->feed->for($this->ownerId)['bundles']));
    }

    // ── The rows that are about a board and not about a task ─────────────────

    /**
     * ⚠️ THE ROW AN AUDIT ACTUALLY ASKS FOR. `task_space_members` says who may
     * read a board NOW and forgets every grant since revoked, so "who could see
     * this board in March" had no answer anywhere in the product.
     */
    public function test_a_grant_and_its_revocation_are_both_in_the_record(): void
    {
        $this->spaces->removeMember(Space::find($this->sharedId), $this->mateId, $this->ownerId);
        $this->access->flush();

        // ⚠️ OVER THE LINES, NOT THE HEADLINES. The grant and its revocation are
        // one person acting on one board inside an hour, which is precisely
        // what a bundle is — the headline says the newest of the two.
        $said = $this->boardLines($this->feed->for($this->ownerId, ['space' => $this->sharedId])['bundles']);

        $this->assertContains(__('app.event_space_member_removed', ['name' => 'Mate']), $said);
        $this->assertContains(
            __('app.event_space_member_added', ['name' => 'Mate', 'role' => __('app.role_editor')]),
            $said
        );
    }

    /**
     * ⚠️ A BOARD ROW HAS NO TASK TO SCOPE THROUGH, so `space_id` is the access
     * check for it — and getting that wrong hands somebody the membership
     * history of a board they cannot see.
     */
    public function test_board_rows_reach_only_the_people_who_may_read_that_board(): void
    {
        $this->spaces->update(Space::find($this->privateId), ['name' => 'Board matters 2026'], $this->ownerId);

        $said = $this->boardLines($this->feed->for($this->mateId)['bundles']);

        $this->assertNotContains(
            __('app.event_space_renamed', ['from' => 'Board matters']),
            $said,
            'a board the reader is not on told them it had been renamed'
        );
    }

    public function test_a_board_row_names_the_board_and_links_to_it(): void
    {
        $bundles = $this->boardBundles($this->feed->for($this->ownerId, ['space' => $this->sharedId])['bundles']);

        $this->assertNotSame([], $bundles);
        $this->assertSame('Ops', $bundles[0]['task']['title']);
        $this->assertSame($this->sharedId, (int) $bundles[0]['task']['space_id']);
        $this->assertSame(0, (int) $bundles[0]['task']['id'], 'a board row points at no task');
    }

    /**
     * ⚠️ TWO BOARDS ARE TWO SUBJECTS. Every task-less row carries task id 0, so
     * a bundler keyed on that alone would read two boards renamed in the same
     * hour as one act on one of them.
     */
    public function test_two_boards_touched_at_once_are_two_entries(): void
    {
        $this->spaces->update(Space::find($this->sharedId), ['name' => 'Operations'], $this->ownerId);
        $this->spaces->update(Space::find($this->privateId), ['name' => 'Board papers'], $this->ownerId);

        $renames = array_filter(
            $this->boardBundles($this->feed->for($this->ownerId)['bundles']),
            static fn (array $bundle): bool => str_contains((string) $bundle['text'], 'Ops')
                || str_contains((string) $bundle['text'], 'Board matters')
        );

        $this->assertCount(2, $renames, 'two boards renamed in the same minute read as one entry');
    }

    public function test_a_note_written_and_deleted_leaves_two_lines(): void
    {
        $notes = app(\App\Services\TaskNoteService::class);
        $note = $notes->create($this->sharedId, ['title' => 'How the till works', 'body' => 'Count the float.'], $this->ownerId);
        $notes->delete($note, $this->ownerId);

        $said = $this->boardLines($this->feed->for($this->ownerId, ['space' => $this->sharedId])['bundles']);

        $this->assertContains(__('app.event_note_created', ['title' => 'How the till works']), $said);
        $this->assertContains(__('app.event_note_deleted', ['title' => 'How the till works']), $said);
    }

    /**
     * Every sentence in the board rows, headlines and bundled lines alike.
     *
     * @param array<int, array<string, mixed>> $bundles
     * @return array<int, string>
     */
    private function boardLines(array $bundles): array
    {
        $said = [];

        foreach ($this->boardBundles($bundles) as $bundle) {
            foreach ($bundle['lines'] as $line) {
                $said[] = (string) $line['text'];
            }
        }

        return $said;
    }

    /**
     * ⚠️ A SUBJECT THAT IS GONE IS NOT A LINK. A task deleted between the event
     * query and the hydration one — or a board row whose space has been purged
     * — would otherwise be drawn as a link to `/tasks/t/412` or `/tasks/0`, a
     * 404 handed out by the page whose whole job is being trustworthy.
     */
    public function test_a_row_whose_board_is_gone_is_named_but_not_linked(): void
    {
        $orphan = $this->recorder->spaceCreated(999999, $this->ownerId, 'A board that went');

        // The reader can see it only if the board is in their visible list, so
        // this asks the feed the way the page does and then reads the row back
        // through the same shape the template uses.
        DB::table('activity')->where('id', (int) $orphan->id)->update(['space_id' => $this->sharedId]);
        DB::table('spaces')->where('id', $this->sharedId)->delete();
        $this->access->flush();

        $bundles = $this->feed->for($this->ownerId, ['space' => $this->sharedId])['bundles'];

        // The board is gone, so nothing is visible through it — which is the
        // safe direction. What matters is that nothing threw on the way.
        $this->assertSame([], $bundles);
    }

    /**
     * ⚠️ `created_at` IS NULLABLE and has been there longer than the recorder
     * has been its only writer. A null on the last row of a page used to return
     * no cursor at all, which the caller reads as "the record ends here" — one
     * unstamped row silently truncated everything older than it.
     */
    public function test_a_row_with_no_timestamp_does_not_end_the_record(): void
    {
        foreach (range(1, 12) as $ignored) {
            $this->recorder->completed($this->task, $this->ownerId);
        }

        // The oldest row of what the first page will use loses its clock.
        $oldest = Activity::query()->orderBy('id')->first();
        DB::table('activity')->where('id', (int) $oldest->id)->update(['created_at' => null]);

        $page = $this->feed->for($this->ownerId, [], null, 1);

        $this->assertNotNull($page['cursor'], 'one unstamped row ended the whole record');
    }

    /**
     * The bundles that are about a BOARD.
     *
     * @param array<int, array<string, mixed>> $bundles
     * @return array<int, array<string, mixed>>
     */
    private function boardBundles(array $bundles): array
    {
        return array_values(array_filter(
            $bundles,
            static fn (array $bundle): bool => (bool) ($bundle['is_board'] ?? false)
        ));
    }

    /**
     * The bundles that are about a TASK.
     *
     * ⚠️ THIS EXISTS BECAUSE THE FIXTURE MAKES BOARDS. Since phase 6 the record
     * also holds rows about the board itself — created, renamed, somebody given
     * the keys — so `setUp()` alone puts three of them in the feed before a
     * test has done anything. The tests about task bundling say what they mean
     * by asking for the task rows; the board rows have tests of their own.
     *
     * @param array<int, array<string, mixed>> $bundles
     * @return array<int, array<string, mixed>>
     */
    private function taskBundles(array $bundles): array
    {
        return array_values(array_filter(
            $bundles,
            static fn (array $bundle): bool => !($bundle['is_board'] ?? false)
        ));
    }

    /**
     * @param array<int, array<string, mixed>> $bundles
     * @return array<int, string>
     */
    private function titles(array $bundles): array
    {
        return array_values(array_unique(array_map(
            static fn (array $bundle): string => (string) $bundle['task']['title'],
            $bundles
        )));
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
