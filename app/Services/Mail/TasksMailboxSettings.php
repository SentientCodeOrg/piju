<?php

namespace App\Services\Mail;

use App\Casts\EncryptedCredential;
use App\Services\Mail\Inbound\MailboxConnection;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use App\Support\SystemSettings;

/**
 * The product's one email-to-task mailbox — where it is, how to open it, and
 * whether there is one at all.
 *
 * ⚠️ IN `system_settings`, NOT `settings`, SINCE 2026-09-02. `settings` is
 * tenant-scoped, so the mailbox stored there was one PER WORKSPACE, saved
 * under whichever one the superadmin's session was in — and the console poller,
 * which has no tenant context, read nothing at all and answered "not
 * configured" for ever. There is one mailbox for the whole product; everybody
 * in every workspace forwards to it with their own secret after the +.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E1.
 *
 * ⚠️ SETTINGS ROWS, NOT A `task_mailboxes` TABLE, AND THIS IS THE DECISION THE
 * PROPOSAL LEFT OPEN. Ticketing keeps `ticketing_mailboxes` and DonorCare keeps
 * `donor_mailboxes`, so a third table looks like the family's answer. It is not,
 * and the difference is not size — it is arity and direction:
 *
 *  - Ticketing has N mailboxes and needs a PK to hang a per-mailbox allowlist,
 *    a default flag and a subject keyword off. Its {@see
 *    \App\Services\Ticketing\TicketingMailboxService::setDefault()} takes a row
 *    lock purely to keep the "exactly one default" rule a multi-row table cannot
 *    state. This feature has ONE mailbox, instance-wide, by the proposal's own
 *    words ("no shared/team addresses") — a table whose only correct content is
 *    one row would spend forever defending a singleton rule in app code that a
 *    settings key states by existing.
 *  - Both of those mailboxes send. This one is inbound-only and must never
 *    reply — an auto-reply would confirm to a stranger that a secret address is
 *    live — so every SMTP column, `from_name`, `is_default`, `subject_keyword`
 *    and the per-admin allowlist would be permanently NULL. What is left is six
 *    scalars, which is what a settings block is for.
 *
 * The precedent inside this product is {@see
 * \App\Services\Google\GoogleCalendarSettings}: an instance-wide credential
 * pair in `settings`, encrypted on write, read tolerantly, with `isConfigured()`
 * as a first-class state rather than a misconfiguration. This class is that one
 * with more fields, and E2's settings screen is six `SystemSettings::set()` calls rather
 * than a CRUD controller.
 *
 * ⚠️ NOT CONFIGURED IS THE SHIPPING STATE. Two of the three instances may never
 * turn this on, and {@see \App\Console\Commands\PollTaskInboundMail} asks
 * {@see isImapConfigured()} before it does anything at all — so a per-minute
 * scheduler entry on an instance with no mailbox is one settings read and an
 * exit, with no log line and no connection attempted.
 *
 * ⚠️ IT IMPLEMENTS {@see MailboxConnection}, which is the whole reason the
 * shared poller needs no change: {@see \App\Services\Mail\Inbound\ImapInboundSource}
 * asks a mailbox for credentials through that interface and never learns what
 * kind of thing owns them.
 *
 * @package App\Services\Mail
 */
final class TasksMailboxSettings implements MailboxConnection
{
    /** The address staff forward to, before the `+token`. */
    public const KEY_ADDRESS = 'tasks_mail_address';

    public const KEY_IMAP_HOST = 'tasks_mail_imap_host';
    public const KEY_IMAP_PORT = 'tasks_mail_imap_port';
    public const KEY_IMAP_ENCRYPTION = 'tasks_mail_imap_encryption';
    public const KEY_IMAP_USERNAME = 'tasks_mail_imap_username';

    /** Encrypted on write by {@see save()}; read tolerantly. */
    public const KEY_IMAP_PASSWORD = 'tasks_mail_imap_password';

    public const KEY_IMAP_FOLDER = 'tasks_mail_imap_folder';

    /**
     * Which transport the poller reads through: `imap` or `resend`.
     *
     * ⚠️ AN EXPLICIT CHOICE, NOT AN INFERENCE FROM WHAT IS FILLED IN. Deciding
     * by "is there an API key" would mean a deployment that set one for OUTBOUND
     * mail silently changed where its inbound comes from — and every symptom of
     * reading the wrong mailbox is indistinguishable from nobody forwarding
     * anything, which is the failure this file's own comments say is the worst
     * to diagnose.
     */
    public const KEY_SOURCE = 'tasks_mail_source';

    public const SOURCE_IMAP = 'imap';
    public const SOURCE_RESEND = 'resend';

    /** ⚠️ IMAP, BECAUSE THAT IS WHAT AN INSTANCE WITH NO ROW HAS ALWAYS USED. */
    public const SOURCES = [self::SOURCE_IMAP, self::SOURCE_RESEND];

