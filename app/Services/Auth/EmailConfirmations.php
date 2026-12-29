<?php

namespace App\Services\Auth;

use App\Contracts\HostClock;
use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Ordering\TextFold;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;

/**
 * Proving that the address on an account belongs to whoever typed it.
 *
 * ⚠️ THE ONE PLACE A CONFIRMATION TOKEN IS MINTED, HASHED, READ BACK OR
 * SPENT — NOT the one place `users.email_verified_at` is written, and that is
 * not the same claim. Four doors create an account (`RegisterController`,
 * `SocialSignIn`, an accepted invitation, `ImportSentientOs`) and three of
 * them mark the address proven at creation. Only the invitation door calls
 * {@see markProven()}: accepting one attaches to a `users` row that already
 * exists, which is a row this class can read and update. `SocialSignIn` and
 * `ImportSentientOs` set the column directly, in the SAME insert that creates
 * the account — there is no row yet for `markProven()` to read at that point,
 * and asking for one would be a second write (and a second failure mode)
 * where the schema needs only one. So "what proves an address at creation"
 * is three call sites, each carrying its own reason in its own docblock; what
 * this class owns is the fourth kind of proof — a mailed link, clicked —
 * which is the only kind that ever needed a service of its own.
 *
 * ⚠️ A TOKEN IS SHOWN ONCE AND STORED AS A HASH, like `invitations`. The row
 * carries `sha256(token)`; the token itself exists in exactly one mail. A
 * database read cannot hand anybody a working link.
 *
 * ⚠️ THE ADDRESS BEING PROVEN IS ON THE ROW, NOT READ OFF `users` WHEN THE
 * LINK IS OPENED. For a signup they are the same string; for a change they are
 * deliberately not — `users.email` still holds the OLD address, which keeps
 * signing in until the link is opened. Reading the address off the account at
 * consume time would confirm whatever the account happened to say by then,
 * which is the opposite of what a proof is for.
 *
 * ⚠️ ISSUING RETIRES EVERY EARLIER LINK FOR THE SAME PURPOSE. Somebody who
 * pressed Resend three times has three mails and one live link — the last one.
 * Anything else is a set of links whose count grows with impatience, each of
 * them able to confirm an address the person may have since corrected.
 *
 * ⚠️ AND IT DOES NOT TOUCH THE `pgsql_provisioning` CONNECTION.
 * `RegisterController` opens a transaction there to write the account and its
 * workspace as one; this runs after that has committed, on the request's own
 * connection, so a mail that cannot be sent can never undo an account that was.
 */
final class EmailConfirmations
{
    /** The address already on the account, typed at signup and never proven. */
    public const SIGNUP = 'signup';

    /** An address somebody wants to move to. Not written to `users` until this is spent. */
    public const CHANGE = 'change';

    public function __construct(private readonly HostClock $clock)
    {
    }

    /**
     * Mint a link for this person, and retire any earlier one of the same kind.
     *
     * ⚠️ ONE TRANSACTION, so the docblock's "one live link" is actually true.
     * Retiring and inserting used to be two separate, separately-committed
     * statements: a second `resend` landing between them would retire nothing
     * that the first call had not inserted YET, and both inserts would then
     * commit, leaving two live rows for one purpose. Wrapping the pair closes
     * the crash-or-interleave-between-the-two-statements gap; it does not by
     * itself force two truly concurrent resends to run one after the other —
     * that would need a row or advisory lock, which nothing here has asked
     * for — so this is atomicity, not full serialization.
     *
     * @param User $user
     * @param string $purpose self::SIGNUP or self::CHANGE
     * @param string|null $email The address being proven. Defaults to the account's own.
     * @return string The raw token. It is not stored, and this is the only time it exists.
     */
    public function issue(User $user, string $purpose, ?string $email = null): string
    {
        $token = Str::random(64);
        $now = CarbonImmutable::now();

        DB::transaction(function () use ($user, $purpose, $email, $token, $now): void {
            $this->retire($user, $purpose);

            DB::table('email_verifications')->insert([
                'user_id' => (int) $user->getAuthIdentifier(),
                // ⚠️ {@see TextFold}, folded the same way {@see takenByAnybodyElse()}
                // compares it — that method's own note says why both must
                // agree, and why this one is not a scratch value either.
                'email' => TextFold::fold(trim($email ?? (string) $user->email)),
                'purpose' => $purpose,
                'token_hash' => hash('sha256', $token),
                'created_at' => $now,
                'expires_at' => $now->addHours($this->linkHours()),
                'consumed_at' => null,
            ]);
        });

        return $token;
    }

