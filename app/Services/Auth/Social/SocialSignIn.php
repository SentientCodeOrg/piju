<?php

namespace App\Services\Auth\Social;

use App\Models\Identity;
use App\Models\User;
use App\Services\Auth\AccountReclaim;
use App\Services\Auth\EmailConfirmations;
use App\Services\Identities\IdentityDirectory;
use App\Services\Ordering\TextFold;
use App\Services\TenantProvisioner;
use App\Support\Locales;
use Illuminate\Support\Facades\DB;

/**
 * Turns verified claims from Google or Apple into a person who is signed in.
 *
 * ⚠️ THE IDENTITY IS `(provider, subject)`, AND IT STAYS THAT WAY. Both
 * providers let somebody change the address on their account, and Apple hands
 * out a fresh relay address per application — so recognising a RETURNING person
 * by address would hand one account to whoever held that address next, and
 * would fail to recognise the same person after they changed it. Every arrival
 * with an identity on file is found by its subject and nothing else.
 *
 * ⚠️ THE ADDRESS IS READ ONCE, ON A FIRST ARRIVAL, AND THAT IS THE ONE PLACE
 * THIS PRODUCT MATCHES A PERSON BY ONE. Somebody who registered with a password
 * and then presses "Continue with Google" is the commonest case there is, and
 * refusing them is a dead end they cannot get out of without being told where
 * to go. So a VERIFIED address that already belongs to a live account attaches
 * the identity to it and signs them in — the same thing they would get by
 * signing in and linking by hand, minus the instructions.
 *
 * ⚠️ WHICH IS SAFE FOR ONE REASON AND YOU HAVE TO KEEP IT TRUE: the provider
 * verified the address, and whoever holds that mailbox can already take the
 * account through a password reset. An UNVERIFIED address is refused before it
 * gets here.
 *
 * ⚠️ AND A SECOND FACTOR STILL APPLIES. Attaching decides WHO this is; it does
 * not decide that they are in. `SocialController` asks the challenge next, so a
 * factor turned on here is still asked for.
 *
 * ⚠️ AND AN ARRIVAL LANDS IN A PERSONAL WORKSPACE, which is where this
 * differs from that class. A Sentient OS instance signs people into the ONE
 * workspace it owns, because the instance IS a workplace. Google and Apple
 * say who somebody is and nothing about where they work, so a first arrival is
 * a registration: one account, one personal workspace, exactly what
 * {@see \App\Http\Controllers\Auth\RegisterController} makes. Joining a company
 * stays an invitation.
 *
 * @package App\Services\Auth\Social
 */
final class SocialSignIn
{
    /**
     * @param TenantProvisioner $tenants
     * @param IdentityDirectory $identities
     */
    /** Whether the last arrival attached to an account that was already here. */
    private bool $linked = false;

    /** Whether that account was unconfirmed, and so lost every way in somebody else may have set up. */
    private bool $reclaimed = false;

    public function __construct(
        private TenantProvisioner $tenants,
        private IdentityDirectory $identities,
        private EmailConfirmations $confirmations,
        private AccountReclaim $reclaim,
    ) {
    }

    /**
     * Find, or create, the person these claims name.
     *
     * @param string $provider
     * @param array<string, mixed> $claims
     * @param string|null $name Apple's one-shot display name, when it came.
     * @return User
     * @throws \App\Services\Identities\IdentityRefused
     */
    public function resolve(string $provider, array $claims, ?string $name = null): User
    {
        // ⚠️ THE LOOKUP, THE DEACTIVATION CHECK AND THE TOUCH ARE THE
        // DIRECTORY'S — the same three the instance handoff obeys, written
        // once. `is_active` matters most here: this path never sees a password,
        // so a person suspended in this application would otherwise be let
        // straight back in by a Google account nobody suspended.
        $identity = $this->identities->find($provider, (string) $claims['sub']);

        if ($identity === null) {
            return $this->firstArrival($provider, $claims, $name);
        }

        $user = $this->identities->personFor($identity);

        $this->identities->touch($identity, $this->email($claims), $name);

        return $user;
    }

    /**
     * Attach one of these identities to somebody already signed in.
     *
     * ⚠️ PROVING BOTH HALVES IS THE WHOLE POINT: a live session here, and a
     * fresh consent at Google or Apple. Nothing infers a link from a matching
     * address, and an identity that already belongs to somebody else is
     * REFUSED rather than moved — moving it is the account takeover this design
     * exists to prevent, and it would read as an ordinary link in every log.
     *
     * @param User $user
     * @param string $provider
     * @param array<string, mixed> $claims
     * @param string|null $name
     * @return Identity
     * @throws SocialRefused
     */
    public function attach(User $user, string $provider, array $claims, ?string $name = null): Identity
    {
        return $this->identities->attachTo(
            $user,
            $provider,
            (string) $claims['sub'],
            $this->email($claims),
            $name,
        );
    }

