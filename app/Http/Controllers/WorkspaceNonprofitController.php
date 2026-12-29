<?php

/**
 * An admin applies for the not-for-profit waiver, from the plan tab.
 *
 * ⚠️ ONE WRITE, AND IT FOLLOWS ITS ROW. The workspace comes from the form's
 * `tenant_id`, validated against the membership list and then checked for the
 * admin role — the same two steps WorkspaceController::plan() takes — and the
 * service moves the active tenant to it before writing, so the application
 * row and the `tenants` update land in the workspace the waiver is for.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\NonprofitApplicationRequest;
use App\Services\NonprofitWaivers;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Waivers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;

class WorkspaceNonprofitController extends Controller
{
    use AnswersSettingsPanel;
    use ManagesWorkspace;
    use ResolvesTaskAccess;

    public function __construct(private readonly NonprofitWaivers $waivers)
    {
    }

    /**
     * POST /workspace/nonprofit
     */
    public function apply(NonprofitApplicationRequest $request): RedirectResponse|JsonResponse
    {
        $tenantId = (int) $request->validated('tenant_id');

        $this->assertAdminOf($tenantId);

        // The form is hidden for a personal workspace; a POST that arrives anyway is refused.
        if ($this->workspaceRow($tenantId)['personal']) {
            $this->setFlashMessage(__('app.workspace_personal_plan'), 'error');

            return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
        }

        $state = $this->waivers->stateFor($tenantId);

        // ⚠️ A GRANTED WAIVER IS NOT RE-APPLIED FOR EARLY. Renewal opens in the
        // last RENEW_NOTICE_DAYS; before that the form is not drawn, and a
        // POST that arrives anyway is refused rather than quietly replacing a
        // grant with a pending row.
        if ($state['status'] === Waivers::PENDING
            || ($state['waived'] && $state['until'] !== null && $state['until']->subDays(Waivers::RENEW_NOTICE_DAYS)->isFuture())) {
            $this->setFlashMessage(__('app.waiver_already'), 'error');

            return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
        }

        $this->waivers->apply($tenantId, $this->adminId(), [
            'organisation_name' => (string) $request->validated('organisation_name'),
            'country' => (string) $request->validated('country'),
            'registry' => (string) $request->validated('registry'),
            'registration_number' => (string) $request->validated('registration_number'),
            'note' => $request->validated('note'),
        ], $request->file('proof'));

        $this->setFlashMessage(__('app.waiver_applied'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenantId);
    }

    /**
     * The waiver, as the ONE finished sentence for whichever branch is live —
     * shared by {@see \App\Http\Controllers\WorkspaceController::show()} (the
     * form, `$form = true`) and
     * {@see \App\Http\Controllers\WorkspacePaymentsController::show()} (the
     * read-only echo, `$form = false`), so the plan tab and the payments tab
     * cannot describe the same waiver two different ways. This controller has
     * no GET of its own — the waiver is drawn on both of THOSE screens — so
     * the shape lives here, beside `apply()`, rather than duplicated on each.
     *
     * ⚠️ REPRODUCES `resources/views/app/workspace/partials/waiver.blade.php`
     * EXACTLY, INCLUDING THE DATE FORMAT. `isoFormat('LL')`, never
     * `Formatter::date()` — see AGENTS.md's schema page and §1.0e of the
     * work-surfaces plan: `Formatter::date()` reads
     * `Formatter::getSystemDateFormat()`, a different string.
     *
     * @param array{status: string|null, until: \Carbon\CarbonImmutable|null, decidedAt: \Carbon\CarbonImmutable|null, note: string|null, organisation: string|null, appliedAt: \Carbon\CarbonImmutable|null, waived: bool} $state {@see NonprofitWaivers::stateFor()}'s own shape.
     * @param array<string, mixed> $workspace The controllers' workspace row — only `['personal']` is read.
     * @param bool $canEdit Presentation only; every write re-asks `assertAdminOf()`.
     * @param bool $form Payments passes `false`: no application is ever offered, whatever the state.
     * @return array{status: string|null, stateLine: string|null, renewLine: string|null, note: string|null, hint: string, mayApply: bool, applyLabel: string, personalNote: string|null, proofHint: string, registryPlaceholder: string}
     */
    public static function waiverProp(array $state, array $workspace, bool $canEdit, bool $form = true): array
    {
        $status = $state['status'] ?? null;
        $waived = $state['waived'] ?? false;

        // ⚠️ `subDays()->isPast()`, NOT A COMPARISON AGAINST `now()` OF OUR
        // OWN. This is the exact expression the partial guards the renewal
        // form with, and it is what decides whether `applyLabel` and
        // `renewLine` read as a first application or a renewal.
        $renewalOpen = $status === Waivers::GRANTED
            && $state['until'] !== null
            && $state['until']->subDays(Waivers::RENEW_NOTICE_DAYS)->isPast();

        $mayApply = $form && $canEdit && !$workspace['personal']
            && ($status === null || $status === Waivers::REFUSED || $status === Waivers::EXPIRED || $renewalOpen);

        $fmt = static fn (?\Carbon\CarbonInterface $at): string => $at === null
            ? ''
            : $at->locale(app()->getLocale())->isoFormat('LL');

        $stateLine = match (true) {
            $status === Waivers::PENDING => __('app.waiver_state_pending', [
                'organisation' => $state['organisation'] ?? '',
                'date' => $fmt($state['appliedAt']),
            ]),
            $waived => __('app.waiver_state_granted', [
                'organisation' => $state['organisation'] ?? '',
                'until' => $fmt($state['until']),
            ]),
            $status === Waivers::REFUSED => __('app.waiver_state_refused', ['date' => $fmt($state['decidedAt'])]),
            $status === Waivers::EXPIRED => __('app.waiver_state_expired', ['date' => $fmt($state['until'])]),
            default => null,
        };

        return [
            'status' => $status,
            'stateLine' => $stateLine,
            // Only the granted branch ever carries a renewal notice.
            'renewLine' => ($waived && $renewalOpen)
                ? __('app.waiver_state_renew', ['until' => $fmt($state['until'])])
                : null,
            // Only the refused branch ever echoes the reviewer's note.
            'note' => ($status === Waivers::REFUSED && !empty($state['note'])) ? $state['note'] : null,
            'hint' => __('app.waiver_hint', [
                'plan' => __(Plans::label(Waivers::PLAN)),
                'months' => Waivers::MONTHS,
            ]),
            'mayApply' => $mayApply,
            'applyLabel' => $renewalOpen ? __('app.waiver_renew') : __('app.waiver_apply'),
            'personalNote' => ($form && $canEdit && $workspace['personal']) ? __('app.waiver_personal') : null,
            'proofHint' => __('app.waiver_proof_hint', ['days' => Waivers::PROOF_RETENTION_DAYS]),
            'registryPlaceholder' => __('app.waiver_registry_placeholder'),
        ];
    }
}
