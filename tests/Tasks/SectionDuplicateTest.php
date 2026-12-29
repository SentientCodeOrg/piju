<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Ordering\RankOrder;
use App\Models\User;
use App\Models\Task;
use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use App\Models\FieldDefinition;
use App\Models\SpaceMember;
use App\Services\SectionDuplicator;
use App\Services\SpaceStructureCopier;
use App\Services\SpaceTabs;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskDependencyService;
use App\Services\TaskFieldService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskRuleViolation;
use App\Services\TaskNotifier;
use App\Services\TaskSavedViewService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Copying a section.
 *
 * ⚠️ EVERY ASSERTION HERE IS ABOUT SOMETHING THAT FAILS SILENTLY. A duplicate
 * that carries too much does not error — it produces a task with somebody
 * else's name against it, a label from a board it is not on, or a "Done" copy
 * of work nobody has done. A duplicate that carries too little does not error
 * either; it just quietly is not the thing the reader asked for.
 *
 * The cases that matter:
 *
 *  - what a copy NEVER carries, whatever is ticked: completion, comments,
 *    history, logged time, the repeat;
 *  - what it carries only when asked, one box at a time;
 *  - what happens to a detail that cannot exist on the board it lands on —
 *    a label the target does not define, an assignee who cannot open it;
 *  - where the copy goes in the order, which on the same board is "beside the
 *    one it copies" and needs the rows after it to move first;
 *  - and that a reader who may not edit the SOURCE cannot lift its contents
 *    onto a board they can write.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SectionDuplicateTest.php
 */
