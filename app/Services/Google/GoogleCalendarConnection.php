<?php

namespace App\Services\Google;

use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Attaching, detaching, and choosing which calendars are drawn.
 *
 * ⚠️ EVERY METHOD TAKES AN ADMIN ID AND EVERY QUERY IS SCOPED BY IT.
 * `forAdminAccount()` also takes an account id, but never on its own — the
 * lookup matches admin AND account together, which is what makes trusting a
 * posted account id safe. The shape {@see \App\Services\TaskCalendarFeedService}
 * established, and for the same reason: ownership checked once, in the
 * lookup, rather than remembered by each caller.
 *
 * ⚠️ A READER MAY HOLD MORE THAN ONE ACCOUNT NOW. There is deliberately no
 * `forAdmin()` returning "the" account any more — a caller that needs one row
 * has to say which, or a "first row wins" bug would survive silently the day
 * a reader connects a second inbox.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarConnection
{
    /**
     * The advisory-lock namespace one reader's attach is serialised under.
     *
     * ⚠️ AN ARBITRARY NUMBER THAT MUST STAY UNIQUE IN THIS APPLICATION.
     * `pg_advisory_xact_lock(int, int)` has ONE global key space per database,
     * so a second caller that happened to pick the same pair would block this
     * one for no reason. Nothing else in this product takes an advisory lock
     * today; anything that starts to must not reuse this number.
     */
    private const ATTACH_LOCK = 0x676F6F67;

    /**
     * Every account this admin has attached, oldest first.
     *
     * ⚠️ THE ORDER IS PART OF THE CONTRACT. The settings screen draws one
     * section per account in this order and `tasks:sync-google-calendars
     * --admin=` reports them the same way.
     *
     * @param int $adminId
     * @return Collection<int, GoogleAccount>
     */
    public function allForAdmin(int $adminId): Collection
    {
        if ($adminId <= 0) {
            return new Collection();
        }

        return GoogleAccount::query()->where('user_id', $adminId)->orderBy('id')->get();
    }

    /**
     * One of this admin's accounts, by its own id.
     *
     * ⚠️ THE ONLY WAY A CALLER MAY NAME AN ACCOUNT. An id that does not belong
     * to this admin answers null, the same as an id that does not exist at
     * all — a controller posted an account id from a colleague's session
     * learns nothing from the difference.
     *
     * @param int $adminId
     * @param int $accountId
     * @return GoogleAccount|null
     */
    public function forAdminAccount(int $adminId, int $accountId): ?GoogleAccount
    {
        if ($adminId <= 0 || $accountId <= 0) {
            return null;
        }

        /** @var GoogleAccount|null $account */
        $account = GoogleAccount::query()
            ->where('id', $accountId)
            ->where('user_id', $adminId)
            ->first();

        return $account;
    }

    /**
     * How many accounts this admin already has.
     *
     * ⚠️ WHAT `attach()` CHECKS AGAINST {@see GoogleAccount::MAX_PER_USER}
     * before it writes a NEW row. A reconnect of an account the admin already
     * holds never reaches this check.
     *
     * @param int $adminId
     * @return int
     */
    public function countForAdmin(int $adminId): int
    {
        if ($adminId <= 0) {
            return 0;
        }

        return GoogleAccount::query()->where('user_id', $adminId)->count();
    }

    /**
     * Whether a connect must be refused before any consent is asked for: at the
     * cap AND every held account still live, so nothing behind the button could
     * be a reconnect. See {@see \App\Http\Controllers\GoogleCalendarController::connect()}
     * for why both halves, and why it runs before a nonce is minted.
     *
     * @param int $adminId
     * @return bool
     */
    public function isFull(int $adminId): bool
    {
        return $this->countForAdmin($adminId) >= GoogleAccount::MAX_PER_USER
            && $this->allForAdmin($adminId)->every(static fn (GoogleAccount $account): bool => $account->isUsable());
    }

    /**
     * Turn an authorisation code into an attached account.
     *
     * ⚠️ IDENTITY IS THE PRIMARY CALENDAR'S ID, THE EMAIL — not the admin.
     * Reconnecting the SAME email updates that row in place and keeps its
     * calendars and their `is_shown`: a reader whose refresh token simply
     * expired, or who revoked and re-granted access, is answering the same
     * question again. A DIFFERENT email is a different inbox and ADDS a row
     * instead of overwriting one — its calendars have nothing to do with the
     * other account's.
     *
     * ⚠️ A `''` EMAIL CANNOT BE TOLD APART FROM ANOTHER `''`. A service
     * account, or a grant with no primary calendar at all, always resolves to
     * the empty string, so this reader's single existing email-less row (if
     * one exists) is what such a connect updates — never a second one beside
     * it. The lookup below is one query for both cases: matching on the exact
     * `account_email`, empty string included, is exactly "the same one" for
     * an email-less account too.
     *
     * ⚠️ THE CAP IS CHECKED ONLY WHEN THIS WOULD BE A NEW ROW. A reconnect of
     * an account already counted must never be refused for sitting AT a limit
     * it is already inside.
     *
     * ⚠️ ONE TRANSACTION FOR THE LOOKUP, THE CAP CHECK, THE SAVE AND THE
     * SEEDING — see {@see self::upsertAccount()} for what that transaction
     * does and, just as importantly, does not close. A crash (or another
     * request) landing between `save()` and `seedCalendars()` used to be able
     * to leave an attached account with no calendars at all: a reader who
     * "connected" and had nothing to tick.
     *
     * @param int $adminId
     * @param string $code
     * @param string $redirectUri
     * @return GoogleAccount
     * @throws GoogleAccountLimitReached When this would be a new account and
     *         the admin already holds {@see GoogleAccount::MAX_PER_USER}.
     *         Nothing is written.
     * @throws RuntimeException On anything Google refuses.
     */
    public function attach(int $adminId, string $code, string $redirectUri): GoogleAccount
    {
        if ($adminId <= 0) {
            throw new RuntimeException('No admin to attach an account to');
        }

        $token = GoogleCalendarOAuth::exchangeCode($code, $redirectUri);
        $calendars = GoogleCalendarClient::calendarList($token['access_token']);
        $email = self::primaryEmail($calendars);

        return DB::transaction(function () use ($adminId, $email, $token, $calendars): GoogleAccount {
            // ⚠️ ONE READER'S CONNECTS ARE SERIALISED HERE, AND THIS IS WHAT
            // CLOSES THE CAP RACE the two partial indexes cannot. They enforce
            // "one row per (reader, Google account)" whatever the timing, but
            // {@see GoogleAccount::MAX_PER_USER} is a COUNT, not a key: two
            // simultaneous callbacks for two DIFFERENT new emails would each
            // read four-of-five and each insert, landing the reader on six.
            // An advisory lock is the only thing that can be taken before the
            // row that would collide exists — and `_xact_` is the half that
            // matters, because it is released by the commit or the rollback
            // rather than by a call somebody has to remember to make.
            //
            // ⚠️ IT LOCKS THE READER, NOT THE TABLE. Two different people
            // connecting at the same moment take two different keys and never
            // wait on each other; the lock is held for one HTTP callback, and
            // the Google round-trips it would otherwise span have already
            // happened above.
            DB::statement('SELECT pg_advisory_xact_lock(?, ?)', [self::ATTACH_LOCK, $adminId]);

            $account = $this->upsertAccount($adminId, $email, $token);
            $this->seedCalendars($account, $calendars);

            return $account;
        });
    }

    /**
     * Find-or-create the account row for one (reader, email) pair, racing
     * safely against another callback doing the same thing at the same time.
     *
     * ⚠️ THE TRANSACTION IN attach() DOES NOT SERIALISE THIS BY ITSELF. Two
     * concurrent callbacks for the same reader and the same email — or both
     * with no primary calendar at all — can each run the SELECT below before
     * either has committed a write; under Postgres's default read-committed
     * isolation neither sees the other's row yet. There is no row to lock
     * with `SELECT … FOR UPDATE` at that point, because the row that would
     * collide does not exist until the losing INSERT tries to create it. What
     * actually closes this race is `uq_google_account_user_email` and
     * `uq_google_account_user_no_email` — see the migration — which the
     * database enforces regardless of timing: the second writer's INSERT
     * fails with a unique violation, and the catch below turns that failure
     * into the update it should have been, instead of a 500 or a duplicate
     * row.
     *
     * ⚠️ THE CAP CHECK IS NOT CLOSED THE SAME WAY, BECAUSE IT CANNOT BE.
     * `countForAdmin()` below is a COUNT, not a key: there is no unique index
     * across distinct emails for Postgres to enforce, so two simultaneous
     * connects for two DIFFERENT new emails could each read four-of-five and
     * each insert. What stops that is the `pg_advisory_xact_lock()` taken on
     * the reader in {@see self::attach()} before this method is called — the
     * one lock that can exist before the row that would collide does. Anything
     * that ever calls this method outside that transaction reopens the race.
     *
     * @param int $adminId
     * @param string $email
     * @param array<string, mixed> $token
     * @return GoogleAccount
     * @throws GoogleAccountLimitReached When this would be a new account and
     *         the admin already holds {@see GoogleAccount::MAX_PER_USER}.
     */
    private function upsertAccount(int $adminId, string $email, array $token): GoogleAccount
    {
        /** @var GoogleAccount|null $existing */
        $existing = GoogleAccount::query()
            ->where('user_id', $adminId)
            ->where('account_email', $email)
            ->first();

        if (!$existing instanceof GoogleAccount && $this->countForAdmin($adminId) >= GoogleAccount::MAX_PER_USER) {
            throw new GoogleAccountLimitReached(
                sprintf('Admin %d already holds %d Google account(s)', $adminId, GoogleAccount::MAX_PER_USER)
            );
        }

        $account = $existing ?? new GoogleAccount();

        $attributes = [
            'user_id' => $adminId,
            'account_email' => $email,
            'refresh_token' => $token['refresh_token'],
            'scope' => mb_substr($token['scope'], 0, 255),
            'last_error' => null,
            'last_error_at' => null,
        ];

        try {
            $account->forceFill($attributes)->save();
        } catch (QueryException $e) {
            if (!self::isUniqueViolation($e)) {
                throw $e;
            }

            // The row above did not exist a moment ago and does now: another
            // callback for this same reader and this same email (or both
            // email-less) won the race between our SELECT and our INSERT.
            // Re-read what it wrote and update THAT row instead of failing
            // the connect outright.
            /** @var GoogleAccount $account */
            $account = GoogleAccount::query()
                ->where('user_id', $adminId)
                ->where('account_email', $email)
                ->firstOrFail();

            $account->forceFill($attributes)->save();
        }

        return $account;
    }

    /**
     * Whether a query failure was Postgres refusing a duplicate key.
     *
     * ⚠️ THE ONLY THING upsertAccount() IS ALLOWED TO SWALLOW. Anything else
     * — a dropped connection, a constraint this method knows nothing about —
     * is rethrown as-is; catching every `QueryException` here would turn an
     * unrelated failure into a confusing "reconnect" that never happened.
     *
     * @param QueryException $e
     * @return bool
     */
    private static function isUniqueViolation(QueryException $e): bool
    {
        // Postgres's SQLSTATE for a duplicate key, wherever the driver put
        // it — some report it through getCode(), others only in
        // errorInfo[0]; checking both costs nothing and misses nothing.
        return $e->getCode() === '23505' || ($e->errorInfo[0] ?? null) === '23505';
    }

    /**
     * Forget one account entirely.
     *
     * ⚠️ THE EVENTS GO WITH IT, IN ONE TRANSACTION. There is no hard foreign
     * key on these tables — see the migration — so this is the cascade, and a
     * detach that left the events behind would leave somebody's meetings in
     * the database after they asked for them to be gone.
     *
     * ⚠️ THIS DOES NOT REVOKE THE GRANT AT GOOGLE. Deleting our copy of the
     * refresh token is what we can do; the reader remains in charge of the
     * grant itself, in their own Google account settings, and the settings
     * page says so.
     *
     * @param int $adminId
     * @param int $accountId
     * @return bool Whether there was one.
     */
    public function detach(int $adminId, int $accountId): bool
    {
        $account = $this->forAdminAccount($adminId, $accountId);

        if (!$account instanceof GoogleAccount) {
            return false;
        }

        DB::transaction(function () use ($account): void {
            $this->wipe($account);
            $account->delete();
        });

        return true;
    }

    /**
     * Set which of this admin's calendars, across EVERY account they hold,
     * are drawn.
     *
     * ⚠️ ONE SAVE FOR EVERY ACCOUNT. The posted ids are re-scoped against
     * every account this admin owns, not just one of them — the form has no
     * idea which account a calendar belongs to and does not need to, and a
     * calendar row id from somebody else's account is still refused because
     * it never appears in `$mine` below.
     *
     * ⚠️ THE IDS ARE RE-SCOPED, not trusted. They arrive from a form, and a
     * row id from somebody else's account would otherwise be a one-post way
     * to un-hide a colleague's calendar.
     *
     * @param int $adminId
     * @param array<int, int> $shownIds Row ids of `google_calendars`.
     * @return void
     */
    public function setShown(int $adminId, array $shownIds): void
    {
        $accountIds = $this->allForAdmin($adminId)->pluck('id')->all();

        if ($accountIds === []) {
            return;
        }

        $mine = GoogleCalendar::query()
            ->whereIn('account_id', $accountIds)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $wanted = array_values(array_intersect(
            $mine,
            array_map(static fn ($id): int => (int) $id, $shownIds)
        ));

        GoogleCalendar::query()
            ->whereIn('account_id', $accountIds)
            ->update(['is_shown' => false]);

        if ($wanted !== []) {
            GoogleCalendar::query()
                ->whereIn('account_id', $accountIds)
                ->whereIn('id', $wanted)
                ->update(['is_shown' => true]);
        }

        // ⚠️ AT ONCE, NOT AT THE NEXT SYNC. Un-ticking a calendar is a request
        // to stop seeing it, and a fifteen-minute wait for that to happen reads
        // as the control not working.
        $unwanted = array_values(array_diff($mine, $wanted));

        if ($unwanted !== []) {
            GoogleEvent::query()->whereIn('calendar_id', $unwanted)->delete();
        }
    }

    /**
     * Whether this account is due a sync.
     *
     * ⚠️ THE THROTTLE FOR THE READER'S OWN BUTTON, not for the scheduler. A
     * Refresh that could be held down is a Refresh that can be made to hammer
     * Google on the reader's behalf, and Google answers that with a quota block
     * for the whole instance.
     *
     * ⚠️ FROM THE LAST ATTEMPT, NOT THE LAST SUCCESS: a 429, a 5xx or a
     * timeout writes `last_error_at` and never `last_synced_at`, and the
     * failing case is exactly the one where pressing again makes it worse.
     *
     * @param GoogleAccount $account
     * @param int $seconds
     * @return bool
     */
    public function mayRefresh(GoogleAccount $account, int $seconds = 60): bool
    {
        $since = Carbon::now()->subSeconds($seconds);

        foreach ([$account->last_synced_at, $account->last_error_at] as $at) {
            if ($at instanceof Carbon && !$at->lessThan($since)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Store the calendars an account came back with.
     *
     * @param GoogleAccount $account
     * @param array<int, array<string, mixed>> $items
     * @return void
     */
    private function seedCalendars(GoogleAccount $account, array $items): void
    {
        foreach ($items as $item) {
            $id = (string) ($item['id'] ?? '');

            if ($id === '' || ($item['deleted'] ?? false) === true) {
                continue;
            }

            $existing = GoogleCalendar::query()
                ->where('account_id', $account->id)
                ->where('google_calendar_id', $id)
                ->first();

            if ($existing instanceof GoogleCalendar) {
                continue;
            }

            GoogleCalendar::create([
                'account_id' => $account->id,
                'google_calendar_id' => $id,
                'summary' => mb_substr((string) ($item['summary'] ?? $id), 0, 255),
                'color' => is_string($item['backgroundColor'] ?? null)
                    && preg_match('/^#[0-9a-fA-F]{6}$/', $item['backgroundColor']) === 1
                        ? $item['backgroundColor']
                        : null,
                'is_primary' => ($item['primary'] ?? false) === true,
                // ⚠️ THE PRIMARY IS ON WHATEVER GOOGLE SAYS. A reader who has
                // just connected an account and sees nothing at all has been
                // given a feature that looks broken.
                'is_shown' => ($item['selected'] ?? false) === true || ($item['primary'] ?? false) === true,
            ]);
        }
    }

    /**
     * Delete an account's calendars and every event under them.
     *
     * ⚠️ ITS HIDES GO TOO, AND THAT IS NOT AN OVERSIGHT TO LEAVE FOR LATER.
     * `google_event_hides` has no `account_id` — its key is
     * `(user_id, google_event_id)` — so without this a disconnect leaves a
     * permanent record of which meetings the reader had hidden: nothing else
     * ever collects a hide whose event is gone, and reconnecting the SAME
     * Google account later silently re-applies hides the reader did not ask
     * for this time. The ids are read off `google_events` BEFORE that table
     * is touched, because the row naming which account a hide's event came
     * from is the one about to disappear.
     *
     * ⚠️ ONLY IDS THAT DO NOT SURVIVE UNDER ONE OF THIS READER'S OTHER
     * ACCOUNTS. There is no `account_id` on the hides table to check a
     * survivor against, so this stands in for one: a `google_event_id` still
     * cached under a DIFFERENT account of the SAME reader — the "invited on
     * both my linked addresses" case {@see GoogleCalendarReader::chips()}'s
     * dedupe already has to handle — names a meeting that is still drawn, and
     * a hide the reader set on it must survive this disconnect.
     *
     * @param GoogleAccount $account
     * @return void
     */
    private function wipe(GoogleAccount $account): void
    {
        $eventIds = GoogleEvent::query()
            ->where('account_id', $account->id)
            ->pluck('google_event_id')
            ->unique()
            ->all();

        GoogleEvent::query()->where('account_id', $account->id)->delete();
        GoogleCalendar::query()->where('account_id', $account->id)->delete();

        if ($eventIds === []) {
            return;
        }

        $stillHeld = GoogleEvent::query()
            ->whereIn('google_event_id', $eventIds)
            ->whereIn('account_id', function ($sub) use ($account): void {
                $sub->select('id')
                    ->from('google_accounts')
                    ->where('user_id', $account->user_id);
            })
            ->pluck('google_event_id')
            ->unique()
            ->all();

        $toClear = array_values(array_diff($eventIds, $stillHeld));

        if ($toClear === []) {
            return;
        }

        // ⚠️ `user_id`, NOT `account_id` — the table has no such column.
        // Scoping by the READER, the same posture {@see GoogleEventHides}
        // keeps for every other access check on this table, is what stops
        // this from ever touching a hide belonging to somebody ELSE who
        // happens to have cached the same Google id under their own,
        // unrelated account.
        DB::table('google_event_hides')
            ->where('user_id', $account->user_id)
            ->whereIn('google_event_id', $toClear)
            ->delete();
    }

    /**
     * Which Google account this is, by its primary calendar.
     *
     * A primary calendar's id IS the account's address, which is why no extra
     * scope — no `openid`, no `email` — is asked for just to name it.
     *
     * @param array<int, array<string, mixed>> $calendars
     * @return string
     */
    private static function primaryEmail(array $calendars): string
    {
        foreach ($calendars as $calendar) {
            if (($calendar['primary'] ?? false) === true) {
                return mb_substr((string) ($calendar['id'] ?? ''), 0, 190);
            }
        }

        // A service account, or a reader with no primary calendar at all. The
        // account still works; it just has no address to print.
        return '';
    }
}
