<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TaskSpacePins;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A pinned board in the rail is an identity unit, so a rename repaints it.
 *
 * ⚠️ REPOINTED OFF THE BLADE RAIL, WHICH IS GONE, AND THE MECHANISM WITH IT.
 * The rail is `resources/js/web/chrome/Rail.tsx` now, and its own docblock
 * (:12-19) says the DOM-repaint script this file used to pin down is dead ON
 * PURPOSE: `space-identity.js` used to repaint any `[data-identity-space]` a
 * rename told it about, and Rail.tsx states plainly that every one of those
 * attributes is "deliberately absent" from the rows it draws now —
 * `resources/js/web/chrome/__tests__/Rail.test.tsx` (:266-268) asserts the
 * three hooks this file used to require (`data-identity-space`,
 * `data-identity-glyph`, `data-identity-tip`) are NULL in what it renders.
 * "Do not add them back to reach an existing script."
 *
 * ⚠️ WHAT SURVIVED IS THE OUTCOME THE SCRIPT EXISTED FOR, ON A DIFFERENT
 * MECHANISM. A pinned row still shows the board's CURRENT identity without a
 * fresh document — carried now by `MastHost.tsx`'s `reask(['mast', 'chrome'])`,
 * an Inertia PARTIAL reload of the board's own page that asks again for the
 * `chrome` prop (which carries the rail's pins) alongside `mast` after a
 * write to either. `test_a_pinned_row_can_be_repainted_without_a_reload`
 * proves that mechanism directly: a rename lands in
 * `Chrome::props()['rail']['pins']` when asked for exactly the way
 * `MastHost.tsx` asks for it — a partial visit, never a full page load.
 *
 * ⚠️ AND "LIGHTS ON IT" IS A CLIENT FACT NOW, WITH NOTHING SERVER-RENDERED TO
 * READ. `resources/js/web/chrome/lights.ts`'s `marks()` compares the screen's
 * own published URL (`here.ts`) against `pin.url` entirely in the browser, so
 * no response body says "active" any more. What a Feature test can still
 * prove — and what `lightsFor()`'s matching depends on — is the
 * PRECONDITION: that `pin.url` is the board's real, currently-servable
 * canonical address, the same string `useChrome.ts` and the screen's own URL
 * agree on, both landing on the board's own page and from one inside it. The
 * actual client-side matching is `lights.ts`'s and
 * `resources/js/web/chrome/__tests__/Rail.test.tsx`'s own business — see that
 * suite's "draws a pin with its name, its workspace, its own face and its
 * colour" and the lit-pin cases around it.
 *
 * @package Tests\Feature
 */
class RailIdentityTest extends TestCase
{
    private User $owner;

    private int $spaceId;

    /**
     * One workspace, one admin, one board they own and have pinned.
     *
     * @return void
     */
    private function seedAPinnedBoard(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 311, 'name' => 'Rail Owner', 'email' => 'rail-owner@example.test', 'password' => 'x'],
        ]);

        $tenant = (new TenantProvisioner())->workspace('Rail Org', ownerId: 311);
        $this->owner = User::find(311);

        TenantContext::apply([$tenant], $tenant);

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Railed Board', 'visibility' => 'private',
            'owner_user_id' => 311, 'created_by' => 311,
            'icon' => 'fas fa-star', 'color' => '#123456',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 311, 'role' => 'owner',
            'created_by' => 311, 'created_at' => now(),
        ]);

        app(TaskSpacePins::class)->pin($this->spaceId, 311);
    }

    /**
     * `chrome.rail.pins`, for the reader in the fixture, off a real request —
     * `railRow()`'s own replacement, reading the prop the rail is built from
     * instead of the markup it used to draw.
     *
     * @param string $path
     * @return array<int, array<string, mixed>>
     */
    private function pins(string $path): array
    {
        $pins = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->owner)
            ->get($path)
            ->assertOk()
            ->inertiaProps('chrome.rail.pins');

        $this->assertNotEmpty($pins, 'the rail carries no pinned board');

        return $pins;
    }

    public function test_a_pinned_row_carries_the_board_it_names(): void
    {
        $this->seedAPinnedBoard();

        $pin = $this->pins('/spaces/' . $this->spaceId)[0];

        $this->assertSame($this->spaceId, $pin['id']);
        $this->assertSame('Railed Board', $pin['name']);
        // The colour rides on the row so a recolour repaints the glyph with it.
        $this->assertSame('#123456', $pin['color']);
        $this->assertSame('fas fa-star', $pin['icon']);
    }

    /**
     * The row's own identity, refetched the way `MastHost.tsx` refetches it
     * after a write — a PARTIAL Inertia visit naming `mast` and `chrome`, not
     * a fresh document — carries a rename through.
     *
     * ⚠️ `POST /spaces/{space}/update` IS THE WRITE `MastHost.tsx`'s
     * `props.mast.writes.update` POSTS TO, and `reask(['mast', 'chrome'])` is
     * what it calls once that write answers — see that file's own docblock
     * (:46-49). This test performs both halves for real, rather than trusting
     * that the write persists and the reload asks the right thing.
     */
    public function test_a_pinned_row_can_be_repainted_without_a_reload(): void
    {
        $this->seedAPinnedBoard();

        $path = '/spaces/' . $this->spaceId;

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->owner)
            ->post($path . '/update', ['name' => 'Renamed Board', 'icon' => 'fas fa-star', 'color' => '#654321'])
            ->assertOk();

        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        // ⚠️ A PARTIAL VISIT, NOT `$this->pins()`'s FRESH `get()`. This is the
        // whole of "without a reload" a Feature test can still prove: the new
        // name reaches the rail through Inertia's partial-props machinery,
        // identified by the same headers a real partial reload carries, never
        // by a document that reloads the whole shell.
        $pins = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->owner)
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => 'mast,chrome',
                'X-Inertia-Version' => $version,
            ]))
            ->get($path)
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->json('props.chrome.rail.pins');

        $this->assertNotEmpty($pins);
        $this->assertSame('Renamed Board', $pins[0]['name']);
        $this->assertSame('#654321', $pins[0]['color']);
    }

    /**
     * A pinned row links to the board's canonical address — the string
     * `resources/js/web/chrome/useChrome.ts` matches an Inertia visit's URL
     * against, and the SAME string `lights.ts`'s `marks()` has to agree with
     * for the row to light at all.
     *
     * ⚠️ NOT `/{id}` — the legacy path from before the board moved out of
     * `/tasks` entirely, kept answering only for a 301 on an old link.
     */
    public function test_a_pinned_row_points_at_the_canonical_board_path(): void
    {
        $this->seedAPinnedBoard();

        $pin = $this->pins('/spaces/' . $this->spaceId)[0];

        $this->assertSame(
            '/spaces/' . $this->spaceId . '-railed-board',
            $pin['url'],
            'the rail must link a pin by space_path(), which is also what useChrome.ts matches on'
        );
        $this->assertNotSame('/' . $this->spaceId, $pin['url']);
        $this->assertTrue($pin['inertia'], 'a board answers Inertia since the board flip, so the pin is a <Link>');
    }

    /**
     * ⚠️ THE PRECONDITION FOR STAYING LIT INSIDE THE BOARD, which is where the
     * old highlight earned its keep: a reader deep in the board's settings
     * still needs the rail to say which board they are in. `lights.ts`'s
     * `marks()` lights a pin by prefix — `here === path || here.startsWith(path
     * + '/')` — so the fact worth pinning here is that the pin's own `url`
     * does not change, and stays a strict prefix of a page reached from
     * inside the board, whichever address that inner page answers at.
     *
     * ⚠️ AT THE SETTINGS PAGE, WHICH `Chrome::isReact()` treats as a full load
     * (see that method's own docblock) but is still an Inertia DOCUMENT: the
     * `chrome` prop is shared on every page in the product, this one included.
     */
    public function test_a_pinned_row_s_canonical_path_holds_from_inside_the_board(): void
    {
        $this->seedAPinnedBoard();

        $inner = '/spaces/' . $this->spaceId . '-railed-board/settings';
        $pin = $this->pins($inner)[0];

        $this->assertSame('/spaces/' . $this->spaceId . '-railed-board', $pin['url']);
        $this->assertStringStartsWith($pin['url'] . '/', $inner);
    }
}
