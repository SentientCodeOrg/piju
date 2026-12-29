<?php

namespace App\Http\Requests;

use App\Services\Mail\TasksMailboxSettings;

use App\Http\Requests\FormRequest;
use Closure;

/**
 * The instance's one email-to-task mailbox, on its way into `settings`.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E2.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see FocusSettingsRequest} takes for the same reason. The settings dialog
 * posts the same form with `fetch()` and re-fetches the tab afterwards, so it
 * gets the error bag drawn into the redrawn panel rather than a parse failure.
 *
 * ⚠️ EVERY FIELD IS `nullable`, AND THE ADDRESS MOST OF ALL. Emptying it is how
 * a superadmin turns the feature off for the whole instance:
 * {@see \App\Services\Mail\TasksMailboxSettings::isImapConfigured()} then
 * answers false, the poller exits in silence, and every reader's tab falls back
 * to the one quiet sentence. A `required` here would make "we are not doing this
 * any more" the one thing the screen could not say.
 *
 * ⚠️ THE PASSWORD IS NOT `required` EITHER, and its blankness has a MEANING
 * rather than being tolerated: the form never renders a stored password back, so
 * a blank one means "keep what is stored".
 * {@see \App\Services\Mail\TasksMailboxSettings::save()} is what honours
 * that, and without it correcting a hostname would wipe the credential every
 * time.
 *
 * @package App\Http\Requests
 */
class MailboxSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * The encryption values {@see \App\Services\Mail\TasksMailboxSettings::imapEncryption()}
     * can read back. Anything else it silently reads as `ssl`, so refusing it
     * here is what stops the screen storing a word it does not mean.
     */
    public const ENCRYPTIONS = ['ssl', 'starttls', 'tls', 'none'];

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ `email` AND NOT A REGEX. The local part is what a token is
            // appended to, so a value with no `@` in it would leave
            // `localPart()` empty and the poller matching nobody — which looks
            // exactly like a mailbox nobody is forwarding to.
            'address' => ['nullable', 'string', 'email', 'max:190', $this->refuseAPlus()],
            // ⚠️ AN ALLOWLIST, so a value nobody wrote a source for cannot be
            // stored — `TasksMailboxSettings::source()` falls back to IMAP for
            // anything it does not recognise, which would make a typo here look
            // like the picker doing nothing.
            'source' => ['nullable', 'string', 'in:' . implode(',', TasksMailboxSettings::SOURCES)],
            'imap_host' => ['nullable', 'string', 'max:190'],
            'imap_port' => ['nullable', 'integer', 'between:1,65535'],
            'imap_encryption' => ['nullable', 'string', 'in:' . implode(',', self::ENCRYPTIONS)],
            'imap_username' => ['nullable', 'string', 'max:190'],
            'imap_password' => ['nullable', 'string', 'max:500'],
            'imap_folder' => ['nullable', 'string', 'max:190'],
        ];
    }

    /**
     * A tasks address whose own local part contains a `+` collects nothing.
     *
     * ⚠️ A DEAD ADDRESS, NOT A STYLE PREFERENCE, and this is the reasoning.
     * {@see \App\Services\Mail\TasksInboundMailService::tokenIn()} splits an
     * incoming recipient at the FIRST `+` and compares everything before it
     * against this local part. Store `team+tasks@org.example` and a message to
     * `team+tasks+<secret>@org.example` is split into `team` and
     * `tasks+<secret>`, so the comparison is `team` against `team+tasks` and
     * fails — for every reader, for every message, for ever. Every symptom of
     * that is indistinguishable from "nobody is forwarding anything", which is
     * the worst kind of misconfiguration to have to diagnose.
     *
     * Splitting at the LAST `+` instead would trade this for a worse problem: a
     * token is a secret compared byte for byte, and a sender who could append
     * `+anything` to somebody's address would be choosing where the split falls.
     * Refusing the mailbox is the cheap end of that trade — the instance has one
     * address and a superadmin types it once.
     *
     * @return Closure
     */
    private function refuseAPlus(): Closure
    {
        return static function (string $attribute, mixed $value, Closure $fail): void {
            if (!is_string($value) || $value === '') {
                return;
            }

            $at = strrpos($value, '@');
            $local = $at === false ? $value : substr($value, 0, $at);

            if (str_contains($local, '+')) {
                $fail(__('app.mail_address_no_plus'));
            }
        };
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL, not only the interesting one. A rule
     * left to fall through answers with a sentence assembled from the
     * snake_case input name, which exists in no translation file on any of the
     * three instances — {@see FocusSettingsRequest::messages()}'s rule.
     * `imap_host`, `imap_username`, `imap_password` and `imap_folder` share
     * `mail_field_invalid` / `mail_field_too_long` for their `string` / `max`
     * rules rather than four field-specific pairs: none of the four names
     * itself in the sentence a reader would need, and a shared pair is one
     * less thing to keep in step in three languages.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $address = __('app.mail_address_invalid');
        $port = __('app.mail_port_invalid');
        $invalid = __('app.mail_field_invalid');
        $tooLong = __('app.mail_field_too_long');

        return [
            'address.email' => $address,
            'address.string' => $address,
            'address.max' => $address,
            'imap_host.string' => $invalid,
            'imap_host.max' => $tooLong,
            'imap_port.integer' => $port,
            'imap_port.between' => $port,
            'imap_encryption.in' => __('app.mail_encryption_invalid'),
            'imap_username.string' => $invalid,
            'imap_username.max' => $tooLong,
            'imap_password.string' => $invalid,
            'imap_password.max' => $tooLong,
            'imap_folder.string' => $invalid,
            'imap_folder.max' => $tooLong,
        ];
    }

    /**
     * The subset of the block this post is asking to change.
     *
     * ⚠️ `only()`, SO AN ABSENT FIELD MEANS "LEAVE IT ALONE" rather than
     * "empty it". That is exactly the contract
     * {@see \App\Services\Mail\TasksMailboxSettings::save()} documents,
     * and it is what makes a partial post — a future section of this tab, a
     * console fixture — incapable of half-clearing a working mailbox by
     * omission. The browser form posts all seven, so nothing is lost.
     *
     * @return array<string, string|null>
     */
    public function mailboxValues(): array
    {
        /** @var array<string, string|null> $values */
        $values = $this->only([
            'source',
            'address',
            'imap_host',
            'imap_port',
            'imap_encryption',
            'imap_username',
            'imap_password',
            'imap_folder',
        ]);

        return $values;
    }
}