    /**
     * The key every poll-state and quarantine row hangs off.
     *
     * A constant rather than a column, because there is exactly one mailbox.
     * See the class header.
     */
    public const STATE_KEY = 'tasks';

    /**
     * Which transport is in force.
     *
     * @return string One of {@see SOURCES}.
     */
    public function source(): string
    {
        $stored = mb_strtolower(trim((string) SystemSettings::get(self::KEY_SOURCE, '')));

        return in_array($stored, self::SOURCES, true) ? $stored : self::SOURCE_IMAP;
    }

    /**
     * Whether the Resend receiving API can be polled.
     *
     * ⚠️ THE ADDRESS IS CREDENTIALS HERE FOR THE REASON IT IS BELOW: without a
     * local part and a domain there is nothing to match a plus-token against,
     * so every message would be fetched and routed to nobody.
     *
     * ⚠️ AND THE KEY IS THE OUTBOUND ONE. Resend does not mint a separate
     * credential for receiving, so this is `RESEND_API_KEY` — the same value
     * `config/services.php` hands the mailer. One account, one key.
     *
     * @return bool
     */
    public function isResendConfigured(): bool
    {
        return $this->source() === self::SOURCE_RESEND
            && $this->address() !== ''
            && $this->localPart() !== ''
            && $this->domain() !== ''
            && trim((string) config('services.resend.key', '')) !== '';
    }

    /**
     * Whether the poller has anything to do at all, whichever transport.
     *
     * @return bool
     */
    public function isPollable(): bool
    {
        return $this->source() === self::SOURCE_RESEND
            ? $this->isResendConfigured()
            : $this->isImapConfigured();
    }

    /**
     * Whether this instance can poll at all.
     *
     * ⚠️ THE ADDRESS COUNTS AS CREDENTIALS HERE, unlike in ticketing. Without it
     * there is no local part and no domain to match a plus-token against, so a
     * poll would connect, fetch, and route every message to nobody. Refusing
     * before the connection is the cheaper and the more honest answer.
     *
     * @return bool
     */
    public function isImapConfigured(): bool
    {
        return $this->address() !== ''
            && $this->localPart() !== ''
            && $this->domain() !== ''
            && (string) $this->imapHost() !== ''
            && (string) $this->imapUsername() !== ''
            && (string) $this->imapPassword() !== '';
    }

    /**
     * The forwarding address itself, lower-cased — `tasks@example.org`.
     *
     * @return string Empty when unset.
     */
    public function address(): string
    {
        return mb_strtolower(trim((string) SystemSettings::get(self::KEY_ADDRESS, '')));
    }

    /**
     * What comes before the `@`, which is what a `+token` is appended to.
     *
     * @return string Empty when the address is unset or has no `@`.
     */
    public function localPart(): string
    {
        $address = $this->address();
        $at = mb_strrpos($address, '@');

        return $at === false || $at === 0 ? '' : mb_substr($address, 0, $at);
    }

    /**
     * @return string Empty when the address is unset or has no `@`.
     */
    public function domain(): string
    {
        $address = $this->address();
        $at = mb_strrpos($address, '@');

        return $at === false ? '' : mb_substr($address, $at + 1);
    }

    /**
     * The address one admin's token makes — what E2's settings screen shows.
     *
     * ⚠️ THE ONE PLACE A WHOLE TOKEN IS ALLOWED TO APPEAR, and it appears in a
     * page rendered for the person who owns it. Nothing here logs.
     *
     * @param string $token
     * @return string Empty when no mailbox is configured.
     */
    public function addressFor(string $token): string
    {
        $local = $this->localPart();
        $domain = $this->domain();

        if ($local === '' || $domain === '' || $token === '') {
            return '';
        }

        return $local . '+' . $token . '@' . $domain;
    }

    // ------------------------------------------------- MailboxConnection

    /**
     * @return string|null
     */
    public function imapHost(): ?string
    {
        $host = trim((string) SystemSettings::get(self::KEY_IMAP_HOST, ''));

        return $host === '' ? null : $host;
    }

    /**
     * @return int
     */
    public function imapPort(): int
    {
        $port = trim((string) SystemSettings::get(self::KEY_IMAP_PORT, ''));

        // ⚠️ `is_numeric` RATHER THAN A CAST, {@see \App\Services\TaskSettings}'s
        // rule: a settings row saved blank makes `(int) ''` into 0, and port 0
        // is a connection nobody can diagnose.
        return is_numeric($port) && (int) $port > 0 ? (int) $port : 993;
    }

    /**
     * @return string|false
     */
    public function imapEncryption(): string|false
    {
        $value = mb_strtolower(trim((string) SystemSettings::get(self::KEY_IMAP_ENCRYPTION, '')));

        return match ($value) {
            'none' => false,
            'starttls', 'tls' => $value,
            default => 'ssl',
        };
    }

