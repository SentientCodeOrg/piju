<?php

namespace Tests\Tasks;

use App\Models\Note;
use App\Models\Task;
use App\Models\User;
use App\Services\SpaceFilters;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTrashService;
use App\Support\Fold;
use App\Support\LikeSearch;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * N5 of `dev-docs/2026-09-30-notes-improvements.md` (D6): note and task search
 * fold accents — "cafe" finds "Café" — through `piju_fold` and its four
 * trigram indexes, and a note's snippet centres on the folded match.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/SearchFoldsAccentsTest.php
 */
final class SearchFoldsAccentsTest extends TestCase
{
    use BuildsTaskSchema;

    private const INDEXES = [
        'idx_notes_title_trgm' => ['notes', 'title'],
        'idx_notes_body_trgm' => ['notes', 'body'],
        'idx_tasks_title_trgm' => ['tasks', 'title'],
        'idx_tasks_description_trgm' => ['tasks', 'description'],
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskNoteService $notes;
    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->notes = app(TaskNoteService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------ the fold

    public function test_the_fold_table_is_postgres_unaccent_for_every_key_and_the_whole_range(): void
    {
        $table = Fold::table();
        $points = array_merge(range(0xC0, 0x24F), range(0x300, 0x36F), array_map('mb_ord', array_keys($table)));
        $points = array_values(array_unique($points));

        $rows = DB::select(
            'select g, piju_fold(chr(g)) as folded from unnest(?::int[]) as g',
            ['{' . implode(',', $points) . '}']
        );

        $this->assertCount(count($points), $rows);

        foreach ($rows as $row) {
            $this->assertSame($row->folded, Fold::of(mb_chr((int) $row->g)), sprintf('U+%04X', $row->g));
        }

        $this->assertSame('cafe creme strasse', Fold::of('Café CRÈME Straße'));
    }

    public function test_find_maps_back_through_an_expansion(): void
    {
        $this->assertSame([19, 4], Fold::find('Die Straße und das Café', 'cafe'));
        $this->assertSame([4, 6], Fold::find('Die Straße und das Café', 'STRASSE'));
        $this->assertSame([2, 5], Fold::find("a cafe\u{0301} b", 'café'));
        $this->assertNull(Fold::find('Die Straße', 'zzz'));
    }

    public function test_the_snippet_fixture_core_also_reads(): void
    {
        $cases = json_decode((string) file_get_contents(base_path('packages/core/view/fixtures/snippets.json')), true);

        $this->assertNotEmpty($cases);

        foreach ($cases as $case) {
            $note = new Note(['body' => $case['body']]);
            $this->assertSame($case['expected'], $note->snippet($case['length'], $case['around']), $case['name']);
        }
    }

    // ------------------------------------------------------------ the indexes

    public function test_the_four_indexes_reindex_under_the_maintenance_search_path(): void
    {
        foreach (array_keys(self::INDEXES) as $index) {
            DB::statement("REINDEX INDEX {$index}");
            $definition = (string) DB::selectOne('select indexdef from pg_indexes where indexname = ?', [$index])->indexdef;
            $this->assertStringContainsString('piju_fold(', $definition, $index);
        }

        $this->assertSame(
            'immutable',
            DB::selectOne("select case provolatile when 'i' then 'immutable' else provolatile::text end as v from pg_proc where proname = 'piju_fold'")->v
        );
    }

    /**
     * The planner can serve each folded LIKE from its `piju_fold` index.
     *
     * ⚠️ ASKED OVER `pgsql_reporting` (BYPASSRLS), BECAUSE UNDER ROW-LEVEL
     * SECURITY IT CANNOT — and could not with the old ILIKE indexes either.
     * `~~`/`~~*` are not LEAKPROOF, so PostgreSQL will not evaluate them as an
     * index condition ahead of the tenant policy; as `piju_app` the plan is the
     * tenant btree plus a filter. Making the trigram indexes reachable means a
     * superuser marking the LIKE operator (and `piju_fold`) LEAKPROOF — a
     * decision, not this test's to take.
     */
    public function test_explain_uses_the_folded_index_for_each_column(): void
    {
        $reporting = DB::connection('pgsql_reporting');
        $reporting->statement('set enable_seqscan = off');

        try {
            foreach (self::INDEXES as $index => [$table, $column]) {
                $plan = collect($reporting->select(
                    "explain select id from {$table} where " . LikeSearch::folded($column),
                    [LikeSearch::contains('cafe')]
                ))->map(fn ($row) => (string) $row->{'QUERY PLAN'})->implode("\n");

                $this->assertStringContainsString($index, $plan, $plan);
            }
        } finally {
            $reporting->statement('reset enable_seqscan');
        }
    }

    public function test_no_like_on_a_note_or_task_text_column_is_left_unfolded(): void
    {
        $found = [];

        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(app_path())) as $file) {
            if (! str_ends_with((string) $file, '.php')) {
                continue;
            }

            foreach (file((string) $file) as $line) {
                $code = trim($line);

                if (str_contains($code, 'LikeSearch::operator()') && ! str_starts_with($code, '//') && ! str_starts_with($code, '*')) {
                    $found[] = basename((string) $file) . ': ' . $code;
                }
            }
        }

        // Each of these is NOT a note's title/body or a task's title/description:
        // attachment names, comment bodies, space names, custom field values.
        $this->assertEqualsCanonicalizing([
            "SearchController.php: ->where('attachments.original_name', LikeSearch::operator(), \$this->needle(\$filters->search));",
            "OverviewDigest.php: ->where('body', LikeSearch::operator(), '%<@' . \$adminId . '>%')",
            "SpacesScreen.php: \$inner->where('name', LikeSearch::operator(), \$like)",
            "SpacesScreen.php: ->orWhere('description', LikeSearch::operator(), \$like);",
            'SpaceFilters.php: $like = LikeSearch::operator();',
        ], $found);
    }

