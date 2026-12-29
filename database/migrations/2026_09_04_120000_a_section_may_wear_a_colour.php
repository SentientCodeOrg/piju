<?php

/**
 * A section could say what it was for and could not be recognised at a glance.
 *
 * ⚠️ THE SAME SHAPE A LABEL'S COLOUR HAS: a nullable six-digit hex, chosen from
 * `App\Services\SpaceColours::CHOICES` rather than from the operating system's
 * colour dialog. Nullable because "no colour" is the state every section starts
 * in and a real answer — the board draws the name plain there, which is what it
 * has always done.
 *
 * ⚠️ IT IS NOT A SECOND `is_done_section`. The done flag is a RULE — dropping a
 * task in completes it — and a colour is a label: it changes how a column is
 * recognised in a row of six and nothing about what happens to work put in it.
 * That is also why a duplicate carries the colour and still leaves the flag
 * behind.
 *
 * See dev-docs/2026-09-04-pijuapp-section-descriptions.md §12.
 */

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('sections') || Schema::hasColumn('sections', 'color')) {
            return;
        }

        Schema::table('sections', function (Blueprint $table): void {
            $table->string('color', 20)->nullable()->after('description');
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('sections') || !Schema::hasColumn('sections', 'color')) {
            return;
        }

        Schema::table('sections', function (Blueprint $table): void {
            $table->dropColumn('color');
        });
    }
};
