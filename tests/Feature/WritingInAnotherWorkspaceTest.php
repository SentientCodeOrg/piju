<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * Finishing a task that belongs to one of your OTHER workspaces.
 *
 * ⚠️ THE UNIT TEST BESIDE THIS ONE DOES NOT COVER IT. `TenantIsolationTest`
 * calls `TenantContext::actIn()` directly, which proves the helper works and
 * says nothing about whether anything calls it — delete either call in
 * `ResolvesTaskAccess` and that test stays green while the reported bug comes
 * straight back. This one goes through the route, so the seam is part of the
 * subject.
 *
 * @package Tests\Feature
 */
class WritingInAnotherWorkspaceTest extends TestCase
{
    private User $person;
    private int $here;
    private int $elsewhere;

    /**
     * Somebody in two workspaces, with work in the one they are NOT in —
     * which is what an import from three Sentient OS instances produces.
     *
     * @return int The task's id.
     */
    private function seedATaskInTheOtherWorkspace(): int
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 41, 'name' => 'In Two Orgs', 'email' => 'both@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->here = $provisioner->workspace('Here', ownerId: 41);
        $this->elsewhere = $provisioner->workspace('Elsewhere', ownerId: 41);
        $this->person = User::find(41);

        // Written through the tenant context, the way a page writes — so the
        // rows land under the policies the application actually runs under.
        TenantContext::apply([$this->elsewhere], $this->elsewhere);

        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Their board', 'visibility' => 'private',
            'owner_user_id' => 41, 'created_by' => 41,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $spaceId, 'user_id' => 41, 'role' => 'owner',
            'created_by' => 41, 'created_at' => now(),
        ]);

        $taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $spaceId, 'title' => 'Owed to the other org',
            'created_by' => 41, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $taskId, 'space_id' => $spaceId,
            'rank' => 'a0008', 'is_home' => true, 'is_listed' => true,
            'linked_at' => now(), 'linked_by' => 41,
        ]);

        return $taskId;
    }

    /**
     * ⚠️ THE PREMISE FIRST: they can SEE it. Reads span every membership, which
     * is why the whole defect was invisible — the board drew the task, the tick
     * box was there, and only the write knew it was somewhere else.
     */
    public function test_a_task_in_another_workspace_is_visible_and_can_be_finished(): void
    {
        $taskId = $this->seedATaskInTheOtherWorkspace();

        $response = $this->actingAs($this->person)
            // Acting in `here`; the task lives in `elsewhere`.
            ->withSession(['active_tenant_id' => $this->here])
            ->postJson("/items/{$taskId}/complete");

        $response->assertOk();

        TenantContext::apply([$this->here, $this->elsewhere], $this->here);

        $this->assertNotNull(
            DB::table('tasks')->where('id', $taskId)->value('completed_at'),
            'the task is finished, not refused with 42501'
        );
    }

    /**
     * ⚠️ AND ITS HISTORY GOES WITH IT. This is the half that a wider UPDATE
     * policy would have got wrong: nothing in this application passes
     * `tenant_id` on a write, so the activity and bell rows take it from the
     * column DEFAULT. If the active tenant had not moved, the task would have
     * been finished in one workspace and the record of finishing it filed
     * under another — a loud refusal traded for a silent mis-filing.
     */
    public function test_the_history_of_that_write_is_filed_in_the_tasks_own_workspace(): void
    {
        $taskId = $this->seedATaskInTheOtherWorkspace();

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->here])
            ->postJson("/items/{$taskId}/complete")
            ->assertOk();

        TenantContext::apply([$this->here, $this->elsewhere], $this->here);

        $tenants = DB::table('activity')->where('task_id', $taskId)->pluck('tenant_id')
            ->map('intval')->unique()->values()->all();

        $this->assertSame([$this->elsewhere], $tenants, 'the activity belongs to the task, not to the session');
    }

    /**
     * A refusal the caller can lift must not be remembered.
     *
     * ⚠️ THIS IS THE CONTRACT THE 42501 HANDLER DEPENDS ON. `IdempotentWrite`
     * stores every answer under 500 against the client's key, on the reasoning
     * that the same request earns the same answer. A tenancy refusal breaks
     * that reasoning — it describes which workspace is active right now, and
     * the person can change it — so the handler stamps RELEASE_HEADER and the
     * middleware drops the claim. Without it, an offline tick against another
     * workspace would be replayed as refused for ever, and because the
     * outbox drains in order it would block every write queued behind it.
     */
    public function test_a_release_marked_refusal_is_not_replayed(): void
    {
        $this->seedATaskInTheOtherWorkspace();

        $calls = 0;

        Route::post('/testing/releasable', function () use (&$calls) {
            $calls++;

            return response()->json(['success' => false, 'error' => 'not here'], 409)
                ->header(IdempotentWrite::RELEASE_HEADER, '1');
        })->middleware(['web', 'auth', 'idempotent']);

        $key = 'releasable-key-0000000001';

        for ($i = 0; $i < 2; $i++) {
            $this->actingAs($this->person)
                ->withHeaders([IdempotentWrite::HEADER => $key])
                ->postJson('/testing/releasable')
                ->assertStatus(409);
        }

        $this->assertSame(2, $calls, 'the second attempt reached the server rather than the stored answer');
    }

    /** The ordinary rule is untouched: a real decision is still remembered. */
    public function test_an_unmarked_refusal_is_still_replayed(): void
    {
        $this->seedATaskInTheOtherWorkspace();

        $calls = 0;

        Route::post('/testing/decided', function () use (&$calls) {
            $calls++;

            return response()->json(['success' => false, 'error' => 'no'], 422);
        })->middleware(['web', 'auth', 'idempotent']);

        $key = 'decided-key-000000000001';

        for ($i = 0; $i < 2; $i++) {
            $this->actingAs($this->person)
                ->withHeaders([IdempotentWrite::HEADER => $key])
                ->postJson('/testing/decided')
                ->assertStatus(422);
        }

        $this->assertSame(1, $calls, 'the second attempt was answered from the stored decision');
    }
}