    /**
     * Mint a link and mail it.
     *
     * ⚠️ THE MAIL GOES TO THE ADDRESS BEING PROVEN, NEVER TO THE ACCOUNT'S.
     * For a change those are different strings, and sending to the account's
     * would ask the old address to prove the new one — which proves nothing at
     * all. `Notification::route()` is what addresses a mail to something other
     * than the notifiable's own `routeNotificationForMail()`.
     *
     * ⚠️ AND IT CARRIES THE LOCALE EXPLICITLY. A queued notification renders
     * in whatever locale the worker is holding — the last mail it sent — so
     * every notification in this product states its own; see
     * `TenantProvisioner::languageOf()` for the same rule one layer down.
     *
     * ⚠️ AN ACCOUNT WITH NO ADDRESS IS TOLD NOTHING, RATHER THAN MAILED
     * NOTHING. `ImportSentientOs` can create a signup with no `email` at all
     * — there was none to carry over — and such an account cannot prove one:
     * `resend()` on `EmailConfirmationController` asks for `self::SIGNUP` with
     * no explicit address, which falls through to `$user->email`, and for
     * that account it is empty. Minting a row for an empty string and handing
     * it to `Notifiable::notify()` would either throw from inside the mail
     * channel — turning a throttled resend into a 500 — or silently address
     * a mail to nobody. Neither is the honest answer; the honest one is that
     * there is nothing to send, so this returns an empty string and touches
     * neither the table nor the mailer.
     *
     * @param User $user
     * @param string $purpose
     * @param string|null $email
     * @return string The raw token, for tests and for callers that need the
     *         URL — or an empty string when there was no address to prove.
     */
    public function send(User $user, string $purpose, ?string $email = null): string
    {
        // ⚠️ {@see TextFold}, folded the same way {@see takenByAnybodyElse()}
        // compares it, and for the same reason: this is the address `issue()`
        // stores and the one actually dialled below, not a scratch value.
        $address = TextFold::fold(trim($email ?? (string) $user->email));

        if ($address === '') {
            return '';
        }

        $token = $this->issue($user, $purpose, $address);

        $notification = (new ConfirmEmail($token, $address, $purpose, $this->linkHours()))
            ->locale($this->localeFor($user));

        if ($purpose === self::CHANGE) {
            \Illuminate\Support\Facades\Notification::route('mail', $address)->notify($notification);

            return $token;
        }

        $user->notify($notification);

        return $token;
    }