    /**
     * The account to log in as — the forwarding address itself unless somebody
     * said otherwise, which is what a dedicated mailbox normally is.
     *
     * @return string|null
     */
    public function imapUsername(): ?string
    {
        $username = trim((string) SystemSettings::get(self::KEY_IMAP_USERNAME, ''));

        if ($username !== '') {
            return $username;
        }

        return $this->address() === '' ? null : $this->address();
    }

    /**
     * The password, decrypted if it was stored that way.
     *
     * ⚠️ SHAPE BEFORE KEY, and empty on a failed decrypt —
     * {@see \App\Services\Google\GoogleCalendarSettings::clientSecret()}'s
     * reasoning verbatim. The generic Settings › Integrations table can write
     * this key in plain text, and a rotated `APP_KEY` leaves ciphertext nobody
     * can open; handing that blob to an IMAP server as a password produces an
     * authentication failure the reader cannot diagnose. Empty reads as "not
     * configured", which is exactly what it now is.
     *
     * @return string|null
     */
    public function imapPassword(): ?string
    {
        $stored = (string) SystemSettings::get(self::KEY_IMAP_PASSWORD, '');

        if ($stored === '') {
            return null;
        }

        if (!EncryptedCredential::isEncryptedPayload($stored)) {
            return $stored;
        }

        try {
            return Crypt::decryptString($stored);
        } catch (DecryptException) {
            return null;
        }
    }

    /**
     * The account name exactly as it was stored — empty when nobody set one.
     *
     * ⚠️ THIS IS THE ONE THE FORM READS, AND {@see imapUsername()} IS THE ONE
     * THE POLLER READS. They differ deliberately: the poller falls back to the
     * address, because a dedicated mailbox usually logs in as itself, and a
     * FORM prefilled with that fallback would show a superadmin a value nobody
     * typed and then store it on the next save — pinning the fallback into the
     * row, where it stops following the address if the address is ever changed.
     * A settings form must render what is stored, which for this field is
     * sometimes nothing.
     *
     * @return string Empty when unset.
     */
    public function storedImapUsername(): string
    {
        return trim((string) SystemSettings::get(self::KEY_IMAP_USERNAME, ''));
    }

    /**
     * Whether a password is on file, without reading it.
     *
     * ⚠️ A BOOLEAN, NEVER THE VALUE — {@see \App\Services\Ai\AiSettings::hasApiKey()}'s
     * shape and its reason. E2's form has to be able to say "there is one
     * stored, leave the box blank to keep it" without the credential ever
     * reaching a browser, and a boolean is the whole of what it needs to say
     * that. This deliberately reads the raw setting rather than
     * {@see imapPassword()}: a stored value that no longer decrypts is still a
     * value somebody has to overwrite, and reporting "no password" for it would
     * send them looking in the wrong place.
     *
     * @return bool
     */
    public function hasImapPassword(): bool
    {
        return trim((string) SystemSettings::get(self::KEY_IMAP_PASSWORD, '')) !== '';
    }

    /**
     * @return string
     */
    public function imapFolder(): string
    {
        $folder = trim((string) SystemSettings::get(self::KEY_IMAP_FOLDER, ''));

        return $folder === '' ? 'INBOX' : $folder;
    }

    /**
     * @return string
     */
    public function stateKey(): string
    {
        return self::STATE_KEY;
    }

    // ------------------------------------------------------------- write

    /**
     * Store the block. E2's settings screen is this call and nothing else.
     *
     * ⚠️ A BLANK PASSWORD LEAVES THE STORED ONE ALONE — the rule
     * {@see \App\Services\Donorcare\Comms\DonorMailboxService::save()} states:
     * the form never renders a password back, so submitting it to change the
     * host would otherwise wipe the credential every time.
     *
     * @param array<string, string|null> $values Any subset of the KEY_* names,
     *        given without the `tasks_mail_` prefix — `address`, `imap_host`,
     *        `imap_port`, `imap_encryption`, `imap_username`, `imap_password`,
     *        `imap_folder`. Anything else is ignored.
     * @return void
     */
    public function save(array $values): void
    {
        $plain = [
            'source' => self::KEY_SOURCE,
            'address' => self::KEY_ADDRESS,
            'imap_host' => self::KEY_IMAP_HOST,
            'imap_port' => self::KEY_IMAP_PORT,
            'imap_encryption' => self::KEY_IMAP_ENCRYPTION,
            'imap_username' => self::KEY_IMAP_USERNAME,
            'imap_folder' => self::KEY_IMAP_FOLDER,
        ];

        foreach ($plain as $field => $key) {
            if (array_key_exists($field, $values)) {
                SystemSettings::set($key, trim((string) $values[$field]));
            }
        }

        $password = trim((string) ($values['imap_password'] ?? ''));

        if ($password !== '') {
            SystemSettings::set(self::KEY_IMAP_PASSWORD, Crypt::encryptString($password));
        }
    }
}
