<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\SpaceVisits;
use App\Services\TaskAccessService;
use App\Services\TaskPreferences;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

final class SpaceVisitsTest extends TestCase
{
    use BuildsTaskSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
    }

    private function visit(User $user, int $spaceId, int $at): void
    {
        $this->app['auth']->forgetGuards();
        Route::getRoutes()->getByName('api.v1.tasks.commands')?->flushController();
        $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'visit', 'type' => 'space.visit', 'args' => ['space_id' => $spaceId, 'at' => $at]],
        ]], ['Authorization' => 'Bearer '.$user->createToken('device')->plainTextToken])
            ->assertOk()->assertJsonPath('results.0.status', 'ok');
    }

    public function test_devices_merge_visits_across_workspaces_and_the_sync_feed_returns_them(): void
    {
        $reader = $this->admin('reader');
        $spaces = app(TaskSpaceService::class);
        $first = $spaces->create(['name' => 'First'], (int) $reader->id);
        $beta = (new TenantProvisioner())->workspace('Beta', ownerId: (int) $reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, self::TENANT);
        TenantContext::apply([self::TENANT, $beta], $beta);
        $second = $spaces->create(['name' => 'Second'], (int) $reader->id);
        app(TaskAccessService::class)->flush();
        $this->visit($reader, (int) $first->id, 1000);
        $this->visit($reader, (int) $second->id, 3000);
        $this->visit($reader, (int) $first->id, 2000);
        $this->visit($reader, (int) $second->id, 1500);
        $expected = [$beta.':'.$second->id => 3000, self::TENANT.':'.$first->id => 2000];

        $cursor = null;
        for ($i = 0; $i < 10; $i++) {
            $this->app['auth']->forgetGuards();
            Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
            $answer = $this->getJson('/api/v1/tasks/sync'.($cursor ? '?cursor='.urlencode($cursor) : ''),
                ['Authorization' => 'Bearer '.$reader->createToken('other-device')->plainTextToken])->assertOk();
            if ($answer->json('space_visits') !== null) break;
            $cursor = $answer->json('cursor');
        }
        $this->assertEquals($expected, $answer->json('space_visits'));
        $this->assertSame([], app(SpaceVisits::class)->for((int) $this->admin('other')->id));
    }

    public function test_web_visits_are_personal_validate_the_account_and_hide_unavailable_spaces(): void
    {
        $reader = $this->admin('reader');
        $other = $this->admin('other');
        $space = app(TaskSpaceService::class)->create(['name' => 'Visible'], (int) $reader->id);
        $private = app(TaskSpaceService::class)->create(['name' => 'Private'], (int) $other->id);
        app(TaskAccessService::class)->flush();
        $this->actingAs($reader);
        $this->postJson(space_path($space).'/visit', ['at' => 1000, 'account_id' => $reader->id])->assertOk();
        $this->postJson(space_path($space).'/visit', ['at' => -1, 'account_id' => $reader->id])->assertUnprocessable();
        $this->postJson(space_path($space).'/visit', ['at' => 2000, 'account_id' => $other->id])->assertStatus(409);
        $this->postJson(space_path($private).'/visit', ['at' => 2000, 'account_id' => $reader->id])->assertNotFound();
        $this->getJson('/spaces/visits')->assertOk()->assertJsonPath('visits.'.self::TENANT.':'.$space->id, 1000);
        DB::table('spaces')->where('id', $space->id)->update(['archived_at' => now()]);
        app(TaskAccessService::class)->flush();
        $this->getJson('/spaces/visits')->assertOk()->assertJsonCount(0, 'visits');
    }

    public function test_history_is_bounded_and_future_clock_values_are_capped(): void
    {
        $reader = $this->admin('reader');
        $space = app(TaskSpaceService::class)->create(['name' => 'Latest'], (int) $reader->id);
        $old = [];
        for ($i = 1; $i <= 25; $i++) $old['1:'.(10000 + $i)] = $i;
        app(TaskPreferences::class)->put((int) $reader->id, SpaceVisits::KEY, $old);
        app(SpaceVisits::class)->remember((int) $reader->id, $space->refresh(), (int) now()->addYear()->getTimestampMs());
        $stored = app(TaskPreferences::class)->get((int) $reader->id, SpaceVisits::KEY);
        $this->assertCount(20, $stored);
        $this->assertLessThanOrEqual(now()->getTimestampMs(), $stored[self::TENANT.':'.$space->id]);
    }

    public function test_web_and_device_removals_are_personal_and_preserve_newer_visits(): void
    {
        $reader = $this->admin('reader');
        $space = app(TaskSpaceService::class)->create(['name' => 'Visited'], (int) $reader->id);
        $key = self::TENANT.':'.$space->id;
        $this->actingAs($reader);
        $this->postJson(space_path($space).'/visit', ['at' => 2000, 'account_id' => $reader->id])->assertOk();
        $this->postJson('/spaces/visits/forget', ['visits' => [$key => 1000], 'account_id' => $reader->id])->assertOk();
        $this->getJson('/spaces/visits')->assertJsonPath('visits.'.$key, 2000);
        $this->postJson('/spaces/visits/forget', ['visits' => [$key => 2000], 'account_id' => $reader->id + 1])->assertStatus(409);
        $this->postJson('/spaces/visits/forget', ['visits' => [$key => 2000], 'account_id' => $reader->id])->assertOk();
        $this->getJson('/spaces/visits')->assertJsonCount(0, 'visits');
        $this->postJson(space_path($space).'/visit', ['at' => 3000, 'account_id' => $reader->id])->assertOk();
        $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'forget', 'type' => 'space.visits.forget', 'args' => ['visits' => [$key => 3000]]],
        ]])->assertOk()->assertJsonPath('results.0.status', 'ok');
        $this->getJson('/spaces/visits')->assertJsonCount(0, 'visits');
        $this->assertDatabaseHas('spaces', ['id' => $space->id, 'name' => 'Visited']);
    }
}
