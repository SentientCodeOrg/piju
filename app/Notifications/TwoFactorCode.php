<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * The sign-in code, mailed.
 *
 * ⚠️ NO LINK, AND THAT IS THE WHOLE DESIGN. A one-click "sign in" button in
 * this mail would turn the second factor into a single click for anybody
 * reading the mailbox — including a forwarding rule nobody remembers setting.
 * The code has to be carried to the browser that asked for it, which is what
 * makes it a second factor at all.
 *
 * ⚠️ AND NOTHING IDENTIFYING BESIDES. No name, no workspace, no device: a
 * mailbox is a place where a stranger sometimes reads, and a code plus a
 * sentence is all the recipient needs.
 *
 * @package App\Notifications
 */
class TwoFactorCode extends Notification
{
    use Queueable;

    /**
     * @param string $code
     * @param int $minutes
     */
    public function __construct(
        private readonly string $code,
        private readonly int $minutes,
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
        return (new MailMessage())
            ->subject(__('security.mail_subject'))
            ->greeting(__('security.mail_greeting'))
            ->line(__('security.mail_intro'))
            ->line(__('security.mail_expires', ['minutes' => $this->minutes]))
            // ⚠️ "SOMEBODY HAS YOUR PASSWORD", not "ignore this". Unlike a
            // reset link, a code only exists because a password was accepted —
            // so an unexpected one is a fact worth acting on rather than noise
            // to discard.
            ->line(__('security.mail_unexpected'))
            // ⚠️ THE CODE IS DATA, NOT A LINE, and it used to be `'**' . $code
            // . '**'`. That was markdown, which only ever rendered because
            // Laravel's markdown theme was rendering it; on the product's own
            // envelope it would have arrived with its asterisks. Passed as
            // data, `app.emails.auth-notice` sets it as a code — monospaced,
            // spaced out, and readable aloud, which is what somebody typing it
            // into another window actually needs.
            ->view('app.emails.auth-notice', ['code' => $this->code]);
    }
}