    /**
     * Spend a token.
     *
     * ⚠️ IT IS ONE TRANSACTION, AND THE ROW IS LOCKED INSIDE IT. Two clicks on
     * the same link land in two requests; without the lock both read an
     * unconsumed row, both write `users`, and a `change` writes the same
     * address twice — harmless — while a second, DIFFERENT pending change
     * could interleave and land the wrong address. `lockForUpdate()` makes the
     * second click read a row this request has already marked spent — the
     * lock's job was always to make the SECOND reader see what the first one
     * did, and it still does; only the ANSWER to a spent row changed, from
     * `Unknown` to `Consumed`.
     *
     * ⚠️ THE SELECT NO LONGER FILTERS `whereNull('consumed_at')`. Filtering it
     * out at the query is how a spent row and a row that was never inserted
     * used to become the same `null` a moment later — the production bug this
     * class's own docblock now names: `markProven()` retires a signup link
     * fifteen seconds after it is mailed, the person clicks it anyway, and
     * "we do not know that link" was a lie about a link this table remembers
     * perfectly well. Reading the row REGARDLESS of `consumed_at` and
     * branching on it explicitly is what lets `Consumed` exist at all.
     *
     * @param string $token
     * @return array{outcome: EmailConfirmationOutcome, user: User|null, email: string|null, purpose: string|null}
     */
    public function consume(string $token): array
    {
        return DB::transaction(function () use ($token): array {
            $row = DB::table('email_verifications')
                ->where('token_hash', hash('sha256', $token))
                ->lockForUpdate()
                ->first();

            if ($row === null) {
                return ['outcome' => EmailConfirmationOutcome::Unknown, 'user' => null, 'email' => null, 'purpose' => null];
            }

            if ($row->consumed_at !== null) {
                $spentUser = User::find((int) $row->user_id);

                return [
                    'outcome' => EmailConfirmationOutcome::Consumed,
                    'user' => $spentUser,
                    'email' => (string) $row->email,
                    'purpose' => (string) $row->purpose,
                ];
            }

            if (CarbonImmutable::parse($row->expires_at)->isPast()) {
                return ['outcome' => EmailConfirmationOutcome::Expired, 'user' => null, 'email' => null, 'purpose' => (string) $row->purpose];
            }

            $user = User::find((int) $row->user_id);

            if ($user === null) {
                return ['outcome' => EmailConfirmationOutcome::Unknown, 'user' => null, 'email' => null, 'purpose' => (string) $row->purpose];
            }

            // ⚠️ THE SECOND UNIQUENESS CHECK, AND THE FIRST OF TWO THAT
            // DECIDE. The first check ran when the change was asked for;
            // somebody else may have registered that address in the hours
            // since, and this SELECT catches the common case: answering here
            // is a sentence on a screen, answering at the write below used to
            // be an exception in a log nobody reads.
            //
            // ⚠️ IT DOES NOT CLOSE THE GAP BY ITSELF. This SELECT and the
            // `users` UPDATE below are two statements, and a SECOND account
            // confirming the SAME address can pass this check in the instant
            // between them — the classic check-then-act race, just narrower
            // than it was. The `catch` around the save below is what answers
            // that: `users.email` carries the real unique index, and losing a
            // real race there still has to produce `Taken` rather than a 500.
            if ($row->purpose === self::CHANGE && $this->takenByAnybodyElse((string) $row->email, (int) $user->id)) {
                return ['outcome' => EmailConfirmationOutcome::Taken, 'user' => $user, 'email' => (string) $row->email, 'purpose' => (string) $row->purpose];
            }

            DB::table('email_verifications')
                ->where('id', $row->id)
                ->update(['consumed_at' => CarbonImmutable::now()]);

            $wanted = ['email_verified_at' => CarbonImmutable::now()];

            // A change moves the address itself; a signup proves the one that
            // is already there.
            if ($row->purpose === self::CHANGE) {
                $wanted['email'] = (string) $row->email;
            }

            // ⚠️ THE SECOND HALF OF THE RACE GUARD, AND THE ONE THAT ACTUALLY
            // CLOSES IT. Two accounts can both pass the SELECT above and both
            // reach this write; only one of `users.email`'s unique index can
            // hold, and the loser lands here instead of an uncaught
            // `QueryException`. Postgres aborts the whole transaction on the
            // failed statement, which rolls back the `consumed_at` UPDATE
            // above too — the honest result of "this attempt changed
            // nothing": the token is exactly as live as it was before it was
            // opened, not spent on an attempt that lost.
            try {
                $user->forceFill($wanted)->save();
            } catch (UniqueConstraintViolationException) {
                return ['outcome' => EmailConfirmationOutcome::Taken, 'user' => $user, 'email' => (string) $row->email, 'purpose' => (string) $row->purpose];
            }

            return ['outcome' => EmailConfirmationOutcome::Confirmed, 'user' => $user, 'email' => (string) $row->email, 'purpose' => (string) $row->purpose];
        });
    }

