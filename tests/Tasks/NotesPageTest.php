<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\RegionPreference;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * `/notes` — the board notes screen (`App/Notes`), now spanning every ACTIVE
 * board the reader can see, across every workspace, rather than one board's
 * own or `/mine`'s span of the reader's own personal boards. Replaces the
 * dedicated index page's own `NotesIndexTest` (deleted) — see
 * dev-docs/2026-09-23-notes-page.md.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=notesmove php vendor/bin/phpunit tests/Tasks/NotesPageTest.php
 */
final class NotesPageTest extends TestCase
{
    private User $reader;

    private int $colleagueId = 0;

    private int $alpha = 0;

    private int $beta = 0;

    private int $gamma = 0;

    private int $alphaTeamSpace = 0;

    private int $alphaPersonalSpace = 0;

    private int $foreignSpace = 0;

    private int $betaTeamSpace = 0;

    private int $archivedSpace = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'notes_page_reader',
            'email' => 'notes.page.reader@example.test',
            'full_name' => 'Notes Page Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'notes_page_colleague',
            'email' => 'notes.page.colleague@example.test',
            'full_name' => 'Notes Page Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->colleagueId = $colleagueId;

        $outsiderId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'notes_page_outsider',
            'email' => 'notes.page.outsider@example.test',
            'full_name' => 'Notes Page Outsider',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: $readerId);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: $readerId);
        // A workspace this reader is not in at all.
        $this->gamma = $provisioner->workspace('Gamma Org', ownerId: $outsiderId);

        $provisioner->addMember($this->alpha, $colleagueId);

        $this->reader = User::findOrFail($readerId);

        $notes = app(TaskNoteService::class);

        // ⚠️ visibleSpaceIds() CACHES BY ADMIN ID — flush() between writes so a
        // board created after the first check is not invisible to the next.
        $write = function (int $spaceId, string $title, int $actorId) use ($notes): void {
            app(TaskAccessService::class)->flush();
            $notes->create($spaceId, ['title' => $title, 'body' => ''], $actorId);
        };

        // ---- Alpha: a TEAM board and the reader's own personal board.
        TenantContext::apply([$this->alpha], $this->alpha);

        $this->alphaTeamSpace = $this->makeSpace('Marketing', $readerId);
        $this->addMember($this->alphaTeamSpace, $readerId, SpaceMember::ROLE_OWNER);
        $write($this->alphaTeamSpace, 'Alpha team note', $readerId);

        $this->alphaPersonalSpace = (int) app(\App\Services\TaskSpaceService::class)->personalFor($readerId)->id;
        $write($this->alphaPersonalSpace, 'Alpha personal note', $readerId);

        // A private board in the SAME workspace the reader does not sit on —
        // proves the span asks the board's own access, not "in the workspace".
        $this->foreignSpace = $this->makeSpace('Colleague only', $colleagueId);
        $this->addMember($this->foreignSpace, $colleagueId, SpaceMember::ROLE_OWNER);
        $write($this->foreignSpace, 'Not for the reader', $colleagueId);

        // ---- Beta: a second workspace, a team board, and an archived one.
        TenantContext::apply([$this->beta], $this->beta);

        $this->betaTeamSpace = $this->makeSpace('Ops', $readerId);
        $this->addMember($this->betaTeamSpace, $readerId, SpaceMember::ROLE_OWNER);
        $write($this->betaTeamSpace, 'Beta team note', $readerId);

        $this->archivedSpace = $this->makeSpace('Old project', $readerId);
        $this->addMember($this->archivedSpace, $readerId, SpaceMember::ROLE_OWNER);
        $write($this->archivedSpace, 'Archived note', $readerId);
        DB::table('spaces')->where('id', $this->archivedSpace)->update(['archived_at' => now()]);

        // ---- Gamma: a workspace the reader is not in at all.
        TenantContext::apply([$this->gamma], $this->gamma);

        $gammaSpace = $this->makeSpace('Somebody else entirely', $outsiderId);
        $this->addMember($gammaSpace, $outsiderId, SpaceMember::ROLE_OWNER);
        $write($gammaSpace, 'Never this reader', $outsiderId);

        app(TaskAccessService::class)->flush();
    }

    private function makeSpace(string $name, int $ownerId): int
    {
        return (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $ownerId,
            'created_by' => $ownerId,
            'updated_by' => $ownerId,
            'icon' => 'fas fa-star',
            'color' => '#123456',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function addMember(int $spaceId, int $userId, string $role): void
    {
        DB::table('space_members')->insert([
            'space_id' => $spaceId,
            'user_id' => $userId,
            'role' => $role,
            'created_by' => $userId,
            'created_at' => now(),
        ]);
    }

    private function asReader()
    {
        return $this->actingAs($this->reader)->withSession(['active_tenant_id' => $this->alpha]);
    }

    /** `assertInertia()`'s `where()` hands nested props back as Collections. */
    private static function rows($value): array
    {
        return json_decode(json_encode($value), true);
    }

    /** Every note title drawn across every shelf/group on the page. */
    private static function titlesIn($groups): array
    {
        $titles = [];

        foreach (self::rows($groups) as $group) {
            foreach ($group['rows'] as $row) {
                $titles[] = $row['title'];
            }
        }

        sort($titles);

        return $titles;
    }

    public function test_it_spans_every_workspace_and_excludes_a_foreign_board(): void
    {
        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page
                ->component('App/Notes')
                ->where('list.groups', function ($groups): bool {
                    $titles = self::titlesIn($groups);

                    return in_array('Alpha team note', $titles, true)
                        && in_array('Alpha personal note', $titles, true)
                        && in_array('Beta team note', $titles, true)
                        && !in_array('Not for the reader', $titles, true)
                        && !in_array('Never this reader', $titles, true);
                })
        );
    }

    public function test_archived_spaces_are_excluded(): void
    {
        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page->where(
                'list.groups',
                fn ($groups) => !in_array('Archived note', self::titlesIn($groups), true)
            )
        );
    }

    public function test_rows_carry_a_board_label(): void
    {
        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page->where('list.groups', function ($groups): bool {
                foreach (self::rows($groups) as $group) {
                    foreach ($group['rows'] as $row) {
                        if ($row['title'] === 'Alpha team note') {
                            return $row['workspace'] === 'Alpha Org · Marketing';
                        }
                    }
                }

                return false;
            })
        );
    }

    public function test_nq_narrows_the_list(): void
    {
        $this->asReader()->get('/notes?nq=beta')->assertInertia(
            fn (AssertableInertia $page) => $page->where(
                'list.groups',
                fn ($groups) => self::titlesIn($groups) === ['Beta team note']
            )
        );
    }

    public function test_the_lens_narrows_to_one_workspace(): void
    {
        $this->asReader()->get('/notes?workspace=' . $this->beta)->assertInertia(
            fn (AssertableInertia $page) => $page->where('list.groups', function ($groups): bool {
                $titles = self::titlesIn($groups);

                return $titles === ['Beta team note'];
            })
        );
    }

    /**
     * The composer offers only boards the reader may EDIT — a board they can
     * only VIEW must be absent, even though it is in the visible span.
     */
    public function test_the_composer_offers_only_editable_boards(): void
    {
        $viewerOnlyId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'notes_page_viewer_only',
            'email' => 'notes.page.viewer.only@example.test',
            'full_name' => 'Notes Page Viewer Only',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::apply([$this->alpha], $this->alpha);

        $viewOnly = $this->makeSpace('Read only for me', $viewerOnlyId);
        $this->addMember($viewOnly, $viewerOnlyId, SpaceMember::ROLE_OWNER);
        $this->addMember($viewOnly, (int) $this->reader->id, SpaceMember::ROLE_VIEWER);

        app(TaskAccessService::class)->flush();

        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page->where('compose.boards', function ($boards) use ($viewOnly): bool {
                $ids = array_column(self::rows($boards), 'id');

                return in_array($this->alphaTeamSpace, $ids, true)
                    && in_array($this->betaTeamSpace, $ids, true)
                    && !in_array($viewOnly, $ids, true);
            })
        );
    }

    /**
     * The grouped picker's own three fields — `workspace`, `tenantId`,
     * `personal` — never a flattened "Workspace · Space" string. The reader's
     * personal board carries no heading and no grouping key; the two team
     * boards each carry their own workspace's name and tenant id.
     */
    public function test_the_composer_boards_carry_workspace_tenant_and_personal_for_the_grouped_picker(): void
    {
        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page->where('compose.boards', function ($boards) {
                $byId = [];

                foreach (self::rows($boards) as $entry) {
                    $byId[$entry['id']] = $entry;
                }

                $personal = $byId[$this->alphaPersonalSpace] ?? null;
                $alphaTeam = $byId[$this->alphaTeamSpace] ?? null;
                $betaTeam = $byId[$this->betaTeamSpace] ?? null;

                return $personal !== null && $alphaTeam !== null && $betaTeam !== null
                    && $personal['personal'] === true && $personal['workspace'] === null && $personal['tenantId'] === null
                    && $alphaTeam['personal'] === false && $alphaTeam['workspace'] === 'Alpha Org' && $alphaTeam['tenantId'] === $this->alpha
                    && $betaTeam['personal'] === false && $betaTeam['workspace'] === 'Beta Org' && $betaTeam['tenantId'] === $this->beta;
            })
        );
    }

    public function test_create_via_the_composer_redirects_to_notes_with_the_note_selected(): void
    {
        $response = $this->asReader()->get('/notes');

        $createUrl = null;

        $response->assertInertia(function (AssertableInertia $page) use (&$createUrl): void {
            $page->where('compose.boards', function ($boards) use (&$createUrl): bool {
                foreach (self::rows($boards) as $entry) {
                    if ($entry['id'] === $this->alphaTeamSpace) {
                        $createUrl = $entry['url'];
                    }
                }

                return true;
            });
        });

        $this->assertNotNull($createUrl);

        $created = $this->asReader()->postJson($createUrl, ['title' => 'From the notes composer']);
        $created->assertOk();
        $noteId = $created->json('note_id');

        $this->assertDatabaseHas('notes', [
            'space_id' => $this->alphaTeamSpace,
            'title' => 'From the notes composer',
        ]);

        // ⚠️ THE NON-JS FALLBACK — `store()` without an `Accept: json` header
        // — answers with a real redirect. `readingPath()`'s rule is the
        // reader's OWN personal boards → `/notes`, every other board → its
        // own numbered path — a TEAM board (this one) stays on its board.
        $formCreated = $this->asReader()->post(SpacePath::for($this->alphaTeamSpace) . '/notes', ['title' => 'Form posted']);
        $formCreated->assertRedirect();
        $this->assertStringContainsString(SpacePath::for($this->alphaTeamSpace), $formCreated->headers->get('Location') ?? '');

        $this->assertNotNull($noteId);
    }

    public function test_a_write_on_the_readers_own_personal_board_comes_back_to_notes(): void
    {
        $formCreated = $this->asReader()->post(
            SpacePath::for($this->alphaPersonalSpace) . '/notes',
            ['title' => 'Personal form posted']
        );

        $formCreated->assertRedirect();
        $this->assertStringContainsString('/notes', $formCreated->headers->get('Location') ?? '');
    }

    public function test_mine_view_notes_redirects_to_notes_keeping_other_query(): void
    {
        $this->asReader()->get('/mine?view=notes&nq=beta')
            ->assertRedirect('/notes?nq=beta');
    }

    public function test_my_tasks_strip_has_no_notes_tab(): void
    {
        $this->asReader()->get('/mine?view=files')->assertInertia(
            fn (AssertableInertia $page) => $page->where('tabs.items', function ($items): bool {
                foreach (self::rows($items) as $item) {
                    if ($item['key'] === 'notes') {
                        return false;
                    }
                }

                return true;
            })
        );
    }

    public function test_board_page_notes_view_still_has_its_switcher(): void
    {
        $path = SpacePath::for($this->alphaTeamSpace, 'Marketing');

        $this->asReader()->get($path . '?view=notes')->assertInertia(
            fn (AssertableInertia $page) => $page
                ->component('App/Notes')
                ->has('tabs.items')
                ->where('tabs.items', function ($items): bool {
                    $keys = array_column(self::rows($items), 'key');

                    return in_array('notes', $keys, true) && in_array('board', $keys, true);
                })
        );
    }

    /**
     * ⚠️ THE CEILING IS PER BOARD — {@see \App\Services\TaskNoteService::pinnedFor()}'s
     * own fix round. 24 pins split 12/12 across two boards, each under the
     * 20-per-board `PINNED_CEILING`, must ALL survive: a single shared
     * `LIMIT 20` across the whole span would drop four of them. Ported from
     * the deleted `NotesIndexTest::test_more_than_twenty_pinned_notes_across_spaces_all_survive`.
     */
    public function test_more_than_twenty_pinned_notes_across_boards_all_survive(): void
    {
        $notes = app(TaskNoteService::class);
        $expected = [];

        TenantContext::apply([$this->alpha], $this->alpha);

        for ($i = 1; $i <= 12; $i++) {
            app(TaskAccessService::class)->flush();
            $note = $notes->create($this->alphaTeamSpace, ['title' => "Alpha pin {$i}"], (int) $this->reader->id);
            $notes->pin($note, true, (int) $this->reader->id);
            $expected[] = "Alpha pin {$i}";
        }

        TenantContext::apply([$this->beta], $this->beta);

        for ($i = 1; $i <= 12; $i++) {
            app(TaskAccessService::class)->flush();
            $note = $notes->create($this->betaTeamSpace, ['title' => "Beta pin {$i}"], (int) $this->reader->id);
            $notes->pin($note, true, (int) $this->reader->id);
            $expected[] = "Beta pin {$i}";
        }

        sort($expected);

        $this->asReader()->get('/notes')->assertInertia(function (AssertableInertia $page) use ($expected): void {
            $page->where('list.pinned.rows', function ($rows) use ($expected): bool {
                $titles = array_column(self::rows($rows), 'title');
                sort($titles);

                foreach ($expected as $title) {
                    if (!in_array($title, $titles, true)) {
                        return false;
                    }
                }

                return true;
            });
        });
    }

    public function test_a_note_on_a_personal_board_offers_the_share_control(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        $noteId = (int) DB::table('notes')->where('title', 'Alpha personal note')->value('id');

        $this->asReader()->get('/notes?note=' . $noteId)->assertInertia(
            fn (AssertableInertia $page) => $page->where('pane.note.canShare', true)
        );
    }

    public function test_a_shared_personal_note_is_served_at_its_address(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        $noteId = (int) DB::table('notes')->where('title', 'Alpha personal note')->value('id');

        $answer = $this->asReader()
            ->postJson('/notes/' . $noteId . '/share', ['title' => 'A handover'])
            ->assertOk()
            ->json();

        $address = $answer['share']['url'];
        $this->assertMatchesRegularExpression('#/n/[a-f0-9]{64}$#', $address);

        // ⚠️ NO SESSION, NO WORKSPACE, NO TENANT CONTEXT — `/n/{token}` renders
        // as the publisher, and a personal board is an ordinary space to it.
        $this->get(parse_url($address, PHP_URL_PATH))->assertOk()->assertSee('A handover', false);
    }

    /**
     * ⚠️ THE PANEL BELONGS TO THE AUTHOR, NOT THE STRANGER WHO READ THE PAGE.
     * `NoteShareController::payload()`'s `lastSeenSaid` used to resolve
     * through `Formatter::whenFor()` — the LOCALE-only clock a public
     * page's own {@see \App\Http\Controllers\PublicNoteController} is right
     * to use (D11) — rather than this signed-in author's own stored clock
     * preference. An author who explicitly chose 24h must see 24h here even
     * though the ambient `en` locale would auto-resolve 12h.
     */
    public function test_the_share_panels_last_seen_line_is_the_authors_own_clock(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        $noteId = (int) DB::table('notes')->where('title', 'Alpha personal note')->value('id');

        app(RegionPreference::class)->remember(
            (int) $this->reader->id,
            RegionPreference::WEEK_MONDAY,
            RegionPreference::FORMAT_24H
        );

        $this->asReader()->postJson('/notes/' . $noteId . '/share', ['title' => 'A handover'])->assertOk();

        DB::table('published_notes')->where('note_id', $noteId)->update([
            'last_viewed_at' => Carbon::create(2026, 9, 25, 14, 30, 0, 'UTC'),
        ]);

        $answer = $this->asReader()
            ->postJson('/notes/' . $noteId . '/share', ['title' => 'A handover'])
            ->assertOk()
            ->json();

        $this->assertSame(
            __('app.publish_last_seen', ['when' => '25 Sep 2026, 14:30']),
            $answer['share']['lastSeenSaid']
        );
    }

    public function test_the_personal_board_itself_still_cannot_be_published(): void
    {
        $this->asReader()
            ->postJson('/spaces/' . $this->alphaPersonalSpace . '/publish', [])
            ->assertStatus(422);
    }

    public function test_dragging_is_off_across_the_span_and_says_so(): void
    {
        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('drag.on', false)
                ->where('drag.notice', __('app.notes_spanned_no_drag'))
        );
    }

    /**
     * ⚠️ NOT "ANY OTHER BOARD" ANY MORE — the fix round's correction. Pin and
     * delete are WRITES; a row from a board the reader can only VIEW offers
     * neither, only `postit` (read). A row from a board they CAN edit (but
     * that is not the write board) keeps the reduced-but-still-writable set.
     */
    public function test_a_row_from_a_view_only_board_offers_only_the_postit(): void
    {
        // ⚠️ THE COLLEAGUE FROM setUp(), NOT A FRESH USER — a bare inserted
        // row has no module grant at all, and `create()` refuses a writer
        // with none; the colleague is already provisioned as an Alpha member.
        TenantContext::apply([$this->alpha], $this->alpha);

        $viewOnly = $this->makeSpace('View only for me', $this->colleagueId);
        $this->addMember($viewOnly, $this->colleagueId, SpaceMember::ROLE_OWNER);
        $this->addMember($viewOnly, (int) $this->reader->id, SpaceMember::ROLE_VIEWER);

        app(TaskAccessService::class)->flush();
        app(TaskNoteService::class)->create($viewOnly, ['title' => 'Seen but not edited', 'body' => ''], $this->colleagueId);

        $this->asReader()->get('/notes')->assertInertia(
            fn (AssertableInertia $page) => $page->where('list.groups', function ($groups): bool {
                foreach (self::rows($groups) as $group) {
                    foreach ($group['rows'] as $row) {
                        if ($row['title'] === 'Seen but not edited') {
                            return $row['offers'] === 'postit';
                        }
                    }
                }

                return false;
            })
        );
    }

    /**
     * A row from another board the reader EDITS keeps the note's own acts: the
     * editor's ⋯ offers them there. A day note never offers `space`, on any
     * board — the move refuses it, and the row is all the menu reads.
     */
    public function test_a_row_from_another_editable_board_offers_duplicate_move_and_convert(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        app(TaskNoteService::class)->create($this->alphaTeamSpace, ['title' => 'Alpha team day', 'body' => ''], (int) $this->reader->id);
        DB::table('notes')->where('title', 'Alpha team day')->update(['journal_day' => '2026-10-30']);
        DB::table('notes')->where('title', 'Alpha personal note')->update(['journal_day' => '2026-10-29']);

        $offers = [];
        foreach (self::rows($this->asReader()->get('/notes')->inertiaProps('list.groups')) as $group) {
            foreach ($group['rows'] as $row) {
                $offers[$row['title']] = $row['offers'];
            }
        }

        $this->assertSame('postit pin delete duplicate space totask', $offers['Alpha team note']);
        $this->assertSame('postit pin delete duplicate totask', $offers['Alpha team day']);
        $this->assertNotNull($offers['Alpha personal note'], 'silence would mean every act, the move among them');
        $this->assertStringNotContainsString('space', (string) $offers['Alpha personal note']);
    }

    public function test_the_open_note_says_which_board_it_is_on(): void
    {
        TenantContext::apply([$this->beta], $this->beta);
        $noteId = (int) DB::table('notes')->where('title', 'Beta team note')->value('id');

        $this->asReader()->get('/notes?note=' . $noteId)->assertInertia(
            fn (AssertableInertia $page) => $page->where('pane.note.workspace', 'Beta Org · Ops')
        );
    }

    /**
     * ⚠️ UNDER A PILL WITH NO PERSONAL BOARD THERE, THE FIRST EDITABLE SPAN
     * BOARD ANCHORS — item 4c's fix. A create posts to THAT board, not to
     * whatever the active workspace happens to be.
     */
    public function test_a_create_under_a_pill_posts_to_that_workspaces_board(): void
    {
        $this->asReader()->get('/notes?workspace=' . $this->beta . '&new=1')->assertInertia(
            fn (AssertableInertia $page) => $page->where(
                'pane.editor.createUrl',
                SpacePath::for($this->betaTeamSpace) . '/notes'
            )
        );
    }

    /**
     * 117 unfiled notes on Beta's board (120 with the three from setUp) and 60
     * on a shelf there. Titles repeat, `created_at` is sometimes null and the
     * editor varies, so every sort has ties to break.
     */
    private function seedShelves(): int
    {
        TenantContext::apply([$this->beta], $this->beta);
        $shelf = app(TaskNoteService::class)->createFolder($this->betaTeamSpace, 'Deep shelf', (int) $this->reader->id);
        $rows = [];

        foreach ([[null, 117], [(int) $shelf->id, 60]] as [$folderId, $howMany]) {
            for ($i = 0; $i < $howMany; $i++) {
                $rows[] = [
                    'tenant_id' => $this->beta,
                    'space_id' => $this->betaTeamSpace,
                    'folder_id' => $folderId,
                    'title' => 'Bulk ' . ($i % 7),
                    'rank' => sprintf('m%03d', ($i * 37) % 101),
                    'created_by' => $this->reader->id,
                    'updated_by' => [$this->reader->id, $this->colleagueId, null][$i % 3],
                    'created_at' => $i % 10 === 0 ? null : now()->subMinutes($i % 13),
                    'updated_at' => now()->subMinutes($i % 11),
                ];
            }
        }

        DB::table('notes')->insert($rows);
        app(TaskAccessService::class)->flush();

        return (int) $shelf->id;
    }

    /** @return array<string, array<string, mixed>> The page's groups by key. */
    private function groupsAt(string $query): array
    {
        $groups = $this->asReader()->get('/notes' . $query)->inertiaProps()['list']['groups'];

        return collect(self::rows($groups))->keyBy('key')->all();
    }

    public function test_each_shelf_loads_fifty_and_says_how_many_more(): void
    {
        $shelf = $this->seedShelves();
        $groups = $this->groupsAt('');

        $this->assertCount(50, $groups['unfiled']['rows']);
        $this->assertSame(120, $groups['unfiled']['count']);
        $this->assertSame('Show 50 more', $groups['unfiled']['more']['label']);
        $this->assertCount(50, $groups['folder-' . $shelf]['rows']);
        $this->assertSame(60, $groups['folder-' . $shelf]['count']);
        $this->assertSame('Show 10 more', $groups['folder-' . $shelf]['more']['label']);

        parse_str((string) parse_url($groups['unfiled']['more']['href'], PHP_URL_QUERY), $query);
        $this->assertSame(['unfiled' => '100'], $query['nshow']);
        $this->assertArrayNotHasKey('note', $query);

        // Show more keeps the open note open; a picker still closes it.
        $open = $groups['unfiled']['rows'][0]['id'];
        parse_str((string) parse_url($this->groupsAt('?note=' . $open)['unfiled']['more']['href'], PHP_URL_QUERY), $query);
        $this->assertSame((string) $open, $query['note']);

        // And keeps the composer open.
        parse_str((string) parse_url($this->groupsAt('?new=1')['unfiled']['more']['href'], PHP_URL_QUERY), $query);
        $this->assertSame('1', $query['new'] ?? null);
    }

    public function test_nshow_deepens_one_shelf_and_junk_is_ignored(): void
    {
        $shelf = $this->seedShelves();

        $this->assertCount(100, $this->groupsAt('?nshow[unfiled]=100')['unfiled']['rows']);
        $this->assertCount(120, $this->groupsAt('?nshow[unfiled]=9999')['unfiled']['rows']);
        $this->assertNull($this->groupsAt('?nshow[unfiled]=9999')['unfiled']['more']);

        foreach (['?nshow[unfiled]=abc', '?nshow=5', '?nshow[folder-999999]=200', '?nshow[x]=1', '?nshow[unfiled][]=200', '?nshow[unfiled]=1e999'] as $junk) {
            $groups = $this->groupsAt($junk);
            $this->assertCount(50, $groups['unfiled']['rows'], $junk);
            $this->assertCount(50, $groups['folder-' . $shelf]['rows'], $junk);
        }
    }

    public function test_depth_rides_on_rows_and_more_but_never_on_a_picker_or_the_search(): void
    {
        $this->seedShelves();
        $props = $this->asReader()->get('/notes?nshow[unfiled]=100')->inertiaProps();
        $groups = collect(self::rows($props['list']['groups']))->keyBy('key');
        $query = static function (?string $href): array {
            parse_str((string) parse_url((string) $href, PHP_URL_QUERY), $out);

            return $out;
        };

        $this->assertSame(['unfiled' => '100'], $query($groups['unfiled']['rows'][0]['href'])['nshow'] ?? null);
        $this->assertSame(['unfiled' => '120'], $query($groups['unfiled']['more']['href'])['nshow']);

        $hrefs = [];
        $toolbar = self::rows($props['toolbar']);

        array_walk_recursive($toolbar, static function ($value, $key) use (&$hrefs): void {
            if (in_array($key, ['href', 'clearHref'], true) && is_string($value)) {
                $hrefs[] = $value;
            }
        });

        $this->assertNotEmpty($hrefs);

        foreach ($hrefs as $href) {
            $this->assertArrayNotHasKey('nshow', $query($href), $href);
        }

        foreach ($toolbar['search']['hidden'] as $field) {
            $this->assertStringStartsNotWith('nshow', $field['name']);
        }
    }

    /**
     * @return array<string, array{string}>
     */
    public static function sorts(): array
    {
        return collect(\App\Services\TaskNoteSort::OPTIONS)->mapWithKeys(fn (string $key): array => [$key => [$key]])->all();
    }

    /**
     * ⚠️ ROWS ARE REPLACED, NEVER MERGED: whatever the order, each shelf's
     * loaded rows are the head of that shelf in the full sorted query.
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('sorts')]
    public function test_each_shelf_is_the_head_of_its_shelf_in_the_full_order(string $sortKey): void
    {
        $shelf = $this->seedShelves();
        $sort = \App\Services\TaskNoteSort::from($sortKey);
        $groups = $this->groupsAt($sort->isManual() ? '?nshow[unfiled]=70' : '?nsort=' . $sortKey . '&nshow[unfiled]=70');

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $span = [$this->alphaTeamSpace, $this->alphaPersonalSpace, $this->betaTeamSpace];
        $query = \App\Services\TaskNoteFilters::from([])->scope($span, (int) $this->reader->id)->whereNull('notes.pinned_at');

        if ($sort->isManual()) {
            $query->orderBy('notes.space_id');
        }

        $full = ['unfiled' => [], 'folder-' . $shelf => []];

        foreach ($sort->apply($query)->get() as $note) {
            $full[(int) $note->folder_id === $shelf ? 'folder-' . $shelf : 'unfiled'][] = (int) $note->id;
        }

        $this->assertSame(array_slice($full['unfiled'], 0, 70), array_column($groups['unfiled']['rows'], 'id'));
        $this->assertSame(array_slice($full['folder-' . $shelf], 0, 50), array_column($groups['folder-' . $shelf]['rows'], 'id'));
    }

    public function test_the_span_counts_across_two_workspaces_and_keeps_manual_order_board_major(): void
    {
        $this->seedShelves();
        $unfiled = $this->groupsAt('?nshow[unfiled]=300')['unfiled'];

        $this->assertSame(120, $unfiled['count']);
        $this->assertCount(120, $unfiled['rows']);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $boards = DB::table('notes')->whereIn('id', array_column($unfiled['rows'], 'id'))->pluck('space_id', 'id');
        $order = array_map(static fn (array $row): int => (int) $boards[$row['id']], $unfiled['rows']);
        $sorted = $order;
        sort($sorted);

        $this->assertSame($sorted, $order, 'manual order reads a board at a time');
    }

    public function test_a_shelf_whose_notes_all_sort_late_is_still_drawn(): void
    {
        $shelf = $this->seedShelves();
        TenantContext::apply([$this->beta], $this->beta);
        // Under A→Z every unfiled "Bulk …" sorts before these.
        $late = app(TaskNoteService::class)->createFolder($this->betaTeamSpace, 'Late shelf', (int) $this->reader->id);
        app(TaskNoteService::class)->create($this->betaTeamSpace, ['title' => 'Zz last', 'folder_id' => (int) $late->id], (int) $this->reader->id);
        app(TaskAccessService::class)->flush();

        $groups = $this->groupsAt('?nsort=' . \App\Services\TaskNoteSort::NAME);

        $this->assertSame(['Zz last'], array_column($groups['folder-' . $late->id]['rows'], 'title'));
        $this->assertSame(1, $groups['folder-' . $late->id]['count']);
        $this->assertArrayHasKey('folder-' . $shelf, $groups);
    }

    public function test_the_shelf_stops_at_the_cap_and_says_to_search(): void
    {
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('notes')->insert(array_map(fn (int $i): array => [
            'tenant_id' => $this->beta,
            'space_id' => $this->betaTeamSpace,
            'title' => 'Many ' . $i . ' — a title as long as a real one',
            // A full snippet, so the measured page is a realistic one.
            'body' => str_repeat('Lorem ipsum dolor sit amet. ', 10),
            'created_by' => $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ], range(1, 320)));
        app(TaskAccessService::class)->flush();

        $page = $this->asReader()->get('/notes?nshow[unfiled]=9999');
        $unfiled = collect(self::rows($page->inertiaProps()['list']['groups']))->keyBy('key')['unfiled'];

        $this->assertCount(300, $unfiled['rows']);
        $this->assertSame(323, $unfiled['count']);
        $this->assertSame(['label' => 'Search or filter to see the rest', 'href' => null], $unfiled['more']);

        // The plan's budget: one shelf at the cap measured 185 kB of data-page
        // (2026-10-03), under /mine's 200 kB. Two shelves at the cap are not.
        preg_match('/data-page="([^"]*)"|<script[^>]*data-page[^>]*>(.*?)<\/script>/s', (string) $page->getContent(), $found);
        $bytes = strlen($found[1] ?? '') ?: strlen($found[2] ?? '');
        $this->assertGreaterThan(100_000, $bytes, 'data-page not found');
        $this->assertLessThan(200_000, $bytes);

        // One short of the cap asks for exactly the rest of it.
        $near = collect(self::rows($this->asReader()->get('/notes?nshow[unfiled]=280')->inertiaProps()['list']['groups']))->keyBy('key')['unfiled'];
        $this->assertSame('Show 20 more', $near['more']['label']);
    }
}
