<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\WorkspaceImage;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A workspace's picture: uploaded on Collaboration › General, drawn by the
 * rail's switcher.
 *
 * ⚠️ THE PICTURE IS SERVED, NOT PUBLISHED, and that is the half worth testing
 * hardest. The file sits on the `local` disk outside the document root and
 * comes back through a route that checks the reader belongs to the workspace —
 * so a stranger gets a 404 rather than a company's logo behind a guessable
 * small integer.
 *
 * ⚠️ AND THE POINT OF IT IS THE SWITCHER. A reader in three companies picked
 * between three rows wearing the same `fa-building`; the last test here is the
 * one that says the mark reaches the control it was uploaded for.
 *
 * @package Tests\Feature
 */
class WorkspaceImageTest extends TestCase
{
    /**
     * ⚠️ NOT `Storage::fake()`, AND NOT NOTHING EITHER. The service resolves
     * the disk itself and writes a re-encoded JPEG through GD, so faking the
     * disk would test the fake — the bargain SpaceFaceTest and
     * ProfileAvatarTest both make. What they also do is clear up: the
     * truncation between tests reaches the database and nothing else.
     *
     * @return void
     */
    protected function setUp(): void
    {
        parent::setUp();

        Storage::disk('local')->deleteDirectory(WorkspaceImage::DIRECTORY);

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 191, 'name' => 'Two Orgs', 'email' => 'image-admin@example.test', 'password' => 'x'],
            ['id' => 192, 'name' => 'Just A Member', 'email' => 'image-member@example.test', 'password' => 'x'],
            ['id' => 193, 'name' => 'A Stranger', 'email' => 'image-stranger@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 191);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 191);
        $this->elsewhere = $provisioner->workspace('Somewhere Else', ownerId: 193);

        // A member of Alpha who does not run it — the reader the serve route's
        // gate is written for.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->alpha, 'user_id' => 192, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->admin = User::find(191);
        $this->member = User::find(192);
        $this->stranger = User::find(193);
    }

    protected function tearDown(): void
    {
        Storage::disk('local')->deleteDirectory(WorkspaceImage::DIRECTORY);

        parent::tearDown();
    }

    private User $admin;

    private User $member;

    private User $stranger;

    private int $alpha;

    private int $beta;

    private int $elsewhere;

    /**
     * A real PNG, small enough to be quick and big enough to be decoded.
     *
     * @return UploadedFile
     */
    private function aPicture(): UploadedFile
    {
        return UploadedFile::fake()->image('logo.png', 64, 64);
    }

    /**
     * @return \Illuminate\Testing\TestResponse
     */
    private function upload(User $person, int $tenant, ?UploadedFile $file = null)
    {
        return $this->actingAs($person)
            ->withSession(['active_tenant_id' => $tenant])
            ->post('/workspace/image', [
                'tenant_id' => $tenant,
                'image' => $file ?? $this->aPicture(),
            ]);
    }

    // ------------------------------------------------------------- the upload

    public function test_a_workspace_can_wear_a_picture_and_it_is_re_encoded(): void
    {
        $this->upload($this->admin, $this->alpha)->assertRedirect('/workspace?workspace=' . $this->alpha);

        $path = DB::table('tenants')->where('id', $this->alpha)->value('image_path');

        $this->assertIsString($path);
        // ⚠️ A JPEG WHATEVER ARRIVED. The upload is decoded and written again,
        // which is what throws away EXIF, trailing bytes and any second format
        // hiding behind the first — see WorkspaceImage.
        $this->assertMatchesRegularExpression(
            '~^' . WorkspaceImage::DIRECTORY . '/' . $this->alpha . '-[0-9a-f]{16}\.jpg$~',
            $path
        );
        $this->assertTrue(Storage::disk('local')->exists($path));
    }

