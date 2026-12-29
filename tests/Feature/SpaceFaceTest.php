<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Services\SpaceImage;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * A board's face: an emoji it wears, and a picture somebody uploads.
 *
 * ⚠️ THE PICTURE IS SERVED, NOT PUBLISHED, and that is the half of this worth
 * testing hardest. The file sits on the `local` disk outside the document root
 * and comes back through a route that resolves the board — so a stranger asking
 * for it gets the 404 the board itself would give, which is the difference
 * between a private workspace's logo and a URL anybody can guess.
 *
 * @package Tests\Feature
 */
class SpaceFaceTest extends TestCase
{
    /**
     * ⚠️ NOT `Storage::fake()`, AND NOT NOTHING EITHER. The service resolves
     * the disk itself and writes a re-encoded JPEG through GD, so faking the
     * disk would test the fake — which is the bargain ProfileAvatarTest makes
     * for the same reason. What that file also does and this one did not is
     * clear up: the truncation between tests touches the database and nothing
     * else, so every run was leaving real files under
     * storage/app/private/space-icons for the next one to inherit.
     *
     * @return void
     */
    protected function setUp(): void
    {
        parent::setUp();

        Storage::disk('local')->deleteDirectory(SpaceImage::DIRECTORY);
    }

    protected function tearDown(): void
    {
        Storage::disk('local')->deleteDirectory(SpaceImage::DIRECTORY);

        parent::tearDown();
    }

    private User $owner;

    private int $tenant;

    private int $spaceId;

