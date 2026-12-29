<?php

namespace App\Services;

use App\Contracts\HostMailer;
use App\Services\Ordering\TextFold;
use App\Support\Locales;
use App\Support\SafeMail;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

/**
 * The invitation, in the invitee's inbox.
 *
 * A link was minted, shown to the admin once, and carried to the person it was
 * for by hand — a copy button, and whatever the admin pasted it into. That is
 * the whole of it until this class: the product knew the address, held a link
 * bound to exactly that address, and asked somebody to be the postman.
 *
 * ⚠️ IT NEVER THROWS, AND THE TRANSPORT IS ONLY HALF OF THAT. Only the token's
 * HASH is stored, so the raw link exists for the length of one request and can
 * never be recovered: an exception between minting and rendering the page takes
 * the link with it and leaves a live invitation nobody can send — and the admin
 * cannot mint a second, because `create()` refuses a second live link for one
 * address. {@see HostMailer} promises not to throw when SENDING; RENDERING
 * throws too ({@see \App\Support\MailPalette::swatch()} does it by design), and
 * a `finally` that restores the locale lets that straight through. Both halves
 * are inside {@see SafeMail}, which is why composing happens in a closure
 * handed to it rather than in this method's own try block.
 *
 * ⚠️ AND IT ANSWERS `false` FOR "NOT SENT", NEVER FOR "NOT DELIVERED". The
 * transport accepts a message and the mailbox rejects it minutes later; with
 * `MAIL_MAILER=log` — the default, and what a developer's machine runs —
 * `true` means a line in a log file and nothing else. Which is why the link is
 * still on the page after a success: the screen is the fallback for a delivery
 * nobody here can observe. See dev-docs/deployment.md §3b.
 *
 * ⚠️ AND IT NAMES NO TRANSPORT, deliberately. Everything here stops at the
 * {@see HostMailer} contract — an address, a subject, rendered HTML, a plain
 * part, a bool — so which service carries it is `config/mail.php` and the one
 * binding in `TasksServiceProvider`. Moving from one provider to another (SES,
 * a plain SMTP relay, anything Laravel has a transport for) is a `MAIL_MAILER`
 * change and a verified sending domain; no file under `app/Services` learns
 * about it. Inbound mail is a separate machine entirely — `/system/mailbox`
 * and `App\Services\Mail\Inbound` — and an IMAP box there implies nothing
 * about what sends this.
 *
 * ⚠️ THE INVITEE HAS NO ACCOUNT, so there is no `users.language_preference` to
 * read and no session to inherit. The workspace's own language is the only
 * thing the product knows about somebody it has never met — the second step of
 * {@see \App\Http\Middleware\SetUserLocale}'s chain, reached here directly.
 */
final class InvitationMail
{
    /** Invitation mails one person may send in an hour. {@see allow()} */
    public const PER_HOUR = 30;

    public function __construct(private readonly SafeMail $mail)
    {
    }

    /**
     * Whether this person may send another invitation by mail.
     *
     * ⚠️ PER PERSON AND ACROSS WORKSPACES, because the thing being protected is
     * one sending domain shared by every mail this product posts — somebody who
     * runs three workspaces can reach three rosters' worth of strangers from
     * the same account. The web and the MCP tool spend this one budget.
     *
     * ⚠️ `tooManyAttempts()` BEFORE `hit()`, so a refusal does not extend the
     * window it was refused by: hitting on the way out would let a script hold
     * the limiter open for as long as it kept trying.
     */
    public static function allow(int $byUserId): bool
    {
        $key = 'invitation-mail:' . $byUserId;

        if (RateLimiter::tooManyAttempts($key, self::PER_HOUR)) {
            return false;
        }

        RateLimiter::hit($key, 3600);

        return true;
    }

