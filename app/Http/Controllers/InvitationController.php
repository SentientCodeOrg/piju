<?php

/**
 * Invitations into a workspace: putting one out, and accepting them.
 *
 * ⚠️ MINTING IS NOT HERE ANY MORE. There was a `store()` beside `revoke()`
 * behind `POST /workspace/{tenant}/invite`, and it asked the People page's add
 * form's three questions over again — a role, an address, a set of boards —
 * differing only in that it always ended in a link. The page now has one
 * control and {@see WorkspacePeopleController::add()} is it: a link is what
 * that control mints for every address typed, account or not, or when the
 * box is empty.
 *
 * ⚠️ `show()`'S TWO BRANCHES ARE BOTH REACT NOW. Phase 7 ported the page a
 * guest sees at `/join/{token}` to `Auth/Join` through `RendersGuestScreen`;
 * the signed-in branch — the last work-surface Blade page in the product —
 * answers `App/Join` through `RendersAppScreen::appScreen()` instead of
 * `view('app.join', ...)`, and `resources/views/app/join.blade.php` is gone.
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §5
 * for the guest half of this split, which this change leaves untouched.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Services\InvitationRefused;
use App\Services\Ordering\TextFold;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\JoinIntent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Response as InertiaResponse;

class InvitationController extends Controller
{
    use AnswersSettingsPanel;
    use RendersAppScreen;
    use RendersGuestScreen;

    public function __construct(
        private readonly Invitations $invitations,
    ) {
    }

    /**
     * POST /workspace/{tenant}/invitations/{invitation}/revoke
     *
     * ⚠️ WITHOUT THIS A MINTED LINK COULD NOT BE STOPPED. It lives fourteen
     * days, it is a way into the workspace for whoever holds it, and until
     * now the only answers to "I sent that to the wrong address" were to wait
     * two weeks or to open a shell.
     *
     * ⚠️ THE WORKSPACE IS IN THE PATH AND THE ROW IS CHECKED AGAINST IT.
     * `invitations` is tenant-scoped, so its DELETE policy already refuses a
     * row outside the reader's memberships — and that is the reader's WHOLE
     * membership list, which is not the same question as "is this one of THIS
     * workspace's links". {@see Invitations::revoke()} names the tenant in
     * the query for exactly that reason.
     *
     * @param Request $request
     * @param int $tenant
     * @param int $invitation
     * @return RedirectResponse|JsonResponse
     */
    public function revoke(Request $request, int $tenant, int $invitation): RedirectResponse|JsonResponse
    {
        abort_unless($this->invitations->isAdminOf($tenant, (int) Auth::id()), 403);

        $gone = $this->invitations->revoke($tenant, $invitation);

        // A link that was taken between the page being drawn and the button
        // being pressed is not an error worth an error page — it is simply not
        // there any more, and the redraw will say so.
        $this->setFlashMessage(
            __($gone ? 'profile.invitation_revoked' : 'profile.invitation_gone'),
            $gone ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/workspace/people?workspace=' . $tenant . '#workspace-invites-pending');
    }

    /**
     * GET /join/{token} — what this link is for, and a button to take it.
     *
     * A guest sees a page saying to sign in or register first; the token is
     * remembered in their session so sign-in brings them straight back.
     *
     * ⚠️ THE GUEST BRANCH ONLY ANSWERS THROUGH `guestScreen()` NOW. `/join` is
     * not on `config('piju.auth_paths')`, so in production this GET is mostly
     * answered on the APPLICATION host — `RouteByHost` only crosses it the
     * other way, on the sign-in host, where it is not one of the paths served
     * — but nothing about which root view a controller picks depends on that:
     * `guestScreen()` sets it regardless of host. The signed-in branch below
     * answers through `appScreen()` now — with `appShell: false`, because this
     * page is on the app chrome without being a work surface —
     * see `joinAppProps()` for the six states it resolves server-side.
     *
     * @param Request $request
     * @param string $token
     * @return InertiaResponse
     */
    public function show(Request $request, string $token): InertiaResponse
    {
        $preview = Invitations::looksLikeToken($token) ? $this->invitations->preview($token) : null;

        if (!Auth::check()) {
            if ($preview !== null && !$preview['expired'] && !$preview['accepted']) {
                JoinIntent::remember($request, $token);
            }

            return $this->guestScreen($request, 'Auth/Join', $this->joinProps($preview));
        }

        $alreadyIn = $preview !== null && app(TenantProvisioner::class)
            ->isMember($preview['tenant_id'], (int) Auth::id());

        // ⚠️ `appShell: false`, AND IT IS THE PORT'S ONLY REAL DECISION.
        // `app/join.blade.php` passed no `moduleApp`, so it was NOT a work
        // surface: it drew the 32px page gutter (`body.app .app-page` removes
        // it) and the footer (both the layout and `Shell.tsx` hide it when the
        // flag is on). Left at the trait's default `true` this page lost both,
        // measured in a browser against the Blade it replaces — the content
        // column 32px left and 64px wider, and no footer at all.
        return $this->appScreen(
            $request,
            'App/Join',
            __('profile.join_title'),
            $this->joinAppProps($preview, $alreadyIn, $token),
            appShell: false,
        );
    }

    /**
     * The signed-in branch's props — `join.blade.php`'s five states plus `otherAccount`, said
     * once server-side because `PijuT`/`t()` reach only the `js` lang group
     * and every sentence on this page is in the `profile` ROOT group.
     *
     * ⚠️ THE ORDER BELOW IS THE BLADE'S OWN `@elseif` CHAIN, AND THE ORDER IS
     * THE LOGIC: unknown, THEN otherAccount (bound to another address), THEN accepted (used — which splits on `$alreadyIn`
     * for its hint), THEN expired, THEN `$alreadyIn` on its own, THEN the
     * offer. `accepted` is checked before `alreadyIn` so "used" wins over
     * "already in".
     *
     * ⚠️ NO "DECLINE" BUTTON ON THE OFFER, AND THAT IS DELIBERATE —
     * `join.blade.php`'s own long comment, carried across rather than
     * dropped: declining would have to revoke the link, which is the minting
     * admin's control and not the invitee's, and a button that only
     * navigates away, dressed as a decision, tells the admin nothing.
     * Leaving is the roster's job once they are in; until then, not pressing
     * accept is the whole of it. `declineNote` below is the sentence that
     * says so — there is no accompanying button on either side of the wire.
     *
     * @param array<string, mixed>|null $preview {@see Invitations::preview()}
     * @param bool $alreadyIn
     * @param string $token
     * @return array<string, mixed>
     */
    private function joinAppProps(?array $preview, bool $alreadyIn, string $token): array
    {
        if ($preview === null) {
            return [
                'token' => $token,
                'tenantChip' => null,
                'state' => [
                    'kind' => 'unknown',
                    'message' => __('profile.invitation_unknown'),
                    'hint' => __('profile.join_unknown_body'),
                    'seeWorkspacesLabel' => __('profile.join_see_workspaces'),
                ],
            ];
        }

        // ⚠️ THE WRONG ACCOUNT NEVER SEES THE OFFER — not the workspace's name,
        // not the address it is bound to. Checked before used/expired/alreadyIn
        // so none of those sentences can leak either; `accept()` keeps its own
        // refusal as the backstop.
        if ($preview['email'] !== null
            && TextFold::fold((string) Auth::user()->email) !== TextFold::fold($preview['email'])) {
            return [
                'token' => $token,
                'tenantChip' => null,
                'state' => [
                    'kind' => 'otherAccount',
                    'message' => __('profile.join_other_account'),
                    'hint' => __('profile.join_other_account_body', ['email' => (string) Auth::user()->email]),
                    'seeWorkspacesLabel' => __('profile.join_see_workspaces'),
                ],
            ];
        }

        $tenantChip = $preview['tenant_name'];

        if ($preview['accepted']) {
            return [
                'token' => $token,
                'tenantChip' => $tenantChip,
                'state' => $alreadyIn ? [
                    'kind' => 'used',
                    'alreadyIn' => true,
                    'message' => __('profile.invitation_used'),
                    'hint' => __('profile.join_already', ['name' => $preview['tenant_name']]),
                    'goHomeLabel' => __('profile.join_go_home'),
                ] : [
                    'kind' => 'used',
                    'alreadyIn' => false,
                    'message' => __('profile.invitation_used'),
                    'hint' => __('profile.join_used_by_somebody_else'),
                ],
            ];
        }

        if ($preview['expired']) {
            return [
                'token' => $token,
                'tenantChip' => $tenantChip,
                'state' => [
                    'kind' => 'expired',
                    'message' => __('profile.invitation_expired'),
                    'hint' => __('profile.join_expired_body', [
                        'name' => $preview['tenant_name'],
                        'days' => Invitations::LIFETIME_DAYS,
                    ]),
                ],
            ];
        }

        if ($alreadyIn) {
            return [
                'token' => $token,
                'tenantChip' => $tenantChip,
                'state' => [
                    'kind' => 'alreadyIn',
                    'message' => __('profile.join_already', ['name' => $preview['tenant_name']]),
                    'hint' => __('profile.join_already_body'),
                    'goHomeLabel' => __('profile.join_go_home'),
                ],
            ];
        }

        return [
            'token' => $token,
            'tenantChip' => $tenantChip,
            'state' => [
                'kind' => 'offer',
                'tenantName' => $preview['tenant_name'],
                'body' => __('profile.join_body', [
                    'name' => $preview['tenant_name'],
                    'role' => __('profile.role_' . $preview['role']),
                ]),
                'roleNote' => __('profile.join_role_note_' . $preview['role']),
                'accountNote' => $preview['email'] === null
                    ? __('profile.join_account_note', ['email' => (string) Auth::user()->email])
                    : __('profile.join_account_note_bound', ['email' => $preview['email']]),
                'keepsNote' => __('profile.join_keeps_note'),
                'acceptLabel' => __('profile.join_accept', ['name' => $preview['tenant_name']]),
                'declineNote' => __('profile.join_decline_note'),
            ],
        ];
    }

    /**
     * The guest branch's props — `auth/join.blade.php`'s four states, said
     * once. `eligible` is the Blade's own `@elseif`'s implicit else: not
     * unknown, not already accepted, not expired.
     *
     * @param array<string, mixed>|null $preview {@see Invitations::preview()}
     * @return array<string, mixed>
     */
    private function joinProps(?array $preview): array
    {
        $eligible = $preview !== null && !$preview['accepted'] && !$preview['expired'];

        $body = match (true) {
            $preview === null => __('profile.join_unknown_body'),
            (bool) $preview['accepted'] => __('profile.invitation_used'),
            (bool) $preview['expired'] => __('profile.invitation_expired'),
            default => __('profile.join_guest_body'),
        };

        return [
            'title' => __('profile.join_title'),
            'lead' => $preview === null
                ? __('profile.invitation_unknown')
                : __('profile.join_lead', ['name' => $preview['tenant_name']]),
            'brand' => $this->brand(),
            'body' => $body,
            'labels' => [
                'language' => __('auth.language'),
            ],
            // ⚠️ A REAL `<a href>`, NOT A `<Link>`. `/login` is an `auth_path`
            // and this page usually is not (see `show()`'s own note), so this
            // is a crossing — plan §3.6's rule that no guest screen may
            // `<Link>` across the split. `route('login')` is the identical
            // call `auth/join.blade.php` made; whichever host it names,
            // `RouteByHost` corrects a full load in one more redirect, which
            // costs nothing on a link nobody's XHR is waiting on.
            'signIn' => $eligible ? [
                'label' => __('auth.sign_in'),
                'href' => route('login'),
            ] : null,
            'registerPrompt' => $eligible ? [
                'note' => __('profile.join_no_account'),
                'label' => __('profile.join_register'),
                'href' => url('/register'),
            ] : null,
            'foot' => $this->foot(),
        ];
    }

    /**
     * POST /invitations/{invitation}/accept — take one addressed to you,
     * without the link.
     *
     * ⚠️ GATED ON `auth` AND NOTHING MORE, unlike every roster write on the
     * People page. It acts on no workspace the reader is in — that is the whole
     * point of it — so the tenant role is the wrong question. Which invitations are theirs is
     * answered from their own address, in the service, and never from the id
     * in the path.
     *
     * ⚠️ AND AN UNCONFIRMED ADDRESS ALONE IS NOT ENOUGH. `App\Services\Auth\EmailConfirmations`
     * is now the one place `email_verified_at` is written, so a PROVEN address
     * is the other way through — but somebody who has proven nothing still
     * needs the token this session put away when the link was opened, which
     * travels with the call. See {@see Invitations::acceptAddressedTo()} for
     * what both close.
     *
     * ⚠️ `settingsSaved()`, NOW — this had no `AnswersSettingsPanel` branch at
     * all, so a `fetch` from `App/Workspace/New` followed either redirect
     * silently and read BOTH as `{kind: 'refused', error: null}` (a stray HTML
     * body, not JSON): success looked exactly like failure. Every existing
     * caller sends no `X-Tasks-Panel` header — this Blade-era route has no
     * Blade page left pointing at it either, but the bare-POST behaviour is
     * kept byte-for-byte regardless — so `redirect('/workspace/new')` and
     * `redirect('/')` become `settingsSaved($request, '/workspace/new')` and
     * `settingsSaved($request, '/', [...])`, identical 302s until something
     * sends the header. `reload` on the success branch is the destination the
     * container follows under the panel header — the same key
     * `ProfileController::chooseWorkspace()` already answers and
     * `New.tsx`'s `onMakeDefault` already reads — so a reader who just joined
     * lands where the redirect always sent them, not on a full document
     * reload of wherever they happened to be.
     *
     * @param Request $request
     * @param int $invitation
     * @return RedirectResponse|JsonResponse
     */
    public function take(Request $request, int $invitation): RedirectResponse|JsonResponse
    {
        try {
            $tenant = $this->invitations->acceptAddressedTo(
                $invitation,
                Auth::user(),
                JoinIntent::held($request)
            );
        } catch (InvitationRefused $e) {
            $this->setFlashMessage(__('profile.' . $e->reason), 'error');

            return $this->settingsSaved($request, '/workspace/new');
        }

        JoinIntent::forget($request);
        // Land in the workspace just joined: it is what they came for.
        $request->session()->put('active_tenant_id', $tenant);
        $this->setFlashMessage(__('profile.invitation_accepted'), 'success');

        return $this->settingsSaved($request, '/', ['reload' => '/']);
    }

    /**
     * POST /invitations/{invitation}/decline — say no to one addressed to you.
     *
     * ⚠️ `auth` AND NOTHING MORE, for {@see take()}'s reason, and the address
     * proof is the service's: {@see Invitations::declineAddressedTo()} refuses
     * somebody else's id and a missing one with one sentence.
     *
     * @param Request $request
     * @param int $invitation
     * @return RedirectResponse|JsonResponse
     */
    public function decline(Request $request, int $invitation): RedirectResponse|JsonResponse
    {
        try {
            $this->invitations->declineAddressedTo($invitation, Auth::user());
        } catch (InvitationRefused $e) {
            $this->setFlashMessage(__('profile.' . $e->reason), 'error');

            return $this->settingsSaved($request, '/workspace/new');
        }

        $this->setFlashMessage(__('profile.invitation_declined'), 'success');

        return $this->settingsSaved($request, '/workspace/new');
    }

    /**
     * POST /join/{token} — take it, as the signed-in person.
     */
    public function accept(Request $request, string $token): RedirectResponse
    {
        if (!Invitations::looksLikeToken($token)) {
            return redirect('/join/' . $token)->withErrors(['invitation' => __('profile.invitation_unknown')]);
        }

        try {
            $tenant = $this->invitations->accept($token, Auth::user());
        } catch (InvitationRefused $e) {
            return redirect('/join/' . $token)->withErrors(['invitation' => __('profile.' . $e->reason)]);
        }

        JoinIntent::forget($request);
        // Land in the workspace just joined: it is what they came for.
        $request->session()->put('active_tenant_id', $tenant);
        $this->setFlashMessage(__('profile.invitation_accepted'), 'success');

        return redirect('/');
    }
}
