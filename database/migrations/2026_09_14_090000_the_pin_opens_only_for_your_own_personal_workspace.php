<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;

/**
 * Re-narrow the one exception in `piju_tenant_is_pinned()`.
 *
 * ⚠️ A SECURITY FIX, NOT A SCHEMA CHANGE, and it exists as a migration only
 * because a database that already ran `2026_09_13_200000` is carrying the wide
 * version of the function. A fresh `migrate` picks the narrow one up from
 * {@see Rls::definePinFunction()} the first time `protect()` runs; an existing
 * one needs to be told.
 *
 * The version shipped with the transfer work allowed the move when the
 * workspace being left was `ANY` personal workspace in `app.tenant_ids` — that
 * is, any personal workspace the session is a member of, rather than the
 * mover's own. It also left that exception standing for the whole session and
 * for all sixty-odd tables the shared function guards, so any write anywhere
 * that changed `tenant_id` off a personal workspace succeeded quietly.
 *
 * The narrow version demands all three: a transaction-local `app.transfer`
 * flag that only `TaskTransferService` sets, an `app.user_id` naming the mover,
 * and `tenants.personal_for_user_id` equal to that person. See
 * dev-docs/2026-09-13-pijuapp-one-my-tasks.md §7.
 */
return new class extends Migration
{
    public function up(): void
    {
        Rls::reloadPinFunction();
    }

    public function down(): void
    {
        // Nothing to undo. The previous definition was wider than intended and
        // there is no state here to restore — the function is replaced, not
        // altered, and the narrow one is what the code now defines anyway.
    }
};
