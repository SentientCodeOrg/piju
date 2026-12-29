<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Services\TaskPreferences;
use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskDeadlineService;
use App\Services\TaskDemoSpaceService;
use App\Services\TaskDependencyService;
use App\Services\TaskReminderService;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Support\Database;
use Tests\TestCase;

/**
 * The board an admin is given to learn the product on.
 *
 * ⚠️ IT IS AN ORDINARY SPACE, like a personal one and for the same reason: it
 * is private, owned by the admin it was made for, and `demo_user_id` decides
 * nothing about access. What is worth pinning is mostly what must NOT happen:
 *
 *  - a second one must never be made for the same admin, and one thrown away
 *    must never come back — that is the reader saying they are done with it;
 *  - nobody else may read it;
 *  - its tasks must not reach the deadlines bell or the daily digest, or every
 *    new admin's first working day opens on practice work presented as
 *    something they owe somebody;
 *  - it must not be made for somebody who cannot write in the product, who would
 *    get a board of instructions they are not allowed to follow.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DemoSpaceTest.php
 */
final class DemoSpaceTest extends TestCase
{
    // For dropTableForTest(), and for the trait's own note on why nothing
    // else may drop a table in this suite: PostgreSQL commits DDL immediately
    // and the schema is built once per process.
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // ⚠️ Before the demo column, which is declared `after` it.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_22_120500_add_demo_admin_to_task_spaces',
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
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_144405_create_task_recurrences_table',
        // ⚠️ IN THIS ORDER. The reminder columns are declared `after`
        // duration_minutes, so the duration migration has to have run.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        '2026_08_23_065133_create_task_dependencies',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /**
     * Every card the seed dates, in the order {@see self::boardDatedOn()}
     * states them — `assertSame()` over two arrays compares the keys in order.
     *
     * @var string[]
     */
    private const DATED_CARDS = [
        'task_drag',
        'task_subtasks',
        'task_blocked',
        'task_filters',
        'task_repeats',
        'task_overdue',
        'task_blocker',
        'task_views',
    ];

    private TaskAccessService $access;
    private TaskDemoSpaceService $demo;
    private User $writer;
    private User $other;

    /** The board the zone cases seeded, so a title lookup names one board. */
    private ?Space $seeded = null;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->demo = new TaskDemoSpaceService($this->access);

        $this->writer = $this->admin('writer', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
    }

    /**
     * ⚠️ THE FROZEN CLOCK IS PROCESS-WIDE and outlives this file otherwise. The
     * zone cases below pin `Carbon::setTestNow()` so the anchor day is a digit
     * rather than a second copy of the arithmetic under test; left set, every
     * later test in the process is quietly on 2026-09-15.
     *
     * @return void
     */
    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_it_is_made_once_and_never_twice(): void
    {
        $first = $this->demo->ensureFor((int) $this->writer->id);
        $second = $this->demo->ensureFor((int) $this->writer->id);

        $this->assertNotNull($first);
        $this->assertNull($second, 'A second demo board was made.');
        $this->assertSame(
            1,
            Space::withTrashed()->where('demo_user_id', $this->writer->id)->count()
        );
    }

    public function test_it_is_private_and_owned_by_the_admin_it_was_made_for(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);

        $this->assertNotNull($space);
        $this->assertSame(Space::VISIBILITY_PRIVATE, $space->visibility);
        $this->assertSame((int) $this->writer->id, (int) $space->owner_user_id);
        $this->assertSame((int) $this->writer->id, (int) $space->demo_user_id);
        $this->assertTrue($space->isDemo());
        $this->assertFalse($space->isPersonal(), 'A demo board must not also be the personal one.');