    /**
     * Somebody arriving from this provider for the first time: either they are
     * already here under a password, or they are new.
     *
     * ⚠️ THE ADDRESS DECIDES WHICH, AND ONLY BECAUSE IT WAS VERIFIED. Refused
     * before this line if it was not.
     *
     * @param string $provider
     * @param array<string, mixed> $claims
     * @param string|null $name
     * @return User
     * @throws \App\Services\Identities\IdentityRefused
     */
    private function firstArrival(string $provider, array $claims, ?string $name): User
    {
        $email = $this->email($claims);

        // ⚠️ NO VERIFIED ADDRESS, NO ACCOUNT AND NO MATCH. Everything below
        // this line trusts the address, so nothing below it may run on one the
        // provider would not stand behind.
        if ($email === null) {
            throw new SocialRefused("{$provider} gave no verified address to sign in with");
        }

        $existing = $this->identities->personAt($email);

        if ($existing !== null) {
            // ⚠️ AN UNCONFIRMED ACCOUNT IS RECLAIMED BEFORE IT IS ATTACHED TO.
            // Registering asks for no proof, so anybody can make an account at
            // somebody else's address, use it through the grace period and fit
            // it with a password, a passkey, a second factor and paired phones.
            // The first person to PROVE the address is its owner; without this,
            // they would be signed into an account its maker still opens.
            if (!$this->confirmations->proven($existing)) {
                $this->reclaim->reclaim($existing);
                $this->reclaimed = true;
            }

            // ⚠️ ATTACHED, NOT SIGNED IN AS. `attachTo()` refuses an identity
            // that belongs to somebody else — it cannot fire here, because
            // there is no identity for this subject yet, and it is what keeps
            // that true if this method is ever called from anywhere else.
            $this->identities->attachTo($existing, $provider, (string) $claims['sub'], $email, $name);

            // ⚠️ AND THE ADDRESS IS PROVEN, IF IT WAS NOT ALREADY. `$email` got
            // here past `email()`'s check below — the provider stands behind
            // it — and `personAt()` only matched because it equals `$existing`'s
            // own address. A password account that registered under this exact
            // address and never confirmed it just had it proven by a second,
            // independent party; asking them to also click a mail link would be
            // proving a fact this call already has. `markProven()` is a no-op
            // when the account confirmed it some other way first.
            $this->confirmations->markProven($existing);

            // So the screen can say what just happened rather than silently
            // growing a way into somebody's account.
            $this->linked = true;

            return $existing;
        }

        return $this->createUserFor($provider, $claims, $name, $email);
    }

    /**
     * Whether the last arrival attached itself to an account that was already
     * here, rather than making one.
     *
     * @return bool
     */
    public function linkedAnExistingAccount(): bool
    {
        return $this->linked;
    }

    /** Whether the last arrival reclaimed an unconfirmed account. {@see AccountReclaim} */
    public function reclaimedAnUnconfirmedAccount(): bool
    {
        return $this->reclaimed;
    }

