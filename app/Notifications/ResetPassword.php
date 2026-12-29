<?php

namespace App\Notifications;

use Illuminate\Auth\Notifications\ResetPassword as Base;
use Illuminate\Notifications\Messages\MailMessage;

/**
 * The one email this application sends to somebody who is not signed in.
 *
 * ⚠️ THE LINK POINTS AT THE SIGN-IN HOST, NOT AT `APP_URL`. Laravel builds the
 * default from the application URL, which under the two-host split is
 * web.piju.app — the page the link opens takes a password, and every page that
 * takes a password is served from the other name. RouteByHost would redirect it
 * back with the token intact, so the wrong host is not a broken link; it is a
 * password form whose address bar says the wrong thing for one hop, which is
 * exactly the habit phishing relies on.
 *
 * ⚠️ AND IT SAYS HOW LONG THE LINK LASTS. A reset link that has silently
 * expired and a reset link that was never valid produce the same page, so the
 * only place somebody can learn the difference is here.
 *
 * @package App\Notifications
 */
class ResetPassword extends Base
{
    /**
     * @param string $token
     * @param bool $bySupport Whether somebody with `/system` asked for this
     *        link on the reader's behalf, rather than the reader themselves.
     *        See {@see toMail()}; the public form leaves it false.
     */
    public function __construct($token, public readonly bool $bySupport = false)
    {
        parent::__construct($token);
    }

    /**
     * How many minutes a link from this class lasts.
     *
     * ⚠️ PUBLIC, BECAUSE A SECOND SCREEN QUOTES THE NUMBER. `/system/users/{user}`
     * offers a superadmin the same letter and says in its dialog and its audit
     * entry how long the link will last, and it read this expression off config
     * a second time to do it — one formula in two files, and the pair only
     * agree while somebody keeps them agreeing. The class that owns the letter
     * owns the window.
     *
     * ⚠️ AND IT IS THE GUARD'S OWN NAME, NEVER `users`. `auth.defaults.passwords`
     * names the broker; hard-coding the one it happens to name today would
     * quote an expiry the token no longer honours the day a second broker is
     * added.
     *
     * @return int
     */
    public static function linkMinutes(): int
    {
        return (int) config('auth.passwords.' . config('auth.defaults.passwords') . '.expire', 60);
    }

    /**
     * @param mixed $notifiable
     * @return MailMessage
     */
    public function toMail($notifiable): MailMessage
    {
        return (new MailMessage())
            ->subject(__('passwords.mail_subject', ['app' => config('app.name')]))
            ->greeting(__('passwords.mail_greeting'))
            // ⚠️ WHO ASKED, WHEN IT WAS NOT THEM. A link the reader requested
            // themselves is explained by the fact that they just asked for it;
            // one a superadmin sent from `/system/users/{user}` arrives
            // unannounced, and the reader's first question is who did this.
            ->line($this->bySupport
                ? __('passwords.mail_intro_support', ['app' => config('app.name')])
                : __('passwords.mail_intro'))
            ->action(__('passwords.mail_action'), $this->resetUrl($notifiable))
            ->line(__('passwords.mail_expires', ['minutes' => self::linkMinutes()]))
            // ⚠️ NOT "IF THIS WASN'T YOU, CONTACT SUPPORT". Nothing has happened
            // to their account and nothing will unless the link is opened; the
            // honest instruction is to ignore it.
            //
            // ⚠️ AND THE OTHER WAY ROUND WHEN STAFF SENT IT. "If you did not
            // ask for this, ignore it" is the wrong instruction for a letter
            // the reader did not ask for and somebody with `/system` did:
            // ignoring it is exactly what a person being socially engineered
            // would do. That one says to tell us if no support ticket of theirs
            // explains it.
            ->line($this->bySupport ? __('passwords.mail_ignore_support') : __('passwords.mail_ignore'))
            // ⚠️ THE BUILDER STAYS; ONLY THE RENDERER CHANGES. `->view()` sends
            // everything above to `app.emails.auth-notice` — the same envelope
            // the task mails use — instead of Laravel's markdown theme, which
            // is a different card, a different button and its own copyright
            // line. `actionUrl` is still set by `->action()` above, which is
            // what this class's own test reads to pin the link to the sign-in
            // host.
            ->view('app.emails.auth-notice');
    }

    /**
     * @param mixed $notifiable
     * @return string
     */
    protected function resetUrl($notifiable): string
    {
        $path = '/reset-password/' . $this->token . '?email=' . urlencode($notifiable->getEmailForPasswordReset());

        $host = (string) config('piju.hosts.auth', '');

        // ⚠️ CONFIG OR NOTHING. With no sign-in host configured — a local
        // checkout, CI, a preview — there is one host and `url()` is right.
        // There is deliberately no way to pass a host in.
        return $host === ''
            ? url($path)
            : 'https://' . $host . $path;
    }
}
