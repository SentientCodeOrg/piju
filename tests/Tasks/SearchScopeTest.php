<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Module-wide search, which is the first screen in this module that reads
 * across spaces.
 *
 * ⚠️ That makes it leak surface #8, which the module doc listed as "not yet
 * applicable — the module is not in any cross-module search. Scope it if that
 * changes." It changed. A search that matched titles in spaces the reader
 * cannot open would disclose exactly what a private space exists to hide.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SearchScopeTest.php
 */
final class SearchScopeTest extends TestCase
{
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
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ THE SEARCH READS NOTES TOO since 2026-08-23 — the same term, the
        // other half of a board — so a fixture without these tables fails
        // inside the page rather than in a test about notes.
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private User $owner;

    /** The workspace-wide board the results come from. */
    private int $openId = 0;
    private User $outsider;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $open = $spaces->create(['name' => 'Open', 'visibility' => 'tenant'], (int) $this->owner->id);
        $this->openId = (int) $open->id;
        $secret = $spaces->create(['name' => 'Secret', 'visibility' => 'private'], (int) $this->owner->id);
        $this->access->flush();

        $tasks->create((int) $open->id, ['title' => 'Audit the shared ledger'], (int) $this->owner->id);
        $tasks->create((int) $secret->id, ['title' => 'Audit the confidential ledger'], (int) $this->owner->id);
    }

    public function test_the_owner_sees_both(): void
    {
        $titles = collect($this->search('ledger', $this->owner)['tasks'])->pluck('title')->all();

        $this->assertContains('Audit the shared ledger', $titles);
        $this->assertContains('Audit the confidential ledger', $titles);
    }

    /**
     * ⚠️ CASE IS NOT PART OF WHAT SOMEBODY TYPED. Every search box in this
     * product was written against MySQL's `utf8mb4_unicode_ci`, where `LIKE`
     * ignored case for free; on PostgreSQL it does not, and the three raw
     * `LIKE` fragments this product composes — the search page, My tasks and
     * every board toolbar all go through the same one — quietly became
     * case-sensitive in the port. `ledger` finding nothing titled `Ledger`
     * reads as "search is broken", and the reader has no way to guess why.
     * {@see \App\Support\LikeSearch::operator()}.
     */
    public function test_a_search_ignores_case_the_way_every_reader_expects(): void
    {
        $titles = collect($this->search('AUDIT the SHARED', $this->owner)['tasks'])->pluck('title')->all();

        $this->assertContains('Audit the shared ledger', $titles);
    }

    /**
     * ⚠️ The one that matters. Having the module is not having the space.
     */
    public function test_a_private_spaces_titles_never_reach_somebody_outside_it(): void
    {
        $props = $this->search('ledger', $this->outsider);
        $titles = collect($props['tasks'])->pluck('title')->all();

        $this->assertContains('Audit the shared ledger', $titles);
        $this->assertNotContains('Audit the confidential ledger', $titles);
        // ⚠️ THE WHOLE PAGE, not only the task titles — the private board's
        // OWN name (its taskGroups heading) must never reach the wire either.
        $this->assertStringNotContainsString('Secret', (string) json_encode($props));
    }

    /**
     * An empty term lists nothing: running the query would put every space's
     * work on one page by accident, which is a disclosure decision made by
     * omission.
     */
    public function test_an_empty_search_returns_no_rows_at_all(): void
    {
        $props = $this->actingAs($this->owner)->get('/search')->assertStatus(200)->inertiaProps();

        $this->assertSame('prompt', $props['state']);
        $this->assertSame([], $props['tasks']);
    }

    public function test_the_page_survives_a_search_that_matches_nothing(): void
    {
        $props = $this->search('zzzznothing', $this->owner);

        $this->assertSame([], $props['tasks']);
    }

    /**
     * ⚠️ A TASK THAT IS ON NO BOARD IS EITHER GONE FOR GOOD OR IN THE BIN, and
     * this is the only screen that can say so. The offer carries the term, so
     * the trip does not cost the reader the words they already typed —
     * TrashController reads the same `q`.
     */
    public function test_a_fruitless_search_offers_the_bin_and_carries_the_term(): void
    {
        $props = $this->search('zzzznothing', $this->owner);

        // ⚠️ PINNED ON THE PROP, not the markup. Every page in the product
        // still carries the quick modal's own link to the bin — this is what
        // only the EMPTY STATE offers: a link with the term already in it.
        $this->assertSame('empty', $props['state']);
        $this->assertSame('/trash?q=zzzznothing', $props['empty']['binHref']);
    }

    /**
     * ⚠️ AND ONLY THERE. Under a page of results the offer is furniture, and a
     * link to the bin beside work that was found says the wrong thing about the
     * work that was found.
     */
    public function test_the_bin_is_not_offered_over_a_page_of_results(): void
    {
        $props = $this->search('ledger', $this->owner);

        $this->assertContains('Audit the shared ledger', collect($props['tasks'])->pluck('title')->all());
        $this->assertSame('results', $props['state']);
        $this->assertNull($props['empty']);
    }

    /**
     * The quick box makes the same offer. Its results are built in the
     * browser, so what the server can be held to is that the way out is
     * SHIPPED to it.
     *
     * ⚠️ THIS ASKED THE SAME QUESTION OF RAW HTML UNTIL ROUND 4b-i, and the
     * markup it read is gone: `app.partials.search-modal` was deleted when the
     * overlay became React. `data-search-bin` and `data-hint-said` were the
     * Blade's own spellings of "there is a link to the bin, and writing the
     * sentence beside it cannot delete it" — a React tree cannot lose the link
     * by writing the sentence, because it renders both, so what is left for
     * the server to be held to is that the two travel at all. They ride on the
     * shared `chrome` prop; {@see \App\Services\SearchChrome}.
     */
    public function test_the_quick_box_carries_the_same_way_out(): void
    {
        $response = $this->actingAs($this->owner)->get('/search')->assertStatus(200);

        // ⚠️ THE PAGE IS INERTIA NOW (work surfaces page 6) — pinned directly
        // rather than assumed, since the bundle below belongs to the SHARED
        // chrome prop and would pass whether or not the crossing happened.
        $response->assertInertia(fn (\Inertia\Testing\AssertableInertia $page) => $page
            ->component('App/Search')
            ->where('chrome.dialogs.search.urls.trash', route('app.trash', absolute: false))
            ->where('chrome.dialogs.search.labels.noResultsTrash', __('app.no_results_trash'))
            // ⚠️ AND BOTH EMPTY SENTENCES, which is the other half of what the
            // markup used to carry in two `data-template` attributes: the
            // browser picks between them on whether anything but the term is
            // narrowing, and fills `:term` once an answer has arrived.
            ->where('chrome.dialogs.search.labels.noResults', __('app.no_results'))
            ->where('chrome.dialogs.search.labels.noResultsNarrowed', __('app.no_results_narrowed')));
    }

    /**
     * ⚠️ THE MODAL IS THE SAME SEARCH. It opens over whatever page the reader
     * is on, which is exactly the shape a second implementation takes — so the
     * endpoint behind it runs the page's own query, and the disclosure rule
     * has to be shown to hold on both.
     */
    public function test_the_modal_answers_with_the_same_scope_as_the_page(): void
    {
        $mine = $this->results('ledger', $this->owner);

        $this->assertSame(
            ['Audit the confidential ledger', 'Audit the shared ledger'],
            collect($mine['results'])->pluck('title')->sort()->values()->all()
        );

        $theirs = $this->results('ledger', $this->outsider);

        $this->assertSame(
            ['Audit the shared ledger'],
            collect($theirs['results'])->pluck('title')->all(),
            'A private space title reached somebody outside it.'
        );
    }

    /**
     * A result has to land ON the task: the modal is opened mid-question, and
     * a link to the board it lives on answers a different one.
     */
    public function test_a_result_carries_the_modules_stable_link_to_the_task(): void
    {
        $result = $this->results('shared ledger', $this->owner)['results'][0];

        $this->assertMatchesRegularExpression('~^/items/\d+/open$~', $result['url']);
        $this->assertSame('Open', $result['space']);
    }

    /**
     * The same omission the page makes, for the same reason — a modal opened by
     * accident must not list the whole workspace's work.
     */
    public function test_the_modal_refuses_an_empty_term_too(): void
    {
        $this->assertSame([], $this->results('', $this->owner)['results']);
    }

    /**
     * ⚠️ THE MODAL'S ROWS CARRY THE MENU NOW, and these two fields are what the
     * menu is drawn from: `task_type` chooses between "Mark complete" and the
     * three outcomes of an approval, and `can_edit` decides whether the
     * edit-level rows are offered at all. Without them the overlay's rows would
     * fall back to the page BEHIND the box — which is a different board, or no
     * board — and the panel would offer acts the endpoints then refuse.
     *
     * ⚠️ AND `can_edit` IS PRESENTATION, NEVER THE GATE. Each endpoint refuses
     * on its own; this is only what stops the menu offering what it cannot do.
     */
    public function test_a_modal_result_says_what_the_reader_may_do_with_it(): void
    {
        $result = $this->results('shared ledger', $this->owner)['results'][0];

        $this->assertTrue($result['can_edit']);
        $this->assertSame('task', $result['task_type']);
    }

    /**
     * ⚠️ PER READER, which is the whole reason it is sent rather than assumed.
     * The modal opens over every screen in the product and its list spans every
     * board the reader belongs to, so there is no single answer the page could
     * have declared once.
     */
    public function test_a_reader_who_may_only_look_is_told_so(): void
    {
        // ⚠️ A BOARD VIEWER, WHICH IS THE ONLY VIEWER LEFT. This asked for an
        // admin holding `module_tasks_view` without `module_tasks_edit` — a
        // half-state this product does not have, since `Directory::editorIds()`
        // answers the viewers. What still decides `can_edit` on a result is the
        // role on the board it came from.
        $viewer = $this->admin('viewer', []);

        app(\App\Services\TaskSpaceService::class)->addMember(
            \App\Models\Space::findOrFail($this->openId),
            (int) $viewer->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();
        $this->access->flush();

        $result = $this->results('shared ledger', $viewer)['results'][0];

        $this->assertSame('Audit the shared ledger', $result['title']);
        $this->assertFalse($result['can_edit']);
    }

    /**
     * The kind travels as `task_type` and not as `kind`, which is already taken
     * by "task / note / file" one field up — the two answer different
     * questions, and one name for both is how a milestone comes to be drawn
     * with a note's badge.
     */
    public function test_the_row_kind_and_the_task_kind_are_separate_fields(): void
    {
        $result = $this->results('shared ledger', $this->owner)['results'][0];

        $this->assertSame('task', $result['kind']);
        $this->assertArrayHasKey('task_type', $result);
    }

    /**
     * ⚠️ A1's fix, pinned. `filterPanel()` used to put only the
     * covered-but-undrawn dimensions into `apply.hidden`, so the container's
     * `{...kept(hidden), ...changed}` merge (`Search.tsx`'s `onApplyFilters`)
     * dropped every dimension the panel was DRAWING that the reader had not
     * just touched — changing Priority silently cleared Assignee. `hidden`
     * has to carry every dimension that is set, drawn or not, because it is
     * standing in for a `<form>` submit, which sends every field's value
     * whether or not the reader touched it this time.
     */
    public function test_changing_one_drawn_filter_does_not_drop_another(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/search?' . http_build_query([
                'q' => 'ledger',
                'assignee' => (string) $this->owner->id,
                'priority' => 'high',
            ]))
            ->assertStatus(200)
            ->inertiaProps();

        $hidden = collect($props['filters']['apply']['hidden'])->keyBy('name');

        $this->assertSame(
            (string) $this->owner->id,
            $hidden['assignee']['value'] ?? null,
            'Assignee must ride along in apply.hidden even though the panel draws it.'
        );
        $this->assertSame(
            'high',
            $hidden['priority']['value'] ?? null,
            'Priority must ride along in apply.hidden even though the panel draws it.'
        );
        $this->assertSame('ledger', $hidden['q']['value'] ?? null);
    }

    /**
     * ⚠️ THE WORD AND THE TONE ARE ONE CHIP. A result's `due.text` is
     * {@see \App\Services\DueLabel}'s word, said on the reader's own day
     * (`$readerNow`, threaded into `SearchScreen::taskRow()` for exactly that
     * reason); `due.tone` was `Task::isOverdue()`'s old `Carbon::today()` —
     * the SERVER's day, which is the STORAGE zone. So a row due on the
     * reader's own day read "Today" in an `overdue` tone for every reader
     * whose date is not UTC's.
     *
     * ⚠️ AND ONLY A ZONE-CARRYING CLOCK CAN SEE IT. `phpunit.xml` pins
     * `PIJU_TIMEZONE=UTC` and nothing sets `users.timezone`, so a fake
     * answering UTC for everybody puts the reader and the server on one day
     * — the one input under which the old code was right. Four real zones,
     * two either side of UTC.
     */
    public function test_a_results_due_word_and_its_tone_agree_on_the_readers_day(): void
    {
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        // bindClock() reads '09:00' IN each zone below, so every reader is on
        // 2026-09-15 locally however far their UTC date has drifted.
        $tasks->create($this->openId, [
            'title' => 'Ledger review due on the reader\'s own day',
            'due_date' => '2026-09-15',
        ], (int) $this->owner->id);

        foreach (['America/Los_Angeles', 'America/New_York', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            $row = collect($this->search('reader', $this->owner)['tasks'])
                ->firstWhere('title', 'Ledger review due on the reader\'s own day');

            $this->assertNotNull($row, "the fixture row was not found for a $zone reader.");

            $this->assertSame(
                __('app.when_today'),
                $row['due']['text'],
                "a $zone reader was not told a row due on their own day was due today."
            );

            $this->assertSame(
                'plain',
                $row['due']['tone'],
                "a $zone reader saw an overdue tone under a due chip reading \"{$row['due']['text']}\"."
            );
        }
    }

    /**
     * ⚠️ AND THE TONE STILL MEANS SOMETHING — the fix cannot have been "call
     * nothing late". The day before the reader's own is overdue in every zone,
     * and the word beside it names it yesterday.
     */
    public function test_a_result_the_reader_is_behind_on_still_carries_the_overdue_tone(): void
    {
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $tasks->create($this->openId, [
            'title' => 'Ledger review the reader is behind on',
            'due_date' => '2026-09-14',
        ], (int) $this->owner->id);

        foreach (['America/Los_Angeles', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            $row = collect($this->search('behind', $this->owner)['tasks'])
                ->firstWhere('title', 'Ledger review the reader is behind on');

            $this->assertNotNull($row, "the fixture row was not found for a $zone reader.");
            $this->assertSame(__('app.when_yesterday'), $row['due']['text'], $zone);
            $this->assertSame('overdue', $row['due']['tone'], "a $zone reader was not shown yesterday's work as late.");
        }
    }

    /**
     * A clock that puts every reader in one real zone, at one moment of it —
     * {@see \Tests\Tasks\ReaderDayRequiredTest::bindClock()}'s single-reader
     * shape, and its docblock says at length why the ZONE has to be part of
     * the answer for a test like this to prove anything.
     */
    private function bindReaderZone(string $zone, string $at): void
    {
        $this->app->bind(\App\Contracts\HostClock::class, fn (): \App\Contracts\HostClock => new class ($at, $zone) implements \App\Contracts\HostClock {
            public function __construct(private readonly string $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): \DateTimeZone
            {
                return new \DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): \Carbon\CarbonImmutable
            {
                return \Carbon\CarbonImmutable::parse($this->at, $this->timezoneFor($userId));
            }
        });
    }

    /**
     * @param string $term
     * @param User $as
     * @return array<string, mixed>
     */
    private function results(string $term, User $as): array
    {
        return $this->actingAs($as)
            ->getJson('/search/results?' . http_build_query(['q' => $term]))
            ->assertStatus(200)
            ->json();
    }

    /**
     * ⚠️ RETURNS THE PAGE'S PROPS, NOT RAW HTML — the page answers Inertia
     * now (work surfaces page 6). `inertiaProps()` reads the embedded
     * `data-page` payload off a plain (non-`X-Inertia`) GET exactly as it
     * would off an XHR one.
     *
     * @param string $term
     * @param User $as
     * @return array<string, mixed>
     */
    private function search(string $term, User $as): array
    {
        return $this->actingAs($as)
            ->get('/search?' . http_build_query(['q' => $term]))
            ->assertStatus(200)
            ->inertiaProps();
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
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
}
