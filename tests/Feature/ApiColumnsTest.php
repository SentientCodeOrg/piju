<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\ColumnPreference;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET|PATCH /api/v1/preferences/columns` — the same `column_preferences` row
 * `PreferenceController::columns()` writes on the web.
 *
 * ⚠️ THE TEST THAT MATTERS IS THAT IT IS THE SAME ROW. Hiding "priority" here
 * has to hide it on the web's own board and My tasks lists, and the other way
 * round — see App\Http\Controllers\Api\ColumnsController's own docblock.
 */
final class ApiColumnsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function show(int $spaceId): TestResponse
    {
        return $this->getJson('/api/v1/preferences/columns?space_id=' . $spaceId, $this->headers());
    }

    /**
     * @param array<int, array{key: string, hidden: bool}> $columns
     */
    private function edit(int $spaceId, array $columns): TestResponse
    {
        return $this->patchJson('/api/v1/preferences/columns', [
            'space_id' => $spaceId,
            'columns' => $columns,
        ], $this->headers());
    }

    // ------------------------------------------------------------- the board

    public function test_a_reader_who_never_arranged_the_board_gets_its_default_order(): void
    {
        $columns = $this->show($this->spaceId)->assertOk()->json('columns');

        // ⚠️ SpaceController's own list, collaborators included — one
        // builder, ColumnPreference::forBoard(), draws both.
        $this->assertSame(
            ['label', 'assignee', 'collaborators', 'due', 'priority'],
            array_column($columns, 'key')
        );
    }

    public function test_the_collaborators_column_round_trips_on_a_board(): void
    {
        $this->edit($this->spaceId, [
            ['key' => 'label', 'hidden' => false],
            ['key' => 'collaborators', 'hidden' => false],
            ['key' => 'assignee', 'hidden' => true],
            ['key' => 'due', 'hidden' => false],
            ['key' => 'priority', 'hidden' => false],
        ])->assertOk();

        $columns = collect($this->show($this->spaceId)->assertOk()->json('columns'));

        $this->assertSame(['label', 'collaborators', 'assignee', 'due', 'priority'], $columns->pluck('key')->all());
        $this->assertFalse($columns->firstWhere('key', 'collaborators')['hidden']);
    }

    /**
     * ⚠️ THE ADMIN-WIDE ROW SITS IN WHICHEVER WORKSPACE FIRST WROTE IT. An
     * update from another active workspace was refused by RLS (42501),
     * swallowed, and answered 200 with nothing changed.
     */
    public function test_a_write_reaches_the_default_row_held_under_another_workspace(): void
    {
        $second = $this->secondWorkspace('Second', $this->owner);
        TenantContext::actIn($second);
        app(ColumnPreference::class)->remember((int) $this->owner->id, 0, ['-priority']);
        TenantContext::actIn(self::TENANT);

        $this->edit($this->spaceId, [
            ['key' => 'label', 'hidden' => true],
            ['key' => 'priority', 'hidden' => false],
        ])->assertOk();

        $row = DB::table('column_preferences')
            ->where('user_id', (int) $this->owner->id)
            ->where('space_id', 0)
            ->first();

        $this->assertSame($second, (int) $row->tenant_id);
        $this->assertSame('-label,priority', $row->columns);
    }

    public function test_a_write_the_database_refuses_is_a_409_with_a_body(): void
    {
        $stranger = $this->admin('stranger');
        $theirs = $this->secondWorkspace('Theirs', $stranger);

        // A row naming the owner in a workspace the owner is not in — it
        // cannot be seen, updated or inserted over.
        TenantContext::actIn($theirs);
        DB::table('column_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'space_id' => 0,
            'columns' => '-due',
            'updated_at' => now(),
        ]);
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        $this->edit($this->spaceId, [['key' => 'priority', 'hidden' => true]])
            ->assertStatus(409)
            ->assertJsonPath('space_id', $this->spaceId)
            ->assertJsonStructure(['message', 'space_id', 'columns']);
    }

    public function test_hiding_priority_on_the_board_round_trips(): void
    {
        $this->edit($this->spaceId, [
            ['key' => 'label', 'hidden' => false],
            ['key' => 'assignee', 'hidden' => false],
            ['key' => 'due', 'hidden' => false],
            ['key' => 'priority', 'hidden' => true],
        ])->assertOk()->assertJsonPath('space_id', $this->spaceId);

        $columns = $this->show($this->spaceId)->assertOk()->json('columns');

        $priority = collect($columns)->firstWhere('key', 'priority');

        $this->assertTrue($priority['hidden']);

        // ⚠️ THE ROW THE WEB'S OWN SERVICE READS, not a second store.
        $held = app(ColumnPreference::class)->resolve(
            (int) $this->owner->id,
            $this->spaceId,
            ['label', 'assignee', 'due', 'priority']
        );

        $this->assertTrue(collect($held)->firstWhere('key', 'priority')['hidden']);
    }

    /**
     * ⚠️ 404, NOT 403 — the same rule the API's other id-bearing writes follow
     * (see `App\Http\Controllers\Api\ColumnsController`'s own docblock): a
     * board a phone cannot see must not be distinguishable from one that does
     * not exist.
     */
    public function test_a_board_the_reader_cannot_see_is_refused(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $this->show($theirs)->assertNotFound();
        $this->edit($theirs, [['key' => 'priority', 'hidden' => true]])->assertNotFound();
    }

    // ---------------------------------------------------------- my tasks (0)

    public function test_space_id_zero_is_my_tasks_and_round_trips_too(): void
    {
        $this->edit(0, [
            ['key' => 'due', 'hidden' => false],
            ['key' => 'assignee', 'hidden' => true],
            ['key' => 'label', 'hidden' => false],
            ['key' => 'priority', 'hidden' => true],
            ['key' => 'space', 'hidden' => false],
        ])->assertOk()->assertJsonPath('space_id', 0);

        $columns = $this->show(0)->assertOk()->json('columns');

        $this->assertTrue(collect($columns)->firstWhere('key', 'priority')['hidden']);
    }

    /**
     * ⚠️ 0 IS MY TASKS, WHICH THE WEB KEYS ON THE PERSONAL BOARD — never the
     * admin-wide row alone, or the web's My tasks never reads the phone.
     */
    public function test_a_phone_my_tasks_write_is_the_row_the_web_my_tasks_reads(): void
    {
        $ownerId = (int) $this->owner->id;

        $this->edit(0, [
            ['key' => 'due', 'hidden' => false],
            ['key' => 'priority', 'hidden' => true],
        ])->assertOk()->assertJsonPath('space_id', 0);

        $personalId = (int) $this->spaces->personalFor($ownerId)->id;

        $this->assertTrue(
            DB::table('column_preferences')->where('user_id', $ownerId)->where('space_id', $personalId)->exists()
        );

        // MyTasksController's own resolution.
        $web = collect(app(ColumnPreference::class)->forMine($ownerId, $personalId, false, false, []));
        $this->assertTrue($web->firstWhere('key', 'priority')['hidden']);

        // And back: the web's POST, keyed on the personal board as
        // useMineColumns sends it.
        $this->actingAs($this->owner)
            ->postJson('/preferences/columns', ['space_id' => $personalId, 'columns' => ['due', 'priority', '-label']])
            ->assertOk();
        $this->app['auth']->forgetGuards();

        $phone = collect($this->show(0)->assertOk()->json('columns'));
        $this->assertFalse($phone->firstWhere('key', 'priority')['hidden']);
        $this->assertTrue($phone->firstWhere('key', 'label')['hidden']);
    }

    public function test_space_id_defaults_to_my_tasks_when_omitted(): void
    {
        $this->getJson('/api/v1/preferences/columns', $this->headers())
            ->assertOk()
            ->assertJsonPath('space_id', 0);
    }

    // -------------------------------------------------------------- guards

    public function test_a_read_only_token_may_see_columns_and_not_change_them(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $this->getJson('/api/v1/preferences/columns?space_id=' . $this->spaceId, $headers)->assertOk();
        $this->patchJson('/api/v1/preferences/columns', [
            'space_id' => $this->spaceId,
            'columns' => [['key' => 'priority', 'hidden' => true]],
        ], $headers)->assertForbidden();
    }

    public function test_an_unauthenticated_caller_is_refused_both_ways(): void
    {
        $this->getJson('/api/v1/preferences/columns')->assertUnauthorized();
        $this->patchJson('/api/v1/preferences/columns', ['columns' => [['key' => 'priority', 'hidden' => true]]])
            ->assertUnauthorized();
    }

    public function test_a_columns_payload_with_no_shape_is_refused(): void
    {
        $this->patchJson('/api/v1/preferences/columns', [
            'space_id' => $this->spaceId,
            'columns' => [['key' => 'priority', 'hidden' => 'not-a-bool']],
        ], $this->headers())->assertStatus(422);

        $this->patchJson('/api/v1/preferences/columns', [
            'space_id' => $this->spaceId,
        ], $this->headers())->assertStatus(422);
    }
}