    /**
     * Send one minted link to the address it is bound to.
     *
     * @param int $tenantId The workspace being joined.
     * @param string $email The address the link is bound to — never a guess:
     *        an unbound link has nobody to send it to and must not reach here.
     * @param string $url The `/join/{token}` link, already built by the caller
     *        from the request, so it carries the host the admin is on rather
     *        than whatever `APP_URL` says.
     * @param int $invitedByUserId The admin doing the inviting, for the
     *        sentence that tells an invitee why a stranger is writing to them.
     *        An ID rather than a name, because the name is `full_name` and
     *        picking the wrong column is silent: `users.name` is the
     *        FRAMEWORK's, left empty by every account this product makes
     *        itself, so a mail built from it opens with a space.
     * @return bool False when the transport refused it — the caller still has
     *         the link and must say so.
     */
    public function send(int $tenantId, string $email, string $url, int $invitedByUserId): bool
    {
        // ⚠️ FOLDED, BECAUSE THAT IS WHAT THE LINK IS BOUND TO.
        // {@see Invitations::create()} lowercases the address before storing it
        // and acceptance compares folded, so a mail sent to the typed casing
        // would name an address in its own sentence — "the invitation is for
        // Bob@Example.test" — that is not the one in the row.
        $email = TextFold::fold(trim($email));

        $workspace = (string) (DB::table('tenants')->where('id', $tenantId)->value('name') ?? '');
        $invitedBy = $this->nameOf($invitedByUserId);
        $app = (string) config('app.name');
        $locale = Locales::forWorkspace($tenantId) ?? (string) config('app.locale');

        return $this->mail->send(
            $email,
            $locale,
            static function () use ($workspace, $invitedBy, $app, $email, $url): array {
                $lines = [
                    __('app.invite_mail_line_invited', [
                        'person' => $invitedBy,
                        'workspace' => $workspace,
                        'app' => $app,
                    ]),
                    // ⚠️ IT SAYS WHICH ADDRESS, because a bound link refuses
                    // every other account and says so only at the end. Somebody
                    // holding two accounts who takes it with the wrong one
                    // meets a refusal that reads as a broken link.
                    __('app.invite_mail_line_address', ['email' => $email]),
                ];
                $outro = [
                    __('app.invite_mail_line_life', ['days' => Invitations::LIFETIME_DAYS]),
                    __('app.invite_mail_line_ignore'),
                ];
                $action = __('app.invite_mail_action');

                return [
                    'subject' => __('app.invite_mail_subject', [
                        'person' => $invitedBy,
                        'workspace' => $workspace,
                    ]),
                    'html' => view('app.emails.auth-notice', [
                        'greeting' => __('app.invite_mail_greeting', ['workspace' => $workspace]),
                        'introLines' => $lines,
                        'outroLines' => $outro,
                        'actionText' => $action,
                        'actionUrl' => $url,
                    ])->render(),
                    // ⚠️ THE PLAIN PART CARRIES THE URL AS TEXT. A client that
                    // shows only this one gets a button that is a word in the
                    // HTML part and nothing at all here, which is an invitation
                    // with no way in.
                    'alt' => implode("\n\n", array_merge($lines, [$action . ': ' . $url], $outro)),
                ];
            },
            null,
            $app,
        );
    }

    /**
     * What to call the person who is inviting.
     *
     * ⚠️ `full_name` FIRST, WHICH IS THE PRODUCT'S OWN COLUMN. {@see \App\Support\Directory}
     * reads it and nothing else; `users.name` is the framework's and is filled
     * only by the paths that came from it, so an invitation built on that one
     * opens with an empty space and no test that renders a fixture with both
     * columns set would ever notice. `username` is the last resort — an
     * identifier is a poorer sentence than a name and a better one than
     * nothing.
     *
     * @param int $userId
     * @return string
     */
    private function nameOf(int $userId): string
    {
        $row = DB::table('users')->where('id', $userId)->first(['full_name', 'name', 'username']);

        foreach (['full_name', 'name', 'username'] as $column) {
            $value = trim((string) ($row->{$column} ?? ''));

            if ($value !== '') {
                return $value;
            }
        }

        return '';
    }
}
