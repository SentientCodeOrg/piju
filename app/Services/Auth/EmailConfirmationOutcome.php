<?php

namespace App\Services\Auth;

/**
 * What opening a confirmation link did.
 *
 * ⚠️ `UNKNOWN` AND `EXPIRED` ARE TWO CASES ON PURPOSE, AND THE SCREEN SHOWS
 * TWO SENTENCES. `App\Notifications\ResetPassword`'s docblock states the rule
 * for the link that arrives in the mail — it says how long it lasts, because a
 * link that has silently expired and a link that was never valid otherwise
 * produce the same page. This is the other half: once somebody is looking at
 * the page, telling them "that link has expired, here is a new one" is a way
 * forward, and telling them "we do not know that link" is not the same thing.
 * Neither reveals anything: a token nobody holds is a token nobody can ask
 * about.
 *
 * ⚠️ `TAKEN` EXISTS BECAUSE OF THE GAP BETWEEN ASKING AND CONFIRMING. A change
 * checks that the wanted address is free when it is asked for; somebody else
 * may register it in the hours before the link is opened. The second check is
 * the one that decides, and it decides with a sentence on a screen rather than
 * a unique-constraint violation five frames down.
 *
 * ⚠️ `CONSUMED` IS `UNKNOWN`'S OTHER HALF, AND THE PRODUCTION BUG THIS SPLIT
 * FIXES. Two real signups arrived through an invitation: `RegisterController`
 * mailed a confirmation link, `Invitations::accept()` called `markProven()`
 * fifteen seconds later — which both stamps `email_verified_at` AND retires
 * the pending row — and the person then clicked the mail, landed on a
 * screen that told them "we do not know that link", and pressed Resend into
 * `resend()`'s own silent no-op for an already-proven account. A token
 * `email_verifications` still holds, spent by anything (a second click, a
 * newer link, `markProven()`), is a fact worth telling apart from a token
 * the table never held at all: the row names exactly whose link it was and
 * `EmailConfirmationController::confirm()` uses that to answer "your address
 * is already confirmed" instead of a lie about the link never existing.
 */
enum EmailConfirmationOutcome
{
    /** The address is now proven, and `users.email_verified_at` says so. */
    case Confirmed;

    /** No such token was ever issued. */
    case Unknown;

    /** The token was real and is past `expires_at`. */
    case Expired;

    /** A `change` whose wanted address was registered by somebody else in the meantime. */
    case Taken;

    /** A real token, already spent — by a second click, a newer link, or `markProven()`. */
    case Consumed;
}
