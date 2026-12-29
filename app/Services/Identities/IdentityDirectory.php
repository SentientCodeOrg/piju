<?php

namespace App\Services\Identities;

use App\Models\Identity;
use App\Models\User;
use App\Services\Ordering\TextFold;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The `identities` table, and the four rules every door into this application
 * has to obey.
 *
 * The rules:
 *
 *  1. **The identity is `(provider, subject)`.** Never the email. Both
 *     providers let somebody change the address on their account, and Apple
 *     hands out a fresh relay address per application — so recognising people
 *     by address would hand one account to whoever holds that address next.
 *  2. **A deactivated person stays out.** `is_active` is asserted where a
 *     password is checked, and neither of these doors ever sees a password. A
 *     suspension is this application's, and every way in honours it.
 *  3. **An identity that belongs to somebody else is REFUSED, never moved.**
 *     Moving one is the account takeover the whole design exists to prevent,
 *     and it would read as an ordinary link in every log.
 *  4. **An address is matched case insensitively or not at all.**
 *     `Ada@example.test` and `ada@example.test` are one mailbox and a unique
 *     index on a varchar is not, so both lookups here fold the case.
 *
 * ⚠️ THE ONE PLACE THIS PRODUCT MATCHES A PERSON BY ADDRESS is a first arrival
 * from Google or Apple. They VERIFY the address they send, and whoever holds
 * that mailbox can already take the account through a password reset — so a
 * verified match attaches ({@see personAt()}) rather than refusing, which is
 * what stops "Continue with Google" being a dead end for everybody who
 * registered with a password first.
 *
 * ⚠️ WHAT IS DELIBERATELY NOT HERE: which workspace an arrival lands in. See
 * {@see \App\Services\Auth\Social\SocialSignIn}.
 *
 * @package App\Services\Identities
 */
final class IdentityDirectory
{
    /**
     * The identity a provider's subject names, if this application knows it.
     *
     * @param string $provider
     * @param string $subject
     * @return Identity|null
     */
    public function find(string $provider, string $subject): ?Identity
    {
        return Identity::where('provider', $provider)->where('subject', $subject)->first();
    }

    /**
     * The person an identity belongs to, refusing anything that is not a live
     * account.
     *
     * @param Identity $identity
     * @return User
     * @throws IdentityRefused
     */
    public function personFor(Identity $identity): User
    {
        $user = User::find($identity->user_id);

        if (!$user instanceof User) {
            throw new IdentityRefused('identity points at a user that no longer exists');
        }

        if (!$user->is_active) {
            throw new IdentityRefused("user {$user->id} is deactivated");
        }

        return $user;
    }

    /**
     * Record that this identity was used, and whatever the provider said this
     * time about the address and the name.
     *
     * ⚠️ NULL KEEPS WHAT IS THERE. Apple sends a name with the FIRST
     * authorisation and never again, so an arrival with none must not blank the
     * one already stored.
     *
     * @param Identity $identity
     * @param string|null $email
     * @param string|null $name
     * @return Identity
     */
    public function touch(Identity $identity, ?string $email = null, ?string $name = null): Identity
    {
        $identity->forceFill([
            'email' => $email ?? $identity->email,
            'display_name' => $name ?? $identity->display_name,
            'last_seen_at' => Carbon::now(),
        ])->save();

        return $identity;
    }

    /**
     * Attach an identity to somebody who has already proved who they are here.
     *
     * @param User $user
     * @param string $provider
     * @param string $subject
     * @param string|null $email
     * @param string|null $name
     * @return Identity
     * @throws IdentityRefused When it belongs to another account.
     */
    public function attachTo(
        User $user,
        string $provider,
        string $subject,
        ?string $email = null,
        ?string $name = null,
    ): Identity {
        $existing = $this->find($provider, $subject);

        if ($existing !== null) {
            if ((int) $existing->user_id !== (int) $user->id) {
                throw new IdentityRefused('that identity already belongs to another account');
            }

            return $this->touch($existing, $email, $name);
        }

        return Identity::create([
            'user_id' => $user->id,
            'provider' => $provider,
            'subject' => $subject,
            'email' => $email,
            'display_name' => $name,
            'last_seen_at' => Carbon::now(),
        ]);
    }

