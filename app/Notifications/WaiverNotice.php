<?php

namespace App\Notifications;

use App\Support\Hosts;
use App\Support\Tenancy\Waivers;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * The five letters about a not-for-profit waiver, to every admin of the
 * workspace: received, granted, refused, expiring soon, expired.
 *
 * ⚠️ ONE CLASS, FIVE KINDS, because they share everything but three
 * sentences: the same recipients, the same envelope, the same link to the
 * plan tab. Five classes would be five places to keep the recipients rule.
 *
 * ⚠️ ON THE PRODUCT'S OWN ENVELOPE (`app.emails.auth-notice`), like every
 * other mail here — not Laravel's markdown theme, which ships a different
 * card and its own footer. A line is text, not markdown.
 *
 * ⚠️ IN THE RECIPIENT'S LANGUAGE: the service calls `->locale()` per admin,
 * so the strings resolve when the mail is BUILT, in that locale.
 */
class WaiverNotice extends Notification
{
    use Queueable;

    public const RECEIVED = 'received';
    public const GRANTED = Waivers::GRANTED;
    public const REFUSED = Waivers::REFUSED;
    public const EXPIRING = 'expiring';
    public const EXPIRED = Waivers::EXPIRED;

    public function __construct(
        public readonly string $kind,
        private readonly string $workspace,
        private readonly ?CarbonInterface $until = null,
        private readonly ?string $note = null,
    ) {
    }

    /**
     * @return array<int, string>
     */
    public function via($notifiable): array
    {
        return ['mail'];
    }

    public function toMail($notifiable): MailMessage
    {
        $until = $this->until?->locale(app()->getLocale())->isoFormat('LL');

        $mail = (new MailMessage())
            ->subject(__('app.waiver_mail_subject_' . $this->kind, ['workspace' => $this->workspace]))
            ->greeting(__('app.waiver_mail_greeting'))
            ->line(__('app.waiver_mail_' . $this->kind, [
                'workspace' => $this->workspace,
                'until' => $until ?? '',
                'plan' => __(\App\Support\Tenancy\Plans::label(Waivers::PLAN)),
            ]));

        if ($this->note !== null && $this->note !== '') {
            $mail->line(__('app.waiver_mail_note', ['note' => $this->note]));
        }

        if ($this->kind === self::EXPIRING || $this->kind === self::EXPIRED || $this->kind === self::REFUSED) {
            $mail->line(__('app.waiver_mail_renew'));
        }

        return $mail
            ->action(__('app.waiver_mail_action'), Hosts::application('/workspace'))
            ->view('app.emails.auth-notice');
    }
}
