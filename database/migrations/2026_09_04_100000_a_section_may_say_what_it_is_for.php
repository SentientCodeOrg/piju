<?php

/**
 * A section had a name and nowhere to say what it was for.
 *
 * 120 characters is a heading, and the reason the heading is short is that it
 * is a heading. What a column STANDS for — "only what somebody is actually
 * touching this week" — was therefore written into the name, or written
 * nowhere and told to each new joiner in person.
 *
 * ⚠️ `text`, NULLABLE, AND PLAIN. Not Markdown: it is drawn in a ~240px column
 * head where a heading, a list and a code fence have nowhere to go, and a
 * description that renders is one that has to be sanitised on three surfaces.
 * `spaces.description` is the shape this copies, for the same reasons — see
 * app.partials.space-identity-pop, which states the plain-text rule for a
 * board's own.
 *
 * ⚠️ NULLABLE AND NO DEFAULT, so `''` and "no description" are never two
 * states. {@see \App\Services\TaskSpaceService::setSectionDescription()}
 * normalises an emptied box to null on the way in, because the "Add
 * description" prompt keys off exactly one emptiness.
 *
 * `sections` already has a `tenant_id` and a policy, so this adds a column to
 * a protected table rather than a table — nothing for `Rls::protect()` to do.
 *
 * See dev-docs/2026-09-04-pijuapp-section-descriptions.md.
 */

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('sections') || Schema::hasColumn('sections', 'description')) {
            return;
        }

        Schema::table('sections', function (Blueprint $table): void {
            $table->text('description')->nullable()->after('name');
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('sections') || !Schema::hasColumn('sections', 'description')) {
            return;
        }

        Schema::table('sections', function (Blueprint $table): void {
            $table->dropColumn('description');
        });
    }
};
