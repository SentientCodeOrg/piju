<?php

namespace Tests\Feature;

use App\Support\SpacePath;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Where a board lives, and what its address says about it.
 *
 * It was `/13`. Pasted into a chat that reads as an accident rather than as a
 * link to somebody's work — and it made the ROOT a shared namespace, so every
 * literal top-level path in `routes/app.php` had to be registered above the
 * board rule or be silently swallowed by it. Fifteen comments in that file
 * existed only to say so.
 *
 * It is `/spaces/13-marketing-site` now, under the prefix seventeen of the
 * board's own endpoints already used. The number resolves; the name is
 * decoration that {@see SpacePath::id()} throws away, which is what lets a
 * renamed board keep every link ever sent for it.
 *
 * @package Tests\Feature
 */
class BoardAddressTest extends TestCase
{
    private User $person;

    private int $tenant = 0;

    private int $board = 0;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Address Reader', 'email' => 'address@example.test', 'password' => 'x'],
            ['id' => 92, 'name' => 'A Stranger', 'email' => 'stranger-address@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->tenant = $provisioner->workspace('Address Org', ownerId: 91);
        $provisioner->addMember($this->tenant, 92);

        $this->person = User::find(91);

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->board = $this->makeBoard('Marketing Site', 91);
    }

    private function makeBoard(string $name, int $ownerId): int
    {
        $id = (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => 'private',
            'owner_user_id' => $ownerId,
            'created_by' => $ownerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $id, 'user_id' => $ownerId, 'role' => 'owner',
            'created_by' => $ownerId, 'created_at' => now(),
        ]);

        return $id;
    }

    private function as_(?User $who = null): static
    {
        return $this->actingAs($who ?? $this->person)
            ->withSession(['active_tenant_id' => $this->tenant]);
    }

    public function test_the_board_is_served_from_its_named_address(): void
    {
        $this->as_()
            ->get(SpacePath::for($this->board, 'Marketing Site'))
            ->assertOk();
    }

    /**
     * ⚠️ THE NUMBER ALONE IS SERVED, NOT BOUNCED. It is what `$spaceRoot`
     * builds — every form action and fetch on a board page — and what the
     * legacy `/13` rules land on, so redirecting it would put a round trip in
     * front of a great deal of ordinary traffic to correct an address nobody is
     * reading. Every link a reader NAVIGATES by carries the name already.
     */
    public function test_the_bare_number_is_an_address_of_its_own(): void
    {
        $this->as_()->get('/spaces/' . $this->board)->assertOk();
    }

    /**
     * ⚠️ A LINK SENT BEFORE A RENAME IS NOT A BROKEN LINK. Nothing resolves a
     * board by name, so the stale slug lands on the board and is corrected —
     * which is the whole reason the id leads and the name trails.
     */
    public function test_a_stale_name_lands_on_the_board_and_is_corrected(): void
    {
        $this->as_()
            ->get('/spaces/' . $this->board . '-whatever-it-used-to-be-called')
            ->assertStatus(301)
            ->assertRedirect(SpacePath::for($this->board, 'Marketing Site'));
    }

    public function test_a_stale_name_is_corrected_under_the_board_too(): void
    {
        $this->as_()
            ->get('/spaces/' . $this->board . '-old-name/settings')
            ->assertStatus(301)
            ->assertRedirect(SpacePath::for($this->board, 'Marketing Site') . '/settings');
    }

    /**
     * ⚠️ THE QUERY STRING SURVIVES THE CORRECTION. The reader is standing on a
     * filtered, sorted view; dropping `?view=list` on the way past would turn a
     * link somebody sent into a different screen, silently.
     */
    public function test_the_correction_keeps_the_query_string(): void
    {
        $this->as_()
            ->get('/spaces/' . $this->board . '-was-called-this?view=list')
            ->assertRedirect(SpacePath::for($this->board, 'Marketing Site') . '?view=list');
    }

    /**
     * A board whose name has nothing spellable in it is at the bare number, and
     * that is an address rather than a failure.
     */
    public function test_a_board_whose_name_cannot_be_spelled_keeps_the_number(): void
    {
        $odd = $this->makeBoard('***', 91);

        $this->assertSame('/spaces/' . $odd, SpacePath::for($odd, '***'));

        $this->as_()->get('/spaces/' . $odd)->assertOk();
    }

    /**
     * ⚠️ THE OLD ROOT ADDRESS STILL ANSWERS. Every link anybody pasted,
     * bookmarked or mailed has that shape.
     */
    public function test_the_old_root_address_redirects(): void
    {
        $this->as_()
            ->get('/' . $this->board)
            ->assertStatus(301)
            ->assertRedirect('/spaces/' . $this->board);
    }

    public function test_the_old_root_address_redirects_below_the_board_too(): void
    {
        $this->as_()
            ->get('/' . $this->board . '/settings')
            ->assertStatus(301)
            ->assertRedirect('/spaces/' . $this->board . '/settings');
    }

    /**
     * ⚠️ 308 AND NOT 301, BECAUSE A BROWSER TURNS A 301 ON A POST INTO A GET
     * AND DROPS THE BODY. A page cached by the previous service worker posts to
     * the old paths, and a save that silently became a page request would
     * answer HTML to a `fetch()` waiting for JSON.
     */
    public function test_a_write_to_the_old_address_keeps_its_method(): void
    {
        $this->as_()
            ->post('/' . $this->board . '/sections', ['name' => 'Doing'])
            ->assertStatus(308)
            ->assertRedirect('/spaces/' . $this->board . '/sections');
    }

    /**
     * ⚠️ THE REDIRECT MAY NOT SPELL THE NAME OF A BOARD THE READER CANNOT SEE.
     * The canonical form is built after `findSpaceOr404()`, and the legacy rules
     * redirect to the bare number for this reason — a `Location` header naming a
     * private board is the one fact a 404 exists to withhold.
     */
    public function test_a_stranger_is_told_nothing_about_the_board(): void
    {
        $answer = $this->actingAs(User::find(92))
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces/' . $this->board);

        $answer->assertNotFound();
        $this->assertStringNotContainsString(
            'marketing-site',
            (string) $answer->headers->get('Location')
        );
    }

    /**
     * ⚠️ THE LEGACY RULE IS REGISTERED LAST, WHICH IS WHAT RETIRES THE ORDERING
     * CONTRACT. While `/{space}` sat at the root, a literal path added below it
     * became a board id — an ordering rule enforced by comments rather than by
     * the router. Below everything, it shadows nothing.
     */
    public function test_a_literal_top_level_path_is_not_a_board(): void
    {
        $this->as_()->get('/trash')->assertOk();
        $this->as_()->get('/spaces')->assertOk();
    }
}
