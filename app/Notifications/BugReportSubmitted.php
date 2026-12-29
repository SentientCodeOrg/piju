<?php

namespace App\Notifications;

use App\Models\BugReport;
use App\Support\Hosts;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * A new bug report or feature suggestion landed — every superadmin gets the
 * letter.
 *
 * ⚠️ ON THE PRODUCT'S OWN ENVELOPE (`app.emails.auth-notice`), like every
 * other mail here — not Laravel's markdown theme. A line is text, not markdown.
 *
 * ⚠️ IN THE RECIPIENT'S LANGUAGE: the service calls `->locale()` per
 * superadmin, so the strings resolve when the mail is BUILT, in that locale.
 */
class BugReportSubmitted extends Notification
{
    use Queueable;

    public function __construct(public readonly BugReport $report)
    {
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
        $feature = $this->report->kind === BugReport::KIND_FEATURE;

        return (new MailMessage())
            ->subject(__($feature ? 'bugreport.mail_subject_feature' : 'bugreport.mail_subject', ['title' => $this->report->title]))
            ->greeting(__('bugreport.mail_greeting'))
            ->line($feature
                ? __('bugreport.mail_line_feature', [
                    'title' => $this->report->title,
                    'reporter' => $this->report->reporter_email,
                ])
                : __('bugreport.mail_line', [
                    'title' => $this->report->title,
                    'severity' => __('bugreport.severity_' . $this->report->severity),
                    'reporter' => $this->report->reporter_email,
                ]))
            ->action(__('bugreport.mail_action'), Hosts::application('/system/bugs/' . $this->report->id))
            ->view('app.emails.auth-notice');
    }
}