    // ------------------------------------------------------------ notes

    public function test_cafe_finds_cafe_in_notes_everywhere_notes_are_searched(): void
    {
        $byTitle = $this->note('Café menu', 'Prices.');
        $byBody = $this->note('Trip', str_repeat('lorem ipsum ', 20) . 'we met at the café at noon');
        $this->note('Other', 'Nothing here.');

        // The Notes screen.
        $props = $this->actingAs($this->owner)->get('/notes?nq=cafe')->inertiaProps();
        $rows = collect($props['list']['groups'])->flatMap(fn ($g) => $g['rows'])
            ->merge($props['list']['pinned']['rows'] ?? []);
        $this->assertEqualsCanonicalizing([$byTitle->id, $byBody->id], $rows->pluck('id')->all());
        $trip = $rows->firstWhere('id', $byBody->id);
        $this->assertStringStartsWith('…', $trip['snippet']);
        $this->assertNotNull(Fold::find($trip['snippet'], 'cafe'));

        // Global search.
        $search = $this->actingAs($this->owner)->get('/search?q=cafe')->inertiaProps();
        $this->assertEqualsCanonicalizing([$byTitle->id, $byBody->id], array_column($search['notes'], 'id'));
        $this->assertNotNull(Fold::find(collect($search['notes'])->firstWhere('id', $byBody->id)['second']['text'], 'cafe'));

        // The `/` picker.
        $this->assertSame(['Café menu'], $this->pickerTitles('notes', 'cafe'));

        // The bin.
        $this->notes->delete($byBody, (int) $this->owner->id);
        $binned = app(TaskTrashService::class)->deletedFor((int) $this->owner->id, null, 'CAFE', true);
        $this->assertSame([$byBody->id], array_column(array_filter($binned, fn ($i) => $i['kind'] === 'note'), 'id'));
    }

    public function test_a_snippet_carries_no_markup_through(): void
    {
        $this->note('Script', str_repeat('lorem ipsum ', 20) . 'café <script>alert(1)</script> and more words after it');

        $search = $this->actingAs($this->owner)->get('/search?q=cafe')->inertiaProps();
        $text = $search['notes'][0]['second']['text'];

        // Plain text on the wire; Tier A draws it as text nodes (`Marked`), never HTML.
        $this->assertStringContainsString('<script>', $text);
        $this->assertStringContainsString('café', $text);
    }

    // ------------------------------------------------------------ tasks

    public function test_cafe_finds_cafe_in_tasks_everywhere_tasks_are_searched(): void
    {
        $title = $this->task('Café opening');
        $description = $this->task('Dessert', 'the crème brûlée');
        $this->task('Unrelated');

        // The search page.
        $search = $this->actingAs($this->owner)->get('/search?q=cafe')->inertiaProps();
        $this->assertSame([$title->id], array_column($search['tasks'], 'id'));
        $search = $this->actingAs($this->owner)->get('/search?q=creme%20brulee')->inertiaProps();
        $this->assertSame([$description->id], array_column($search['tasks'], 'id'));

        // SpaceFilters — what My tasks and every board's search compose.
        foreach (['cafe' => $title->id, 'CREME' => $description->id] as $term => $id) {
            $found = SpaceFilters::from(['q' => $term])
                ->apply(Task::visibleTo((int) $this->owner->id), (int) $this->owner->id)
                ->pluck('tasks.id')->map('intval')->all();
            $this->assertSame([$id], $found, $term);
        }

        // My tasks, through its own route — the reader's own work.
        DB::table('tasks')->update(['assigned_to' => (int) $this->owner->id]);
        $mine = json_encode($this->actingAs($this->owner)->get('/mine?q=cafe')->inertiaProps(), JSON_UNESCAPED_UNICODE);
        $this->assertStringContainsString('Café opening', $mine);
        $this->assertStringNotContainsString('Unrelated', $mine);

        // The task picker.
        $other = $this->task('Keep');
        $options = $this->actingAs($this->owner)->getJson('/items/' . $other->id . '/merge-options?q=cafe')->assertOk()->json('options');
        $this->assertSame([$title->id], array_column($options, 'id'));

        // The `/` picker.
        $this->assertSame(['Café opening'], $this->pickerTitles('tasks', 'cafe'));

        // The bin.
        $this->tasks->delete($description, (int) $this->owner->id);
        $binned = app(TaskTrashService::class)->deletedFor((int) $this->owner->id, null, 'creme');
        $this->assertSame([$description->id], array_column($binned, 'id'));
    }

    // ------------------------------------------------------------ helpers

    private function note(string $title, string $body): Note
    {
        return $this->notes->create($this->spaceId, ['title' => $title, 'body' => $body], (int) $this->owner->id);
    }

    private function task(string $title, ?string $description = null): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title, 'description' => $description], (int) $this->owner->id);
    }

    /**
     * @return array<int, string>
     */
    private function pickerTitles(string $group, string $q): array
    {
        $groups = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/notes/link-options?q=' . urlencode($q))
            ->assertOk()
            ->json('groups');

        return array_column(collect($groups)->firstWhere('key', $group)['items'] ?? [], 'title');
    }
}