final class SectionDuplicateTest extends TestCase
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
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
        // ⚠️ NEEDED BY THE SEEDING TESTS. A field copied onto a board this call
        // made carries its template_key, which is the only thing that lets My
        // Tasks recognise two boards' "Status" as one question — see
        // test_the_new_board_is_given_the_custom_fields_the_work_uses.
        '2026_08_23_085648_add_template_key_to_task_field_definitions',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // The copy must not carry the mint mark of the create attempt that made
        // the ORIGINAL — see test_the_client_token_is_not_copied.
        '2026_08_21_214440_add_client_token_to_tasks',
        // ⚠️ `remind_at` LIVES HERE, and the copy is only a task if the product's
        // create rules ran over it — see
        // test_a_copy_goes_through_the_module_s_own_create_rules.
        '2026_08_22_180510_add_reminder_to_tasks',
        // The plan's shape travels with a copy — see
        // test_the_dependencies_among_the_copied_tasks_come_across.
        '2026_08_23_065133_create_task_dependencies',
        // How many cards a column is meant to hold — a note it keeps about
        // itself, which nothing reads to refuse a write.
        '2026_08_27_230000_add_wip_limit_to_task_sections',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private SectionDuplicator $duplicator;

    private User $owner;
    private User $outsider;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $sectionId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->duplicator = app(SectionDuplicator::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        // ⚠️ VIEW ONLY, AND NOT A MEMBER OF EITHER BOARD. Both halves matter:
        // the module right is what gets them as far as the endpoint, and the
        // missing board role is what must stop them there.
        $this->outsider = $this->admin('outsider', ['module_tasks_view']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->sectionId = (int) $this->spaces
            ->createSection($this->space(), 'Preparation', (int) $this->owner->id)
            ->id;
    }

    // ------------------------------------------------ the work-in-progress limit

    /**
     * ⚠️ NULL IS THE DEFAULT FOR EVERY SECTION THAT EXISTS. A column that
     * announced it was over a limit nobody set would be the product inventing a
     * judgement about somebody's work.
     */
    public function test_a_section_starts_with_no_limit(): void
    {
        $this->assertNull($this->section()->wip_limit);
    }

    public function test_a_limit_can_be_set_and_taken_off_again(): void
    {
        $this->spaces->setSectionLimit($this->section(), 5, (int) $this->owner->id);
        $this->assertSame(5, (int) $this->section()->fresh()->wip_limit);

        $this->spaces->setSectionLimit($this->section(), null, (int) $this->owner->id);
        $this->assertNull($this->section()->fresh()->wip_limit);
    }

    /**
     * ⚠️ NOUGHT IS NO LIMIT, NOT A LIMIT OF NOUGHT. A column over its limit the
     * moment anything is put in it is a permanent warning, which is a warning
     * nobody reads.
     */
    public function test_nought_and_below_read_as_no_limit(): void
    {
        foreach ([0, -1, -50] as $asked) {
            $this->spaces->setSectionLimit($this->section(), $asked, (int) $this->owner->id);

            $this->assertNull(
                $this->section()->fresh()->wip_limit,
                sprintf('%d was stored as a limit.', $asked)
            );
        }
    }

    public function test_an_absurd_limit_is_clamped_rather_than_stored(): void
    {
        $this->spaces->setSectionLimit($this->section(), 9999, (int) $this->owner->id);

        $this->assertSame(
            TaskSpaceService::MAX_WIP_LIMIT,
            (int) $this->section()->fresh()->wip_limit
        );
    }

    /**
     * ⚠️ AN EDITOR'S RIGHT, unlike the appearance tab's settings: this changes
     * what everybody on the board reads off its heading.
     */
    public function test_somebody_who_cannot_edit_the_board_cannot_set_one(): void
    {
        $this->expectException(TaskAccessDenied::class);
        $this->spaces->setSectionLimit($this->section(), 3, (int) $this->outsider->id);
    }

    /**
     * ⚠️ THE TEST THE WHOLE FEATURE TURNS ON. A board that will not accept a
     * task teaches the reader to put it somewhere it does not belong, and the
     * product then loses the one thing it was tracking. The limit is a note the
     * column keeps about itself and nothing anywhere reads it to refuse a
     * write.
     */
    public function test_being_over_the_limit_refuses_nothing(): void
    {
        $this->spaces->setSectionLimit($this->section(), 1, (int) $this->owner->id);

        $this->taskIn($this->sectionId, ['title' => 'First']);
        $this->taskIn($this->sectionId, ['title' => 'Second']);
        $this->taskIn($this->sectionId, ['title' => 'Third']);

        $this->assertCount(
            3,
            $this->tasksIn($this->section()),
            'A limit of one stopped a third task from being filed here.'
        );
        $this->assertSame(1, (int) $this->section()->fresh()->wip_limit);
    }

    // ------------------------------------------------------------- the shape

    public function test_the_copy_is_a_section_of_its_own_with_the_name_it_was_given(): void
    {
        $copy = $this->duplicate('Duplicate of Preparation');

        $this->assertNotSame($this->sectionId, (int) $copy->id);
        $this->assertSame('Duplicate of Preparation', $copy->name);
        $this->assertSame($this->spaceId, (int) $copy->space_id);
    }

    /**
     * ⚠️ BESIDE THE ONE IT COPIES, which is what "duplicate" means on screen —
     * and `position` is a plain integer, so the rows after it have to move
     * before the copy is written or two sections share a number.
     */
    public function test_on_the_same_board_the_copy_lands_straight_after_the_original(): void
    {
        $after = $this->spaces->createSection($this->space(), 'Delivery', (int) $this->owner->id);

        $copy = $this->duplicate('Copy');

        $order = Section::query()
            ->where('space_id', $this->spaceId)
            ->orderBy('rank')
            ->pluck('name')
            ->all();

        $this->assertSame(['Preparation', 'Copy', 'Delivery'], $order);

        // ⚠️ AND NOTHING HAD TO MOVE TO MAKE ROOM, which is the difference the
        // rank buys. The old index shifted every section below the source up by
        // one before inserting; a rank is minted BETWEEN the two neighbours, so
        // `Delivery` still holds the rank it was created with.
        $this->assertGreaterThan(
            (string) $copy->rank,
            (string) Section::find($after->id)->rank
        );
    }

    public function test_on_another_board_the_copy_lands_last(): void
    {
        $this->spaces->createSection($this->otherSpace(), 'Existing', (int) $this->owner->id);

        $this->duplicate('Copy', target: $this->otherSpace());

        $order = Section::query()
            ->where('space_id', $this->otherSpaceId)
            ->orderBy('rank')
            ->pluck('name')
            ->all();

        $this->assertSame(['Existing', 'Copy'], $order);
    }

    /**
     * ⚠️ THE DONE FLAG STAYS BEHIND, and it is the one property that
     * deliberately does. A done section is a RULE — TaskService::insert()
     * completes anything created in one — so a copy that inherited it would
     * arrive with every task ticked, `completed_by` set to whoever pressed
     * Duplicate, and one "completed" notification per row for work nobody did.
     */
    public function test_the_done_flag_stays_behind_and_the_copies_stay_open(): void
    {
        $done = $this->spaces->createSection($this->space(), 'Done', (int) $this->owner->id, true);
        $this->taskIn((int) $done->id, ['title' => 'Book the hall']);

        $copy = $this->duplicator->duplicate(
            $done,
            $this->space(),
            'Done copy',
            true,
            [],
            null,
            (int) $this->owner->id
        );

        $this->assertFalse((bool) $copy->is_done_section);
        $this->assertNull($this->tasksIn($copy)[0]->completed_at);
    }

    /**
     * ⚠️ THE COPY IS A TASK, NOT A ROW. It used to be written with a bare
     * `Task::create()`, which skipped every rule creating a task applies —
     * three of them visibly.
     */
    public function test_a_copy_goes_through_the_module_s_own_create_rules(): void
    {
        $id = $this->taskIn($this->sectionId, [
            'title' => 'Book the hall',
            'due_date' => '2026-09-01',
            'reminder_offset_minutes' => 30,
        ]);

        $copy = $this->duplicate('Copy');
        $made = $this->tasksIn($copy)[0];

        // ⚠️ THE TRIGGER, materialised — on the actor's own `task_reminders`
        // row since R1 of dev-docs/2026-09-25-multiple-task-reminders.md.
        // TaskReminderService scans `whereNotNull('remind_at')`, so a copy
        // carrying the offset and no trigger shows "30 minutes early" in the
        // drawer and never fires.
        $this->assertNotNull($this->armedAt($made), 'the copy has no remind_at, so its reminder can never fire');
        $this->assertSame(30, (int) \App\Models\TaskReminder::query()->where('task_id', $made->id)->value('offset_minutes'));

        // The creator follows what they made, exactly as a plain create does.
        $this->assertTrue(
            $made->followers()->where('users.id', (int) $this->owner->id)->exists(),
            'nobody follows the copy'
        );

        // And there is something in the timeline to say it exists.
        $this->assertGreaterThan(
            0,
            (int) DB::table('activity')->where('task_id', $made->id)->count(),
            'the copy has an empty activity tab'
        );

        // The original is untouched by any of it.
        $this->assertNotSame((int) $id, (int) $made->id);
    }

    /**
     * ⚠️ A milestone has no start date — applyKindRules() clears it on every
     * write, and the hand-rolled create skipped that.
     */
    public function test_a_copied_milestone_loses_its_start_date(): void
    {
        $id = $this->taskIn($this->sectionId, ['title' => 'Launch']);
        DB::table('tasks')->where('id', $id)->update([
            'type' => Task::TYPE_MILESTONE,
            'start_date' => '2026-08-01',
            'due_date' => '2026-09-01',
        ]);

        $copy = $this->duplicate('Copy');
        $made = $this->tasksIn($copy)[0];

        $this->assertSame(Task::TYPE_MILESTONE, $made->type);
        $this->assertNull($made->start_date);
    }

    // -------------------------------------------------------------- the work

    public function test_the_tasks_come_across_with_what_a_task_is(): void
    {
        $this->taskIn($this->sectionId, [
            'title' => 'Book the hall',
            'due_date' => '2026-09-01',
            'priority' => Task::PRIORITY_HIGH,
        ]);

        $copy = $this->duplicate('Copy');
        $made = $this->tasksIn($copy);

        $this->assertCount(1, $made);
        $this->assertSame('Book the hall', $made[0]->title);
        $this->assertSame('2026-09-01', $made[0]->due_date?->format('Y-m-d'));
        $this->assertSame(Task::PRIORITY_HIGH, $made[0]->priority);
    }

    /**
     * ⚠️ THE ORIGINALS ARE UNTOUCHED. A copy that moved the work instead of
     * copying it is the one failure nobody would report as a bug in
     * "duplicate" — they would report their tasks as missing.
     */
    public function test_the_original_section_keeps_its_tasks(): void
    {
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        $this->duplicate('Copy');

        // ⚠️ ASKED OF THE MEMBERSHIP. `tasks.section_id` was this row's
        // mirror, and reading a copy of a fact cannot show the fact moved.
        $this->assertSame($this->sectionId, (int) DB::table('space_links')
            ->where('task_id', $id)
            ->where('space_id', $this->spaceId)
            ->value('section_id'));
    }

    public function test_leaving_the_tasks_behind_gives_an_empty_section(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        $copy = $this->duplicate('Copy', withTasks: false);

        $this->assertSame([], $this->tasksIn($copy));
    }

    /**
     * ⚠️ A DUPLICATE IS WORK TO BE DONE. Copying `completed_at` would file a
     * brand-new task under "Done" with somebody else's name against it and a
     * date from before it existed.
     */
    public function test_a_finished_task_is_copied_unfinished(): void
    {
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        DB::table('tasks')->where('id', $id)->update([
            'completed_at' => now(),
            'completed_by' => (int) $this->owner->id,
        ]);

        $copy = $this->duplicate('Copy');
        $made = $this->tasksIn($copy);

        $this->assertNull($made[0]->completed_at);
        $this->assertNull($made[0]->completed_by);
    }

    public function test_the_sub_tasks_come_when_asked_and_stay_when_not(): void
    {
        $parent = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->tasks->create($this->spaceId, [
            'title' => 'Call the caretaker',
            'parent_task_id' => $parent,
        ], (int) $this->owner->id);

        $with = $this->duplicate('With', details: ['subtasks' => true]);
        $without = $this->duplicate('Without', details: ['subtasks' => false]);

        $this->assertSame(
            ['Call the caretaker'],
            $this->childTitles($this->tasksIn($with)[0])
        );
        $this->assertSame([], $this->childTitles($this->tasksIn($without)[0]));
    }

    /**
     * ⚠️ A sub-task's section is cleared on write, so a copy that gave one a
     * section would put a child in a heading of its own — visible twice on the
     * list, once under its parent and once as a row of the group.
     */
    public function test_a_copied_sub_task_belongs_to_its_parent_and_to_no_section(): void
    {
        $parent = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->tasks->create($this->spaceId, [
            'title' => 'Call the caretaker',
            'parent_task_id' => $parent,
        ], (int) $this->owner->id);

        $copy = $this->duplicate('Copy', details: ['subtasks' => true]);
        $made = $this->tasksIn($copy)[0];
        $child = Task::query()->where('parent_task_id', $made->id)->firstOrFail();

        $this->assertNull($child->section_id);
        $this->assertSame((int) $made->id, (int) $child->parent_task_id);
    }

    // ----------------------------------------------------------- the details

    public function test_the_description_comes_only_when_it_is_asked_for(): void
    {
        $this->taskIn($this->sectionId, [
            'title' => 'Book the hall',
            'description' => 'Ring them before ten.',
        ]);

        $with = $this->tasksIn($this->duplicate('With', details: ['description' => true]));
        $without = $this->tasksIn($this->duplicate('Without', details: ['description' => false]));

        $this->assertSame('Ring them before ten.', $with[0]->description);
        $this->assertNull($without[0]->description);
    }

    public function test_the_assignee_comes_only_when_it_is_asked_for(): void
    {
        $this->taskIn($this->sectionId, [
            'title' => 'Book the hall',
            'assigned_to' => (int) $this->owner->id,
        ]);

        $with = $this->tasksIn($this->duplicate('With', details: ['assignee' => true]));
        $without = $this->tasksIn($this->duplicate('Without', details: ['assignee' => false]));

        $this->assertSame((int) $this->owner->id, (int) $with[0]->assigned_to);
        $this->assertNull($without[0]->assigned_to);
    }

    /**
     * ⚠️ THE RULE THE ASSIGN ENDPOINT ENFORCES, applied silently. Nobody NAMED
     * this person in this act, so the copy drops them rather than failing the
     * whole duplicate — but it must never hand work to somebody who cannot open
     * the board it is on.
     */
    public function test_an_assignee_who_cannot_see_the_target_board_is_dropped(): void
    {
        $stranger = $this->admin('stranger', ['module_tasks_view']);
        $this->access->flush();

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        // Straight at the column: assign() would refuse this, which is the
        // point — the row can still get here through an older grant.
        DB::table('tasks')->where('id', $id)->update(['assigned_to' => (int) $stranger->id]);

        $copy = $this->duplicate('Copy', target: $this->otherSpace(), details: ['assignee' => true]);

        $this->assertNull($this->tasksIn($copy)[0]->assigned_to);
    }

    public function test_the_labels_come_only_when_they_are_asked_for(): void
    {
        $label = $this->label($this->spaceId, 'Venue');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::find($id)->labels()->sync([$label]);

        $with = $this->tasksIn($this->duplicate('With', details: ['labels' => true]));
        $without = $this->tasksIn($this->duplicate('Without', details: ['labels' => false]));

        $this->assertSame(['Venue'], $with[0]->labels->pluck('name')->all());
        $this->assertSame([], $without[0]->labels->pluck('name')->all());
    }

    /**
     * ⚠️ AN ORG-WIDE LABEL TRAVELS AS ITSELF. `space_id IS NULL` is the
     * product's "every board may use this", so matching it by name against the
     * target's OWN labels dropped it — a task tagged "Urgent" arrived on the
     * other board untagged, though attaching the very same row was legal.
     */
    public function test_an_org_wide_label_survives_a_move_to_another_board(): void
    {
        $everywhere = $this->label(null, 'Urgent');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::find($id)->labels()->sync([$everywhere]);

        $copy = $this->duplicate('Copy', target: $this->otherSpace(), details: ['labels' => true]);

        $this->assertSame([$everywhere], $this->tasksIn($copy)[0]->labels->pluck('id')->map('intval')->all());
    }

    /**
     * ⚠️ MATCHED BY NAME ON THE TARGET BOARD, and dropped where there is no
     * match. Copying the id would attach a task to a label of a board it is not
     * on; copying the ROW would grow the target a vocabulary nobody defined.
     */
    public function test_across_boards_a_label_survives_only_where_the_name_exists(): void
    {
        $here = $this->label($this->spaceId, 'Venue');
        $alsoHere = $this->label($this->spaceId, 'Catering');
        $there = $this->label($this->otherSpaceId, 'Venue');

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::find($id)->labels()->sync([$here, $alsoHere]);

        $copy = $this->duplicate('Copy', target: $this->otherSpace(), details: ['labels' => true]);
        $made = $this->tasksIn($copy)[0];

        $this->assertSame([$there], $made->labels->pluck('id')->map('intval')->all());
        // And the target board grew nothing.
        $this->assertSame(
            ['Venue'],
            Label::query()->where('space_id', $this->otherSpaceId)->pluck('name')->all()
        );
    }

    public function test_the_custom_field_answers_come_only_when_they_are_asked_for(): void
    {
        $field = $this->field($this->spaceId, 'Budget', 'text');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->answer($id, $field, '400');

        $with = $this->tasksIn($this->duplicate('With', details: ['fields' => true]));
        $without = $this->tasksIn($this->duplicate('Without', details: ['fields' => false]));

        $this->assertSame('400', $this->answerOf((int) $with[0]->id, $field));
        $this->assertNull($this->answerOf((int) $without[0]->id, $field));
    }

    /**
     * ⚠️ NAME **AND** TYPE. A `select` called "Budget" and a `text` called
     * "Budget" are two different questions, and writing one's answer into the
     * other is a value no control on the target board can draw.
     */
    public function test_across_boards_an_answer_needs_a_field_of_the_same_name_and_type(): void
    {
        $here = $this->field($this->spaceId, 'Budget', 'text');
        $mismatched = $this->field($this->otherSpaceId, 'Budget', 'number');

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->answer($id, $here, '400');

        $copy = $this->duplicate('Copy', target: $this->otherSpace(), details: ['fields' => true]);

        $this->assertNull($this->answerOf((int) $this->tasksIn($copy)[0]->id, $mismatched));

        // The same name at the same type does come across.
        $matching = $this->field($this->otherSpaceId, 'Notes', 'text');
        $alsoHere = $this->field($this->spaceId, 'Notes', 'text');
        $this->answer($id, $alsoHere, 'Ring first');

        $second = $this->duplicate('Second', target: $this->otherSpace(), details: ['fields' => true]);

        $this->assertSame('Ring first', $this->answerOf((int) $this->tasksIn($second)[0]->id, $matching));
    }

    /**
     * ⚠️ THE SOURCE'S followers, and not the copy's ONLY follower. Whoever
     * pressed Duplicate follows what they made either way — that is
     * TaskService::insert()'s rule for every create — so what this flag decides
     * is whether the OTHER people watching the original come along.
     */
    public function test_the_followers_come_only_when_they_are_asked_for(): void
    {
        $watcher = $this->admin('watcher', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
        $this->spaces->addMember($this->space(), (int) $watcher->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::find($id)->followers()->sync([(int) $watcher->id]);

        $with = $this->tasksIn($this->duplicate('With', details: ['followers' => true]));
        $without = $this->tasksIn($this->duplicate('Without', details: ['followers' => false]));

        $this->assertContains(
            (int) $watcher->id,
            $with[0]->followers->pluck('id')->map('intval')->all()
        );
        $this->assertNotContains(
            (int) $watcher->id,
            $without[0]->followers->pluck('id')->map('intval')->all()
        );

        // And the person who pressed Duplicate follows both, as they would any
        // task they created.
        $this->assertContains(
            (int) $this->owner->id,
            $without[0]->followers->pluck('id')->map('intval')->all()
        );
    }

    /**
     * ⚠️ A CHOICE THE TARGET DOES NOT OFFER IS NOT AN ANSWER. Two boards can
     * both define a select called "Stage" and mean different things by it, and
     * name-and-type matching cannot tell them apart: writing "Review" into a
     * field offering [New, Done] is the value no control there can draw.
     */
    public function test_a_select_answer_the_target_does_not_offer_is_dropped(): void
    {
        $here = $this->field($this->spaceId, 'Stage', 'select', ['Draft', 'Review']);
        $there = $this->field($this->otherSpaceId, 'Stage', 'select', ['New', 'Done']);

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->answer($id, $here, 'Review');

        $copy = $this->duplicate('Copy', target: $this->otherSpace(), details: ['fields' => true]);

        $this->assertNull($this->answerOf((int) $this->tasksIn($copy)[0]->id, $there));

        // And a choice the target DOES offer comes across.
        DB::table('field_values')
            ->where('task_id', $id)
            ->where('field_id', $here)
            ->update(['value' => 'Done']);

        $second = $this->duplicate('Second', target: $this->otherSpace(), details: ['fields' => true]);

        $this->assertSame('Done', $this->answerOf((int) $this->tasksIn($second)[0]->id, $there));
    }

    // ------------------------------------------------------------- the dates

    /**
     * ⚠️ THE WHOLE PLAN MOVES BY ONE NUMBER. Re-dating each task to the day the
     * reader named would collapse three weeks of sequencing into one day; what
     * a duplicate of a plan is FOR is the same plan, later.
     */
    public function test_a_shift_moves_every_date_by_the_same_number_of_days(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book', 'due_date' => '2026-09-01']);
        $this->taskIn($this->sectionId, [
            'title' => 'Confirm',
            'start_date' => '2026-09-05',
            'due_date' => '2026-09-10',
        ]);

        // The earliest date in the section is 2026-09-01; asked to start on the
        // 11th, everything moves ten days.
        $copy = $this->duplicate('Copy', shiftTo: '2026-09-11');
        $made = $this->tasksIn($copy);

        $this->assertSame('2026-09-11', $made[0]->due_date?->format('Y-m-d'));
        $this->assertNull($made[0]->start_date);
        $this->assertSame('2026-09-15', $made[1]->start_date?->format('Y-m-d'));
        $this->assertSame('2026-09-20', $made[1]->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ THE EARLIEST OF EITHER DATE anchors it. A plan begins when its first
     * task begins, and that is a `start_date` on some boards; anchoring on due
     * dates alone would start a plan whose first task runs 1–5 March on the 5th.
     */
    public function test_a_start_date_can_be_the_earliest_thing_in_the_section(): void
    {
        $this->taskIn($this->sectionId, [
            'title' => 'Runs first',
            'start_date' => '2026-09-01',
            'due_date' => '2026-09-05',
        ]);

        $copy = $this->duplicate('Copy', shiftTo: '2026-10-01');
        $made = $this->tasksIn($copy)[0];

        $this->assertSame('2026-10-01', $made->start_date?->format('Y-m-d'));
        $this->assertSame('2026-10-05', $made->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ AND THE SUB-TASKS COUNT TOWARDS THE EARLIEST when they are coming: the
     * plan begins on its first DAY, whoever holds that date.
     */
    public function test_a_sub_task_can_be_the_earliest_thing_in_the_section(): void
    {
        $parent = $this->taskIn($this->sectionId, ['title' => 'Parent', 'due_date' => '2026-09-10']);
        $this->tasks->create($this->spaceId, [
            'title' => 'Child',
            'parent_task_id' => $parent,
            'due_date' => '2026-09-01',
        ], (int) $this->owner->id);

        $copy = $this->duplicate('Copy', details: ['subtasks' => true], shiftTo: '2026-09-02');
        $made = $this->tasksIn($copy)[0];
        $child = Task::query()->where('parent_task_id', $made->id)->firstOrFail();

        // Earliest was the CHILD's 09-01, so everything moves one day.
        $this->assertSame('2026-09-02', $child->due_date?->format('Y-m-d'));
        $this->assertSame('2026-09-11', $made->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ THE TIME AND THE LENGTH DO NOT MOVE. A plan shifted a fortnight is the
     * same plan a fortnight later: a 09:30 stand-up is still at 09:30.
     *
     * ⚠️ AND THE REMINDER FOLLOWS THE NEW DAY, which is why the shift is worked
     * out BEFORE the first write rather than applied afterwards.
     */
    public function test_a_shift_keeps_the_time_and_re_arms_the_reminder_on_the_new_day(): void
    {
        $this->taskIn($this->sectionId, [
            'title' => 'Stand-up',
            'due_date' => '2026-09-01',
            'due_time' => '09:30',
            'reminder_offset_minutes' => 30,
        ]);

        $made = $this->tasksIn($this->duplicate('Copy', shiftTo: '2026-09-08'))[0];

        $this->assertSame('2026-09-08', $made->due_date?->format('Y-m-d'));
        $this->assertSame('09:30', substr((string) $made->due_time, 0, 5));
        $this->assertSame(
            '2026-09-08 09:00:00',
            $this->armedAt($made),
            'the reminder is still on the ORIGINAL day'
        );
    }

    /** The owner's reminder instant on a copy, in UTC — their `task_reminders` row. */
    private function armedAt(Task $task): ?string
    {
        return \App\Models\TaskReminder::query()->where('task_id', $task->id)->where('user_id', $this->owner->id)
            ->whereNull('sent_at')->first()?->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    /**
     * ⚠️ NOTHING TO ANCHOR ON IS NOT AN ERROR. A section where no task has a
     * date has no first day to move, so the copies arrive undated exactly as
     * their originals are.
     */
    public function test_a_shift_on_an_undated_section_changes_nothing(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'No date at all']);

        $made = $this->tasksIn($this->duplicate('Copy', shiftTo: '2026-12-25'))[0];

        $this->assertNull($made->due_date);
        $this->assertNull($made->start_date);
    }

    public function test_without_a_shift_the_dates_are_the_originals(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book', 'due_date' => '2026-09-01']);

        $made = $this->tasksIn($this->duplicate('Copy'))[0];

        $this->assertSame('2026-09-01', $made->due_date?->format('Y-m-d'));
    }

    // ----------------------------------------------------- the plan's shape

    /**
     * ⚠️ THE SHAPE OF THE PLAN TRAVELS WITH IT. Duplicating a section and then
     * redrawing thirty links by hand is not duplicating a plan.
     */
    public function test_the_dependencies_among_the_copied_tasks_come_across(): void
    {
        $first = $this->taskIn($this->sectionId, ['title' => 'Sign off the budget']);
        $second = $this->taskIn($this->sectionId, ['title' => 'Book the venue']);

        app(TaskDependencyService::class)->link(
            Task::findOrFail($second),
            Task::findOrFail($first),
            (int) $this->owner->id
        );

        $copy = $this->duplicate('Copy', details: ['dependencies' => true]);
        $made = $this->tasksIn($copy);

        $this->assertCount(2, $made);

        $budgetCopy = $made[0];
        $venueCopy = $made[1];

        // ⚠️ THE COPY'S OWN LINK, not a second edge onto the original. The
        // whole failure this test exists for is a duplicate that arrives
        // blocked by live work.
        $this->assertSame(
            [(int) $budgetCopy->id],
            $venueCopy->blockedBy()->pluck('tasks.id')->map('intval')->all()
        );
        // And the originals are untouched.
        $this->assertSame(
            [(int) $first],
            Task::findOrFail($second)->blockedBy()->pluck('tasks.id')->map('intval')->all()
        );
    }

    /**
     * ⚠️ A LINK OUT OF THE SECTION DOES NOT TRAVEL. It would have to point at
     * the ORIGINAL task — so the copy would arrive blocked by live work nobody
     * asked it to wait for — and onto another board it could not point anywhere.
     */
    public function test_a_dependency_on_a_task_outside_the_section_is_dropped(): void
    {
        $elsewhere = $this->spaces->createSection($this->space(), 'Elsewhere', (int) $this->owner->id);
        $outside = $this->taskIn((int) $elsewhere->id, ['title' => 'Somewhere else']);
        $inside = $this->taskIn($this->sectionId, ['title' => 'Book the venue']);

        app(TaskDependencyService::class)->link(
            Task::findOrFail($inside),
            Task::findOrFail($outside),
            (int) $this->owner->id
        );

        $copy = $this->duplicate('Copy', details: ['dependencies' => true]);

        $this->assertSame([], $this->tasksIn($copy)[0]->blockedBy()->pluck('tasks.id')->all());
    }

    public function test_the_dependencies_stay_behind_when_they_are_not_asked_for(): void
    {
        $first = $this->taskIn($this->sectionId, ['title' => 'First']);
        $second = $this->taskIn($this->sectionId, ['title' => 'Second']);

        app(TaskDependencyService::class)->link(
            Task::findOrFail($second),
            Task::findOrFail($first),
            (int) $this->owner->id
        );

        $copy = $this->duplicate('Copy', details: ['dependencies' => false]);

        $this->assertSame([], $this->tasksIn($copy)[1]->blockedBy()->pluck('tasks.id')->all());
    }

    // ------------------------------------------------------------ the files

    /**
     * ⚠️ A REAL COPY, never a second row pointing at the same path.
     * TaskAttachmentService::delete() deletes the file a row NAMES, so two rows
     * sharing one would make removing a file from the duplicate remove it from
     * the task it was copied from.
     */
    public function test_an_attachment_is_copied_as_its_own_file(): void
    {
        Storage::fake('local');

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Storage::disk('local')->put('tasks/' . $id . '/quote.pdf', 'the bytes');

        $original = DB::table('attachments')->insertGetId([
            'task_id' => $id,
            'filename' => 'quote.pdf',
            'original_name' => 'quote.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 9,
            'storage_path' => 'tasks/' . $id . '/quote.pdf',
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);

        $copy = $this->duplicate('Copy', details: ['attachments' => true]);
        $made = (int) $this->tasksIn($copy)[0]->id;

        $file = DB::table('attachments')->where('task_id', $made)->first();

        $this->assertNotNull($file, 'the copy has no attachment');
        $this->assertSame('quote.pdf', $file->original_name);
        $this->assertNotSame(
            'tasks/' . $id . '/quote.pdf',
            $file->storage_path,
            'the copy points at the original file'
        );
        $this->assertTrue(Storage::disk('local')->exists($file->storage_path));
        $this->assertSame('the bytes', Storage::disk('local')->get($file->storage_path));
        // The original is still there, and still its own row.
        $this->assertTrue(Storage::disk('local')->exists('tasks/' . $id . '/quote.pdf'));
        $this->assertNotSame($original, (int) $file->id);
    }

    public function test_attachments_stay_behind_when_they_are_not_asked_for(): void
    {
        Storage::fake('local');

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Storage::disk('local')->put('tasks/' . $id . '/quote.pdf', 'the bytes');
        DB::table('attachments')->insert([
            'task_id' => $id,
            'filename' => 'quote.pdf',
            'original_name' => 'quote.pdf',
            'size_bytes' => 9,
            'storage_path' => 'tasks/' . $id . '/quote.pdf',
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);

        $copy = $this->duplicate('Copy', details: ['attachments' => false]);

        $this->assertSame(
            0,
            (int) DB::table('attachments')
                ->where('task_id', (int) $this->tasksIn($copy)[0]->id)
                ->count()
        );
    }

    // ---------------------------------------------------- what never travels

    /**
     * ⚠️ THE FIVE THE DIALOG SAYS ARE NEVER COPIED, pinned so the sentence on
     * screen stays true. Each is a record of what happened to THAT task, and a
     * copy has had nothing happen to it.
     */
    public function test_comments_history_and_time_are_never_copied(): void
    {
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        DB::table('comments')->insert([
            'task_id' => $id,
            'user_id' => (int) $this->owner->id,
            'body' => 'Rang them.',
            'created_at' => now(),
        ]);
        DB::table('time_entries')->insert([
            'task_id' => $id,
            'user_id' => (int) $this->owner->id,
            'minutes' => 30,
            'entry_date' => now()->format('Y-m-d'),
            'created_at' => now(),
        ]);

        $copy = $this->duplicate('Copy', details: array_fill_keys(SectionDuplicator::DETAILS, true));
        $made = (int) $this->tasksIn($copy)[0]->id;

        $this->assertSame(0, (int) DB::table('comments')->where('task_id', $made)->count());
        $this->assertSame(0, (int) DB::table('time_entries')->where('task_id', $made)->count());
        // The originals are still there — this is a copy, not a move.
        $this->assertSame(1, (int) DB::table('comments')->where('task_id', $id)->count());
    }

    /**
     * ⚠️ `client_token` IS THE MINT MARK OF ONE CREATE ATTEMPT. A second row
     * wearing it would make a retry of that attempt look like this copy, and
     * TaskService::insert() would hand the retry the wrong task.
     */
    public function test_the_client_token_is_not_copied(): void
    {
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        DB::table('tasks')->where('id', $id)->update(['client_token' => 'abc123']);

        $copy = $this->duplicate('Copy', details: array_fill_keys(SectionDuplicator::DETAILS, true));

        $this->assertNull($this->tasksIn($copy)[0]->client_token);
    }

    // ------------------------------------------------------------ permission

    public function test_a_reader_who_cannot_edit_the_source_board_is_refused(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        $this->expectException(TaskAccessDenied::class);

        $this->duplicator->duplicate(
            Section::findOrFail($this->sectionId),
            $this->space(),
            'Copy',
            true,
            [],
            null,
            (int) $this->outsider->id
        );
    }

    /**
     * ⚠️ AND THE TARGET IS ASKED SEPARATELY. Somebody who may arrange this
     * board still may not push its contents onto one they only read.
     */
    public function test_a_reader_who_cannot_edit_the_target_board_is_refused(): void
    {
        // ⚠️ FLUSHED BETWEEN THE TWO. The access service caches per admin, and
        // an admin created after the last flush has no permissions as far as
        // the cache is concerned — so creating their board would be refused for
        // a right they do have.
        $other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $far = $this->spaces->create(['name' => 'Board'], (int) $other->id);
        $this->access->flush();

        $this->expectException(TaskAccessDenied::class);

        $this->duplicator->duplicate(
            Section::findOrFail($this->sectionId),
            $far,
            'Copy',
            true,
            [],
            null,
            (int) $this->owner->id
        );
    }

    /**
     * ⚠️ NOTHING IS LEFT BEHIND BY A REFUSAL. Both rights are asserted before
     * the first write, so a duplicate that is going to be refused never creates
     * the section it would have filled.
     */
    public function test_a_refusal_writes_nothing(): void
    {
        $before = (int) Section::query()->where('space_id', $this->spaceId)->count();

        try {
            $this->duplicator->duplicate(
                Section::findOrFail($this->sectionId),
                $this->space(),
                'Copy',
                true,
                [],
                null,
                (int) $this->outsider->id
            );
        } catch (TaskAccessDenied) {
            // Expected — the count below is the assertion.
        }

        $this->assertSame($before, (int) Section::query()->where('space_id', $this->spaceId)->count());
    }

    // ------------------------------------------------------- into a new board

    /**
     * ⚠️ THE WHOLE POINT OF THE SECOND ENTRY POINT. Every other test here hands
     * duplicate() a board that already exists; this one names a board that does
     * not, and the copy has to make it before it can write to it.
     */
    public function test_a_copy_can_make_the_board_it_lands_on(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation');

        $made = Space::query()->where('name', 'Fundraiser')->first();

        $this->assertNotNull($made);
        $this->assertSame((int) $made->id, (int) $copy->space_id);
        $this->assertSame(['Book the hall'], array_map(
            fn (Task $task): string => (string) $task->title,
            $this->tasksIn($copy)
        ));
    }

    /**
     * ⚠️ PRIVATE, AND WITH AN OWNER ROW. A private board with no members is
     * reachable by nobody at all — see TaskSpaceService::create() — so a copy
     * that made one without it would lock the reader out of their own work.
     */
    public function test_the_board_the_copy_makes_is_private_and_owned_by_whoever_asked(): void
    {
        $this->duplicateIntoNew('Fundraiser', 'Preparation');

        $made = Space::query()->where('name', 'Fundraiser')->firstOrFail();

        $this->assertSame(Space::VISIBILITY_PRIVATE, (string) $made->visibility);
        $this->assertSame((int) $this->owner->id, (int) $made->owner_user_id);
        $this->assertSame(
            SpaceMember::ROLE_OWNER,
            (string) DB::table('space_members')
                ->where('space_id', $made->id)
                ->where('user_id', (int) $this->owner->id)
                ->value('role')
        );
    }

    /**
     * ⚠️ THE ONE PLACE A COPY MAY GROW A VOCABULARY. On any other board an
     * unmatched label is dropped; on a board one second old there is nothing to
     * disturb, and dropping would make this the single copy that arrives
     * untagged.
     */
    public function test_the_board_the_copy_makes_is_given_the_labels_the_work_uses(): void
    {
        $urgent = $this->label($this->spaceId, 'Urgent');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::findOrFail($id)->labels()->sync([$urgent]);

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['labels' => true]);
        $made = (int) $copy->space_id;

        $seeded = Label::query()->where('space_id', $made)->get();

        $this->assertCount(1, $seeded);
        $this->assertSame('Urgent', (string) $seeded[0]->name);
        // The colour comes too: a vocabulary re-defined in grey only looks like
        // the one it came from.
        $this->assertSame('#888888', (string) $seeded[0]->color);
        $this->assertSame(
            [(int) $seeded[0]->id],
            $this->tasksIn($copy)[0]->labels()->pluck('labels.id')->map('intval')->all()
        );
    }

    /**
     * ⚠️ AND ONLY ONCE, however many tasks wear it. The cache the walk reads is
     * a copy taken per task, so a label seeded for the first task has to be
     * written back into it — otherwise the second task seeds it again, is
     * refused by the duplicate check, and arrives untagged.
     */
    public function test_a_label_the_copy_defines_is_defined_once_for_the_whole_section(): void
    {
        $urgent = $this->label($this->spaceId, 'Urgent');

        foreach (['Book the hall', 'Print the programme'] as $title) {
            $id = $this->taskIn($this->sectionId, ['title' => $title]);
            Task::findOrFail($id)->labels()->sync([$urgent]);
        }

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['labels' => true]);
        $made = (int) $copy->space_id;

        $this->assertCount(1, Label::query()->where('space_id', $made)->get());

        foreach ($this->tasksIn($copy) as $task) {
            $this->assertCount(1, $task->labels()->get());
        }
    }
    /**
     * And two spellings the DATABASE calls one name seed one label, not none.
     *
     * ⚠️ THE SOURCE BOARD REALLY CAN HOLD BOTH, which is why this is not a
     * hypothetical. `createLabel()`'s duplicate guard folds with PostgreSQL's
     * `lower()`, and until {@see \App\Services\Ordering\TextFold} was reached
     * for, the scan in front of it folded with `mb_strtolower()` — two case
     * tables that answer differently for U+0130 `İ`. `Istanbul` and `İstanbul`
     * both got made on boards built in that window, and they are still there.
     *
     * ⚠️ AND THE REFUSAL HERE IS SWALLOWED, so the cost is not an error — it is
     * a tag that quietly stops existing. {@see SectionDuplicator::seedLabel()}
     * returns null on `TaskRuleViolation`, so a scan that missed the match sent
     * `İstanbul` to `createLabel()`, `createLabel()` refused it as a duplicate
     * of the `Istanbul` already seeded, and the second task arrived on the new
     * board with no label at all.
     */
    public function test_two_spellings_of_one_name_seed_one_label_and_neither_task_loses_it(): void
    {
        // Inserted rather than created: `createLabel()` refuses the second of
        // these now, which is the whole point — this is a board from before it
        // did.
        $ascii = $this->label($this->spaceId, 'Istanbul');
        $dotted = $this->label($this->spaceId, 'İstanbul');

        foreach (['Book the hall' => $ascii, 'Print the programme' => $dotted] as $title => $label) {
            $id = $this->taskIn($this->sectionId, ['title' => $title]);
            Task::findOrFail($id)->labels()->sync([$label]);
        }

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['labels' => true]);

        $seeded = Label::query()->where('space_id', (int) $copy->space_id)->get();

        $this->assertCount(1, $seeded, 'the two spellings are one name to the database');

        foreach ($this->tasksIn($copy) as $task) {
            $this->assertSame(
                [(int) $seeded[0]->id],
                $task->labels()->pluck('labels.id')->map('intval')->all(),
                'a task arrived untagged because its spelling was refused and the refusal swallowed'
            );
        }
    }

    /**
     * An org-wide label is legal on every board, so it travels as itself here
     * exactly as it does anywhere else — seeding must not turn it into a second,
     * board-owned copy of a label the whole workspace already shares.
     */
    public function test_an_org_wide_label_is_carried_rather_than_redefined(): void
    {
        $shared = $this->label(null, 'Urgent');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::findOrFail($id)->labels()->sync([$shared]);

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['labels' => true]);

        $this->assertCount(0, Label::query()->where('space_id', (int) $copy->space_id)->get());
        $this->assertSame(
            [$shared],
            $this->tasksIn($copy)[0]->labels()->pluck('labels.id')->map('intval')->all()
        );
    }

    /**
     * ⚠️ WITH ITS CHOICES AND ITS TEMPLATE KEY. The choices are what makes the
     * answer legal on the new board — copyFields() refuses a select answer the
     * target does not offer — and the template key is the only thing that lets
     * My Tasks recognise two boards' "Status" as one question.
     */
    public function test_the_board_the_copy_makes_is_given_the_custom_fields_the_work_uses(): void
    {
        $stage = $this->field($this->spaceId, 'Stage', 'select', ['Draft', 'Review']);
        DB::table('field_definitions')->where('id', $stage)->update(['template_key' => 'status']);

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->answer($id, $stage, 'Review');

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['fields' => true]);

        $seeded = FieldDefinition::query()->where('space_id', (int) $copy->space_id)->get();

        $this->assertCount(1, $seeded);
        $this->assertSame('Stage', (string) $seeded[0]->name);
        $this->assertSame('select', (string) $seeded[0]->type);
        $this->assertSame(['Draft', 'Review'], $seeded[0]->choices());
        $this->assertSame('status', (string) $seeded[0]->template_key);
        $this->assertSame('Review', $this->answerOf((int) $this->tasksIn($copy)[0]->id, (int) $seeded[0]->id));
    }

    /**
     * ⚠️ THE GUARD ON THE WHOLE THING. Seeding is allowed because the board is
     * new; a board somebody else has been using must still refuse to grow a
     * vocabulary nobody defined on it.
     */
    public function test_a_board_that_already_existed_is_still_given_nothing(): void
    {
        $urgent = $this->label($this->spaceId, 'Urgent');
        $stage = $this->field($this->spaceId, 'Stage', 'text');

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        Task::findOrFail($id)->labels()->sync([$urgent]);
        $this->answer($id, $stage, 'Review');

        $this->duplicate('Copy', target: $this->otherSpace(), details: ['labels' => true, 'fields' => true]);

        $this->assertCount(0, Label::query()->where('space_id', $this->otherSpaceId)->get());
        $this->assertCount(0, FieldDefinition::query()->where('space_id', $this->otherSpaceId)->get());
    }

    /**
     * ⚠️ THE BOARD IS MADE INSIDE THE COPY'S OWN TRANSACTION. A copy that failed
     * partway would otherwise leave an empty board wearing the name the reader
     * chose, and their second attempt would either make a duplicate or be
     * refused.
     *
     * The failure is injected where the copy really can fail after the board
     * exists: seeding a field. A TaskRuleViolation there is deliberately
     * swallowed — see SectionDuplicator::seedField() — so this throws something
     * that is not one.
     */
    public function test_a_copy_that_fails_unmakes_the_board_it_had_started(): void
    {
        $stage = $this->field($this->spaceId, 'Stage', 'text');
        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        $this->answer($id, $stage, 'Review');

        $brokenFields = new class ($this->access, app(TaskLiveBroadcaster::class)) extends TaskFieldService {
            public function create(Space $space, array $attributes, int $actorId): FieldDefinition
            {
                throw new \RuntimeException('the copy failed here');
            }
        };

        $structure = new SpaceStructureCopier(
            $this->access,
            $this->spaces,
            $brokenFields,
            app(TaskSavedViewService::class),
            app(SpaceTabs::class)
        );

        $broken = new SectionDuplicator(
            $this->access,
            $this->tasks,
            app(TaskAttachmentService::class),
            app(TaskDependencyService::class),
            $this->spaces,
            $brokenFields,
            $structure
        );

        try {
            $broken->duplicateIntoNewSpace(
                Section::findOrFail($this->sectionId),
                'Fundraiser',
                'Preparation',
                true,
                ['fields' => true],
                null,
                (int) $this->owner->id
            );
            $this->fail('The copy should have failed.');
        } catch (\RuntimeException) {
            // Expected — what follows is the assertion.
        }

        $this->assertNull(Space::query()->where('name', 'Fundraiser')->first());
        $this->assertSame(0, (int) Section::query()->where('name', 'Preparation')->where('space_id', '!=', $this->spaceId)->count());
    }

    /**
     * ⚠️ THE SOURCE BOARD IS STILL CHECKED FIRST. Making the target is not a way
     * around it: a reader who cannot read a private board must not be able to
     * lift its contents onto a board they are about to own.
     */
    public function test_a_reader_who_may_not_read_the_source_cannot_copy_it_into_a_new_board(): void
    {
        $before = (int) Space::query()->count();

        $this->expectException(TaskAccessDenied::class);

        try {
            $this->duplicator->duplicateIntoNewSpace(
                Section::findOrFail($this->sectionId),
                'Fundraiser',
                'Preparation',
                true,
                [],
                null,
                (int) $this->outsider->id
            );
        } finally {
            $this->assertSame($before, (int) Space::query()->count());
        }
    }

    /**
     * ⚠️ THE HALF THAT DOES NOT CHANGE. Seeding is about vocabulary, never about
     * access: a copy that quietly made somebody a member of a board would be
     * granting a role, which is not something a copy may do.
     */
    public function test_an_assignee_who_cannot_see_the_new_board_is_still_dropped(): void
    {
        $stranger = $this->admin('stranger', ['module_tasks_view']);
        $this->access->flush();

        $id = $this->taskIn($this->sectionId, ['title' => 'Book the hall']);
        DB::table('tasks')->where('id', $id)->update(['assigned_to' => (int) $stranger->id]);

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['assignee' => true]);

        $this->assertNull($this->tasksIn($copy)[0]->assigned_to);
    }

    // ---------------------------------------------------------- the endpoint

    /**
     * ⚠️ THE BRANCH ITSELF, which no other test here can reach. Every other case
     * in this file calls the service directly, so which of its two entry points
     * the controller picks — and what it puts in `space_id` — is decided in one
     * method that nothing exercised.
     *
     * `space_id` is read off the COPY now, not off a board the controller
     * resolved, because on this path there was no board to resolve when the
     * request arrived. If it regressed to the source board's id the browser
     * would reload the current list instead of following the reader to the
     * board they just made, and every test above would stay green.
     */
    public function test_the_endpoint_makes_the_board_and_answers_with_its_id(): void
    {
        $this->taskIn($this->sectionId, ['title' => 'Book the hall']);

        $response = $this->actingAs($this->owner)
            ->postJson('/sections/' . $this->sectionId . '/duplicate', [
                'name' => 'Preparation',
                'new_space_name' => 'Fundraiser',
            ])
            ->assertStatus(200);

        $made = Space::query()->where('name', 'Fundraiser')->firstOrFail();

        $response->assertJson(['success' => true, 'space_id' => (int) $made->id]);
        $this->assertNotSame($this->spaceId, (int) $made->id);
        $this->assertSame(
            (int) $made->id,
            (int) Section::findOrFail($response->json('section_id'))->space_id
        );
    }

    /**
     * ⚠️ A NAME BEATS A PICKED BOARD. The browser sends the picker's value in
     * the same payload, so a client that leaves a stale id beside a typed name
     * has still said exactly one thing — and the controller must not copy onto
     * the id.
     */
    public function test_a_named_new_board_wins_over_a_picked_one(): void
    {
        $response = $this->actingAs($this->owner)
            ->postJson('/sections/' . $this->sectionId . '/duplicate', [
                'name' => 'Preparation',
                'new_space_name' => 'Fundraiser',
                'target_space_id' => $this->otherSpaceId,
            ])
            ->assertStatus(200);

        $made = Space::query()->where('name', 'Fundraiser')->firstOrFail();

        $this->assertSame((int) $made->id, (int) $response->json('space_id'));
        $this->assertSame(0, (int) Section::query()->where('space_id', $this->otherSpaceId)->count());
    }

    /**
     * The path that was there before, still answering with the board it was
     * given — the half of the branch the two cases above do not cover.
     */
    public function test_the_endpoint_still_copies_onto_a_picked_board(): void
    {
        $response = $this->actingAs($this->owner)
            ->postJson('/sections/' . $this->sectionId . '/duplicate', [
                'name' => 'Preparation',
                'target_space_id' => $this->otherSpaceId,
            ])
            ->assertStatus(200);

        $response->assertJson(['success' => true, 'space_id' => $this->otherSpaceId]);
    }

    /**
     * ⚠️ AN EMPTY NAME IS NOT A BOARD. It reaches the controller as "no new
     * board asked for", which falls back to the picked one — never to a board
     * called nothing. duplicateIntoNewSpace() refuses the same string outright
     * for the callers that are not this endpoint.
     */
    public function test_a_blank_new_board_name_is_not_a_request_for_one(): void
    {
        $before = (int) Space::query()->count();

        $this->actingAs($this->owner)
            ->postJson('/sections/' . $this->sectionId . '/duplicate', [
                'name' => 'Preparation',
                'new_space_name' => '   ',
                'target_space_id' => $this->otherSpaceId,
            ])
            ->assertStatus(200)
            ->assertJson(['space_id' => $this->otherSpaceId]);

        $this->assertSame($before, (int) Space::query()->count());
    }

    /**
     * ⚠️ AND THE SERVICE REFUSES IT ON ITS OWN. TaskSpaceService::create()
     * assigns the name straight through with no trim and no emptiness check, so
     * a caller that is not this endpoint could otherwise write a board called
     * "   " — a blank row in the rail and in every picker.
     */
    public function test_the_service_refuses_a_board_with_no_name(): void
    {
        $before = (int) Space::query()->count();

        $this->expectException(TaskRuleViolation::class);

        try {
            $this->duplicateIntoNew('   ', 'Preparation');
        } finally {
            $this->assertSame($before, (int) Space::query()->count());
        }
    }

    /**
     * ⚠️ THE SOURCE BOARD'S COLUMN ORDER, not the order the walk met the
     * answers. TaskFieldService::create() positions a new field last, so a board
     * reading Stage, Owner, Budget came back in whatever order the work happened
     * to be answered in — here, deliberately the reverse.
     */
    public function test_the_fields_the_copy_defines_keep_the_source_boards_order(): void
    {
        $stage = $this->field($this->spaceId, 'Stage', 'text');
        $budget = $this->field($this->spaceId, 'Budget', 'text');

        // Answered the other way round: Budget first, on the earlier task.
        $this->answer($this->taskIn($this->sectionId, ['title' => 'Book the hall']), $budget, '900');
        $this->answer($this->taskIn($this->sectionId, ['title' => 'Print it']), $stage, 'Draft');

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['fields' => true]);

        $this->assertSame(['Stage', 'Budget'], FieldDefinition::query()
            ->where('space_id', (int) $copy->space_id)
            ->orderBy('rank')
            ->orderBy('id')
            ->pluck('name')
            ->all());
    }

    /**
     * ⚠️ AND THE ORDER IS KEPT WITHOUT KEEPING THE HOLES. Only ANSWERED fields
     * are seeded, so the source's own numbers are a subset with gaps in it — and
     * gaps here are not private to the copy. TaskFieldService::create() places a
     * new field with `'position' => $count`, counting the ROWS on the board, so a
     * board holding two seeded columns at 3 and 7 puts the reader's next field
     * at 2, where it sorts FIRST — ahead of both — although the settings screen's
     * whole contract is that a new field is appended. The one after that lands
     * on 3 and collides.
     */
    public function test_a_field_added_after_the_copy_still_goes_last(): void
    {
        $stage = $this->field($this->spaceId, 'Stage', 'text');
        $budget = $this->field($this->spaceId, 'Budget', 'text');

        // Deliberately not 0 and 1: a real board has columns between these two
        // that this section never answered, and those are the holes.

        $this->answer($this->taskIn($this->sectionId, ['title' => 'Book the hall']), $budget, '900');
        $this->answer($this->taskIn($this->sectionId, ['title' => 'Print it']), $stage, 'Draft');

        $copy = $this->duplicateIntoNew('Fundraiser', 'Preparation', ['fields' => true]);
        $target = Space::findOrFail((int) $copy->space_id);

        // ⚠️ THIS ASSERTED `[0, 1]` — the positions reorder() used to renumber
        // to. A rank is not a number and there is nothing to renumber to; what
        // the copy owes is two DISTINCT ranks in the reading order, which is
        // what the assertion below then builds on.
        $ranks = FieldDefinition::query()
            ->where('space_id', (int) $target->id)
            ->orderBy(RankOrder::COLUMN)
            ->pluck(RankOrder::COLUMN)
            ->map(fn ($rank): string => (string) $rank)
            ->all();

        $this->assertCount(2, $ranks);
        $this->assertLessThan(0, RankOrder::compare($ranks[0], $ranks[1]));

        app(TaskFieldService::class)->create(
            $target,
            ['name' => 'Owner', 'type' => 'text'],
            (int) $this->owner->id
        );

        $this->assertSame(['Stage', 'Budget', 'Owner'], FieldDefinition::query()
            ->where('space_id', (int) $target->id)
            ->orderBy('rank')
            ->orderBy('id')
            ->pluck('name')
            ->all());
    }

    // --------------------------------------------------------------- helpers

    /**
     * @param string $spaceName The board to make.
     * @param string $name The copy's name.
     * @param array<string, bool> $details
     * @return Section
     */
    private function duplicateIntoNew(string $spaceName, string $name, array $details = []): Section
    {
        return $this->duplicator->duplicateIntoNewSpace(
            Section::findOrFail($this->sectionId),
            $spaceName,
            $name,
            true,
            $details,
            null,
            (int) $this->owner->id
        );
    }

    /**
     * @param string $name
     * @param Space|null $target
     * @param bool $withTasks
     * @param array<string, bool> $details
     * @param string|null $shiftTo
     * @return Section
     */
    private function duplicate(
        string $name,
        ?Space $target = null,
        bool $withTasks = true,
        array $details = [],
        ?string $shiftTo = null
    ): Section {
        return $this->duplicator->duplicate(
            Section::findOrFail($this->sectionId),
            $target ?? $this->space(),
            $name,
            $withTasks,
            $details,
            $shiftTo,
            (int) $this->owner->id
        );
    }

    /**
     * @param Section $section
     * @return array<int, Task>
     */
    private function tasksIn(Section $section): array
    {
        // ⚠️ THE MEMBERSHIP'S SECTION, on the board the section belongs to.
        // A task is filed into a section ON A BOARD and has none of its own —
        // this used to read `tasks.section_id`, which was the home board's
        // mirror of exactly this row until that column was dropped.
        return Task::inSpace((int) $section->space_id)
            ->where('space_links.section_id', $section->id)
            ->whereNull('tasks.parent_task_id')
            ->orderBy('tasks.id')
            ->get()
            ->all();
    }

    /**
     * @param Task $task
     * @return array<int, string>
     */
    private function childTitles(Task $task): array
    {
        return Task::query()
            ->where('parent_task_id', $task->id)
            ->orderBy('id')
            ->pluck('title')
            ->all();
    }

    /**
     * @param int $sectionId
     * @param array<string, mixed> $attributes
     * @return int
     */
    /**
     * @return Section
     */
    private function section(): Section
    {
        return Section::findOrFail($this->sectionId);
    }

    private function taskIn(int $sectionId, array $attributes): int
    {
        // A named offset becomes the owner's own `task_reminders` row (R3).
        $offset = $attributes['reminder_offset_minutes'] ?? null;
        unset($attributes['reminder_offset_minutes']);

        $task = $this->tasks->create(
            $this->spaceId,
            array_merge(['section_id' => $sectionId], $attributes),
            (int) $this->owner->id
        );

        if ($offset !== null) {
            app(\App\Services\TaskReminders::class)->replace($task, (int) $this->owner->id, [['offset' => $offset]]);
        }

        return (int) $task->id;
    }

    private function space(): Space
    {
        return Space::findOrFail($this->spaceId);
    }

    private function otherSpace(): Space
    {
        return Space::findOrFail($this->otherSpaceId);
    }

    /**
     * @param int|null $spaceId Null for an org-wide label — every board's.
     * @param string $name
     * @return int
     */
    private function label(?int $spaceId, string $name): int
    {
        return (int) DB::table('labels')->insertGetId([
            'space_id' => $spaceId,
            'name' => $name,
            'color' => '#888888',
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);
    }

    /**
     * @param int $spaceId
     * @param string $name
     * @param string $type
     * @param array<int, string>|null $options The choices, for a select.
     * @return int
     */
    /**
     * A column on a board, in the order it is asked for.
     *
     * ⚠️ THE RANK IS WRITTEN, AND IT HAS TO BE. `field_definitions.rank` is NOT
     * NULL with a default of the EMPTY STRING, so a fixture that leaves it out
     * gives every column the same rank — and a board whose columns all tie has
     * no order for the copy to keep. That is what
     * `test_the_fields_the_copy_defines_keep_the_source_boards_order` was
     * really failing on: it asserted the source's reading order against a
     * source that no longer had one, so the answer fell back to the order the
     * WALK met the answers in, which is the exact thing the assertion exists to
     * rule out.
     *
     * Zero-padded so the fixture's own sequence sorts as a sequence under
     * strcmp — see App\Services\Ordering\RankOrder.
     */
    private function field(int $spaceId, string $name, string $type, ?array $options = null): int
    {
        $this->fieldsMade++;

        return (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $spaceId,
            'name' => $name,
            'type' => $type,
            'options' => $options === null ? null : json_encode($options),
            \App\Services\Ordering\RankOrder::COLUMN => sprintf('%04d', $this->fieldsMade),
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);
    }

    /** How many columns this test has made, so each takes the next rank. */
    private int $fieldsMade = 0;

    private function answer(int $taskId, int $fieldId, string $value): void
    {
        DB::table('field_values')->insert([
            'task_id' => $taskId,
            'field_id' => $fieldId,
            'value' => $value,
            'updated_by' => (int) $this->owner->id,
            'updated_at' => now(),
        ]);
    }

    private function answerOf(int $taskId, int $fieldId): ?string
    {
        $value = DB::table('field_values')
            ->where('task_id', $taskId)
            ->where('field_id', $fieldId)
            ->value('value');

        return $value === null ? null : (string) $value;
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
