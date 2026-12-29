<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Jobs\SendAddressChangeNotice;
use App\Jobs\SendPasswordChangeNotice;
use App\Models\User;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use DateTimeZone;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * What the product writes to somebody about their own account, rather than
 * about their work.
 *
 * ⚠️ THE FIRST OF THESE, AND THE ONE THAT HAD NOWHERE ELSE TO GO. Changing the
 * address on an account moves the password reset with it: from that moment the
 * new mailbox can take the account and the old one cannot get it back. Both
 * paths that write `users.email` — the profile form and
 * `POST /api/v1/profile/email` — wrote it and told nobody, so the ONE person
 * who could still notice in time, the holder of the address being left, learned
 * nothing at all.
 *
 * ⚠️ IT IS ADDRESSED TO THE OLD MAILBOX, WHICH IS THE ONLY PLACE THIS PRODUCT
 * EVER WRITES TO AN ADDRESS IT NO LONGER HOLDS. A confirmation sent to the new
 * one proves nothing — whoever asked for the change is reading that inbox
 * already, whether or not they are the owner.
 *
 * ⚠️ THIS CLASS DECIDES AND SNAPSHOTS; {@see SendAddressChangeNotice} RENDERS
 * AND SENDS. The split is not tidiness. Everything this mail says about the
 * reader — their name, their language, their clock — is a column the SAME form
 * can write, so all of it has to be read BEFORE the address moves and carried
 * as scalars. A job holding a `User` would re-read the row when it ran, which
 * is to say after the write it is warning about, and would let whoever changed
 * the address choose what language the warning arrived in.
 *
 * ⚠️ IT NEVER THROWS. The address is already written by the time this is
 * called, and a save that answered 500 because a queue was unreachable would
 * report a change that had in fact happened, sending somebody back to press the
 * button against an address now held by themselves. Dispatch is the only
 * fallible thing left here — the rendering moved to the job, where a failure is
 * a retry — and it is caught.
 *
 * The answer is returned so a caller MAY say something; neither caller does
 * today, because neither has a sentence worth interrupting the save for.
 *
 * ⚠️ AND IT ANSWERS `true` FOR "QUEUED", NEVER FOR "DELIVERED" — the rule
 * {@see InvitationMail} states at length, one step further back now that there
 * is a queue between this and the transport.
 *
 * @package App\Services
 */
final class SecurityMail
{
    /**
     * Tell the address that was, that it no longer is.
     *
     * @param User $before The account as it stood BEFORE the write — the
     *        caller's own model, cloned ahead of the `forceFill`. Every field
     *        read here is one the same request can change, which is why this
     *        takes a snapshot rather than an id: an id would be re-read, and
     *        re-reading is the bug.
     * @param string $newAddress The address being REQUESTED — not yet on the
     *        account. {@see \App\Services\Auth\EmailConfirmations::consume()}
     *        is what eventually writes it, once it is proven; this notice
     *        fires the moment the change is asked for, regardless.
     * @return bool False when nothing was queued — including the two cases that
     *         are not failures: an account with no previous address to write to,
     *         and a save that did not touch it.
     */
    public function addressChanged(User $before, string $newAddress): bool
    {
        $oldAddress = trim((string) $before->email);

        // ⚠️ THE GUARD IS HERE AND NOT AT THE TWO CALL SITES, so that both
        // callers can hand over the row as it was without either of them having
        // to know that the commonest profile save — a name, a language, the
        // address untouched — must send nothing.
        //
        // ⚠️ AND AN EMPTY OLD ADDRESS IS NOT A NON-MOVE. It is a move with
        // nobody to write to, which is why it is a separate clause — see
        // {@see isMove()}. Neither caller clears `email_verified_at` here, or
        // anywhere else in this request: asking for a change no longer writes
        // `users.email` at all, only mints a pending row
        // ({@see \App\Services\Auth\EmailConfirmations::issue()}). `users.email`
        // and `email_verified_at` both move together, from the old address to
        // the new one, only once that row is later proven and consumed
        // ({@see \App\Services\Auth\EmailConfirmations::consume()}) — plan §3.5.
        if ($oldAddress === '' || !self::isMove($oldAddress, $newAddress)) {
            return false;
        }

        try {
            $userId = (int) $before->getKey();

            SendAddressChangeNotice::dispatch(
                $oldAddress,
                trim($newAddress),
                PersonName::of($before),
                // ⚠️ THE PERSON'S OWN LANGUAGE AS IT WAS, and their DEFAULT
                // workspace rather than the active one: this mail is about the
                // account, and `Locales::forWorkspace(null)` would answer for
                // whichever workspace a phone's `X-Tenant-Id` happened to name.
                Locales::forPerson($before->language_preference, DefaultWorkspace::for($userId)),
                $this->zoneFor($userId, $before->timezone),
                // The moment of the CHANGE, not of the send: a queue runs when
                // it runs, and "when it happened" is a fact about this request.
                time(),
                $userId,
            );

            return true;
        } catch (Throwable $e) {
            // ⚠️ THE CLASS, NEVER THE MESSAGE. An exception message carries
            // bound query parameters, and the parameters of this particular
            // failure are two of somebody's email addresses.
            Log::warning('Address-change notice could not be queued', [
                'user' => (int) $before->getKey(),
                'error' => $e::class,
            ]);

            return false;
        }
    }

