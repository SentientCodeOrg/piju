<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The bug-report widget also takes feature suggestions.
 *
 * `kind` is `bug` or `feature`; every row before this one is a bug. A
 * suggestion has no severity, so `severity` goes nullable rather than holding
 * an invented "normal". Archiving is a third `status`, not a column.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bug_reports', function (Blueprint $t) {
            $t->string('kind', 16)->default('bug');
            $t->string('severity', 16)->nullable()->change();
            $t->index(['kind']);
        });
    }

    public function down(): void
    {
        DB::table('bug_reports')->whereNull('severity')->update(['severity' => 'normal']);

        Schema::table('bug_reports', function (Blueprint $t) {
            $t->string('severity', 16)->nullable(false)->change();
            $t->dropIndex(['kind']);
            $t->dropColumn('kind');
        });
    }
};
