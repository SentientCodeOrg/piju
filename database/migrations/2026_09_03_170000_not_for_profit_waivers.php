<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The not-for-profit waiver: a workspace that pays nothing because of what it
 * is, decided by a person who read the proof.
 *
 * ⚠️ THE DECISION IS ON `tenants` AND THE EVIDENCE IS IN ITS OWN TABLE, and
 * that split is the tenancy model, not tidiness. A superadmin is not a member
 * of the applicant's workspace, so on the application connection row-level
 * security will not let them UPDATE a row in it; `pgsql_provisioning` is
 * granted UPDATE on `tenants` and deliberately on nothing else. Writing the
 * decision to `tenants` through that role is the shape
 * SystemUsersController::suspend() already proves; widening the role to a
 * fourth table is how the narrowest role stops being narrow. The application
 * row — organisation, registry, number, the proof file — is written by the
 * applicant under their own tenant and read by the reviewer over
 * `pgsql_reporting`, never written by them.
 *
 * ⚠️ `waiver` IS A KIND, NOT A FLAG. 'nonprofit' today; education and open
 * source tomorrow without a second set of columns.
 *
 * ⚠️ THE PROOF PATH GOES BACK TO NULL. The document is for the reviewer's
 * eyes once; `piju:waivers-expire` deletes the file some days after the
 * decision (Waivers::PROOF_RETENTION_DAYS) and nulls the path. The
 * registration number is what the waiver rests on.
 *
 * Design: dev-docs/2026-09-03-pijuapp-public-product-page.md §6.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $t): void {
            $t->text('waiver')->nullable();
            // pending | granted | refused | expired — App\Support\Tenancy\Waivers.
            $t->text('waiver_status')->nullable();
            $t->timestampTz('waiver_until')->nullable();
            $t->timestampTz('waiver_decided_at')->nullable();
            $t->timestampTz('waiver_reminded_at')->nullable();
            // The reviewer's note, shown to the applicant when refused.
            $t->text('waiver_note')->nullable();
        });

        Schema::create('nonprofit_applications', function (Blueprint $t): void {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('organisation_name', 191);
            // ISO 3166-1 alpha-2.
            $t->string('country', 2);
            $t->string('registry', 191);
            $t->string('registration_number', 100);
            // A path on the `local` disk, never a URL; served by a superadmin
            // route, the way attachments are.
            $t->string('proof_path', 255)->nullable();
            $t->string('proof_original_name', 191)->nullable();
            $t->string('proof_mime', 100)->nullable();
            $t->text('applicant_note')->nullable();
            $t->timestampsTz();

            $t->index(['tenant_id', 'created_at'], 'idx_nonprofit_applications_tenant');
        });

        Rls::protect('nonprofit_applications');
        Rls::pinTenant('nonprofit_applications');
    }

    public function down(): void
    {
        Schema::dropIfExists('nonprofit_applications');

        Schema::table('tenants', function (Blueprint $t): void {
            $t->dropColumn(['waiver', 'waiver_status', 'waiver_until', 'waiver_decided_at', 'waiver_reminded_at', 'waiver_note']);
        });
    }
};