    /**
     * Tell the account that its password moved — or that it gained one.
     *
     * ⚠️ TO THE ADDRESS THE ACCOUNT HAS, unlike {@see addressChanged()}: the
     * password moved and the address did not, so the owner is exactly there.
     * When both moved in one sitting, the address notice already went to where
     * the owner was BEFORE, which is the one that matters.
     *
     * ⚠️ `$set` IS DECIDED BY THE CALLER FROM THE ROW AS IT WAS. An account
     * that arrived over Google gains its first password from the web, and the
     * mail says "added" rather than "changed" — a second way in is what its
     * owner needs to recognise, and what somebody holding a stolen session
     * would do first. The API refuses that case, so from a phone this is
     * always a change.
     *
     * @param User $before The account as it stood BEFORE the write — cloned
     *        ahead of the `forceFill`, for the reason {@see addressChanged()}
     *        gives. The address on it is the recipient.
     * @param bool $set True when the account had no password until this write.
     * @return bool False when nothing was queued — an account with no address
     *         to write to, or a dispatch that failed and was logged.
     */
    public function passwordChanged(User $before, bool $set = false): bool
    {
        $to = trim((string) $before->email);

        if ($to === '') {
            return false;
        }

        try {
            $userId = (int) $before->getKey();

            SendPasswordChangeNotice::dispatch(
                $to,
                PersonName::of($before),
                Locales::forPerson($before->language_preference, DefaultWorkspace::for($userId)),
                $this->zoneFor($userId, $before->timezone),
                time(),
                $set,
                $userId,
            );

            return true;
        } catch (Throwable $e) {
            // The class, never the message — the rule addressChanged() states.
            Log::warning('Password-change notice could not be queued', [
                'user' => (int) $before->getKey(),
                'error' => $e::class,
            ]);

            return false;
        }
    }

    /**
     * Whether these two addresses are different accounts' worth of different.
     *
     * ⚠️ ONE RULE, THREE READERS. This class asks it to decide whether to
     * write to anybody; both controllers ask it to decide whether to START A
     * CHANGE AT ALL — whether to mint an `EmailConfirmations::CHANGE` row and
     * mail the NEW address, not whether `email_verified_at` survives, which
     * this request no longer touches either way (plan §3.5). Three spellings
     * of `strcasecmp` would be three chances for the notice and the decision
     * to start a change to disagree about whether anything happened — and the
     * failure that hides is a notice reporting a move the account was never
     * actually asked to make, or a change minted silently by a reader that
     * told nobody.
     *
     * ⚠️ CASE-INSENSITIVE, BECAUSE A MAILBOX IS. `Me@x` becoming `me@x` is not
     * news, and it is not grounds for unverifying anybody either.
     *
     * @param string|null $from
     * @param string|null $to
     * @return bool
     */
    public static function isMove(?string $from, ?string $to): bool
    {
        return strcasecmp(trim((string) $from), trim((string) $to)) !== 0;
    }

    /**
     * The zone this person's clock was in when they made the change.
     *
     * ⚠️ FROM THE SNAPSHOT FIRST, BECAUSE `timezone` IS ON THE SAME FORM AS THE
     * ADDRESS. Asking for it afterwards would let one POST move the address and
     * the clock together, so the hour in the warning would be the hour whoever
     * sent that POST chose.
     *
     * ⚠️ AND {@see HostClock} WHEN THE ROW SAID NOTHING, never
     * `config('app.timezone')` — AGENTS.md's rule, and this is the case it is
     * written for. A person who had no zone at all has no pre-write answer to
     * preserve, so the contract's own fallback (`users.timezone`, then
     * `piju.timezone`) is the honest one.
     *
     * @param int $userId
     * @param string|null $before `users.timezone` as it was. Unvalidated: it is
     *        a column a person can set and a bad one must not throw from here.
     * @return string A zone name, always resolvable.
     */
    private function zoneFor(int $userId, ?string $before): string
    {
        $wanted = trim((string) $before);

        if ($wanted !== '') {
            try {
                return (new DateTimeZone($wanted))->getName();
            } catch (Throwable) {
                // A zone that has stopped existing between the write and now.
                // Fall through rather than fail a security notice over it.
            }
        }

        return app(HostClock::class)->timezoneFor($userId)->getName();
    }
}
