<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Admin\AvatarService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The photo on the profile tab.
 *
 * ⚠️ EVERY TEST HERE SETS AN AVATAR, AND THAT IS THE POINT. The profile tests
 * beside this file never did, so `AvatarService::urlFor()` returned null before
 * reaching `route()` and the whole serving path was unexercised. Two bugs lived
 * behind that null: the route was generated with the wrong parameter name, and
 * the controller declared a return type the file response is not. Both took the
 * profile page down with a 500, and both needed somebody to actually have a
 * photo before they could fire.
 *
 * @package Tests\Feature
 */
class ProfileAvatarTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ NOT `Storage::fake()`. The service resolves the disk itself and
        // writes a re-encoded JPEG through GD; faking the disk would test the
        // fake. The files land under storage/app/private/avatars and the
        // truncation between tests does not touch them, so each test cleans up
        // the id it used.
        Storage::disk('local')->deleteDirectory(AvatarService::DIRECTORY);
    }

    /**
     * @return User
     */
    private function person(string $email = 'me@piju.test'): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Alessandro Ricciuti', 'email' => $email,
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @return UploadedFile
     */
    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->image('me.png', 300, 300);
    }

    public function test_a_photo_is_stored_and_recorded(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->post('/account/profile/avatar', ['avatar' => $this->photo()])
            ->assertRedirect('/account/profile');

        $me->refresh();
        $this->assertNotEmpty($me->avatar_path);
        $this->assertTrue(Storage::disk('local')->exists($me->avatar_path));
    }

    public function test_the_url_it_generates_actually_resolves(): void
    {
        // ⚠️ THE ONE THAT WAS MISSING. urlFor() builds a route URL by name and
        // parameter; the parameter was called `admin` while the route called it
        // `user`, and route() throws — taking the whole profile page with it —
        // the moment anybody has a photo.
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);

        $url = AvatarService::urlFor($me->id, $me->refresh()->avatar_path);

        $this->assertIsString($url);
        $this->assertStringContainsString('/account/profile/avatar/' . $me->id, $url);

        $this->actingAs($me)->get($url)->assertOk();
    }

    /**
     * ⚠️ `private`, AND IT WAS `public` UNTIL SOMEBODY ASSERTED IT. The
     * controller passed `'Cache-Control' => 'private, max-age=604800'` in the
     * header array and the response went out `max-age=604800, public`:
     * `response()->file()` builds a BinaryFileResponse with `$public = true`,
     * whose constructor calls `setPublic()` AFTER those headers. So the comment
     * beside the line said one thing and the wire said the other, and every
     * shared proxy on the way to a reader was invited to keep a colleague's
     * face and hand it to whoever came through next.
     *
     * A header a controller SETS and a header the response SENDS are two
     * different facts, which is exactly the kind of pair only a test can hold
     * together.
     */
    public function test_the_photo_is_never_cached_by_a_shared_proxy(): void
    {
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);

        $served = $this->actingAs($me)->get('/account/profile/avatar/' . $me->id);

        $served->assertOk();
        $served->assertHeader('Cache-Control', 'max-age=604800, private');
    }

    public function test_the_profile_page_survives_having_a_photo(): void
    {
        // ⚠️ THIS COVERS ONE OF THE TWO BUGS, NOT BOTH, and saying so is the
        // point. The wrong ROUTE PARAMETER broke this page, because route() is
        // called while rendering it. The wrong RETURN TYPE did not: the page
        // only emits an <img src>, and nothing here fetches it. Breaking the
        // return type leaves this test green — the one above, which GETs the
        // URL, is what catches it.
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);

        $this->actingAs($me)->get('/account/profile')->assertOk();
    }

    public function test_the_photo_is_not_served_to_a_guest(): void
    {
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);

        $this->post('/logout');
        $this->get('/account/profile/avatar/' . $me->id)->assertRedirect();
    }

    public function test_somebody_with_no_photo_is_a_404_not_a_500(): void
    {
        $me = $this->person();

        $this->actingAs($me)->get('/account/profile/avatar/' . $me->id)->assertNotFound();
    }

    public function test_removing_it_clears_the_column_and_the_file(): void
    {
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);
        $stored = $me->refresh()->avatar_path;

        $this->actingAs($me)->post('/account/profile/avatar/remove')->assertRedirect('/account/profile');

        $this->assertNull($me->refresh()->avatar_path);
        $this->assertFalse(Storage::disk('local')->exists($stored));
    }

    public function test_a_file_that_is_not_a_picture_is_refused(): void
    {
        // ⚠️ THE EXTENSION IS NOT THE CHECK. The service decodes the bytes and
        // re-encodes them, which is what makes a polyglot — a valid image that
        // is also something else — impossible to store.
        $me = $this->person();

        $this->actingAs($me)
            ->post('/account/profile/avatar', ['avatar' => UploadedFile::fake()->create('notes.png', 12, 'image/png')])
            ->assertSessionHasErrors('avatar');

        $this->assertNull($me->refresh()->avatar_path);
    }

    // ------------------------------------------------------- from the dialog

    /**
     * ⚠️ THESE TWO WRITES NEVER SPOKE JSON AT ALL. Both were plain
     * `redirect()`s, so an upload made from inside the settings dialog handed
     * `fetch` a whole HTML page as its result — the hazard
     * {@see \App\Http\Controllers\Concerns\AnswersSettingsPanel} states,
     * and the reason every other write on this bar goes through
     * `settingsSaved()`. Nothing noticed while `profile-avatar.js` submitted a
     * real form; the React picker does not.
     */
    public function test_an_upload_from_the_dialog_is_answered_in_json(): void
    {
        $me = $this->person();

        $answer = $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile/avatar', ['avatar' => $this->photo()])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('message', __('profile.avatar_saved'))
            ->json();

        // ⚠️ AND IT SAYS WHERE THE NEW FACE IS, because the account menu wears
        // it on every page of the product — plan §3.3's table. A tab that
        // redrew only itself would leave the old picture over the reader's
        // head until the next full load.
        $this->assertSame(
            AvatarService::urlFor((int) $me->id, $me->refresh()->avatar_path),
            $answer['shell']['avatar'] ?? null
        );
    }

    public function test_a_removal_from_the_dialog_says_the_face_is_gone(): void
    {
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile/avatar/remove')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('profile.avatar_removed'))
            // ⚠️ PRESENT AND NULL, NOT ABSENT. `applyAnswer` reads the key with
            // `hasOwnProperty`, so "back to the letters" and "the face did not
            // change" are two different answers.
            ->assertJsonPath('shell.avatar', null);

        $this->assertNull($me->refresh()->avatar_path);
    }

    /**
     * ⚠️ A REFUSAL IS A 422 NAMING THE FIELD, not a redirect the dialog would
     * follow to HTML. The service's own translated message is the only thing
     * that can say WHY a picture was refused.
     */
    public function test_a_refusal_from_the_dialog_names_the_field(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/profile/avatar', [
                'avatar' => UploadedFile::fake()->create('notes.png', 12, 'image/png'),
            ])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['avatar']]);

        $this->assertNull($me->refresh()->avatar_path);
    }

    /** And the full page still redirects with its error bag, as it always did. */
    public function test_the_page_still_gets_the_error_bag(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->post('/account/profile/avatar', ['avatar' => UploadedFile::fake()->create('notes.png', 12, 'image/png')])
            ->assertSessionHasErrors('avatar');
    }

    public function test_a_second_photo_replaces_the_first(): void
    {
        $me = $this->person();
        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => $this->photo()]);
        $first = $me->refresh()->avatar_path;

        $this->actingAs($me)->post('/account/profile/avatar', ['avatar' => UploadedFile::fake()->image('other.png', 400, 400)]);
        $second = $me->refresh()->avatar_path;

        $this->assertNotSame($first, $second);
        $this->assertFalse(Storage::disk('local')->exists($first), 'The old photo was left on disk.');
    }
}
