<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskEventSentence;
use App\Services\TaskFieldService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The seven things that happened to a task and left no trace.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.5. The log
 * recorded creates, moves, completions and comments from the day the product
 * shipped — and not the deadline moving, which is the single most-asked
 * question of any record, nor the task going to the bin, though it recorded the
 * task coming back out of it.
 *
 * ⚠️ THE TESTS THAT MATTER MOST HERE ARE THE ONES ABOUT SILENCE. The drawer
 * saves on every pause and posts fields the reader never touched, so a recorder
 * that wrote a row per save would bury the four sentences worth reading under a
 * hundred that say nothing.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskEditEventsTest.php
 */
final class TaskEditEventsTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // A task can stop being work and become a note, which is one of the
        // three paths that bins a task WITHOUT recording a delete.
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
    private TaskFieldService $fields;
    private TaskTimeService $time;
    private TaskEventSentence $sentence;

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
        $this->fields = new TaskFieldService($this->access, app(TaskLiveBroadcaster::class));
        $this->time = new TaskTimeService($this->access);
        $this->sentence = new TaskEventSentence();

        $this->ownerId = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->ownerId)->id;
        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Close the books'], $this->ownerId);
    }

    public function test_a_deadline_set_and_then_moved_reads_as_two_facts(): void
    {
        $this->tasks->update($this->task, ['due_date' => '2026-09-10'], $this->ownerId);
        $this->tasks->update($this->task->fresh(), ['due_date' => '2026-09-17'], $this->ownerId);

        $payloads = $this->payloads(Activity::TYPE_DUE_DATE);

        $this->assertCount(2, $payloads);
        $this->assertSame([null, '2026-09-10'], [$payloads[0]['from'], $payloads[0]['to']]);
        $this->assertSame(['2026-09-10', '2026-09-17'], [$payloads[1]['from'], $payloads[1]['to']]);
    }

    public function test_a_cleared_deadline_says_so(): void
    {
        $this->tasks->update($this->task, ['due_date' => '2026-09-10'], $this->ownerId);
        $this->tasks->update($this->task->fresh(), ['due_date' => null], $this->ownerId);

        $this->assertSame(
            __('app.event_due_cleared'),
            $this->sentence->text($this->latest(Activity::TYPE_DUE_DATE))
        );
    }

    /**
     * ⚠️ THE DRAWER RE-POSTS WHAT IT ALREADY HOLDS on every pause. A row per
     * save would make the record unreadable within a week.
     */
    public function test_saving_the_same_value_again_records_nothing(): void
    {
        $this->tasks->update($this->task, ['due_date' => '2026-09-10'], $this->ownerId);
        $this->tasks->update($this->task->fresh(), ['due_date' => '2026-09-10'], $this->ownerId);

        $this->assertCount(1, $this->payloads(Activity::TYPE_DUE_DATE));
    }

    public function test_a_rename_keeps_the_name_it_had(): void
    {
        $this->tasks->update($this->task, ['title' => 'Close the 2026 books'], $this->ownerId);

        $event = $this->latest(Activity::TYPE_RENAMED);

        $this->assertSame('Close the books', $event->payload['from'] ?? null);
        $this->assertSame(
            __('app.event_renamed', ['from' => 'Close the books']),
            $this->sentence->text($event)
        );
    }

    public function test_a_priority_reads_as_the_word_the_reader_picked(): void
    {
        $this->tasks->update($this->task, ['priority' => Task::PRIORITY_URGENT], $this->ownerId);

        $this->assertSame(
            __('app.event_priority_set', ['priority' => __('app.priority_urgent')]),
            $this->sentence->text($this->latest(Activity::TYPE_PRIORITY))
        );
    }

    /**
     * ⚠️ THE FACT, NEVER THE TEXT. A description is rewritten constantly and a
     * copy in the timeline would be a second place to redact from.
     */
    public function test_an_edited_description_records_that_and_nothing_else(): void
    {
        $this->tasks->update($this->task, ['description' => 'The auditor wants the ledger by Friday'], $this->ownerId);

        $event = $this->latest(Activity::TYPE_DESCRIBED);

        $this->assertNull($event->payload);
        $this->assertSame(__('app.event_described'), $this->sentence->text($event));
    }

    public function test_the_bin_is_recorded_with_what_went_along(): void
    {
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Reconcile the till', 'parent_task_id' => (int) $this->task->id],
            $this->ownerId
        );

        $this->assertNotNull($child->id);

        $this->tasks->delete($this->task, $this->ownerId);

        $event = $this->latest(Activity::TYPE_DELETED);

        $this->assertSame(1, (int) ($event->payload['also_deleted'] ?? 0));
        $this->assertSame(
            __('app.event_deleted_with', ['count' => 1]),
            $this->sentence->text($event)
        );
    }

    /**
     * ⚠️ A CONVERSION IS NOT A DELETE, though it ends with one. The row that
     * says where the work went is already on this timeline, and it is what the
     * reader restoring the task came to read — "moved it to the bin" on top of
     * it is a second row for one act, and the less true of the two.
     */
    public function test_a_task_that_became_a_note_is_not_also_recorded_as_binned(): void
    {
        app(\App\Services\TaskNoteService::class)->fromTask($this->task, $this->ownerId);

        $types = Activity::where('task_id', (int) $this->task->id)
            ->orderByDesc('id')
            ->pluck('event_type')
            ->all();

        $this->assertSame(Activity::TYPE_CONVERTED_TO_NOTE, $types[0] ?? null);
        $this->assertNotContains(Activity::TYPE_DELETED, $types);
    }

    public function test_a_field_answer_names_the_field_and_the_answer(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => 'text'],
            $this->ownerId
        );

        $this->fields->setValue($this->task, (int) $field->id, 'With the auditor', $this->ownerId);

        $event = $this->latest(Activity::TYPE_FIELD_SET);

        $this->assertSame('Stage', $event->payload['name'] ?? null);
        $this->assertSame(
            __('app.event_field_set', ['field' => 'Stage', 'value' => 'With the auditor']),
            $this->sentence->text($event)
        );
    }

    /**
     * ⚠️ CLEARING A FIELD NOBODY FILLED IN IS NOT AN EVENT. The drawer posts an
     * empty answer whenever a reader opens a picker and closes it again, and a
     * record saying "cleared Stage" about a Stage that was never set makes the
     * reader doubt the rows around it.
     */
    public function test_clearing_a_field_that_was_empty_records_nothing(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => 'text'],
            $this->ownerId
        );

        $this->fields->setValue($this->task, (int) $field->id, null, $this->ownerId);

        $this->assertSame([], $this->payloads(Activity::TYPE_FIELD_SET));

        $this->fields->setValue($this->task, (int) $field->id, 'With the auditor', $this->ownerId);
        $this->fields->setValue($this->task, (int) $field->id, null, $this->ownerId);

        $this->assertSame(
            __('app.event_field_cleared', ['field' => 'Stage']),
            $this->sentence->text($this->latest(Activity::TYPE_FIELD_SET))
        );
    }

    public function test_minutes_land_on_the_timeline(): void
    {
        $this->time->log($this->task, $this->ownerId, 90, '2026-08-31', null, $this->ownerId);

        $event = $this->latest(Activity::TYPE_TIME_LOGGED);

        $this->assertSame(90, (int) ($event->payload['minutes'] ?? 0));
        $this->assertSame('2026-08-31', $event->payload['date'] ?? null);
    }

    /**
     * ⚠️ EVERY NEW TYPE HAS TO REACH THE READER AS WORDS. A missing `__()` key
     * returns the key itself, which is truthy — so a forgotten translation
     * would print `app.event_due_set` at somebody rather than failing.
     */
    public function test_every_new_sentence_has_a_translation(): void
    {
        $strings = require base_path('lang/en/app.php');

        foreach ([
            'event_due_set', 'event_due_moved', 'event_due_cleared', 'event_due_touched',
            'event_priority_set', 'event_priority_cleared', 'event_priority_touched',
            'event_renamed', 'event_described', 'event_deleted', 'event_deleted_with',
            'event_field_set', 'event_field_cleared', 'event_a_field', 'event_time_logged',
        ] as $key) {
            $this->assertArrayHasKey($key, $strings, "lang/en/app.php has no {$key}");
        }
    }

    /**
     * @param string $type
     * @return array<int, array<string, mixed>>
     */
    private function payloads(string $type): array
    {
        return Activity::where('task_id', (int) $this->task->id)
            ->where('event_type', $type)
            ->orderBy('id')
            ->get()
            ->map(static fn (Activity $event): array => is_array($event->payload) ? $event->payload : [])
            ->all();
    }

    /**
     * @param string $type
     * @return Activity
     */
    private function latest(string $type): Activity
    {
        $event = Activity::where('task_id', (int) $this->task->id)
            ->where('event_type', $type)
            ->orderByDesc('id')
            ->first();

        $this->assertNotNull($event, "no {$type} event was recorded");

        return $event;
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