    /**
     * A brand new account, and the personal workspace that makes it usable.
     *
     * ⚠️ ONE WRITE OR NEITHER, ON THE PROVISIONING CONNECTION. The rule
     * `RegisterController` learned: a `users` row that belongs to no tenant is
     * not a signup somebody can retry, it is an account that signs in perfectly
     * and finds a COMPLETELY EMPTY application — every policy reads
     * `tenant_id = ANY (app.tenant_ids)`, the list is empty, every query returns
     * nothing and no screen says why.
     *
     * ⚠️ AND THE IDENTITY RIDES THE SAME TRANSACTION, so there is no third
     * state where the account and its workspace exist and the way in does
     * not — which would be an account nobody, including its owner, can ever
     * reach.
     *
     * @param string $provider
     * @param array<string, mixed> $claims
     * @param string|null $name
     * @param string $email The verified address, already checked by firstArrival().
     * @return User
     * @throws SocialRefused
     */
    private function createUserFor(string $provider, array $claims, ?string $name, string $email): User
    {
        // ⚠️ ASKED AGAIN THOUGH `firstArrival()` HAS JUST LOOKED, and it is not
        // redundant: two sign-ins racing each other both find no account, and
        // the second would otherwise insert a duplicate at the same address
        // past a unique index that folds no case. A refusal is the right answer
        // to a race — the person presses the button again and the identity is
        // there by then.
        $this->identities->assertAddressIsFree($email);

        $display = $name ?? $this->nameFromEmail($email);

        // ⚠️ THE SAME RULE THE PASSWORD DOOR FOLLOWS, and it has to be the same
        // rule: a language somebody picked on the sign-in shell before pressing
        // "Continue with Google" is a choice, and `Accept-Language` is not.
        // Only the choice reaches the column; the detected language reaches the
        // workspace this call creates, through TenantProvisioner. See
        // App\Http\Controllers\Auth\RegisterController.
        $language = Locales::chosen();

        $userId = DB::connection('pgsql_provisioning')->transaction(
            function () use ($provider, $claims, $email, $display, $language): int {
                $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
                    'name' => $display,
                    'full_name' => $display,
                    'email' => $email,
                    'language_preference' => $language,
                    // ⚠️ NO PASSWORD, AND NOT AN EMPTY ONE EITHER.
                    // `password_hash` stays null: `User::getAuthPassword()`
                    // reads it, and a hash of the empty string is a password
                    // somebody could type. The profile offers to set one.
                    'is_active' => true,
                    // ⚠️ CONFIRMED AT CREATION, WRITTEN HERE RATHER THAN
                    // THROUGH `EmailConfirmations::markProven()`. The provider
                    // proved this address before it ever reached us — `$email`
                    // only got this far because `email()` refused an unverified
                    // one — and asking the person to prove it again by mail
                    // would be a worse signup for no fact this account does not
                    // already have. `markProven()` reads the row first, which
                    // this insert has no row to read yet: setting the column in
                    // the same write `RegisterController` learned to make is
                    // one write or neither, not two.
                    'email_verified_at' => now(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                // ⚠️ THE SAME HAND-OVER THE PASSWORD DOOR MAKES, and for the
                // same reason: this is the new workspace's default language,
                // and the provisioner will not read the ambient locale itself.
                $this->tenants->personalTenantFor($id, $display, app()->getLocale());

                $this->identities->insertOn(
                    'pgsql_provisioning',
                    $id,
                    $provider,
                    (string) $claims['sub'],
                    $email,
                    $display,
                );

                return $id;
            }
        );

        $user = User::find($userId);

        if (!$user instanceof User) {
            throw new SocialRefused('the account was created and cannot be read back');
        }

        return $user;
    }

    /**
     * The address, when the provider gave one it stands behind.
     *
     * ⚠️ `email_verified` IS A STRING SOMETIMES. Apple sends `"true"`, Google
     * sends a boolean, and `$claims['email_verified'] === true` is therefore a
     * check that silently drops every Apple address. An unverified address is
     * dropped rather than refused: the identity is the subject, so an account
     * with no address on it still works — it just has nothing to mail.
     *
     * ⚠️ FOLDED WITH {@see TextFold}, AND FOLDING IT THE OTHER WAY HERE WOULD
     * HAVE MADE EVERY GUARD DOWNSTREAM INERT. This is the value handed to
     * {@see IdentityDirectory::personAt()} and
     * {@see IdentityDirectory::assertAddressIsFree()}, both of which compare it
     * against `lower(email)` — and a fold cannot be corrected after the fact:
     * `mb_strtolower()` turns U+0130 `İ` into `i` + U+0307, and
     * `TextFold::fold()` applied to THAT answers the same combining pair, not
     * the plain `i` PostgreSQL's `lower()` produces. So an address folded the
     * PHP way here could never match the account it belongs to however
     * carefully those two methods were written, and social sign-in made a
     * SECOND account for somebody who already had one. The fold has to be
     * right at the point the string first enters the product.
     *
     * @param array<string, mixed> $claims
     * @return string|null
     */
    private function email(array $claims): ?string
    {
        $email = $claims['email'] ?? null;

        if (!is_string($email) || trim($email) === '') {
            return null;
        }

        // ⚠️ ABSENT IS UNVERIFIED, NOT VERIFIED. This defaulted to true, which
        // is the permissive direction on the claim that decides what address an
        // account is created under — a provider that omits it would have handed
        // us an address nobody proved they hold, and password reset would then
        // mail the account to whoever really owns that mailbox. Google and
        // Apple both send it on every id_token, so nothing legitimate leans on
        // the default; config/social.php invites providers that might not.
        $verified = $claims['email_verified'] ?? false;
        $verified = is_string($verified) ? $verified === 'true' : (bool) $verified;

        return $verified ? TextFold::fold(trim($email)) : null;
    }

    /**
     * Something to put on screen for somebody who gave no name.
     *
     * Apple only sends one with the FIRST authorisation, so a person who has
     * signed in before on another device arrives with none at all. There is
     * always an address by the time this is reached — an arrival without one is
     * refused above — so the local part is always something.
     *
     * @param string $email
     * @return string
     */
    private function nameFromEmail(string $email): string
    {
        $local = trim((string) strstr($email, '@', true));

        return $local === '' ? $email : $local;
    }
}
