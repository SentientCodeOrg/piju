<?php

namespace SentientOS\Tests\Tasks;

use App\Models\PublishedSpace;
use App\Models\Space;
use App\Models\User;
use App\Services\SpacePublication;
use App\Services\SpaceTabs;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Publishing a board: who may, what it writes, and what it refuses.
 *
 * The cases here are the ones that fail QUIETLY if they are got wrong, which is
 * most of them — a publication is an address, and every mistake in this file
 * hands one to somebody without anything on screen saying so:
 *
 *  - an EDITOR who could publish would be a colleague giving away a board they
 *    were only given work on;
 *  - a second publication per board would be two live addresses with two
 *    different sets of settings, and a screen with room for one;
 *  - an edit that re-minted the token would silently kill a link somebody had
 *    already sent, and the reader would be told the save succeeded;
 *  - a save that posted no passphrase and CLEARED the stored one would take the
 *    lock off a board every time somebody changed its title.
 *
 * @see \App\Services\SpacePublication
 */
final class SpacePublishTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private SpacePublication $publications;

    private User $owner;
    private User $editor;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->publications = app(SpacePublication::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Roadmap'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->editor->id, 'editor', (int) $this->owner->id);
        $this->access->flush();
    }

    // ------------------------------------------------------------- the service

    public function test_an_owner_publishes_a_board_and_gets_an_address(): void
    {
        $published = $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'board']);

        $this->assertSame($this->spaceId, (int) $published->space_id);
        $this->assertSame((int) $this->owner->id, (int) $published->user_id);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $published->token);
        $this->assertSame('/p/' . $published->token, $published->publicPath());
        $this->assertFalse($published->isLocked());
    }

    /**
     * ⚠️ THE ONE REFUSAL THE WHOLE FEATURE RESTS ON. An editor arranges the
     * board; an owner decides who it is for. Publishing is the only control in
     * this product that hands a board to somebody who is not in it.
     */
    public function test_an_editor_may_not_publish(): void
    {
        $this->expectException(TaskAccessDenied::class);

        $this->publications->publish($this->spaceId, (int) $this->editor->id, ['view' => 'board']);
    }

    public function test_a_stranger_gets_the_shape_of_a_404(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        try {
            $this->publications->publish($this->spaceId, (int) $stranger->id, ['view' => 'board']);
            $this->fail('A stranger published a board.');
        } catch (TaskAccessDenied $e) {
            // ⚠️ `hadAnyRole` FALSE IS WHAT MAKES THE CONTROLLER ANSWER 404
            // RATHER THAN 403. A 403 would confirm the board exists.
            $this->assertFalse($e->hadAnyRole);
        }
    }

    public function test_a_personal_board_cannot_be_published(): void
    {
        $personal = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        $this->access->flush();

        $this->expectException(TaskRuleViolation::class);

        $this->publications->publish($personal, (int) $this->owner->id, ['view' => 'board']);
    }

    public function test_a_screen_this_product_does_not_draw_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'gantt']);
    }

    /**
     * ⚠️ ONE ROW PER BOARD, AND THE ADDRESS SURVIVES AN EDIT. Both halves
     * matter: a second row is a second live address nobody can see on the
     * screen, and a re-minted token is a link somebody already sent, killed by
     * a save that said it succeeded.
     */
    public function test_publishing_twice_edits_one_row_and_keeps_the_address(): void
    {
        $first = $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'board']);
        $token = (string) $first->token;

        $second = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'list',
            'title' => 'What we are building',
            'show_assignees' => true,
        ]);

        $this->assertSame($token, (string) $second->token);
        $this->assertSame('list', (string) $second->view);
        $this->assertSame('What we are building', (string) $second->title);
        $this->assertTrue((bool) $second->show_assignees);
        $this->assertSame(1, PublishedSpace::query()->where('space_id', $this->spaceId)->count());
    }

    public function test_regenerating_changes_the_address_and_keeps_the_settings(): void
    {
        $first = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'calendar',
            'title' => 'Season',
            'passphrase' => 'open sesame',
        ]);
        $token = (string) $first->token;

        $again = $this->publications->regenerate($this->spaceId, (int) $this->owner->id);

        $this->assertNotSame($token, (string) $again->token);
        $this->assertSame('calendar', (string) $again->view);
        $this->assertSame('Season', (string) $again->title);
        $this->assertTrue($again->isLocked());
    }

    public function test_revoking_deletes_the_row(): void
    {
        $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'board']);

        $this->publications->revoke($this->spaceId, (int) $this->owner->id);

        $this->assertSame(0, PublishedSpace::query()->where('space_id', $this->spaceId)->count());
        $this->assertNull($this->publications->forSpace($this->spaceId, (int) $this->owner->id));
    }

    // ------------------------------------------------------------ the passphrase

    /**
     * The three states, and the middle one is what a form that posts every
     * field on every save would destroy.
     */
    public function test_an_absent_passphrase_leaves_the_stored_one_standing(): void
    {
        $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'correct horse',
        ]);

        $edited = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'title' => 'Renamed',
        ]);

        $this->assertTrue($edited->isLocked());
        $this->assertTrue($this->publications->unlocks($edited, 'correct horse'));
    }

    public function test_clearing_the_passphrase_takes_the_lock_off(): void
    {
        $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'correct horse',
        ]);

        $edited = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'clear_passphrase' => true,
        ]);

        $this->assertFalse($edited->isLocked());
        $this->assertTrue($this->publications->unlocks($edited, ''));
    }

    public function test_a_short_passphrase_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'abc',
        ]);
    }

    /**
     * ⚠️ HASHED, NEVER STORED. The one column on this table that is compared
     * rather than looked up — and the person choosing it will choose one they
     * use elsewhere.
     */
    public function test_the_passphrase_is_never_stored_in_clear(): void
    {
        $published = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'correct horse',
        ]);

        $stored = (string) DB::table('published_spaces')
            ->where('id', $published->id)
            ->value('passphrase_hash');

        $this->assertNotSame('correct horse', $stored);
        $this->assertTrue(Hash::check('correct horse', $stored));
        $this->assertFalse($this->publications->unlocks($published, 'wrong horse'));
    }

    /**
     * ⚠️ NEITHER SECRET MAY LEAK THROUGH `json_encode()`. This model reaches a
     * settings pane that also renders a list; the address is assembled
     * deliberately, in one place.
     */
    public function test_the_token_and_the_digest_are_hidden_from_json(): void
    {
        $published = $this->publications->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'passphrase' => 'correct horse',
        ]);

        $json = $published->toArray();

        $this->assertArrayNotHasKey('token', $json);
        $this->assertArrayNotHasKey('passphrase_hash', $json);
    }

    // -------------------------------------------------------------- the endpoints

    public function test_the_endpoint_publishes_and_answers_with_the_address(): void
    {
        $response = $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/publish', ['view' => 'list']);

        $response->assertStatus(200)->assertJsonPath('success', true);

        $url = (string) $response->json('publication.url');

        $this->assertStringContainsString('/p/', $url);
        $this->assertSame('list', $response->json('publication.view'));
        $this->assertFalse($response->json('publication.locked'));
    }

    /**
     * ⚠️ THE ADDRESS NAMES THE APPLICATION HOST, NEVER THE SIGN-IN ONE. The
     * split exists so that the name which takes passwords renders nobody's task
     * titles; a published board handed out on `piju.app` would be a working
     * link teaching people the wrong hostname, which nothing reports because it
     * works. `RouteByHost` would bounce it across anyway — that is the point.
     */
    public function test_the_address_is_on_the_application_host_when_the_split_is_on(): void
    {
        config([
            'piju.hosts.app' => 'web.piju.test',
            'piju.hosts.auth' => 'piju.test',
        ]);

        $url = (string) $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/publish', ['view' => 'board'])
            ->assertStatus(200)
            ->json('publication.url');

        $this->assertStringStartsWith('https://web.piju.test/p/', $url);
    }

    public function test_the_endpoint_refuses_an_editor(): void
    {
        $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/publish', ['view' => 'board'])
            ->assertStatus(403);

        $this->assertSame(0, PublishedSpace::query()->count());
    }

    public function test_the_endpoint_takes_it_down(): void
    {
        $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'board']);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/publish/delete')
            ->assertStatus(200)
            ->assertJsonPath('publication', null);

        $this->assertSame(0, PublishedSpace::query()->count());
    }

    /**
     * ⚠️ THE PANE IS THE OWNER'S, and its absence is how an editor is told so.
     * A pane that drew and then 403'd on Save would teach the reader that the
     * product is broken rather than that the decision is not theirs.
     */
    /**
     * ⚠️ THE SERVICE ASKS SpaceTabs, NOT ONLY THE PICKER. The Share pane
     * narrows its options, but the pane is presentation — a stale panel or a
     * replayed POST would otherwise put a screen on the open web that nobody
     * inside the workspace can open to check.
     */
    public function test_a_screen_this_board_does_not_offer_cannot_be_published(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, ['notes', 'files', 'activity'], (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'timeline']);
    }

    /**
     * ⚠️ THE ONLY CONTROL THAT CAN EVER UNLOCK A BOARD HAS TO BE ON THE PAGE
     * BEFORE THE BOARD IS LOCKED. Drawn only for an already-locked publication,
     * it did not exist in the DOM for somebody who published a board and set a
     * passphrase in one Save — who had then locked it with nothing on screen
     * able to unlock it.
     */
    public function test_the_clear_passphrase_control_is_rendered_before_there_is_one(): void
    {
        $this->publications->publish($this->spaceId, (int) $this->owner->id, ['view' => 'board']);

        // ⚠️ NOT `assertSee(…, false)` — the page is React now (work surfaces
        // page 9), so there is no `data-publish-clear-row` in the document to
        // find; `SharePane` renders the clear row from `publication.locked`
        // being `false`, pinned in `SharePane.test.tsx` and, server-side, by
        // the flag that drives it.
        $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('publication.locked', false)
                ->etc());
    }

    public function test_the_settings_screen_offers_the_pane_to_an_owner_only(): void
    {
        $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('tabs', 6)
                ->etc());

        // An editor gets three tabs, none of them Share, and `publication`
        // is null — `publication()` (SpaceSettingsController.php) refuses
        // anybody who is not the manager, so there is nothing for the pane
        // to draw even if it existed.
        $this->actingAs($this->editor)
            ->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('tabs', 3)
                ->where('publication', null)
                ->etc());
    }
}