        $this->assertDatabaseHas('space_members', [
            'space_id' => $space->id,
            'user_id' => $this->writer->id,
            'role' => 'owner',
        ]);
    }

    public function test_nobody_else_can_see_it(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $this->access->flush();

        $this->assertTrue($this->access->canView((int) $space->id, (int) $this->writer->id));
        $this->assertFalse(
            $this->access->canView((int) $space->id, (int) $this->other->id),
            'Somebody else could read a demo board.'
        );

        $visible = Space::visibleTo((int) $this->other->id)->pluck('id')->all();
        $this->assertNotContains((int) $space->id, $visible);
    }

    public function test_each_admin_gets_their_own(): void
    {
        $mine = $this->demo->ensureFor((int) $this->writer->id);
        $theirs = $this->demo->ensureFor((int) $this->other->id);

        $this->assertNotNull($theirs);
        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
    }

    /**
     * ⚠️ THE POINT OF THE WHOLE THING. A board of three empty columns teaches
     * nothing: the features an admin is here to meet each need something on
     * screen to act on.
     */
    public function test_the_board_carries_something_to_practise_every_feature_on(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $spaceId = (int) $space->id;

        $sections = DB::table('sections')->where('space_id', $spaceId)->get();
        $this->assertCount(3, $sections);
        $this->assertSame(
            1,
            $sections->where('is_done_section', true)->count(),
            'Without a done section, dropping a card in the last column completes nothing.'
        );

        $tasks = Task::where('space_id', $spaceId)->get();
        $this->assertGreaterThanOrEqual(8, $tasks->whereNull('parent_task_id')->count());

        // Sub-tasks, and one of them nested under another: the list draws two
        // levels and the count badge beside a sub-task needs a third to count.
        $children = $tasks->whereNotNull('parent_task_id');
        $this->assertGreaterThanOrEqual(3, $children->count());
        $grandchildIds = $children->pluck('parent_task_id')->intersect($children->pluck('id'));
        $this->assertNotEmpty($grandchildIds, 'Nothing on the board is nested two levels deep.');

        // One already overdue, one completed, several assigned: what the
        // filters, the sort menu and the overdue styling are read against.
        $this->assertNotEmpty($tasks->filter(
            fn ($t) => $t->due_date !== null && $t->due_date->isBefore(now()->startOfDay())
        ), 'Nothing is overdue, so the red date is never seen.');
        $this->assertNotEmpty($tasks->whereNotNull('completed_at'));
        $this->assertNotEmpty($tasks->whereNotNull('assigned_to'));
        $this->assertNotEmpty(
            $tasks->whereNull('assigned_to')->whereNull('parent_task_id'),
            'Everything is assigned, so the assignee filter has nothing to hide.'
        );

        $this->assertSame(3, DB::table('labels')->where('space_id', $spaceId)->count());
        $this->assertGreaterThan(0, DB::table('label_task')->count());
        $this->assertSame(1, DB::table('field_definitions')->where('space_id', $spaceId)->count());
        $this->assertGreaterThan(0, DB::table('field_values')->count());
        $this->assertSame(1, DB::table('recurrences')->count());

        // A bar on the calendar, not a dot. Only a start date before the due
        // date is drawn as one, and the bar is what the arrow keys act on.
        $this->assertNotEmpty(
            $tasks->filter(fn ($t) => $t->start_date !== null && $t->due_date !== null
                && $t->start_date->isBefore($t->due_date)),
            'Nothing spans two days, so the calendar draws no bar to practise on.'
        );

        // The schedule chip holds five facts and draws each from a column. A
        // card describing them would open on an empty panel without these.
        $scheduled = $tasks->first(fn ($t) => $t->duration_minutes !== null);
        $this->assertNotNull($scheduled, 'No task carries a length, so the Duration tab is empty.');
        $this->assertNotNull($scheduled->due_time, 'A length with no time of day is not drawn anywhere.');
        $row = \App\Models\TaskReminder::query()->where('task_id', $scheduled->id)->first();
        $this->assertNotNull($row, 'The schedule card has no reminder of its own.');
        $this->assertNotNull(
            $row->remind_at,
            'A reminder offset with no materialised moment is one nothing would deliver.'
        );
    }

    /**
     * ⚠️ ONE OPEN BLOCKER AND ONE FINISHED ONE, ON THE SAME TASK. That pair is
     * the lesson: the chip on the row counts the UNFINISHED blockers, so it
     * reads 1 where the panel lists 2 — and the finished one is drawn ticked
     * and struck through. On a task with only one kind of blocker the rule is
     * unreadable, and it is stated nowhere on screen.
     */
    public function test_two_cards_are_wired_together_so_a_blocker_can_be_seen(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $spaceId = (int) $space->id;

        // ⚠️ SCOPED TO THIS BOARD'S TASKS, and the blocked one is chosen by
        // what it IS rather than by which row the engine hands back first. An
        // unordered SELECT has no defined order, so `->first()` would pick
        // arbitrarily the moment a second blocked card exists — and every
        // assertion below would then describe the wrong task while passing.
        $taskIds = Task::query()->where('space_id', $spaceId)->pluck('id');
        $links = DB::table('dependencies')->whereIn('blocked_task_id', $taskIds)->get();
        $this->assertGreaterThanOrEqual(2, $links->count(), 'Nothing on the board waits for anything.');

        $byBlocked = $links->groupBy('blocked_task_id');
        $blockedId = (int) $byBlocked->map(fn ($rows) => $rows->count())->sortDesc()->keys()->first();
        $blockers = $byBlocked[$blockedId]->pluck('blocker_task_id');
        $this->assertGreaterThanOrEqual(2, $blockers->count());

        $states = Task::query()->whereIn('id', $blockers)->get();
        $this->assertNotEmpty(
            $states->whereNull('completed_at'),
            'Every blocker is finished, so the hourglass on the row never appears.'
        );
        $this->assertNotEmpty(
            $states->whereNotNull('completed_at'),
            'No blocker is finished, so the strike-through is never seen.'
        );

        // ⚠️ THE SENTENCE THE CARD STAKES ITSELF ON, asked of the method that
        // actually feeds the chip. task_blocked_body tells the reader the
        // hourglass "counts one, not two"; a regression that counted every
        // link instead would leave the two assertions above untouched and make
        // the board a liar. openBlockersFor() is what SpaceController hands to
        // the row, so this is the number they will see.
        $open = app(TaskDependencyService::class)->openBlockersFor([$blockedId]);
        $this->assertCount(
            1,
            $open[$blockedId] ?? [],
            'The chip does not read 1, so the card that says it reads 1 is wrong.'
        );

        // ⚠️ ONE BOARD, the rule TaskDependencyService enforces. A demo link
        // reaching off this board would be one the reader cannot open.
        $this->assertSame(
            [],
            Task::query()
                ->whereIn('id', $links->pluck('blocker_task_id')->merge($links->pluck('blocked_task_id')))
                ->where('space_id', '!=', $spaceId)
                ->pluck('id')
                ->all()
        );
    }

    /**
     * ⚠️ NO TABLE, NO CARDS. Both dependency cards describe their own rows, so
     * an instance that cannot hold a link must not be handed a card announcing
     * one — `create_task_dependencies` is dated a day after this feature, and a
     * deploy checks out code before it migrates.
     */
    public function test_a_board_that_cannot_hold_links_is_not_given_cards_about_them(): void
    {
        // ⚠️ THE ARRANGEMENT, WHICH HAD GONE MISSING — leaving the assertions
        // below to describe a table that was right there, so both dependency
        // cards were drawn and the "does not contain" failed. The trait puts it
        // back afterwards; see BuildsTaskSchema for why nothing else may drop a
        // table here.
        $this->dropTableForTest('dependencies');

        $space = $this->demo->ensureFor((int) $this->writer->id);
        $this->assertNotNull($space, 'The whole board was lost with the table.');

        $titles = Task::query()->where('space_id', $space->id)->pluck('title');
        $this->assertNotContains(__('app.demo.task_blocked'), $titles);
        $this->assertNotContains(__('app.demo.task_blocker'), $titles);

        // And the Done card does not grow the paragraph about holding
        // something up, because it is not holding anything up.
        $finished = Task::query()
            ->where('space_id', $space->id)
            ->where('title', __('app.demo.task_finished'))
            ->firstOrFail();
        $this->assertStringNotContainsString(
            __('app.demo.task_finished_blocking'),
            (string) $finished->description
        );

        // The rest of the lesson is untouched — this withholds two cards, not
        // the board.
        $this->assertGreaterThanOrEqual(8, $titles->count());
    }

    /**
     * ⚠️ EVERY CARD THE LESSON NEEDS, BY NAME AND IN ITS PLACE. The floor above
     * is a floor: it stays green while a card is dropped, or while a renamed
     * lang key turns a title into the key itself, because a shorter board still
     * clears it and the shapes the other assertions read — a bar, a length, a
     * link — are carried by the survivors.
     */
    public function test_every_card_the_lesson_needs_is_where_the_reading_order_puts_it(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $spaceId = (int) $space->id;

        $sections = DB::table('sections')->where('space_id', $spaceId)->orderBy('rank')->pluck('id');
        [$todo, $doing, $done] = [(int) $sections[0], (int) $sections[1], (int) $sections[2]];

        $expected = [
            'task_welcome' => [$todo, 0],
            'task_drag' => [$todo, 1],
            'task_subtasks' => [$todo, 2],
            'task_blocked' => [$todo, 3],
            'task_filters' => [$todo, 4],
            'task_quick_add' => [$todo, 5],
            'task_repeats' => [$todo, 6],
            'task_overdue' => [$doing, 0],
            'task_blocker' => [$doing, 1],
            'task_views' => [$doing, 2],
            'task_files' => [$doing, 3],
            'task_duplicate' => [$doing, 4],
            'task_finished' => [$done, 0],
        ];

        // ⚠️ THROUGH THE MEMBERSHIP, which is both where the column and the
        // place are written and the only way the board itself reads them. A
        // seed that wrote the tasks and no memberships drew an empty board and
        // this query, on `tasks` alone, could not have said so.
        $tasks = Task::inSpace($spaceId)->whereNull('tasks.parent_task_id')->get();

        $reading = [];

        foreach ($expected as $key => [$sectionId, $position]) {
            $title = __('app.demo.' . $key);

            // ⚠️ A MISSING KEY RETURNS THE KEY, which is truthy and would sail
            // through an existence check — the trap the whole translations
            // suite is built around.
            $this->assertNotSame('app.demo.' . $key, $title, "{$key} has no English string.");

            $card = $tasks->firstWhere('title', $title);
            $this->assertNotNull($card, "The board has no card for {$key}.");
            $this->assertSame($sectionId, (int) $card->link_section_id, "{$key} is in the wrong column.");
            $this->assertNotEmpty($card->description, "{$key} carries no body, so it teaches nothing.");

            $reading[$sectionId][$position] = $title;
        }

        // ⚠️ THE ORDER, NOT AN INDEX. The lesson's claim was always "third card
        // in the To do column", which `link_position` happened to state as a
        // number. Stage 3.6 retired the index, so the claim is made against the
        // order the board actually draws — which is what the reader sees and
        // what the number was standing in for.
        foreach ($reading as $sectionId => $titles) {
            ksort($titles);

            $drawn = $tasks
                ->filter(fn ($card): bool => (int) $card->link_section_id === $sectionId)
                ->sortBy(fn ($card): string => (string) $card->link_rank, SORT_STRING)
                ->pluck('title')
                ->all();

            $this->assertSame(
                array_values($titles),
                $drawn,
                "The lesson's column {$sectionId} does not read in the order it teaches."
            );
        }
    }

    /**
     * ⚠️ IT NOTIFIES NOBODY. A dozen tasks assigned through the service would be
     * a dozen bell rows and a dozen emails about work that does not exist — and
     * the dependency links would add a timeline to it.
     */
    public function test_seeding_tells_nobody_anything(): void
    {
        $this->demo->ensureFor((int) $this->writer->id);

        $this->assertSame(0, DB::table('alerts')->count());
        $this->assertSame(0, DB::table('activity')->count());
    }

    /**
     * ⚠️ THE ONE EXCLUSION THIS FEATURE OWES ANYBODY. Practice tasks are dated
     * around the day the board was seeded and assigned to its reader, so
     * without this the bell and the first daily digest — the same query — open
     * on work presented as things somebody is waiting for.
     */
    public function test_its_tasks_stay_out_of_the_deadlines_bell(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $this->access->flush();

        $this->assertNotEmpty(
            Task::where('space_id', $space->id)
                ->whereNotNull('due_date')
                ->whereNull('completed_at')
                ->where('assigned_to', $this->writer->id)
                ->get(),
            'The board has no dated, assigned task, so this proves nothing.'
        );

        $this->assertSame(
            [],
            $this->deadlines()->collect(30, (int) $this->writer->id),
            'A demo task reached the deadlines bell.'
        );
    }

    /**
     * ⚠️ AND OUT OF THE REMINDER SCAN, which is the same exclusion and now a
     * live one: the schedule card carries a real `remind_at`, because a card
     * describing a Reminder control would otherwise open on an empty one. That
     * makes this board the first place in the product where an armed row exists
     * that nobody must be told about.
     */
    public function test_its_reminder_is_never_delivered(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);

        $armed = \App\Models\TaskReminder::query()
            ->whereIn('task_id', Task::where('space_id', $space->id)->pluck('id'))
            ->whereNotNull('remind_at')
            ->first();
        $this->assertNotNull($armed, 'No demo task is armed, so this proves nothing.');

        $result = (new TaskReminderService())->dispatchDue(
            Carbon::parse($armed->remind_at->format('Y-m-d H:i:s'))
        );

        $this->assertSame(0, $result['sent'], 'A demo task reminder was delivered.');
        $this->assertNull(
            $armed->fresh()->sent_at,
            'The scan claimed a demo task, so the row is burned and the card teaches nothing.'
        );
    }

    /**
     * An ordinary board's task still reaches it — the exclusion is the demo
     * column and nothing wider.
     */
    public function test_an_ordinary_board_still_reaches_the_bell(): void
    {
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Ops',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => (int) $this->writer->id,
            'created_by' => (int) $this->writer->id,
            'created_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $spaceId,
            'user_id' => (int) $this->writer->id,
            'role' => 'owner',
            'created_by' => (int) $this->writer->id,
            'created_at' => now(),
        ]);
        DB::table('tasks')->insert([
            'space_id' => $spaceId,
            'title' => 'Close the books',
            'assigned_to' => (int) $this->writer->id,
            'due_date' => now()->addDays(3)->toDateString(),
            'priority' => 'medium',
            'created_by' => (int) $this->writer->id,
            'created_at' => now(),
        ]);
        $this->access->flush();

        $this->assertCount(1, $this->deadlines()->collect(30, (int) $this->writer->id));
    }

    /**
     * ⚠️ DELETING IT IS THE READER SAYING THEY ARE DONE. A seeder that read the
     * board's absence would put it back on their next page load, for ever.
     */
    public function test_one_thrown_away_is_never_rebuilt(): void
    {
        $space = $this->demo->ensureFor((int) $this->writer->id);
        $space->delete();

        $this->assertNull($this->demo->ensureFor((int) $this->writer->id), 'The demo board came back.');
        $this->assertSame(
            0,
            Space::where('demo_user_id', $this->writer->id)->count(),
            'A second demo board was seeded over a deleted one.'
        );
    }

    /**
     * And one seeded before the marker existed — or whose marker was cleared by
     * hand — is not seeded a second time either: the column answers as well.
     */
    public function test_an_existing_board_without_the_marker_is_not_seeded_again(): void
    {
        $this->demo->ensureFor((int) $this->writer->id);

        DB::table('preferences')
            ->where('user_id', $this->writer->id)
            ->where('key', TaskDemoSpaceService::SEEDED_SETTING)
            ->delete();

        $this->assertNull($this->demo->ensureFor((int) $this->writer->id));
        $this->assertSame(1, Space::where('demo_user_id', $this->writer->id)->count());
    }

    /**
     * ⚠️ THE DEMO BOARD IS FOR SOMEBODY MEETING THE PRODUCT. Without the
     * backfill, everybody who has been using Tasks for months would be handed
     * one on their next page load — a throwaway board each, org-wide, on the
     * afternoon of the deploy.
     */
    public function test_admins_already_here_when_it_landed_are_given_nothing(): void
    {
        $this->backfill();

        $this->assertNull($this->demo->ensureFor((int) $this->writer->id));
        $this->assertSame(0, Space::withTrashed()->where('demo_user_id', $this->writer->id)->count());
    }

    /** And somebody who arrives afterwards still gets theirs. */
    public function test_an_admin_added_after_the_backfill_still_gets_one(): void
    {
        $this->backfill();

        $newcomer = $this->admin('newcomer', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->assertNotNull($this->demo->ensureFor((int) $newcomer->id));
    }

    /**
     * ⚠️ A REAL SEED'S MARKER SURVIVES BOTH DIRECTIONS. `insertOrIgnore` leaves
     * it alone on the way in, and `down()` deletes only what it wrote — undoing
     * the backfill must not seed a second board for somebody who has already
     * had one and thrown it away.
     */
    public function test_the_backfill_leaves_a_real_seed_alone(): void
    {
        $this->demo->ensureFor((int) $this->writer->id);
        $this->backfill();

        // ⚠️ STILL `1`, NOT `existing`, AND THE INSERT-OR-IGNORE IS WHY: the
        // backfill marks anybody it cannot already see a marker for, and this
        // reader has one, because they have actually had a board. The real
        // answer wins, which is the whole point of "leaving it alone".
        $this->assertSame(
            json_encode('1'),
            (string) DB::table(TaskPreferences::TABLE)
                ->where('user_id', $this->writer->id)
                ->where('key', TaskDemoSpaceService::SEEDED_SETTING)
                ->value('value')
        );

        // ⚠️ THE ROLLBACK HALF IS GONE, and it was the other half of this test:
        // it stepped both migrations back down to prove `down()` deleted only
        // the rows the backfill had written. Neither file exists any more — the
        // extraction squashed them — so what is left is the property that
        // outlived them, asserted from the other end: the reader who really had
        // a board is still marked, and the one who never did is not.
        $this->assertTrue(
            $this->demo->alreadySeeded((int) $this->writer->id),
            'The backfill cleared a real seed marker.'
        );
    }

    /**
     * ⚠️ `test_the_column_migration_rolls_back` IS GONE FROM HERE, and its
     * subject with it. It required `2026_08_22_120500_add_demo_admin_to_task_spaces`
     * by path and stepped it down and up again to prove the rollback worked on
     * SQLite — a file the extraction squashed into this product's baseline, and
     * a driver this product does not run on: the suite is PostgreSQL only,
     * because `CREATE POLICY` is a syntax error in SQLite. Nothing here can
     * roll back a migration that is not a migration any more.
     */

    /**
     * ⚠️ IT WAS "A VIEW-ONLY ADMIN", AND THERE IS NO SUCH PERSON HERE. The demo
     * board is gated on `canEditApp()`, which in Sentient OS separated two
     * grants and in this product separates nobody: `Directory::editorIds()`
     * returns the viewers, because reaching the product at all means you may
     * edit what you have been granted. What the gate still keeps out is
     * somebody who belongs to no workspace — which is the right answer for
     * this feature anyway, since every card on the board asks them to drag,
     * tick or write something, and they have nowhere to write it.
     */
    public function test_somebody_in_no_workspace_is_given_nothing(): void
    {
        $orgless = User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => 'orgless',
            'email' => 'orgless@example.test',
            'full_name' => 'Orgless',
        ]));

        $this->access->flush();

        $this->assertNull($this->demo->ensureFor((int) $orgless->id));
        $this->assertSame(0, Space::withTrashed()->where('demo_user_id', $orgless->id)->count());
    }

    public function test_the_instance_can_switch_it_off(): void
    {
        config(['tasks.demo_space.enabled' => false]);

        $this->assertNull($this->demo->ensureFor((int) $this->writer->id));
        $this->assertSame(0, Space::withTrashed()->where('demo_user_id', $this->writer->id)->count());
    }

    /**
     * ⚠️ IT ARRIVES ON A PAGE, not on a grant: a superadmin never holds one, and
     * an admin who never opens Tasks never gets a board.
     */
    public function test_it_is_seeded_by_opening_a_tasks_page(): void
    {
        $this->actingAs($this->writer)->get('/spaces')->assertStatus(200);

        $this->assertSame(
            1,
            Space::where('demo_user_id', $this->writer->id)->count(),
            'Opening the module seeded no demo board.'
        );
    }

    /**
     * ⚠️ THE BOARD IS DATED ON THE ADMIN'S DAY, AND EVERY OTHER CASE IN THIS
     * FILE IS BLIND TO IT. `phpunit.xml` pins `PIJU_TIMEZONE=UTC` and
     * {@see self::admin()} left `users.timezone` null, so the reader's clock and
     * the process's were the same clock and `Carbon::today()` passed every
     * assertion above — which is precisely how it survived. These two give the
     * admin a real zone, well east and well west, and pin the whole dated set.
     *
     * ⚠️ AND THE PROCESS'S OWN DATE IS ASSERTED TO DIFFER, in both directions.
     * Without that line a future `PIJU_TIMEZONE` or a shifted fixture instant
     * would quietly put the two clocks back on one date and this file would go
     * on passing while proving nothing — the trap it was written for.
     *
     * @return void
     */
    public function test_the_board_is_dated_on_the_admins_own_day_east_of_utc(): void
    {
        // 00:30 on the 16th in Auckland (NZST, UTC+12 — the change is the last
        // Sunday of September), while the process is still on the 15th.
        $dates = $this->boardDatesFor('kiwi', 'Pacific/Auckland', '2026-09-15 12:30:00');

        $this->assertSame('2026-09-15', now()->toDateString(), 'The fixture instant no longer straddles midnight.');

        $this->assertSame($this->boardDatedOn('2026-09-16'), $dates);
    }

    /**
     * ⚠️ THE WEST IS THE DAMNING HALF, and it is the one card the board cannot
     * afford to lose. `task_overdue` is dated a day back from the anchor and its
     * body says "a date in the past is drawn in red"; anchored on the process's
     * day, an admin in Los Angeles was handed that card dated on THEIR today —
     * and {@see \App\Models\Task::isOverdue()} is asked of the reader's today,
     * so the card that exists to demonstrate the red date was drawn in black,
     * calling itself late while it was not.
     *
     * @return void
     */
    public function test_the_board_is_dated_on_the_admins_own_day_west_of_utc(): void
    {
        // 20:30 on the 14th in Los Angeles (PDT, UTC−7), while the process has
        // already turned over to the 15th.
        $dates = $this->boardDatesFor('angeleno', 'America/Los_Angeles', '2026-09-15 03:30:00');

        $this->assertSame('2026-09-15', now()->toDateString(), 'The fixture instant no longer straddles midnight.');

        $this->assertSame($this->boardDatedOn('2026-09-14'), $dates);

        // ⚠️ THE SENTENCE THE CARD STAKES ITSELF ON, asked of the method that
        // actually draws it red. Anchored on the process's day this read
        // `2026-09-14` — the reader's own today — and came back false.
        $late = Task::query()
            ->where('space_id', (int) $this->seeded->id)
            ->where('title', __('app.demo.task_overdue'))
            ->firstOrFail();

        $this->assertTrue(
            $late->isOverdue(Carbon::parse('2026-09-14 20:30:00', 'America/Los_Angeles')),
            'The card that says it is late is not late where the admin is standing.'
        );
    }

    // ----------------------------------------------------------- arrangement

    /**
     * Seed a board for an admin living in `$zone`, with the process on
     * `$utcInstant`, and read back every date the seed wrote.
     *
     * @param string $name
     * @param string $zone
     * @param string $utcInstant `Y-m-d H:i:s`, in UTC — what the process clock says.
     * @return array<string, string> Card lang key => `due_date`, plus `task_views.start`.
     */
    private function boardDatesFor(string $name, string $zone, string $utcInstant): array
    {
        Carbon::setTestNow($utcInstant);

        $admin = $this->admin($name, ['module_tasks_view', 'module_tasks_edit'], $zone);

        // ⚠️ BOTH MEMOS, AND THEY HOLD DIFFERENT THINGS. The access service
        // holds the roster it read in setUp; the clock memoises a reader's zone
        // and would answer UTC for ever had anything asked before the column
        // was filled. Same pair, same reason, as DemoBoardReminderZoneTest.
        $this->access->flush();
        $this->app->forgetInstance(HostClock::class);

        $space = $this->demo->ensureFor((int) $admin->id);
        $this->assertNotNull($space, 'No board was seeded, so this proves nothing.');

        // ⚠️ SCOPED TO THIS BOARD by every caller, for the reason the blocker
        // case above states at length: an unordered SELECT on a title has no
        // defined order the moment a second board carries the same card.
        $this->seeded = $space;

        $tasks = Task::query()->where('space_id', (int) $space->id)->get();

        $dates = [];

        foreach (self::DATED_CARDS as $key) {
            $card = $tasks->firstWhere('title', __('app.demo.' . $key));
            $this->assertNotNull($card, "The board has no card for {$key}.");
            $this->assertNotNull($card->due_date, "{$key} carries no date, so it anchors nothing.");

            $dates[$key] = $card->due_date->toDateString();
        }

        $views = $tasks->firstWhere('title', __('app.demo.task_views'));
        $this->assertNotNull($views?->start_date, 'The bar on the calendar lost its start date.');
        $dates['task_views.start'] = $views->start_date->toDateString();

        return $dates;
    }

    /**
     * Every date the seed writes, expressed as offsets from one anchor day.
     *
     * ⚠️ THE OFFSETS ARE THE LESSON AND ARE NOT UP FOR GRABS — one card a day
     * behind, one two days out, a bar spanning yesterday to tomorrow. What these
     * cases are about is WHOSE day they are counted from, so the shape is stated
     * once here and the anchor is the only thing either case varies.
     *
     * @param string $anchor `Y-m-d`.
     * @return array<string, string>
     */
    private function boardDatedOn(string $anchor): array
    {
        $day = CarbonImmutable::parse($anchor, 'UTC');

        return [
            'task_drag' => $day->addDays(2)->toDateString(),
            'task_subtasks' => $day->addDays(4)->toDateString(),
            'task_blocked' => $day->addDays(5)->toDateString(),
            'task_filters' => $day->addDays(10)->toDateString(),
            'task_repeats' => $day->addDays(7)->toDateString(),
            'task_overdue' => $day->subDay()->toDateString(),
            'task_blocker' => $day->addDays(3)->toDateString(),
            'task_views' => $day->addDay()->toDateString(),
            'task_views.start' => $day->subDay()->toDateString(),
        ];
    }

    /**
     * Run the backfill that marks everybody already here as seeded.
     *
     * @return void
     */
    /**
     * ⚠️ THE BACKFILL AND THE MOVE, IN THAT ORDER, because that is the only
     * order a deploy ever runs them in. `2026_08_22_…` writes
     * `tasks_demo_seeded` into `admin_settings` — the store the service used at
     * the time — and `2026_09_01_090100_…` carries those rows into
     * `task_preferences`, which is where the service reads now. Running the
     * first alone leaves the marker somewhere nothing looks, and the board is
     * seeded again: a state no instance can reach, and one this fixture used to
     * assert against.
     *
     * @return void
     */
    /**
     * Mark everybody who is already here as seeded, which is what the backfill
     * did on the afternoon it deployed.
     *
     * ⚠️ WRITTEN DIRECTLY, WHERE THIS USED TO `require` THE MIGRATION FILE.
     * That file — `2026_08_22_151500_mark_existing_admins_demo_seeded` — was
     * squashed into this product's baseline migration during the extraction, so
     * requiring it by path was a "failed to open stream" rather than a test.
     * What survives is the fact it wrote and the service still reads: a
     * `demo_seeded` preference of `existing` means "do not try again". See
     * TaskDemoSpaceService::SEEDED_SETTING, whose docblock still names the
     * migration as the reason that value exists.
     *
     * ⚠️ `insertOrIgnore`, WHICH IS THE HALF THAT MATTERS to the test below
     * about leaving a real seed alone: somebody who has already had a board
     * carries `1` here, and the backfill must not overwrite it with `existing`.
     */
    private function backfill(): void
    {
        $ids = DB::table('users')->pluck('id');

        foreach ($ids as $id) {
            DB::table(TaskPreferences::TABLE)->insertOrIgnore([
                'user_id' => (int) $id,
                'key' => TaskDemoSpaceService::SEEDED_SETTING,
                'value' => json_encode('existing'),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    private function deadlines(): TaskDeadlineService
    {
        return new TaskDeadlineService(
            Database::getConnection(),
            new DateTimeImmutable('today'),
            $this->access
        );
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * ⚠️ `$timezone` IS NULL FOR EVERY CASE BUT THE TWO ZONE ONES, and that is
     * the shape every other fixture in the suite has: with the column empty
     * {@see \App\Support\Clock} falls back to `piju.timezone`, pinned to UTC by
     * `phpunit.xml`, so the reader's clock and the process's are one clock and
     * no rendered date can tell them apart. Filling it is the only way a case
     * here can see whose day the board is dated on.
     *
     * @param string $name
     * @param string[] $permissions
     * @param string|null $timezone
     * @return User
     */
    private function admin(string $name, array $permissions, ?string $timezone = null): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'timezone' => $timezone,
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
}
