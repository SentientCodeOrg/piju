<?php

/**
 * The auto-created personal board is called "Personal", not "My tasks".
 *
 * ⚠️ THE NAME IS STORED, NOT COMPUTED. `TaskSpaceService::personalFor()` and
 * `LegacyPersonalBoards` write `__('app.personal_space')` into `spaces.name`
 * in the request's locale, so changing the key alone renames only boards made
 * from now on — the masthead, the rail and the sync feed keep reading the old
 * words off every existing one.
 *
 * ⚠️ MATCHING ON THE OLD NAME IS SAFE because nobody can rename a personal
 * board (`TaskSpaceService::update()` refuses one), so every stored personal
 * name is still the default it was created with. The old names are literals,
 * not keys: they are history, and the keys now say something else.
 *
 * ⚠️ IT RUNS PER WORKSPACE, because `spaces` is FORCE-RLS: a console process
 * sets no `app.tenant_ids`, and a bare `UPDATE` there matches nothing and
 * reports success while every row keeps its old name.
 *
 * `updated_at = now()` is the database clock on purpose, so the sync feed's
 * mark moves past the row and the phone and desktop receive the new name.
 */

use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** @var array<string, string> locale => the name `personal_space` used to have there */
    private const OLD = [
        'en' => 'My tasks',
        'it' => 'I miei task',
        'es' => 'Mis tareas',
    ];

    public function up(): void
    {
        TenantContext::eachTenant(function (): void {
            foreach (self::OLD as $locale => $old) {
                DB::update(
                    'update spaces set name = ?, updated_at = now() where personal_user_id is not null and name = ?',
                    [__('app.personal_space', [], $locale), $old],
                );
            }
        });
    }

    /**
     * ⚠️ IRREVERSIBLE ON PURPOSE. Going back by name would have to guess which
     * language each board was made in: "Personal" is both the English and the
     * Spanish name.
     */
    public function down(): void
    {
    }
};
