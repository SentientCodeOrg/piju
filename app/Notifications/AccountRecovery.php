<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * The letter a superadmin's recovery act sends to the account it was done to:
 * second factor cleared, passkeys cleared, every session ended.
 *
 * ⚠️ ONE CLASS, THREE KINDS, for the reason {@see \App\Notifications\WaiverNotice}
 * states for its five: they share everything but one sentence — the same envelope, the same
 * greeting, the same closing warning — and three classes would be three
 * places to keep that shape in step.
 *
 * ⚠️ NO `superadmin-grant` / `superadmin-revoke` KIND, and that is not an
 * oversight. `App\Http\Controllers\SystemUsersController::recovery()` never
 * constructs one for either verb: flipping who may open `/system` is not a
 * fact about how somebody signs in, and it is recorded in the audit log the
 * same as everything else on that page. Mailing the person whose flag moved
 * is a product decision nobody has asked for, and this class carries no way
 * to do it by accident.
 *
 * ⚠️ ON THE PRODUCT'S OWN ENVELOPE (`app.emails.auth-notice`), like every
 * other mail here — not Laravel's markdown theme, which ships a different
 * card and its own footer.
 *
 * ⚠️ IN THE RECIPIENT'S LANGUAGE: the caller sets `->locale()` before sending
 * — see `recovery()` — so the strings resolve when the mail is BUILT, in that
 * locale, and never in the superadmin's own.
 */
class AccountRecovery extends Notification
{
    use Queueable;

    public const TWO_FACTOR = 'two-factor';
    public const PASSKEYS = 'passkeys';
    public const SESSIONS = 'sessions';

    public function __construct(
        public readonly string $kind,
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
        return (new MailMessage())
            ->subject(__('app.system_recovery_mail_subject', ['app' => config('app.name')]))
            ->greeting(__('app.system_recovery_mail_greeting'))
            ->line(__('app.system_recovery_mail_' . $this->lineKey(), ['app' => config('app.name')]))
            // ⚠️ ALWAYS, WHATEVER THE KIND. What was cleared differs; the
            // instruction if none of this was asked for does not.
            ->line(__('app.system_recovery_mail_warn'))
            ->view('app.emails.auth-notice');
    }

    /**
     * The lang key's own word for `$kind`, which is not always the same word.
     *
     * ⚠️ `two-factor` READS `2fa` HERE, deliberately: a translation key
     * cannot start with a digit followed by nothing readable either way, and
     * `app.system_user_2fa_*` is already the word every OTHER key on this
     * page uses for the same factor. Two spellings of one idea in one lang
     * file is worse than a lookup table of one entry.
     *
     * ⚠️ NO DEFAULT ARM. `$kind` is one of the three constants above, set by
     * the one caller that constructs this class — a fourth value reaching
     * here is a bug in that caller, and PHP's own `UnhandledMatchError` says
     * so louder than a swallowed default would.
     *
     * @return string
     */
    private function lineKey(): string
    {
        return match ($this->kind) {
            self::TWO_FACTOR => '2fa',
            self::PASSKEYS => 'passkeys',
            self::SESSIONS => 'sessions',
        };
    }
}
