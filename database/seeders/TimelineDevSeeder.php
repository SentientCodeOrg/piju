<?php

/**
 * Timeline Dev Seeder
 *
 * The shapes `?view=timeline` draws, none of which {@see DevSeeder} produces.
 *
 * ⚠️ WHY THIS EXISTS AT ALL. DevSeeder's six tasks carry no `start_date`, no
 * `due_date`, no `parent_task_id` and no row in `dependencies`, so every one of
 * them fails `timeline.blade.php`'s own `$barOf()` and lands in the undated
 * strip below the chart. The grid then draws its ruler, its today marker and
 * NOTHING ELSE — no bars, no summary brackets, no arrows, and a critical-path
 * toggle with nothing to light. That is a fixture reading exactly like a code
 * defect, and this page has already lost a round to the same trap once: stage 3
 * nearly filed "section colour is missing" as a port defect when the truth was
 * that no section on the dev board had one. The answer that time was a warning
 * in a handoff. This is the other answer.
 *
 * ⚠️ IT DOES NOT TOUCH DevSeeder, deliberately. Several sessions share this
 * checkout and a dev database; widening DevSeeder would change what everybody
 * else's board looks like for a surface only the timeline reads. Run it after
 * DevSeeder, against the workspace DevSeeder already made.
 *
 * ⚠️ LOCAL ONLY, and it refuses rather than trusts — the same rule and the same
 * reason as DevSeeder beside it.
 *
 * ⚠️ IT WRITES THROUGH THE TENANT CONTEXT, not around it, so the rows land
 * under the policies the application actually runs under. A seeder that used
 * `pgsql_provisioning` throughout would happily write data no page can read,
 * and the first symptom would be an empty chart — which is the very thing this
 * file exists to stop somebody debugging.
 *
 * ⚠️ RE-RUNNABLE. Every task is looked up by title within the space first, so a
 * second run adds nothing and repairs nothing; to start over, delete the tasks
 * it names, or re-migrate and seed both.
 *
 * Usage:
 *   php artisan db:seed --class=Database\\Seeders\\DevSeeder
 *   php artisan db:seed --class=Database\\Seeders\\TimelineDevSeeder
 *
 * @package Database\Seeders
 */

namespace Database\Seeders;

