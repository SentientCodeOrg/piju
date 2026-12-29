<?php

namespace SentientOS\Tests\Tasks;

use App\Models\PublishedSpace;
use App\Models\User;
use App\Contracts\HostClock;
use App\Services\SpacePublication;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A published board, fetched by somebody with no account.
 *
 * ⚠️ THE SERVICE TESTS CANNOT REACH ANY OF THIS, and the argument is
 * CalendarFeedHttpTest's one product further on: what a visitor consumes is the
 * STATUS, the HEADERS and the rendered page, and this endpoint has a failure
 * mode the feed does not — it runs with NO TENANT CONTEXT. Every check inside
 * it reads one, so getting the order wrong produces an empty board, a 404 or a
 * page with somebody else's work on it, and only the last of the three is
 * loud.
 *
 * The cases here are the ones that fail silently:
 *
 *  - a guest request whose context was never applied answers 404 for
 *    EVERYBODY, indistinguishably from a revoked address;
 *  - an archived or binned board that went on serving publishes a decision the
 *    product elsewhere treats as final;
 *  - a page that drew assignees with the switch off puts colleagues' names on
 *    the open web, and nothing on any screen says it did;
 *  - a passphrase gate that leaked the board's contents into the gate page
 *    would be a lock with the door open beside it;
 *  - a missing `X-Robots-Tag` is a bearer address in a search index.
 *
 * @see \App\Http\Controllers\PublicSpaceController
 */
