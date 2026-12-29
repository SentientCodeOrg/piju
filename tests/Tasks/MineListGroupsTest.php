<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\MineWire;
use App\Services\MyTaskQuery;
use App\Services\MyTaskWindow;
use App\Services\TaskAccessService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `MineWire::listGroups()` — the `listGroups` wire key stage 1's `/mine?view=list`
 * needs and the Blade page never shipped, because it never had to: `list.blade.php`
 * builds its own `$listGroups` local in PHP, on the same request that renders it,
 * and reads its rows straight out of the document it is already drawing. A React
 * container has no such shortcut — it gets `tasks`/`assignedGroup.tasks` and has to
 * reconstruct which heading each row sits under and in what order, which is exactly
 * what `list.blade.php:127-260` computes and what `MineWire::listGroups()` now ports.
 *
 * ⚠️ TWO THINGS THIS SUITE EXISTS TO CATCH, BOTH ALREADY LIVED ONCE ELSEWHERE ON
 * THIS WIRE. `App\Services\Mine\MineArea`'s own docblock records `byArea` printing
 * a lane's count over MORE rows than were on screen, because an APPENDED key's
 * `total` was replaced rather than merged — {@see self::test_total_is_null_on_a_page_and_the_real_size_when_the_whole_set_was_in_hand()}
 * is that defect's shape, asked of `listGroups` instead of `byArea`. And
 * `MyTasksController::mine()` splits ONE sorted, cross-arm set into `tasks` and
 * `assignedGroup.tasks` by board membership — so a naive `array_merge($own,
 * $assigned)` inside a bucket puts every row of the reader's own board above every
 * row of everybody else's, which is not the order either arm was fetched in;
 * {@see self::test_a_derived_grouping_interleaves_both_arms_in_the_readers_own_sort_order()}
 * is seeded so that mistake produces a WRONG, ASSERTABLE order rather than one
 * that happens to still look right.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineListGroupsTest.php
 *
 * ⚠️ FIXTURE INFRASTRUCTURE FOLLOWS `MineWirePropsContractTest`/`MyTasksScaleTest`,
 * NOT `MyTasksPageTest` — read before copying either. `MyTasksPageTest.php`'s own
 * docblock names a `sentient-os-app` Docker container and an `sqlite`/`:memory:`
 * connection, and its `self::MIGRATIONS` list names files
 * (`2026_08_17_153236_create_task_teams_and_spaces` and nineteen others) that do
 * not exist in `database/migrations/` — this repo's schema is one consolidated
 * `2026_09_01_140000_create_task_schema.php`. It is a Sentient-OS-era file this
 * repo inherited and has not yet rewritten, and AGENTS.md's "there is no SQLite
 * fallback" rule rules it out as a model regardless. What this suite DOES take
 * from it is the business shape of a grouping fixture (a real `FieldDefinition`
 * template, a board another admin owns) — everything about HOW rows reach the
 * database (raw inserts, `TenantProvisioner`, `TenantContext::actIn()` before
 * every write) is `MyTasksScaleTest.php`'s, which is proven against the same
 * Postgres/RLS cluster this suite runs on.
 */
final class MineListGroupsTest extends TestCase
{
    private User $reader;
    private User $colleague;
    private int $workspaceA = 0;
    private int $workspaceB = 0;
    private int $personalSpaceId = 0;
    private int $colleagueSpaceId = 0;
    private int $rank = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // SeedTasksDemoSpace runs on every authenticated GET and would give
        // the reader a demo board nobody asked this fixture to seed — see
        // MyTasksScaleTest's own note on the same line.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'listgroups_reader',
            'email' => 'listgroups.reader@example.test',
            'full_name' => 'List Groups Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'listgroups_colleague',
            'email' => 'listgroups.colleague@example.test',
            'full_name' => 'List Groups Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();

