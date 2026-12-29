<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Space;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Ticking a box in a description from a screen that only RENDERS it.
 *
 * ⚠️ THE ENDPOINT EXISTS BECAUSE NOT EVERY SCREEN IS AN EDITOR. The drawer and
 * the task page hold a contenteditable, so a tick there serialises the whole
 * box back to Markdown and posts it — right, because the reader is in an
 * editor. Focus draws the renderer's HTML, so it posts WHICH BOX instead, and
 * the server changes one character of the stored prose.
 *
 * ⚠️ WHAT IS PINNED HERE IS MOSTLY THE REFUSALS, and the one that matters most
 * is that a refusal never writes a different line. {@see
 * \Tests\Unit\Tasks\TaskChecklistTest} pins the flip itself; this file pins the
 * gate, the response and what a stale press does.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DescriptionCheckboxTest.php
 */
final class DescriptionCheckboxTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private const LIST = "Before you start:\n\n- [ ] first\n- [x] second\n";

    private int $spaceId = 0;
    private int $adminId = 1;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        $this->seedOwner();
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
        \App\Services\Admin\AdminAuthService::clearCache();

        parent::tearDown();
    }

    public function test_ticking_a_box_changes_that_line_and_no_other(): void
    {
        $task = $this->task(self::LIST);

        $this->press($task, 0, true)->assertStatus(200)->assertJson(['success' => true, 'checked' => true]);

        $this->assertSame("Before you start:\n\n- [x] first\n- [x] second\n", $task->refresh()->description);
    }

    public function test_unticking_a_box_changes_that_line_and_no_other(): void
    {
        $task = $this->task(self::LIST);

        $this->press($task, 1, false)->assertStatus(200)->assertJson(['success' => true, 'checked' => false]);

        $this->assertSame("Before you start:\n\n- [ ] first\n- [ ] second\n", $task->refresh()->description);
    }

    /**
     * ⚠️ RE-RENDERED FROM WHAT WAS STORED, never from what was sent — the rule
     * the custom-field save states in as many words. It is what lets the page
     * redraw a description another writer has changed underneath it.
     */
    public function test_it_answers_with_the_prose_as_it_now_stands(): void
    {
        $task = $this->task(self::LIST);

        $html = $this->press($task, 0, true)->json('description_html');

        $this->assertStringContainsString('<input checked="" disabled="" type="checkbox"> first', $html);
    }

    /**
     * ⚠️ SOMEBODY ELSE GOT THERE FIRST. A press that asks for the state the box
     * is already in is a press made against a page that has gone out of date —
     * and the index it counted may no longer describe the same list.
     */
    public function test_a_box_already_in_that_state_is_refused_and_writes_nothing(): void
    {
        $task = $this->task(self::LIST);

        $this->press($task, 1, true)
            ->assertStatus(409)
            ->assertJson(['success' => false, 'stale' => true]);

        $this->assertSame(self::LIST, $task->refresh()->description);
    }

    /**
     * ⚠️ AND THE REFUSAL CARRIES THE PROSE, so the page can stop showing a list
     * that is wrong in ways nobody has told the reader about.
     */
    public function test_a_stale_press_is_answered_with_the_current_prose(): void
    {
        $task = $this->task(self::LIST);

        $html = $this->press($task, 1, true)->json('description_html');

        $this->assertStringContainsString('<input disabled="" type="checkbox"> first', $html);
    }

    public function test_an_index_past_the_end_writes_nothing(): void
    {
        $task = $this->task(self::LIST);

        $this->press($task, 7, true)->assertStatus(409);

        $this->assertSame(self::LIST, $task->refresh()->description);
    }

    public function test_a_task_with_no_description_has_no_box_to_tick(): void
    {
        $task = $this->task(null);

        $this->press($task, 0, true)->assertStatus(409);

        $this->assertNull($task->refresh()->description);
    }

    public function test_the_payload_is_validated(): void
    {
        $task = $this->task(self::LIST);

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/description/box', ['checked' => true])
            ->assertStatus(422);

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/description/box', ['index' => 0])
            ->assertStatus(422);

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/description/box', ['index' => -1, 'checked' => true])
            ->assertStatus(422);

        $this->assertSame(self::LIST, $task->refresh()->description);
    }

    /**
     * ⚠️ A TASK ON A BOARD THIS READER CANNOT SEE IS A 404, not a 403 — the
     * posture every task route in this product takes, because answering
     * otherwise confirms the task exists.
     */
    public function test_a_task_the_reader_cannot_see_is_a_404(): void
    {
        $stranger = $this->stranger();

        $private = (int) DB::table('spaces')->insertGetId([
            'name' => 'Theirs',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'created_by' => $this->adminId,
        ]);
        app(TaskAccessService::class)->flush();

        $id = (int) DB::table('tasks')->insertGetId([
            'space_id' => $private,
            'title' => 'Not yours',
            'description' => self::LIST,
            'type' => 'task',
            'priority' => 'medium',
            'created_by' => $this->adminId,
        ]);

        $this->actingAs($stranger)
            ->postJson('/items/' . $id . '/description/box', ['index' => 0, 'checked' => true])
            ->assertStatus(404);

        $this->assertSame(self::LIST, Task::findOrFail($id)->description);
    }

    /**
     * @param Task $task
     * @param int $index
     * @param bool $checked
     * @return \Illuminate\Testing\TestResponse
     */
    private function press(Task $task, int $index, bool $checked)
    {
        return $this->actingAs($this->owner())->postJson(
            '/items/' . $task->id . '/description/box',
            ['index' => $index, 'checked' => $checked]
        );
    }

    /**
     * The admins the trait's schema does not know about.
     *
     * @return void
     */
    private function seedOwner(): void
    {
        // ⚠️ THE DATABASE ASSIGNS THE ID, WHERE THIS NAMED ONE. Inserting
        // `id => 1` by hand leaves the sequence at 1 — PostgreSQL's identity
        // does NOT advance past an explicit value, where MySQL's AUTO_INCREMENT
        // does — so the next `insertGetId()` in this file asked for 1 as well
        // and collided on `users_pkey`. The id is read back instead, which is
        // what every other fixture in the suite does.
        $this->adminId = (int) DB::table('users')->insertGetId([
            'username' => 'owner',
            'email' => 'owner@example.test',
            'full_name' => 'Owner',
        ]);

        // Membership, where this used to be two module permission rows. This
        // user is built by hand rather than through BuildsTaskSchema::admin()
        // (the trait's schema does not know about it — see the method name),
        // so it does not pick up that helper's tenant_users row for free.
        DB::table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $this->adminId,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * @param string|null $description
     * @return Task
     */
    private function task(?string $description): Task
    {
        $id = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'Read the report',
            'description' => $description,
            'type' => 'task',
            'priority' => 'medium',
            'created_by' => $this->adminId,
        ]);

        return Task::findOrFail($id);
    }

    /**
     * @return \App\Models\User
     */
    private function owner(): \App\Models\User
    {
        return \App\Models\User::findOrFail($this->adminId);
    }

    /**
     * An admin with the module but no sight of a private board.
     *
     * @return \App\Models\User
     */
    private function stranger(): \App\Models\User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => 'stranger',
            'email' => 'stranger@example.test',
            'full_name' => 'Stranger',
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        return \App\Models\User::findOrFail($id);
    }
}
