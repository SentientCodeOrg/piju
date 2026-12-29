<?php

namespace App\Listeners;

use Illuminate\Auth\Events\Login;
use Illuminate\Support\Facades\DB;

/**
 * Stamp `users.last_login_at` whenever somebody gets in.
 *
 * ⚠️ ONE LISTENER RATHER THAN A LINE IN EVERY CONTROLLER, and the doors are the
 * reason. A person arrives through the password form, a passkey, Google, Apple,
 * a Sentient OS handoff or a fresh registration — six paths today, in five
 * files, and the seventh would be written by somebody who had never read this
 * one. `Illuminate\Auth\Events\Login` is fired by the guard itself, so a door
 * added tomorrow is stamped without knowing this exists.
 *
 * ⚠️ THE APPLICATION CONNECTION, NOT `pgsql_provisioning`. `users` is
 * unprotected — global identity, a person exists across tenants by design — so
 * there is no policy to get past and no reason to reach for the narrow role
 * whose whole job is signup. The suspend endpoint uses provisioning because it
 * runs where no application role is signed in; this runs as the person who has
 * just signed in.
 *
 * ⚠️ IT WRITES ONE COLUMN AND LEAVES `updated_at` ALONE. Signing in is not a
 * change to the profile, and moving `updated_at` would make every sign-in look
 * like an edit to anything reading it.
 *
 * ⚠️ `Auth::login()` IN A TEST FIRES THIS; `actingAs()` DOES NOT. The helper
 * sets the user on the guard without an event, which is what keeps the suite
 * from writing a stamp on every request it fakes.
 */
final class RecordLastSignIn
{
    /**
     * @param Login $event
     * @return void
     */
    public function handle(Login $event): void
    {
        $id = (int) $event->user->getAuthIdentifier();

        if ($id <= 0) {
            return;
        }

        DB::table('users')->where('id', $id)->update(['last_login_at' => now()]);
    }
}