        // Two workspaces, the reader in both — one arm of /mine is "my own
        // board", the other is "assigned to me anywhere", and the second
        // needs a board the reader does not own to be a real test of
        // anything.
        $this->workspaceA = $provisioner->workspace('List Groups Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('List Groups Org B', ownerId: $colleagueId);
        $provisioner->addMember($this->workspaceB, $readerId);

        $this->reader = User::findOrFail($readerId);
        $this->colleague = User::findOrFail($colleagueId);

        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        TenantContext::actIn($this->workspaceB);

        $this->colleagueSpaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Colleague board',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $colleagueId,
            'created_by' => $colleagueId,
            'updated_by' => $colleagueId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->colleagueSpaceId,
            'user_id' => $colleagueId,
            'role' => 'owner',
            'created_by' => $colleagueId,
            'created_at' => now(),
        ]);

        TenantContext::actIn($this->workspaceA);

        app(TaskAccessService::class)->flush();
    }

    /**
     * The unsectioned bucket first, matching the board's left-most column;
     * every REAL section follows in `$data['sections']`'s own order, empty
     * ones included — list.blade.php:129-179's own rule, and the opposite of
     * what a derived grouping does.
     */
    public function test_the_unsectioned_bucket_is_first_and_every_section_follows_including_an_empty_one(): void
    {
        TenantContext::actIn($this->workspaceA);

        $backlogId = $this->createSection($this->personalSpaceId, 'Backlog', [
            'description' => 'Not started yet',
            'color' => '#2563eb',
            'wip_limit' => 5,
        ]);
        $doingId = $this->createSection($this->personalSpaceId, 'Doing');
        $emptyId = $this->createSection($this->personalSpaceId, 'Nothing here');

        $unsectionedTaskId = $this->createOwnTask(['title' => 'Unsectioned task'], null);
        $backlogTaskId = $this->createOwnTask(['title' => 'Backlog task'], $backlogId);

        app(TaskAccessService::class)->flush();

        $wire = $this->listWire();
        $groups = $wire['listGroups'];

        $this->assertSame('', $groups[0]['id'], 'the unsectioned bucket must be drawn first.');
        $this->assertSame(__('app.unsectioned'), $groups[0]['name']);
        $this->assertFalse($groups[0]['isReal']);
        $this->assertFalse($groups[0]['isDone']);
        $this->assertSame([$unsectionedTaskId], $groups[0]['ids']);

        $backlog = $groups[1];
        $this->assertSame((string) $backlogId, $backlog['id']);
        $this->assertSame('Backlog', $backlog['name']);
        $this->assertTrue($backlog['isReal']);
        $this->assertSame('Not started yet', $backlog['description']);
        $this->assertSame('#2563eb', $backlog['color']);
        $this->assertSame(5, $backlog['wipLimit']);
        $this->assertSame([$backlogTaskId], $backlog['ids']);

        $doing = $groups[2];
        $this->assertSame((string) $doingId, $doing['id']);
        $this->assertTrue($doing['isReal']);
        $this->assertArrayNotHasKey('description', $doing, 'a section with no description omits the key rather than sending "".');
        $this->assertArrayNotHasKey('color', $doing, 'a section with no colour omits the key rather than sending null.');
        $this->assertArrayNotHasKey('wipLimit', $doing, 'a section with no limit omits the key rather than sending null.');
        $this->assertSame([], $doing['ids']);

        $empty = $groups[3];
        $this->assertSame((string) $emptyId, $empty['id'], 'an EMPTY section must still be present — list.blade.php:133-140.');
        $this->assertSame([], $empty['ids']);
        $this->assertSame(0, $empty['total'], 'the whole own-arm set was in hand, so an empty section states a real 0, not null.');

        $this->assertCount(4, $groups, 'unsectioned + 3 sections, nothing more and nothing fewer.');
        $this->assertIdsResolve($wire, $groups);
    }

    /**
     * A derived grouping (unlike section grouping) never draws a heading for
     * a value nothing on the page carries — {@see \App\Services\TaskGrouping::group()}'s
     * own "an empty bucket is not drawn" rule, ported rather than
     * reimplemented. Three own tasks: two assigned to the reader, one to
     * nobody — grouping by assignee must produce exactly those two buckets,
     * never a third, and every id must be seated in exactly one of them.
     */
    public function test_a_derived_grouping_never_ships_an_empty_bucket(): void
    {
        TenantContext::actIn($this->workspaceA);

        $mineOne = $this->createOwnTask(['title' => 'Mine one', 'assigned_to' => (int) $this->reader->id], null);
        $mineTwo = $this->createOwnTask(['title' => 'Mine two', 'assigned_to' => (int) $this->reader->id], null);
        $unassigned = $this->createOwnTask(['title' => 'Nobody yet'], null);

        app(TaskAccessService::class)->flush();

        $wire = $this->listWire('&group=assignee');
        $groups = $wire['listGroups'];

        $this->assertCount(2, $groups, 'exactly two people (or "nobody") are ever referenced by these three tasks.');

        $seen = [];

        foreach ($groups as $group) {
            $this->assertFalse($group['isReal']);
            $this->assertNotEmpty($group['ids'], "group {$group['id']} has no ids — an empty derived bucket was drawn.");
            $this->assertStringStartsWith('g:', $group['id']);
            $this->assertArrayHasKey('key', $group);

            foreach ($group['ids'] as $id) {
                $seen[] = $id;
            }
        }

        sort($seen);
        $expected = [$mineOne, $mineTwo, $unassigned];
        sort($expected);

        $this->assertSame($expected, $seen, 'every own-arm row must be seated in exactly one bucket.');
        $this->assertIdsResolve($wire, $groups);
    }

    /**
     * The cross-arm order a bucket draws its rows in cannot be reconstructed
     * from `tasks`/`assignedGroup.tasks` alone once they are two separate
     * arrays — `MyTasksController` sorts the merged set and only THEN splits
     * it by board membership (`:411`, `:439-450`), so re-concatenating
     * `$own` before `$assigned` inside one bucket is not that order. Seeded
     * so the two answers differ: an own-board task due in ten days and an
     * assigned task due tomorrow, both assigned to the reader — naive
     * concatenation puts the own-board row first (it is in `$own`); the
     * documented merge-then-resort puts the sooner-due assigned row first.
     */
    public function test_a_derived_grouping_interleaves_both_arms_in_the_readers_own_sort_order(): void
    {
        TenantContext::actIn($this->workspaceA);

        $ownTaskId = $this->createOwnTask([
            'title' => 'Own task due later',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => now()->addDays(10)->toDateString(),
        ], null);

        TenantContext::actIn($this->workspaceB);

        $assignedTaskId = $this->createTask($this->colleagueSpaceId, (int) $this->colleague->id, [
            'title' => 'Assigned task due sooner',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => now()->addDay()->toDateString(),
        ]);
        $this->linkHome($assignedTaskId, $this->colleagueSpaceId, (int) $this->colleague->id, null, 'a00000');

        TenantContext::actIn($this->workspaceA);
        app(TaskAccessService::class)->flush();

        $wire = $this->listWire('&group=assignee&sort=due');
        $groups = $wire['listGroups'];

        $readerKey = 'g:' . mb_strtolower((string) $this->reader->full_name);
        $bucket = $this->groupById($groups, $readerKey);

        $this->assertSame(
            [$assignedTaskId, $ownTaskId],
            $bucket['ids'],
            'the sooner-due ASSIGNED row must sort before the later-due OWN row — a naive '
            . 'array_merge($own, $assigned) would produce the reverse.'
        );

        $this->assertIdsResolve($wire, $groups);
    }

    /**
     * `id: 'g:' . (nameKey ?? key)` versus a bare section id or `''` — the
     * namespacing list-sections.js:224-236 relies on to fold the right
     * heading. Fetched twice, once under section grouping and once under a
     * derived one, over the SAME rows: the two id sets must never overlap,
     * and every derived id must carry the prefix that keeps it out of a
     * section's own numeric keyspace.
     */
    public function test_a_derived_buckets_id_never_collides_with_a_real_sections_id(): void
    {
        TenantContext::actIn($this->workspaceA);

        $sectionId = $this->createSection($this->personalSpaceId, 'Only section');
        $this->createOwnTask(['title' => 'Sectioned task', 'assigned_to' => (int) $this->reader->id], $sectionId);
        $this->createOwnTask(['title' => 'Also assigned', 'assigned_to' => (int) $this->reader->id], null);

        app(TaskAccessService::class)->flush();

        $sectionGroups = $this->listWire()['listGroups'];
        $derivedGroups = $this->listWire('&group=assignee')['listGroups'];

        $sectionIds = array_column($sectionGroups, 'id');
        $derivedIds = array_column($derivedGroups, 'id');

        $this->assertNotEmpty($derivedIds, 'the fixture must produce at least one derived bucket, or this proves nothing.');

        foreach ($sectionIds as $id) {
            $this->assertStringStartsNotWith('g:', $id, "section id '{$id}' must never carry the derived namespace.");
        }

        foreach ($derivedIds as $id) {
            $this->assertStringStartsWith('g:', $id, "derived id '{$id}' must always carry the namespace.");
        }

        $this->assertSame(
            [],
            array_values(array_intersect($sectionIds, $derivedIds)),
            'a derived bucket id must never collide with a section (or the unsectioned bucket\'s) id.'
        );
        $this->assertContains((string) $sectionId, $sectionIds, 'the fixture\'s own section must be among the section ids.');
    }

    /**
     * `total` is `MineWire::wholeSetInHand()`'s own test, restated for this
     * key — {@see \App\Services\Mine\MineArea}'s class docblock records the
     * failure it exists to refuse: an APPENDED key whose `total` is a
     * per-page share, replaced rather than nulled, prints a smaller number
     * over a longer list once two pages are merged. Five own tasks in one
     * section: the whole-set fetch states a real 5; a 3-row window states
     * null on both of its two pages, and merging their `ids` by hand still
     * reaches all five exactly once.
     */
    public function test_total_is_null_on_a_page_and_the_real_size_when_the_whole_set_was_in_hand(): void
    {
        TenantContext::actIn($this->workspaceA);

        $sectionId = $this->createSection($this->personalSpaceId, 'Bucket X');

        $taskIds = [];

        foreach (range(1, 5) as $i) {
            $taskIds[] = $this->createOwnTask([
                'title' => "Bucket X task {$i}",
                'assigned_to' => (int) $this->reader->id,
                'due_date' => now()->addDays($i)->toDateString(),
            ], $sectionId);
        }

        app(TaskAccessService::class)->flush();

        // The whole matching set: total is a real, counted number.
        $whole = $this->listWire('&sort=due');
        $wholeLane = $this->groupById($whole['listGroups'], (string) $sectionId);

        $this->assertSame($taskIds, $wholeLane['ids']);
        $this->assertSame(5, $wholeLane['total'], 'the whole own-arm set was in hand; the section knows its true size.');

        // The same set, paged: a 3-row window, twice — built directly off
        // MyTaskQuery rather than off a live response, since /mine answers
        // Inertia now and there is no pre-wire `$data` left to read off one.
        // See windowedListWire()'s own docblock.
        $sort = TaskSort::from('due', TaskSort::MINE_OPTIONS);

        $windowOne = new MyTaskWindow($sort, 3);
        $pageOne = $this->windowedListWire($windowOne);
        $laneOne = $this->groupById($pageOne['listGroups'], (string) $sectionId);

        $this->assertNull($laneOne['total'], 'page 1 of 2 never ran a GROUP BY over the whole matching set.');
        $this->assertCount(3, $laneOne['ids']);
        $this->assertTrue($windowOne->hasMore());
        $this->assertNotNull($windowOne->nextCursor());

        $windowTwo = new MyTaskWindow($sort, 3, $windowOne->nextCursor());
        $pageTwo = $this->windowedListWire($windowTwo);
        $laneTwo = $this->groupById($pageTwo['listGroups'], (string) $sectionId);

        $this->assertNull($laneTwo['total'], 'page 2 is a resumed page too; it cannot state a total either.');
        $this->assertNotSame([], $laneTwo['ids'], 'the fixture never produced a second page — the merge below proves nothing.');

        // The documented container merge: append ids, replace total (which
        // stays null on every page but a whole-set one).
        $merged = array_merge($laneOne['ids'], $laneTwo['ids']);
        sort($merged);
        $expectedSorted = $taskIds;
        sort($expectedSorted);

        $this->assertSame($expectedSorted, $merged, 'the merged pages must reach every row exactly once, with none skipped or doubled.');
        $this->assertNotSame($laneOne['ids'], $laneTwo['ids']);

        $this->assertIdsResolve($pageOne, $pageOne['listGroups']);
        $this->assertIdsResolve($pageTwo, $pageTwo['listGroups']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // sectionNames — MineWire::completeSectionNames(), the sibling fix this
    // suite hosts alongside listGroups: both are about a My tasks row
    // stating a fact `$data['sections']` (the reader's OWN board alone)
    // cannot answer for a row from anywhere else.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's browser-QA finding 8.
     * `list-row.blade.php:423-429`'s static section chip needs a NAME for
     * every row's own `sectionId` — not just the reader's own personal
     * board's, which is all `sections` was ever asked to hold
     * (`TaskSpaceService::sectionsFor((int) $personalId)`,
     * `MyTasksController.php:848`).
     *
     * ⚠️ THE ROW IS BUILT BY HAND, NOT FETCHED THROUGH A REAL `?assigned=`
     * REQUEST — read this before "simplifying" it back to `listWire()`
     * alone. `Task::scopeWithPlaceOn()` (what projects `link_section_id`
     * for EVERY row on this page, own or assigned —
     * `MyTaskQuery::tasks():175`) resolves it ONLY against
     * `$personalSpaceIds` — the reader's OWN personal boards — via a
     * `LIMIT 1` correlated subselect; a task whose only `space_links` row is
     * on a COLLEAGUE'S board (never one of the reader's own) finds nothing
     * there and carries `link_section_id: null` on the wire, full stop,
     * confirmed against this fixture's own real Postgres before this test
     * was written this way. `MyTasksController.php:390-397` then nulls it a
     * SECOND time for any row whose OWN tenant differs from the active one,
     * which is the half the class docblock above explains — but the FIRST
     * null already rules out "a colleague's board's own section" as
     * something today's query can ever put on the wire at all. So this test
     * proves `completeSectionNames()` ROBUSTLY resolves a foreign
     * `sectionId` whenever one reaches it — the contract the method's own
     * docblock states — over a row shaped BY HAND to carry one, exactly the
     * technique {@see self::windowedListWire()} already uses elsewhere in
     * this file to isolate one piece of `MineWire` from what today's SQL
     * happens to produce.
     *
     * ⚠️ FETCHED DIRECTLY, NOT OFF A LIVE `/mine` RESPONSE — REVISED. This
     * used to read the controller's own pre-wire `$data['tasks']` off
     * `$response->original`'s Blade `View`, exactly so the mutation below
     * landed on the SAME Eloquent model the real request had already loaded
     * (with `labels`/`assignee`/`creator` eager, per
     * {@see \App\Services\Mine\TaskWireRow}'s own docblock). `/mine` answers
     * Inertia now — its response carries only the WIRE props, already past
     * `forView()` — so there is nothing left to read a real Task model off.
     * Fetched here instead, with the same three relations eager-loaded by
     * hand; the mutation and the `forView()` call after it are otherwise
     * unchanged.
     */
    public function test_section_names_resolves_a_foreign_section_a_row_carries(): void
    {
        TenantContext::actIn($this->workspaceA);

        $ownSectionId = $this->createSection($this->personalSpaceId, 'Backlog');
        $ownTaskId = $this->createOwnTask(['title' => 'Own, sectioned'], $ownSectionId);

        TenantContext::actIn($this->workspaceB);
        $foreignSectionId = $this->createSection($this->colleagueSpaceId, 'Reviewing');
        TenantContext::actIn($this->workspaceA);

        app(TaskAccessService::class)->flush();

        // ⚠️ NOT "MUST BE ON THIS RESPONSE" ANY MORE — REVISED, that claim is
        // stale. There is no response here at all: this file's own docblock
        // above (§"FETCHED DIRECTLY, NOT OFF A LIVE `/mine` RESPONSE")
        // explains why `$ownTask` is re-fetched straight off the model this
        // same method created three lines up via `createOwnTask()`, not read
        // back off any request. So `find()` returning null here would mean
        // `createOwnTask()`/the migration fixture is broken, not that a
        // response dropped a row — nothing "below" this line is testing
        // visibility. Kept as a guard clause: without it, a null model would
        // fail on `setAttribute()` below with a confusing method-on-null
        // error instead of this file's own message.
        $ownTask = Task::with(['labels', 'assignee', 'creator'])->find($ownTaskId);
        $this->assertNotNull($ownTask, 'createOwnTask() did not actually persist the task this test just seeded.');

        // The mutation `MyTasksController.php:396` itself performs, on a
        // real Eloquent model — never a second query.
        $ownTask->setAttribute('link_section_id', $foreignSectionId);

        $data = [
            'tasks' => [$ownTask],
            'assignedGroup' => ['tasks' => []],
            'sections' => app(TaskSpaceService::class)->sectionsFor($this->personalSpaceId),
        ];

        $wire = $this->encode(app(MineWire::class)->forView('list', $data, (int) $this->reader->id, null));

        // The reader's OWN board's section was never in doubt — `sections`
        // already names it — but the container must be able to read it off
        // THIS dictionary too, universally, rather than checking `sections`
        // first and falling back to `sectionNames` only when that misses.
        $this->assertSame(
            'Backlog',
            $wire['sectionNames'][$ownSectionId] ?? null,
            'the seed keeps every one of `sections`\' own entries, so a container never special-cases the own-board case.'
        );

        // The foreign section is NOT in `sections` at all — proving the
        // fixture actually exercises the gap finding 8 names.
        $this->assertNotContains(
            $foreignSectionId,
            array_column($wire['sections'], 'id'),
            'the fixture is only proving something if this section is genuinely absent from `sections`.'
        );

        $this->assertSame(
            'Reviewing',
            $wire['sectionNames'][$foreignSectionId] ?? null,
            'a foreign section a row carries must resolve through sectionNames even though `sections` never named it.'
        );

        // And the row actually carries the id sectionNames just resolved —
        // otherwise the dictionary would be proven correct over an id no
        // row on this response ever asks about.
        $row = $this->rowById($wire, $ownTaskId);
        $this->assertSame($foreignSectionId, $row['sectionId'] ?? null);
    }

    /**
     * `MineWire::completeSectionNames()`'s own two-part rule, both halves
     * proven together over one fixture: the SEED (`$data['sections']`, the
     * reader's own board) is kept WHOLE regardless of whether a kept row
     * names any one entry — cheap, already paid for elsewhere on the wire,
     * so the container never has to fall back to `sections` for an
     * unreferenced own-board section — while the QUERY that completes a
     * DIFFERENT board's section is narrowed to what a kept row actually
     * names, exactly the restraint {@see \App\Services\MineWire::completeSpaces()}
     * takes for `spaces`. A section on a board nothing on this response
     * even references must not appear — the ordinary reader's response
     * would otherwise grow with every board they have ever glanced at.
     */
    public function test_section_names_keeps_the_whole_seed_but_narrows_the_completion_query(): void
    {
        TenantContext::actIn($this->workspaceA);

        $unusedOwnSectionId = $this->createSection($this->personalSpaceId, 'Nobody here');
        $this->createOwnTask(['title' => 'Unsectioned'], null);

        $untouchedBoardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Never referenced',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => (int) $this->reader->id,
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $untouchedSectionId = $this->createSection($untouchedBoardId, 'Nobody comes here either');

        app(TaskAccessService::class)->flush();

        $wire = $this->listWire();

        // The reader's own board's section is real but empty — `sections`
        // names it, and the seed keeps it in `sectionNames` too, whether or
        // not a row on this response happens to sit in it.
        $this->assertContains($unusedOwnSectionId, array_column($wire['sections'], 'id'));
        $this->assertSame(
            'Nobody here',
            $wire['sectionNames'][$unusedOwnSectionId] ?? null,
            'the seed keeps every one of `sections`\' own entries, referenced or not — it costs nothing '
            . 'past what `sections` itself already ships.'
        );

        // A DIFFERENT board's section, with no task anywhere on this
        // response — the completion query must never have been asked about
        // it, so it carries no entry here at all.
        $this->assertArrayNotHasKey(
            $untouchedSectionId,
            $wire['sectionNames'],
            'a section no kept row references costs nothing to fetch — the completion query is bounded '
            . 'by what a row on THIS response actually names.'
        );
    }

    /**
     * @param array<string, mixed> $wire
     * @return array<string, mixed>
     */
    private function rowById(array $wire, int $taskId): array
    {
        foreach (array_merge($wire['tasks'] ?? [], $wire['assignedGroup']['tasks'] ?? []) as $row) {
            if ((int) $row['id'] === $taskId) {
                return $row;
            }
        }

        $this->fail("no row on this response carries id {$taskId}.");
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fetching.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * A real, unwindowed `/mine?view=list` response — the whole matching set
     * is always in hand, so every `total` this returns is a real number.
     *
     * ⚠️ PROPS, NOT A REBUILT `forView()` CALL — REVISED. `/mine` answers
     * Inertia for every request now (the Blade page and `tasks.react_mine`
     * are both gone), so there is no `$response->original` `View` to read a
     * pre-wire `$data` array off any more — `MyTasksController::mine()`
     * already ran `app(MineWire::class)->forView()` itself before the
     * response left the controller, and `inertiaProps()` (the same macro
     * {@see \Tests\Tasks\MinePageReactTest} uses throughout) reads exactly
     * that answer back off the real response, round-tripped through JSON
     * exactly as a browser would receive it.
     *
     * @param string $query Extra query string, its own leading `&`.
     * @return array<string, mixed>
     */
    private function listWire(string $query = ''): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list' . $query);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertSame('list', $props['view'] ?? null, "GET /mine?view=list{$query} resolved elsewhere.");

        return $props;
    }

    /**
     * The page a container's SECOND (or later) fetch-more would receive —
     * built directly off {@see MyTaskQuery::tasks()}, not off a live
     * response's own props.
     *
     * ⚠️ REVISED — THERE IS NO PRE-WIRE `$data` LEFT TO READ OFF A LIVE
     * REQUEST. This used to reshape the SAME `$data` a real `/mine` response
     * had already produced ({@see \Tests\Tasks\MyTasksScaleTest::asTheContainerWould()}'s
     * own technique), which needed `$response->original` to be a Blade
     * `View` carrying the controller's raw, pre-`forView()` array of
     * Eloquent models. `/mine` answers Inertia now: the response's own props
     * are already PAST `forView()`, and nothing exposes what the controller
     * built before it. So this method fetches the page itself, the same way
     * `MyTasksController::mine()` does before handing rows to `MineWire` —
     * `MyTaskQuery::tasks()` for the ordered, windowed set, then the
     * identical "split by where the work lives" rule
     * (`space_links.is_listed` on one of the reader's own personal boards,
     * `MyTasksController.php`'s own comment on the split — never merely
     * `space_id`, which would misfile a task merely PUT on this board
     * without living there).
     *
     * `listGroups` never reads `$data['byArea']` (see
     * {@see \App\Services\MineWire::listGroups()}'s own docblock for why),
     * so `tasks`/`assignedGroup.tasks`/`sections` — the section-grouping
     * branch's own heading source — are the whole of what this needs to
     * build.
     *
     * @param MyTaskWindow $window
     * @return array<string, mixed>
     */
    private function windowedListWire(MyTaskWindow $window): array
    {
        $adminId = (int) $this->reader->id;

        $page = app(MyTaskQuery::class)->tasks(
            $adminId,
            [$this->personalSpaceId],
            MyTaskQuery::SCOPE_ALL,
            null,
            $window
        );

        $onOwnBoard = $page->isEmpty()
            ? []
            : DB::table('space_links')
                ->where('space_id', $this->personalSpaceId)
                ->where('is_listed', true)
                ->whereIn('task_id', $page->pluck('id')->all())
                ->pluck('task_id')
                ->flip()
                ->all();

        $data = [
            'tasks' => $page->filter(fn ($task): bool => isset($onOwnBoard[(int) $task->id]))->values(),
            'assignedGroup' => [
                'label' => '',
                'tasks' => $page->filter(fn ($task): bool => !isset($onOwnBoard[(int) $task->id]))->values(),
            ],
            'sections' => app(TaskSpaceService::class)->sectionsFor($this->personalSpaceId),
        ];

        return $this->encode(app(MineWire::class)->forView('list', $data, $adminId, $window));
    }

    /**
     * A wire response round-tripped through JSON, exactly as a browser would
     * receive it — {@see \Tests\Tasks\MineWirePropsContractTest::wireFor()}'s
     * own step, needed here for the identical reason: a PHP array with `''`
     * and `'5'` as sibling keys is not what `array_column()`/plain index
     * access below can rely on once it has been through `json_decode()` on
     * the other end, and this is what proves it round-trips at all.
     *
     * ⚠️ ONLY {@see self::windowedListWire()} STILL NEEDS THIS. That method
     * calls `MineWire::forView()` directly over hand-built Eloquent models,
     * which is not yet JSON. {@see self::listWire()} above no longer does —
     * `inertiaProps()` already reads a real, JSON-encoded response.
     *
     * @param array<string, mixed> $wire
     * @return array<string, mixed>
     */
    private function encode(array $wire): array
    {
        $json = json_encode($wire);
        $this->assertIsString($json, 'the list wire payload could not be JSON-encoded.');

        $decoded = json_decode($json, true);
        $this->assertIsArray($decoded, 'the list wire payload did not decode to an array.');

        return $decoded;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Assertions and lookups shared by more than one test.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Every id `listGroups` names must resolve against a row this SAME
     * response actually carries — `tasks` under section grouping,
     * `tasks`/`assignedGroup.tasks` under any other.
     *
     * @param array<string, mixed> $wire
     * @param array<int, array<string, mixed>> $groups
     */
    private function assertIdsResolve(array $wire, array $groups): void
    {
        $known = [];

        foreach (($wire['tasks'] ?? []) as $row) {
            $known[(int) $row['id']] = true;
        }

        foreach (($wire['assignedGroup']['tasks'] ?? []) as $row) {
            $known[(int) $row['id']] = true;
        }

        foreach ($groups as $group) {
            foreach ($group['ids'] as $id) {
                $this->assertArrayHasKey(
                    $id,
                    $known,
                    "listGroups[{$group['id']}] names task {$id}, which neither tasks nor "
                    . 'assignedGroup.tasks carries.'
                );
            }
        }
    }

    /**
     * @param array<int, array<string, mixed>> $groups
     * @return array<string, mixed>
     */
    private function groupById(array $groups, string $id): array
    {
        foreach ($groups as $group) {
            if ($group['id'] === $id) {
                return $group;
            }
        }

        $this->fail("no listGroups entry has id '{$id}'. Ids present: " . implode(', ', array_column($groups, 'id')));
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fixture builders — raw inserts, matching MyTasksScaleTest's own
    // technique (see the class docblock for why).
    // ─────────────────────────────────────────────────────────────────────

    /**
     * A task on the reader's own board, home-linked into `$sectionId` (or
     * unsectioned when null). The one helper every "own arm" fixture line in
     * this file goes through, so a home link is never forgotten the way an
     * assigned-arm task needs {@see self::linkHome()} called by hand for.
     *
     * @param array<string, mixed> $overrides
     * @param int|null $sectionId
     * @return int
     */
    private function createOwnTask(array $overrides, ?int $sectionId): int
    {
        $this->rank++;

        $taskId = $this->createTask($this->personalSpaceId, (int) $this->reader->id, $overrides);
        $this->linkHome(
            $taskId,
            $this->personalSpaceId,
            (int) $this->reader->id,
            $sectionId,
            sprintf('a%05d', $this->rank)
        );

        return $taskId;
    }

    /**
     * @param array<string, mixed> $overrides title, description, type,
     *        priority, due_date, start_date, assigned_to.
     * @return int
     */
    private function createTask(int $spaceId, int $createdBy, array $overrides = []): int
    {
        $token = 'lg-task-' . uniqid('', true);

        return (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $spaceId,
            'title' => 'List group task ' . $token,
            'client_token' => $token,
            'description' => null,
            'type' => 'task',
            'priority' => 'medium',
            'due_date' => null,
            'start_date' => null,
            'assigned_to' => null,
            'created_by' => $createdBy,
            'updated_by' => $createdBy,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides));
    }

    private function linkHome(int $taskId, int $spaceId, int $linkedBy, ?int $sectionId, string $rank): void
    {
        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $spaceId,
            'section_id' => $sectionId,
            'rank' => $rank,
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $linkedBy,
        ]);
    }

    /**
     * @param array<string, mixed> $overrides description, color, wip_limit,
     *        is_done_section.
     * @return int
     */
    private function createSection(int $spaceId, string $name, array $overrides = []): int
    {
        $this->rank++;

        return (int) DB::table('sections')->insertGetId(array_merge([
            'space_id' => $spaceId,
            'name' => $name,
            'description' => null,
            'color' => null,
            'wip_limit' => null,
            'is_done_section' => false,
            'rank' => sprintf('s%05d', $this->rank),
            'client_token' => 'lg-section-' . uniqid('', true),
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides));
    }
}