    /**
     * The address this person is waiting to prove, or null.
     *
     * @param User $user
     * @param string $purpose
     * @return stdClass|null
     */
    public function pending(User $user, string $purpose): ?stdClass
    {
        /** @var stdClass|null $row */
        $row = DB::table('email_verifications')
            ->where('user_id', (int) $user->getAuthIdentifier())
            ->where('purpose', $purpose)
            ->whereNull('consumed_at')
            ->where('expires_at', '>', CarbonImmutable::now())
            ->orderByDesc('id')
            ->first();

        return $row;
    }

    /**
     * Mark an address proven with no link at all, for the doors that already proved it.
     *
     * ⚠️ TWO CALLERS AND A REASON EACH — the plan's §3.2. A Google or Apple
     * arrival was proven by the provider before it reached us; an imported
     * account was proven in the system it came from, and re-proving it would
     * lock out everybody on the day of a cutover. An invitation proves nothing
     * — its minter holds the same link ({@see Invitations::accept()}).
     *
     * @param User $user
     * @return void
     */
    public function markProven(User $user): void
    {
        if ($user->email_verified_at !== null) {
            return;
        }

        $user->forceFill(['email_verified_at' => CarbonImmutable::now()])->save();

        $this->retire($user, self::SIGNUP);
    }

    /**
     * Drop a pending change without proving anything.
     *
     * ⚠️ THE SAME `retire()` THE ISSUE PATH USES, EXPOSED because a person who
     * mistyped the address they were moving to needs a way back that is not
     * "type the old one again and press save" — and because the alternative
     * was a controller reaching into `email_verifications` by hand, which is
     * how this class stops being the one place a confirmation is decided.
     *
     * @param User $user
     * @param string $purpose
     * @return bool Whether anything was actually pending.
     */
    public function cancel(User $user, string $purpose): bool
    {
        $pending = $this->pending($user, $purpose) !== null;

        $this->retire($user, $purpose);

        return $pending;
    }

    /** Has this person proven the address on their account? */
    public function proven(User $user): bool
    {
        return $user->email_verified_at !== null;
    }

    /**
     * The day the wall comes down on an unproven account, or null when there is no wall.
     *
     * ⚠️ MEASURED FROM `users.created_at`, NOT FROM WHEN THE LAST MAIL WENT
     * OUT. Resending is not a way to buy another week, and somebody who
     * resends daily would otherwise never meet the deadline they are being
     * asked about.
     *
     * @param User $user
     * @return CarbonImmutable|null
     */
    public function deadlineFor(User $user): ?CarbonImmutable
    {
        $days = $this->graceDays();

        if ($days === null || $user->created_at === null) {
            return null;
        }

        return CarbonImmutable::parse($user->created_at)
            ->setTimezone($this->clock->timezoneFor((int) $user->getAuthIdentifier()))
            ->addDays($days);
    }