use App\Models\Task;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class TimelineDevSeeder extends Seeder
{
    /** The workspace {@see DevSeeder} makes, found by its admin rather than by id. */
    private const EMAIL = 'dev@piju.test';

    /**
     * ⚠️ EVERY TITLE IS A MARKER, not decoration. Each one names the shape it
     * exists to draw, so a reader looking at the chart can tell at a glance
     * which feature they are looking at and which they are missing.
     *
     * @return void
     */
    public function run(): void
    {
        if (!app()->environment('local')) {
            throw new RuntimeException(
                'TimelineDevSeeder seeds a known fixture and only runs with APP_ENV=local. Current: '
                . app()->environment()
            );
        }

        $user = DB::connection('pgsql_provisioning')
            ->table('users')
            ->where('email', self::EMAIL)
            ->first(['id']);

        if ($user === null) {
            throw new RuntimeException('TimelineDevSeeder needs DevSeeder first — no ' . self::EMAIL . ' found.');
        }

        $userId = (int) $user->id;

        $tenantId = (int) DB::connection('pgsql_provisioning')
            ->table('tenant_users')
            ->where('user_id', $userId)
            ->orderBy('tenant_id')
            ->value('tenant_id');

        if ($tenantId === 0) {
            throw new RuntimeException('TimelineDevSeeder: ' . self::EMAIL . ' belongs to no workspace.');
        }

        TenantContext::apply([$tenantId], $tenantId);

        $space = DB::table('spaces')->orderBy('id')->first(['id']);

        if ($space === null) {
            throw new RuntimeException('TimelineDevSeeder: the workspace has no space to seed into.');
        }

        $spaceId = (int) $space->id;
        $sectionId = (int) DB::table('sections')->where('space_id', $spaceId)->orderBy('id')->value('id');

        if (DB::table('tasks')->where('space_id', $spaceId)->where('title', 'Timeline: plain bar')->exists()) {
            $this->command?->info('TimelineDevSeeder: already seeded. Nothing to do.');

            return;
        }

        $today = Carbon::today();
        $made = $this->bars($spaceId, $sectionId, $userId, $today);
        $links = $this->links($tenantId, $userId, $made);

        $this->command?->info(sprintf(
            'TimelineDevSeeder: tenant %d, space %d, %d tasks, %d dependencies. Open /mine?view=timeline.',
            $tenantId,
            $spaceId,
            count($made),
            $links
        ));
    }

    /**
     * One task per shape the chart can draw.
     *
     * @param int $spaceId
     * @param int $sectionId
     * @param int $userId
     * @param Carbon $today
     * @return array<string, int> Title key => task id.
     */
    private function bars(int $spaceId, int $sectionId, int $userId, Carbon $today): array
    {
        $day = static fn (int $offset): string => $today->copy()->addDays($offset)->toDateString();

        // ⚠️ `parent` IS A KEY INTO THIS SAME ARRAY, resolved as the loop goes,
        // so a child may only name a row declared above it.
        $rows = [
            // The ordinary case, and the baseline everything else is read against.
            'plain' => ['Timeline: plain bar', 'task', $day(1), $day(6), 'medium', null],

            // ⚠️ THE ONE-DATE BAR, which is the case that has already bitten.
            // `TimelineWindow::bar()` draws a task with only one date as a
            // one-day bar, and `gantt-drag.js:170` records that requiring both
            // "made most of a board undraggable for a reason nothing on screen
            // explained". A chart without one of these cannot show that bug.
            'dueOnly' => ['Timeline: due date only, no start', 'task', null, $day(9), 'high', null],
            'startOnly' => ['Timeline: start date only, no due', 'task', $day(3), null, 'low', null],

            // A diamond rather than a bar — Task::isMilestone().
            'milestone' => ['Timeline: milestone', Task::TYPE_MILESTONE, null, $day(12), 'urgent', null],

            // ⚠️ THE HOLLOW SUMMARY BRACKET — a parent with NO dates of its own
            // whose children have them. `timeline.blade.php` draws the bracket
            // from `$datesOfChildren`, so the parent must stay undated here or
            // the shape never appears.
            'summary' => ['Timeline: summary parent, no dates of its own', 'task', null, null, 'medium', null],
            'summaryChildA' => ['Timeline: summary child, early', 'task', $day(2), $day(4), 'medium', 'summary'],
            'summaryChildB' => ['Timeline: summary child, late', 'task', $day(7), $day(11), 'medium', 'summary'],

            // ⚠️ TWO LEVELS, because the "N deeper" badge counts a child's OWN
            // children — one level draws an indented row and no badge at all.
            'parent' => ['Timeline: dated parent', 'task', $day(0), $day(8), 'high', null],
            'child' => ['Timeline: its child', 'task', $day(1), $day(5), 'medium', 'parent'],
            'grandchild' => ['Timeline: its grandchild', 'task', $day(2), $day(4), 'low', 'child'],

            // The two ends of a dependency that is NOT violated.
            'blocker' => ['Timeline: blocker, finishes first', 'task', $day(1), $day(3), 'high', null],
            'blocked' => ['Timeline: blocked, starts after', 'task', $day(5), $day(9), 'medium', null],

            // ⚠️ AND A VIOLATED ONE — the blocker is due AFTER the blocked task
            // starts, which is what GanttLinks::violates() draws red. A chart
            // with only well-ordered links cannot show that arrow at all.
            'lateBlocker' => ['Timeline: blocker that finishes too late', 'task', $day(6), $day(14), 'urgent', null],
            'earlyBlocked' => ['Timeline: blocked, starts before its blocker ends', 'task', $day(8), $day(13), 'high', null],

            // A finished task ON the path — CriticalPath keeps it deliberately,
            // "the chart shows the shape of the plan, and what has been done is
            // part of that shape".
            'done' => ['Timeline: finished, still on the path', 'task', $day(-4), $day(-1), 'medium', null],
        ];

        $ids = [];
        $position = 100;

        foreach ($rows as $key => [$title, $type, $start, $due, $priority, $parentKey]) {
            $isDone = $key === 'done';

            $taskId = (int) DB::table('tasks')->insertGetId([
                'space_id' => $spaceId,
                'title' => $title,
                'type' => $type,
                'priority' => $priority,
                'start_date' => $start,
                'due_date' => $due,
                'parent_task_id' => $parentKey === null ? null : ($ids[$parentKey] ?? null),
                'assigned_to' => $userId,
                'completed_at' => $isDone ? now() : null,
                'completed_by' => $isDone ? $userId : null,
                'created_at' => now(),
                'created_by' => $userId,
                'updated_at' => now(),
            ]);

            DB::table('space_links')->insert([
                'task_id' => $taskId,
                'space_id' => $spaceId,
                'section_id' => $sectionId,
                'rank' => 'a' . str_pad((string) ($position += 8), 4, '0', STR_PAD_LEFT),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => $userId,
            ]);

            $ids[$key] = $taskId;
        }

        return $ids;
    }

    /**
     * The two links: one ordinary, one violated.
     *
     * ⚠️ WRITTEN DIRECTLY RATHER THAN THROUGH `POST /tasks/items/{task}/depends-on`,
     * because a seeder has no session to post with. The endpoint is still the
     * way to make one BY HAND — `blocker_task_id` in the body, and the task in
     * the URL is the BLOCKED one, which is the pair most easily got backwards.
     *
     * @param int $tenantId
     * @param int $userId
     * @param array<string, int> $ids
     * @return int
     */
    private function links(int $tenantId, int $userId, array $ids): int
    {
        $pairs = [
            [$ids['blocker'], $ids['blocked']],
            [$ids['lateBlocker'], $ids['earlyBlocked']],
        ];

        foreach ($pairs as [$blocker, $blocked]) {
            DB::table('dependencies')->insert([
                'tenant_id' => $tenantId,
                'blocker_task_id' => $blocker,
                'blocked_task_id' => $blocked,
                'created_by' => $userId,
                'created_at' => now(),
            ]);
        }

        return count($pairs);
    }
}
