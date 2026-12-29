<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use Carbon\Carbon;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

final class HomeTodayApiTest extends TestCase
{
    use BuildsTaskSchema;

    public function test_today_api_matches_the_web_timeline_and_excludes_all_day_tasks(): void
    {
        $this->buildSchema();
        $reader = $this->admin('reader');
        $access = app(TaskAccessService::class);
        $access->flush();
        $space = (new TaskSpaceService($access, new TaskNotifier($access)))->create(['name' => 'Work'], $reader->id);
        $tasks = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));
        $today = Carbon::instance(app(HostClock::class)->nowFor($reader->id))->format('Y-m-d');
        foreach (['Timed task' => '10:00', 'All-day task' => null] as $title => $time) {
            $tasks->create($space->id, ['title' => $title, 'assigned_to' => $reader->id, 'due_date' => $today, 'due_time' => $time], $reader->id);
        }
        (new TaskTimeBlockService())->create($reader->id, ['title' => 'Writing', 'block_date' => $today, 'start_time' => '09:00', 'duration_minutes' => 30]);
        $web = $this->actingAs($reader)->get('/')->inertiaProps()['cards']['today_plan'];
        $this->app['auth']->forgetGuards();
        $api = $this->getJson('/api/v1/home/today', ['Authorization' => 'Bearer '.$reader->createToken('probe')->plainTextToken])->assertOk();
        $this->assertSame($web['rows'], $api->json('rows'));
        $this->assertSame(['Writing', 'Timed task'], array_column($api->json('rows'), 'title'));
        $this->assertSame($web['cta'], $api->json('cta'));
        $this->assertSame($web['overflow'], $api->json('overflow'));
    }

    public function test_today_requires_authentication(): void
    {
        $this->getJson('/api/v1/home/today')->assertUnauthorized();
    }
}