    /**
     * Whole CALENDAR days left before the wall, floored at zero. Null when
     * there is no wall.
     *
     * ⚠️ FLOORED TO THE START OF THE DAY, IN THE READER'S OWN ZONE, BEFORE
     * THE TWO ARE COMPARED — not `$now->diffInDays($deadline)` on the two
     * instants themselves. Two instants are a duration, not a day count: they
     * differ by a fixed number of seconds regardless of whose zone is asked,
     * so code written with `now()->diffInDays()` against a stored UTC stamp
     * would pass a test that only checks "does this call `HostClock`" and
     * still hand every reader the same number, no matter where they are —
     * satisfying the letter of the rule below by accident while missing the
     * reason it exists. "3 days left" is a sentence about a CALENDAR DAY —
     * the one the reader's wall clock says it is — not about how many whole
     * 24-hour periods have elapsed since an instant in UTC. Flooring both
     * sides to local midnight before subtracting is what makes the two
     * questions the same question: this is exactly the difference AGENTS.md's
     * "a person's day comes from `HostClock`" rule exists to prevent, and
     * {@see \Tests\Feature\EmailConfirmationClockTest} pins a case where the
     * two answers genuinely diverge, not one where they happen to agree.
     *
     * @param User $user
     * @return int|null
     */
    public function daysLeft(User $user): ?int
    {
        $deadline = $this->deadlineFor($user);

        if ($deadline === null) {
            return null;
        }

        $userId = (int) $user->getAuthIdentifier();
        $zone = $this->clock->timezoneFor($userId);

        $today = $this->clock->nowFor($userId)->setTimezone($zone)->startOfDay();
        $deadlineDay = $deadline->setTimezone($zone)->startOfDay();

        // ⚠️ ROUNDED, NOT CAST. `diffInDays()` returns a float, and two
        // `startOfDay()` instants a whole number of days apart can still land
        // on 2.9999999999998 rather than 3.0 — a bare `(int)` truncates that
        // down to 2, which is the wrong day count for the correct reason
        // having been undone by a float.
        return max(0, (int) round($today->diffInDays($deadlineDay, false)));
    }

    /** Is the deadline close enough that the banner should say a number? */
    public function shouldCount(User $user): bool
    {
        $left = $this->daysLeft($user);

        return $left !== null && $left <= $this->countdownDays();
    }

    /** Is this account past its deadline, and therefore behind the wall? */
    public function past(User $user): bool
    {
        if ($this->proven($user)) {
            return false;
        }

        $deadline = $this->deadlineFor($user);

        return $deadline !== null && $deadline->isPast();
    }

    /**
     * Whose link this is, and what it would do — without spending it.
     *
     * @param string $token
     * @return stdClass|null `user_id`, `email` and `purpose`; null for a token this table never held.
     */
    public function peek(string $token): ?stdClass
    {
        return DB::table('email_verifications')
            ->where('token_hash', hash('sha256', $token))
            ->first(['user_id', 'email', 'purpose']);
    }

    /**
     * The link in a mail, on the sign-in host.
     *
     * ⚠️ THE ONE PLACE THIS URL IS BUILT. {@see ConfirmEmail::toMail()} calls
     * this rather than composing `Hosts::signIn('/verify-email/' . $token)'
     * itself — the path was written in both places for one commit, which is
     * exactly the "two places to keep in step" that a mail template with a
     * host split cannot afford; if `/verify-email/{token}`'s route ever
     * moves, this is the only line that has to know.
     */
    public function url(string $token): string
    {
        return \App\Support\Hosts::signIn('/verify-email/' . $token);
    }

    /** @return int|null Null when `piju.verification.grace_days` is off. */
    public function graceDays(): ?int
    {
        $days = config('piju.verification.grace_days');

        return $days === null ? null : (int) $days;
    }

    public function countdownDays(): int
    {
        return (int) config('piju.verification.countdown_days', 3);
    }

    public function linkHours(): int
    {
        return (int) config('piju.verification.link_hours', 48);
    }

    /**
     * Retire every live link of one kind. Consumed rather than deleted: see the
     * table's own note on why a spent link is a different sentence from an
     * unknown one.
     */
    private function retire(User $user, string $purpose): void
    {
        DB::table('email_verifications')
            ->where('user_id', (int) $user->getAuthIdentifier())
            ->where('purpose', $purpose)
            ->whereNull('consumed_at')
            ->update(['consumed_at' => CarbonImmutable::now()]);
    }

