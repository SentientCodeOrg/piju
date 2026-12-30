<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Somebody reported a comment or a note, to the admins of its workspace.
 *
 * ⚠️ ON THE PRODUCT'S OWN ENVELOPE (`app.emails.auth-notice`), like every other
 * mail here, and IN THE RECIPIENT'S LANGUAGE: {@see \App\Support\Tenancy\WorkspaceAdmins::write()}
 * calls `->locale()`.
 */
class ContentReported extends Notification
{
    use Queueable;

    /**
     * @param string $kind comment|note
     */
    public function __construct(
        private readonly string $kind,
        private readonly string $workspace,
        private readonly string $reporter,
        private readonly ?string $author,
        private readonly string $text,
        private readonly string $url,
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
        $mail = (new MailMessage())
            ->subject(__('app.report_mail_subject', ['workspace' => $this->workspace]))
            ->greeting(__('app.waiver_mail_greeting'))
            ->line(__('app.report_mail_' . $this->kind, [
                'reporter' => $this->reporter,
                'author' => $this->author ?? __('app.js.comment_unknown_author'),
                'workspace' => $this->workspace,
            ]))
            ->line(__('app.report_mail_next'))
            // ⚠️ THE REPORTED TEXT COMES LAST, UNDER ITS OWN LABEL, so words
            // somebody else wrote are never read as the product's.
            ->line(__('app.report_mail_says'));

        // One line each: the envelope draws a line as text, so a break inside one is lost.
        // ⚠️ `u`: without it `\R` matches the byte 0x85 inside a character ("全", "Å") and cuts it in two.
        foreach (preg_split('/\R+/u', $this->text, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $line) {
            $mail->line($line);
        }

        return $mail
            ->action(__('app.report_mail_action', ['app' => config('app.name')]), $this->url)
            ->view('app.emails.auth-notice');
    }
}
