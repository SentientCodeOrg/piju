<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\FieldDefinition;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskFieldTemplates;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\Tasks\Concerns\BuildsTaskFieldSchema;
use Tests\TestCase;

/**
 * The one-click starting points, colours on a dropdown's choices, and the one
 * read in this product that crosses a board boundary.
 *
 * Three things the schema cannot express and this file is about:
 *
 *  - a template writes an ORDINARY field, through the same create() that counts
 *    MAX_PER_SPACE and refuses a duplicate name — a second write path would be
 *    the twenty-first field on a board, added by the one path that did not
 *    count;
 *  - the plain `["A","B"]` JSON is still WRITTEN wherever nothing is coloured,
 *    so a board that never opens the swatch keeps the bytes it had and every
 *    existing reader keeps working;
 *  - `template_key` is two boards SAYING they mean the same thing, and it is
 *    the only thing that lets My Tasks fold a per-board field into one column.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/FieldTemplateAndColourTest.php
 */
final class FieldTemplateAndColourTest extends TestCase
{
    use BuildsTaskFieldSchema;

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
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        ...self::FIELD_MIGRATIONS,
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

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala', 'visibility' => 'tenant'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms', 'visibility' => 'tenant'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- templates

    public function test_a_template_writes_an_ordinary_field(): void
    {
        $field = $this->statusOn($this->spaceId);

        $this->assertSame(TaskFieldTemplates::STATUS, $field->template_key);
        $this->assertSame(FieldDefinition::TYPE_SELECT, $field->type);
        $this->assertSame($this->spaceId, (int) $field->space_id);
        $this->assertNotEmpty($field->choices());

        // ⚠️ AND IT IS ORDINARY FROM THIS MOMENT ON: renamed and re-listed like
        // anything the reader typed, and the key survives both because it says
        // where the field came from, not what it is now.
        $this->fields->update($field, ['name' => 'Stage', 'options' => ['Open', 'Shut']], (int) $this->owner->id);

        $again = FieldDefinition::find($field->id);
        $this->assertSame('Stage', $again->name);
        $this->assertSame(['Open', 'Shut'], $again->choices());
        $this->assertSame(TaskFieldTemplates::STATUS, $again->template_key);
    }

    /**
     * ⚠️ ONE PER BOARD, asked BEFORE the name — a board whose Status has been
     * renamed to "Stage" would otherwise be told its name was free and then be
     * handed a second one.
     */
    public function test_a_board_may_have_one_field_from_each_template(): void
    {
        $field = $this->statusOn($this->spaceId);
        $this->fields->update($field, ['name' => 'Stage'], (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->statusOn($this->spaceId);
    }

    public function test_the_same_template_on_another_board_is_fine(): void
    {
        $here = $this->statusOn($this->spaceId);
        $there = $this->statusOn($this->otherSpaceId);

        $this->assertNotSame((int) $here->id, (int) $there->id);
        $this->assertSame(TaskFieldTemplates::STATUS, $there->template_key);
    }

    public function test_an_unknown_template_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->fields->createFromTemplate(Space::find($this->spaceId), 'nope', (int) $this->owner->id);
    }

    /**
     * ⚠️ A KEY NOBODY OFFERS CANNOT BE SET BY HAND. create() takes its
     * attributes from a validated request, and FieldDefinitionRequest does not
     * validate `template_key` — but the check is in create() as well, because
     * that is the method createFromTemplate() writes through.
     */
    public function test_a_made_up_template_key_is_dropped_rather_than_stored(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Client', 'type' => FieldDefinition::TYPE_TEXT, 'template_key' => 'invented'],
            (int) $this->owner->id
        );

        $this->assertNull($field->template_key);
        $this->assertFalse($field->isTemplated());
    }

    // --------------------------------------------------------------- colours