final class PublishedBoardHttpTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private SpacePublication $publications;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // Mid-month, so the seeded task (today → today+6) stays inside the calendar's month grid.
        $this->travelTo(Carbon::parse('2026-09-10 09:00:00'));

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->publications = app(SpacePublication::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Roadmap'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->tasks->create($this->spaceId, [
            'title' => 'Ship the beta',
            'start_date' => Carbon::today()->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays(6)->format('Y-m-d'),
            'assigned_to' => (int) $this->owner->id,
        ], (int) $this->owner->id);
    }

    /**
     * Publish, and hand back the address a stranger would be sent.
     *
     * @param array<string, mixed> $options
     * @return string
     */
    private function publish(array $options = []): string
    {
        $published = $this->publications->publish(
            $this->spaceId,
            (int) $this->owner->id,
            $options + ['view' => 'board']
        );

        return $published->publicPath();
    }

    // -------------------------------------------------------------- it answers

    /**
     * ⚠️ THE WHOLE FEATURE IN ONE ASSERTION. No session, no cookie, no
     * membership — and the board's work on the page. If the tenant context is
     * applied in the wrong order this is a 404 and nothing anywhere errors.
     */
    public function test_a_stranger_reads_a_published_board(): void
    {
        $response = $this->get($this->publish());

        $response->assertStatus(200);
        $response->assertSee('Ship the beta');
        $response->assertSee('Roadmap');
    }

    public function test_the_page_says_it_is_read_only_and_refuses_to_be_indexed(): void
    {
        $response = $this->get($this->publish());

        $response->assertStatus(200);
        $this->assertSame('noindex, nofollow, noarchive', $response->headers->get('X-Robots-Tag'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $response->assertSee('noindex', false);
    }

    /**
     * ⚠️ FOUR SCREENS, ONE ROW, AND EACH OF THEM ITS OWN TEMPLATE. A screen
     * whose template throws is a 500 on somebody else's published page, which
     * is the one place in this product where nobody who could report it is
     * looking.
     */
    public function test_every_screen_renders(): void
    {
        foreach (['board', 'list', 'calendar', 'timeline'] as $view) {
            $this->get($this->publish(['view' => $view]))
                ->assertStatus(200)
                ->assertSee('Ship the beta');
        }
    }

    public function test_the_title_replaces_the_boards_name_when_one_is_set(): void
    {
        $response = $this->get($this->publish(['title' => 'Public roadmap']));

        $response->assertStatus(200);
        $response->assertSee('<h1 class="pb-title">Public roadmap</h1>', false);
        // ⚠️ A NEGATIVE THAT CAN ACTUALLY FAIL. `assertDontSee('Roadmap<')`
        // stood here and passed with the whole feature removed, because the
        // board's name is never followed by a `<` in this markup either way.
        $response->assertDontSee('>Roadmap<', false);
    }

    // ------------------------------------------------------------- it refuses

    public function test_an_address_that_names_nothing_is_a_404(): void
    {
        $this->get('/p/' . str_repeat('a', 64))->assertStatus(404);
    }

    /**
     * ⚠️ THE ROUTE'S OWN PATTERN REFUSES THE SHAPE, so a malformed token never
     * reaches a query at all.
     */
    public function test_a_malformed_address_is_a_404(): void
    {
        $this->get('/p/not-a-token')->assertStatus(404);
    }

    public function test_a_revoked_address_stops_answering(): void
    {
        $path = $this->publish();

        $this->publications->revoke($this->spaceId, (int) $this->owner->id);

        $this->get($path)->assertStatus(404);
    }

    public function test_a_new_address_kills_the_old_one(): void
    {
        $old = $this->publish();

        $again = $this->publications->regenerate($this->spaceId, (int) $this->owner->id);

        $this->get($old)->assertStatus(404);
        $this->get($again->publicPath())->assertStatus(200);
    }

    /**
     * ⚠️ ARCHIVING IS A DECISION, and a public page that went on serving an
     * archived board would publish work the team has said it has stopped doing.
     */
    public function test_an_archived_board_stops_answering(): void
    {
        $path = $this->publish();

        DB::table('spaces')->where('id', $this->spaceId)->update(['archived_at' => now()]);

        $this->get($path)->assertStatus(404);
    }

    public function test_a_binned_board_stops_answering(): void
    {
        $path = $this->publish();

        DB::table('spaces')->where('id', $this->spaceId)->update(['deleted_at' => now()]);

        $this->get($path)->assertStatus(404);
    }

    /**
     * ⚠️ ROWS OUTLIVE CONSTANTS. A screen dropped from the product must be a
     * dead address, not a 500 in a template nobody is watching.
     */
    public function test_a_screen_the_product_no_longer_draws_is_a_dead_address(): void
    {
        $path = $this->publish();

        DB::table('published_spaces')->where('space_id', $this->spaceId)->update(['view' => 'gantt']);

        $this->get($path)->assertStatus(404);
    }

    // ------------------------------------------------------- what it shows

    /**
     * ⚠️ THE DEFAULT IS OFF, AND THIS IS THE ASSERTION THAT KEEPS IT OFF. Every
     * other card fact is about the work; a name is about a person who was not
     * asked.
     */
    public function test_assignees_are_absent_unless_the_publisher_says_otherwise(): void
    {
        $this->get($this->publish())->assertStatus(200)->assertDontSee('Owner');

        $this->get($this->publish(['show_assignees' => true]))
            ->assertStatus(200)
            ->assertSee('Owner');
    }

    public function test_finished_work_is_absent_unless_the_publisher_says_otherwise(): void
    {
        $done = $this->tasks->create($this->spaceId, ['title' => 'Signed the lease'], (int) $this->owner->id);
        $this->tasks->complete($done, (int) $this->owner->id);

        $this->get($this->publish())->assertStatus(200)->assertDontSee('Signed the lease');

        $this->get($this->publish(['show_completed' => true]))
            ->assertStatus(200)
            ->assertSee('Signed the lease');
    }

    /**
     * ⚠️ A PUBLISHED BOARD HAS NO FILTERS, and a stranger must not be able to
     * invent one. The signed-in board reads thirteen query parameters; this
     * page reads exactly one, `?m=`, and only as a month.
     */
    public function test_the_query_string_cannot_narrow_a_published_board(): void
    {
        $path = $this->publish();

        $this->get($path . '?q=nothing&assignee=999&done=only')
            ->assertStatus(200)
            ->assertSee('Ship the beta');
    }

    public function test_the_calendar_moves_a_month_at_a_time_and_ignores_anything_else(): void
    {
        $path = $this->publish(['view' => 'calendar']);

        $this->get($path . '?m=2027-03')->assertStatus(200)->assertSee('2027');

        // Not a month: the page falls back to this one rather than erroring.
        $this->get($path . '?m=../../etc')->assertStatus(200);
        $this->get($path . '?m=2027-77')->assertStatus(200);
    }

    /**
     * ⚠️ THE PROPERTY THE WHOLE FEATURE RESTS ON, and it had no test. Every
     * other refusal here is a check on the publication ROW; this is the one
     * that decides what a stranger can read, and a refactor that dropped
     * `inSpace()` or `visibleTo()` from PublishedBoard::tasks() would have left
     * the suite green while publishing another board's work.
     */
    public function test_only_this_boards_work_reaches_the_page(): void
    {
        $elsewhere = (int) $this->spaces->create(['name' => 'Finance'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->tasks->create($elsewhere, ['title' => 'Renew the insurance'], (int) $this->owner->id);

        $this->get($this->publish())
            ->assertStatus(200)
            ->assertSee('Ship the beta')
            ->assertDontSee('Renew the insurance');
    }

    /**
     * ⚠️ THE ADDRESS IS THE PUBLISHER'S ACCESS, RENDERED. When they are no
     * longer in the workspace there is nothing left for the token to
     * authenticate as, and `TenantContext::membershipsFor()` answers with an
     * empty list — which every check below it reads as no.
     */
    public function test_the_address_dies_when_the_publisher_leaves_the_workspace(): void
    {
        $path = $this->publish();

        $this->get($path)->assertStatus(200);

        DB::table('tenant_users')->where('user_id', (int) $this->owner->id)->delete();
        $this->access->flush();

        $this->get($path)->assertStatus(404);
    }

    /**
     * ⚠️ A TAB TURNED OFF IS A DECISION, and it has to reach a page already
     * published. The picker in the Share pane narrows its options, but the pane
     * is presentation — the service asks again on every fetch, because the tab
     * can be switched off long after the board went out.
     */
    public function test_a_screen_this_board_no_longer_offers_stops_answering(): void
    {
        $path = $this->publish(['view' => 'timeline']);

        $this->get($path)->assertStatus(200);

        // Everything optional except the Timeline.
        app(SpaceTabs::class)->set($this->spaceId, ['notes', 'files', 'activity'], (int) $this->owner->id);

        $this->get($path)->assertStatus(404);
    }

    /**
     * ⚠️ A DATE COMPARED AS A DATE. `due_date` is midnight in the STORAGE zone
     * and the page's "today" is midnight in the PUBLISHER's; west of UTC the
     * second is later, so comparing them as moments called a task due TODAY
     * overdue — a red chip on work that is not late, on the day it is due, for
     * every publisher in the Americas, while the signed-in board said the
     * opposite about the same task.
     */
    public function test_work_due_today_is_not_overdue_for_a_publisher_west_of_utc(): void
    {
        DB::table('users')->where('id', (int) $this->owner->id)->update(['timezone' => 'America/New_York']);

        $today = app(HostClock::class)->nowFor((int) $this->owner->id)->format('Y-m-d');

        $this->tasks->create($this->spaceId, [
            'title' => 'Due today',
            'due_date' => $today,
        ], (int) $this->owner->id);

        $html = $this->get($this->publish(['view' => 'list']))->assertStatus(200)->getContent();

        $this->assertStringContainsString('Due today', $html);
        $this->assertStringNotContainsString('pb-chip--overdue', $html);
    }

    /**
     * ⚠️ A START DATE IS A DATE. Filing a task that has one under "No date" was
     * the page saying something untrue about it, while the same board's
     * timeline drew it a bar.
     */
    public function test_a_task_with_only_a_start_date_is_not_called_undated(): void
    {
        $this->tasks->create($this->spaceId, [
            'title' => 'Begun, not deadlined',
            'start_date' => Carbon::today()->format('Y-m-d'),
        ], (int) $this->owner->id);

        $html = $this->get($this->publish(['view' => 'calendar']))->assertStatus(200)->getContent();

        $this->assertStringContainsString('Begun, not deadlined', $html);
        // The heading is only drawn when something really has neither date.
        $this->assertStringNotContainsString('pb-column-count', $html);
    }

    /**
     * ⚠️ A LABEL COLOUR IS NOT TRUSTED AT RENDER TIME, which is what
     * app.partials.label-chip already decided about the same column. Blade
     * escapes quotes but not `;`, so an unguarded value is not a colour in a
     * declaration — it is more declarations, on the one page served to
     * strangers.
     */
    public function test_a_colour_that_is_not_a_hex_never_reaches_a_style_attribute(): void
    {
        $labelId = (int) DB::table('labels')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Injected',
            'color' => 'red;opacity:0',
            'created_at' => now(),
        ]);

        DB::table('label_task')->insert([
            'label_id' => $labelId,
            'task_id' => (int) DB::table('tasks')->where('space_id', $this->spaceId)->value('id'),
        ]);

        $html = $this->get($this->publish())->assertStatus(200)->getContent();

        $this->assertStringContainsString('Injected', $html);
        // ⚠️ `labels.color` IS varchar(20), which is a cap on the payload and
        // not a defence: thirteen characters are enough to add a declaration.
        $this->assertStringNotContainsString('opacity:0', $html);
    }

    // ------------------------------------------------------------ the passphrase

    /**
     * ⚠️ THE GATE MUST NOT DESCRIBE WHAT IT GUARDS. Whoever is looking has not
     * answered yet.
     */
    public function test_a_locked_board_shows_a_gate_and_none_of_its_work(): void
    {
        $path = $this->publish(['passphrase' => 'correct horse']);

        $response = $this->get($path);

        $response->assertStatus(200);
        $response->assertDontSee('Ship the beta');
        $response->assertSee('passphrase', false);
    }

    public function test_the_wrong_passphrase_opens_nothing(): void
    {
        $path = $this->publish(['passphrase' => 'correct horse']);
        $token = basename($path);

        $response = $this->post('/p/' . $token . '/unlock', ['passphrase' => 'wrong horse']);

        $response->assertStatus(200);
        $response->assertDontSee('Ship the beta');

        // And the board is still shut on the next plain GET.
        $this->get($path)->assertDontSee('Ship the beta');
    }

    public function test_the_right_passphrase_opens_it_for_this_browser(): void
    {
        $path = $this->publish(['passphrase' => 'correct horse']);
        $token = basename($path);

        $this->post('/p/' . $token . '/unlock', ['passphrase' => 'correct horse'])
            ->assertRedirect($path);

        $this->get($path)->assertStatus(200)->assertSee('Ship the beta');
    }

    /**
     * ⚠️ ONE ANSWER PER PUBLICATION, NOT ONE PER SESSION. Somebody following
     * two links from the same newsletter must not be asked again for the first
     * because they opened the second.
     */
    public function test_unlocking_one_board_does_not_unlock_another(): void
    {
        $first = $this->publish(['passphrase' => 'correct horse']);

        $other = (int) $this->spaces->create(['name' => 'Second'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->tasks->create($other, ['title' => 'Hidden work'], (int) $this->owner->id);
        $second = $this->publications->publish($other, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'different horse',
        ])->publicPath();

        $this->post('/p/' . basename($first) . '/unlock', ['passphrase' => 'correct horse']);

        $this->get($first)->assertSee('Ship the beta');
        $this->get($second)->assertDontSee('Hidden work');
    }

    // ------------------------------------------------------------- bookkeeping

    public function test_a_visit_is_recorded_once_and_writes_nothing_else(): void
    {
        $path = $this->publish();

        $this->assertNull(DB::table('published_spaces')->value('last_viewed_at'));

        $this->get($path)->assertStatus(200);

        $this->assertNotNull(DB::table('published_spaces')->value('last_viewed_at'));

        // ⚠️ AND IT IS THE ONLY WRITE ON THE PATH. A published board renders
        // rows for anybody at all; anything else it wrote would be a write
        // anybody could aim.
        $before = DB::table('tasks')->count();
        $this->get($path)->assertStatus(200);
        $this->assertSame($before, DB::table('tasks')->count());
    }

    // ---------------------------------------------------------- log in to edit

    public function test_the_page_offers_a_way_to_sign_in_and_edit(): void
    {
        $this->get($this->publish())
            ->assertStatus(200)
            ->assertSee(__('app.publish_login_to_edit'))
            ->assertSee('pb-edit', false);
    }

    public function test_a_signed_in_reader_sees_open_board_instead(): void
    {
        $this->actingAs($this->owner)
            ->get($this->publish())
            ->assertStatus(200)
            ->assertSee(__('app.publish_open_board'))
            ->assertDontSee(__('app.publish_login_to_edit'));
    }

    /**
     * ⚠️ THE INTENT IS PARKED ON CLICK, NOT ON EVERY VIEW. A casual reader who
     * later signs in for something else must not be dragged onto this board.
     */
    public function test_asking_to_edit_remembers_the_board_and_sends_a_guest_to_sign_in(): void
    {
        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $token = basename($this->publish(['view' => 'list']));

        // ⚠️ ITS OWN ADDRESS, NOT THE BOARD'S: a guest is nobody yet, and the
        // board path spells the internal name. It asks again after sign-in.
        $this->get('/p/' . $token . '/edit')
            ->assertRedirect(\App\Support\Hosts::signIn())
            ->assertSessionHas('publish.edit', '/p/' . $token . '/edit');
    }

    public function test_a_signed_in_member_goes_straight_to_the_board(): void
    {
        $token = basename($this->publish(['view' => 'calendar']));
        $expected = \App\Support\SpacePath::for($this->spaceId, 'Roadmap') . '?view=calendar';

        $this->actingAs($this->owner)
            ->get('/p/' . $token . '/edit')
            ->assertRedirect($expected);
    }

    /**
     * A guest opens the edit link, signs in, and is brought to the board —
     * through the session, never through a parameter.
     */
    public function test_a_guest_who_asked_to_edit_is_brought_to_the_board_after_signing_in(): void
    {
        \Illuminate\Support\Facades\DB::connection('pgsql_provisioning')
            ->table('users')
            ->where('id', (int) $this->owner->id)
            ->update(['password_hash' => \Illuminate\Support\Facades\Hash::make('a-long-enough-password')]);

        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $token = basename($this->publish(['view' => 'timeline']));
        $expected = \App\Support\SpacePath::for($this->spaceId, 'Roadmap') . '?view=timeline';

        $this->get('/p/' . $token . '/edit')
            ->assertSessionHas('publish.edit', '/p/' . $token . '/edit');

        $this->withSession(['publish.edit' => '/p/' . $token . '/edit'])
            ->post('/login', [
                'email' => $this->owner->email,
                'password' => 'a-long-enough-password',
            ])
            ->assertRedirect('/p/' . $token . '/edit');

        $this->assertTrue(\Illuminate\Support\Facades\Auth::check());
        $this->assertNull(session('publish.edit'));

        $this->get('/p/' . $token . '/edit')->assertRedirect($expected);
    }

    public function test_an_evil_path_is_not_remembered(): void
    {
        $request = \Illuminate\Http\Request::create('/');
        $request->setLaravelSession($this->app['session']->driver());

        \App\Support\PublishEditIntent::remember($request, 'https://evil.test/spaces/1');
        \App\Support\PublishEditIntent::remember($request, '/login');
        \App\Support\PublishEditIntent::remember($request, '/spaces/1?next=https://evil.test');

        $this->assertNull(\App\Support\PublishEditIntent::pendingUrl($request));
    }
}
