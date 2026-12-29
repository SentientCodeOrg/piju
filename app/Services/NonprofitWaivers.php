<?php

namespace App\Services;

use App\Models\User;
use App\Notifications\WaiverNotice;
use App\Support\Locales;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Waivers;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * The not-for-profit waiver, end to end: an admin applies with proof, a
 * superadmin grants or refuses, the price follows, and the clock runs.
 *
 * ⚠️ THREE CONNECTIONS, EACH FOR THE REASON THE TENANCY MODEL GIVES.
 *
 *  - The APPLICANT writes on the application connection under `actIn()`: the
 *    application row lands in their tenant (the INSERT policy wants the active
 *    one), and the `tenants` row moves to `pending` the way a plan change
 *    already does in WorkspaceController::plan() — an admin may UPDATE their
 *    own workspace's row.
 *  - The REVIEWER is not a member of the applicant's workspace, so they read
 *    the queue over `pgsql_reporting` and write the decision to `tenants`
 *    through `pgsql_provisioning`, which holds UPDATE on that table and no
 *    other — SystemUsersController::suspend()'s shape. They never write the
 *    application row.
 *  - The COMMANDS read `tenants` over reporting (a read RLS cannot filter) and
 *    write decisions through provisioning; the one thing they write to a
 *    tenant table — nulling a purged proof path — runs inside
 *    `TenantContext::eachTenant()`, per workspace, so the policy passes it.
 *
 * ⚠️ THE FILE IS ON THE `local` DISK UNDER `nonprofit/{tenant}/`, never
 * `public`, and is served by one superadmin route. It is deleted
 * Waivers::PROOF_RETENTION_DAYS after the decision: the reviewer needed it
 * once, and the registration number is what the waiver rests on afterwards.
 *
 * Design: dev-docs/2026-09-03-pijuapp-public-product-page.md §6.
 */
final class NonprofitWaivers
{
    public const DISK = 'local';

