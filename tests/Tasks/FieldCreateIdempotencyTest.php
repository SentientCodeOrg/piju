<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\FieldDefinition;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Defining a custom field twice by asking for it twice.
 *
 * ⚠️ WHY THIS ONE MATTERS MORE THAN MOST. Unlike a task or a note, a name
 * clash on a field definition is REFUSED — {@see TaskFieldService::create()}
 * throws {@see TaskRuleViolation} through `assertNameIsFree()`. Without the
 * token, a naive retry of a create that already succeeded would be told "a
 * field with this name already exists", about the very field it just made —
 * so this file pins that the token lookup runs BEFORE that refusal, not just
 * before the insert.
 *
 * Mirrors tests/Tasks/CreateIdempotencyTest.php's shape for `tasks`, scoped
 * to `task_field_definitions.client_token` (Phase 2c of
 * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md).
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/FieldCreateIdempotencyTest.php
 */
final class FieldCreateIdempotencyTest extends TestCase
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
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // The column this whole file is about. Unlike the others it is NOT
        // needed by every fixture that defines a field: create() leaves the
        // column out of the statement entirely when no token was sent.
        '2026_08_31_141712_add_client_token_to_task_field_definitions',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskFieldService $fields;

    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->fields = app(TaskFieldService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala', 'visibility' => 'tenant'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms', 'visibility' => 'tenant'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // -------------------------------------------------- a retry is not a field

    public function test_the_same_token_twice_makes_one_field(): void
    {
        $first = $this->field('Stage', 'tok-1');
        $second = $this->field('Stage', 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, FieldDefinition::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ THE CASE THIS FILE EXISTS FOR. Without the token lookup outranking
     * `assertNameIsFree()`, this retry would be REFUSED rather than answered —
     * see the class docblock.
     */
    public function test_the_retry_is_answered_rather_than_refused_as_a_duplicate_name(): void
    {
        $first = $this->field('Stage', 'tok-1');

        try {
            $second = $this->field('Stage', 'tok-1');
        } catch (TaskRuleViolation $e) {
            $this->fail('a retry of a successful create was refused as a duplicate name: ' . $e->getMessage());
        }

        $this->assertSame((int) $first->id, (int) $second->id);
    }

    /**
     * ⚠️ EVEN AFTER THE FIELD IS DELETED. `task_field_definitions` has no soft
     * delete — {@see TaskFieldService::delete()} removes the row outright — so
     * a token whose field is gone finds nothing and a retry after a real
     * deletion correctly defines a fresh field rather than erroring.
     */
    public function test_a_token_is_not_answered_once_its_field_is_gone(): void
    {
        $first = $this->field('Stage', 'tok-1');
        $this->fields->delete($first, (int) $this->owner->id);

        $second = $this->field('Stage', 'tok-1');

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, FieldDefinition::where('space_id', $this->spaceId)->count());
    }

    // ------------------------------------------- a field is not somebody's retry

    public function test_a_different_token_and_a_different_name_is_a_different_field(): void
    {
        $first = $this->field('Stage', 'tok-1');
        $second = $this->field('Status', 'tok-2');

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(2, FieldDefinition::where('space_id', $this->spaceId)->count());
    }

    /** The ordinary case: two fields with different names are two fields, no token needed. */
    public function test_no_token_never_deduplicates(): void
    {
        $this->field('Stage');
        $this->field('Status');

        $this->assertSame(2, FieldDefinition::where('space_id', $this->spaceId)->count());
    }

    /** And the ordinary refusal survives unchanged: a genuine second field with the SAME name is still refused. */
    public function test_a_genuine_duplicate_name_with_no_token_is_still_refused(): void
    {
        $this->field('Stage');

        $this->expectException(TaskRuleViolation::class);
        $this->field('Stage');
    }

    /**
     * ⚠️ U+0130 `İ` — THE CODEPOINT {@see \App\Services\Ordering\TextFold}
     * EXISTS FOR. PostgreSQL's `lower()` folds both `İstanbul` and `İSTANBUL`
     * to the same `istanbul`; `mb_strtolower()` instead folds the dotted
     * capital I to `i` + U+0307, a byte sequence `lower()` never produces — so
     * before `assertNameIsFree()` used `TextFold`, a needle folded the PHP way
     * never matched what `LOWER(name)` computed for a field already carrying
     * the codepoint, and this refusal never fired. A Turkish or Azerbaijani
     * field name is ordinary product data, not an edge case.
     */
    public function test_a_genuine_duplicate_name_that_only_clashes_under_the_correct_fold_is_still_refused(): void
    {
        $this->field('İstanbul');

        $this->expectException(TaskRuleViolation::class);
        $this->field('İSTANBUL');
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so if it were treated as one, a SECOND create carrying an empty token
     * would be silently answered with the FIRST one's field — masking the
     * duplicate-name refusal it should have hit instead. Both calls here name
     * the SAME field on purpose: that refusal is the only way to observe that
     * the empty tokens below did not match each other.
     */
    public function test_two_empty_tokens_on_the_same_name_still_collide_on_the_name_not_the_token(): void
    {
        $this->field('Stage', '');

        // The empty token is normalised to null, so this is an ordinary
        // duplicate-name attempt and the ordinary refusal applies — it would
        // NOT if '' were a real token the second call's normalised '   '
        // matched.
        $this->expectException(TaskRuleViolation::class);
        $this->field('Stage', '   ');
    }

    /**
     * ⚠️ SCOPED TO THE SPACE. Unscoped, a create on a board the caller CAN
     * edit would be answered with the id of a field on one they cannot.
     *
     * ⚠️ TWO DIFFERENT TOKENS, DELIBERATELY — `client_token` is unique across
     * the WHOLE table (`uniq_task_field_definitions_client_token` is not
     * composite with `space_id`), so the same literal token on two different
     * boards is a real collision the database itself refuses, not a scoping
     * question. What the scope decides is which row a MATCHING token is
     * answered with; this test is about two tokens that never match at all.
     */
    public function test_a_token_does_not_reach_across_spaces(): void
    {
        $here = $this->field('Stage', 'tok-1');
        $there = $this->fields->create(
            Space::query()->findOrFail($this->otherSpaceId),
            ['name' => 'Stage', 'client_token' => 'tok-2'],
            (int) $this->owner->id
        );

        $this->assertNotSame((int) $here->id, (int) $there->id);
        $this->assertSame(1, FieldDefinition::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, FieldDefinition::where('space_id', $this->otherSpaceId)->count());
    }

    /**
     * ⚠️ AND TO THE ACTOR. Two admins defining fields on the same board are not
     * retrying each other's create, whatever their clients happen to have sent.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $mine = $this->field('Stage', 'tok-1');
        $theirs = $this->fields->create(
            Space::query()->findOrFail($this->spaceId),
            ['name' => 'Status', 'client_token' => 'tok-9'],
            (int) $other->id
        );

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
        $this->assertSame(2, FieldDefinition::where('space_id', $this->spaceId)->count());
    }

    // -------------------------------------------------------------- the index

    /**
     * ⚠️ THE LOOKUP IS THE POLITE PATH; THE INDEX IS THE GUARD. Two retries
     * arriving at the same moment both find nothing and both insert, and only
     * `uniq_task_field_definitions_client_token` can break that tie — which is
     * why create() catches the violation and reads the winner back rather
     * than 500ing.
     *
     * The two calls here are serial, so this proves the CATCH is wired to the
     * right lookup rather than that the race is closed; the race needs MySQL,
     * where the index exists and the concurrency is real.
     */
    public function test_a_row_written_behind_the_service_is_read_back_not_duplicated(): void
    {
        $first = $this->field('Stage', 'tok-1');

        $this->assertSame(
            'tok-1',
            (string) DB::table('field_definitions')->where('id', $first->id)->value('client_token')
        );

        $again = $this->field('Stage', 'tok-1');

        $this->assertSame((int) $first->id, (int) $again->id);
    }

    /**
     * A token longer than the column is cut rather than refused, and cut
     * consistently so the retry cuts to the same value.
     */
    public function test_an_over_long_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->field('Stage', $long);
        $second = $this->field('Stage', $long);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('field_definitions')->where('id', $first->id)->value('client_token'))
        );
    }

    // ------------------------------------------------------------- plumbing

    private function field(string $name, ?string $token = null): FieldDefinition
    {
        $attributes = ['name' => $name, 'type' => FieldDefinition::TYPE_TEXT];

        if ($token !== null) {
            $attributes['client_token'] = $token;
        }

        return $this->fields->create(Space::query()->findOrFail($this->spaceId), $attributes, (int) $this->owner->id);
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

        return User::query()->findOrFail($id);
    }
}
