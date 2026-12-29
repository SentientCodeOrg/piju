<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Creating a task with its labels already on it.
 *
 * The quick-add box reads `#urgent` out of a sentence, so a task has to be able
 * to arrive labelled — and sometimes labelled with a word that was not
 * vocabulary until that moment. Two keys carry it: `label_ids` for labels that
 * exist and `new_labels` for names that do not.
 *
 * ⚠️ ONE TRANSACTION IS THE POINT. A label invented for a task, and then a task
 * that fails to be created, leaves the board carrying a word nobody chose — so
 * the label is made inside the insert's own transaction and dies with it. The
 * notifications stay outside it: they queue a job, and a job dispatched inside
 * an open transaction can reach a worker before the row it is about is visible.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/QuickAddCreateTest.php
 */
final class QuickAddCreateTest extends TestCase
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
        // TaskService::insert() writes the activity column on every create.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // …and the kind, on every create.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // …and how long the work takes, which "10:30-11:00" is read into.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        // …and the reminder, derived from the dates.
        '2026_08_22_180510_add_reminder_to_tasks',
        // The labels, the followers and the events all hang off a task.
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        // What tells a retry from a second task somebody wanted.
        '2026_08_21_214440_add_client_token_to_tasks',
        // The personal space endpoint turns on this column.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_103730_create_task_notifications_table',
        // How often the task comes back, which the same create can now set.
        '2026_08_18_144405_create_task_recurrences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $owner;
    private User $stranger;

    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $financeLabel = 0;
    private int $orgLabel = 0;
    private int $foreignLabel = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->financeLabel = (int) $this->spaces
            ->createLabel(Space::find($this->spaceId), 'Finance', '#c1554a', (int) $this->owner->id)->id;
        $this->orgLabel = (int) $this->spaces
            ->createLabel(null, 'Board', '#667eea', (int) $this->owner->id)->id;
        $this->foreignLabel = (int) $this->spaces
            ->createLabel(Space::find($this->otherSpaceId), 'Somebody elses', null, (int) $this->owner->id)->id;
    }

    // ───────────────────────────────────────────────── labels that exist

    public function test_a_task_can_be_created_with_a_label_already_on_it(): void
    {
        $id = $this->create(['title' => 'Books', 'label_ids' => [$this->financeLabel]])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertSame([$this->financeLabel], $this->labelsOn((int) $id));
    }

    public function test_an_org_wide_label_is_usable_on_any_board(): void
    {
        $id = $this->create(['title' => 'Books', 'label_ids' => [$this->orgLabel]])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertSame([$this->orgLabel], $this->labelsOn((int) $id));
    }

    /**
     * ⚠️ Dropped in silence, and the rest of the create still applies — the
     * same answer setLabels() gives an edit, because it is the same allowlist.
     */
    public function test_another_boards_label_is_dropped_and_the_task_is_still_made(): void
    {
        $id = $this->create([
            'title' => 'Books',
            'label_ids' => [$this->financeLabel, $this->foreignLabel, 987654],
        ])->assertStatus(200)->json('task_id');

        $this->assertSame([$this->financeLabel], $this->labelsOn((int) $id));
    }

    // ─────────────────────────────────────────────── labels that do not

    public function test_a_name_nothing_matches_becomes_a_label_on_this_board(): void
    {
        $id = $this->create(['title' => 'Books', 'new_labels' => ['urgent']])
            ->assertStatus(200)
            ->json('task_id');

        $made = DB::table('labels')->where('name', 'urgent')->first();

        $this->assertNotNull($made, 'The name was not turned into a label.');
        $this->assertSame($this->spaceId, (int) $made->space_id, 'It belongs to the board it was typed on.');
        // ⚠️ Nobody picked a colour, so it has none. One invented here would be
        // a decision the label carries for good, made by a box that never asked.
        $this->assertNull($made->color);
        $this->assertSame([(int) $made->id], $this->labelsOn((int) $id));
    }

    /**
     * ⚠️ FIND FIRST, CREATE SECOND. The client only sends a name it believed
     * was new; between the menu deciding that and the request landing, somebody
     * else may have made it. Creating blindly would fail the whole create on a
     * duplicate-name refusal about a label the reader would happily reuse.
     */
    public function test_a_name_that_already_exists_is_reused_rather_than_duplicated(): void
    {
        $id = $this->create(['title' => 'Books', 'new_labels' => ['fInAnCe']])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertSame([$this->financeLabel], $this->labelsOn((int) $id));
        $this->assertSame(1, DB::table('labels')->where('space_id', $this->spaceId)->count());
    }
    /**
     * And "already exists" is the DATABASE's opinion, not mbstring's.
     *
     * ⚠️ THE PAIR IS `İstanbul` AND ASCII `Istanbul`, WHICH IS THE CASE THE
     * OTHER FOLD TESTS CANNOT SEE. `İSTANBUL`/`İstanbul` collapse to one key
     * under either fold, so they prove nothing about this prefilter. These two
     * are the pair the two case tables actually disagree about:
     * `mb_strtolower('İstanbul')` is `i` + U+0307 + `stanbul`, which is not
     * `istanbul`, while PostgreSQL's `lower()` answers `istanbul` for both.
     *
     * ⚠️ AND THE PREFILTER HAS TO AGREE WITH THE GUARD IT EXISTS TO DODGE.
     * {@see \App\Services\TaskSpaceService::createLabel()} refuses a duplicate
     * under `lower(name)`; this scan is what keeps a name that would be refused
     * from ever being sent there — the docblock above says why. Fold the scan
     * one way and the guard the other and the two disagree exactly here: the
     * scan calls `İstanbul` new, `createLabel()` calls it a duplicate, and the
     * refusal is thrown inside the create's own transaction, so the whole task
     * fails on a label the reader would have been glad to reuse.
     */
    public function test_a_name_that_matches_only_under_the_databases_fold_is_reused(): void
    {
        $istanbul = (int) $this->spaces
            ->createLabel(Space::find($this->spaceId), 'Istanbul', null, (int) $this->owner->id)->id;

        $id = $this->create(['title' => 'Books', 'new_labels' => ['İstanbul']])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertSame([$istanbul], $this->labelsOn((int) $id), 'the existing label was not reused');
        $this->assertSame(
            2,
            DB::table('labels')->where('space_id', $this->spaceId)->count(),
            'a second label was made for a name the board already had'
        );
    }

    /**
     * A name matching an org-wide label resolves to it, rather than making a
     * board-local twin the reader would then have two of.
     */
    public function test_a_name_matching_an_org_wide_label_resolves_to_it(): void
    {
        $id = $this->create(['title' => 'Books', 'new_labels' => ['board']])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertSame([$this->orgLabel], $this->labelsOn((int) $id));
        $this->assertSame(
            0,
            DB::table('labels')->where('space_id', $this->spaceId)->whereRaw('LOWER(name) = ?', ['board'])->count(),
            'A board-local twin of the org-wide label was made.'
        );
    }

    /**
     * ⚠️ The blank one is not an accident in this payload. `TrimStrings` and
     * `ConvertEmptyStringsToNull` turn "  " into a NULL before validation ever
     * sees it, and refusing the whole create over it would name a field and an
     * index the reader never typed. It is skipped instead.
     */
    public function test_the_same_name_twice_is_one_label(): void
    {
        $id = $this->create(['title' => 'Books', 'new_labels' => ['urgent', 'Urgent', '  ']])
            ->assertStatus(200)
            ->json('task_id');

        $this->assertCount(1, $this->labelsOn((int) $id));
        $this->assertSame(1, DB::table('labels')->where('name', 'urgent')->count());
    }

    public function test_ids_and_names_arrive_together(): void
    {
        $id = $this->create([
            'title' => 'Books',
            'label_ids' => [$this->financeLabel],
            'new_labels' => ['urgent'],
        ])->assertStatus(200)->json('task_id');

        $this->assertCount(2, $this->labelsOn((int) $id));
    }

    // ─────────────────────────────────────────────────── the transaction

    /**
     * ⚠️ THE HEART OF IT. The assignee cannot see the board, so the create is
     * refused — and the label typed in the same breath must not outlive it.
     */
    public function test_a_refused_create_leaves_no_label_behind(): void
    {
        $before = DB::table('labels')->count();

        $this->create([
            'title' => 'Books',
            'assigned_to' => (int) $this->stranger->id,
            'new_labels' => ['invented'],
        ])->assertStatus(422);

        $this->assertSame($before, DB::table('labels')->count(), 'A label survived the create it was part of.');
        $this->assertNull(DB::table('labels')->where('name', 'invented')->first());
    }

    // ───────────────────────────────────────────────────── the retry

    /**
     * ⚠️ A RETRY IS NOT A SECOND TASK, and it is not a second label either.
     * The token check answers with the row that already exists before anything
     * here runs, and the name lookup is find-or-create in any case.
     */
    public function test_the_same_client_token_twice_is_one_task_and_one_label(): void
    {
        $payload = [
            'title' => 'Books',
            'client_token' => 'one-attempt',
            'new_labels' => ['urgent'],
        ];

        $first = (int) $this->create($payload)->assertStatus(200)->json('task_id');
        $second = (int) $this->create($payload)->assertStatus(200)->json('task_id');

        $this->assertSame($first, $second);
        $this->assertSame(1, DB::table('labels')->where('name', 'urgent')->count());
        $this->assertCount(1, $this->labelsOn($first));
    }

    // ──────────────────────────────────────── the personal endpoint

    /**
     * ⚠️ The assignee of a personal task is not the caller's to choose, and
     * that stays true now the payload carries more keys. The labels are theirs
     * to choose: a personal board's vocabulary is their own.
     */
    public function test_a_personal_task_takes_its_labels_and_keeps_its_forced_assignee(): void
    {
        AdminAuthService::clearCache();

        $response = $this->actingAs($this->owner)->postJson('/personal/items', [
            'title' => 'Buy milk',
            'assigned_to' => (int) $this->stranger->id,
            'new_labels' => ['errands'],
        ])->assertStatus(200);

        $task = Task::find((int) $response->json('task_id'));

        $this->assertSame((int) $this->owner->id, (int) $task->assigned_to, 'The caller was not forced as assignee.');
        $this->assertCount(1, $this->labelsOn((int) $task->id));

        $made = DB::table('labels')->where('name', 'errands')->first();
        $this->assertSame((int) $response->json('space_id'), (int) $made->space_id);
    }

    // ───────────────────────────────────────────── the system caller

    /**
     * ⚠️ `createForSystem()` SKIPS THE EDIT CHECK, which is what it is for —
     * so it must not be a way to make vocabulary. The key is stripped rather
     * than trusted not to be sent: no system caller passes it today, and this
     * is what stops one starting to.
     */
    public function test_a_system_create_cannot_invent_a_label(): void
    {
        $before = DB::table('labels')->count();

        $task = $this->tasks->createForSystem(
            $this->spaceId,
            ['title' => 'Every Monday', 'new_labels' => ['invented'], 'label_ids' => [$this->financeLabel]],
            (int) $this->owner->id
        );

        $this->assertSame($before, DB::table('labels')->count(), 'A system create invented a label.');
        // Attaching one that already exists is still fine — it is filtered
        // against the board either way.
        $this->assertSame([$this->financeLabel], $this->labelsOn((int) $task->id));
    }

    // ────────────────────────────────────────────────── the timeline

    /**
     * ⚠️ NO LABEL EVENT ON A CREATE. `labelled()` says "these were added and
     * those taken away", which is a change to a task that already existed; the
     * timeline already opens with the create. "added urgent" under "created" is
     * one act told twice.
     */
    public function test_a_create_records_one_event_and_it_is_the_create(): void
    {
        $id = (int) $this->create(['title' => 'Books', 'new_labels' => ['urgent']])
            ->assertStatus(200)
            ->json('task_id');

        $events = DB::table('activity')->where('task_id', $id)->pluck('event_type')->all();

        $this->assertSame(['created'], $events);
    }

    // ──────────────────────────────────────────────── the length of a task

    /**
     * ⚠️ THE OTHER HALF OF "10:30-11:00". The box turns the range into a length
     * before it sends it — the column is `duration_minutes` and the server
     * reads no second clock face — so this pins that the create endpoint takes
     * one beside a time and keeps it.
     */
    public function test_a_task_can_be_created_with_a_time_and_a_length(): void
    {
        $id = (int) $this->create([
            'title' => 'Standup',
            'due_date' => '2026-08-19',
            'due_time' => '10:30',
            'duration_minutes' => 30,
        ])->assertStatus(200)->json('task_id');

        $task = Task::find($id);

        // `due_time` is deliberately uncast — sqlite keeps the five characters
        // that were sent, MySQL widens them to a TIME's eight.
        $this->assertSame('10:30', substr((string) $task->due_time, 0, 5));
        $this->assertSame(30, (int) $task->duration_minutes);
    }

    /**
     * The bounds the parser refuses a range outside of, stated again where they
     * are enforced: a box that offered one would be offering a refusal.
     */
    public function test_a_length_outside_what_a_day_holds_is_refused(): void
    {
        $this->create(['title' => 'Standup', 'due_time' => '10:30', 'duration_minutes' => 4])
            ->assertStatus(422)
            ->assertJsonValidationErrors('duration_minutes');

        $this->create(['title' => 'Standup', 'due_time' => '10:30', 'duration_minutes' => 1441])
            ->assertStatus(422)
            ->assertJsonValidationErrors('duration_minutes');
    }

    // ───────────────────────────────────────────────────── the caps

    public function test_more_labels_than_a_screen_can_draw_is_refused(): void
    {
        $this->create(['title' => 'Books', 'label_ids' => range(1, 21)])
            ->assertStatus(422)
            ->assertJsonValidationErrors('label_ids');
    }

    public function test_inventing_a_boards_whole_vocabulary_in_one_go_is_refused(): void
    {
        $this->create(['title' => 'Books', 'new_labels' => ['a', 'b', 'c', 'd', 'e', 'f']])
            ->assertStatus(422)
            ->assertJsonValidationErrors('new_labels');

        $this->assertSame(0, DB::table('labels')->where('name', 'a')->count());
    }

    // ─────────────────────────────────────────────── how often it comes back

    /**
     * ⚠️ ONE TRANSACTION, for the reason the labels are in one: the box reads
     * "every monday" out of the same sentence it reads the title out of, and a
     * rule written by a second request is a rule that is quietly absent
     * whenever that request is the one that fails.
     */
    public function test_a_task_can_be_created_already_repeating(): void
    {
        $id = (int) $this->create([
            'title' => 'Standup',
            'due_date' => '2026-08-24',
            'repeat' => ['frequency' => 'weekly', 'interval' => 1, 'weekdays' => '1'],
        ])->assertStatus(200)->json('task_id');

        $rule = DB::table('recurrences')->where('task_id', $id)->first();

        $this->assertNotNull($rule, 'The rule the create was written with was not stored.');
        $this->assertSame('weekly', $rule->frequency);
        $this->assertSame(1, (int) $rule->interval);
        $this->assertSame('1', $rule->weekdays);
    }

    /**
     * ⚠️ THE SENTENCE CANNOT SAY WHICH MODE, so the service's own default is
     * what applies — `after_completion`, the conservative of the two: the next
     * occurrence waits for this one to be finished rather than piling up
     * behind a task nobody has done.
     */
    public function test_a_rule_written_on_a_create_waits_for_the_completion(): void
    {
        $id = (int) $this->create([
            'title' => 'Payroll',
            'repeat' => ['frequency' => 'monthly'],
        ])->assertStatus(200)->json('task_id');

        $rule = DB::table('recurrences')->where('task_id', $id)->first();

        $this->assertSame('after_completion', $rule->mode);
        // Only `on_schedule` has a date to run on.
        $this->assertNull($rule->next_run_on);
        // Nobody said, so it is every one of them.
        $this->assertSame(1, (int) $rule->interval);
    }

    public function test_a_create_with_no_rule_stores_none(): void
    {
        $id = (int) $this->create(['title' => 'Books'])->assertStatus(200)->json('task_id');

        $this->assertSame(0, DB::table('recurrences')->where('task_id', $id)->count());
    }

    public function test_a_frequency_no_rule_can_have_is_refused(): void
    {
        $this->create(['title' => 'Books', 'repeat' => ['frequency' => 'hourly']])
            ->assertStatus(422)
            ->assertJsonValidationErrors('repeat.frequency');

        $this->assertSame(0, DB::table('tasks')->where('title', 'Books')->count());
    }

    /**
     * ⚠️ A STRING, NEVER AN ARRAY — the column holds '1,4' and
     * RecurrenceRequest validates the same expression. An array is what a set
     * of checkboxes posts, and it is refused here rather than stored as
     * "Array".
     */
    public function test_weekdays_as_anything_but_the_csv_is_refused(): void
    {
        $this->create([
            'title' => 'Books',
            'repeat' => ['frequency' => 'weekly', 'weekdays' => [1, 4]],
        ])->assertStatus(422)->assertJsonValidationErrors('repeat.weekdays');

        $this->create([
            'title' => 'Books',
            'repeat' => ['frequency' => 'weekly', 'weekdays' => '8'],
        ])->assertStatus(422)->assertJsonValidationErrors('repeat.weekdays');
    }

    /**
     * ⚠️ DAYS BELONG TO A WEEKLY RULE AND TO NO OTHER. RecurrenceRule::next()
     * reads them for the weekly branch alone, so days on a monthly rule are a
     * stored instruction that does nothing — while the drawer's schedule panel
     * reads the same rule back and draws day checkboxes nobody ticked.
     */
    public function test_days_on_a_rule_that_cannot_use_them_are_refused(): void
    {
        $this->create([
            'title' => 'Books',
            'repeat' => ['frequency' => 'monthly', 'weekdays' => '1,4'],
        ])->assertStatus(422)->assertJsonValidationErrors('repeat.weekdays');

        $this->assertSame(0, DB::table('recurrences')->count());

        // The same days on the frequency that reads them are fine.
        $this->create([
            'title' => 'Standup',
            'repeat' => ['frequency' => 'weekly', 'weekdays' => '1,4'],
        ])->assertStatus(200);

        $this->assertSame('1,4', DB::table('recurrences')->value('weekdays'));
    }

    /**
     * ⚠️ THE DESTINATION MOST QUICK-ADD TASKS ACTUALLY HAVE. The personal
     * endpoint takes no space id and merges the assignee over the validated
     * payload; a change to that merge could drop `repeat` for the default
     * destination while every test above, posting to a space, stayed green.
     */
    public function test_a_personal_task_can_be_created_already_repeating(): void
    {
        AdminAuthService::clearCache();

        $id = (int) $this->actingAs($this->owner)
            ->postJson('/personal/items', [
                'title' => 'Water the plants',
                'repeat' => ['frequency' => 'weekly', 'weekdays' => '1'],
            ])
            ->assertStatus(200)
            ->json('task_id');

        $rule = DB::table('recurrences')->where('task_id', $id)->first();

        $this->assertNotNull($rule, 'The personal endpoint dropped the rule.');
        $this->assertSame('weekly', $rule->frequency);
        $this->assertSame('1', $rule->weekdays);
    }

    /**
     * ⚠️ NOTHING PARTIAL SURVIVES A REFUSED RULE. A sub-task cannot repeat, and
     * the refusal comes from inside the create's transaction — so the task the
     * rule was written on has to go with it, or the box would report a failure
     * over work that had in fact been filed.
     */
    public function test_a_sub_task_that_cannot_repeat_takes_the_whole_create_with_it(): void
    {
        $parent = (int) $this->create(['title' => 'Plan'])->assertStatus(200)->json('task_id');

        $this->create([
            'title' => 'Step one',
            'parent_task_id' => $parent,
            'repeat' => ['frequency' => 'weekly'],
        ])->assertStatus(422);

        $this->assertSame(0, DB::table('tasks')->where('title', 'Step one')->count());
        $this->assertSame(0, DB::table('recurrences')->count());
    }

    // ────────────────────────────────────────────────────────── the rig

    /**
     * @param array<string, mixed> $payload
     * @return \Illuminate\Testing\TestResponse
     */
    private function create(array $payload)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/items', $payload);
    }

    /**
     * @param int $taskId
     * @return array<int, int>
     */
    private function labelsOn(int $taskId): array
    {
        return DB::table('label_task')
            ->where('task_id', $taskId)
            ->orderBy('label_id')
            ->pluck('label_id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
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