    /**
     * An admin applies for their workspace.
     *
     * @param int $tenantId The workspace the waiver is for; the caller has checked the admin role.
     * @param int $userId Who applied.
     * @param array{organisation_name: string, country: string, registry: string, registration_number: string, note?: string|null} $input
     * @param UploadedFile $proof
     * @return void
     */
    public function apply(int $tenantId, int $userId, array $input, UploadedFile $proof): void
    {
        TenantContext::actIn($tenantId);

        $extension = strtolower((string) ($proof->guessExtension() ?: $proof->getClientOriginalExtension() ?: 'bin'));
        $path = $proof->storeAs('nonprofit/' . $tenantId, Str::uuid()->toString() . '.' . $extension, self::DISK);

        DB::table('nonprofit_applications')->insert([
            'tenant_id' => $tenantId,
            'user_id' => $userId,
            'organisation_name' => $input['organisation_name'],
            'country' => strtoupper($input['country']),
            'registry' => $input['registry'],
            'registration_number' => $input['registration_number'],
            'proof_path' => $path,
            'proof_original_name' => Str::limit((string) $proof->getClientOriginalName(), 180, ''),
            'proof_mime' => (string) $proof->getClientMimeType(),
            'applicant_note' => $input['note'] ?? null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('tenants')->where('id', $tenantId)->update([
            'waiver' => Waivers::NONPROFIT,
            'waiver_status' => Waivers::PENDING,
            'waiver_until' => null,
            'waiver_decided_at' => null,
            'waiver_reminded_at' => null,
            'waiver_note' => null,
            'updated_at' => now(),
        ]);

        $this->notifyAdmins($tenantId, WaiverNotice::RECEIVED);
    }

    /**
     * Where one workspace stands, for the plan and payments tabs. Read on the
     * application connection: the reader is a member, so the policy passes
     * both rows.
     *
     * @param int $tenantId
     * @return array{status: string|null, until: CarbonImmutable|null, decidedAt: CarbonImmutable|null, note: string|null, organisation: string|null, appliedAt: CarbonImmutable|null, waived: bool}
     */
    public function stateFor(int $tenantId): array
    {
        $empty = ['status' => null, 'until' => null, 'decidedAt' => null, 'note' => null, 'organisation' => null, 'appliedAt' => null, 'waived' => false];

        if ($tenantId === 0) {
            return $empty;
        }

        $tenant = DB::table('tenants')->where('id', $tenantId)
            ->first(['waiver_status', 'waiver_until', 'waiver_decided_at', 'waiver_note']);

        if ($tenant === null) {
            return $empty;
        }

        $application = DB::table('nonprofit_applications')
            ->where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->first(['organisation_name', 'created_at']);

        $until = $tenant->waiver_until === null ? null : CarbonImmutable::parse((string) $tenant->waiver_until);

        return [
            'status' => $tenant->waiver_status === null ? null : (string) $tenant->waiver_status,
            'until' => $until,
            'decidedAt' => $tenant->waiver_decided_at === null ? null : CarbonImmutable::parse((string) $tenant->waiver_decided_at),
            'note' => $tenant->waiver_note === null ? null : (string) $tenant->waiver_note,
            'organisation' => $application?->organisation_name,
            'appliedAt' => $application?->created_at === null ? null : CarbonImmutable::parse((string) $application->created_at),
            'waived' => $tenant->waiver_status === Waivers::GRANTED && $until !== null && $until->isFuture(),
        ];
    }

    /**
     * Every application, for System › Non-profits: pending first, then granted
     * by expiry, then the rest. Read over reporting — the reviewer is in none
     * of these workspaces.
     *
     * @return array<int, array<string, mixed>>
     */
    public function queue(): array
    {
        $db = DB::connection(Reporting::CONNECTION);

        $latest = $db->table('nonprofit_applications')
            ->selectRaw('max(id) as id')
            ->groupBy('tenant_id');

        $rows = $db->table('nonprofit_applications as a')
            ->joinSub($latest, 'latest', 'latest.id', '=', 'a.id')
            ->join('tenants as t', 't.id', '=', 'a.tenant_id')
            ->leftJoin('users as u', 'u.id', '=', 'a.user_id')
            ->select(
                'a.id', 'a.tenant_id', 'a.organisation_name', 'a.country', 'a.registry', 'a.registration_number',
                'a.proof_path', 'a.proof_original_name', 'a.applicant_note', 'a.created_at',
                't.name as workspace', 't.plan', 't.waiver_status', 't.waiver_until', 't.waiver_decided_at', 't.waiver_note',
                'u.email as applicant_email', 'u.full_name as applicant_name', 'u.name as applicant_username'
            )
            ->get();

        $order = [Waivers::PENDING => 0, Waivers::GRANTED => 1, Waivers::EXPIRED => 2, Waivers::REFUSED => 3];

        return $rows
            ->map(static fn (object $r): array => [
                'id' => (int) $r->id,
                'tenantId' => (int) $r->tenant_id,
                'workspace' => (string) $r->workspace,
                'plan' => (string) $r->plan,
                'organisation' => (string) $r->organisation_name,
                'country' => (string) $r->country,
                'registry' => (string) $r->registry,
                'number' => (string) $r->registration_number,
                'hasProof' => $r->proof_path !== null,
                'proofName' => $r->proof_original_name === null ? null : (string) $r->proof_original_name,
                'note' => $r->applicant_note === null ? null : (string) $r->applicant_note,
                'applicant' => (string) ($r->applicant_name ?: $r->applicant_username ?: $r->applicant_email ?: ''),
                'applicantEmail' => $r->applicant_email === null ? null : (string) $r->applicant_email,
                'appliedAt' => CarbonImmutable::parse((string) $r->created_at),
                'status' => $r->waiver_status === null ? null : (string) $r->waiver_status,
                'until' => $r->waiver_until === null ? null : CarbonImmutable::parse((string) $r->waiver_until),
                'decidedAt' => $r->waiver_decided_at === null ? null : CarbonImmutable::parse((string) $r->waiver_decided_at),
                'decisionNote' => $r->waiver_note === null ? null : (string) $r->waiver_note,
            ])
            ->sortBy([
                static fn (array $a, array $b): int => ($order[$a['status']] ?? 9) <=> ($order[$b['status']] ?? 9),
                static fn (array $a, array $b): int => ($a['until']?->getTimestamp() ?? 0) <=> ($b['until']?->getTimestamp() ?? 0),
                static fn (array $a, array $b): int => $b['appliedAt']->getTimestamp() <=> $a['appliedAt']->getTimestamp(),
            ])
            ->values()
            ->all();
    }

    /**
     * The proof file for one workspace's latest application, as an absolute
     * path — or null when there is none, or it has already been purged.
     *
     * @return array{path: string, name: string}|null
     */
    public function proofFor(int $tenantId): ?array
    {
        $row = DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')
            ->where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->first(['proof_path', 'proof_original_name']);

        if ($row === null || $row->proof_path === null) {
            return null;
        }

        $absolute = Storage::disk(self::DISK)->path((string) $row->proof_path);

        if (!is_file($absolute)) {
            return null;
        }

        return ['path' => $absolute, 'name' => (string) ($row->proof_original_name ?: basename($absolute))];
    }

    /**
     * Grant: the workspace moves to Waivers::PLAN at €0 until the date.
     *
     * ⚠️ THE PLAN FOLLOWS, AND SO DO ITS LIMITS. Plans::limits() writes the
     * two columns every check reads, exactly as a plan change does; a waiver
     * that left a charity on the Individual plan's 0 teams would be a waiver
     * on nothing.
     *
     * @param int $tenantId
     * @param CarbonInterface|null $until Defaults to Waivers::MONTHS from now.
     * @param string|null $note
     * @return void
     */
    public function grant(int $tenantId, ?CarbonInterface $until = null, ?string $note = null): void
    {
        $until ??= CarbonImmutable::now('UTC')->addMonths(Waivers::MONTHS);
        $limits = Plans::limits(Waivers::PLAN);

        $this->decide($tenantId, [
            'waiver' => Waivers::NONPROFIT,
            'waiver_status' => Waivers::GRANTED,
            'waiver_until' => $until,
            'waiver_decided_at' => now(),
            'waiver_reminded_at' => null,
            'waiver_note' => $note,
            'plan' => Waivers::PLAN,
            'max_teams' => $limits['max_teams'],
            'max_admins' => $limits['max_admins'],
        ]);

        $this->notifyAdmins($tenantId, WaiverNotice::GRANTED, $until, $note);
    }

    /**
     * Refuse, with a note the applicant will read.
     */
    public function refuse(int $tenantId, string $note): void
    {
        $this->decide($tenantId, [
            'waiver_status' => Waivers::REFUSED,
            'waiver_until' => null,
            'waiver_decided_at' => now(),
            'waiver_note' => $note,
        ]);

        $this->notifyAdmins($tenantId, WaiverNotice::REFUSED, null, $note);
    }

    /**
     * Granted waivers whose date has passed become expired; the plan stays
     * (nothing is ever removed to make a workspace fit) and the price returns
     * to the catalogue's.
     *
     * @return array<int, int> The tenant ids expired.
     */
    public function expire(?CarbonInterface $now = null): array
    {
        $now ??= CarbonImmutable::now('UTC');

        $due = DB::connection(Reporting::CONNECTION)->table('tenants')
            ->where('waiver_status', Waivers::GRANTED)
            ->whereNotNull('waiver_until')
            ->where('waiver_until', '<=', $now)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        foreach ($due as $tenantId) {
            // ⚠️ `waiver_decided_at` IS LEFT AS THE GRANT'S. Expiry is the clock
            // running out, not a decision; proof retention counts from the day
            // a person last read the document, which was the grant.
            $this->decide($tenantId, ['waiver_status' => Waivers::EXPIRED]);

            $this->notifyAdmins($tenantId, WaiverNotice::EXPIRED);
        }

        return $due;
    }

    /**
     * Granted waivers within Waivers::RENEW_NOTICE_DAYS of their date, not yet
     * reminded: tell the admins once.
     *
     * @return array<int, int> The tenant ids reminded.
     */
    public function remind(?CarbonInterface $now = null): array
    {
        $now ??= CarbonImmutable::now('UTC');

        $soon = DB::connection(Reporting::CONNECTION)->table('tenants')
            ->where('waiver_status', Waivers::GRANTED)
            ->whereNotNull('waiver_until')
            ->where('waiver_until', '>', $now)
            ->where('waiver_until', '<=', CarbonImmutable::instance($now)->addDays(Waivers::RENEW_NOTICE_DAYS))
            ->whereNull('waiver_reminded_at')
            ->get(['id', 'waiver_until']);

        $reminded = [];

        foreach ($soon as $tenant) {
            $this->decide((int) $tenant->id, ['waiver_reminded_at' => $now]);
            $this->notifyAdmins((int) $tenant->id, WaiverNotice::EXPIRING, CarbonImmutable::parse((string) $tenant->waiver_until));
            $reminded[] = (int) $tenant->id;
        }

        return $reminded;
    }

    /**
     * Delete proof files whose decision is older than Waivers::PROOF_RETENTION_DAYS.
     *
     * ⚠️ INSIDE `eachTenant()`, because the path is nulled on a tenant table.
     * The candidates are found over reporting; the write happens per
     * workspace, under its context, so the UPDATE policy passes it — a loop
     * that set no context would delete every file and update no row.
     *
     * @return int Files removed.
     */
    public function purgeProofs(?CarbonInterface $now = null): int
    {
        $now ??= CarbonImmutable::now('UTC');
        $cutoff = CarbonImmutable::instance($now)->subDays(Waivers::PROOF_RETENTION_DAYS);

        $candidates = DB::connection(Reporting::CONNECTION)->table('nonprofit_applications as a')
            ->join('tenants as t', 't.id', '=', 'a.tenant_id')
            ->whereNotNull('a.proof_path')
            ->whereIn('t.waiver_status', [Waivers::GRANTED, Waivers::REFUSED, Waivers::EXPIRED])
            ->whereNotNull('t.waiver_decided_at')
            ->where('t.waiver_decided_at', '<=', $cutoff)
            ->get(['a.id', 'a.tenant_id', 'a.proof_path'])
            ->groupBy('tenant_id');

        if ($candidates->isEmpty()) {
            return 0;
        }

        $removed = 0;

        TenantContext::eachTenant(function (object $tenant) use ($candidates, &$removed): void {
            $mine = $candidates->get((int) $tenant->id);

            if ($mine === null) {
                return;
            }

            foreach ($mine as $application) {
                Storage::disk(self::DISK)->delete((string) $application->proof_path);

                DB::table('nonprofit_applications')
                    ->where('id', (int) $application->id)
                    ->update(['proof_path' => null, 'proof_mime' => null, 'updated_at' => now()]);

                $removed++;
            }
        });

        return $removed;
    }

    /**
     * The decision, written through the one role that may write across
     * workspaces — and only to `tenants`.
     *
     * @param array<string, mixed> $columns
     */
    private function decide(int $tenantId, array $columns): void
    {
        DB::connection('pgsql_provisioning')->table('tenants')
            ->where('id', $tenantId)
            ->update($columns + ['updated_at' => now()]);
    }

    /**
     * Every admin of the workspace, in their own language.
     *
     * Read over reporting: the caller may be a superadmin in none of these
     * workspaces, or a command with no context at all.
     */
    private function notifyAdmins(int $tenantId, string $kind, ?CarbonInterface $until = null, ?string $note = null): void
    {
        $db = DB::connection(Reporting::CONNECTION);

        $workspace = $db->table('tenants')->where('id', $tenantId)->value('name');

        $adminIds = $db->table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('role', 'admin')
            ->whereNull('suspended_at')
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        if ($adminIds === []) {
            return;
        }

        $users = User::query()->whereIn('id', $adminIds)->where('is_active', true)->get();

        // ⚠️ THROUGH `Locales`, NEVER OFF THE COLUMN. Two things are lost by
        // reading `language_preference` raw, and this call site lost both.
        //
        // The one that shows: somebody who has chosen NO language reads their
        // WORKSPACE's language before the installation's — the fallback the
        // profile tab's blank option has promised in three languages since it
        // was written. Read raw, that middle answer does not exist and an
        // Italian workspace's admins got a waiver letter in English.
        //
        // The one that does not: the value is concatenated onto `lang/` by the
        // translation FileLoader, so a separator or a dot in it is a traversal
        // rather than a language. Every writer of the column validates today,
        // so this was not exploitable — but the helper is the guard, and a
        // guard that call sites may skip is one deploy away from not being one.
        // {@see \App\Services\SecurityMail::passwordChanged()} is the same call.
        //
        // ⚠️ AND IT IS THE `OverReporting` SPELLING, WHICH IS THE HALF THAT IS
        // EASY TO GET WRONG. `settings` is RLS-protected, and the plain
        // {@see Locales::forWorkspace()} reads it on the REQUEST connection —
        // so for a superadmin in none of these workspaces, or the expiry
        // command with no context at all, the workspace's language row is
        // invisible, the fallback answers "chose nothing", and the letter
        // degrades silently to `config('app.locale')`. Read that way the fix
        // above would look applied and change nothing.
        // {@see Locales::forPeopleOverReporting()} crosses to `pgsql_reporting`
        // once for the whole list, and only when somebody in it needs it to.
        $locales = Locales::forPeopleOverReporting(
            $tenantId,
            $users->mapWithKeys(static fn (User $person): array => [
                (int) $person->getKey() => $person->language_preference,
            ])->all()
        );

        foreach ($users as $user) {
            $user->notify(
                (new WaiverNotice($kind, (string) $workspace, $until, $note))
                    ->locale($locales[(int) $user->getKey()])
            );
        }
    }
}
