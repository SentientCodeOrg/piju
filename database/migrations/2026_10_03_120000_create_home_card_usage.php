<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * How often Home's cards are hidden, restored, folded, unfolded and opened.
 *
 * ⚠️ A COUNTER, NOT A LOG. One row per (day, card, action) holding a number:
 * no tenant, no person, no task. That is what lets it be product-wide and
 * unprotected — see its entry in `Rls::UNPROTECTED` — and it is why nothing
 * here can say WHO folded a card, only that someone did.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('home_card_usage', function (Blueprint $t) {
            $t->id();
            $t->date('day');
            $t->string('card', 40);
            $t->string('action', 12);
            $t->integer('count')->default(0);
            $t->unique(['day', 'card', 'action'], 'uq_home_card_usage');
        });

        if (!array_key_exists('home_card_usage', Rls::UNPROTECTED)) {
            throw new RuntimeException('home_card_usage is not accounted for in Rls::UNPROTECTED.');
        }

        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON home_card_usage TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('home_card_usage');
    }
};
