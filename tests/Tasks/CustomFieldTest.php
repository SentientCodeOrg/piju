<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Ordering\RankOrder;
use App\Models\User;
use App\Models\Task;
use App\Models\FieldDefinition;
use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The fields a board defines for itself.
 *
 * The whole design rests on one split — DEFINITIONS belong to the space, VALUES
 * belong to the task — and on one refusal: a value that does not fit its type is
 * rejected rather than coerced. Both are things the schema cannot express, so
 * both are what this file is about:
 *
 *  - a number field given "3 apples" must not quietly store 0, because every
 *    reader downstream would believe it;
 *  - a dropdown must not hold an answer it does not offer, or the drawer draws
 *    a blank where the list still prints the stale string;
 *  - a task that leaves the board must not keep answering fields the new board
 *    has never heard of.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CustomFieldTest.php
 */
final class CustomFieldTest extends TestCase
{
    use \Tests\RefusesUnderRls;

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
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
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
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskFieldService $fields;

    private User $owner;
    private User $viewer;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->fields = app(TaskFieldService::class);

        $this->owner = $this->admin('owner');
        $this->viewer = $this->admin('viewer');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala', 'visibility' => 'tenant'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms', 'visibility' => 'tenant'], (int) $this->owner->id)->id;

        // ⚠️ THE ROLE IS THE ONLY THING THAT MAKES A VIEWER ONE. These boards
        // are visible to the whole workspace, and a board reached that way
        // confers EDITOR unless a membership row says otherwise — so without
        // this the two "needs edit rights" tests below were asking somebody who
        // may edit to be refused.
        $this->spaces->addMember(
            \App\Models\Space::find($this->spaceId),
            (int) $this->viewer->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );

        $this->access->flush();
    }

    // ------------------------------------------------------------ definitions

    public function test_a_field_belongs_to_one_board(): void
    {
        $field = $this->field('Stage', FieldDefinition::TYPE_TEXT);

        $this->assertSame($this->spaceId, (int) $field->space_id);
        $this->assertCount(1, $this->fields->definitionsFor($this->spaceId));
        // ⚠️ And to NO other. Two boards may both have a "Stage" and mean
        // different things by it; neither is wrong, and neither sees the other.
        $this->assertCount(0, $this->fields->definitionsFor($this->otherSpaceId));
    }

    public function test_two_fields_on_one_board_may_not_share_a_name(): void
    {
        $this->field('Stage', FieldDefinition::TYPE_TEXT);

        $this->expectException(TaskRuleViolation::class);

        // Case-insensitively: "Stage" and "stage" are the same column heading
        // to everybody reading the table.
        $this->field('stage', FieldDefinition::TYPE_NUMBER);
    }

    public function test_the_same_name_on_another_board_is_fine(): void
    {
        $this->field('Stage', FieldDefinition::TYPE_TEXT);

        $elsewhere = $this->fields->create(
            Space::find($this->otherSpaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->owner->id
        );

        $this->assertSame($this->otherSpaceId, (int) $elsewhere->space_id);
    }

    public function test_a_dropdown_needs_choices(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_SELECT, 'options' => "  \n \n"],
            (int) $this->owner->id
        );
    }

    public function test_choices_arrive_as_lines_and_lose_their_duplicates(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            [
                'name' => 'Stage',
                'type' => FieldDefinition::TYPE_SELECT,
                // A comma cannot be the separator: "Ready, pending review" is
                // one choice somebody would type.
                'options' => "Briefing\nDesign\n Design \n\nPrint, then post",
            ],
            (int) $this->owner->id
        );

        $this->assertSame(['Briefing', 'Design', 'Print, then post'], $field->choices());
    }

    /**
     * ⚠️ A REFUSED RE-LIST MUST NOT HAVE DELETED ANYTHING.
     *
     * pruneOrphanedChoices() hard-deletes answers, and it used to run BEFORE
     * the definition was saved — so a write that then failed destroyed the
     * values while leaving the field still offering the choices they named. An
     * irreversible loss on a request that reported failure.
     */
    public function test_a_refused_choice_list_leaves_every_answer_alone(): void
    {
        $field = $this->select('Stage', ['Briefing', 'Design']);
        $task = $this->task('Print the programme');

        $this->fields->setValue($task, (int) $field->id, 'Design', (int) $this->owner->id);

        try {
            // An empty dropdown is refused by encodeChoices(), which is the
            // last thing to run before anything would have been deleted.
            $this->fields->update($field, ['name' => 'Stage', 'options' => ''], (int) $this->owner->id);
            $this->fail('An empty choice list was accepted.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertSame('Design', $this->valueOf($task, $field));
        $this->assertSame(['Briefing', 'Design'], $field->fresh()->choices());
    }

    /**
     * And the prune itself still happens on a re-list that succeeds: a select
     * whose stored answer is not on its list renders blank in the drawer and as
     * a stale string in the list — two screens disagreeing about one row.
     */
    public function test_dropping_a_choice_drops_the_answers_naming_it(): void
    {
        $field = $this->select('Stage', ['Briefing', 'Design']);
        $kept = $this->task('Kept');
        $dropped = $this->task('Dropped');

        $this->fields->setValue($kept, (int) $field->id, 'Briefing', (int) $this->owner->id);
        $this->fields->setValue($dropped, (int) $field->id, 'Design', (int) $this->owner->id);

        $this->fields->update($field, ['name' => 'Stage', 'options' => ['Briefing']], (int) $this->owner->id);

        $this->assertSame('Briefing', $this->valueOf($kept, $field));
        $this->assertNull($this->valueOf($dropped, $field));
    }

    public function test_defining_a_field_needs_edit_rights(): void
    {
        $this->expectException(TaskAccessDenied::class);

        $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->viewer->id
        );
    }

    public function test_a_board_cannot_grow_without_end(): void
    {
        for ($i = 0; $i < TaskFieldService::MAX_PER_SPACE; $i++) {
            $this->field('Field ' . $i, FieldDefinition::TYPE_TEXT);
        }

        $this->expectException(TaskRuleViolation::class);

        $this->field('One too many', FieldDefinition::TYPE_TEXT);
    }

    // ---------------------------------------------------------------- values

    /**
     * ⚠️ The refusal the whole type system exists for. Storing 0 for "3 apples"
     * invents an answer nobody gave, and every reader downstream believes it.
     */
    public function test_a_number_field_refuses_what_is_not_a_number(): void
    {
        $field = $this->field('Budget', FieldDefinition::TYPE_NUMBER);
        $task = $this->task('Book the venue');

        $this->expectException(TaskRuleViolation::class);

        $this->fields->setValue($task, (int) $field->id, '3 apples', (int) $this->owner->id);
    }

    public function test_a_comma_decimal_is_a_number(): void
    {
        $field = $this->field('Budget', FieldDefinition::TYPE_NUMBER);
        $task = $this->task('Book the venue');

        // Half the people using this type a comma; the other half type a dot,
        // and "1,5" and "1.50" have to be one value rather than three.
        $this->fields->setValue($task, (int) $field->id, '1,50', (int) $this->owner->id);

        $this->assertSame('1.5', $this->valueOf($task, $field));
    }

    public function test_a_date_field_refuses_a_date_that_does_not_exist(): void
    {
        $field = $this->field('Signed on', FieldDefinition::TYPE_DATE);
        $task = $this->task('Contract');

        $this->expectException(TaskRuleViolation::class);

        // ⚠️ Carbon and strtotime both ROLL OVER rather than refusing, so this
        // would otherwise be stored as some day in February.
        $this->fields->setValue($task, (int) $field->id, '2026-13-45', (int) $this->owner->id);
    }

    public function test_a_dropdown_refuses_an_answer_it_does_not_offer(): void
    {
        $field = $this->select('Stage', ['Briefing', 'Design']);
        $task = $this->task('Poster');

        $this->expectException(TaskRuleViolation::class);

        $this->fields->setValue($task, (int) $field->id, 'Print', (int) $this->owner->id);
    }

    public function test_an_empty_answer_is_a_deleted_row_not_an_empty_string(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');

        $this->fields->setValue($task, (int) $field->id, 'Comune', (int) $this->owner->id);
        $this->assertSame('Comune', $this->valueOf($task, $field));

        $this->fields->setValue($task, (int) $field->id, '', (int) $this->owner->id);

        // "Not filled in" is ONE state. A row holding '' would be a second one
        // that every reader has to know means the same thing.
        $this->assertSame(0, DB::table('field_values')->where('task_id', $task->id)->count());
    }

    /**
     * ⚠️ The check that stops a field id from another board being answered
     * through a task the actor CAN edit — the one way a stale page or a crafted
     * request could write across the boundary access is decided on.
     */
    public function test_a_field_from_another_board_cannot_be_answered_here(): void
    {
        $elsewhere = $this->fields->create(
            Space::find($this->otherSpaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->owner->id
        );

        $task = $this->task('Here');

        $this->expectException(TaskRuleViolation::class);

        $this->fields->setValue($task, (int) $elsewhere->id, 'anything', (int) $this->owner->id);
    }

    public function test_answering_needs_edit_rights(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');

        $this->expectException(TaskAccessDenied::class);

        $this->fields->setValue($task, (int) $field->id, 'Comune', (int) $this->viewer->id);
    }

    // ------------------------------------------------------------- lifecycles

    /**
     * ⚠️ Values do not follow a task out of its space. The new board may have a
     * "Stage" that means something else entirely, and there is no honest way to
     * guess which field over there meant the same thing.
     */
    public function test_a_task_that_leaves_the_board_leaves_its_answers(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Proof it', 'parent_task_id' => $task->id],
            (int) $this->owner->id
        );

        $this->fields->setValue($task, (int) $field->id, 'Comune', (int) $this->owner->id);
        $this->fields->setValue($child, (int) $field->id, 'Comune', (int) $this->owner->id);

        $this->tasks->moveToSpace($task, $this->otherSpaceId, (int) $this->owner->id);

        $this->assertSame([], $this->fields->valuesFor([(int) $task->id, (int) $child->id]));
    }

    public function test_dropping_a_choice_drops_the_answers_that_named_it(): void
    {
        $field = $this->select('Stage', ['Briefing', 'Design', 'Print']);
        $kept = $this->task('Kept');
        $orphaned = $this->task('Orphaned');

        $this->fields->setValue($kept, (int) $field->id, 'Design', (int) $this->owner->id);
        $this->fields->setValue($orphaned, (int) $field->id, 'Print', (int) $this->owner->id);

        // A select whose stored answer is not on its list renders as blank in
        // the drawer and as a stale string in the list — two screens
        // disagreeing about the same row.
        $this->fields->update(
            $field,
            ['name' => 'Stage', 'options' => "Briefing\nDesign"],
            (int) $this->owner->id
        );

        $this->assertSame('Design', $this->valueOf($kept, $field));
        $this->assertNull($this->valueOf($orphaned, $field));
    }

    public function test_deleting_a_field_takes_its_answers(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');

        $this->fields->setValue($task, (int) $field->id, 'Comune', (int) $this->owner->id);
        $this->fields->delete($field, (int) $this->owner->id);

        $this->assertSame(0, DB::table('field_values')->count());
        $this->assertSame(0, DB::table('field_definitions')->count());
    }

    // ------------------------------------------------------------------ HTTP

    public function test_the_drawer_carries_the_boards_fields_and_this_tasks_answers(): void
    {
        $field = $this->select('Stage', ['Briefing', 'Design']);
        $task = $this->task('Poster');
        $this->fields->setValue($task, (int) $field->id, 'Design', (int) $this->owner->id);

        $payload = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json('task.custom_fields');

        $this->assertCount(1, $payload);
        $this->assertSame('Stage', $payload[0]['name']);
        $this->assertSame('Design', $payload[0]['value']);
        $this->assertSame(['Briefing', 'Design'], $payload[0]['choices']);
    }

    /**
     * The endpoint answers with the whole set BECAUSE the service normalises:
     * a drawer still showing what was typed would disagree with every other
     * screen.
     */
    public function test_answering_over_http_returns_the_normalised_set(): void
    {
        $field = $this->field('Budget', FieldDefinition::TYPE_NUMBER);
        $task = $this->task('Poster');

        $fields = $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/fields', [
                'field_id' => (int) $field->id,
                'value' => '1,50',
            ])
            ->assertStatus(200)
            ->json('custom_fields');

        $this->assertSame('1.5', $fields[0]['value']);
    }

    public function test_a_bad_answer_is_422_and_stores_nothing(): void
    {
        $field = $this->field('Budget', FieldDefinition::TYPE_NUMBER);
        $task = $this->task('Poster');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/fields', [
                'field_id' => (int) $field->id,
                'value' => '3 apples',
            ])
            ->assertStatus(422);

        $this->assertSame(0, DB::table('field_values')->count());
    }

    /**
     * ⚠️ An absent `value` and an explicit null have to be different things:
     * null clears the answer, so a payload that merely forgot the key must not
     * be read as that instruction.
     */
    public function test_a_payload_with_no_value_key_is_refused(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/fields', ['field_id' => (int) $field->id])
            ->assertStatus(422);
    }

    /**
     * ⚠️ CONVERTED FOR THE REACT LIST — `GET /spaces/{space}?view=list` is
     * `Inertia::render('App/Mine')` now, so its body is only the props JSON:
     * `assertStringContainsString('Client', $html)` and the same for the
     * answer were true of any response naming the field ANYWHERE, whether or
     * not the list draws a column for it. The claim this test's name makes —
     * "the list draws a column per field" — is the `columns` prop naming the
     * field ({@see \App\Services\Mine\MineScreen::columns()}, keyed by
     * {@see TaskSort::fieldKey()}), and `fieldValues` carrying the answer
     * against the task, exactly the two facts `TaskFieldService::valuesFor()`
     * says the list is for in its own docblock.
     */
    public function test_the_list_draws_a_column_per_field(): void
    {
        $field = $this->field('Client', FieldDefinition::TYPE_TEXT);
        $task = $this->task('Poster');
        $this->fields->setValue($task, (int) $field->id, 'Comune di Roma', (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertStatus(200)
            ->inertiaProps();

        $columns = array_column($props['columns'], null, 'key');
        $key = TaskSort::fieldKey((int) $field->id);

        $this->assertArrayHasKey($key, $columns, 'the list drew no column for the field at all.');
        $this->assertSame('Client', $columns[$key]['label'], "the field's column is not labelled with its own name.");
        $this->assertSame(
            'Comune di Roma',
            $props['fieldValues'][(int) $task->id][(int) $field->id] ?? null,
            "the task's answer to the field did not reach the list."
        );
    }

    // --------------------------------------------------- Phase 3 stage 2: rank

    /**
     * `task_field_definitions.position` and `.rank` say the same thing.
     *
     * Phase 3 stage 2 of
     * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md is a DUAL
     * WRITE: {@see TaskFieldService::create()} and
     * {@see TaskFieldService::reorder()} now write a fractional-index `rank`
     * beside every `position` they already wrote. The agreement is asserted
     * here rather than left to whatever screen eventually read it: while the
     * write was being staged a rank that disagreed with its position was
     * invisible, and would have surfaced at the commit that flipped the read —
     * hardest to attribute there, because that is the commit that changed what
     * everybody is looking at. Stage 4 is that commit, and
     * `TaskFieldService::definitionsFor()` orders by `rank` now.
     *
     * The claim, in one sentence: **for any board, ordering its fields by
     * `rank` gives the same sequence as ordering them by `position`.**
     * Asserted three ways in {@see assertFieldRanksAgreeWithTheDatabase()} —
     * `strcmp()` in PHP, `ORDER BY rank` in the database, and every rank in
     * the group distinct — because each catches something the others do not.
     */
    public function test_creating_fields_ranks_them_the_database_and_php_agree_on(): void
    {
        $this->field('Stage', FieldDefinition::TYPE_TEXT);
        $this->field('Owner', FieldDefinition::TYPE_TEXT);
        $this->field('Budget', FieldDefinition::TYPE_NUMBER);

        $this->assertFieldRanksAgreeWithTheDatabase($this->spaceId);
    }

    /**
     * A reorder rewrites `rank` over the whole final arrangement, the same
     * way it already rewrites `position` — see `reorder()`'s own docblock.
     */
    public function test_a_field_reorder_leaves_ranks_the_database_and_php_agree_on(): void
    {
        $stage = $this->field('Stage', FieldDefinition::TYPE_TEXT);
        $owner = $this->field('Owner', FieldDefinition::TYPE_TEXT);
        $budget = $this->field('Budget', FieldDefinition::TYPE_NUMBER);

        $this->fields->reorder(
            Space::find($this->spaceId),
            [(int) $budget->id, (int) $stage->id, (int) $owner->id],
            (int) $this->owner->id
        );

        $this->assertFieldRanksAgreeWithTheDatabase($this->spaceId);

        $this->assertSame(
            [(int) $budget->id, (int) $stage->id, (int) $owner->id],
            FieldDefinition::where('space_id', $this->spaceId)->orderBy(RankOrder::COLUMN)->pluck('id')->map('intval')->all(),
            'The reorder really did write the order it was given.'
        );
    }

    /**
     * ⚠️ A FOREIGN ID CONSUMES NO RANK SLOT — the same trap
     * `TaskSpaceService::reorderSections()`'s test file argues: if
     * `Rank::sequence()` were asked for a rank per entry in the raw request
     * instead of per entry actually kept, a foreign id would burn a slot that
     * belonged to one of this board's own fields, and every rank after it
     * would land one index off from the position it is meant to match.
     */
    public function test_a_field_reorder_ignores_a_foreign_id_without_derailing_the_ranks(): void
    {
        $stage = $this->field('Stage', FieldDefinition::TYPE_TEXT);
        $owner = $this->field('Owner', FieldDefinition::TYPE_TEXT);
        $elsewhere = $this->fields->create(
            Space::find($this->otherSpaceId),
            ['name' => 'Not this board', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->owner->id
        );

        $this->fields->reorder(
            Space::find($this->spaceId),
            [(int) $elsewhere->id, (int) $owner->id, (int) $stage->id],
            (int) $this->owner->id
        );

        $this->assertSame(
            [(int) $owner->id, (int) $stage->id],
            FieldDefinition::where('space_id', $this->spaceId)->orderBy(RankOrder::COLUMN)->pluck('id')->map('intval')->all()
        );
        $this->assertFieldRanksAgreeWithTheDatabase($this->spaceId);
    }

    /**
     * ⚠️ RANKS ARE NOT GLOBALLY UNIQUE, AND MUST NOT BE. The index behind
     * this column is `(space_id, rank)`, deliberately non-unique: two
     * different boards' first fields both take `Rank::first()`, the same
     * string, in two different `space_id` groups, and neither board's
     * ordering is affected by the other holding it too.
     */
    public function test_two_boards_may_hold_the_same_field_rank_without_interfering(): void
    {
        $here = $this->field('Stage', FieldDefinition::TYPE_TEXT);
        $there = $this->fields->create(
            Space::find($this->otherSpaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->owner->id
        );

        $this->assertSame(
            (string) FieldDefinition::find($here->id)->rank,
            (string) FieldDefinition::find($there->id)->rank
        );

        $this->assertFieldRanksAgreeWithTheDatabase($this->spaceId);
        $this->assertFieldRanksAgreeWithTheDatabase($this->otherSpaceId);
    }

    /**
     * ⚠️ THIS REPLACES TWO TESTS WHOSE SUBJECT THE SCHEMA HAS CLOSED.
     *
     * They pinned the mid-migration mixture — "every row that exists today has
     * `rank = NULL`, the backfill is a later commit" — from both ends: a board
     * with no ranks at all, and an un-ranked field sitting between two ranked
     * ones. Both arranged their state with `update(['rank' => null])`, and
     * `field_definitions.rank` is NOT NULL now, so what they asserted about is
     * a state the database refuses to hold. They did not fail because the
     * behaviour regressed; they failed because they could no longer set up.
     *
     * What is worth keeping is the constraint that closed them, asserted here
     * so that relaxing it brings the mixture — and the reasoning above — back
     * into view rather than silently allowing it again.
     */
    public function test_a_field_cannot_be_left_without_a_rank(): void
    {
        $field = $this->field('Stage', FieldDefinition::TYPE_TEXT);

        $this->assertDatabaseRefuses(
            fn (): mixed => DB::table('field_definitions')
                ->where('id', (int) $field->id)
                ->update([RankOrder::COLUMN => null])
        );

        $this->assertNotNull(
            DB::table('field_definitions')->where('id', (int) $field->id)->value(RankOrder::COLUMN)
        );
    }

    /**
     * The whole claim, on one board: rank order IS position order.
     *
     * ⚠️ THREE COMPARISONS — see OrderingRankTest::assertOneOrder()'s
     * identical reasoning for `task_space_links`: `strcmp()` because PHP's
     * own `<` reads two numeric strings as numbers and would call
     * `'9' < '10'` true where every collation calls it false; `ORDER BY rank`
     * because that is the comparison stage 3 will actually run; and
     * distinctness because a tie is the state a rank exists to remove.
     *
     * @param int $spaceId
     * @return void
     */
    private function assertFieldRanksAgreeWithTheDatabase(int $spaceId): void
    {
        $rows = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->get(['id', RankOrder::COLUMN])
            ->all();

        $this->assertNotEmpty($rows, 'The board has no fields, so nothing was asserted.');

        foreach ($rows as $row) {
            $this->assertNotNull($row->rank, 'A field was written with no rank.');
        }

        // ⚠️ `position` WAS THE THIRD PARTY HERE AND IT IS GONE, so the
        // agreement this asserts is between the two comparisons that are left —
        // which is the one that could ever have differed. PHP compares two
        // NUMERIC STRINGS numerically and Postgres compares them as text, so
        // `['11', '9']` sorts one way in the process and the other in the
        // database; that is the whole reason RankOrder::compare() exists.
        $bySortedRank = $rows;
        usort($bySortedRank, static fn ($a, $b): int => RankOrder::compare((string) $a->rank, (string) $b->rank));

        $ids = static fn (array $set): array => array_map(static fn ($row): int => (int) $row->id, $set);

        $byDatabaseRank = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->orderBy(RankOrder::COLUMN)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $this->assertSame(
            $byDatabaseRank,
            $ids($bySortedRank),
            'PHP sorted the ranks into a different order from the database.'
        );

        $this->assertFieldRanksAreDistinct($spaceId);
    }

    /**
     * @param int $spaceId
     * @return void
     */
    private function assertFieldRanksAreDistinct(int $spaceId): void
    {
        $ranks = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->whereNotNull('rank')
            ->pluck('rank')
            ->map(static fn ($rank): string => (string) $rank)
            ->all();

        // SORT_STRING, not the default: two ranks that compare equal as
        // numbers are two different ranks.
        $this->assertCount(
            count($ranks),
            array_unique($ranks, SORT_STRING),
            'Two fields on one board hold the same rank.'
        );
    }

    // --------------------------------------------------------------- display

    /**
     * ⚠️ THE READER'S DAY IS AN ARGUMENT NOW, and it is stated even by the
     * branches that discard it. `display()` used to ask `readerToday()` for
     * itself on the date branch — a second resolution of one person's day,
     * once per cell, inside a service whose callers ({@see \App\Services\MineWire},
     * the list and Gantt partials) all already held it; `readerToday()`'s own
     * docblock names that class as the cautionary tale. The day is required
     * rather than defaulted, per dev-docs/2026-09-02-pijuapp-time-zones.md.
     */
    public function test_a_stored_string_is_read_through_its_type(): void
    {
        $today = Carbon::parse('2026-09-15 09:00:00');

        $this->assertSame('', TaskFieldService::display(FieldDefinition::TYPE_TEXT, null, $today));
        $this->assertSame('', TaskFieldService::display(FieldDefinition::TYPE_CHECKBOX, null, $today));
        $this->assertSame(
            __('app.field_yes'),
            TaskFieldService::display(FieldDefinition::TYPE_CHECKBOX, '1', $today)
        );
        $this->assertSame('Comune', TaskFieldService::display(FieldDefinition::TYPE_TEXT, 'Comune', $today));
    }

    /**
     * ⚠️ AND A DATE ANSWER IS SAID ON THE DAY IT IS HANDED, not on the
     * process clock's. This is the branch that used to reach for
     * `readerToday()`; a caller a day either side of the stored answer must
     * get a different word out of it, or the argument is decoration.
     */
    public function test_a_date_answer_is_said_on_the_day_it_is_handed(): void
    {
        $this->assertSame(
            __('app.when_today'),
            TaskFieldService::display(FieldDefinition::TYPE_DATE, '2026-09-15', Carbon::parse('2026-09-15 23:30:00'))
        );

        $this->assertSame(
            __('app.when_yesterday'),
            TaskFieldService::display(FieldDefinition::TYPE_DATE, '2026-09-15', Carbon::parse('2026-09-16 00:30:00'))
        );

        $this->assertSame(
            __('app.when_tomorrow'),
            TaskFieldService::display(FieldDefinition::TYPE_DATE, '2026-09-15', Carbon::parse('2026-09-14 12:00:00'))
        );
    }

    // --------------------------------------------------------------- helpers

    private function field(string $name, string $type): FieldDefinition
    {
        return $this->fields->create(
            Space::find($this->spaceId),
            ['name' => $name, 'type' => $type],
            (int) $this->owner->id
        );
    }

    /**
     * @param string $name
     * @param string[] $choices
     * @return FieldDefinition
     */
    private function select(string $name, array $choices): FieldDefinition
    {
        return $this->fields->create(
            Space::find($this->spaceId),
            ['name' => $name, 'type' => FieldDefinition::TYPE_SELECT, 'options' => $choices],
            (int) $this->owner->id
        );
    }

    private function task(string $title): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
    }

    private function valueOf(Task $task, FieldDefinition $field): ?string
    {
        return $this->fields->valuesFor([(int) $task->id])[(int) $task->id][(int) $field->id] ?? null;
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
    /**
     * ⚠️ NO PERMISSION LIST ANY MORE. This took one and looped over it to write
     * the SAME membership row once per entry — a port artifact from Sentient
     * OS, where `module_tasks_view` and `module_tasks_edit` were separate
     * grants. Here they are not: {@see \App\Support\Directory::editorIds()}
     * returns the viewers, because reaching the product at all means you may
     * edit what you have been granted, and what you have been granted is a role
     * on a board. Passing `[]` also wrote no membership at all, which made the
     * person a member of no workspace rather than a weaker member of this
     * one.
     */
    private function admin(string $name): User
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

        return User::findOrFail($id);
    }
}
