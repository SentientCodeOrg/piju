<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Http\Middleware\RemembersWorkspaceLens;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Models\HabitCheckin;
use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\Google\GoogleEventHides;
use App\Services\HabitService;
use App\Services\JournalFacts;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTrashService;
use App\Services\TenantProvisioner;
use App\Services\WorkspaceRoster;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The daily note, server half (P1 of dev-docs/2026-10-29-daily-note.md): the
 * column and its index, `TaskNoteService::create()`'s journal branch, the two
 * redirecting doors, the composer seed, the lazy header and its facts.
 *
 * The reader's language is pinned to English: this suite renders Italian by
 * default and the assertions below name the English words on purpose.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/JournalTest.php
 */
final class JournalTest extends TestCase
{
    private const DAY = '2026-10-29';

    private User $reader;

    private int $colleagueId = 0;

    private int $alpha = 0;

    private int $beta = 0;

    private int $personal = 0;

    private int $team = 0;

    private TaskAccessService $access;

    private TaskNoteService $notes;

    private TaskService $tasks;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
        $this->travelTo(Carbon::parse(self::DAY . ' 12:00:00', 'UTC'));

        $readerId = $this->person('journal_reader');
        $this->colleagueId = $this->person('journal_colleague');

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: $readerId);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: $readerId);
        $provisioner->addMember($this->alpha, $this->colleagueId);

        $this->reader = User::findOrFail($readerId);
        DB::table('users')->where('id', $readerId)->update(['language_preference' => 'en', 'timezone' => 'UTC']);
        app()->forgetInstance(HostClock::class);
        app()->setLocale('en');

        $this->access = app(TaskAccessService::class);
        $this->notes = app(TaskNoteService::class);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->in($this->alpha);
        $this->personal = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;
        $this->team = (int) app(TaskSpaceService::class)->create(['name' => 'Marketing'], $readerId)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    private function person(string $name): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** Both workspaces are the reader's; the one named is where writes land. */
    private function in(int $tenant): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        TenantContext::actIn($tenant);
        $this->access->flush();
    }

    private function asReader(array $session = [])
    {
        $this->access->flush();

        return $this->actingAs($this->reader)->withSession(['active_tenant_id' => $this->alpha] + $session);
    }

    private function readerId(): int
    {
        return (int) $this->reader->id;
    }

    /** A day note on a board, through the service. @param array<string, mixed> $extra */
    private function journal(int $space, string $day = self::DAY, array $extra = []): Note
    {
        $this->in((int) DB::table('spaces')->where('id', $space)->value('tenant_id'));

        return DB::transaction(fn (): Note => $this->notes->create($space, ['journal_day' => $day] + $extra, $this->readerId()));
    }

    private function template(string $name, string $body, ?int $tenant = null): void
    {
        $this->in($tenant ?? $this->alpha);

        DB::table('note_templates')->insert([
            'tenant_id' => $tenant ?? $this->alpha,
            'name' => $name,
            'title' => 'ignored',
            'body' => $body,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function betaPersonal(): int
    {
        $this->in($this->beta);

        return (int) app(TaskSpaceService::class)->personalFor($this->readerId())->id;
    }

    private function setZone(string $zone): void
    {
        DB::table('users')->where('id', $this->readerId())->update(['timezone' => $zone]);
        app()->forgetInstance(HostClock::class);
    }

    /** @return array<string, mixed> */
    private function props(\Illuminate\Testing\TestResponse $response): array
    {
        return $response->viewData('page')['props'];
    }

    // ---------------------------------------------------------- the doors

    public function test_today_with_no_note_opens_the_composer_for_the_readers_own_day_and_writes_nothing(): void
    {
        // 23:30 UTC on the 28th is already the 29th in Auckland.
        $this->travelTo(Carbon::parse('2026-10-28 23:30:00', 'UTC'));
        $this->setZone('Pacific/Auckland');
        $before = [Note::withTrashed()->count(), NoteFolder::count()];

        $this->asReader()->get('/notes/today')->assertRedirect('/notes?view=notes&new=1&nday=2026-10-29');

        $this->in($this->alpha);
        $this->assertSame($before, [Note::withTrashed()->count(), NoteFolder::count()]);
    }

    public function test_with_no_personal_board_the_door_is_the_bare_notes_page_and_makes_no_board(): void
    {
        $lonely = $this->person('journal_lonely');
        DB::table('tenant_users')->insert(['tenant_id' => $this->alpha, 'user_id' => $lonely, 'role' => 'member', 'created_at' => now(), 'updated_at' => now()]);

        $this->actingAs(User::findOrFail($lonely))->withSession(['active_tenant_id' => $this->alpha])
            ->get('/notes/today')->assertRedirect('/notes?view=notes&new=1&nday=' . self::DAY);

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('spaces')->where('personal_user_id', $lonely)->count());
    }

    public function test_under_a_lens_pill_the_door_carries_the_workspace_as_reading_path_does(): void
    {
        $this->asReader([RemembersWorkspaceLens::SESSION_KEY => $this->beta])->get('/notes/today')
            ->assertRedirect("/notes?workspace={$this->alpha}&view=notes&new=1&nday=" . self::DAY);
    }

    public function test_under_a_lens_pill_with_a_personal_board_there_the_door_leaves_the_lens_alone(): void
    {
        $this->betaPersonal();

        // ⚠️ The board in the LENS's workspace, not whichever personal board comes first: the other would add `?workspace=`.
        $this->asReader([RemembersWorkspaceLens::SESSION_KEY => $this->beta])->get('/notes/today')
            ->assertRedirect('/notes?view=notes&new=1&nday=' . self::DAY);
        $this->asReader([RemembersWorkspaceLens::SESSION_KEY => $this->alpha])->get('/notes/today')
            ->assertRedirect('/notes?view=notes&new=1&nday=' . self::DAY);
    }

    public function test_two_workspaces_each_keep_a_day_note_and_the_door_goes_to_the_oldest(): void
    {
        $betaBoard = $this->betaPersonal();
        $inBeta = $this->journal($betaBoard);
        $inAlpha = $this->journal($this->personal);

        $this->assertTrue($inBeta->wasRecentlyCreated && $inAlpha->wasRecentlyCreated, 'one day note per workspace, not per person');
        $this->assertNotSame($inBeta->id, $inAlpha->id);
        // A rewrite moves the row to the end of the heap: only the id can still say which is oldest.
        $this->in($this->beta);
        DB::table('notes')->where('id', $inBeta->id)->update(['title' => 'Touched']);

        $this->assertSame((int) $inAlpha->id, (int) $this->notes->journalOn($this->readerId(), self::DAY, $this->alpha)->id);
        $this->assertSame((int) $inBeta->id, (int) $this->notes->journalOn($this->readerId(), self::DAY, $this->beta)->id);
        $this->asReader()->get('/notes/today')->assertRedirect('/notes?view=notes&note=' . $inBeta->id);
    }

    public function test_a_day_note_left_behind_in_a_workspace_the_reader_has_left_blocks_nothing(): void
    {
        $betaBoard = $this->betaPersonal();
        $left = $this->journal($betaBoard);

        // The roster keeps the person's notes when they leave; the row is simply hidden from them.
        $this->in($this->beta);
        app(WorkspaceRoster::class)->remove($this->beta, $this->readerId());
        TenantContext::apply([$this->alpha], $this->alpha);
        $this->access->flush();

        $this->assertNull($this->notes->journalOn($this->readerId(), self::DAY), 'hidden by row-level security');

        // The old index counted the hidden row: 23505, a blind re-read, and a 500 for that day for ever.
        $made = DB::transaction(fn (): Note => $this->notes->create($this->personal, ['journal_day' => self::DAY], $this->readerId()));

        $this->assertTrue($made->wasRecentlyCreated);
        $this->asReader()->get('/notes/today')->assertRedirect('/notes?view=notes&note=' . $made->id);
        $this->assertSame(1, DB::connection('pgsql_reporting')->table('notes')->where('tenant_id', $this->beta)->where('id', $left->id)->count());
    }

    public function test_a_live_note_on_any_owned_personal_board_is_the_address_a_binned_one_is_not(): void
    {
        $betaBoard = $this->betaPersonal();
        $note = $this->journal($betaBoard);

        $this->asReader()->get('/notes/today')->assertRedirect('/notes?view=notes&note=' . $note->id);

        $this->in($this->beta);
        $this->notes->delete($note, $this->readerId());

        $this->asReader()->get('/notes/today')->assertRedirect('/notes?view=notes&new=1&nday=' . self::DAY);
    }

    public function test_a_day_that_the_calendar_does_not_have_is_a_404_and_another_day_is_its_own_composer(): void
    {
        $this->asReader()->get('/notes/day/2026-02-30')->assertNotFound();
        $this->asReader()->get('/notes/day/tomorrow')->assertNotFound();
        $this->asReader()->get('/notes/day/2026-10-28')->assertRedirect('/notes?view=notes&new=1&nday=2026-10-28');
    }

    // ------------------------------------------------------- the composer

    public function test_a_day_composer_on_the_readers_own_board_is_seeded_and_sheds_its_filing_controls(): void
    {
        $this->template('Daily', "## Plan\n\n- ");

        $response = $this->asReader()->get('/notes?view=notes&new=1&nday=' . self::DAY);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Notes')
            ->where('pane.kind', 'compose')
            ->where('pane.compose.journal.day', self::DAY)
            ->where('pane.titleDefault', self::DAY)
            ->where('pane.editor.markdown', "## Plan\n\n- ")
            ->where('pane.editor.filing', null)
            ->where('compose', null));

        // ⚠️ `nday` must never ride into a link on the page. The lens pills (`lensNote`, `chrome.rail.lens`) are the
        // builders that re-ask THIS request under another workspace, so they keep it, like `new`, on purpose.
        $props = $this->props($response);
        unset($props['lensNote'], $props['chrome']['rail']['lens']);
        $this->assertStringNotContainsString('nday', json_encode($props, JSON_THROW_ON_ERROR));
    }

    public function test_without_a_template_the_composer_body_is_empty(): void
    {
        $this->asReader()->get('/notes?view=notes&new=1&nday=' . self::DAY)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('pane.editor.markdown', '')->where('pane.titleDefault', self::DAY));
    }

    public function test_on_a_team_board_nday_is_ignored(): void
    {
        $this->asReader()->get(SpacePath::for($this->team) . '?view=notes&new=1&nday=' . self::DAY)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('pane.kind', 'compose')
                ->missing('pane.compose.journal')
                ->where('pane.titleDefault', ''));
    }

    public function test_a_composer_for_a_day_that_already_has_its_note_redirects_to_it(): void
    {
        $note = $this->journal($this->personal);

        $this->asReader()->get('/notes?view=notes&new=1&nday=' . self::DAY)
            ->assertRedirect('/notes?view=notes&note=' . $note->id);
    }

    // ------------------------------------------------------------- create

    public function test_the_first_save_files_the_day_note_and_a_second_composer_gets_the_same_note(): void
    {
        $url = SpacePath::for($this->personal) . '/notes';

        $first = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'one'])->assertOk();
        $first->assertJsonPath('existing', false)->assertJsonPath('title', self::DAY)->assertJsonPath('folder_name', 'Journal');

        $second = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'two'])->assertOk();
        $second->assertJsonPath('existing', true)->assertJsonPath('note_id', $first->json('note_id'));

        $this->in($this->alpha);
        $this->assertSame(1, Note::where('journal_day', self::DAY)->count());
    }

    public function test_a_replay_of_the_same_token_is_not_existing_but_a_second_composer_is(): void
    {
        $url = SpacePath::for($this->personal) . '/notes';

        $first = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'one'])->assertOk();
        $replay = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'one'])->assertOk();

        // The client's OWN create retried: nothing else wrote the note, so its base is not to be reset to a seed.
        $replay->assertJsonPath('existing', false)->assertJsonPath('note_id', $first->json('note_id'));

        $second = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'two'])->assertOk();
        $second->assertJsonPath('existing', true)->assertJsonPath('note_id', $first->json('note_id'));

        // An ordinary note's retry is the same.
        $plain = ['title' => 'Plain', 'client_token' => 'plain'];
        $this->asReader()->postJson($url, $plain)->assertOk()->assertJsonPath('existing', false);
        $this->asReader()->postJson($url, $plain)->assertOk()->assertJsonPath('existing', false);
    }

    public function test_a_lost_race_answers_the_winner_and_leaves_the_callers_transaction_usable(): void
    {
        $winner = $this->journal($this->personal);

        // A service whose first look finds nothing: the other composer commits between that look and the insert.
        $racing = new class($this->access, new TaskNotifier($this->access), new TaskEventRecorder(), $this->tasks) extends TaskNoteService {
            private bool $looked = false;

            public function journalOn(int $actorId, string $day, ?int $tenantId = null): ?Note
            {
                if (!$this->looked) {
                    $this->looked = true;

                    return null;
                }

                return parent::journalOn($actorId, $day, $tenantId);
            }
        };

        $this->in($this->alpha);
        $note = DB::transaction(function () use ($racing): Note {
            $note = $racing->create($this->personal, ['journal_day' => self::DAY, 'client_token' => 'late'], $this->readerId());

            // ⚠️ THE POINT: an insert that failed in THIS transaction would abort it, and this query would throw.
            $this->assertSame(1, Note::where('journal_day', self::DAY)->count());

            return $note;
        });

        $this->assertSame((int) $winner->id, (int) $note->id);
        $this->assertFalse($note->wasRecentlyCreated);
    }

    public function test_an_empty_body_stays_empty_and_an_absent_one_takes_the_template(): void
    {
        $this->template('Daily', 'From the template');
        $url = SpacePath::for($this->personal) . '/notes';

        $empty = $this->asReader()->postJson($url, ['journal_day' => '2026-10-28', 'body' => ''])->assertOk();
        $absent = $this->asReader()->postJson($url, ['journal_day' => '2026-10-27'])->assertOk();

        $this->in($this->alpha);
        $this->assertSame('', (string) Note::findOrFail($empty->json('note_id'))->body);
        $this->assertSame('From the template', Note::findOrFail($absent->json('note_id'))->body);
    }

    public function test_the_template_is_matched_by_the_localised_name_or_daily_and_the_lowest_id_wins(): void
    {
        $this->template('Weekly', 'no');
        $this->template('Giornaliera', 'in italian');
        $this->template('daily', 'in english');

        $this->assertSame('in english', $this->journal($this->personal, '2026-10-20')->body);

        app()->setLocale('it');
        $this->assertSame('in italian', $this->journal($this->personal, '2026-10-21')->body);
    }

    public function test_a_day_note_on_a_team_board_is_a_422_on_the_web_and_in_the_command_api(): void
    {
        $this->asReader()->postJson(SpacePath::for($this->team) . '/notes', ['journal_day' => self::DAY])
            ->assertStatus(422)->assertJsonPath('error', __('api.journal_not_personal'));

        $this->in($this->alpha);
        $this->expectException(TaskRuleViolation::class);
        $this->notes->create($this->team, ['journal_day' => self::DAY], $this->readerId());
    }

    public function test_the_server_files_it_whatever_folder_the_request_names(): void
    {
        $this->in($this->alpha);
        $stray = $this->notes->createFolder($this->personal, 'Elsewhere', $this->readerId());

        $response = $this->asReader()->postJson(SpacePath::for($this->personal) . '/notes', [
            'journal_day' => self::DAY, 'folder_id' => $stray->id, 'folder_new' => 'Brand new',
        ])->assertOk();

        $this->in($this->alpha);
        $this->assertSame('Journal', NoteFolder::findOrFail(Note::findOrFail($response->json('note_id'))->folder_id)->name);
        $this->assertSame(0, NoteFolder::where('name', 'Brand new')->count());
    }

    public function test_the_shelf_follows_a_rename_and_never_makes_a_second(): void
    {
        $first = $this->journal($this->personal);
        $this->notes->renameFolder(NoteFolder::findOrFail($first->folder_id), 'Diario', $this->readerId());

        $next = $this->journal($this->personal, '2026-10-30');

        $this->assertSame((int) $first->folder_id, (int) $next->folder_id);
        $this->assertSame(['Diario'], NoteFolder::inSpace($this->personal)->pluck('name')->all());
    }

    public function test_a_blank_title_is_the_day_and_a_given_one_is_kept(): void
    {
        $this->assertSame(self::DAY, $this->journal($this->personal, self::DAY, ['title' => '   '])->title);
        $this->assertSame('Thursday', $this->journal($this->personal, '2026-10-30', ['title' => 'Thursday'])->title);
    }

    public function test_the_second_composers_next_save_forks_a_copy_and_loses_no_text(): void
    {
        $url = SpacePath::for($this->personal) . '/notes';
        $mine = $this->asReader()->postJson($url, ['journal_day' => self::DAY, 'client_token' => 'a'])->assertOk();
        $this->asReader()->postJson('/notes/' . $mine->json('note_id') . '/update', ['body' => 'First tab typed this'])->assertOk();

        // The second tab became the same note's editor with a baseline of '' and now types.
        $fork = $this->asReader()->postJson('/notes/' . $mine->json('note_id') . '/update', [
            'body' => 'Second tab typed this', 'base' => ['body' => ''],
        ])->assertOk();

        $this->assertNotSame($mine->json('note_id'), $fork->json('note_id'));
        $this->assertSame($mine->json('note_id'), $fork->json('forked_from'));
        $this->in($this->alpha);
        $this->assertSame('Second tab typed this', Note::findOrFail($fork->json('note_id'))->body);
        $this->assertSame('First tab typed this', Note::findOrFail($mine->json('note_id'))->body);
    }

    // ---------------------------------------------------------------- bin

    public function test_a_binned_day_does_not_block_a_new_note_and_restoring_it_beside_a_live_one_makes_it_ordinary(): void
    {
        $binned = $this->journal($this->personal);
        $this->notes->delete($binned, $this->readerId());

        $live = $this->journal($this->personal);
        $this->assertNotSame($binned->id, $live->id);

        $restored = app(TaskTrashService::class)->restoreNote((int) $binned->id, $this->readerId());

        $this->assertNull($restored->journal_day);
        $this->assertNull(Note::findOrFail($binned->id)->deleted_at);
        $this->assertSame(self::DAY, Note::findOrFail($live->id)->journal_day->format('Y-m-d'));
    }

    public function test_a_bulk_restore_with_a_clashing_day_note_does_not_fail(): void
    {
        $binned = $this->journal($this->personal);
        $this->notes->delete($binned, $this->readerId());
        $this->journal($this->personal);

        $result = app(TaskTrashService::class)->restoreMany([], $this->readerId(), [(int) $binned->id]);

        $this->assertSame(1, $result['restored']);
        $this->assertSame(0, $result['skipped']);
    }

    public function test_a_restore_that_loses_the_day_to_a_note_made_after_the_check_comes_back_ordinary(): void
    {
        $binned = $this->journal($this->personal);
        $this->notes->delete($binned, $this->readerId());
        $armed = true;

        // The rival commits after the clash check has answered "none" and before the update runs.
        DB::listen(function ($query) use (&$armed): void {
            if ($armed && str_starts_with($query->sql, 'select exists') && str_contains($query->sql, 'journal_day')) {
                $armed = false;
                $this->journal($this->personal);
            }
        });

        $restored = app(TaskTrashService::class)->restoreNote((int) $binned->id, $this->readerId());

        $this->assertFalse($armed, 'the rival was made between the check and the update');
        $this->assertNull($restored->journal_day);
        $this->assertNull(Note::findOrFail($binned->id)->deleted_at);
        $this->assertSame(1, Note::where('journal_day', self::DAY)->count());
    }

    public function test_a_restore_is_not_blocked_by_the_same_day_in_another_workspace(): void
    {
        $inBeta = $this->journal($this->betaPersonal());
        $this->notes->delete($inBeta, $this->readerId());
        $this->journal($this->personal);

        $restored = app(TaskTrashService::class)->restoreNote((int) $inBeta->id, $this->readerId());

        $this->assertSame(self::DAY, $restored->journal_day->format('Y-m-d'), 'one per workspace, so the day stays');
    }

    public function test_restoring_a_day_note_that_holds_its_day_keeps_the_day(): void
    {
        $binned = $this->journal($this->personal);
        $this->notes->delete($binned, $this->readerId());

        $restored = app(TaskTrashService::class)->restoreNote((int) $binned->id, $this->readerId());

        $this->assertSame(self::DAY, $restored->journal_day->format('Y-m-d'));
    }

    // ---------------------------------------------------------- the header

    public function test_the_header_is_a_top_level_closure_of_the_open_note_and_a_typing_pause_never_asks_for_it(): void
    {
        $note = $this->journal($this->personal);
        $plain = $this->notes->create($this->personal, ['title' => 'Ordinary'], $this->readerId());

        $this->asReader()->get('/notes?view=notes&note=' . $note->id)->assertInertia(fn (AssertableInertia $page) => $page
            ->where('journal.day', self::DAY)
            ->where('journal.prev', '/notes/day/2026-10-28')
            ->where('journal.next', '/notes/day/2026-10-30')
            ->where('journal.labels.prevDay', 'Previous day')
            ->where('journal.facts.day', self::DAY));

        $this->asReader()->get('/notes?view=notes&note=' . $plain->id)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('journal', null));

        $this->asReader()->get('/notes?view=notes&new=1&nday=2026-10-28')
            ->assertInertia(fn (AssertableInertia $page) => $page->where('journal.day', '2026-10-28'));

        $version = (string) (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);
        $partial = fn (string $only) => $this->asReader()->withHeaders([
            'X-Inertia' => 'true',
            'X-Requested-With' => 'XMLHttpRequest',
            'X-Inertia-Partial-Component' => 'App/Notes',
            'X-Inertia-Partial-Data' => $only,
            'X-Inertia-Version' => $version,
        ])->get('/notes?view=notes&note=' . $note->id)->assertOk()->json('props');

        $this->assertArrayNotHasKey('journal', $partial('list,pane.note'), 'the typing pause must not recompute the facts');
        $this->assertSame(self::DAY, $partial('journal')['journal']['day']);
    }

    public function test_a_note_somebody_else_wrote_draws_no_header_of_the_readers(): void
    {
        $note = $this->journal($this->personal);
        DB::table('notes')->where('id', $note->id)->update(['created_by' => $this->colleagueId]);

        $this->asReader()->get('/notes?view=notes&note=' . $note->id)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('journal', null));
    }

    public function test_the_home_card_carries_the_door(): void
    {
        $card = $this->asReader()->get('/')->assertOk();
        $json = json_encode($this->props($card), JSON_THROW_ON_ERROR);

        $this->assertStringContainsString('"journal":{"href":', $json);
        $this->assertStringContainsString("Today's note", str_replace('\\u0027', "'", $json));
    }

    // ---------------------------------------------------------- the facts

    public function test_the_facts_carry_exactly_the_documented_keys(): void
    {
        $facts = JournalFacts::forDay($this->readerId(), self::DAY);

        $this->assertSame(['day', 'priority', 'due', 'done', 'habits', 'blocks', 'meetings'], array_keys($facts));
        $this->assertNull($facts['priority']);

        $this->in($this->alpha);
        $task = $this->tasks->create($this->personal, ['title' => 'Call the printer', 'due_date' => self::DAY], $this->readerId());
        app(TaskDayCloseService::class)->putPriority($this->readerId(), self::DAY, 'Send the update', (int) $task->id);
        $habit = app(HabitService::class)->create($this->readerId(), ['title' => 'Run', 'starts_on' => '2026-10-01']);
        app(TaskTimeBlockService::class)->create($this->readerId(), ['title' => 'Deep work', 'block_date' => self::DAY, 'start_time' => '09:00', 'duration_minutes' => 90]);
        $this->googleEvent('Stand-up', '10:00:00');

        $facts = JournalFacts::forDay($this->readerId(), self::DAY);

        $this->assertSame(['title', 'taskId', 'done'], array_keys($facts['priority']));
        $this->assertSame(['id', 'title', 'done', 'url'], array_keys($facts['due'][0]));
        $this->assertSame(['id', 'name', 'state'], array_keys($facts['habits'][0]));
        $this->assertSame(['title', 'start', 'end', 'taskId'], array_keys($facts['blocks'][0]));
        $this->assertSame(['title', 'start', 'end'], array_keys($facts['meetings'][0]));
        $this->assertSame((int) $habit->id, $facts['habits'][0]['id']);
    }

    public function test_the_priority_draws_a_tick_only_for_a_task_the_reader_may_read(): void
    {
        $this->in($this->alpha);
        $mine = $this->tasks->create($this->personal, ['title' => 'Mine'], $this->readerId());
        $priority = app(TaskDayCloseService::class);
        $priority->putPriority($this->readerId(), self::DAY, 'Do it', (int) $mine->id);

        $this->assertSame(['title' => 'Do it', 'taskId' => (int) $mine->id, 'done' => false], JournalFacts::forDay($this->readerId(), self::DAY)['priority']);

        DB::table('tasks')->where('id', $mine->id)->update(['completed_at' => now()]);
        $this->assertTrue(JournalFacts::forDay($this->readerId(), self::DAY)['priority']['done']);

        // A task on a private board of a colleague's: the sentence stays, the tick does not.
        $private = (int) app(TaskSpaceService::class)->create(['name' => 'Colleague only'], $this->colleagueId)->id;
        $this->access->flush();
        $theirs = $this->tasks->create($private, ['title' => 'Theirs'], $this->colleagueId);
        $priority->putPriority($this->readerId(), self::DAY, 'Chase it', (int) $theirs->id);

        $this->assertSame(['title' => 'Chase it', 'taskId' => null, 'done' => null], JournalFacts::forDay($this->readerId(), self::DAY)['priority']);
    }

    public function test_due_and_done_are_the_plate_and_done_leaves_out_what_is_due(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        // On the plate: an unassigned task on the personal board, and one assigned to the reader on a team board.
        $own = $this->tasks->create($this->personal, ['title' => 'Own, unassigned', 'due_date' => self::DAY], $reader);
        $assigned = $this->tasks->create($this->team, ['title' => 'Assigned', 'due_date' => self::DAY, 'assigned_to' => $reader], $reader);
        // Off it: unassigned on a team board, an approval, a binned task, another day.
        $this->tasks->create($this->team, ['title' => 'Team only', 'due_date' => self::DAY], $reader);
        $approval = $this->tasks->create($this->personal, ['title' => 'Approval', 'due_date' => self::DAY, 'type' => Task::TYPE_APPROVAL], $reader);
        // ...and a finished approval is in neither list, as in core.
        $signedOff = $this->tasks->create($this->personal, ['title' => 'Signed off', 'type' => Task::TYPE_APPROVAL], $reader);
        DB::table('tasks')->whereIn('id', [$approval->id, $signedOff->id])->update(['completed_at' => '2026-10-29 10:00:00+00']);
        $gone = $this->tasks->create($this->personal, ['title' => 'Binned', 'due_date' => self::DAY], $reader);
        $this->tasks->create($this->personal, ['title' => 'Tomorrow', 'due_date' => '2026-10-30'], $reader);
        $this->tasks->delete($gone, $reader);
        // Done today and due today (stays under due, ticked), and done today and not due.
        DB::table('tasks')->where('id', $own->id)->update(['completed_at' => '2026-10-29 08:00:00+00']);
        $shipped = $this->tasks->create($this->personal, ['title' => 'Shipped'], $reader);
        DB::table('tasks')->where('id', $shipped->id)->update(['completed_at' => '2026-10-29 09:00:00+00']);

        $facts = JournalFacts::forDay($reader, self::DAY);

        $due = collect($facts['due'])->pluck('done', 'title')->sortKeys()->all();
        $this->assertSame(['Assigned' => false, 'Own, unassigned' => true], $due);
        $this->assertSame(['Shipped'], array_column($facts['done'], 'title'), 'no approval in Done');
        $this->assertSame("/t/{$shipped->id}", $facts['done'][0]['url']);
        $this->assertContains((int) $assigned->id, array_column($facts['due'], 'id'));
        $this->assertSame("/t/{$assigned->id}", collect($facts['due'])->firstWhere('id', (int) $assigned->id)['url']);
    }

    public function test_a_snoozed_or_parked_task_stays_in_the_record_of_its_day(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        $snoozed = $this->tasks->create($this->personal, ['title' => 'Snoozed', 'due_date' => '2026-10-20'], $reader);
        $parked = $this->tasks->create($this->personal, ['title' => 'Parked', 'due_date' => '2026-10-20'], $reader);
        $now = now();
        DB::table('mine_flags')->insert([
            ['user_id' => $reader, 'task_id' => $snoozed->id, 'snoozed_until' => '2026-11-15', 'created_at' => $now, 'updated_at' => $now],
            ['user_id' => $reader, 'task_id' => $parked->id, 'parked_at' => $now, 'created_at' => $now, 'updated_at' => $now],
        ]);

        $due = array_column(JournalFacts::forDay($reader, '2026-10-20')['due'], 'title');

        $this->assertEqualsCanonicalizing(['Snoozed', 'Parked'], $due);
    }

    public function test_done_is_the_readers_local_day_converted_to_utc(): void
    {
        $this->setZone('Pacific/Auckland');
        $this->in($this->alpha);
        $reader = $this->readerId();
        $stamps = [
            'late on the 28th, local' => '2026-10-28 10:30:00+00',
            'first minute of the 29th' => '2026-10-28 11:00:00+00',
            'last minute of the 29th' => '2026-10-29 10:59:00+00',
            'first minute of the 30th' => '2026-10-29 11:00:00+00',
        ];

        foreach ($stamps as $title => $when) {
            $task = $this->tasks->create($this->personal, ['title' => $title], $reader);
            DB::table('tasks')->where('id', $task->id)->update(['completed_at' => $when]);
        }

        $this->assertEqualsCanonicalizing(
            ['first minute of the 29th', 'last minute of the 29th'],
            array_column(JournalFacts::forDay($reader, '2026-10-29')['done'], 'title')
        );
        $this->assertSame(['late on the 28th, local'], array_column(JournalFacts::forDay($reader, '2026-10-28')['done'], 'title'));
    }

    public function test_habits_are_the_ones_expected_that_day_with_one_state_each(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        $habits = app(HabitService::class);
        $make = fn (string $title, array $extra = []) => $habits->create($reader, ['title' => $title, 'starts_on' => '2026-10-01'] + $extra);
        $kept = $make('Kept');
        $missed = $make('Missed');
        $skipped = $make('Skipped');
        $goal = $make('Goal', ['goal_kind' => 'count', 'goal_target' => 3]);
        $monday = $make('Mondays', ['schedule' => ['days' => [1]]]);
        $archived = $make('Archived');
        DB::table('habits')->where('id', $archived->id)->update(['archived_at' => now()]);

        foreach ([[$kept, 1, false], [$skipped, 0, true], [$goal, 2, false]] as [$habit, $amount, $skip]) {
            HabitCheckin::create(['habit_id' => $habit->id, 'user_id' => $reader, 'day' => self::DAY, 'amount' => $amount, 'skipped' => $skip, 'created_at' => now()]);
        }

        $states = collect(JournalFacts::forDay($reader, self::DAY)['habits'])->pluck('state', 'name')->all();

        $this->assertSame(['Kept' => 'kept', 'Missed' => 'missed', 'Skipped' => 'skipped', 'Goal' => 'missed'], $states);
        $this->assertSame([], JournalFacts::forDay($reader, '2026-10-30')['habits'], 'a day after today has neither kept nor missed anything');
        $this->assertNotNull($missed->id);
        $this->assertNotNull($monday->id);
    }

    public function test_blocks_and_meetings_come_in_start_order_and_the_same_meeting_twice_is_one(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        $task = $this->tasks->create($this->personal, ['title' => 'Billing page'], $reader);
        $blocks = app(TaskTimeBlockService::class);
        $blocks->create($reader, ['task_id' => (int) $task->id, 'block_date' => self::DAY, 'start_time' => '10:00', 'duration_minutes' => 120]);
        $blocks->create($reader, ['title' => 'Deep work', 'block_date' => self::DAY, 'start_time' => '09:00', 'duration_minutes' => 90]);
        $this->googleEvent('Stand-up', '09:00:00');
        $this->googleEvent('Stand-up', '09:00:00', 'second');
        $this->googleEvent('Offsite', null, 'third');

        $facts = JournalFacts::forDay($reader, self::DAY);

        $this->assertSame([
            ['title' => 'Deep work', 'start' => '09:00', 'end' => '10:30', 'taskId' => null],
            ['title' => 'Billing page', 'start' => '10:00', 'end' => '12:00', 'taskId' => (int) $task->id],
        ], $facts['blocks']);
        $this->assertSame([
            ['title' => 'Offsite', 'start' => null, 'end' => null],
            ['title' => 'Stand-up', 'start' => '09:00', 'end' => '09:30'],
        ], $facts['meetings']);
    }

    public function test_a_meeting_the_reader_muted_is_not_in_the_day(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        $this->googleEvent('Stand-up', '09:00:00');
        $this->googleEvent('Muted', '11:00:00', 'second');
        app(GoogleEventHides::class)->hide($reader, 'evt-Mutedsecond');

        $this->assertSame([
            ['title' => 'Stand-up', 'start' => '09:00', 'end' => '09:30'],
        ], JournalFacts::forDay($reader, self::DAY)['meetings']);
    }

    public function test_every_list_is_capped_and_every_title_is_cut(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();

        for ($i = 0; $i < JournalFacts::CAP + 3; $i++) {
            $this->tasks->create($this->personal, ['title' => str_repeat('x', 190), 'due_date' => self::DAY], $reader);
        }

        $due = JournalFacts::forDay($reader, self::DAY)['due'];

        $this->assertCount(JournalFacts::CAP, $due);
        $this->assertSame(JournalFacts::TITLE, mb_strlen($due[0]['title']));

        // Code points, as core cuts: wide characters are not counted twice.
        $this->tasks->create($this->personal, ['title' => str_repeat('漢', 200), 'due_date' => '2026-10-21'], $reader);
        $wide = JournalFacts::forDay($reader, '2026-10-21')['due'][0]['title'];

        $this->assertSame(JournalFacts::TITLE, mb_strlen($wide));
    }

    public function test_the_header_names_its_neighbours_and_every_label(): void
    {
        $header = JournalFacts::header($this->readerId(), self::DAY);

        $this->assertSame(['day', 'today', 'longDate', 'prev', 'next', 'labels', 'facts'], array_keys($header));
        $this->assertSame(self::DAY, $header['today']);
        $this->assertSame('Thursday 29 October', $header['longDate']);
        $this->assertSame(['/notes/day/2026-10-28', '/notes/day/2026-10-30'], [$header['prev'], $header['next']]);
        $this->assertSame(
            ['prevDay', 'nextDay', 'priority', 'due', 'done', 'habits', 'dayPlan', 'kept', 'missed', 'skipped', 'emptyPast', 'emptyFuture'],
            array_keys($header['labels'])
        );
        $this->assertSame(['Kept', 'Missed', 'Skipped'], [$header['labels']['kept'], $header['labels']['missed'], $header['labels']['skipped']]);
        $this->assertNotContains('app.journal_priority', $header['labels'], 'a missing lang key renders as itself');
    }

    public function test_the_header_names_the_accounts_own_today(): void
    {
        // 23:30 UTC on the 28th is already the 29th in Auckland: the browser may be anywhere.
        $this->travelTo(Carbon::parse('2026-10-28 23:30:00', 'UTC'));
        $this->setZone('Pacific/Auckland');

        $this->assertSame('2026-10-29', JournalFacts::header($this->readerId(), '2026-10-20')['today']);
    }

    public function test_a_skipped_day_older_than_this_week_reaches_a_device_as_minus_one(): void
    {
        $this->in($this->alpha);
        $reader = $this->readerId();
        $habit = app(HabitService::class)->create($reader, ['title' => 'Walk', 'starts_on' => '2026-10-01']);
        // The 20th is nine days back, outside the week of Mon 26 Oct (the only days that used to carry a skip).
        HabitCheckin::create(['habit_id' => $habit->id, 'user_id' => $reader, 'day' => '2026-10-20', 'amount' => 0, 'skipped' => true, 'created_at' => now()]);
        HabitCheckin::create(['habit_id' => $habit->id, 'user_id' => $reader, 'day' => '2026-10-21', 'amount' => 1, 'skipped' => false, 'created_at' => now()]);

        $wire = app(HabitService::class)->wire($reader);
        $days = explode(',', $wire['rows'][0]['days']);
        $at = fn (string $day): string => $days[(int) Carbon::parse($wire['from'])->diffInDays(Carbon::parse($day))];

        $this->assertSame('-1', $at('2026-10-20'));
        $this->assertSame('1', $at('2026-10-21'));
    }

    private function googleEvent(string $title, ?string $time, string $who = 'first'): void
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => $this->readerId(),
            'account_email' => $who . '@example.test',
            'refresh_token' => 'refresh-' . $who,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        $calendar = GoogleCalendar::create([
            'account_id' => (int) $account->id,
            'google_calendar_id' => 'primary-' . $who . '@example.test',
            'summary' => 'Mine',
            'is_primary' => true,
            'is_shown' => true,
        ]);

        GoogleEvent::create([
            'account_id' => (int) $account->id,
            'calendar_id' => (int) $calendar->id,
            'google_event_id' => 'evt-' . $title . $who,
            'title' => $title,
            'start_date' => self::DAY,
            'end_date' => self::DAY,
            'start_time' => $time,
            'end_time' => $time,
            'all_day' => $time === null,
            'duration_minutes' => $time === null ? null : 30,
        ]);
    }
}
