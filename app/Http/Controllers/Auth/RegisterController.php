<?php

/**
 * Register Controller
 *
 * Somebody who has never been here before.
 *
 * ⚠️ NOTHING FROM THE FORM DECIDES WHAT THE ACCOUNT IS. The insert below names
 * every column it writes, one at a time; there is no `$request->all()` and no
 * mass assignment, so `is_superadmin` and `is_active` cannot arrive from a
 * browser that added a field. A registration form is the one endpoint an
 * anonymous stranger can post to, and it is the last place to trust an array.
 *
 * ⚠️ `language_preference` IS WRITTEN AND STILL DOES NOT COME FROM THE FORM. It
 * comes from the session, put there by `SwitchesLanguage` after being checked
 * against the locales this application ships — so the payload cannot name it
 * and a value that is not a real language cannot reach the column. The reason
 * it is a session and not a hidden field is the rule above.
 *
 * ⚠️ AND ONLY A DELIBERATE CHOICE IS KEPT. `Accept-Language` decides what the
 * form is DRAWN in and is never written here: a null column means "whatever my
 * workspace speaks", which is the answer most people want and the one the
 * profile tab offers by name. Filling it from a header would take that away
 * from every new account for a preference nobody expressed — and the header is
 * read fresh on every request anyway, so nothing is lost by not storing it.
 * The workspace this signup creates DOES take the detected language, through
 * {@see \App\Services\TenantProvisioner}, which is the right place for it: a
 * default somebody can see and change on a settings screen.
 *
 * ⚠️ ONE FIELD DOES COME FROM THE FORM AND IS NOT TYPED BY ANYBODY: `timezone`,
 * filled by the browser from `Intl.DateTimeFormat()`. It names no authority —
 * it decides which hour a date is drawn at and nothing else — and it is cleaned
 * against PHP's own zone database before it reaches the insert, so the worst a
 * hostile value achieves is being discarded. It is written by name like the
 * rest; the rule above is untouched.
 *
 * ⚠️ AND IT GOES THROUGH THE PROVISIONING CONNECTION. Creating a tenant cannot
 * use the request connection — the INSERT policy wants an active tenant that
 * does not exist yet, and `INSERT .. RETURNING` applies the SELECT policy to the
 * new row, so the write succeeds and the read-back fails. See TenantProvisioner.
 *
 * ⚠️ AND EVERY REDIRECT THAT LEAVES THIS HOST IS `Inertia::location()`, NOT
 * `redirect()->away()`. The form is an Inertia visit since this batch crossed
 * it: the client follows a 302 with XHR and looks for one header, and a
 * response with no `x-inertia` on it ends at `dialog_default.show()` — an
 * error modal over the register card, on the one POST that creates an account.
 * `Inertia::location()` mints a 409 carrying `X-Inertia-Location` for an
 * Inertia request and a plain `Redirect::away()` for everything else — see
 * `SessionController`'s own docblock, which states the same rule for sign-in.
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Services\Auth\Social\SocialProvider;
use App\Services\Auth\Social\SocialProviders;
use App\Support\BrowserTimezone;
use App\Support\Demo;
use App\Support\Hosts;
use App\Support\Locales;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\JoinIntent;
use App\Support\PublishEditIntent;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use App\Services\TenantProvisioner;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

class RegisterController extends Controller
{
    use RendersGuestScreen;

    /**
     * GET /register
     *
     * ⚠️ EVERY SENTENCE ON THIS SCREEN IS BUILT HERE, WITH `__()` — the same
     * rule `SessionController::create()` states for sign-in. See plan §4.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function create(Request $request): InertiaResponse
    {
        return $this->guestScreen($request, 'Auth/Register', [
            'title' => __('auth.register'),
            'lead' => __('auth.register_lead'),
            'brand' => $this->brand(),
            'action' => route('register.store'),

            // `old('full_name')`/`old('email')` — echoed back to their own
            // author and to nobody else, exactly as the Blade fields' `value`
            // attributes were.
            'fullName' => (string) old('full_name', ''),
            'email' => (string) old('email', ''),

            'labels' => [
                'fullName' => __('auth.your_name'),
                'email' => __('auth.email'),
                'password' => __('auth.password_label'),
                'reveal' => __('auth.password_show'),
                'hide' => __('auth.password_hide'),
                'confirmPassword' => __('passwords.confirm_password'),
                'submit' => __('auth.register'),
                'language' => __('auth.language'),
            ],

            // ⚠️ THE SAME BUTTONS AS THE SIGN-IN PAGE, AND THEY DO THE SAME
            // THING — copied from `auth/register.blade.php`'s own note. There
            // is no separate "sign up with Google": a first arrival makes the
            // account and a later one finds it.
            'social' => [
                'orLabel' => __('auth.social_or'),
                'ways' => array_map(static fn (SocialProvider $way): array => [
                    'slug' => $way->slug(),
                    'label' => __('auth.social_continue', ['name' => $way->label()]),
                    'href' => route('social.redirect', ['provider' => $way->slug()]),
                ], SocialProviders::configured()),
            ],

            // ⚠️ THE LINK ITSELF, AND THE SENTENCE BESIDE IT — both props, so
            // the view draws neither with a translator of its own. `/login`
            // has answered with an Inertia response since batch 1, so the
            // container may cross to it with `<Link>` rather than a full
            // load (plan §3.6: "`<Link>` is for guest screen to guest
            // screen").
            'loginHref' => route('login'),
            'alreadyHaveAccount' => __('auth.already_have_an_account'),
            'signInLabel' => __('auth.sign_in'),

            'foot' => $this->foot(),
        ]);
    }

    /**
     * POST /register
     *
     * @param Request $request
     * @param TenantProvisioner $tenants
     * @return Response
     */
    public function store(Request $request, TenantProvisioner $tenants): Response
    {
        // ⚠️ BEFORE VALIDATION, AND THAT ORDER IS THE WHOLE GUARD. Run after
        // it, the budget is only ever spent by well-formed, non-duplicate
        // attempts — the ones least worth limiting. `unique:users,email` would
        // answer first, so a stranger could probe an unlimited number of
        // addresses and read registration status off the 422 body without the
        // counter ever moving. Every POST costs one attempt, whatever is in it.
        $this->throttle($request);

        $data = $request->validate([
            'full_name' => ['required', 'string', 'max:191'],
            'email' => ['required', 'email', 'max:191', 'unique:users,email',
                static fn ($attribute, $value, $fail) => Demo::isAddress((string) $value) ? $fail(__('demo.address_reserved')) : null],
            'password' => ['required', 'confirmed', Password::min(12)],
        ]);

        // ⚠️ NOT VALIDATED WITH THE REST, AND THAT IS THE POINT. A `timezone`
        // rule would turn a browser that reports something PHP does not know —
        // an old engine, a privacy extension that blanks the API — into a 422
        // on a registration form, which is an account lost over a display
        // preference. It is cleaned and kept, or dropped and forgotten; null
        // falls back to `piju.timezone`, which is what everybody had before
        // this field existed. See App\Support\BrowserTimezone.
        $zone = BrowserTimezone::clean($request->input('timezone'));

        // ⚠️ NULL UNLESS SOMEBODY PRESSED THE SWITCH, and null is a real answer
        // here rather than a missing one — see the class docblock. Read before
        // the transaction because the tenant provisioner inside it reads
        // `language_preference` back off the row to decide what language the
        // new workspace speaks, so the column has to be right on the INSERT
        // and not a moment later.
        $language = Locales::chosen();

        // ⚠️ THE ACCOUNT AND ITS WORKSPACE ARE ONE WRITE OR NEITHER.
        // `insertGetId` commits on its own, so a failure in personalTenantFor()
        // left a `users` row belonging to no tenant — and a person with no
        // membership is not a broken signup they can retry, it is an account
        // that signs in successfully to a COMPLETELY EMPTY application: every
        // policy is `tenant_id = ANY (app.tenant_ids)`, the list is empty, so
        // every read returns nothing and no screen says why. Both statements
        // ride the provisioning connection, so the transaction has to be
        // opened on that connection and not the default one.
        $userId = DB::connection('pgsql_provisioning')->transaction(
            function () use ($data, $tenants, $zone, $language): int {
                // ⚠️ CREATED THROUGH THE PROVISIONING ROLE, and the personal
                // tenant with it. Every person gets one at signup — a nullable
                // tenant anywhere else would put a hole in every policy.
                $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
                    'name' => $data['full_name'],
                    'full_name' => $data['full_name'],
                    'email' => $data['email'],
                    'password_hash' => Hash::make($data['password']),
                    'timezone' => $zone,
                    'language_preference' => $language,
                    'is_active' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                // ⚠️ THE LANGUAGE THIS REQUEST IS BEING ANSWERED IN, HANDED
                // OVER RATHER THAN LEFT TO BE FOUND. This is the workspace's
                // default language and it is what everybody who joins later
                // arrives in, so a signup from an Italian machine must not
                // start an English company. Passed explicitly because the
                // provisioner deliberately refuses to read the ambient locale
                // itself — a queue worker's is the last email it sent. See
                // TenantProvisioner::languageOf().
                $tenants->personalTenantFor($id, $data['full_name'], app()->getLocale());

                return $id;
            }
        );

        $user = User::findOrFail($userId);

        // ⚠️ `true`, UNCONDITIONALLY — THERE IS NO CHECKBOX ON THIS FORM.
        // Nobody is asked whether they meant to create the account they are
        // three fields into creating, so the answer cannot come from a box
        // that does not exist. The trade priced honestly: a recaller is 400
        // days (`CookieJar::forever()` is 576,000 minutes) against the 30 days
        // idle a session gets without one (`SESSION_LIFETIME=43200`, live
        // since 2026-09-15). Both are long; what makes the longer one right
        // HERE is whose credential it is. This door took a password the person
        // chose two minutes ago on this product's own front door — there is no
        // third party who can withdraw it, and the only lever over it is one
        // they hold themselves.
        Auth::login($user, true);

        // ⚠️ A FRESH SESSION ID FOR A FRESH ACCOUNT. Auth::login migrates the
        // session itself, so this is belt and braces — kept because the guard
        // that does it is the framework's, and registration should not depend
        // on that silently.
        $request->session()->regenerate();

        // ⚠️ AFTER THE TRANSACTION HAS COMMITTED, NEVER INSIDE IT. The account
        // and its workspace are one write or neither — the block above — and a
        // mail is a different kind of operation from an insert: a transport
        // that is down, or an address that is malformed in some way validation
        // missed, must not undo an account that already exists. See
        // `EmailConfirmations`' own docblock, which states the identical rule
        // from the other side of the same call.
        app(EmailConfirmations::class)->send($user, EmailConfirmations::SIGNUP);

        // ⚠️ `/verify-email` — EXCEPT FOR THE TWO CROSSINGS THAT ARE NOT
        // "WHERE SHALL WE PUT YOU NOW". Nothing this door creates has proven
        // the address it was typed with (plan §3.2's table), so a plain signup
        // lands on the confirmation screen rather than in the product. The two
        // exceptions are both requests that arrived mid-errand:
        //
        //   • an app handoff is a connect ceremony a native app started and is
        //     waiting on; answering it with a confirmation screen abandons the
        //     app at the one step it cannot retry on its own.
        //   • a held invitation is BETTER served by its own hop, because
        //     accepting an invitation that named this address is itself a
        //     proof of it (`Invitations::accept()` marks it) — so this person
        //     reaches a proven address faster through the join than through
        //     the mail we just sent them, and never meets the wall at all.
        //
        // Both were already `onwards()`'s own first two branches, and both
        // still answer an Inertia visit with a 409 the client can follow.
        // ⚠️ AND THE DESTINATION IS STILL NEVER A PARAMETER, on any of the
        // three paths — the one rule `onwards()` exists to keep.
        $errand = $this->heldErrand($request);

        return $errand ?? redirect()->route('verify-email');
    }

    /**
     * ⚠️ ON THE IP ALONE, WHICH IS THE OPPOSITE CHOICE FROM SIGN-IN. There is no
     * account to key on yet — the address is whatever the stranger typed — so
     * keying on it would let anybody register a thousand times by varying it.
     * The cost is that one office behind one NAT shares a budget, which is the
     * right trade for an endpoint that creates rows.
     *
     * @param Request $request
     * @return void
     * @throws ValidationException
     */
    private function throttle(Request $request): void
    {
        $key = 'register|' . $request->ip();

        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 3600);
    }

    /**
     * Where a finished registration goes, in the four doors' shared order —
     * copied from `SessionController::onwards()`, which this door's own
     * `AppHandoff::afterSignIn() ?? JoinIntent::afterSignIn() ?? redirect()->
     * away(...)` chain predates and that method's docblock explains in full.
     *
     * ⚠️ THE JOIN HOP IS ONE HOP, NOT TWO. `JoinIntent::afterSignIn()` answers
     * `redirect()->to('/join/'.$token)` — a path that is NOT on
     * `config('piju.auth_paths')`, so `RouteByHost` would answer it on this
     * host with a second `away()` to the application host, which under XHR is
     * the failure this whole change exists to remove. The destination is
     * built here instead: the token from the session (never from the
     * request) and the host from configuration.
     *
     * ⚠️ AND THE APP HANDOFF IS NOT ONE OF THESE. `AppHandoff::afterSignIn()`
     * lands on `login.app.confirm`, which is under `/login` and therefore on
     * THIS host — a plain 302 the Inertia client follows to another Inertia
     * response once batch 3 has landed.
     *
     * @param Request $request
     * @return Response
     */
    private function onwards(Request $request): Response
    {
        return $this->heldErrand($request) ?? Inertia::location($this->home());
    }

    /**
     * The errand this request arrived holding, or null.
     *
     * ⚠️ SPLIT OUT OF {@see onwards()} SO REGISTRATION CAN ANSWER TWO OF ITS
     * THREE BRANCHES AND NOT THE THIRD. A signup goes to `/verify-email`
     * rather than into the product — but an app waiting on a handoff, and an
     * invitation whose acceptance would prove this very address, are errands
     * somebody is already in the middle of. See `store()`'s own note.
     *
     * @param Request $request
     * @return Response|null
     */
    private function heldErrand(Request $request): ?Response
    {
        $handoff = AppHandoff::afterSignIn($request);

        if ($handoff !== null) {
            return $handoff;
        }

        $join = JoinIntent::pendingUrl($request);

        if ($join !== null) {
            return Inertia::location(Hosts::application($join));
        }

        $edit = PublishEditIntent::pendingUrl($request);

        return $edit === null ? McpOAuth::afterSignIn($request) : Inertia::location(Hosts::application($edit));
    }

    /**
     * Where a newly registered person lands.
     *
     * @return string
     */
    private function home(): string
    {
        return Hosts::application();
    }
}