    /** Anything that is not a picture is refused, whatever it is called. */
    public function test_a_text_file_named_png_is_refused(): void
    {
        $refused = $this->upload(
            $this->admin,
            $this->alpha,
            UploadedFile::fake()->createWithContent('logo.png', 'this is not an image')
        );

        $refused->assertSessionHasErrors('image');

        $this->assertDatabaseHas('tenants', ['id' => $this->alpha, 'image_path' => null]);
    }

    /**
     * ⚠️ THE SECOND UPLOAD TAKES THE FIRST FILE WITH IT. The row stops naming
     * it first, and only then is it deleted — the order every one of these
     * three services argues, because getting it wrong leaves a workspace
     * pointing at a file that is not there.
     */
    public function test_replacing_the_picture_forgets_the_one_before_it(): void
    {
        $this->upload($this->admin, $this->alpha);
        $first = (string) DB::table('tenants')->where('id', $this->alpha)->value('image_path');

        $this->upload($this->admin, $this->alpha);
        $second = (string) DB::table('tenants')->where('id', $this->alpha)->value('image_path');

        $this->assertNotSame($first, $second);
        $this->assertFalse(Storage::disk('local')->exists($first));
        $this->assertTrue(Storage::disk('local')->exists($second));
    }

    public function test_removing_the_picture_clears_the_row_and_the_file(): void
    {
        $this->upload($this->admin, $this->alpha);
        $path = (string) DB::table('tenants')->where('id', $this->alpha)->value('image_path');

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/workspace/image/remove', ['tenant_id' => $this->alpha])
            ->assertRedirect('/workspace?workspace=' . $this->alpha);

        $this->assertDatabaseHas('tenants', ['id' => $this->alpha, 'image_path' => null]);
        $this->assertFalse(Storage::disk('local')->exists($path));
    }

    // -------------------------------------------------------------- the gates

    /**
     * ⚠️ THE WRITE FOLLOWS THE WORKSPACE IT NAMES, not the one the session is
     * sitting in. `tenants` is protected on its own `id` — `WITH CHECK (id =
     * app.tenant_id)` — so without `actIn()` this is a refusal from Postgres
     * rather than a saved picture.
     */
    public function test_an_admin_may_dress_a_workspace_the_session_is_not_in(): void
    {
        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/workspace/image', ['tenant_id' => $this->beta, 'image' => $this->aPicture()])
            ->assertRedirect('/workspace?workspace=' . $this->beta);

        $this->assertNotNull(DB::table('tenants')->where('id', $this->beta)->value('image_path'));
        $this->assertNull(DB::table('tenants')->where('id', $this->alpha)->value('image_path'));
    }

    /**
     * ⚠️ AND A MEMBER MAY NOT, EVEN OF A WORKSPACE THEY BELONG TO. The route's
     * `tenant.admin` asks about the ACTIVE workspace; `assertAdminOf()` asks
     * about the one in the payload, and this is the case only the second sees.
     */
    public function test_a_member_may_not_dress_the_workspace(): void
    {
        $this->actingAs($this->member)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/workspace/image', ['tenant_id' => $this->alpha, 'image' => $this->aPicture()])
            ->assertForbidden();

        $this->assertDatabaseHas('tenants', ['id' => $this->alpha, 'image_path' => null]);
    }

    // ------------------------------------------------------------ the serving

    /**
     * ⚠️ MEMBERSHIP IS THE GATE, NOT `tenant.admin`. The mark is drawn in the
     * rail for every workspace the reader is in, most of which they merely
     * belong to — an admin-only picture would 404 in the control it exists for.
     */
    public function test_a_member_can_fetch_the_picture(): void
    {
        $this->upload($this->admin, $this->alpha);

        $this->actingAs($this->member)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/workspace/' . $this->alpha . '/image')
            ->assertOk()
            ->assertHeader('Cache-Control', 'max-age=604800, private');
    }

