<?php

namespace App\Notifications;

use App\Services\Auth\EmailConfirmations;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * "Confirm this address" — the second mail this product sends to somebody who
 * may not be signed in.
 *
 * ⚠️ THE LINK POINTS AT THE SIGN-IN HOST, for the reason
 * {@see ResetPassword}'s docblock gives at length: the page it opens is served
 * from the other name, and a link that lands on the application host would be
 * bounced there by `RouteByHost` — an address bar that says the wrong thing
 * for one hop is exactly the habit phishing relies on. {@see EmailConfirmations::url()}
 * is where that URL is actually built — this notification asks for it rather
 * than composing `Hosts::signIn('/verify-email/' . $token)` a second time,
 * which is what it used to do: two call sites agreeing by luck about one
 * path. `ResetPassword` predates `Hosts` and still builds its own by hand.
 *
 * ⚠️ AND IT SAYS HOW LONG THE LINK LASTS, the same way. An expired link and a
 * link that was never valid produce the same page, so the mail is the only
 * place somebody can learn which they are holding.
 *
 * ⚠️ TWO PURPOSES, TWO OPENING SENTENCES, ONE ACTION. A signup is "finish
 * setting up"; a change is "you asked to move this account to this address",
 * which is a fact the reader may want to dispute — so it names the address in
 * the body rather than assuming the reader knows why the mail arrived.
 *
 * ⚠️ THE ENVELOPE IS THE PRODUCT'S OWN, NOT LARAVEL'S MARKDOWN THEME —
 * `app.emails.auth-notice`, like the reset and the sign-in code. See that
 * template's docblock for why there is no `resources/views/vendor/mail`.
 *
 * @package App\Notifications
 */
class ConfirmEmail extends Notification
{
    public function __construct(
        private readonly string $token,
        private readonly string $address,
        private readonly string $purpose,
        private readonly int $hours
    ) {
    }

    /**
     * @param mixed $notifiable
     * @return string[]
     */
    public function via($notifiable): array
    {
        return ['mail'];
    }

    /**
     * @param mixed $notifiable
     * @return MailMessage
     */
    public function toMail($notifiable): MailMessage
    {
        $change = $this->purpose === EmailConfirmations::CHANGE;

        return (new MailMessage())
            ->subject(__($change ? 'auth.confirm_change_mail_subject' : 'auth.confirm_mail_subject', [
                'app' => config('app.name'),
            ]))
            ->greeting(__('auth.confirm_mail_greeting'))
            ->line(__(
                $change ? 'auth.confirm_change_mail_intro' : 'auth.confirm_mail_intro',
                ['email' => $this->address]
            ))
            ->action(__('auth.confirm_mail_action'), app(EmailConfirmations::class)->url($this->token))
            ->line(__('auth.confirm_mail_expires', ['hours' => $this->hours]))
            // ⚠️ NOT "CONTACT SUPPORT". For a signup nothing has happened to
            // anybody — somebody typed an address into a form — and the honest
            // instruction is to ignore it. For a CHANGE something has: an
            // account asked to move onto this address, and the person reading
            // it may be the one who should know that.
            ->line(__($change ? 'auth.confirm_change_mail_ignore' : 'auth.confirm_mail_ignore'))
            ->view('app.emails.auth-notice');
    }
}
