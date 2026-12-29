<?php

/**
 * Workspace Controller — the General page of the workspace section.
 *
 * What the workspace is called, what plan it is on, how much of that plan it
 * is using, which workspaces this reader belongs to and which of them is
 * their default. Its people live on {@see WorkspacePeopleController} and its
 * end on {@see WorkspaceDangerController}; the three share
 * {@see \App\Http\Controllers\Concerns\ManagesWorkspace}, which is where the
 * "which workspace is this about" question is answered once.
 *
 * ⚠️ THIS SECTION USED TO BE ONE TAB ON THE SETTINGS BAR, and it outgrew it.
 * The tab was a single scroll carrying the workspace list, a create form, the
 * name, the plan, the payments note, the roster and the invitations — and the
 * roster alone now has five verbs on it. A settings tab is where you change one
 * setting; running a company is not that.
 *
 * ⚠️ THE WRITE HAS TO MOVE THE ACTIVE WORKSPACE FIRST. `tenants` is
 * protected on its own `id`, so its UPDATE policy is
 * `USING (id = ANY (app.tenant_ids)) WITH CHECK (id = app.tenant_id)`: renaming
 * workspace B while the session sits in A passes the USING clause, fails the
 * WITH CHECK, and comes back as a refusal from Postgres rather than as anything
 * this code would have thought to handle. `TenantContext::actIn()` is the seam
 * AGENTS.md names.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\NewWorkspaceRequest;
use App\Http\Requests\WorkspaceImageRequest;
use App\Http\Requests\WorkspaceLocaleRequest;
use App\Http\Requests\WorkspacePlanRequest;
use App\Http\Requests\WorkspaceRemoveImageRequest;
use App\Http\Requests\WorkspaceRequest;
use App\Services\Invitations;
use App\Services\NonprofitWaivers;
use App\Services\WorkspaceDeletion;
use App\Services\WorkspaceImage;
use App\Services\TenantProvisioner;
use App\Support\Locales;
use App\Support\Settings;
use App\Support\Tenancy\PlanUsage;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class WorkspaceController extends Controller
{
    use AnswersSettingsPanel;
    use ManagesWorkspace;
    use RendersSectionScreen;
    use ResolvesTaskAccess;

    /**
     * GET /workspace
     *
     * ⚠️ THE READ NEEDS NO `actIn()`, and that is not an oversight. The SELECT
     * policy on every table here is `… = ANY (app.tenant_ids)`, so an
     * workspace the reader belongs to is readable from wherever the session
     * happens to be sitting; only the UPDATE is pinned to the active one. Moving
     * the session on a GET would also mean a page load quietly deciding where
     * the reader's next create lands.
     *
     * ⚠️ AND IT IS THE ONE PAGE IN THE SECTION THAT ADMITS A MEMBER, only to
     * send them on. This is the path the rail item points at, so refusing it
     * outright cost a member the whole section — the ungated create included,
     * which is the page in it written for exactly that person. A redirect
     * rather than a 403: they asked for the section they can see a link to, and
     * there is somewhere in it for them to be.
     *
     * ⚠️ THE BLADE VIEW IS STILL ON DISK, AND IT NO LONGER RENDERS FROM HERE.
     * `general.blade.php` and its waiver partial stay in place until batch 14m
     * deletes them along with the rest of §4.1's list — this GET already
     * answers `App/Workspace/General`, which does not exist as a component
     * until batch 14l builds it. Work-surfaces page 14, commit 2: nothing else
     * in the section crosses in this batch, and every prop below reproduces
     * the Blade page's own arithmetic and format strings exactly.
     *
     * @param Request $request
     * @return InertiaResponse|RedirectResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|RedirectResponse|JsonResponse
    {
        if (!TenantRole::isAdmin()) {
            return redirect('/workspace/new');
        }

        $chosen = $this->chosenWorkspace($request);
        $canEdit = TenantRole::isAdminOf($chosen, $this->adminId());

        $row = $this->workspaceRow($chosen);
        // ⚠️ HELD RAW, BEFORE THE `workspace` PROP OVERWRITES IT WITH THE
        // FORMATTED STRING BELOW. `deletePendingLine` needs the same Carbon
        // instance, isoFormat'd the same way, and reading it back off the
        // already-stringified prop would mean parsing a string to reformat it.
        $deleteAfter = $row['deleteAfter'];

        // ⚠️ `applied()`-BACKED, VIA `workspacesOf()`. The default flag reads
        // `TenantContext::applied()`, never `active()` — see
        // ManagesWorkspace::workspacesOf()'s own warning — so this agrees with
        // the chrome's picker about which workspace is the reader's own.
        $isDefault = collect($this->workspacesOf($chosen))->firstWhere('id', $row['id'])['active'] ?? false;

        // ⚠️ ON `api.*` `applied()` IS THE `X-Tenant-Id` HEADER OR THE TOKEN'S
        // DEFAULT, not "the reader's own": ask the default itself.
        if ($request->routeIs('api.*')) {
            $isDefault = $row['id'] === DefaultWorkspace::effectiveFor($this->adminId(), TenantContext::current()['ids']);
        }

        $waiver = WorkspaceNonprofitController::waiverProp(
            app(NonprofitWaivers::class)->stateFor($chosen),
            $row,
            $canEdit,
            true,
        );

        $workspace = $row;
        $workspace['planLabel'] = __(Plans::label($row['plan']));
        $workspace['deleteAfter'] = $deleteAfter === null ? null : $deleteAfter->isoFormat('LL');

        $props = [
            'workspaceId' => $chosen,
            'workspaceQuery' => $this->workspaceQuery($chosen),
            'canEdit' => $canEdit,
            'workspace' => $workspace,
            'isDefault' => $isDefault,
            'locales' => $this->presentLocales($row['locale']),
            'plans' => $this->presentPlans($this->planCatalogue(), $row['plan']),
            'waiver' => $waiver,
            // ⚠️ THE SERVER'S OWN LIST, NEVER A LITERAL IN THE CONTAINER. What
            // a picture upload may be is `SquarePhoto::DECODERS`, filtered by
            // which decoders this build of GD actually has — the same answer
            // `text.imageFormats`'s words are built from. A hard-coded
            // `accept` attribute in the page can silently disagree with the
            // words beside it, or with what the server will actually accept.
            'imageAccept' => WorkspaceImage::acceptAttribute(),
            // ⚠️ THE DANGER TAB FOLDED INTO THIS PAGE. It was a whole page for
            // one control, and a tab is a place somebody arrives at by
            // accident — while the control it held is the only one in this
            // product with no undo. It is a dialog here, opened deliberately.
            'deleteHint' => __('app.workspace_delete_hint', ['days' => WorkspaceDeletion::GRACE_DAYS]),
            'deletePendingLine' => $deleteAfter === null
                ? null
                : __('app.workspace_delete_pending', ['date' => $deleteAfter->isoFormat('LL')]),
            'exportJsonHref' => ($canEdit && $row['id'] !== 0)
                ? url('/export/workspace/' . $row['id'])
                : null,
            'exportCsvHref' => ($canEdit && $row['id'] !== 0)
                ? url('/export/workspace/' . $row['id'] . '?format=csv')
                : null,
            'text' => $this->generalText($row),
        ];

        return $this->sectionScreen($request, 'App/Workspace/General', __($row['personal'] ? 'app.personal_workspace' : 'app.collaboration'), $props);
    }

    /**
     * Every finished sentence `App/Workspace/General` draws that is not
     * already carried by `workspace`, `plans` or `waiver` above.
     *
     * @param array<string, mixed> $row {@see ManagesWorkspace::workspaceRow()}'s own shape — the RAW row, `deleteAfter` a Carbon instance.
     * @return array<string, string>
     */
    private function generalText(array $row): array
    {
        return [
            'collaboration' => __('app.collaboration'),
            'image' => __('app.workspace_image'),
            'imageHint' => __('app.workspace_image_hint'),
            'imageFormats' => __('app.workspace_image_formats', [
                'formats' => WorkspaceImage::acceptedNames(),
                'mb' => (int) round(WorkspaceImage::MAX_BYTES / 1048576),
            ]),
            'imageChoose' => __('app.workspace_image_choose'),
            'imageRemove' => __('app.workspace_image_remove'),
            'adminOnly' => __('app.workspace_admin_only'),
            'name' => __('app.workspace_name'),
            'rename' => __('app.workspace_rename'),
            'nameHint' => __('app.workspace_name_hint'),
            'isPersonal' => __('app.workspace_is_personal'),
            'workspacesIntro' => __('profile.workspaces_intro'),
            'isDefaultLine' => __('profile.workspace_active'),
            'defaultElsewhere' => __('app.workspace_default_elsewhere'),
            'language' => __('app.workspace_language'),
            'languageHint' => __('app.workspace_language_hint'),
            'plan' => __('app.workspace_plan'),
            'planHint' => __('app.workspace_plan_hint'),
            'teamsUsed' => __('app.workspace_teams_used', [
                'used' => $row['teams'],
                'max' => $row['maxTeams'] ?? __('app.plan_unlimited'),
            ]),
            'seatsUsed' => __('app.workspace_seats_used', [
                'used' => $row['seats'],
                'max' => $row['maxSeats'] ?? __('app.plan_unlimited'),
            ]),
            'seatMeaning' => __('app.workspace_seat_meaning'),
            'planDowngradeNote' => __('app.workspace_plan_downgrade_note'),
            'planChange' => __('app.workspace_plan_change'),
            'personalInviteHeading' => __('app.personal_invite_heading'),
            'personalInviteBody' => __('app.personal_invite_body'),
            'createWorkspace' => __('app.workspace_new_make'),
            'exportHeading' => __('app.workspace_export_heading'),
            'exportHint' => __('app.workspace_export_hint'),
            'exportJson' => __('app.workspace_export_json'),
            'exportCsv' => __('app.workspace_export_csv'),
            'danger' => __('app.workspace_danger'),
            'deletePendingHint' => __('app.workspace_delete_pending_hint'),
            'deleteCancel' => __('app.workspace_delete_cancel'),
            'delete' => __('app.workspace_delete'),
            'deleteFor' => __('app.workspace_delete_for', ['name' => $row['name']]),
            'deleteTakesTeams' => __('app.workspace_delete_takes_teams', ['count' => $row['teams']]),
            'deleteTakesPeople' => __('app.workspace_delete_takes_people', ['count' => $row['seats']]),
            'deleteTakesWork' => __('app.workspace_delete_takes_work'),
            'deleteConfirmLabel' => __('app.workspace_delete_confirm_label'),
            'deleteDo' => __('app.workspace_delete_do'),
            'deletePersonal' => __('app.workspace_delete_personal'),
            'waiverHeading' => __('app.waiver_heading'),
            'waiverOrganisation' => __('app.waiver_organisation'),
            'waiverCountry' => __('app.waiver_country'),
            'waiverRegistry' => __('app.waiver_registry'),
            'waiverNumber' => __('app.waiver_number'),
            'waiverProof' => __('app.waiver_proof'),
            'waiverNote' => __('app.waiver_note'),
            'waiverGo' => __('app.waiver_go'),
            // ⚠️ `app.save`, NOT THE BARE `__('Save')` general.blade.php:226,354
            // CALL. A bare key with no `app.` namespace renders as literal
            // English in every locale — §19 met the same bug on the publish
            // button. `app.save` already exists in lang/en/app.php:254; no
            // TODO(lang) needed.
            'save' => __('app.save'),
            'cancel' => __('app.js.confirm_cancel'),
        ];
    }

    /**
     * @param string|null $current
     * @return array<int, array{value: string, label: string, current: bool}>
     */
    private function presentLocales(?string $current): array
    {
        $current ??= config('app.fallback_locale');

        return array_map(static fn (string $code): array => [
            'value' => $code,
            'label' => Locales::name($code),
            'current' => $current === $code,
        ], Locales::shipped());
    }

    /**
     * The plan catalogue, each card's sentences finished — reproduces the
     * `<label class="tasks-plan-card">` loop shared by General and New.
     *
     * @param array<int, array{key: string, label: string, description: string, price: int, maxTeams: int|null, maxSeats: int|null}> $plans
     * @param string|null $currentKey Null on New: nothing is "current" yet.
     * @return array<int, array{key: string, label: string, description: string, priceLine: string, teamsLine: string, seatsLine: string, current: bool}>
     */
    private function presentPlans(array $plans, ?string $currentKey): array
    {
        return array_map(static function (array $option) use ($currentKey): array {
            return [
                'key' => $option['key'],
                'label' => __($option['label']),
                'description' => __($option['description']),
                'priceLine' => $option['price'] === 0
                    ? __('app.plan_price_free')
                    : __('app.plan_price', [
                        'euros' => $option['price'],
                        'month' => Plans::billingMonth(app()->getLocale()),
                    ]),
                'teamsLine' => $option['maxTeams'] === null
                    ? __('app.plan_teams_unlimited')
                    : trans_choice('app.plan_teams_count', $option['maxTeams'], ['count' => $option['maxTeams']]),
                'seatsLine' => $option['maxSeats'] === null
                    ? __('app.plan_seats_unlimited')
                    : trans_choice('app.plan_seats_count', $option['maxSeats'], ['count' => $option['maxSeats']]),
                'current' => $currentKey !== null && $option['key'] === $currentKey,
            ];
        }, $plans);
    }

    /**
     * GET /workspace/new
     *
     * The section, drawn around a workspace that does not exist yet.
     *
     * ⚠️ THE PROVISIONAL ROW IS ID 0, AND NOTHING MAY SUBMIT IT. It is in the
     * picker so that starting one reads as choosing it — the reader sees the
     * workspace they are about to make sitting beside the ones they have —
     * and the option is `disabled` in the markup, because the picker is a GET
     * form whose `workspace` is checked against `app.tenant_ids`: a submitted 0 would
     * silently fall back to the active workspace and answer with a page
     * about something else entirely.
     *
     * ⚠️ AND THIS PAGE IS UNGATED WHILE EVERY OTHER PAGE IN THE SECTION ASKS
     * `tenant.admin`. It is about no workspace, so the tenant role is the
     * wrong question: the person it is written for is somebody who works at a
     * company as a member and wants a company of their own, and asking whether
     * they run the one they are IN is exactly the gate that locked them out.
     *
     * ⚠️ THE PROVISIONAL ID-0 ROW IS NOT BUILT HERE ANY MORE. It used to be
     * appended to `sectionWorkspaces` by hand so the picker above the page
     * could draw it; {@see \App\Services\WorkspaceSectionContext} does that
     * now, for the chrome and for `picker.blade.php`'s first paint alike, and
     * `provisional` is true for exactly this path (`/workspace/new`). This
     * screen's own props carry no workspace at all — `workspaceId` is 0 and
     * `canEdit` is sent `false` because there is nothing to edit yet.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function blank(Request $request): InertiaResponse
    {
        $held = array_map(static fn (array $row): array => [
            'id' => $row['id'],
            'name' => $row['name'],
            'active' => $row['active'],
            'admin' => $row['admin'],
        ], $this->workspacesOf(0));

        // ⚠️ THE WAY BACK TO AN INVITATION SOMEBODY MISSED. The link is
        // shown once and only its hash is kept, and sign-in spends the
        // remembered token on one redirect — so without this an invitation
        // opened before signing in is gone from the product entirely.
        // Address-bound only; {@see Invitations::awaiting()} says why an
        // unbound one can never be listed.
        $awaiting = array_map(static fn (array $row): array => [
            'id' => $row['id'],
            'tenantName' => $row['tenant_name'],
            'roleLabel' => __('profile.role_' . $row['role']),
            'untilLine' => __('profile.join_waiting_until', [
                'date' => $row['expires_at']->isoFormat('D MMM YYYY'),
            ]),
            'acceptLabel' => __('profile.join_accept', ['name' => $row['tenant_name']]),
        ], app(Invitations::class)->awaitingFor(Auth::user()));

        $props = [
            'workspaceId' => 0,
            'workspaceQuery' => '',
            'canEdit' => false,
            'plans' => $this->presentPlans($this->planCatalogue(), null),
            // ⚠️ `Plans::PLUS`, NAMED — not "whichever plan `plans[]` lists
            // first". `new.blade.php:157` preselects PLUS specifically
            // (`@checked(old('plan', \App\Support\Tenancy\Plans::PLUS) === …)`),
            // and `NewView`'s `defaultPlan?` prop exists for exactly this: a
            // catalogue re-ordered in `Plans::LIMITS` must not silently change
            // which plan a new workspace starts on. `PLUS` is not `keys()[0]`
            // (that is `INDIVIDUAL`), so this line is load-bearing, not decorative.
            'defaultPlan' => Plans::PLUS,
            'awaiting' => $awaiting,
            'held' => $held,
            'text' => [
                'collaboration' => __('app.collaboration'),
                'newLabel' => __('app.workspace_new'),
                'nameLabel' => __('app.workspace_new_name_label'),
                'namePlaceholder' => __('app.workspace_unnamed'),
                'newHint' => __('app.workspace_new_hint'),
                'planLabel' => __('app.workspace_new_plan_label'),
                'make' => __('app.workspace_new_make'),
                'joinWaitingHeading' => __('profile.join_waiting_heading'),
                'joinWaitingIntro' => __('profile.join_waiting_intro'),
                'workspaces' => __('profile.workspaces'),
                'workspacesIntro' => __('profile.workspaces_intro'),
                'workspaceActive' => __('profile.workspace_active'),
                'workspaceSwitch' => __('profile.workspace_switch'),
                'roleAdmin' => __('profile.role_admin'),
            ],
        ];

        return $this->sectionScreen($request, 'App/Workspace/New', __('app.collaboration'), $props);
    }

    /**
     * POST /workspace
     *
     * ⚠️ RENAMING IS SAFE FOR AN SSO WORKSPACE, and it is worth saying here
     * because it reads as though it would not be. Sign-in finds a workspace
     * by `sso_provider` and never by name — {@see \App\Services\TenantProvisioner::workspaceForProvider()}
     * spells out what finding it by name would cost — so a renamed workspace
     * is still the one the next arrival from that provider lands in.
     *
     * @param WorkspaceRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function update(WorkspaceRequest $request): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');

        $this->assertAdminOf($tenantId);
        TenantContext::actIn($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'name' => (string) $request->validated('name'),
            'updated_at' => now(),
        ]);

        $this->setFlashMessage(__('app.workspace_saved'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * POST /workspace/image
     *
     * Give a workspace the mark the rail draws beside its name.
     *
     * ⚠️ THE FILE IS WRITTEN FIRST, THE ROW SECOND, THE OLD FILE LAST — the
     * order {@see \App\Services\Admin\AvatarService::store()} argues and this
     * repeats because getting it wrong is invisible until it bites. Recording a
     * path before the write lands names a file that is not there; deleting the
     * previous one before the row stops pointing at it races a request already
     * serving it.
     *
     * ⚠️ AND THE UPDATE NEEDS `actIn()` LIKE THE RENAME ABOVE. `tenants` is
     * protected on its own `id`: `WITH CHECK (id = app.tenant_id)` refuses a
     * write to a workspace the session is not sitting in, as a refusal from
     * Postgres rather than as anything this code would handle.
     *
     * @param WorkspaceImageRequest $request
     * @param WorkspaceImage $images
     * @return RedirectResponse|JsonResponse
     */
    public function storeImage(WorkspaceImageRequest $request, WorkspaceImage $images): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');

        $this->assertAdminOf($tenantId);
        TenantContext::actIn($tenantId);

        try {
            $path = $images->encodeAndStore($request->file('image'), $tenantId);
        } catch (RuntimeException $e) {
            // ⚠️ THE ERROR BAG, FOR THE PAGE'S OWN `$errors` READ, AND THE
            // FLASH, FOR `settingsSaved()`'S PANEL BRANCH TO ANSWER JSON WITH.
            // This used to return the redirect directly — bypassing
            // `settingsSaved()` even under the panel header, so a React upload
            // of an unreadable file got a whole HTML page back. `saved()`
            // reads that as a bare refusal with no message: "save failed",
            // never why. Flashing the same sentence and routing it through
            // `settingsSaved()` means the Blade page still gets the identical
            // redirect-with-errors (`wantsSettingsPanel()` is false and
            // `$page` is a `RedirectResponse`, so it is returned unchanged),
            // while the panel now reads the real sentence.
            $this->setFlashMessage($e->getMessage(), 'error');

            return $this->settingsSaved(
                $request,
                redirect('/workspace?workspace=' . $tenantId)->withErrors(['image' => $e->getMessage()])
            );
        }

        $previous = $images->pathFor($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'image_path' => $path,
            'updated_at' => now(),
        ]);

        $images->forget($previous);

        $this->setFlashMessage(__('app.workspace_image_saved'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * POST /workspace/image/remove
     *
     * Take the picture off, and uncover the glyph underneath it.
     *
     * @param WorkspaceRemoveImageRequest $request
     * @param WorkspaceImage $images
     * @return RedirectResponse|JsonResponse
     */
    public function removeImage(WorkspaceRemoveImageRequest $request, WorkspaceImage $images): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');

        $this->assertAdminOf($tenantId);
        TenantContext::actIn($tenantId);

        $previous = $images->pathFor($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'image_path' => null,
            'updated_at' => now(),
        ]);

        $images->forget($previous);

        $this->setFlashMessage(__('app.workspace_image_removed'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * GET /workspace/{tenant}/image
     *
     * Serve one workspace's picture.
     *
     * ⚠️ THE GATE IS MEMBERSHIP, NOT `tenant.admin`, and it has to be: the mark
     * is drawn in the rail's switcher on every page, for every workspace the
     * reader is in — most of which they are merely a member of. An admin-only
     * picture would 404 in the very control it was uploaded for.
     *
     * ⚠️ AND THE LIST IS NAMED IN THE QUERY. The SELECT policy on `tenants`
     * would answer this correctly today ({@see \App\Support\Tenancy\Workspaces})
     * — and that is exactly the reliance this repository has been bitten by
     * before. A stranger gets 404, which says nothing about whether the
     * workspace exists.
     *
     * @param WorkspaceImage $images
     * @param int $tenant
     * @return BinaryFileResponse
     */
    public function showImage(WorkspaceImage $images, int $tenant): BinaryFileResponse
    {
        if (!in_array($tenant, TenantContext::current()['ids'], true)) {
            abort(404);
        }

        $file = $images->fileFor($tenant);

        if ($file === null || !is_file($file)) {
            abort(404);
        }

        // ⚠️ `setPrivate()`, AND A HEADER IN THE ARRAY WOULD NOT HAVE DONE IT.
        // `response()->file()` builds a BinaryFileResponse with `$public =
        // true`, whose constructor calls `setPublic()` AFTER the headers you
        // passed — so `'Cache-Control' => 'private, …'` is silently rewritten
        // to `public` and a shared proxy is invited to keep one workspace's
        // logo for the next reader. Measured on the board's picture, not
        // reasoned: SpaceFaceTest read `max-age=604800, public` until
        // SpaceController::showIcon() carried this same line.
        //
        // The `v=` in the URL moves when the file does, which is what makes the
        // week-long browser cache safe.
        return response()->file($file)
            ->setPrivate()
            ->setMaxAge(604800);
    }

    /**
     * POST /workspace/plan
     *
     * ⚠️ A DOWNGRADE THAT WOULD PUT THE WORKSPACE OVER ITS NEW LIMITS IS
     * REFUSED, rather than accepted and left to bite later. The alternative is
     * a workspace sitting at 8 teams on a plan allowing 5: nothing is
     * deleted, nothing warns, and the next person to press "New team" is told
     * they are out of teams while looking at more than the plan permits. The
     * refusal names both numbers, so the remedy — archive some, or stay — is
     * one the admin can act on. Nothing here ever removes a team or a roster to
     * make a plan fit.
     *
     * ⚠️ AND THE TWO LIMIT COLUMNS ARE REWRITTEN WITH THE PLAN. They are what
     * every check reads; a plan changed without them is a label with no effect,
     * which is the failure that looks most like success.
     *
     * @param WorkspacePlanRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function plan(WorkspacePlanRequest $request): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');
        $plan = (string) $request->validated('plan');

        $this->assertAdminOf($tenantId);

        // A personal workspace can never have members, so nothing above the
        // individual plan is worth paying for there: refused, not sold.
        if ($plan !== Plans::INDIVIDUAL
            && DB::table('tenants')->where('id', $tenantId)->whereNotNull('personal_for_user_id')->exists()) {
            $this->setFlashMessage(__('app.workspace_personal_plan'), 'error');

            return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
        }

        $limits = Plans::limits($plan);
        $teams = PlanUsage::teams($tenantId);
        $seats = PlanUsage::seats($tenantId);

        // ⚠️ `roomFor()` TAKES ONE MORE, AND THIS QUESTION IS "does what is
        // already here fit" — so the comparison is against $teams and $seats
        // themselves rather than against one past them. A workspace sitting
        // at exactly 3 teams may move onto a 3-team plan; it is the fourth that
        // is refused, by the check in TaskTeamService.
        $overTeams = $limits['max_teams'] !== null && $teams > $limits['max_teams'];
        $overSeats = $limits['max_admins'] !== null && $seats > $limits['max_admins'];

        if ($overTeams || $overSeats) {
            $this->setFlashMessage(__('app.workspace_plan_too_small', [
                'teams' => $teams,
                'max_teams' => $limits['max_teams'] ?? __('app.plan_unlimited'),
                'seats' => $seats,
                'max_seats' => $limits['max_admins'] ?? __('app.plan_unlimited'),
            ]), 'error');

            return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
        }

        TenantContext::actIn($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'plan' => $plan,
            'max_teams' => $limits['max_teams'],
            'max_admins' => $limits['max_admins'],
            'updated_at' => now(),
        ]);

        $this->setFlashMessage(__('app.workspace_plan_saved'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * POST /workspace/language
     *
     * The language this workspace speaks to somebody who has not chosen one.
     *
     * ⚠️ IT IS A DEFAULT, NEVER AN OVERRIDE. A member with `language_preference`
     * set keeps it — {@see \App\Http\Middleware\SetUserLocale} asks the person
     * first and only falls through to here — so an admin cannot decide what
     * language a colleague reads in. That is the difference between this and
     * the appearance settings, which are the reader's alone and have no
     * workspace half at all.
     *
     * ⚠️ AND IT IS WHAT THE PROFILE TAB'S BLANK OPTION HAS ALWAYS SAID. "Whatever
     * this workspace uses" was written in three languages against nothing:
     * without a row here the fallback was `config('app.locale')`, one answer for
     * the whole instance. This is the setting that makes the sentence true.
     *
     * ⚠️ THIS IS A CHANGE, NOT THE FIRST ANSWER. A workspace is born speaking
     * the language its maker was reading in
     * {@see \App\Services\TenantProvisioner::seedLanguage()}, so this endpoint
     * only ever moves one that already exists — which is why `locale` is
     * required and there is no way back to "whatever the installation uses".
     *
     * ⚠️ `actIn()` BEFORE THE WRITE, like every other write in this section.
     * `settings` takes its `tenant_id` from the column DEFAULT, which follows
     * the ACTIVE workspace — so saving without moving there first would write
     * the chosen workspace's language onto the session's, and the INSERT policy
     * would not complain because the row it wrote is one the reader may hold.
     *
     * @param WorkspaceLocaleRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function language(WorkspaceLocaleRequest $request): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');
        $locale = (string) $request->validated('locale');

        $this->assertAdminOf($tenantId);
        TenantContext::actIn($tenantId);

        Settings::set(Locales::SETTING, $locale);

        $this->setFlashMessage(__('app.workspace_language_saved'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * POST /workspace/new
     *
     * ⚠️ THE PRODUCT COULD NOT MAKE ONE. `TenantProvisioner::workspace()`
     * existed from the first day of the tenancy work and had exactly one
     * caller — `workspaceForProvider()`, reached only by somebody arriving
     * over SSO. Registration makes a PERSONAL workspace and nothing else, so
     * a person who wanted a company had no request that would make one.
     *
     * ⚠️ IT IS THE ONE WRITE IN THIS SECTION THAT IS NOT `tenant.admin`, and
     * the route says so at length. Every other one acts ON a workspace and
     * asks whether this person runs THAT one; this one has no workspace yet,
     * and gating it on a role held somewhere else would mean a member of the
     * company they work for cannot start a company of their own.
     *
     * ⚠️ AND IT DOES NOT MOVE THE DEFAULT. Making a workspace and deciding
     * where every create with no board lands are two decisions, and quietly
     * taking the second would redirect the reader's next task into a company
     * they made ten seconds ago and have not put a board in.
     *
     * @param NewWorkspaceRequest $request
     * @param TenantProvisioner $tenants
     * @return RedirectResponse|JsonResponse
     */
    public function create(NewWorkspaceRequest $request, TenantProvisioner $tenants): RedirectResponse|JsonResponse
    {
        // ⚠️ NOT `TenantContext::apply()` AFTERWARDS, and it is worth saying why
        // the request does not repair its own context. `app.tenant_ids` was
        // written by `SetTenantContext` before this workspace existed, so for
        // the rest of THIS request the reader is not in it — which is correct
        // and harmless, because the only thing left to do is answer. The next
        // request reads `tenant_users` again and finds it.
        $id = $tenants->workspace(
            (string) $request->validated('name'),
            $this->adminId(),
            (string) $request->validated('plan'),
            // ⚠️ WHAT THE MAKER IS READING THIS PAGE IN, for a maker who has
            // chosen no language of their own — their column is asked first and
            // only this fills in behind it. Handed over rather than found: the
            // provisioner will not read the ambient locale itself, because from
            // a queue worker that is the last email it sent. See
            // TenantProvisioner::languageOf().
            app()->getLocale(),
        );

        $this->setFlashMessage(__('app.workspace_created'), 'success');

        // ⚠️ THE ANSWER IS THE NEW WORKSPACE ONLY IF THE GATE ON THE WAY
        // THERE WILL OPEN, and whether it does has nothing to do with the
        // workspace just made. The create deliberately does not move the
        // default — two decisions, and taking the second silently would
        // redirect the maker's next task into a company with no boards in it —
        // so the maker's ACTIVE workspace is unchanged, and `tenant.admin`
        // on `/workspace` asks about THAT one. An admin of it lands on the
        // company they just started; somebody who is only a member of it would
        // be refused one redirect after a create that worked, so they go back
        // to this page, which is ungated and now lists the new one.
        $destination = TenantRole::isAdmin() ? '/workspace?workspace=' . $id : '/workspace/new';

        // ⚠️ `$extra`, NOT A CHANGE TO `settingsSaved()`'s ENVELOPE. The panel
        // branch answers exactly `{ok, message, status}` for nineteen callers
        // across the product, and this is the seam it already provides for a
        // caller with more to say: `workspaceId` is the row just made,
        // `reload` is the SAME destination the page branch redirects to
        // (computed above, not re-derived client-side — only the server knows
        // whether the maker is an admin of the workspace they just made).
        // `resources/js/web/screens/App/Workspace/New.tsx` reads `reload` the
        // same way `onMakeDefault` already does for `ProfileController::
        // chooseWorkspace()`'s own JSON.
        return $this->settingsSaved($request, $destination, [
            'workspaceId' => $id,
            'reload' => $destination,
        ]);
    }

}