    /**
     * ⚠️ {@see TextFold}, NOT `mb_strtolower()` — the whole reason this method
     * could miss a row that exists. PHP's `mb_strtolower()` and PostgreSQL's
     * `lower()` are two case tables that disagree on U+0130 `İ`, the dotted
     * capital I of Turkish and Azerbaijani: Laravel's `email` rule accepts it,
     * so registration really does store it. `mb_strtolower('İ')` folds to
     * `i` + U+0307; `lower('İ')` folds to a plain `i`. A needle folded the PHP
     * way can never equal `lower(email)` for a row carrying that codepoint, so
     * this guard found nobody and let a second account settle at a mailbox
     * `lower()` already considers taken — `İnci@example.test` and
     * `İNCİ@example.test` are two different rows under the plain unique index
     * and one mailbox under `lower()`, and this check is the only thing
     * standing between them.
     *
     * ⚠️ AND {@see issue()} AND {@see send()} FOLD THE SAME WAY NOW, NOT JUST
     * THIS METHOD. `$row->email` — what this method is actually asked about —
     * is written by `issue()` and is later written straight to `users.email`
     * by `consume()`, so a value already mangled by `mb_strtolower()` before it
     * ever reached here could not be rescued by fixing the comparison alone:
     * `TextFold::fold()` corrects the raw `İ` codepoint, not the `i` + U+0307
     * an earlier `mb_strtolower()` call would already have turned it into. And
     * `send()` is the fold every real caller in this codebase actually goes
     * through — `issue()` has no caller of its own outside it — so leaving
     * `send()` on `mb_strtolower()` would have made a fix here inert for every
     * reachable request while still going green in isolation.
     *
     * ⚠️ NOT A CHANGE TO WHETHER THE ADDRESS IS NORMALISED BEFORE IT IS
     * MAILED — it already was, on both of those lines, before this fix.
     * Outside `İ`, final sigma, and the handful of codepoints
     * {@see \App\Services\Ordering\TextFold} names, `TextFold::fold()` and
     * `mb_strtolower()` are the same function, so no other address's envelope
     * changes. For the one that did, `mb_strtolower()`'s answer was a
     * combining mark stitched into the local part of the actual SMTP
     * recipient — not a mailbox anybody holds — so this is not a fold newly
     * imposed on somebody's address, it is the existing fold finally answering
     * correctly for the one codepoint it was getting wrong.
     */
    private function takenByAnybodyElse(string $email, int $exceptUserId): bool
    {
        return User::whereRaw(TextFold::sql('email') . ' = ?', [TextFold::fold(trim($email))])
            ->where('id', '!=', $exceptUserId)
            ->exists();
    }

    /**
     * The language to write this link in.
     *
     * ⚠️ `Locales::forPerson()`, NOT THE COLUMN AND NOT `app()->getLocale()`.
     * Reading `language_preference` raw skipped the middle answer — somebody
     * who has chosen NO language reads their workspace's language before the
     * installation's — and skipped the guard: the value is concatenated onto
     * `lang/` by the translation FileLoader, and `Locales` is what keeps a
     * separator or a dot out of that path.
     *
     * ⚠️ AND THE APP LOCALE WAS THE WRONG FLOOR ANYWAY, for the reason
     * {@see Locales::forPerson()} states: at this point it may hold a language
     * picked on the sign-in shell or negotiated from `Accept-Language`, both
     * facts about a browser that is open NOW. This link is read in a mail
     * client, later, possibly by somebody who no longer has that browser.
     *
     * ⚠️ THE DEFAULT WORKSPACE, NOT THE ACTIVE ONE. This mail is about the
     * ACCOUNT — `forWorkspace(null)` would answer for whichever workspace a
     * phone's `X-Tenant-Id` happened to name. Same call as
     * {@see \App\Services\SecurityMail::passwordChanged()}.
     */
    private function localeFor(User $user): string
    {
        $userId = (int) $user->getAuthIdentifier();

        return Locales::forPerson($user->language_preference, DefaultWorkspace::for($userId));
    }
}
