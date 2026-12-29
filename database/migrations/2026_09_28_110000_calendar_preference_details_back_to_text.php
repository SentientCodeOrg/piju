<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `2026_09_27_100000` made `details` nullable by restating it as string(191),
 * undoing `2026_09_12_170000`'s text: a chip with many `field.N` details no
 * longer fit. Text again, still nullable.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_preferences', function (Blueprint $t): void {
            $t->text('details')->nullable()->default(null)->change();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_preferences', function (Blueprint $t): void {
            $t->string('details', 191)->nullable()->default(null)->change();
        });
    }
};
