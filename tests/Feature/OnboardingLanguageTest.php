<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Locales;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The language somebody is met in, before they have an account to ask.
 *
 * ⚠️ THE PAGE THAT HAS TO BE IN THE READER'S LANGUAGE IS THE FIRST ONE THEY
 * EVER SEE, and it was the one page in the product that could not be. Every
 * language control here writes a row — `users.language_preference`, the
 * workspace `locale` setting — and a stranger on the register form has
 * neither, so registration was served in `APP_LOCALE` to everybody on earth.
 *
 * ⚠️ TWO MECHANISMS, AND THEY ARE NOT THE SAME MECHANISM. `Accept-Language` is
 * the machine's own language and arrives on the first request, so it decides
 * what the form is DRAWN in; the switch in the sign-in shell is a deliberate
 * choice and is the only one of the two that reaches a column. The tests below
 * are grouped by that distinction, because the interesting failures are all
 * cases of one being treated as the other.
 *
 * @package Tests\Feature
 */
class OnboardingLanguageTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('register|127.0.0.1');
    }

    /**
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'full_name' => 'New Person',
            'email' => 'new@piju.test',
            'password' => self::PASSWORD,
            'password_confirmation' => self::PASSWORD,
        ], $overrides);
    }

    /**
     * The workspace made for somebody by their own signup.
     *
     * ⚠️ READ WITH THE CONTEXT RE-APPLIED, the pattern
     * {@see WorkspaceLanguageTest} uses throughout: `settings` is
     * policy-protected, and the request that just ran left the connection in
     * whichever tenant the middleware last resolved.
     *
     * @param User $person
     * @return string|null
     */
    private function workspaceLanguageOf(User $person): ?string
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('tenants')
            ->where('personal_for_user_id', (int) $person->id)
            ->value('id');

        $this->assertNotSame(0, $id, 'the new account has no personal workspace.');

        TenantContext::apply([self::TENANT, $id], self::TENANT);

        return Locales::forWorkspace($id);
    }

    // ── The machine's own language ─────────────────────────────────────────

    /**
     * ⚠️ ASSERTED ON A STRING THAT DIFFERS BETWEEN LOCALES, which is the rule
     * `BrowserTranslationsTest` exists to enforce: asserting that a page merely
     * contains SOMETHING is what passes whatever language it came out in.
     */
    public function test_the_register_form_is_drawn_in_the_language_the_machine_asks_for(): void
    {
        $response = $this->withHeader('Accept-Language', 'it-IT,it;q=0.9,en;q=0.8')
            ->get('/register');

        $response->assertOk()
            ->assertSee(trans('auth.register_lead', [], 'it'))
            ->assertDontSee(trans('auth.register_lead', [], 'en'))
            ->assertSee('lang="it"', false);
    }

    /**
     * ⚠️ AN ANSWER THAT DEPENDS ON A HEADER HAS TO SAY SO. A cache is entitled
     * to serve one stored copy of a URL to everybody unless the response names
     * what varied — and the sign-in page is the most cacheable-looking page in
     * the product: no session to speak of, identical for every reader, and now
     * in a different language per reader.
     */
    public function test_a_page_decided_by_the_header_says_it_varies_by_it(): void
    {
        $response = $this->withHeader('Accept-Language', 'it')->get('/register');

        // ⚠️ `Vary` NAMES EVERY HEADER THE ANSWER DEPENDS ON, AND THERE ARE TWO
        // NOW. Inertia's middleware adds `X-Inertia` to every web response —
        // any of these URLs could one day answer an Inertia visit differently —
        // and `SetUserLocale` appends `Accept-Language` after it. An equality
        // assertion read the FIRST value and started failing the day Inertia
        // arrived, on a header that had become MORE correct rather than less.
        //
        // ⚠️ AND THEY ARRIVE AS TWO SEPARATE `Vary` LINES, WHICH IS WHY
        // `headers->get()` IS THE WRONG READER HERE. It answers the FIRST value
        // of a repeated header, so it says `X-Inertia` over a response that
        // also says `Accept-Language` — valid HTTP, and equivalent to one
        // comma-joined line, but not what a single-value accessor reports.
        //
        // ⚠️ AND THE ASSERTION IS ABOUT THE LIST, NOT ITS ORDER. Which of the
        // two comes first depends on middleware ordering, which is a thing this
        // product changes for reasons that have nothing to do with caching.
        $vary = [];

        foreach ($response->headers->all()['vary'] ?? [] as $line) {
            foreach (explode(',', (string) $line) as $name) {
                $vary[] = strtolower(trim($name));
            }
        }

        $this->assertContains('accept-language', $vary, 'the page is chosen by this header and must say so');
    }

    public function test_a_language_this_application_does_not_carry_leaves_the_page_in_english(): void
    {
        $this->withHeader('Accept-Language', 'hr-HR,hr;q=0.9')
            ->get('/register')
            ->assertOk()
            ->assertSee(trans('auth.register_lead', [], 'en'));
    }

    /**
     * ⚠️ THE HEADER IS A HINT AND NEVER A SETTING. Writing it into
     * `language_preference` would take away what a null column means — "whatever
     * my workspace speaks", the answer the profile tab offers by name — from
     * every account created from then on, for a preference nobody expressed.
     * A laptop carried abroad, or one machine borrowed for an afternoon, must
     * not decide what somebody reads in for ever.
     */
    public function test_the_header_alone_writes_nothing_onto_the_account(): void
    {
        $this->withHeader('Accept-Language', 'it-IT,it;q=0.9')
            ->post('/register', $this->payload())
            ->assertRedirect();

        $this->assertNull(
            User::where('email', 'new@piju.test')->firstOrFail()->language_preference,
            'a detected language was stored as though somebody had chosen it.'
        );
    }

    /**
     * ⚠️ AND THE WORKSPACE IS WHERE THE DETECTED LANGUAGE DOES LAND, which is
     * the whole reason the paragraph above costs nothing. `TenantProvisioner`
     * seeds the new workspace with the language its maker arrived in, so
     * `SetUserLocale` answers Italian on every later request through the
     * workspace step — no column written, and a setting an admin can see and
     * change.
     *
     * ⚠️ THE SECOND REQUEST DELIBERATELY CARRIES NO HEADER. With one, this test
     * would pass on the detection alone and say nothing about what signup
     * stored.
     */
    public function test_the_detected_language_is_kept_as_the_new_workspaces_own(): void
    {
        $this->withHeader('Accept-Language', 'it-IT,it;q=0.9')
            ->post('/register', $this->payload())
            ->assertRedirect();

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertSame('it', $this->workspaceLanguageOf($person));

        $this->get('/account/profile')->assertOk();

        $this->assertSame(
            'it',
            app()->getLocale(),
            'a request with no Accept-Language fell back past the workspace the signup just seeded.'
        );
    }

    /**
     * ⚠️ THE ORDER, FROM THE BOTTOM UP. `WorkspaceLanguageTest` pins the
     * person's column against their workspace; these two pin the header against
     * both of them, and it has to lose to each. A workspace that set a language
     * decided something; a browser merely reports one, and a French-configured
     * laptop must not put a whole workspace into a language nobody there set.
     */
    public function test_a_persons_own_language_outranks_the_header(): void
    {
        $chose = $this->admin('chose');
        $chose->forceFill(['language_preference' => 'es'])->save();

        $this->actingAs($chose)
            ->withHeader('Accept-Language', 'it-IT,it;q=0.9')
            ->get('/account/profile')
            ->assertOk();

        $this->assertSame('es', app()->getLocale());
    }

    public function test_the_workspaces_language_outranks_the_header(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => 'it'])
            ->assertRedirect();

        $this->actingAs($this->admin('chose-nothing'))
            ->withHeader('Accept-Language', 'es-ES,es;q=0.9')
            ->get('/account/profile')
            ->assertOk();

        $this->assertSame('it', app()->getLocale());
    }

    // ── The switch, for when the machine is wrong ──────────────────────────

    /**
     * ⚠️ THE PAGE IS INERTIA NOW, SO THE OFFER LIVES IN THE PROPS BLOB, NOT
     * IN RENDERED HTML. `/login` answers with no SSR gateway running in the
     * test process, so the only markup on the page is the `<script
     * data-page>` tag's JSON — asserting `assertDontSee('?lang=en')` against
     * that JSON was really asserting "the JSON does not contain the
     * substring `?lang=en`," which is one edit away from testing nothing at
     * all. `RendersGuestScreen::guestScreen()` builds `langs[].href` as
     * `null` for the CURRENT locale and a real URL, carrying `lang=<code>`,
     * for every other one — that is the fact this test exists to pin.
     */
    public function test_the_shell_offers_every_other_language_and_does_not_link_the_current_one(): void
    {
        $this->get('/login')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/Login')
                    ->has('langs', count(Locales::shipped()))
                    ->where('langs', function ($langs): bool {
                        foreach ($langs as $lang) {
                            if ($lang['current']) {
                                $this->assertNull(
                                    $lang['href'],
                                    sprintf('the current language (%s) must carry no href.', $lang['code'])
                                );
                            } else {
                                $this->assertIsString(
                                    $lang['href'],
                                    sprintf('the offer for %s must carry a real href.', $lang['code'])
                                );
                                $this->assertStringContainsString('lang=' . $lang['code'], $lang['href']);
                            }
                        }

                        return true;
                    });
            });
    }

    /**
     * ⚠️ THE PARAMETER IS AN INSTRUCTION, NOT PART OF THE PAGE'S IDENTITY —
     * the same reason `?org=` is answered with a redirect. Left in the address
     * bar, every link copied from that page carries a language switch and every
     * back-button press re-applies one.
     *
     * ⚠️ AND THE TARGET IS THE REQUEST'S OWN URL. This page is on the host that
     * takes a password, where AGENTS.md's rule is that no redirect may read a
     * request parameter — so this asserts the exact path, not merely that a
     * redirect happened.
     *
     * ⚠️ THE SECOND HALF IS A PROP ASSERTION, NOT `assertSee`. The lead
     * sentence reaches the page inside the `<script data-page>` JSON, and
     * `assertSee` against that JSON was proving the ENCODING (whether the
     * accented `ó` in `Iniciar sesión` happened to survive `\uXXXX`-escaping
     * intact) rather than the thing this test is named for: which locale
     * answered. Reading the `lead` prop through `assertInertia` proves the
     * locale regardless of how the JSON encodes it.
     */
    public function test_the_switch_is_answered_with_a_redirect_to_the_same_page_without_it(): void
    {
        $this->get('/login?lang=es')->assertRedirect(url('/login'));

        $this->get('/login')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/Login')
                    ->where('lead', trans('auth.sign_in_lead', [], 'es'));
            });
    }

    public function test_the_switch_beats_what_the_machine_says(): void
    {
        $this->get('/register?lang=es')->assertRedirect();

        $this->withHeader('Accept-Language', 'it-IT,it;q=0.9')
            ->get('/register')
            ->assertOk()
            ->assertSee(trans('auth.register_lead', [], 'es'));
    }

    /**
     * ⚠️ ANYTHING ELSE IN THE ADDRESS RIDES ALONG. An invitation is opened at
     * `/join/{token}` and the two password pages carry a signed token — a
     * switch that dropped the rest of the URL would answer a language change by
     * throwing away the thing the page was for.
     */
    public function test_the_rest_of_the_address_survives_the_switch(): void
    {
        $this->get('/login?lang=it&sso=acme')
            ->assertRedirect(url('/login') . '?sso=acme');
    }

    /**
     * ⚠️ DROPPED, NOT REFUSED. The value is concatenated onto `lang/` and onto
     * a Vite entry name, so it cannot be trusted — and a 404 in front of a
     * sign-in form, over a language, is a worse answer than the page in
     * English. The redirect still happens: a `?lang=` left in the bar because
     * nothing shipped for it is a switch that looks pressed and did nothing.
     */
    public function test_a_language_this_application_does_not_carry_is_dropped(): void
    {
        $this->get('/login?lang=hr')->assertRedirect(url('/login'));

        $this->get('/login')->assertOk()->assertSee(trans('auth.sign_in_lead', [], 'en'));
    }

    public function test_a_traversal_in_the_switch_is_dropped(): void
    {
        $this->get('/login?lang=' . urlencode('../../etc/passwd'))
            ->assertRedirect(url('/login'));

        $this->get('/login')->assertOk()->assertSee(trans('auth.sign_in_lead', [], 'en'));
    }

    /**
     * ⚠️ A CHOICE IS THE ONE THING THAT REACHES THE COLUMN, and it has to,
     * because it is a fact about the person rather than about their machine:
     * somebody who picked Spanish on the way in should still be reading Spanish
     * after being invited into an Italian workspace. This is the other half of
     * {@see test_the_header_alone_writes_nothing_onto_the_account()}.
     */
    public function test_a_language_picked_on_the_way_in_is_kept_on_the_account(): void
    {
        $this->get('/register?lang=es')->assertRedirect();

        $this->withHeader('Accept-Language', 'it-IT,it;q=0.9')
            ->post('/register', $this->payload())
            ->assertRedirect();

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertSame('es', $person->language_preference);
        $this->assertSame(
            'es',
            $this->workspaceLanguageOf($person),
            'the workspace took the browser\'s language over the one its maker had just chosen.'
        );
    }

    /**
     * ⚠️ THE SWITCH HAS TO SURVIVE THE POST THAT COMES BACK. A registration
     * that fails validation is redisplayed, and a language kept in the query
     * string — or nowhere — would leave somebody reading their own language
     * until the first mistake and English afterwards. This is why the choice is
     * in the session and not in the URL.
     */
    public function test_a_refused_registration_comes_back_in_the_chosen_language(): void
    {
        $this->get('/register?lang=es')->assertRedirect();

        $this->post('/register', $this->payload(['email' => 'not-an-address']))
            ->assertRedirect();

        $this->get('/register')
            ->assertOk()
            ->assertSee(trans('auth.register_lead', [], 'es'));
    }

    /**
     * ⚠️ A POST IS NEVER ANSWERED WITH THE REDIRECT. Nothing in this
     * application posts a `?lang=` — the control is a link — but a redirect
     * answering a POST drops the body, so a form action that ever picked one up
     * would throw away the registration it was attached to rather than
     * mis-render it.
     */
    public function test_a_post_carrying_the_parameter_is_not_redirected(): void
    {
        $this->post('/register?lang=es', $this->payload())->assertRedirect();

        $this->assertNotNull(
            User::where('email', 'new@piju.test')->first(),
            'a POST carrying ?lang= was answered with the switch redirect and the account was never created.'
        );
    }
}
