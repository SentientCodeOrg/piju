<?php

/**
 * Everything the "Confirm your email address" DIALOG draws, built once and
 * handed to both hosts — the blob `app/partials/confirm-email-banner.blade.php`
 * writes into the document for the Blade island, and the `dialog` key
 * {@see \App\Services\Chrome::confirmEmailBanner()} puts on the Inertia
 * `chrome` prop.
 *
 * ⚠️ ONE BUILDER, TWO HOSTS — the rule `App\Services\SettingsDialog` already
 * states for the settings dialog: "Neither host is allowed a second copy of
 * that filtering." The banner itself is written twice because it is markup;
 * this is data, and data written twice is two answers to one question.
 *
 * ⚠️ IT BORROWS ITS SENTENCES RATHER THAN MINTING THEM. The title is the
 * banner's own `confirm_banner_title`, the explanation is the `/verify-email`
 * screen's own `verify_sent_to` (or the address tab's `profile.email_pending`
 * while a change is in flight), the resend button is that screen's
 * `verify_resend` and the field's label is the tab's `profile.email`. One
 * errand said one way wherever the reader meets it; only the four
 * `confirm_dialog_*` keys are this surface's own.
 *
 * ⚠️ AND EVERY STRING IS BUILT HERE, WITH `__()`, NEVER READ FROM THE `js`
 * GROUP. AGENTS.md's rule for a screen whose sentences cannot change before
 * the server speaks again: this dialog's four labels are fixed for the life
 * of the document, and the sentences that DO change — sent, moved, refused —
 * come back from the two writes as `message`, built by the controller with
 * `__()` in the same breath. `failed` is the one exception the rule allows
 * for: a sentence said when the server never spoke at all, handed down here
 * so the browser still has no dictionary of its own to keep in step.
 *
 * @package App\Services\Auth
 */

namespace App\Services\Auth;

use App\Models\User;
use Illuminate\Support\Facades\Auth;

final class ConfirmEmailDialog
{
    public function __construct(private readonly EmailConfirmations $confirmations)
    {
    }

    /**
     * ⚠️ `null` FOR EXACTLY THE ACCOUNTS THE BANNER IS ALSO NULL FOR, and the
     * two conditions are the same call — `proven()`, never `past()`. A reader
     * inside the grace period sees the banner and must be able to open this;
     * a reader past it never reaches an application page at all
     * ({@see \App\Http\Middleware\RequireConfirmedEmail}), so the dialog it
     * would have drawn is unreachable rather than refused.
     *
     * @return array<string, mixed>|null
     */
    public function props(): ?array
    {
        $user = Auth::user();

        if (!$user instanceof User || $this->confirmations->proven($user)) {
            return null;
        }

        // ⚠️ THE ADDRESS THE DIALOG NAMES IS THE ONE THE LINK WENT TO, WHICH
        // IS NOT ALWAYS `users.email`. A change asked for from here (or from
        // the address tab) leaves the account's own address exactly where it
        // was and mails the NEW one — so while that row is in flight, the
        // mailbox the reader should be watching is the pending address, and
        // saying the old one would send them to the wrong inbox.
        $pending = $this->confirmations->pending($user, EmailConfirmations::CHANGE);
        $shown = $pending === null ? (string) $user->email : (string) $pending->email;

        return [
            'title' => __('auth.confirm_banner_title'),
            'body' => $pending === null
                ? __('auth.verify_sent_to', ['email' => $shown])
                : __('profile.email_pending', ['email' => $shown]),
            'email' => $shown,

            'resendLabel' => __('auth.verify_resend'),
            'resendAction' => url('/account/confirm-email/resend'),

            'changeLead' => __('auth.confirm_dialog_change_lead'),
            'emailLabel' => __('profile.email'),
            'sendLabel' => __('auth.confirm_dialog_send'),
            'sendAction' => url('/account/confirm-email/address'),

            'closeLabel' => __('app.close'),
            'failed' => __('auth.confirm_dialog_failed'),
        ];
    }
}
