<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Tenants, memberships and teams.
 *
 * A tenant is the billing subject. There is no `kind` column: individual, team
 * and workspace are the same shape at three plan limits, so upgrading is a
 * plan change rather than a data migration.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenants', function (Blueprint $t) {
            $t->id();
            $t->string('name');

            // free | team | workspace. Gates the limits below rather than
            // branching the schema.
            $t->string('plan')->default('free');
            $t->unsignedSmallInteger('max_teams')->default(0);
            $t->unsignedSmallInteger('max_admins')->default(1);
            $t->unsignedBigInteger('upload_quota_bytes')->default(0);

            // Every user gets one of these at signup. A nullable tenant_id
            // elsewhere would put a hole in every policy.
            $t->foreignId('personal_for_user_id')->nullable()->unique();

            $t->timestampsTz();
        });

        Schema::create('tenant_users', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // admin | member. Settings, billing and creating teams — and
            // DELIBERATELY NOT space access, which comes only from team or
            // direct space membership. An admin in no team is a free seat, so
            // granting them reach would make free seats worth farming.
            $t->string('role')->default('member');

            $t->timestampsTz();
            $t->unique(['tenant_id', 'user_id']);
        });

        Schema::create('teams', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('name');
            $t->text('description')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestampTz('archived_at')->nullable();
            $t->timestampsTz();
        });

        Schema::create('team_members', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('team_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // manager | member. A SECOND AXIS — never merge into a space-role
            // rank. A manager runs the roster; what the team may do in a space
            // lives on the grant. Merging them would promote every manager on
            // every space their team can reach.
            $t->string('role')->default('member');

            $t->timestampsTz();
            $t->unique(['team_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('team_members');
        Schema::dropIfExists('teams');
        Schema::dropIfExists('tenant_users');
        Schema::dropIfExists('tenants');
    }
};
