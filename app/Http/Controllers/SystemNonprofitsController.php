<?php

/**
 * System › Non-profits: the waiver queue, and the two things a superadmin may
 * do to an application.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WRITTEN THROUGH `pgsql_provisioning`, AND
 * ONLY TO `tenants` — the split SystemUsersController explains for
 * suspend(). The reviewer is in none of these workspaces, so the application
 * connection would show them an empty queue and refuse every decision. The
 * application row itself is never written from here.
 *
 * ⚠️ THE PROOF IS STREAMED FROM THE PRIVATE DISK by a route in the superadmin
 * group, the way attachments are served through auth. It is never in public/.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\NonprofitWaivers;
use App\Services\SystemAudit;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\Waivers;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class SystemNonprofitsController extends Controller
{
    use RendersSystemScreen;
    use ResolvesTaskAccess;

    public function __construct(
        private readonly NonprofitWaivers $waivers,
        private readonly SystemAudit $audit
    ) {
    }

    /**
     * GET /system/non-profits
     */
    public function show(Request $request): InertiaResponse
    {
        $rows = $this->waivers->queue();
        $pending = count(array_filter($rows, static fn (array $r): bool => $r['status'] === Waivers::PENDING));
        $defaultMonths = Waivers::MONTHS;

        return $this->systemScreen($request, 'System/Nonprofits', __('app.system_nonprofits'), [
            'rows' => array_map(static fn (array $row): array => self::rowProps($row), $rows),
            'pending' => $pending,
            'pendingChip' => trans_choice('app.system_nonprofits_pending_count', $pending, ['count' => $pending]),
            'hint' => __('app.system_nonprofits_hint', [
                'plan' => __(Plans::label(Waivers::PLAN)),
                'months' => $defaultMonths,
            ]),
            'defaultMonths' => $defaultMonths,
            'labels' => [
                'colWorkspace' => __('app.system_nonprofits_col_workspace'),
                'colOrganisation' => __('app.system_nonprofits_col_organisation'),
                'colRegistry' => __('app.system_nonprofits_col_registry'),
                'colApplicant' => __('app.system_nonprofits_col_applicant'),
                'colState' => __('app.system_nonprofits_col_state'),
                'grant' => __('app.system_nonprofits_grant'),
                'refuse' => __('app.system_nonprofits_refuse'),
                'refuseNote' => __('app.system_nonprofits_refuse_note'),
                'cancel' => __('app.js.confirm_cancel'),
                'proofGone' => __('app.system_nonprofits_proof_gone'),
                'none' => __('app.system_nonprofits_none'),
            ],
        ]);
    }

    /**
     * One queue row, in the shape `NonprofitsView.tsx` draws — every sentence
     * already translated, every date already formatted, both decisions
     * (`canGrant`/`canRefuse`) already made.
     *
     * ⚠️ `status` TRAVELS AS THE RAW `Waivers::*` CONSTANT, on purpose: the
     * view branches on it exactly as `nonprofits.blade.php` did, rather than
     * this method inventing a second vocabulary for the same four states.
     *
     * @param array<string, mixed> $row One row of {@see NonprofitWaivers::queue()}.
     * @return array<string, mixed>
     */
    private static function rowProps(array $row): array
    {
        $status = $row['status'];

        return [
            'tenantId' => $row['tenantId'],
            'workspace' => $row['workspace'],
            'plan' => __(Plans::label($row['plan'])),
            'organisation' => $row['organisation'],
            'country' => $row['country'],
            'note' => $row['note'],
            'registry' => $row['registry'],
            'number' => $row['number'],
            'hasProof' => $row['hasProof'],
            'proofUrl' => url('/system/non-profits/' . $row['tenantId'] . '/proof'),
            'proofName' => $row['proofName'] ?? __('app.system_nonprofits_proof'),
            'applicant' => $row['applicant'],
            'applicantEmail' => $row['applicantEmail'],
            'appliedAt' => Formatter::date($row['appliedAt']),
            'status' => $status,
            'statusLabel' => match ($status) {
                Waivers::PENDING => __('app.waiver_status_pending'),
                Waivers::GRANTED => __('app.waiver_status_granted'),
                Waivers::REFUSED => __('app.waiver_status_refused'),
                Waivers::EXPIRED => __('app.waiver_status_expired'),
                default => '—',
            },
            // ⚠️ ALWAYS BUILT ON A GRANT, NEVER OMITTED — matching the Blade
            // partial's own unconditional "until :date" line under a granted
            // row, date blank when `until` is somehow null.
            'until' => $status === Waivers::GRANTED
                ? __('app.system_nonprofits_until', [
                    'date' => $row['until'] === null ? '' : Formatter::date($row['until']),
                ])
                : null,
            'decisionNote' => $row['decisionNote'],
            'canGrant' => $status !== Waivers::GRANTED,
            'canRefuse' => $status === Waivers::PENDING || $status === Waivers::GRANTED,
        ];
    }

    /**
     * POST /system/non-profits/{tenant}/grant
     */
    public function grant(Request $request, int $tenant): RedirectResponse
    {
        $months = (int) $request->input('months', Waivers::MONTHS);

        if ($months < 1 || $months > 120) {
            $months = Waivers::MONTHS;
        }

        $note = trim((string) $request->input('note', ''));

        $until = CarbonImmutable::now('UTC')->addMonths($months);

        $this->waivers->grant($tenant, $until, $note === '' ? null : $note);

        // ⚠️ THE NOTE IS RECORDED, AND IT IS THE REVIEWER'S OWN SENTENCE. A
        // waiver is the product deciding somebody pays nothing, and "who
        // decided, when, until when, and what did they say about it" is one
        // question — split across the decision and the log, it is two.
        $this->audit->workspace(SystemAudit::WAIVER_GRANTED, $tenant, $this->nameOf($tenant), [
            'until' => $until->toDateString(),
            'months' => $months,
            'note' => $note === '' ? null : $note,
        ]);

        return $this->answer(__('app.system_nonprofits_granted'));
    }

    /**
     * POST /system/non-profits/{tenant}/refuse
     */
    public function refuse(Request $request, int $tenant): RedirectResponse
    {
        $note = trim((string) $request->input('note', ''));

        // ⚠️ A REFUSAL NEEDS A REASON. It is the one sentence the applicant
        // will read, and "refused" alone tells them nothing they can fix.
        if ($note === '') {
            return $this->answer(__('app.system_nonprofits_note_required'), 'error');
        }

        $this->waivers->refuse($tenant, $note);

        $this->audit->workspace(SystemAudit::WAIVER_REFUSED, $tenant, $this->nameOf($tenant), [
            'note' => $note,
        ]);

        return $this->answer(__('app.system_nonprofits_refused'));
    }

    /**
     * GET /system/non-profits/{tenant}/proof
     */
    public function proof(int $tenant): BinaryFileResponse
    {
        $proof = $this->waivers->proofFor($tenant);

        if ($proof === null) {
            throw new NotFoundHttpException();
        }

        // ⚠️ THE ONE READ IN THE SECTION THAT IS RECORDED, and it changes
        // nothing. A charity uploaded a document about itself as evidence, and
        // a superadmin opening it is precisely the act an audit log exists for
        // — the whole of the rest of this table is writes, and this is the
        // exception the header of SystemAudit states.
        $this->audit->workspace(SystemAudit::WAIVER_PROOF_READ, $tenant, $this->nameOf($tenant), [
            'file' => $proof['name'],
        ]);

        return response()->download($proof['path'], $proof['name'])->setPrivate();
    }

    /**
     * What the workspace is called, read past every policy — the reviewer is
     * in none of these.
     *
     * @param int $tenantId
     * @return string|null
     */
    private function nameOf(int $tenantId): ?string
    {
        $name = DB::connection(Reporting::CONNECTION)
            ->table('tenants')->where('id', $tenantId)->value('name');

        return is_string($name) && $name !== '' ? $name : null;
    }

    private function answer(string $message, string $type = 'success'): RedirectResponse
    {
        $this->setFlashMessage($message, $type);

        return redirect('/system/non-profits');
    }
}