    /**
     * Refuse to make a second account at an address somebody already holds.
     *
     * ⚠️ COMPARED CASE INSENSITIVELY, WHICH THE UNIQUE INDEX IS NOT. `users.email`
     * is a plain varchar, and registration stores whatever was typed — so
     * `Ada@example.test` and `ada@example.test` are two rows the database is
     * perfectly happy with and one mailbox in real life. Comparing exactly let
     * a provider's lowercased address walk straight past the account it should
     * have collided with, and the person ended up with two accounts nobody
     * could tell apart.
     *
     * ⚠️ AND IT IS A REFUSAL RATHER THAN A MERGE. Merging on a matching address
     * means whoever holds that address at the provider holds the account here.
     * The way out is one sentence: sign in the way you already can, then link.
     *
     * ⚠️ AND "CASE INSENSITIVELY" HAS TO MEAN ONE CASE TABLE, NOT TWO.
     * `mb_strtolower()` and PostgreSQL's `lower()` disagree about U+0130 `İ`,
     * the dotted capital I of Turkish and Azerbaijani — mbstring answers
     * `i` + U+0307, `lower()` answers a plain `i` — and Laravel's `email` rule
     * accepts such an address, so registration really does store one. A needle
     * folded the PHP way could never equal `lower(email)` for that row, which
     * put this guard back in exactly the state the note above says it was
     * written to leave: `İnci@example.test` and `İNCİ@example.test` are two
     * rows the plain unique index is perfectly happy with and one mailbox in
     * real life, and this check was the only thing standing between them.
     * {@see TextFold} is the fold that agrees with `lower()`.
     *
     * @param string|null $email
     * @return void
     * @throws IdentityRefused
     */
    public function assertAddressIsFree(?string $email): void
    {
        if ($email === null || trim($email) === '') {
            return;
        }

        $taken = User::whereRaw(TextFold::sql('email') . ' = ?', [TextFold::fold(trim($email))])->exists();

        if ($taken) {
            throw new IdentityRefused("email {$email} already belongs to another account; link instead");
        }
    }

    /**
     * The live account at an address, for a door allowed to match on one.
     *
     * ⚠️ ONLY EVER CALLED WITH AN ADDRESS THE PROVIDER VERIFIED. The caller
     * checks that first — {@see \App\Services\Auth\Social\SocialSignIn} —
     * and it is the whole basis for attaching rather than refusing. An
     * unverified address is a claim, and acting on a claim here would be the
     * takeover `assertAddressIsFree()` exists to prevent.
     *
     * ⚠️ AND A DEACTIVATED ACCOUNT IS NOT A MATCH. Attaching to one would sign
     * somebody into an account this application has suspended, through a door
     * that never sees a password.
     *
     * ⚠️ AND THE FOLD IS {@see TextFold}, WHICH IS WHAT MAKES "THE ACCOUNT AT
     * THIS ADDRESS" ANSWERABLE AT ALL. This is the ATTACH side of the rule
     * {@see assertAddressIsFree()} refuses on, so a miss here does not fail
     * closed — it fails by not finding the account that exists, and
     * {@see \App\Services\Auth\Social\SocialSignIn} then makes a SECOND one
     * for somebody who already had one. A needle folded with `mb_strtolower()`
     * against a `lower(email)` column missed every address carrying U+0130,
     * and the two halves of one comparison have to be one function.
     *
     * @param string $email
     * @return User|null
     */
    public function personAt(string $email): ?User
    {
        $email = TextFold::fold(trim($email));

        if ($email === '') {
            return null;
        }

        $user = User::whereRaw(TextFold::sql('email') . ' = ?', [$email])->first();

        if (!$user instanceof User) {
            return null;
        }

        if (!$user->is_active) {
            throw new IdentityRefused("user {$user->id} is deactivated");
        }

        return $user;
    }

    /**
     * The row an insert on the provisioning connection needs, so a caller
     * creating an account inside that transaction writes the same columns this
     * class would.
     *
     * ⚠️ NOT ELOQUENT, AND IT CANNOT BE. Creating an account rides
     * `pgsql_provisioning` — the tenant it needs does not exist yet — and the
     * identity has to be in the SAME transaction, or there is a third state
     * where the account and its workspace exist and the only way into them
     * does not.
     *
     * @param string $connection
     * @param int $userId
     * @param string $provider
     * @param string $subject
     * @param string|null $email
     * @param string|null $name
     * @return void
     */
    public function insertOn(
        string $connection,
        int $userId,
        string $provider,
        string $subject,
        ?string $email = null,
        ?string $name = null,
    ): void {
        DB::connection($connection)->table('identities')->insert([
            'user_id' => $userId,
            'provider' => $provider,
            'subject' => $subject,
            'email' => $email,
            'display_name' => $name,
            'last_seen_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
