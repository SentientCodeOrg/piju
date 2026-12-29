<?php

namespace App\Listeners;

use App\Services\Auth\KnownDevices;
use Illuminate\Auth\Events\Login;

/**
 * Note the browser whenever somebody gets in.
 *
 * ⚠️ ONE LISTENER RATHER THAN A LINE IN EVERY CONTROLLER, exactly as
 * {@see RecordLastSignIn} argues: a person arrives through the password form, a
 * passkey, Google, Apple, a Sentient OS handoff or a fresh registration — six
 * doors, five files — and the seventh will be written by somebody who has never
 * read this one. `Illuminate\Auth\Events\Login` is fired by the guard itself.
 *
 * ⚠️ IT ONLY EVER RECORDS. Whether a device may SKIP the second factor is set
 * by somebody ticking a box on the challenge page, and is asked about before
 * this event could possibly have fired — a listener that also granted trust
 * would trust every browser that ever signed in, which is the opposite of the
 * feature.
 *
 * ⚠️ `Auth::login()` IN A TEST FIRES THIS; `actingAs()` DOES NOT — and the
 * service bails on a request with no session, so a console sign-in or a queued
 * job records nothing rather than minting a device nobody is holding.
 */
final class RecordTheDevice
{
    /**
     * @param KnownDevices $devices
     */
    public function __construct(private readonly KnownDevices $devices)
    {
    }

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

        // ⚠️ THE GUARD IS `hasSession()`, INSIDE THE SERVICE, AND IT IS THE
        // ONLY ONE. `request()` never answers null — under a console command or
        // a queue worker the container still holds a Request built from argv —
        // so a null check here would read as the console guard while doing
        // nothing. A browser has a session; argv does not.
        $this->devices->seen($id, request());
    }
}
