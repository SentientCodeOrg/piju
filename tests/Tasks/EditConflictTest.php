<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Space;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * An edit that says what it was based on, over HTTP.
 *
 * Phase 4 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. A
 * request may carry a `base` map — field name to the value the client last saw
 * — and the server then refuses only the fields that have genuinely moved under
 * it, writing every other field in the same request.
 *
 * ⚠️ THE TEST THAT MATTERS MOST HERE IS THE ONE ABOUT ABSENCE. Every caller
 * written before this phase sends no `base`, and each of them must behave
 * exactly as it did — including the silent overwrite this feature exists to
 * offer an alternative to. A default that quietly became "check" would break
 * the drawer, six inline editors and every calendar drag at once.
 *
 * ⚠️ AND THE SECOND IS THE REPLAY. A write whose REPLY died comes back through
 * the offline outbox with the same body and the same now-stale base; the server
 * has already applied it, and answering that with a conflict would put a red
 * pill on the reader's own saved work every time a train went into a tunnel.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/EditConflictTest.php
 */
final class EditConflictTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private int $spaceId = 0;
    private int $adminId = 1;
    private int $otherId = 2;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        $this->seedAdmins();
        app(TaskAccessService::class)->flush();

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Ops',
            'visibility' => Space::VISIBILITY_MODULE,
            'created_by' => $this->adminId,
        ]);

        app(TaskAccessService::class)->flush();
    }

    protected function tearDown(): void
    {
        // ⚠️ AdminAuthService MEMOISES THE SIGNED-IN ADMIN in a static that
        // outlives this class, so a file that signs one in and does not clear
        // it makes a LATER class's writes come back 403 for reasons nothing in
        // that file explains.
        \App\Services\Admin\AdminAuthService::clearCache();

        parent::tearDown();
    }

    // ── the check itself ──────────────────────────────────────────────

    public function test_a_field_nobody_touched_applies_with_a_base(): void
    {
        $task = $this->task(['title' => 'Draft the report', 'priority' => 'medium']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Draft the Q3 report',
                'base' => ['title' => 'Draft the report'],
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame('Draft the Q3 report', $task->fresh()->title);
    }

    /**
     * ⚠️ THE RULE THIS WHOLE PHASE IS ABOUT: a conflict refuses ONE FIELD and
     * never the request. One stale title must not throw away the good edits
     * sent beside it.
     */
    public function test_a_moved_field_is_refused_and_the_others_still_apply(): void
    {
        $task = $this->task(['title' => 'Draft the report', 'priority' => 'medium']);

        // Somebody else renames it while this reader's laptop is shut.
        $task->title = 'Draft the annual report';
        $task->save();

        $response = $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Draft the Q3 report',
                'priority' => 'urgent',
                'due_date' => '2026-09-30',
                'base' => [
                    'title' => 'Draft the report',
                    'priority' => 'medium',
                    'due_date' => null,
                ],
            ])
            ->assertStatus(409);

        $response->assertJson([
            'success' => false,
            'conflict' => true,
            'conflicts' => [[
                'field' => 'title',
                'yours' => 'Draft the Q3 report',
                'theirs' => 'Draft the annual report',
            ]],
        ]);

        // ⚠️ AS A SET. `applied` comes out in the order the request's rules
        // name the fields, not the order the payload listed them, and pinning
        // that order here would make this test an assertion about
        // TaskRequest::rules() rather than about the conflict.
        $this->assertEqualsCanonicalizing(['priority', 'due_date'], $response->json('applied'));

        $fresh = $task->fresh();

        // The refused field kept what the other writer put there …
        $this->assertSame('Draft the annual report', $fresh->title);
        // … and the two fields nobody had touched were written.
        $this->assertSame('urgent', $fresh->priority);
        $this->assertSame('2026-09-30', $fresh->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ BOTH VALUES, PER FIELD, AND A PERSON HAS TO BE ABLE TO CHOOSE. A tray
     * that only said "the title changed" leaves the reader with a refusal and
     * nothing to act on.
     */
    public function test_the_answer_names_both_values_for_every_conflicted_field(): void
    {
        $task = $this->task(['title' => 'Draft the report', 'priority' => 'medium']);

        $task->title = 'Theirs';
        $task->priority = 'low';
        $task->save();

        $body = $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Mine',
                'priority' => 'urgent',
                'base' => ['title' => 'Draft the report', 'priority' => 'medium'],
            ])
            ->assertStatus(409)
            ->json();

        $this->assertSame([], $body['applied']);
        $this->assertEqualsCanonicalizing(
            [
                ['field' => 'title', 'yours' => 'Mine', 'theirs' => 'Theirs'],
                ['field' => 'priority', 'yours' => 'urgent', 'theirs' => 'low'],
            ],
            $body['conflicts']
        );
        // The endpoint's own answer still travels, so the panel can redraw.
        $this->assertArrayHasKey('source_url', $body);
    }

    /**
     * ⚠️ AND A WHOLLY REFUSED EDIT WRITES NOTHING AT ALL — not even the audit
     * columns. `updated_by` naming the person whose edit was thrown away is a
     * record of something that did not happen.
     */
    public function test_an_edit_refused_in_full_does_not_stamp_the_row(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $task->title = 'Theirs';
        $task->updated_by = $this->otherId;
        $task->save();

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Mine',
                'base' => ['title' => 'Draft the report'],
            ])
            ->assertStatus(409);

        $this->assertSame($this->otherId, (int) $task->fresh()->updated_by);
    }

    /**
     * ⚠️ WHAT A REPLAYED QUEUE ENTRY LOOKS LIKE. The write landed; the reply
     * died; the outbox sends the identical body again, and its base is stale
     * precisely BECAUSE the server already did the work.
     */
    public function test_a_change_already_made_applies_in_silence(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $edit = [
            'title' => 'Draft the Q3 report',
            'base' => ['title' => 'Draft the report'],
        ];

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), $edit)
            ->assertStatus(200);

        // The same request again, unchanged, as the queue would send it.
        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), $edit)
            ->assertStatus(200)
            ->assertJsonMissing(['conflict' => true]);

        $this->assertSame('Draft the Q3 report', $task->fresh()->title);
    }

    // ── null against absent ───────────────────────────────────────────

    /**
     * ⚠️ CLEARING A FIELD IS AN EDIT, NOT A MISSING BASE. `base: {due_date:
     * null}` is a claim — "I last saw no deadline" — and is checked; a base
     * with no `due_date` key makes no claim and is not.
     */
    public function test_a_null_base_is_checked_and_a_missing_one_is_not(): void
    {
        $claimed = $this->task(['title' => 'One']);
        $claimed->due_date = '2026-09-01';
        $claimed->save();

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($claimed), [
                'due_date' => '2026-09-30',
                'base' => ['due_date' => null],
            ])
            ->assertStatus(409)
            ->assertJson(['conflicts' => [[
                'field' => 'due_date',
                'yours' => '2026-09-30',
                'theirs' => '2026-09-01',
            ]]]);

        $this->assertSame('2026-09-01', $claimed->fresh()->due_date?->format('Y-m-d'));

        $silent = $this->task(['title' => 'Two']);
        $silent->due_date = '2026-09-01';
        $silent->save();

        // The same edit, with a base that says nothing about the deadline.
        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($silent), [
                'due_date' => '2026-09-30',
                'base' => ['title' => 'Two'],
            ])
            ->assertStatus(200);

        $this->assertSame('2026-09-30', $silent->fresh()->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ AND AN EXPLICIT NULL IN THE PAYLOAD IS A VALUE BEING WRITTEN. Taking a
     * deadline off a task is an ordinary edit, so it is checked like any other
     * — and refused when the column has moved under it.
     */
    public function test_clearing_a_field_can_itself_conflict(): void
    {
        $task = $this->task(['title' => 'One']);
        $task->due_date = '2026-09-15';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'due_date' => null,
                'base' => ['due_date' => '2026-09-01'],
            ])
            ->assertStatus(409)
            ->assertJson(['conflicts' => [[
                'field' => 'due_date',
                'yours' => null,
                'theirs' => '2026-09-15',
            ]]]);

        $this->assertSame('2026-09-15', $task->fresh()->due_date?->format('Y-m-d'));
    }

    // ── the default, which is no behaviour at all ─────────────────────

    /**
     * ⚠️ THE ONE THAT MUST NEVER GO RED. This is
     * `SourceUrlTest::test_the_update_answers_with_the_stored_address()` and
     * `::test_a_reader_can_take_the_link_off_a_task()` restated here on
     * purpose: an edit carrying no `base` behaves exactly as it did before this
     * phase existed, down to the body it answers with.
     */
    public function test_an_edit_with_no_base_behaves_exactly_as_before(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Fine',
                'source_url' => '  https://example.org/r  ',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'source_url' => 'https://example.org/r']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), ['source_url' => null])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'source_url' => null]);

        $this->assertSame('Fine', $task->fresh()->title);
        $this->assertNull($task->fresh()->source_url);
    }

    /**
     * ⚠️ INCLUDING THE SILENT OVERWRITE. Without a base the server has no way
     * to know an edit is stale, and must not invent one: the last writer wins,
     * exactly as it did before. This is the behaviour the `base` map offers an
     * ALTERNATIVE to, not one it replaces.
     */
    public function test_a_stale_edit_with_no_base_still_wins(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $task->title = 'Somebody else got here first';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), ['title' => 'Mine'])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame('Mine', $task->fresh()->title);
    }

    /**
     * ⚠️ A BASE NAMING A FIELD THE ENDPOINT DOES NOT WRITE IS IGNORED, never a
     * conflict. Which fields are writable is the service's fact; raising a
     * refusal about a value nothing was going to store leaves the reader with
     * something they cannot clear.
     */
    public function test_a_base_for_a_field_this_endpoint_does_not_write_is_ignored(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Mine',
                'base' => ['title' => 'Draft the report', 'label_ids' => 'anything'],
            ])
            ->assertStatus(200);

        $this->assertSame('Mine', $task->fresh()->title);
    }

    /**
     * ⚠️ A NON-SCALAR BASE IS REFUSED RATHER THAN DROPPED. A base the server
     * quietly ignored would let a client believe it was protected while the
     * check was never run — silent, and therefore the worst of the outcomes.
     */
    public function test_a_base_that_is_not_text_is_refused(): void
    {
        $task = $this->task(['title' => 'Draft the report']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'title' => 'Mine',
                'base' => ['title' => ['nested']],
            ])
            ->assertStatus(422);

        $this->assertSame('Draft the report', $task->fresh()->title);
    }

    /**
     * ⚠️ AND A TYPED SCALAR IS NOT. A JSON client encoding a struct sends a
     * number for `duration_minutes` and a boolean for `repeats_with_parent`;
     * charging it a 422 for being typed would make the whole feature unusable
     * from the native app it exists for.
     */
    public function test_a_number_in_the_base_is_coerced_rather_than_refused(): void
    {
        $task = $this->task(['title' => 'One']);
        $task->due_date = '2026-09-01';
        $task->due_time = '09:30:00';
        $task->duration_minutes = 45;
        $task->save();

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'duration_minutes' => 60,
                'base' => ['duration_minutes' => 45],
            ])
            ->assertStatus(200);

        $this->assertSame(60, $task->fresh()->duration_minutes);
    }

    // ── the schedule endpoint ─────────────────────────────────────────

    /**
     * ⚠️ THE SECOND ENDPOINT WITH A BASE CHECK, and for the reason the first
     * one has it: the drawer's schedule popover commits the day, the hour, the
     * length and the reminder on one OK, so a stale day must not take the
     * length down with it.
     */
    public function test_the_schedule_endpoint_refuses_one_field_and_writes_the_rest(): void
    {
        $task = $this->task(['title' => 'One']);
        $task->due_date = '2026-09-01';
        $task->due_time = '09:30:00';
        $task->duration_minutes = 30;
        $task->save();

        // Somebody moves the day while this reader's popover is open.
        $task->due_date = '2026-09-08';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/schedule', [
                'due_date' => '2026-09-02',
                'due_time' => '14:00',
                'duration_minutes' => 90,
                'base' => [
                    'due_date' => '2026-09-01',
                    // ⚠️ SENT AS THE DRAWER SENDS IT, `H:i`, against a column
                    // MySQL spells `09:30:00`. A comparison that did not
                    // normalise would conflict here on production and nowhere
                    // in this suite.
                    'due_time' => '09:30',
                    'duration_minutes' => 30,
                ],
            ])
            ->assertStatus(409)
            ->assertJson([
                'conflict' => true,
                'conflicts' => [[
                    'field' => 'due_date',
                    'yours' => '2026-09-02',
                    'theirs' => '2026-09-08',
                ]],
            ])
            // As a set, for the reason the update test above gives.
            ->assertJsonCount(2, 'applied');

        $fresh = $task->fresh();

        $this->assertSame('2026-09-08', $fresh->due_date?->format('Y-m-d'));
        $this->assertSame('14:00', substr((string) $fresh->due_time, 0, 5));
        $this->assertSame(90, $fresh->duration_minutes);
    }

    public function test_a_drag_that_sends_no_base_reschedules_as_it_always_did(): void
    {
        $task = $this->task(['title' => 'One']);
        $task->due_date = '2026-09-01';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/schedule', ['due_date' => '2026-09-20'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'due_date' => '2026-09-20']);

        $this->assertSame('2026-09-20', $task->fresh()->due_date?->format('Y-m-d'));
    }

    // ── a description stored untrimmed (Focus's tick) ─────────────────

    /**
     * ⚠️ MCP STORES A DESCRIPTION RAW; TrimStrings trims the base on the way in
     * and `EditBase::same()` trims both sides, so the tick still matches. The
     * reply carries the stored description, so the next tick's base matches too.
     */
    public function test_two_ticks_in_a_row_on_an_untrimmed_description_both_apply(): void
    {
        $raw = "    - [ ] a\n- [ ] b\n";
        $task = $this->task(['title' => 'One', 'description' => $raw]);

        $first = $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'description' => "    - [ ] a\n- [x] b\n",
                'base' => ['description' => $raw],
            ])
            ->assertStatus(200);

        $stored = $task->fresh()->description;
        $this->assertSame($stored, $first->json('description'));

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'description' => str_replace('- [ ] a', '- [x] a', $stored),
                'base' => ['description' => $first->json('description')],
            ])
            ->assertStatus(200)
            ->assertJson(['description' => str_replace('- [ ] a', '- [x] a', $stored)]);
    }

    /**
     * ⚠️ THE DRAWER KEEPS WHAT IT SENT, trailing space and all, as the next
     * base; the server stored it trimmed. The second edit must not 409.
     */
    public function test_a_second_title_edit_after_a_trailing_space_applies(): void
    {
        $task = $this->task(['title' => 'Start']);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), ['title' => 'A b ', 'base' => ['title' => 'Start']])
            ->assertStatus(200);
        $this->assertSame('A b', $task->fresh()->title);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), ['title' => 'A b c', 'base' => ['title' => 'A b ']])
            ->assertStatus(200);
        $this->assertSame('A b c', $task->fresh()->title);
    }

    public function test_a_stale_description_base_answers_with_theirs(): void
    {
        $task = $this->task(['title' => 'One', 'description' => "- [ ] a\n- [ ] b"]);

        $this->actingAs($this->owner())
            ->postJson($this->updateUrl($task), [
                'description' => '- [x] a',
                'base' => ['description' => '- [ ] a'],
            ])
            ->assertStatus(409)
            ->assertJsonPath('conflicts.0.theirs', "- [ ] a\n- [ ] b")
            ->assertJsonMissingPath('description');
    }

    // ── fixtures ──────────────────────────────────────────────────────

    /**
     * @param Task $task
     * @return string
     */
    private function updateUrl(Task $task): string
    {
        return '/items/' . $task->id . '/update';
    }

    /**
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function task(array $attributes): Task
    {
        $id = (int) DB::table('tasks')->insertGetId($attributes + [
            'space_id' => $this->spaceId,
            'type' => 'task',
            'priority' => 'medium',
            'created_by' => $this->adminId,
            'updated_by' => $this->adminId,
        ]);

        DB::table('space_links')->insert([
            'task_id' => $id,
            'space_id' => $this->spaceId,
        ]);

        return Task::findOrFail($id);
    }

    /**
     * The admin every write in this file is made by.
     *
     * @return \App\Models\User
     */
    private function owner(): \App\Models\User
    {
        return \App\Models\User::findOrFail($this->adminId);
    }

    /**
     * The admins the trait's schema does not know about.
     *
     * @return void
     */
    private function seedAdmins(): void
    {
        foreach ([$this->adminId => 'owner', $this->otherId => 'colleague'] as $id => $name) {
            DB::table('users')->insert([
                'id' => $id,
                'username' => $name,
                'email' => $name . '@example.test',
                'full_name' => ucfirst($name),
            ]);

            // Membership, where this used to be two module permission rows.
            // These users are built by hand rather than through
            // BuildsTaskSchema::admin() (the trait's schema does not know about
            // them — see the method name), so they do not pick up that
            // helper's tenant_users row for free.
            DB::table('tenant_users')->insert([
                'tenant_id' => self::TENANT,
                'user_id' => $id,
                'role' => 'member',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
