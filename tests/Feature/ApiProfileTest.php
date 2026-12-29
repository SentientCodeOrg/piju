<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Api\DeviceTokens;
use App\Services\Admin\AvatarService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET|PATCH /api/v1/profile` — who this phone is signed in as, the four things
 * it may change about them, and the picture.
 *
 * ⚠️ THE INTERESTING TESTS HERE ARE THE NEGATIVE ONES. What this endpoint does
 * is small and obvious; what it must NEVER do is the security boundary, and a
 * boundary with no test is a boundary that moves the first time somebody adds a
 * field "while they are in there". A password, an address and a second factor
 * each want a session and a second factor of their own — which is exactly what
 * a long-lived device token is not.
 *
 * ⚠️ THE HANDLE MOVED ACROSS THAT LINE ON PURPOSE, AND THE TEST BELOW MOVED
 * WITH IT. `username` was refused here on the grounds that it was a login
 * handle; nothing in this product signs in with one — `/login` takes an address
 * and a password, and a social arrival is matched on the verified ADDRESS. A
 * mention does not read it either — a stored mention is `<@id>`, never
 * `@handle` ({@see \App\Services\TaskMentions}) — what still reads it is an
 * invite by handle ({@see \App\Contracts\HostDirectory::idsForUsernames()}),
 * it is on the profile page a phone now has, and changing it costs a stale
 * invite rather than an account.
 */
final class ApiProfileTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    /**
     * ⚠️ THE FIXTURE'S OWN ACCOUNT HAS NO PASSWORD UNTIL THIS RUNS.
     * `BuildsTaskSchema::admin()` writes a name, an address and a membership —
     * every test in the product signs in by fiat — so without this line
     * `current_password` would be `nullable` for the owner and the guard these
     * routes stand behind would not be under test at all.
     */
    private const PASSWORD = 'a-known-long-password';

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');

        DB::table('users')->where('id', $this->owner->id)->update([
            'password_hash' => Hash::make(self::PASSWORD),
        ]);
    }


    private function show(): TestResponse
    {
        $this->flushApiRoute('api.v1.profile.show');

        return $this->getJson('/api/v1/profile', $this->headers());
    }

    /**
     * @param array<string, mixed> $body
     */
    private function edit(array $body): TestResponse
    {
        return $this->patchJson('/api/v1/profile', $body, $this->headers());
    }

    // ------------------------------------------------------------- reading

    public function test_it_carries_exactly_the_documented_keys(): void
    {
        $response = $this->show();

        $response->assertOk();

        $keys = array_keys((array) $response->json('profile'));
        sort($keys);

        $this->assertSame(
            [
                // ⚠️ ADDED 2026-09-25 with the week-start/time-format plan:
                // `week_start`, `time_format` and the RESOLVED `clock` — see
                // `ApiContractTest::PROFILE_ROW`'s own note.
                // ⚠️ ADDED 2026-10-16: `ai_consent`, whether the person allowed AI sends.
                'ai_consent', 'clock', 'email', 'has_password', 'has_photo', 'id', 'initials', 'language', 'language_names',
                'languages', 'locale', 'name', 'pendingEmail', 'quick_add_suggestions', 'rail_layout', 'since', 'time_format', 'timezone', 'timezone_auto',
                'username', 'week_start',
            ],
            $keys
        );
    }

    /**
     * ⚠️ THE ADDRESS IS WHAT TELLS ONE ACCOUNT FROM ANOTHER on a phone somebody
     * has paired twice, which is the whole reason this endpoint exists.
     */
    public function test_it_names_the_account_this_token_belongs_to(): void
    {
        $profile = $this->show()->assertOk()->json('profile');

        $this->assertSame((int) $this->owner->id, $profile['id']);
        $this->assertSame((string) $this->owner->email, $profile['email']);
    }

    public function test_an_unset_timezone_is_null_rather_than_the_instances_own(): void
    {
        // ⚠️ NULL MEANS "FOLLOW THE INSTANCE", and answering with the resolved
        // zone instead would make a reader who has never chosen indistinguishable
        // from one who chose the same value — so clearing it would look like a
        // no-op on the one screen that offers the choice.
        $this->assertNull($this->show()->assertOk()->json('profile.timezone'));
    }

    /**
     * ⚠️ WRITABLE AND UNREADABLE WAS THE BUG. `update()` has accepted
     * `timezone_auto` since the standing "follow my device" preference
     * shipped, and `drawn()` did not report it — so a phone could turn the
     * switch on and had no way to draw its state, or to tell a reader who had
     * never touched it from one who had turned it off.
     */
    public function test_it_reports_the_standing_timezone_preference(): void
    {
        $this->assertFalse(
            $this->show()->assertOk()->json('profile.timezone_auto'),
            'a reader who has never chosen reads as off, not as missing.'
        );

        app(\App\Services\TimezonePreference::class)->remember((int) $this->owner->id, true);

        $this->assertTrue(
            $this->show()->assertOk()->json('profile.timezone_auto'),
            'the phone could not read back the switch it is allowed to set.'
        );
    }

    /**
     * ⚠️ THE SAME SPELLING ON BOTH VERBS. A client that PATCHes
     * `timezone_auto` and then reads the profile back must find the value
     * under the name it just sent; the camelCase neighbours on this payload
     * are older and are not the pattern to follow here.
     */
    public function test_the_switch_reads_back_under_the_name_the_patch_accepts(): void
    {
        $this->edit(['timezone_auto' => true])->assertOk();

        $this->assertTrue($this->show()->assertOk()->json('profile.timezone_auto'));
    }

    /** Suggestions are ON until the reader says otherwise, and the name read back is the name the PATCH takes. */
    public function test_the_suggestions_switch_is_on_by_default_and_round_trips(): void
    {
        $this->assertTrue($this->show()->assertOk()->json('profile.quick_add_suggestions'));

        $this->edit(['quick_add_suggestions' => false])->assertOk();
        $this->assertFalse($this->show()->assertOk()->json('profile.quick_add_suggestions'));

        $this->edit(['name' => 'Ada'])->assertOk();
        $this->assertFalse($this->show()->json('profile.quick_add_suggestions'), 'A PATCH that never named it leaves it alone.');

        $this->edit(['quick_add_suggestions' => true])->assertOk();
        $this->assertTrue($this->show()->json('profile.quick_add_suggestions'));

        // A null is neither: the web save would read it as off, this one as on.
        $this->edit(['quick_add_suggestions' => null])->assertUnprocessable();
        $this->assertTrue($this->show()->json('profile.quick_add_suggestions'));
    }

    /** The sidebar arrangement is null until the reader makes one, round-trips under the name the PATCH takes, and a null forgets it. */
    public function test_the_rail_layout_is_null_by_default_and_round_trips(): void
    {
        $this->assertNull($this->show()->assertOk()->json('profile.rail_layout'));

        $layout = ['order' => ['spaces', 'notes', 'plan', 'focus', 'habits'], 'more' => ['plan']];

        $this->edit(['rail_layout' => $layout])->assertOk();
        $this->assertSame($layout, $this->show()->json('profile.rail_layout'));

        $this->edit(['name' => 'Ada'])->assertOk();
        $this->assertSame($layout, $this->show()->json('profile.rail_layout'), 'A PATCH that never named it leaves it alone.');

        $this->edit(['rail_layout' => null])->assertOk();
        $this->assertNull($this->show()->json('profile.rail_layout'));
    }

    public function test_a_rail_layout_of_the_wrong_shape_is_422_and_writes_nothing(): void
    {
        foreach ([
            'spaces',
            ['order' => 'spaces', 'more' => []],
            ['order' => [], 'more' => [], 'extra' => []],
            ['order' => [1], 'more' => []],
            ['order' => ['spaces', 'spaces'], 'more' => []],
            ['order' => [str_repeat('a', 33)], 'more' => []],
            ['order' => array_map(fn (int $n): string => "k$n", range(1, 21)), 'more' => []],
        ] as $bad) {
            $this->edit(['rail_layout' => $bad])->assertUnprocessable();
        }

        $this->assertNull($this->show()->json('profile.rail_layout'));
    }

    // ------------------------------------------------------------- writing

    public function test_it_sets_the_name_and_answers_with_what_was_stored(): void
    {
        $response = $this->edit(['name' => 'Ada Lovelace']);

        $response->assertOk();
        $this->assertSame('Ada Lovelace', $response->json('profile.name'));
        $this->assertSame('AL', $response->json('profile.initials'));
        $this->assertSame('Ada Lovelace', DB::table('users')->where('id', $this->owner->id)->value('full_name'));
    }

    /**
     * ⚠️ `users.timezone` DECIDES WHOSE DAY IT IS, so it decides which tasks are
     * late, what "today" means on My tasks and when a reminder fires. A phone
     * knows which country it is in; a reader who moves and cannot say so from
     * the device they carry has wrong reminders until they open a laptop.
     */
    public function test_it_sets_the_time_zone(): void
    {
        $this->edit(['timezone' => 'Europe/Rome'])->assertOk();

        $this->assertSame('Europe/Rome', DB::table('users')->where('id', $this->owner->id)->value('timezone'));
    }

    public function test_clearing_the_time_zone_is_a_choice_and_not_a_failure_to_answer(): void
    {
        $this->edit(['timezone' => 'Europe/Rome'])->assertOk();
        $this->edit(['timezone' => null])->assertOk();

        $this->assertNull(DB::table('users')->where('id', $this->owner->id)->value('timezone'));
    }

    /**
     * ⚠️ A PATCH MEANS WHAT IT SAYS. Sending only a time zone must not blank a
     * name, which is what `required` on the other field would have done to
     * every caller that sent one thing.
     */
    public function test_sending_one_field_leaves_the_other_alone(): void
    {
        $this->edit(['name' => 'Ada Lovelace'])->assertOk();
        $this->edit(['timezone' => 'Europe/Rome'])->assertOk();

        $row = DB::table('users')->where('id', $this->owner->id)->first();

        $this->assertSame('Ada Lovelace', $row->full_name);
        $this->assertSame('Europe/Rome', $row->timezone);
    }

    public function test_it_refuses_a_zone_that_is_not_one(): void
    {
        $this->edit(['timezone' => 'Middle/Earth'])->assertStatus(422);
    }

    public function test_it_refuses_an_empty_name_rather_than_storing_one(): void
    {
        $this->edit(['name' => '  '])->assertStatus(422);
    }

    // ------------------------------------------------------------ the wall

    /**
     * ⚠️ THIS IS THE TEST THAT MATTERS. Every one of these is an act that
     * should cost a session and a second factor, and a device token is a
     * long-lived credential sitting in a keychain on a phone that can be
     * stolen. `sometimes` means an unknown key is simply not written — this
     * asserts it, so that adding one is a deliberate change to this file rather
     * than a field that quietly starts working.
     */
    public function test_a_phone_cannot_change_anything_that_costs_a_second_factor(): void
    {
        $before = DB::table('users')->where('id', $this->owner->id)->first();

        $this->edit([
            'email' => 'someone@else.test',
            'password' => 'hunter2hunter2',
            'password_hash' => 'hunter2hunter2',
            'is_superadmin' => true,
            'two_factor_secret' => null,
            'is_active' => false,
        ])->assertOk();

        $after = DB::table('users')->where('id', $this->owner->id)->first();

        $this->assertSame($before->email, $after->email);
        $this->assertSame($before->password_hash, $after->password_hash);
        $this->assertSame($before->is_superadmin, $after->is_superadmin);
        $this->assertSame($before->is_active, $after->is_active);
    }

    // ------------------------------------------------- the handle and the language

    public function test_it_sets_the_handle_colleagues_type_to_mention_somebody(): void
    {
        $this->edit(['username' => 'ada'])->assertOk()->assertJsonPath('profile.username', 'ada');

        $this->assertSame('ada', DB::table('users')->where('id', $this->owner->id)->value('username'));
    }

    /**
     * ⚠️ CLEARING IT IS A CHOICE, NOT A FAILURE TO ANSWER — the same rule the
     * time zone follows. An account with no handle cannot be mentioned, which
     * is a thing somebody may want.
     */
    public function test_the_handle_can_be_cleared(): void
    {
        $this->edit(['username' => 'ada'])->assertOk();
        $this->edit(['username' => null])->assertOk();

        $this->assertNull(DB::table('users')->where('id', $this->owner->id)->value('username'));
    }

    public function test_it_refuses_a_handle_somebody_else_holds(): void
    {
        $other = $this->admin('other');
        DB::table('users')->where('id', $other->id)->update(['username' => 'taken']);

        $this->edit(['username' => 'taken'])->assertStatus(422);
    }

    /**
     * ⚠️ NO LONGER ABOUT MENTIONS — a mention is `<@id>` now, and never reads
     * this column. The character set stays restricted for the invite lookup
     * that still reads it, {@see \App\Contracts\HostDirectory::idsForUsernames()}:
     * a handle with a space or an `@` in it is one nobody could type into an
     * invite either.
     */
    public function test_it_refuses_a_handle_that_could_never_be_invited_by(): void
    {
        $this->edit(['username' => 'ada lovelace'])->assertStatus(422);
        $this->edit(['username' => '@ada'])->assertStatus(422);
    }

    public function test_it_sets_the_language_the_web_and_the_emails_speak(): void
    {
        $this->edit(['language' => 'it'])->assertOk()->assertJsonPath('profile.language', 'it');

        $this->assertSame('it', DB::table('users')->where('id', $this->owner->id)->value('language_preference'));
    }

    public function test_it_refuses_a_language_the_product_does_not_ship(): void
    {
        $this->edit(['language' => 'hr'])->assertStatus(422);
    }

    /**
     * ⚠️ RESOLVED, NOT THE RAW COLUMN. `language` stays null — nobody chose —
     * and `locale` answers what `SetApiActionLocale` and the activity feed's
     * sync scope would compute for the same caller: the workspace's own
     * language, {@see \App\Support\Locales::forPerson()}.
     */
    /**
     * @return void writes the workspace's language, spelled the way
     *         {@see \Tests\Feature\WorkspaceLanguageTest} does it.
     */
    private function setWorkspaceLocale(string $tag): void
    {
        \App\Support\Tenancy\TenantContext::apply([self::TENANT], self::TENANT);
        \App\Support\Settings::set(\App\Support\Locales::SETTING, $tag);
    }

    public function test_a_null_language_under_an_italian_workspace_answers_locale_it(): void
    {
        $this->setWorkspaceLocale('it');

        $profile = $this->show()->assertOk()->json('profile');

        $this->assertNull($profile['language']);
        $this->assertSame('it', $profile['locale']);
    }

    public function test_a_chosen_language_wins_over_the_workspace(): void
    {
        $this->setWorkspaceLocale('it');

        $this->edit(['language' => 'es']);

        $profile = $this->show()->assertOk()->json('profile');

        $this->assertSame('es', $profile['language']);
        $this->assertSame('es', $profile['locale']);
    }

    public function test_language_names_lists_every_offered_language(): void
    {
        $profile = $this->show()->assertOk()->json('profile');

        $this->assertSame(
            array_combine($profile['languages'], array_map(
                fn (string $tag) => \App\Support\Locales::name($tag),
                $profile['languages']
            )),
            $profile['language_names']
        );
    }

    // ------------------------------------------------------------ the picture

    /**
     * ⚠️ THE WHOLE REASON THIS ROUTE EXISTS. The web serves a face from
     * `/account/profile/avatar/{user}`, inside the SESSION guard — a bearer
     * token gets the sign-in page where it expected a JPEG. Until this route
     * there was no avatar on a phone at all, and the profile payload said so.
     */
    public function test_the_photo_is_404_until_there_is_one_and_then_it_is_bytes(): void
    {
        Storage::disk('local')->deleteDirectory(AvatarService::DIRECTORY);

        $this->getJson('/api/v1/profile/photo', $this->headers())->assertNotFound();
        $this->assertFalse($this->show()->assertOk()->json('profile.has_photo'));

        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('me.jpg', 400, 400)],
            $this->headers()
        )->assertOk()->assertJsonPath('profile.has_photo', true);

        $shown = $this->get('/api/v1/profile/photo', $this->headers());

        $shown->assertOk();
        $this->assertNotEmpty($shown->streamedContent() ?: $shown->getContent());
    }

    /**
     * No bearer token at all — the desktop's own reason this route exists
     * beside the web's session-guarded one (`apps/desktop/src/chrome/
     * profilePhoto.ts`).
     */
    public function test_the_photo_route_refuses_a_caller_with_no_token(): void
    {
        $this->getJson('/api/v1/profile/photo')->assertUnauthorized();
    }

    /**
     * ⚠️ A FACE IS NOT SOMETHING TO LEAVE IN A SHARED PROXY, and the web's own
     * route carries the measurement: `response()->file($file, [headers])` calls
     * `setPublic()` after the headers handed to it, so the comment said private
     * and the wire said public for the whole life of that route.
     */
    public function test_the_photo_is_never_cacheable_by_a_shared_proxy(): void
    {
        Storage::disk('local')->deleteDirectory(AvatarService::DIRECTORY);

        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('me.jpg', 400, 400)],
            $this->headers()
        )->assertOk();

        $cache = (string) $this->get('/api/v1/profile/photo', $this->headers())
            ->assertOk()
            ->headers->get('Cache-Control');

        $this->assertStringContainsString('private', $cache);
        $this->assertStringNotContainsString('public', $cache);
    }

    public function test_it_refuses_a_picture_that_is_not_one(): void
    {
        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->create('notes.txt', 4, 'text/plain')],
            $this->headers()
        )->assertStatus(422);
    }

    public function test_a_read_only_token_may_see_the_photo_and_not_replace_it(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        // 404 rather than 403: reading is allowed, and there is no picture yet.
        Storage::disk('local')->deleteDirectory(AvatarService::DIRECTORY);
        $this->getJson('/api/v1/profile/photo', $headers)->assertNotFound();

        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('me.jpg', 400, 400)],
            $headers
        )->assertForbidden();
    }

    public function test_a_read_only_token_may_read_the_profile_and_not_write_it(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $this->getJson('/api/v1/profile', $headers)->assertOk();
        $this->patchJson('/api/v1/profile', ['name' => 'Nope'], $headers)->assertForbidden();
    }

    // ------------------------------------------------- the password and the address

    /**
     * ⚠️ THE CURRENT PASSWORD IS THE WHOLE GUARD, so this is the test that
     * matters. A device token is what a stolen unlocked handset already has;
     * what it does not have is knowledge, and without this assertion the two
     * routes below are an account takeover with a bearer token.
     */
    public function test_a_password_change_is_refused_without_the_current_one(): void
    {
        $before = DB::table('users')->where('id', $this->owner->id)->value('password_hash');

        $this->postJson('/api/v1/profile/password', [
            'password' => 'a-long-enough-password',
        ], $this->headers())->assertStatus(422);

        $this->postJson('/api/v1/profile/password', [
            'current_password' => 'not-the-password',
            'password' => 'a-long-enough-password',
        ], $this->headers())->assertStatus(422);

        $this->assertSame($before, DB::table('users')->where('id', $this->owner->id)->value('password_hash'));
    }

    public function test_it_changes_the_password_when_the_current_one_is_given(): void
    {
        $before = DB::table('users')->where('id', $this->owner->id)->value('password_hash');

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-much-longer-password',
        ], $this->headers())->assertOk();

        $after = DB::table('users')->where('id', $this->owner->id)->value('password_hash');

        $this->assertNotSame($before, $after);
        $this->assertTrue(Hash::check('a-much-longer-password', (string) $after));
    }

    public function test_it_refuses_a_password_shorter_than_the_web_would_take(): void
    {
        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'short',
        ], $this->headers())->assertStatus(422);
    }

    /**
     * ⚠️ EVERY OTHER PAIRED DEVICE GOES AND THIS ONE STAYS. Changing a password
     * is what somebody does when they think another person has one — a paired
     * tablet left behind is exactly what they were trying to undo — and signing
     * them out of the handset they are holding, as a reward for changing it,
     * is the interaction nobody would use twice.
     */
    public function test_a_password_change_revokes_every_other_device_and_keeps_this_one(): void
    {
        $other = $this->owner->createToken('tablet')->plainTextToken;
        $mine = $this->headers();

        $this->getJson('/api/v1/profile', ['Authorization' => 'Bearer ' . $other])->assertOk();

        // ⚠️ SANCTUM CACHES THE RESOLVED TOKEN ON THE GUARD, and one application
        // serves every request in a test method — so without this the change
        // below runs as the TABLET, keeps the tablet and revokes the phone. In
        // production each request builds its own application and cannot do
        // this; here it silently inverts the assertion.
        $this->app['auth']->forgetGuards();

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-much-longer-password',
        ], $mine)->assertOk();

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/profile', ['Authorization' => 'Bearer ' . $other])->assertUnauthorized();

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/profile', $mine)->assertOk();
    }

    /**
     * ⚠️ SOMEBODY WHO ARRIVED OVER GOOGLE HAS NO PASSWORD TO TYPE, AND THAT IS
     * WHY THE PHONE MAY TOUCH NEITHER CREDENTIAL. The first version of this test
     * asserted the opposite — that such an account could SET a password with
     * the token alone, copying `PasswordRequest`'s exception — and the review
     * that replaced it found the takeover: set a password with no knowledge,
     * change the address with the password just set, own the account. The
     * web's exception sits behind a fresh second-factor session; the API has
     * only the token, so with nothing to check it refuses and says where to go.
     */
    public function test_an_account_with_no_password_is_sent_to_the_web_for_both(): void
    {
        DB::table('users')->where('id', $this->owner->id)->update(['password_hash' => null]);

        $this->assertFalse($this->show()->assertOk()->json('profile.has_password'));

        $this->postJson('/api/v1/profile/password', [
            'password' => 'a-brand-new-password',
        ], $this->headers())
            ->assertStatus(403)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', __('api.credential_needs_password'));

        $this->postJson('/api/v1/profile/email', [
            'email' => 'moved@piju.test',
        ], $this->headers())
            ->assertStatus(403)
            ->assertJsonPath('success', false);

        $this->assertNull(DB::table('users')->where('id', $this->owner->id)->value('password_hash'));
        $this->assertSame(
            (string) $this->owner->email,
            DB::table('users')->where('id', $this->owner->id)->value('email')
        );
    }

    public function test_the_address_is_refused_without_the_current_password(): void
    {
        $this->postJson('/api/v1/profile/email', [
            'email' => 'moved@piju.test',
        ], $this->headers())->assertStatus(422);

        $this->assertSame(
            (string) $this->owner->email,
            DB::table('users')->where('id', $this->owner->id)->value('email')
        );
    }

    /**
     * ⚠️ THE ADDRESS DOES NOT MOVE HERE ANY MORE — plan §3.5. This test used
     * to assert `users.email` moved in the same request; now the request only
     * starts a `change`, mailed to the NEW address, and the account keeps
     * answering to the old one until that link is opened —
     * {@see EmailChangeConfirmationTest} covers the link itself.
     */
    public function test_it_starts_a_pending_change_when_the_current_password_is_given(): void
    {
        Notification::fake();

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved@piju.test',
        ], $this->headers())
            ->assertOk()
            ->assertJsonPath('profile.email', (string) $this->owner->email)
            // ⚠️ THE MARKER A PHONE NEEDS TO SAY "WAITING FOR CONFIRMATION"
            // rather than reading `success: true` and the OLD address as
            // proof nothing happened — a review caught this endpoint
            // answering with no pending marker at all.
            ->assertJsonPath('profile.pendingEmail.email', 'moved@piju.test')
            ->assertJsonPath('profile.pendingEmail.pending', true);

        $this->assertSame(
            (string) $this->owner->email,
            DB::table('users')->where('id', $this->owner->id)->value('email')
        );

        Notification::assertSentOnDemand(
            ConfirmEmail::class,
            fn ($notification, $channels, $notifiable): bool => ($notifiable->routes['mail'] ?? null) === 'moved@piju.test'
        );

        $this->assertSame(
            1,
            DB::table('email_verifications')
                ->where('user_id', $this->owner->id)
                ->where('purpose', 'change')
                ->where('email', 'moved@piju.test')
                ->whereNull('consumed_at')
                ->count()
        );
    }

    public function test_it_refuses_an_address_somebody_else_holds(): void
    {
        $other = $this->admin('other');

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => (string) $other->email,
        ], $this->headers())->assertStatus(422);
    }

    /**
     * ⚠️ AND THE PATCH STILL CANNOT TOUCH EITHER. The two acts have their own
     * routes precisely so that the ordinary profile save — a name, a handle, a
     * zone — never carries a credential change, whatever a client sends.
     */
    public function test_the_ordinary_profile_patch_still_refuses_both(): void
    {
        $before = DB::table('users')->where('id', $this->owner->id)->first();

        $this->edit([
            'email' => 'someone@else.test',
            'password' => 'a-much-longer-password',
        ])->assertOk();

        $after = DB::table('users')->where('id', $this->owner->id)->first();

        $this->assertSame($before->email, $after->email);
        $this->assertSame($before->password_hash, $after->password_hash);
    }

    /**
     * ⚠️ THE PASSWORD ROUTE, NOT THE ADDRESS ONE ANY MORE — a review finding
     * split this test in two. `/v1/profile/password` sets a credential and
     * stays gated on `WRITE`; see
     * {@see test_a_read_only_token_may_still_ask_to_move_the_address()} for
     * why `/v1/profile/email` no longer belongs beside it.
     */
    public function test_a_read_only_token_may_not_change_the_password(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-much-longer-password',
        ], $headers)->assertForbidden();
    }

    /**
     * ⚠️ THIS USED TO ANSWER `assertForbidden()`, AND THAT WAS THE BUG — a
     * review finding. `/v1/profile/email` is one of
     * `App\Http\Middleware\RequireConfirmedEmailForApi`'s own escape-hatch
     * routes: it is about the ACCOUNT, not about tasks, but it was gated on
     * `ability:tasks:write` anyway. The wall runs AHEAD of Sanctum's
     * `CheckForAnyAbility` in the stack and knows nothing about that gate, so
     * a `tasks:read`-only token walled for an unproven address met Sanctum's
     * raw `{"message":"Invalid ability provided."}` here — not this
     * application's `{success, error: {code}}` shape, and no way to fix the
     * address that was walling it in the first place. `WRITE` still implies
     * `READ` (`DeviceTokens::implied()`), so a write-capable token keeps
     * working exactly as before; only the read-only case changed, and it
     * changed on purpose. The walled case itself is pinned in
     * `tests/Feature/ApiEmailConfirmationTest::
     * test_a_read_only_token_can_use_the_escape_hatch()`; this is the
     * ordinary, un-walled one.
     */
    public function test_a_read_only_token_may_still_ask_to_move_the_address(): void
    {
        Notification::fake();

        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved-' . bin2hex(random_bytes(4)) . '@piju.test',
        ], $headers)->assertOk();
    }

    public function test_an_unauthenticated_caller_is_refused_both_ways(): void
    {
        $this->getJson('/api/v1/profile')->assertUnauthorized();
        $this->patchJson('/api/v1/profile', ['name' => 'Nope'])->assertUnauthorized();
    }
}