    /**
     * ⚠️ THE PLAIN ARRAY IS STILL WRITTEN where nothing is coloured, so every
     * board that never opens the swatch keeps byte-for-byte the JSON it had.
     */
    public function test_a_colourless_dropdown_is_stored_as_it_always_was(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_SELECT, 'options' => "Briefing\nDesign"],
            (int) $this->owner->id
        );

        $this->assertSame('["Briefing","Design"]', (string) $field->options);
        $this->assertSame(['Briefing', 'Design'], $field->choices());
        $this->assertSame([], $field->choiceColors());
    }

    public function test_a_colour_rides_with_the_choice_that_has_one(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            [
                'name' => 'Stage',
                'type' => FieldDefinition::TYPE_SELECT,
                'options' => [
                    ['label' => 'Briefing', 'color' => '#94a3b8'],
                    // No colour: the choice survives, the shortcut does not.
                    ['label' => 'Design'],
                ],
            ],
            (int) $this->owner->id
        );

        $this->assertSame(['Briefing', 'Design'], $field->choices());
        $this->assertSame(['Briefing' => '#94a3b8'], $field->choiceColors());
        $this->assertSame('#94a3b8', TaskFieldService::colorFor($field, 'Briefing'));
        $this->assertSame('', TaskFieldService::colorFor($field, 'Design'));
        $this->assertSame('', TaskFieldService::colorFor($field, null));
    }

    /**
     * ⚠️ ANYTHING THAT IS NOT A SIX-DIGIT HEX IS DROPPED, NOT REFUSED. The
     * value reaches a `style` attribute — a semicolon there opens a second
     * declaration that escaping does not stop — and losing the shortcut must
     * not lose the choice.
     */
    public function test_a_colour_that_is_not_a_hex_is_dropped_and_the_choice_kept(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            [
                'name' => 'Stage',
                'type' => FieldDefinition::TYPE_SELECT,
                'options' => [
                    ['label' => 'Briefing', 'color' => 'red;position:fixed'],
                    ['label' => 'Design', 'color' => '#fff'],
                ],
            ],
            (int) $this->owner->id
        );

        $this->assertSame(['Briefing', 'Design'], $field->choices());
        $this->assertSame([], $field->choiceColors());
        $this->assertSame('["Briefing","Design"]', (string) $field->options);
    }

    /**
     * A value is still checked against the LABELS. A colour is not part of what
     * a task may answer.
     */
    public function test_an_answer_is_still_matched_against_the_labels(): void
    {
        $field = $this->statusOn($this->spaceId);
        $task = $this->task('Poster');
        $choice = $field->choices()[0];

        $this->fields->setValue($task, (int) $field->id, $choice, (int) $this->owner->id);
        $this->assertSame($choice, $this->fields->valuesFor([(int) $task->id])[(int) $task->id][(int) $field->id]);

        $this->expectException(TaskRuleViolation::class);
        $this->fields->setValue($task, (int) $field->id, '#94a3b8', (int) $this->owner->id);
    }

    public function test_a_colour_map_names_only_the_fields_that_colour_something(): void
    {
        $status = $this->statusOn($this->spaceId);
        $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_SELECT, 'options' => "Briefing\nDesign"],
            (int) $this->owner->id
        );

        $map = TaskFieldService::colourMap($this->fields->definitionsFor($this->spaceId));

        $this->assertSame([(int) $status->id], array_keys($map));

        $answers = [(int) $status->id => $status->choices()[0]];
        $chips = TaskFieldService::colouredAnswers($map, $answers);

        $this->assertCount(1, $chips);
        $this->assertSame($status->choices()[0], $chips[0]['value']);
        $this->assertSame($status->choiceColors()[$status->choices()[0]], $chips[0]['color']);

        // An unanswered field is no chip, and neither is a colourless one.
        $this->assertSame([], TaskFieldService::colouredAnswers($map, []));
    }

    /**
     * ⚠️ TRUNCATION BEFORE THE DUPLICATE CHECK. Comparing the full strings and
     * cutting them afterwards let two choices sharing their first 60 characters
     * both through, to be STORED as the same label — a dropdown offering one
     * word twice, with the second choice's colour written over the first's.
     */
    public function test_two_choices_that_truncate_alike_are_one_choice(): void
    {
        $shared = str_repeat('a', 60);

        $field = $this->fields->create(
            Space::find($this->spaceId),
            [
                'name' => 'Stage',
                'type' => FieldDefinition::TYPE_SELECT,
                'options' => [
                    ['label' => $shared . 'FIRST', 'color' => '#94a3b8'],
                    ['label' => $shared . 'SECOND', 'color' => '#dc4a4f'],
                ],
            ],
            (int) $this->owner->id
        );

        $this->assertSame([$shared], $field->choices());
        // And the colour is the FIRST one's, not the one that would have
        // overwritten it.
        $this->assertSame([$shared => '#94a3b8'], $field->choiceColors());
    }

    /**
     * ⚠️ THE UNANSWERED BUCKET IS NOT A CHOICE, whatever a board calls its
     * choices. TaskGrouping keys it as the literal word 'none' — the same
     * keyspace collision that class documents against itself — so a coloured
     * choice spelled that way would paint the "No answer" heading in the colour
     * of an answer.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. `tasks-choice-dot` is `listGroups[].color`
     * drawn client-side; the collision this test pins is measured, not
     * guessed: BOTH buckets carry `key: "none"` on this wire (the real
     * choice AND the true unanswered sentinel), which is exactly the
     * collision `MineLane.nameKey`'s own docblock warns against — "the
     * discriminator that keeps the unanswered bucket … from being painted in
     * the colour of a real choice spelled the same way." What tells the two
     * apart is `orderLast` (the unanswered sentinel always sorts last) and
     * `color`'s PRESENCE: only the real choice carries one at all.
     */
    public function test_a_choice_called_none_does_not_colour_the_no_answer_heading(): void
    {
        $field = $this->fields->create(
            Space::find($this->spaceId),
            [
                'name' => 'Stage',
                'type' => FieldDefinition::TYPE_SELECT,
                'options' => [['label' => 'none', 'color' => '#dc4a4f']],
            ],
            (int) $this->owner->id
        );

        // One task answering "none", one answering nothing at all.
        $this->fields->setValue($this->task('Answered'), (int) $field->id, 'none', (int) $this->owner->id);
        $this->task('Unanswered');

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list&group=field.' . (int) $field->id)
            ->assertOk()
            ->inertiaProps();

        $this->assertCount(2, $props['listGroups'], 'expected exactly the real choice and the unanswered bucket.');

        $unanswered = null;
        $choice = null;

        foreach ($props['listGroups'] as $group) {
            if ($group['orderLast'] ?? false) {
                $unanswered = $group;
            } else {
                $choice = $group;
            }
        }

        $this->assertNotNull($unanswered, 'no unanswered bucket at all.');
        $this->assertNotNull($choice, 'no bucket for the real "none" choice.');

        // Both headings are on screen…
        $this->assertSame(__('app.field_no_answer'), $unanswered['name']);

        // …and exactly the real choice carries a colour: the unanswered
        // bucket must not be painted just because TaskGrouping happens to key
        // it with the identical literal word.
        $this->assertArrayNotHasKey(
            'color',
            $unanswered,
            'The "No answer" heading was coloured by a choice that happens to be spelled "none".'
        );
        $this->assertSame('#dc4a4f', $choice['color'] ?? null);
    }

    // -------------------------------------------------------- across boards

    /**
     * ⚠️ THE ONE READ IN THIS PRODUCT THAT CROSSES A BOARD BOUNDARY, and it
     * folds by TEMPLATE KEY only: two boards that pressed the same button have
     * said they mean the same thing. Two boards that both TYPED a "Stage" have
     * not, and stay apart.
     */
    public function test_answers_from_every_board_come_back_under_the_canonical_id(): void
    {
        $here = $this->statusOn($this->spaceId);
        $there = $this->statusOn($this->otherSpaceId);

        $mine = $this->task('Poster', $this->spaceId);
        $theirs = $this->task('Flyer', $this->otherSpaceId);

        // ⚠️ READ OFF THE FIELD, never spelled out: the suite runs under
        // APP_LOCALE=it, and the template's labels are translated at the moment
        // the field is created. A test asserting "To do" would be asserting the
        // locale rather than the fold.
        $first = $here->choices()[0];
        $last = $here->choices()[count($here->choices()) - 1];

        $this->fields->setValue($mine, (int) $here->id, $first, (int) $this->owner->id);
        $this->fields->setValue($theirs, (int) $there->id, $last, (int) $this->owner->id);

        // Both answers under the CANONICAL id, which is what lets one column,
        // one order and one grouping cover rows from several boards.
        $folded = $this->fields->valuesAcrossSpaces(
            [(int) $mine->id, (int) $theirs->id],
            [TaskFieldTemplates::STATUS => (int) $here->id]
        );

        $this->assertSame($first, $folded[(int) $mine->id][(int) $here->id]);
        $this->assertSame($last, $folded[(int) $theirs->id][(int) $here->id]);
    }

    public function test_a_hand_typed_field_is_never_folded(): void
    {
        $here = $this->statusOn($this->spaceId);

        $typed = $this->fields->create(
            Space::find($this->otherSpaceId),
            ['name' => 'Status', 'type' => FieldDefinition::TYPE_SELECT, 'options' => "To do\nBlocked"],
            (int) $this->owner->id
        );

        $theirs = $this->task('Flyer', $this->otherSpaceId);
        $this->fields->setValue($theirs, (int) $typed->id, 'Blocked', (int) $this->owner->id);

        $folded = $this->fields->valuesAcrossSpaces(
            [(int) $theirs->id],
            [TaskFieldTemplates::STATUS => (int) $here->id]
        );

        // Same name, same choices, and still not the same question.
        $this->assertSame([], $folded);
    }

    /**
     * ⚠️ THE READER'S OWN BOARD WINS, EVEN WHEN ITS ROW IS NOT THE LAST ONE
     * READ. `$rows`' order out of the query is unspecified — this inserts the
     * own-board answer FIRST and the other board's SECOND, so a "last row
     * wins" bug (the one this test exists to catch) would pick the wrong one.
     */
    public function test_the_readers_own_board_wins_over_another_boards_answer(): void
    {
        $here = $this->statusOn($this->spaceId);
        $there = $this->statusOn($this->otherSpaceId);

        $mine = $this->task('Poster', $this->spaceId);

        $ownAnswer = $here->choices()[0];
        $otherAnswer = $there->choices()[count($there->choices()) - 1];

        // Own board first...
        $this->fields->setValue($mine, (int) $here->id, $ownAnswer, (int) $this->owner->id);
        // ...another board's answer for the SAME task second, so it is the row
        // a naive "keep overwriting" fold would see last.
        DB::table('field_values')->insert([
            'task_id' => (int) $mine->id,
            'field_id' => (int) $there->id,
            'value' => $otherAnswer,
            'updated_at' => now(),
        ]);

        $folded = $this->fields->valuesAcrossSpaces(
            [(int) $mine->id],
            [TaskFieldTemplates::STATUS => (int) $here->id]
        );

        $this->assertSame($ownAnswer, $folded[(int) $mine->id][(int) $here->id]);
    }

    /**
     * ⚠️ WITHOUT AN OWN-BOARD ANSWER, THE LOWEST FIELD ID WINS — a stable
     * order rather than whichever row Postgres happened to read last. Rows
     * are inserted in REVERSE id order to prove it is not accidentally the
     * highest id, or the last one written, that wins.
     */
    public function test_the_lowest_field_id_wins_with_no_own_board_answer(): void
    {
        $here = $this->statusOn($this->spaceId);
        $there = $this->statusOn($this->otherSpaceId);
        $thirdSpaceId = (int) $this->spaces->create(
            ['name' => 'Extra', 'visibility' => 'tenant'],
            (int) $this->owner->id
        )->id;
        $third = $this->statusOn($thirdSpaceId);

        $this->assertTrue((int) $there->id < (int) $third->id);

        $mine = $this->task('Poster', $this->spaceId);

        $lowerAnswer = $there->choices()[0];
        $higherAnswer = $third->choices()[count($third->choices()) - 1];

        // The HIGHER field id's row written first...
        DB::table('field_values')->insert([
            'task_id' => (int) $mine->id,
            'field_id' => (int) $third->id,
            'value' => $higherAnswer,
            'updated_at' => now(),
        ]);
        // ...the lower one second — still the winner.
        DB::table('field_values')->insert([
            'task_id' => (int) $mine->id,
            'field_id' => (int) $there->id,
            'value' => $lowerAnswer,
            'updated_at' => now(),
        ]);

        $folded = $this->fields->valuesAcrossSpaces(
            [(int) $mine->id],
            [TaskFieldTemplates::STATUS => (int) $here->id]
        );

        $this->assertSame($lowerAnswer, $folded[(int) $mine->id][(int) $here->id]);
    }

    /**
     * ⚠️ THE SIBLINGS ARE WHAT THE SQL FILTER MATCHES ON, and they are scoped
     * to the spaces the caller resolved: a filter must not be able to reach
     * answers on a board the reader cannot open.
     */
    public function test_siblings_are_every_board_the_reader_can_see_and_no_others(): void
    {
        $here = $this->statusOn($this->spaceId);
        $there = $this->statusOn($this->otherSpaceId);

        $both = $this->fields->templateSiblingIds([$here], [$this->spaceId, $this->otherSpaceId]);
        sort($both[(int) $here->id]);
        $this->assertSame([(int) $here->id, (int) $there->id], $both[(int) $here->id]);

        // Out of scope: the other board's field is not reachable.
        $alone = $this->fields->templateSiblingIds([$here], [$this->spaceId]);
        $this->assertSame([(int) $here->id], $alone[(int) $here->id]);

        // A field nobody templated has no siblings to look for.
        $typed = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Client', 'type' => FieldDefinition::TYPE_TEXT],
            (int) $this->owner->id
        );
        $this->assertSame([], $this->fields->templateSiblingIds([$typed], [$this->spaceId]));
    }

    // --------------------------------------------------------- the endpoint

    public function test_the_settings_screen_adds_a_template_in_one_press(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/fields/template', ['template' => TaskFieldTemplates::STATUS])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $fields = $this->fields->definitionsFor($this->spaceId);

        $this->assertCount(1, $fields);
        $this->assertSame(TaskFieldTemplates::STATUS, $fields->first()->template_key);

        // A second press is refused rather than silently making another.
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/fields/template', ['template' => TaskFieldTemplates::STATUS])
            ->assertStatus(422);

        // And a key the catalogue does not know never reaches the service.
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/fields/template', ['template' => 'invented'])
            ->assertStatus(422);
    }

    public function test_the_settings_screen_offers_the_template_button(): void
    {
        $response = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200);

        $keys = TaskFieldTemplates::keys();

        // ⚠️ THE PAGE IS REACT NOW (work surfaces page 9) — there is no
        // `data-settings-action`/`data-template` markup to find any more.
        // Every starting point the catalogue holds is a row in `fieldTemplates`.
        $response->assertInertia(function (AssertableInertia $page) use ($keys): void {
            $page->has('fieldTemplates', count($keys));

            foreach ($keys as $i => $key) {
                $page->where('fieldTemplates.' . $i . '.key', $key);
            }

            $page->etc();
        });

        // ⚠️ KEPT ON PURPOSE — a raw-HTML assertion that stays meaningful even
        // though the page is React now. The label is still built server-side
        // with `__('app.template_' . $key)`, a CONSTRUCTED key — so a
        // template whose name was never translated does not fail, it prints
        // `app.template_effort` straight into the escaped props JSON, and
        // only a reader would notice.
        $this->assertStringNotContainsString('app.template_', $response->getContent());
    }

    // --------------------------------------------------------------- helpers

    /**
     * @param int $spaceId
     * @return FieldDefinition
     */
    private function statusOn(int $spaceId): FieldDefinition
    {
        return $this->fields->createFromTemplate(
            Space::find($spaceId),
            TaskFieldTemplates::STATUS,
            (int) $this->owner->id
        );
    }

    /**
     * @param string $title
     * @param int|null $spaceId
     * @return Task
     */
    private function task(string $title, ?int $spaceId = null): Task
    {
        return $this->tasks->create($spaceId ?? $this->spaceId, ['title' => $title], (int) $this->owner->id);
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

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
