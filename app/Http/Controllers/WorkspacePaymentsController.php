<?php

/**
 * What a workspace is on, and what it would cost.
 *
 * ⚠️ THIS PAGE OFFERS NO CONTROL AND THAT IS THE POINT OF DRAWING IT. There is
 * no payment integration in this product — no Stripe, no card on file, nothing
 * that charges — so every plan is free today and this says so in those words.
 * An admin looking for "where do I put my card" needs that answered rather than
 * left to be discovered, and a mocked-up billing form that took details and did
 * nothing with them would be the worse answer by a distance.
 *
 * ⚠️ IT IS A TAB RATHER THAN A PARAGRAPH under the plan picker, which is where
 * it was. Billing is its own subject: it is what somebody arrives at this
 * section looking for, and a sentence at the foot of another page is not
 * something anybody navigates to.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\NonprofitWaivers;
use App\Services\WorkspaceSection;
use App\Services\WorkspaceSectionContext;
use App\Support\Tenancy\PlanPrice;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantRole;
use App\Support\Tenancy\Waivers;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class WorkspacePaymentsController extends Controller
{
    use ManagesWorkspace;
    use RendersSectionScreen;
    use ResolvesTaskAccess;

    /**
     * GET /workspace/payments
     *
     * ⚠️ THE BLADE VIEW STAYS ON DISK, UNUSED FROM HERE. `payments.blade.php`
     * and the waiver partial it includes with `form => false` are deleted only
     * in batch 14m, alongside the other six — see WorkspaceController::show()'s
     * own note. `App/Workspace/Payments` does not exist as a component until
     * batch 14l builds it.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse|RedirectResponse
    {
        $chosen = $this->chosenWorkspace($request);

        // A free personal workspace has no Payments tab: a kept link lands on General.
        $context = WorkspaceSectionContext::forRequest($request);
        if (!isset(WorkspaceSection::pagesFor($context['personal'], $context['plan'])['payments'])) {
            return redirect('/workspace?workspace=' . $chosen);
        }

        $canEdit = TenantRole::isAdminOf($chosen, $this->adminId());
        $workspace = $this->workspaceRow($chosen);

        // ⚠️ WHAT THIS WORKSPACE PAYS, not what its plan costs: €0 while a
        // not-for-profit waiver is granted. See PlanPrice.
        $price = PlanPrice::for($workspace);

        // ⚠️ WHAT IT WOULD COST, SPELLED OUT, and computed from the same
        // seat count the plan screen shows. A price per person means
        // nothing to somebody who has not counted their people, and an
        // workspace that is about to be charged should be able to see
        // the arithmetic rather than discover it on an invoice.
        //
        // ⚠️ SEATS, NOT MEMBERSHIPS. AGENTS.md's definition: a seat is a
        // person on at least one team, so an admin who is in none is free.
        // Billing on `tenant_users` would charge for the person who set the
        // workspace up and never opened a board.
        $wouldCost = $price * $workspace['seats'];
        $charging = Plans::CHARGING;

        // ⚠️ THE SAME OBJECT General SENDS, `mayApply` FORCED FALSE (`$form =
        // false`) AND A `goHref`/`goLabel` ADDED — never a second description
        // of the same waiver. {@see WorkspaceNonprofitController::waiverProp()}.
        $waiver = WorkspaceNonprofitController::waiverProp(
            app(NonprofitWaivers::class)->stateFor($chosen),
            $workspace,
            $canEdit,
            false,
        ) + [
            // ⚠️ `workspaceQuery()`, NOT waiver.blade.php:114's OWN
            // `$workspace['id'] !== 0` CHECK. That formula predates
            // `WorkspaceSectionContext` and appends a redundant
            // `?workspace=N` even when N is the reader's own active
            // workspace; every link this port builds uses the one canonical
            // rule instead — see `changePlanHref` beside it.
            'goHref' => $canEdit
                ? url('/workspace') . $this->workspaceQuery($chosen) . '#workspace-nonprofit'
                : null,
            'goLabel' => __('app.waiver_go'),
        ];

        $props = [
            'workspaceId' => $chosen,
            'workspaceQuery' => $this->workspaceQuery($chosen),
            'canEdit' => $canEdit,
            'workspaceName' => $workspace['name'],
            'planLabel' => __(Plans::label($workspace['plan'])),
            'rows' => [
                'planRowLabel' => __('app.workspace_payments_plan_row'),
                'planRowValue' => __(Plans::label($workspace['plan'])),
                'priceRowLabel' => __('app.workspace_payments_price_row'),
                'priceRowValue' => $price === 0
                    ? __('app.plan_price_free')
                    : __('app.workspace_payments_price', ['euros' => $price]),
                'seatsRowLabel' => __('app.workspace_payments_seats_row'),
                'seatsRowValue' => (string) $workspace['seats'],
                'totalRowLabel' => __('app.workspace_payments_total_row'),
                'totalRowValue' => ($charging && $wouldCost > 0)
                    ? __('app.workspace_payments_total', ['euros' => $wouldCost])
                    : __('app.workspace_payments_total_free', [
                        'euros' => $wouldCost,
                        'month' => Plans::billingMonth(app()->getLocale()),
                    ]),
            ],
            'noneNotice' => __('app.workspace_payments_none'),
            'billingFromLine' => __('app.workspace_payments_billing_from', [
                'month' => Plans::billingMonth(app()->getLocale()),
                'notice' => Waivers::BILLING_NOTICE_DAYS,
            ]),
            'seatMeaning' => __('app.workspace_seat_meaning'),
            // A personal workspace has no plan to change: the way on is a new workspace.
            'changePlanHref' => $workspace['personal'] ? url('/workspace/new') : url('/workspace') . $this->workspaceQuery($chosen),
            'changePlanLabel' => __($workspace['personal'] ? 'app.workspace_new_make' : 'app.workspace_payments_change_plan'),
            'waiver' => $waiver,
            'text' => [
                'payments' => __('app.workspace_payments'),
                'plan' => __('app.workspace_plan'),
                'waiverHeading' => __('app.waiver_heading'),
            ],
        ];

        return $this->sectionScreen($request, 'App/Workspace/Payments', __('app.workspace_payments'), $props);
    }
}
