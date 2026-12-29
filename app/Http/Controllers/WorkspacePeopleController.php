<?php

/**
 * The people in a workspace: who is in it, who runs it, who is suspended,
 * and the one control that puts somebody there.
 *
 * ⚠️ `tenant_users` HAD NO SCREEN AT ALL. The column that decides settings and
 * billing has existed since the first tenancy migration and nothing listed it,
 * so a workspace could be joined through a link and left only through a
 * shell: no way to correct a role granted weeks ago, no way to stop somebody
 * acting without destroying their teams, and no way to take anybody out.
 *
 * ⚠️ ONE BOX, AND THE PRODUCT PICKS THE WAY IN. Adding and inviting were two
 * sections asking the same three questions — a role, an address, a set of
 * boards — and the add form already fell through to minting a link for an
 * address nobody held, so the second section was the first one's own fallback
 * given a heading of its own. {@see add()} is the single entry now: somebody
 * who has an account joins straight away, an address nobody has an account for
 * gets a link bound to it, and an empty box gets a link anybody may take.
 *
 * ⚠️ THE TWO OUTCOMES ARE STILL DIFFERENT ACTS, and the page says which one
 * happened. Joining straight away asks nobody's consent — the membership row
 * is written and the workspace is on their screens the next time they load a
 * page — while a link is taken by whoever holds it. What went is the choice
 * between two forms, never the distinction between two results.
 *
 * ⚠️ SUSPENSION IS ENFORCED NOWHERE NEAR HERE. It writes one column, and
 * {@see \App\Support\Tenancy\TenantContext::membershipsFor()} stops listing the
 * workspace for that person — so `app.tenant_ids` does not name it and every
 * policy in the database refuses them. Nothing on any screen has to remember to
 * check, which is the only version of this that stays true.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\InvitationMail;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use App\Services\WorkspacePreassignment;
use App\Services\WorkspaceSectionContext;
use App\Services\WorkspaceRoster;
use App\Support\Hosts;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\TenantRole;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Inertia\Response as InertiaResponse;

class WorkspacePeopleController extends Controller
{
    use AnswersSettingsPanel;
    use ManagesWorkspace;
    use RendersSectionScreen;
    use ResolvesTaskAccess;

    public function __construct(
        private readonly WorkspaceRoster $roster,
        private readonly Invitations $invitations,
        private readonly WorkspacePreassignment $preassignment,
        private readonly InvitationMail $mail,
    ) {
    }

    /**
     * GET /workspace/people
     *
     * ⚠️ `preassignNames` DID NOT CROSS. It was keyed by invitation id, and
     * Inertia serialises an int-keyed PHP array as a JSON OBJECT the moment
     * the keys are not a plain 0-based run — every id here — never the array
     * `Array<{...}>` the rest of this page's props are. Rather than carry a
     * `Record<string, string[]>` the view would have to re-key against
     * `invitationsPending`'s own ids, {@see describeEach()}'s names are
     * folded into each pending row as `grantsLine`, already joined and
     * already worded — exactly the sentence `people.blade.php:265-267` built
     * from the same map.
     *
     * ⚠️ AND `invite-link.js`'s COPY ACKNOWLEDGEMENT DOES NOT CROSS EITHER,
     * on purpose. That module reads the module-level `js.invite_copied` /
     * `js.invite_copy_failed` keys through `PijuT` and shows a UIkit toast —
     * it never swaps a label or draws a chip — so it is the one sentence on
     * this screen the BROWSER composes, and both keys already exist in the
     * `js` group (`lang/en/app.php:3690-3691`). `text.inviteCopy` below is a
     * different string entirely: the button's own static label
     * (`app.invite_copy`, "Copy link"), finished here like every other label
     * on the page.
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse|RedirectResponse
    {
        $chosen = $this->chosenWorkspace($request);

        // A personal workspace has no People tab: a kept link lands on General.
        if (!$request->routeIs('api.*') && WorkspaceSectionContext::forRequest($request)['personal']) {
            return redirect('/workspace?workspace=' . $chosen);
        }

        $me = $this->adminId();
        $workspace = $this->workspaceRow($chosen);
        $canEdit = TenantRole::isAdminOf($chosen, $me) && !($workspace['personal'] ?? false);

        // ⚠️ THE INVITATION LINK IS SHOWN ONCE AND ONLY ITS HASH IS KEPT, so
        // it arrives flashed by {@see mintLink()} and is gone on the next
        // read.
        // On `api.*` there is no session: the link came back in the add's own
        // JSON answer instead ({@see mintLink()}).
        $api = $request->routeIs('api.*');
        $invitationUrl = $api ? '' : (string) $request->session()->get('invitation_url', '');
        $invitationTenant = $api ? 0 : (int) $request->session()->get('invitation_tenant', 0);

        // The links nobody has taken yet. An admin could not see these at
        // all before: one is shown once when minted and never again, so the
        // only way to be sure an invitation existed was to mint a second.
        $pending = $this->invitations->pending($chosen);

        // What each outstanding link hands over when it is taken, by
        // invitation id — read now rather than stored then, so a team
        // renamed since is named as it is called today.
        //
        // ⚠️ ONE PAIR OF QUERIES FOR THE WHOLE TABLE, not two per row. Asking
        // `describe()` per invitation is an N+1 on a listing whose length is
        // whatever an admin has minted.
        $grantNames = $this->preassignment->describeEach(
            $chosen,
            array_column($pending, 'preassign', 'id')
        );

        // ⚠️ ONLY FOR SOMEBODY WHO IS SHOWN THE FORMS. `offer()` asks
        // `canManageSpace()` about every space in the workspace, and the
        // ticks it fills are drawn only when `canEdit` — a member reading
        // the roster paid for a picker that is never rendered.
        //
        // ⚠️ THE TEAMS ARE THE WORKSPACE'S AND THE BOARDS ARE THIS ADMIN'S.
        // A tenant admin runs the roster and reads no board, so offering
        // every board here would be a way onto all of them: add an account
        // you hold, grant it the payroll board, sign in as it.
        // {@see WorkspacePreassignment::offer()} carries the reasoning.
        $preassign = $canEdit
            ? $this->preassignment->offer($chosen, $me)
            : ['teams' => [], 'spaces' => []];

        $roleAriaLabels = [];
        foreach ($preassign['spaces'] as $space) {
            $roleAriaLabels[$space['id']] = __('app.workspace_preassign_role_label', ['space' => $space['name']]);
        }

        return $this->sectionScreen($request, 'App/Workspace/People', __('app.workspace_people'), [
            'workspaceId' => $chosen,
            'workspaceQuery' => $this->workspaceQuery($chosen),
            'canEdit' => $canEdit,
            'workspaceName' => $workspace['name'],
            'seatsChip' => __('app.workspace_seats_used', [
                'used' => $workspace['seats'],
                'max' => $workspace['maxSeats'],
            ]),
            'me' => $me,
            'members' => array_map(
                fn (array $person): array => $this->memberProps($person, $me),
                $this->roster->of($chosen)
            ),
            'memberRoles' => [
                ['value' => TenantRole::ADMIN, 'label' => __('profile.role_' . TenantRole::ADMIN)],
                ['value' => TenantRole::MEMBER, 'label' => __('profile.role_' . TenantRole::MEMBER)],
            ],
            'invitationUrl' => $invitationUrl,
            'invitationFor' => $invitationUrl === ''
                ? null
                : __('profile.invite_made_for', ['name' => $this->workspaceName($invitationTenant)]),
            'invitationsPending' => array_map(
                fn (array $row): array => $this->pendingProps($row, $grantNames[$row['id']] ?? []),
                $pending
            ),
            'preassign' => [
                'teams' => $preassign['teams'],
                'spaces' => $preassign['spaces'],
                'roles' => array_map(
                    static fn (string $role): array => ['value' => $role, 'label' => __('app.role_' . $role)],
                    WorkspacePreassignment::SPACE_ROLES
                ),
                'roleAriaLabels' => $roleAriaLabels,
            ],
            'text' => [
                'people' => __('app.workspace_people'),
                'peopleHint' => __('app.workspace_people_hint'),
                'peopleNone' => __('app.workspace_people_none'),
                'you' => __('app.workspace_member_you'),
                'suspendedChip' => __('app.workspace_member_suspended_chip'),
                'onlyAdmin' => __('app.workspace_member_only_admin'),
                'roleSave' => __('app.workspace_member_role_save'),
                'add' => __('app.workspace_add'),
                'addHint' => __('app.workspace_add_hint'),
                'addLinkNote' => __('app.workspace_add_link_note', ['days' => Invitations::LIFETIME_DAYS]),
                'seatNote' => __('app.invite_seat_note'),
                'addPlaceholder' => __('app.workspace_add_placeholder'),
                'addDo' => __('app.workspace_add_do'),
                'addLinkConfirm' => __('app.workspace_add_link_confirm'),
                'inviteCopy' => __('app.invite_copy'),
                'inviteLinkLabel' => __('profile.invite_link_label'),
                'inviteRoleLabel' => __('profile.invite_role_label'),
                'invitesPending' => __('app.workspace_invites_pending'),
                'invitesPendingNone' => __('app.workspace_invites_pending_none'),
                'inviteRevoke' => __('app.workspace_invite_revoke'),
                'preassignHint' => __('app.workspace_preassign_hint'),
                'preassignTeams' => __('app.workspace_preassign_teams'),
                'preassignSpaces' => __('app.workspace_preassign_spaces'),
            ],
        ]);
    }

    /**
     * One roster row, as the screen draws it.
     *
     * @param array{id: int, name: string, email: string, username: string|null, role: string, admin: bool, lastAdmin: bool, suspended: bool, seat: bool} $person
     * @param int $me
     * @return array<string, mixed>
     */
    private function memberProps(array $person, int $me): array
    {
        return [
            'id' => $person['id'],
            'name' => $person['name'],
            'email' => $person['email'],
            'role' => $person['role'],
            'roleLabel' => __('profile.role_' . $person['role']),
            'suspended' => $person['suspended'],
            'seat' => $person['seat'],
            // ⚠️ A SUSPENDED PERSON STILL HOLDS THEIR SEAT. A seat is counted
            // off `team_members`, which suspension does not touch — that is
            // what makes lifting one exact. An admin watching the seat count
            // not move would otherwise think the suspension had not taken.
            'seatLine' => $person['seat']
                ? __('app.workspace_member_seat')
                : __('app.workspace_member_no_seat'),
            'lastAdmin' => $person['lastAdmin'],
            'suspendLabel' => $person['suspended']
                ? __('app.workspace_member_unsuspend')
                : __('app.workspace_member_suspend'),
            'removeLabel' => $person['id'] === $me
                ? __('app.workspace_member_leave')
                : __('app.workspace_member_remove'),
            // ⚠️ WITH THE NAME ALREADY IN IT. The name is a server fact, so
            // this is a prop, never a `js`-group string the browser would
            // have to interpolate.
            'removeConfirm' => __('app.workspace_member_remove_confirm', ['name' => $person['name']]),
        ];
    }

    /**
     * One outstanding link, as the screen draws it.
     *
     * @param array{id: int, role: string, email: string|null, expires_at: \Illuminate\Support\Carbon, preassign: array<string, mixed>} $pending
     * @param array<int, string> $grantNames What {@see WorkspacePreassignment::describeEach()} named for this row.
     * @return array<string, mixed>
     */
    private function pendingProps(array $pending, array $grantNames): array
    {
        return [
            'id' => $pending['id'],
            'who' => $pending['email'] ?? __('app.workspace_invite_pending_anyone'),
            'roleLabel' => __('profile.role_' . $pending['role']),
            // ⚠️ A LINK MAY CARRY SPACE ACCESS NOW, and a listing that did not
            // say so would be a listing an admin cannot review.
            'grantsLine' => $grantNames === []
                ? ''
                : __('app.workspace_invite_pending_grants', ['what' => implode(', ', $grantNames)]),
            // ⚠️ `isoFormat('LL')`, THE SAME STRING `people.blade.php:273` USED.
            'untilLine' => __('app.workspace_invite_pending_until', [
                'date' => $pending['expires_at']->isoFormat('LL'),
            ]),
        ];
    }

    /**
     * POST /workspace/{tenant}/people/add — the ONE way somebody gets in.
     *
     * Two outcomes, chosen from what was typed:
     *
     * - an email address — a link bound to it, mailed to it;
     * - nothing at all — a link anybody who holds it may take.
     *
     * ⚠️ TYPING AN ADDRESS NEVER ADDS ANYBODY AND NEVER REVEALS AN ACCOUNT. It
     * used to look the box up by address OR username and write the membership
     * straight away — which named people to whoever asked, and let any admin put
     * anybody into a workspace without consent. Now every address, with an
     * account behind it or not, mints the same invitation and the admin reads
     * the same sentence; the person takes it from their banner or the link.
     * Usernames are refused for the same reason: inviting one would confirm it
     * exists. The one refusal that depends on the address is "already in this
     * workspace" ({@see \App\Services\Invitations::create()}), which the admin
     * can read off their own roster anyway.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function add(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        if (DB::table('tenants')->where('id', $tenant)->whereNotNull('personal_for_user_id')->exists()) {
            return $this->refuse($request, $tenant, 'app.workspace_personal_no_members', 'workspace-add');
        }

        $data = $request->validate([
            // ⚠️ NULLABLE, WHICH IS WHAT MAKES THE UNBOUND LINK REACHABLE. An
            // empty box is a deliberate answer — "somebody, I do not know their
            // address yet" — and it was the invite form's whole `email`
            // column before the two were merged.
            'person' => ['nullable', 'string', 'max:190'],
            'role' => ['required', Rule::in([TenantRole::ADMIN, TenantRole::MEMBER])],
            // Validated as integers only; what may actually be given is
            // {@see WorkspacePreassignment::choose()}'s question, because an
            // `exists` rule is answered by every team on the product.
            'teams' => ['sometimes', 'array'],
            'teams.*' => ['integer'],
            'spaces' => ['sometimes', 'array'],
            'spaces.*' => ['integer'],
            // One role PER space, keyed by its id — never one select over the
            // whole batch. Somebody is an editor on the board they were hired
            // for and a viewer on the one they only watch.
            'spaces_role' => ['sometimes', 'array'],
            'spaces_role.*' => [Rule::in(WorkspacePreassignment::SPACE_ROLES)],
        ]);

        $needle = trim((string) ($data['person'] ?? ''));
        $role = (string) $data['role'];

        // ⚠️ BEFORE `choose()`, which is two queries. A username, or a typo, is
        // neither an address to bind a link to nor the empty box's unbound link:
        // minting one would hand out a way in nobody asked for.
        if ($needle !== '' && !self::looksLikeAnAddress($needle)) {
            return $this->refuse($request, $tenant, 'app.workspace_person_unknown', 'workspace-add');
        }

        // ⚠️ THE MEMBERSHIP ON ITS OWN SHOWS THEM AN EMPTY PRODUCT. Chosen
        // here, applied when the invitation is accepted.
        $preassign = $this->preassignment->choose(
            $tenant,
            $this->adminId(),
            (array) ($data['teams'] ?? []),
            (array) ($data['spaces'] ?? []),
            (array) ($data['spaces_role'] ?? [])
        );

        return $this->mintLink($request, $tenant, $role, $needle === '' ? null : $needle, $preassign);
    }

    /**
     * Mint a link and show it once.
     *
     * ⚠️ `create()` REFUSES A SECOND LIVE LINK FOR ONE ADDRESS, and this is the
     * branch that would otherwise mint them: nobody holds that address yet, so
     * an admin typing it twice is not an unusual thing to do. Two links, one of
     * which can be taken, both listed as the same row.
     *
     * ⚠️ THE URL IS FLASHED AFTER `setFlashMessage()`, which saves the session
     * itself — and a save ages flash data, so anything flashed before it is
     * aged twice by the end of the request and gone before the page reads it.
     *
     * ⚠️ THE MAIL IS SENT INLINE AND MAY NOT BE SENT AT ALL, and neither of
     * those may cost the link. {@see InvitationMail} answers `false` rather
     * than throwing — the {@see \App\Contracts\HostMailer} rule — because the
     * token is stored hashed and exists in this process only: an exception
     * anywhere after `create()` leaves a live invitation nobody can ever be
     * shown. So the flash names which of the two happened and the copy box is
     * drawn either way.
     *
     * @param Request $request
     * @param int $tenant
     * @param string $role
     * @param string|null $email Null for a link anybody who holds it may take.
     * @param array{teams: array<int, int>, spaces: array<int, array{id: int, role: string}>} $preassign
     * @return RedirectResponse|JsonResponse
     */
    private function mintLink(
        Request $request,
        int $tenant,
        string $role,
        ?string $email,
        array $preassign
    ): RedirectResponse|JsonResponse {
        try {
            $token = $this->invitations->create($tenant, $this->adminId(), $role, $email, $preassign);
        } catch (InvitationRefused $refused) {
            // ⚠️ AT THE FORM, NOT THE ROSTER. Both reasons name something the
            // admin does next HERE — change the role above, or revoke the link
            // in the table below — and neither is answered by the list of
            // people they are already looking at.
            return $this->refuse($request, $tenant, 'profile.' . $refused->reason, 'workspace-add');
        }

        // ⚠️ THE URL IS BUILT HERE AND HANDED ON, not rebuilt in the mailer.
        // `Hosts::application()`, NOT `url()`: `url()` answers from the
        // REQUEST's host, which a trusted proxy lets X-Forwarded-Host choose —
        // a PiJu-sent mail whose button points wherever the caller said. The
        // configured name is the only one a mailed link may carry; with
        // APP_HOST unset (local, CI) it falls back to `url()`.
        $url = Hosts::application('/join/' . $token);

        // ⚠️ THE LIMIT IS ON THE MAIL, NOT ON THE ENDPOINT. Every typed address
        // is mailed now, account or not, so every typed address counts — and it
        // counts per ADMIN rather than per workspace, because the sending
        // domain every other mail here depends on is what a spam report is
        // filed against.
        //
        // ⚠️ AND IT IS CHECKED AFTER THE MINT, DELIBERATELY. The link is
        // already made and already unrepeatable; refusing here would throw away
        // an invitation rather than a mail. The admin is told it was not sent
        // and the copy box is on the page — the same answer a refused transport
        // gives.
        $sent = $email !== null
            && InvitationMail::allow($this->adminId())
            && $this->mail->send($tenant, $email, $url, $this->adminId());

        $this->setFlashMessage(
            match (true) {
                $email === null => __('profile.invitation_made'),
                $sent => __('app.workspace_person_invited_sent', ['person' => $email]),
                default => __('app.workspace_person_invited', ['person' => $email]),
            },
            'success'
        );
        // ⚠️ ON `api.*` THE LINK RIDES THE ANSWER ITSELF — shown once, as the
        // web shows it once — and the session is never touched.
        // The idempotency store keeps the verdict and never this body.
        if ($request->routeIs('api.*')) {
            return $this->settingsSaved($request, '/workspace/people', ['invitation_url' => $url])
                ->header(\App\Http\Middleware\IdempotentWrite::UNRETAIN_HEADER, '1');
        }

        $request->session()->flash('invitation_url', $url);
        $request->session()->flash('invitation_tenant', $tenant);

        return $this->settingsSaved($request, '/workspace/people?workspace=' . $tenant . '#workspace-add');
    }

    /**
     * POST /workspace/{tenant}/people/role
     *
     * ⚠️ THE ROLE ON A MEMBERSHIP WAS WRITE-ONCE UNTIL NOW. It is set by the
     * link that was accepted and by nothing else, so an admin who minted an
     * `admin` link for somebody who should have been a `member` had no way back
     * — and neither did the reverse, which is the one that matters: the person
     * who set the workspace up could not hand it to a colleague.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function role(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        $data = $request->validate([
            'user_id' => ['required', 'integer'],
            'role' => ['required', Rule::in([TenantRole::ADMIN, TenantRole::MEMBER])],
        ]);

        $userId = (int) $data['user_id'];
        $role = (string) $data['role'];

        if (($reason = $this->refusalFor($tenant, $userId, losingAdmin: $role === TenantRole::MEMBER)) !== null) {
            return $this->refuse($request, $tenant, $reason);
        }

        $this->roster->setRole($tenant, $userId, $role);
        $this->setFlashMessage(__('app.workspace_member_role_saved'), 'success');

        return $this->settingsSaved($request, '/workspace/people?workspace=' . $tenant . '#workspace-people');
    }

    /**
     * POST /workspace/{tenant}/people/suspend
     *
     * ⚠️ IT TAKES NOTHING AWAY, WHICH IS THE WHOLE DIFFERENCE FROM REMOVING.
     * The membership row, the role, the teams and the board grants all stay
     * exactly as they are; one column says they may not act, and the database
     * stops answering for that workspace. Lifting it puts them back
     * precisely rather than approximately — so an admin who suspends the wrong
     * person has broken nothing.
     *
     * ⚠️ AND THE SEAT IS STILL THEIRS. A seat is counted off `team_members`,
     * which this does not touch. The page says so, because an admin watching
     * the seat count not move would otherwise think the suspension failed.
     *
     * ⚠️ SUSPENDING YOURSELF IS REFUSED. It is the one move on this page that
     * cannot be undone by the person who made it — the moment it lands they
     * cannot reach the page that would lift it — and no admin means it.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function suspend(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        $data = $request->validate([
            'user_id' => ['required', 'integer'],
            'suspended' => ['required', 'boolean'],
        ]);

        $userId = (int) $data['user_id'];
        $suspending = (bool) $data['suspended'];

        if (!Membership::has($tenant, $userId)) {
            return $this->refuse($request, $tenant, 'app.workspace_member_unknown');
        }

        if ($suspending && $userId === $this->adminId()) {
            return $this->refuse($request, $tenant, 'app.workspace_member_suspend_self');
        }

        // Suspending the last working admin strands the workspace exactly as
        // demoting or removing them would — `isLastAdmin()` already counts only
        // admins who are not themselves suspended.
        if ($suspending && $this->roster->isLastAdmin($tenant, $userId)) {
            return $this->refuse($request, $tenant, 'app.workspace_member_last_admin');
        }

        $suspending
            ? $this->roster->suspend($tenant, $userId, $this->adminId())
            : $this->roster->unsuspend($tenant, $userId);

        $this->setFlashMessage(
            __($suspending ? 'app.workspace_member_suspended' : 'app.workspace_member_unsuspended'),
            'success'
        );

        return $this->settingsSaved($request, '/workspace/people?workspace=' . $tenant . '#workspace-people');
    }

    /**
     * POST /workspace/{tenant}/people/remove
     *
     * ⚠️ THE WAY OUT WAS A SHELL. Joining a workspace has been a link since
     * invitations landed; leaving one has never been anything at all, so
     * somebody who left the company kept their membership, kept every board
     * their teams reached, and kept costing a seat.
     *
     * ⚠️ REMOVING YOURSELF IS ALLOWED and lands somewhere you can still read.
     * It is the ordinary way a person leaves a workspace they were invited
     * into by mistake, and the last-admin rule already stops the case that
     * would strand one. The redirect drops `?workspace=` because the workspace it
     * named is one this reader can no longer see — a link straight to a 403.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function remove(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        $userId = (int) $request->validate([
            'user_id' => ['required', 'integer'],
        ])['user_id'];

        if (($reason = $this->refusalFor($tenant, $userId, losingAdmin: true)) !== null) {
            return $this->refuse($request, $tenant, $reason);
        }

        // ⚠️ A PERSONAL WORKSPACE HAS ONE MEMBER AND IT IS NOT REMOVABLE.
        // The last-admin rule above already refuses this — that member is its
        // only admin — but the sentence a reader gets should say what is
        // actually true of the row rather than send them looking for a second
        // admin to appoint in a workspace that can never have one.
        if ((int) DB::table('tenants')->where('id', $tenant)->value('personal_for_user_id') === $userId) {
            return $this->refuse($request, $tenant, 'app.workspace_member_personal');
        }

        $leaving = $userId === $this->adminId();

        $this->roster->remove($tenant, $userId);
        $this->setFlashMessage(
            __($leaving ? 'app.workspace_member_left' : 'app.workspace_member_removed'),
            'success'
        );

        return $this->settingsSaved(
            $request,
            $leaving ? '/workspace' : '/workspace/people?workspace=' . $tenant . '#workspace-people'
        );
    }

    /**
     * The two ways a roster write about an existing member is turned away.
     *
     * @param int $tenant
     * @param int $userId
     * @param bool $losingAdmin Whether this would leave them without the admin role.
     * @return string|null A translation key, or null when it may proceed.
     */
    private function refusalFor(int $tenant, int $userId, bool $losingAdmin): ?string
    {
        // ⚠️ MEMBERSHIP OF THIS WORKSPACE, not `exists:users,id`. Reads span
        // every workspace the admin is in, so an id lifted out of another
        // one's roster satisfies a plain existence rule perfectly — the failure
        // {@see \App\Support\Tenancy\Membership} exists to name.
        if (!Membership::has($tenant, $userId)) {
            return 'app.workspace_member_unknown';
        }

        if ($losingAdmin && $this->roster->isLastAdmin($tenant, $userId)) {
            return 'app.workspace_member_last_admin';
        }

        return null;
    }

    /**
     * Whether the box holds an address, asked the way registration asks it.
     *
     * ⚠️ NOT `filter_var(..., FILTER_VALIDATE_EMAIL)`, WHICH IS ASCII-ONLY.
     * `RegisterController` validates an address with Laravel's `email` rule,
     * and that rule accepts a UTF-8 local part — `İnci@example.test` is a real
     * account this product will happily create. `filter_var()` refuses the
     * same string, so the one control on this page answered **nobody here goes
     * by that** about an address the product had just been asked to invite,
     * and there was no way to mint a link for a Turkish or Greek colleague who
     * had not registered yet.
     *
     * ⚠️ AND THE TWO GATES HAVE TO BE THE SAME ONE, not merely both strict.
     * An address this page accepts is an address `Invitations::create()` binds
     * a link to and {@see \App\Services\InvitationMail} posts to; an address
     * registration accepts is what the account arrives under. A link bound to
     * a string registration would refuse can never be taken by anybody, and a
     * colleague registration would accept must be reachable from here.
     *
     * @param string $needle
     * @return bool
     */
    private static function looksLikeAnAddress(string $needle): bool
    {
        return Validator::make(['email' => $needle], ['email' => ['email']])->passes();
    }

    /**
     * Say no to one roster write, and stay on the page.
     *
     * ⚠️ A FLASH RATHER THAN A 403, unlike `assertAdminOf()`. That one answers
     * "you may not do this at all", which is a refusal; these answer "not to
     * this person" — a rule about the workspace's state that the admin can
     * act on, and an error page is not where somebody reads a rule.
     *
     * ⚠️ AND IT LANDS WHERE THE ANSWER IS. A roster refusal belongs at the
     * roster; a refusal about what was just typed belongs at the box that was
     * typed in, which is why the anchor is the caller's to choose rather than
     * one constant for five verbs.
     *
     * @param Request $request
     * @param int $tenant
     * @param string $key
     * @param string $anchor
     * @return RedirectResponse|JsonResponse
     */
    private function refuse(
        Request $request,
        int $tenant,
        string $key,
        string $anchor = 'workspace-people'
    ): RedirectResponse|JsonResponse {
        $this->setFlashMessage(__($key), 'error');

        return $this->settingsSaved($request, '/workspace/people?workspace=' . $tenant . '#' . $anchor);
    }
}