    /**
     * One workspace, one admin, one board they own.
     *
     * @return void
     */
    private function seedABoard(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 81, 'name' => 'Face Owner', 'email' => 'face-owner@example.test', 'password' => 'x'],
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Face Org', ownerId: 81);
        $this->owner = User::find(81);

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Faced Board', 'visibility' => 'private',
            'owner_user_id' => 81, 'created_by' => 81,
            'icon' => 'fas fa-star',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 81, 'role' => 'owner',
            'created_by' => 81, 'created_at' => now(),
        ]);
    }

    /**
     * @param array<string, mixed> $payload
     * @return \Illuminate\Testing\TestResponse
     */
    private function saveAs(User $person, array $payload)
    {
        return $this->actingAs($person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/update', $payload + ['name' => 'Faced Board']);
    }

    // -------------------------------------------------------------- the emoji

    public function test_a_board_can_wear_an_emoji(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_emoji' => '🌱']);
    }

    /**
     * ⚠️ A ZWJ SEQUENCE IS ONE PICTURE AND FIFTEEN BYTES. This is the case a
     * length check written in bytes or in `mb_strlen` refuses, and the case a
     * reader produces with their own operating system's picker.
     */
    public function test_a_joined_emoji_is_one_emoji(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '👩🏽‍🚀'])->assertOk();

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_emoji' => '👩🏽‍🚀']);
    }

    /** Clearing the field is how the emoji comes off. */
    public function test_an_empty_emoji_takes_it_off(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();
        $this->saveAs($this->owner, ['icon_emoji' => null])->assertOk();

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_emoji' => null]);
    }

    /** Not one emoji, and not a one-character text box either. */
    public function test_a_sentence_is_not_a_face(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => 'nope'])->assertStatus(422);
        $this->saveAs($this->owner, ['icon_emoji' => 'A'])->assertStatus(422);

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_emoji' => null]);
    }

    /**
     * ⚠️ CHOOSING A GLYPH UNCOVERS NOTHING AND CLEARS THE EMOJI, because the
     * face is a choice of one — otherwise the reader picks a glyph, sees the
     * emoji they had before, and concludes the picker is broken.
     */
    public function test_choosing_a_glyph_takes_the_emoji_off(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();
        $this->saveAs($this->owner, ['icon' => 'fas fa-rocket'])->assertOk();

        $this->assertDatabaseHas('spaces', [
            'id' => $this->spaceId,
            'icon' => 'fas fa-rocket',
            'icon_emoji' => null,
        ]);
    }

    /**
     * ⚠️ AND A RENAME LEAVES THE FACE ALONE. The masthead saves a name without
     * any face field at all, and a service that read an absent key as "none"
     * would strip a board's emoji every time somebody corrected its name.
     */
    public function test_a_rename_that_says_nothing_about_the_face_keeps_it(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/update', ['name' => 'Renamed Board'])
            ->assertOk();

        $this->assertDatabaseHas('spaces', [
            'id' => $this->spaceId,
            'name' => 'Renamed Board',
            'icon_emoji' => '🌱',
        ]);
    }

    /**
     * ⚠️ THE ANSWER CARRIES THE FACE, and the panel needs it to. Choosing an
     * emoji drops the picture and DELETES the file, so a client redrawing from
     * what it sent kept an <img> pointing at nothing — see
     * tests/js/tasks-space-face.test.mjs for the other half of this.
     */
    public function test_the_save_answers_with_the_face_the_board_now_wears(): void
    {
        $this->seedABoard();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertOk();

        $answer = $this->saveAs($this->owner, ['icon_emoji' => '🚀']);

        $answer->assertOk();
        $answer->assertJsonPath('icon_emoji', '🚀');
        // The picture is gone, and the answer says so rather than leaving the
        // client to assume it survived.
        $answer->assertJsonPath('icon_url', null);
        $answer->assertJsonPath('icon', 'fas fa-star');
    }

    /**
     * ⚠️ ONE PICTURE, TEN CODE POINTS, THIRTY-FIVE BYTES. Capped in bytes, this
     * was refused as "not a single emoji" — by a column that counts characters
     * and would have taken it.
     */
    public function test_a_long_joined_emoji_is_still_one_emoji(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '👨🏻‍❤️‍💋‍👨🏻'])->assertOk();

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_emoji' => '👨🏻‍❤️‍💋‍👨🏻']);
    }

    // ------------------------------------------------------------ the picture

    /**
     * A real PNG, small enough to be quick and big enough to be decoded.
     *
     * @return UploadedFile
     */
    private function aPicture(): UploadedFile
    {
        return UploadedFile::fake()->image('logo.png', 64, 64);
    }

    public function test_a_board_can_wear_a_picture_and_it_is_re_encoded(): void
    {
        $this->seedABoard();

        $stored = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()]);

        $stored->assertOk();

        $path = DB::table('spaces')->where('id', $this->spaceId)->value('icon_path');

        $this->assertIsString($path);
        // ⚠️ A JPEG WHATEVER ARRIVED. The upload is decoded and written again,
        // which is what throws away EXIF, trailing bytes and any second format
        // hiding behind the first — see SpaceImage.
        $this->assertMatchesRegularExpression(
            '~^' . SpaceImage::DIRECTORY . '/' . $this->spaceId . '-[0-9a-f]{16}\.jpg$~',
            $path
        );
        $this->assertTrue(Storage::disk('local')->exists($path));
    }

    /** The picture comes back to somebody who may read the board. */
    public function test_the_owner_can_fetch_the_picture(): void
    {
        $this->seedABoard();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertOk();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces/' . $this->spaceId . '/icon')
            ->assertOk()
            ->assertHeader('Cache-Control', 'max-age=604800, private');
    }

    /**
     * ⚠️ AND IT IS A 404 FOR SOMEBODY WHO MAY NOT READ THE BOARD — the same
     * answer the board itself gives, which says nothing about whether it
     * exists. This is the whole reason the file is not under `public/`.
     */
    public function test_a_stranger_cannot_fetch_the_picture(): void
    {
        $this->seedABoard();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertOk();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 82, 'name' => 'Someone Else', 'email' => 'not-a-member@example.test', 'password' => 'x'],
        ]);
        $other = (new TenantProvisioner())->workspace('Other Org', ownerId: 82);

        $this->actingAs(User::find(82))
            ->withSession(['active_tenant_id' => $other])
            ->get('/spaces/' . $this->spaceId . '/icon')
            ->assertNotFound();
    }

    /** Anything that is not a picture is refused, whatever it is called. */
    public function test_a_text_file_named_png_is_refused(): void
    {
        $this->seedABoard();

        $refused = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/icon', [
                'icon' => UploadedFile::fake()->createWithContent('logo.png', 'this is not an image'),
            ]);

        $refused->assertStatus(422);
        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_path' => null]);
    }

    /**
     * ⚠️ REMOVING THE PICTURE UNCOVERS THE EMOJI, and the answer says so — the
     * panel draws what the board now wears rather than an empty tile.
     */
    public function test_removing_the_picture_puts_back_what_was_under_it(): void
    {
        $this->seedABoard();

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertOk();

        // The picture wins while it is there.
        $this->assertDatabaseMissing('spaces', ['id' => $this->spaceId, 'icon_path' => null]);

        $path = (string) DB::table('spaces')->where('id', $this->spaceId)->value('icon_path');

        $removed = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/icon/remove');

        $removed->assertOk();
        $removed->assertJsonPath('icon_emoji', '🌱');

        $this->assertDatabaseHas('spaces', ['id' => $this->spaceId, 'icon_path' => null]);
        // ⚠️ THE FILE GOES WITH THE COLUMN. A row that no longer points at it
        // is a file nothing can ever find again.
        $this->assertFalse(Storage::disk('local')->exists($path));
    }

    /**
     * ⚠️ CHOOSING AN EMOJI DROPS THE PICTURE, file and all. Precedence would
     * otherwise keep drawing the logo over the emoji the reader just picked.
     */
    public function test_choosing_an_emoji_drops_the_picture(): void
    {
        $this->seedABoard();

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->post('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertOk();

        $path = (string) DB::table('spaces')->where('id', $this->spaceId)->value('icon_path');

        $this->saveAs($this->owner, ['icon_emoji' => '🚀'])->assertOk();

        $this->assertDatabaseHas('spaces', [
            'id' => $this->spaceId,
            'icon_emoji' => '🚀',
            'icon_path' => null,
        ]);
        $this->assertFalse(Storage::disk('local')->exists($path));
    }

    /** A board is not somebody else's to decorate. */
    public function test_a_reader_who_does_not_own_the_board_cannot_change_its_face(): void
    {
        $this->seedABoard();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 83, 'name' => 'A Viewer', 'email' => 'face-viewer@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->addMember($this->tenant, 83);

        TenantContext::apply([$this->tenant], $this->tenant);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 83, 'role' => 'viewer',
            'created_by' => 81, 'created_at' => now(),
        ]);

        $viewer = User::find(83);

        $this->saveAs($viewer, ['icon_emoji' => '🌱'])->assertForbidden();

        $this->actingAs($viewer)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/icon', ['icon' => $this->aPicture()])
            ->assertForbidden();
    }

    // ------------------------------------------------------------ on a screen

    /**
     * What the boards page HANDS ITS SCREEN for a board wearing each of the
     * three.
     *
     * ⚠️ THE PROPS, NOT THE MARKUP, SINCE PAGE 5 (2026-09-06). `/spaces`
     * answers Inertia now, so `assertSee('fas fa-star')` was asking the
     * document for a class the server no longer writes — and would have gone
     * on passing, wrongly, for as long as any other element on the page
     * happened to carry that string. The face is a computed prop:
     * `SpaceGlyph::of()` decides picture > emoji > glyph ONCE, server-side,
     * and the card draws what it is given. That precedence is what this test
     * is actually about, and asserting it on `face.kind` says so directly.
     */
    public function test_the_boards_page_draws_the_face_the_board_wears(): void
    {
        $this->seedABoard();

        $glyph = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces');

        $glyph->assertOk();

        $face = $this->faceOfTheSeededBoard($glyph->inertiaProps());

        $this->assertSame('class', $face['kind']);
        $this->assertSame('fas fa-star', $face['class']);

        $this->saveAs($this->owner, ['icon_emoji' => '🌱'])->assertOk();

        $emoji = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces');

        $emoji->assertOk();

        $after = $this->faceOfTheSeededBoard($emoji->inertiaProps());

        $this->assertSame('emoji', $after['kind']);
        $this->assertSame('🌱', $after['emoji']);
    }

    /** The seeded board's own row, found by id rather than by position. */
    private function faceOfTheSeededBoard(array $props): array
    {
        foreach ($props['spaces'] as $row) {
            if ((int) $row['id'] === $this->spaceId) {
                return $row['face'];
            }
        }

        $this->fail('the seeded board is not in the page\'s own `spaces` prop');
    }

    /**
     * The picker offers the whole catalogue, in its groups.
     *
     * ⚠️ THE CATALOGUE IS NOT ON A PLAIN VISIT ANY MORE — page 5 made it an
     * `Inertia::optional()` prop, so it is fetched by the reader who opens the
     * dialog and by nobody else. This asks for it the way the dialog's own
     * open does: a partial visit naming `createOptions`. A test that kept
     * asserting against the page's markup would be asserting that a saving
     * this page deliberately makes has not been made.
     */
    public function test_the_picker_draws_the_grouped_catalogue_and_the_emoji_tab(): void
    {
        $this->seedABoard();

        $bare = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces')
            ->assertOk()
            ->inertiaProps();

        $this->assertArrayNotHasKey('createOptions', $bare, 'the catalogue is not paid for by every reader');

        $options = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'createOptions',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
            ])
            ->get('/spaces')
            ->assertOk()
            ->json('props.createOptions');

        $this->assertNotNull($options, 'the partial visit the dialog fires must carry the catalogue');

        $catalogue = json_encode($options['catalogue']);

        // One of the fifty-four glyphs the catalogue grew by, and one of the
        // headings it grew them under.
        $this->assertStringContainsString('fa-screwdriver-wrench', (string) $catalogue);
        $this->assertStringContainsString(__('app.icon_group_making'), (string) $catalogue);
        $this->assertNotSame([], $options['catalogue']['emoji'] ?? [], 'the emoji tab has something to draw');
    }
}
