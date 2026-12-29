<?php

namespace App\Services\Auth;

use App\Models\AppleGrant;
use App\Models\CalendarFeed;
use App\Models\Identity;
use App\Models\KnownDevice;
use App\Models\MailToken;
use App\Models\Passkey;
use App\Models\PublishedNote;
use App\Models\PublishedSpace;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\Social\AppleProvider;
use App\Services\Google\GoogleCalendarConnection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * An unconfirmed account handed to the first person who proves its address.
 *
 * ⚠️ REGISTERING ASKS FOR NO PROOF, so anybody can make an account at somebody
 * else's address, use it through the grace period and fit it with every way
 * back in. Two doors then hand it to the mailbox's owner — the first Google or
 * Apple sign-in ({@see \App\Services\Auth\Social\SocialSignIn}) and a password
 * reset ({@see \App\Http\Controllers\Auth\PasswordResetController}) — and
 * both call this first, so the account they get is one its maker no longer
 * opens.
 *
 * @package App\Services\Auth
 */
final class AccountReclaim
{
    public function __construct(
        private TwoFactorService $twoFactor,
        private DeviceTokens $deviceTokens,
        private GoogleCalendarConnection $google,
        private AppleProvider $apple,
        private EmailConfirmations $confirmations,
    ) {
    }

    /**
     * Take back from an unconfirmed account every way in, and every standing
     * secret, that whoever made it may hold.
     *
     * ⚠️ EVERY CREDENTIAL AND EVERY BEARER ADDRESS, NOT ONLY THE PASSWORD.
     * A sign-in is a password, a remembered session, a passkey, a linked
     * identity or a paired device; a calendar feed, a published board or note
     * and the email-to-task address each read or write the account for
     * whoever holds the link; a Google Calendar attached here would mirror
     * the owner's day into somebody else's calendar. A second factor left on
     * would make the owner answer its maker's authenticator. A pending
     * address change could move the account away.
     *
     * ponytail: memberships and content stay — the account's workspaces and
     * what was written in them are the account's, and for the commonest case
     * (somebody who registered, never clicked the mail, then pressed "Continue
     * with Google") they are the owner's own. Undo them only if unconfirmed
     * accounts are ever seen joining workspaces they should not.
     *
     * @param User $user
     * @return void
     */
    public function reclaim(User $user): void
    {
        $id = (int) $user->id;

        $grants = DB::transaction(function () use ($user, $id) {
            $user->forceFill(['password_hash' => null, 'remember_token' => Str::random(60)])->save();
            DB::table('sessions')->where('user_id', $id)->delete();
            KnownDevice::where('user_id', $id)->delete();
            Passkey::where('user_id', $id)->delete();
            $this->twoFactor->disableEverything($id);
            $this->deviceTokens->revokeAll($user);
            $this->confirmations->cancel($user, EmailConfirmations::CHANGE);

            // Identities and the Apple grants kept only so they could be revoked.
            Identity::where('user_id', $id)->delete();
            $grants = AppleGrant::where('user_id', $id)->get();
            AppleGrant::where('user_id', $id)->delete();

            CalendarFeed::where('user_id', $id)->delete();
            PublishedSpace::where('user_id', $id)->delete();
            PublishedNote::where('user_id', $id)->delete();
            MailToken::where('user_id', $id)->delete();
            foreach ($this->google->allForAdmin($id) as $account) {
                $this->google->detach($id, (int) $account->id);
            }

            return $grants;
        });

        // After the commit: it calls Apple, and never throws.
        $this->apple->revoke($grants);
    }
}