    /**
     * ⚠️ AND A STRANGER GETS A 404, which says nothing about whether the
     * workspace exists. This is the whole reason the file is not under
     * `public/`, where the id is a small integer anybody could count up to.
     */
    public function test_a_stranger_cannot_fetch_the_picture(): void
    {
        $this->upload($this->admin, $this->alpha);

        $this->actingAs($this->stranger)
            ->withSession(['active_tenant_id' => $this->elsewhere])
            ->get('/workspace/' . $this->alpha . '/image')
            ->assertNotFound();
    }

    // --------------------------------------------------------- what draws it

    /**
     * The page that takes the upload shows what the workspace is wearing.
     *
     * ⚠️ REWRITTEN AGAINST THE PROP, `App/Workspace/General` having crossed to
     * React (work-surfaces p14). `App\Http\Controllers\WorkspaceController::show()`
     * hands the container `workspace.imageUrl` — {@see \App\Services\WorkspaceImage::urlFor()}
     * — which `ImagePicker.tsx` draws as the 72px thumbnail when it is not
     * null, and null is what draws the `fa-building` glyph instead. That prop
     * is the whole of what this test can still prove: whether the picture the
     * upload wrote is the one the page would draw. Whether `ImagePicker` also
     * offers a way to remove it is a question about markup this Feature test
     * cannot see any more — an Inertia response carries `data-page` JSON, not
     * rendered React — and is proven instead by
     * `resources/js/web/app/workspace/__tests__/ImagePicker.test.tsx`, which
     * already asserts the remove button appears exactly when `imageUrl` is
     * not null.
     */
    public function test_the_general_page_draws_the_picture_it_has(): void
    {
        $this->upload($this->admin, $this->alpha);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/workspace?workspace=' . $this->alpha)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('workspace.imageUrl', fn (?string $url): bool => $url !== null
                    && str_contains($url, '/workspace/' . $this->alpha . '/image?v=')));
    }

    /**
     * ⚠️ TWO WAYS TO THE PICKER, AND NEITHER NEEDS A SCRIPT — still true, but
     * no longer provable from a Feature test's own vantage point. The page
     * shipped with the thumbnail wrapped in a `<label for=>` and a second
     * `<label for=>` beside it reading `text.imageChoose`; both are drawn by
     * `ImagePicker.tsx` now, client-side, so `for="workspace-image-input"`
     * appearing twice is a question `resources/js/web/app/workspace/__tests__/ImagePicker.test.tsx`
     * answers, not this one — see that file's own "two ways in" case.
     *
     * ⚠️ WHAT SURVIVES HERE IS THE ACCESSIBLE NAME ITSELF. `ImagePicker.tsx`
     * puts `text.imageChoose` on the file input's `aria-label` (which wins the
     * accessible-name computation over any wrapping `<label>`) and on the
     * second label's visible text — so a labelled way in is only as real as
     * that string being a real, correctly-keyed sentence rather than an empty
     * or missing prop. `canEdit` is the other half: `ImagePicker` draws no
     * input and no label at all when it is false, only `text.adminOnly` — so
     * "the page offers a labelled way in" is `canEdit === true` together with
     * `text.imageChoose` reading `app.workspace_image_choose`, not merely
     * present.
     */
    public function test_the_page_offers_a_labelled_way_into_the_picker(): void
    {
        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/workspace?workspace=' . $this->alpha)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('canEdit', true)
                ->where('text.imageChoose', __('app.workspace_image_choose')));
    }

    /**
     * ⚠️ THE CONTROL THIS WHOLE FEATURE IS FOR. Until now every row wore
     * `fa-building` — so a reader in two companies told them apart by
     * reading. The row for a workspace with a picture carries the picture;
     * the one without still carries the glyph.
     *
     * ⚠️ REPOINTED AT `chrome.rail.lens`. The switcher IS the workspace lens
     * — `app.partials.rail-workspace.blade.php`, deleted — and its own mark
     * came from `app.partials.workspace-mark.blade.php`, included from inside
     * it, also deleted; there is no separate "switcher" any more than there
     * ever was in Blade. `App\Services\Chrome::lens()` builds one `image` per
     * option straight off `Workspaces::images()` and `Rail.tsx` draws it —
     * this proves the server's half: that the fact the mark reads is the
     * upload this test just made.
     */
    public function test_the_rail_switcher_wears_the_picture(): void
    {
        $this->upload($this->admin, $this->alpha);

        $home = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->alpha])
            // ⚠️ THE BARE PATH, NOT `?workspace=all`. That token means "forget
            // what I had" and the lens middleware answers it with a redirect to
            // the path itself — which is a 302 rather than the page.
            ->get('/');

        $lens = $home->assertOk()->inertiaProps('chrome.rail.lens');

        $this->assertNotNull($lens, 'a reader in two workspaces gets the lens control');

        $byId = collect($lens['options'])->keyBy('id');

        $this->assertNotNull($byId[$this->alpha]['image']);
        $this->assertStringContainsString('/workspace/' . $this->alpha . '/image?v=', (string) $byId[$this->alpha]['image']);
        $this->assertNull($byId[$this->beta]['image'], 'nothing is drawn for a workspace without a picture');
    }

    /**
     * ⚠️ AND NOTHING IS DRAWN FOR A WORKSPACE WITHOUT ONE. `images()` answers
     * only for the rows that have a picture, so a workspace with none falls
     * through to the glyph the switcher always drew.
     */
    public function test_a_workspace_without_a_picture_keeps_its_glyph(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        $this->assertSame([], \App\Support\Tenancy\Workspaces::images());

        $this->upload($this->admin, $this->alpha);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        $marks = \App\Support\Tenancy\Workspaces::images();

        $this->assertArrayHasKey($this->alpha, $marks);
        $this->assertArrayNotHasKey($this->beta, $marks);
    }

    // ------------------------------------------------------ a device's rail

    /**
     * ⚠️ THE DESKTOP'S SWITCHER, WHICH HOLDS A BEARER TOKEN AND NO SESSION.
     * `/api/v1/workspaces` names the picture as an ABSOLUTE URL on the bearer
     * route — the web's `/workspace/{id}/image` would answer a device token
     * with the sign-in page — and that URL answers the same bytes to the token.
     */
    public function test_a_device_token_is_handed_the_picture_and_can_fetch_it(): void
    {
        $this->upload($this->admin, $this->alpha);
        $this->app['auth']->forgetGuards();

        $token = $this->member->createToken('desk', [\App\Services\Api\DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $rows = collect($this->getJson('/api/v1/workspaces', $headers)->assertOk()->json('workspaces'))->keyBy('id');
        $url = (string) $rows[$this->alpha]['image'];

        $this->assertStringStartsWith(url('/api/v1/workspaces/' . $this->alpha . '/image?v='), $url);

        $this->get($url, $headers)
            ->assertOk()
            ->assertHeader('Cache-Control', 'max-age=604800, private');

        $this->app['auth']->forgetGuards();
        $this->get($url)->assertUnauthorized();
    }

    /** A workspace with no picture says null, and a stranger's token gets the web's 404. */
    public function test_a_device_token_gets_null_without_a_picture_and_404_for_a_stranger(): void
    {
        $this->upload($this->admin, $this->alpha);
        $this->app['auth']->forgetGuards();

        $mine = $this->admin->createToken('desk', [\App\Services\Api\DeviceTokens::READ])->plainTextToken;
        $rows = collect($this->getJson('/api/v1/workspaces', ['Authorization' => 'Bearer ' . $mine])->json('workspaces'))->keyBy('id');
        $this->assertNull($rows[$this->beta]['image']);

        $this->app['auth']->forgetGuards();
        $theirs = $this->stranger->createToken('desk', [\App\Services\Api\DeviceTokens::READ])->plainTextToken;
        $this->get('/api/v1/workspaces/' . $this->alpha . '/image', ['Authorization' => 'Bearer ' . $theirs])
            ->assertNotFound();
    }
}
