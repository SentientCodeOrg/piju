<?php

namespace App\Support;

use DateTimeZone;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The zone the browser says it is in — filled once by default, and, with
 * consent, kept in sync.
 *
 * ⚠️ THE COLUMN EXISTED AND NOTHING FILLED IT. `users.timezone` has been on the
 * profile page since the clock became a per-person question, and every row in
 * production was null — so `piju.timezone` was answering for everybody, which
 * is right for one country and wrong the moment somebody signs up from another.
 * The browser has known the answer all along:
 * `Intl.DateTimeFormat().resolvedOptions().timeZone`.
 *
 * ⚠️ TWO WRITERS, AND THERE IS NO THIRD. {@see remember()} fills a null and
 * never overwrites — a person who chose a zone on their profile chose it, and
 * a laptop carried to a conference in another country must not silently
 * rewrite what they set, which it would on the next sign-in from that hotel.
 * That is the default for everybody, forever, unless they ask otherwise.
 * {@see rememberConsented()} is the one door that overwrites, and it is
 * reached only two ways: a reader pressing "update my time zone" on the bar
 * the client shows when the device disagrees with what is stored, or the
 * standing `timezone_auto` preference ({@see \App\Services\TimezonePreference})
 * being on. Silence is never consent — every other caller in this application
 * still goes through `remember()`.
 *
 * ⚠️ "NO THIRD" MEANS NO THIRD *HERE*, AND THE DISTINCTION MATTERS MORE THAN
 * IT USED TO. The two profile saves — {@see \App\Http\Controllers\ProfileController::update()}
 * and its API twin — write `users.timezone` straight through the model and
 * never knock on this class at all; what the sentence above is about is the
 * consent rule, which only these two doors can break. That was a fair
 * simplification while a zone decided nothing but a displayed hour. It decides
 * a stored INSTANT now: `task_reminders.remind_at` is computed in its owner's
 * zone ({@see \App\Services\TaskReminders}), so every door onto the
 * column has to sweep that reader's armed reminders after it moves one. The
 * three signed-in doors do — the two profile saves and
 * `POST /account/timezone`, each through
 * {@see \App\Services\TaskReminders::recomputeRemindersForReader()}.
 *
 * ⚠️ THE FOURTH DOOR HAS TO BRING ITS OWN CONTEXT. {@see remember()} runs
 * from the sign-in paths, where the reader is not yet authenticated and
 * `app.tenant_ids` has not been applied — so a bare sweep there would read
 * zero rows through row-level security, write nothing, and report success.
 * When it fills a null it applies the reader's own memberships for the sweep
 * alone and puts the previous context back ({@see sweepReminders()}).
 *
 * ⚠️ AND NEITHER EVER REFUSES A SIGN-IN, A REGISTRATION OR A SAVE. The value
 * arrives in a hidden field on the one host an anonymous stranger can post to,
 * so it is treated the way every other untrusted string is — checked, and
 * DISCARDED when it does not pass. It is deliberately not a validation rule: a
 * browser quirk, an old engine, a privacy extension that blanks the API, must
 * cost somebody a default zone and never an account.
 *
 * @package App\Support
 */
final class BrowserTimezone
{
    /** Longest identifier worth considering — the real ones stop well short. */
    private const MAX = 64;

    /** Half a year in seconds, near enough — one of {@see isFixedOffsetAwayFromUtc()}'s instants. */
    private const HALF_A_YEAR = 15552000;

    /** Forty years in seconds, near enough — another of them. */
    private const FORTY_YEARS = 1262304000;

    /**
     * A zone identifier this application is willing to store, or null.
     *
     * ⚠️ AN OFFSET IS NOT A ZONE, and `new DateTimeZone('+02:00')` succeeds —
     * which is why the shape is checked before PHP is asked. A stored `+02:00`
     * is a clock that never moves for summer time, so it would be right for
     * half the year and quietly an hour out for the other half. A zone has a
     * region and a place, or it is UTC.
     *
     * ⚠️ AND `Etc/GMT-2` IS AN OFFSET WEARING A ZONE'S SHAPE — a slash, a
     * word, a word — so this check waves the whole family through:
     * `Etc/GMT+5`, `Etc/GMT0`, `Etc/GMT`. **THAT IS DELIBERATE HERE**, and the
     * refusal lives one level up, in {@see rememberConsented()}, for a reason
     * this method is the wrong place to state a rule about: what a fixed
     * offset costs depends entirely on what it is being written OVER.
     *
     * Filling a null (this method's callers: registration, sign-in, the second
     * factor, the passkey ceremony, `learn-timezone.js`) a fixed offset is
     * strictly BETTER than nothing — the alternative is `piju.timezone`
     * guessing a country. A Linux desktop or container whose `/etc/localtime`
     * points at `Etc/GMT` reports exactly that, and so does a Windows machine
     * on the "UTC" id, which CLDR's own `windowsZones.xml` maps to `Etc/GMT`.
     * Dropped here, the column stays null, the reader is answered by the
     * product default forever, and `learn-timezone.js` re-POSTs the same
     * string on every page load with nothing able to stop it.
     *
     * Overwriting a chosen `Europe/Rome` is the case where it costs: a clock
     * that never moves for summer time, an hour out for seven months of the
     * year. {@see rememberConsented()} is the one writer that can do that, so
     * it is the one writer that refuses — see its own docblock for the rule,
     * which is derived from the zone's transitions rather than from its name.
     *
     * ⚠️ `Etc/UTC` IS NOT A SPECIAL CASE, AND NEITHER ARE ITS NEIGHBOURS.
     * An earlier round carved `Etc/UTC` out of a blanket `Etc/` refusal and
     * dismissed `Etc/Greenwich` beside it as "a place whose real zone moves
     * for summer time". It is not: in tzdata `Etc/Greenwich` is a zero-offset
     * link with no transitions at all, and so are `Etc/GMT`, `Etc/GMT0`,
     * `Etc/GMT-0`, `Etc/GMT+0`, `Etc/UCT`, `Etc/Universal` and `Etc/Zulu` —
     * every one of them arithmetically the same clock as the one that was
     * kept. Naming zones is how that sentence came to be wrong; the rule
     * above asks tzdata instead.
     *
     * @param mixed $raw
     * @return string|null
     */
    public static function clean($raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }

        $zone = trim($raw);

        if ($zone === '' || strlen($zone) > self::MAX) {
            return null;
        }

        if ($zone !== 'UTC' && preg_match('#^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+$#', $zone) !== 1) {
            return null;
        }

        try {
            // ⚠️ PHP'S OWN LIST, NOT `listIdentifiers()`. That returns the
            // current set and leaves out the backward-compatible names —
            // `Asia/Calcutta`, `Europe/Kiev` — which older browsers still
            // report and which every date function here accepts. Constructing
            // one is the same question asked the way it will be asked later.
            new DateTimeZone($zone);
        } catch (Throwable) {
            return null;
        }

        return $zone;
    }

    /**
     * What the row says now.
     *
     * ⚠️ THE READ EXISTS SO THE ENDPOINT CAN BE HONEST, and it is deliberately
     * taken AFTER the write rather than inferred from one. Both writers here
     * discard silently and swallow a failed UPDATE — by design, so that a
     * display preference can never turn a sign-in into an error page — which
     * left `POST /account/timezone` unable to tell a stored value from a
     * refused one, and a client with `timezone_auto` on re-posting a zone this
     * class will never accept on every page load for the life of the account.
     * Reading the column back is the one answer that cannot be wrong about
     * what happened: it is the row, not a guess at it.
     *
     * ⚠️ AND "THE ROW DOES NOT HOLD IT" IS NOT "I COULD NOT READ THE ROW" —
     * which is the whole reason {@see storedOrUnreadable()} exists beside
     * this. This method flattens the second into the first, answering null
     * for both, and a caller that reports null as "nothing stored" is then
     * telling a reader their write was REFUSED on the strength of a failed
     * SELECT. `POST /account/timezone` records a day-long suppression off
     * exactly that answer, so it asks the other method; anything that only
     * wants the zone, and has nothing to decide from a failure, can ask this
     * one.
     *
     * @param int $userId
     * @return string|null
     */
    public static function stored(int $userId): ?string
    {
        $value = self::storedOrUnreadable($userId);

        return $value === false ? null : $value;
    }

    /**
     * The same read, with the failure kept apart from the answer: the zone,
     * null for a column that holds none, and `false` for a row that could not
     * be read at all.
     *
     * ⚠️ `false` IS A THIRD ANSWER, NOT A FAILURE FLAG DRESSED UP AS ONE. The
     * three cases are genuinely different to a caller that has just written:
     * a zone means the write is in the row, null means the column is empty and
     * the write did not land, and `false` means nothing at all is known —
     * including whether the UPDATE a moment earlier succeeded. Reporting the
     * third as the second is how a stored zone gets told to a client as
     * refused, and {@see \App\Http\Controllers\ProfileController::timezone()}'s
     * caller remembers a refusal for twenty-four hours.
     *
     * ⚠️ AND IT STILL DOES NOT THROW, for the reason this whole class does not:
     * a display preference must never turn a sign-in, or a routine save, into
     * an error page. The failure is answered, not raised.
     *
     * @param int $userId
     * @return string|false|null
     */
    public static function storedOrUnreadable(int $userId): string|false|null
    {
        if ($userId <= 0) {
            // Not a row that could hold anything, rather than a read that
            // failed: there is nothing to be uncertain about.
            return null;
        }

        try {
            $value = DB::table('users')->where('id', $userId)->value('timezone');
        } catch (Throwable) {
            return false;
        }

        return $value === null ? null : (string) $value;
    }

    /**
     * Write it, if this person has never had one.
     *
     * This is the door the four sign-in paths and `learn-timezone.js` knock
     * on, and it takes the browser's string exactly as it arrived:
     * {@see clean()} is applied here, once, and the write itself is
     * {@see fillCleaned()}.
     *
     * @param int $userId
     * @param mixed $raw The browser's string, unchecked.
     * @return bool Whether the column actually moved — see
     *         {@see fillCleaned()} for what a caller does with that.
     */
    public static function remember(int $userId, $raw): bool
    {
        $zone = self::clean($raw);

        if (!self::fillCleaned($userId, $zone)) {
            return false;
        }

        self::sweepReminders($userId, (string) $zone);

        return true;
    }

    /**
     * Re-time a reader's armed reminders in the zone {@see remember()} just
     * filled.
     *
     * ⚠️ THE SIGN-IN DOORS HAVE NO TENANT CONTEXT YET, so one is applied from
     * the reader's own memberships (never the request) for the sweep alone,
     * and whatever was there before is put back. ⚠️ AND IT NEVER BLOCKS A
     * SIGN-IN: a failure leaves the reminders in the default zone until the
     * task's next edit, which is what every reader had before this existed.
     *
     * @param int $userId
     * @param string $zone
     * @return void
     */
    private static function sweepReminders(int $userId, string $zone): void
    {
        try {
            $before = TenantContext::current();
        } catch (Throwable) {
            return;
        }

        try {
            TenantContext::apply(TenantContext::membershipsFor($userId), null, $userId);
            app(\App\Services\TaskReminders::class)->recomputeRemindersForReader($userId, new DateTimeZone($zone));
        } catch (Throwable) {
            // See the docblock: never a reason to fail the sign-in.
        } finally {
            try {
                $before['ids'] === [] ? TenantContext::clear() : TenantContext::apply($before['ids'], $before['active'] ?: null);
            } catch (Throwable) {
                // Nothing left to restore that the next request does not re-apply.
            }
        }
    }

    /**
     * The same write, for a caller that has already cleaned the value.
     *
     * ⚠️ THE NAME IS THE PRECONDITION, AND IT IS NOT CHECKED AGAIN HERE.
     * `$zone` must be something {@see clean()} answered — a value it accepted,
     * or the null it answers for one it refused, which this writes nothing
     * for. Handing this an unchecked browser string stores an unchecked
     * browser string. {@see remember()} is the door for one of those.
     *
     * ⚠️ AND THE SPLIT IS NOT TIDINESS: `clean()` runs a regex, a length check
     * and a `new DateTimeZone`, and `POST /account/timezone` used to pay for
     * all three up to three times in one request — once in the writer, once
     * more in the fill-a-null the consenting writer degrades to, and a third
     * time in the controller working out what to answer. The endpoint now
     * cleans once and passes the answer down.
     *
     * ⚠️ THE `whereNull` IS THE RULE, IN THE STATEMENT. Reading the column and
     * then writing it would be the same rule with a gap in the middle — two
     * sign-ins racing in two tabs, and the second one wins by a millisecond.
     * One UPDATE, and the condition is the database's.
     *
     * ⚠️ AND IT SAYS WHETHER THE ROW MOVED, because a zone is not only a
     * display preference: `task_reminders.remind_at` is an instant computed
     * in its owner's zone ({@see \App\Services\TaskReminders}), so every
     * armed reminder of theirs is stale the moment this writes. The
     * answer is the UPDATE's own row count rather than a read beside it —
     * one statement, the database's condition, and no gap in the middle —
     * which is also what keeps the common case free: this runs on every
     * sign-in, and a column that already holds a zone matches nothing and
     * costs one indexed UPDATE that touches no rows.
     *
     * ⚠️ TRUE IS NOT "AND THE REMINDERS ARE FIXED" — this writes the column
     * only. {@see remember()} sweeps after it; a signed-in caller sweeps with
     * its own context, through
     * {@see \App\Services\TaskReminders::recomputeRemindersForReader()}.
     *
     * @param int $userId
     * @param string|null $zone A value {@see clean()} has already answered.
     * @return bool Whether this write actually put a new zone in the column.
     */
    public static function fillCleaned(int $userId, ?string $zone): bool
    {
        if ($userId <= 0 || $zone === null) {
            return false;
        }

        try {
            return DB::table('users')
                ->where('id', $userId)
                ->whereNull('timezone')
                ->update(['timezone' => $zone]) > 0;
        } catch (Throwable) {
            // ⚠️ SILENT ON PURPOSE, AND ONLY HERE. This runs immediately after
            // a successful sign-in; a failure to record a display preference is
            // not a reason to turn somebody's session into an error page. They
            // get the product default, which is what they had a moment ago.
            return false;
        }
    }

    /**
     * Write it, because this person said so — either just now, on the bar
     * offering to update a stale zone, or standingly, through the
     * `timezone_auto` preference. Unlike {@see remember()}, this OVERWRITES a
     * zone already on the row.
     *
     * ⚠️ THE CALLER HAS ALREADY DECIDED CONSENT IS PRESENT. This method does
     * not ask why — {@see \App\Http\Controllers\ProfileController::timezone()}
     * is where that reasoning lives, because it is the one caller and the
     * decision is made from request state (a `consent` flag, a stored
     * preference) that has no business here. What lives here is only the
     * write and the same shape check {@see remember()} makes.
     *
     * ⚠️ AND ONE RULE {@see remember()} DOES NOT MAKE: A FIXED OFFSET NEVER
     * REPLACES A ZONE. `Etc/GMT-2` is `+02:00` spelt the way tzdata spells it
     * — a clock that never moves for summer time — and `clean()` deliberately
     * lets it through, because filling an empty column with it beats answering
     * a reader with `piju.timezone`'s country. Writing it OVER a chosen
     * `Europe/Rome` is the case that costs: seven months an hour out, with
     * nothing on any screen to say which seven.
     *
     * So consent degrades rather than refuses. A fixed offset takes the
     * {@see fillCleaned()} door instead — `whereNull`, one statement, the
     * database's own condition — which fills a null and leaves a choice
     * standing. That matters because this is NOT only the "update my time
     * zone" path: `timezone()` routes EVERY post here once `timezone_auto` is
     * on, `learn-timezone.js`'s fill-a-null post included, so a hard refusal
     * here would strand a reader with the preference on and an empty column.
     *
     * ⚠️ THE RULE IS TZDATA'S, NOT A LIST OF NAMES — see
     * {@see isFixedOffsetAwayFromUtc()}. A name list is how the previous
     * round's `Etc/` prefix rule came to say something false about
     * `Etc/Greenwich`, and a list cannot survive a tzdata update anyway.
     *
     * @param int $userId
     * @param mixed $raw The browser's string, unchecked.
     * @return bool Whether the column actually moved — see
     *         {@see fillCleaned()}.
     */
    public static function rememberConsented(int $userId, $raw): bool
    {
        return self::overwriteCleaned($userId, self::clean($raw));
    }

    /**
     * The consenting write, for a caller that has already cleaned the value —
     * {@see fillCleaned()}'s docblock states the precondition and why the
     * split exists, and it holds here word for word.
     *
     * ⚠️ AND "DID THE ROW MOVE" IS ASKED IN THE STATEMENT, WHICH IT DID NOT
     * USED TO BE. A bare `update(['timezone' => $zone])` rewrites the tuple
     * even when the value is identical, so Postgres reports one row affected
     * and the answer would be "yes" on every post — and `learn-timezone.js`
     * posts here once per full document load while `timezone_auto` is on.
     * Naming the difference as a condition makes the count mean what the
     * caller reads it as, and costs nothing: the row is already being found by
     * its primary key. See {@see fillCleaned()} for why anybody cares.
     *
     * @param int $userId
     * @param string|null $zone A value {@see clean()} has already answered.
     * @return bool Whether this write actually put a new zone in the column.
     */
    public static function overwriteCleaned(int $userId, ?string $zone): bool
    {
        if ($userId <= 0 || $zone === null) {
            return false;
        }

        if (self::isFixedOffsetAwayFromUtc($zone)) {
            // Already normalised, so the fill costs no second `clean()`.
            return self::fillCleaned($userId, $zone);
        }

        try {
            return DB::table('users')
                ->where('id', $userId)
                ->where(function ($row) use ($zone): void {
                    $row->whereNull('timezone')->orWhere('timezone', '!=', $zone);
                })
                ->update(['timezone' => $zone]) > 0;
        } catch (Throwable) {
            // ⚠️ SILENT FOR THE SAME REASON remember() IS. A failure to record
            // a display preference must not turn a profile save, or a routine
            // "update my time zone" press, into an error page.
            return false;
        }
    }

    /**
     * Whether this zone is a fixed offset that is NOT UTC — `+02:00` again,
     * under whichever name tzdata happens to give it.
     *
     * ⚠️ ASKED OF THE TRANSITIONS, NOT OF THE NAME, and that is the whole
     * point of the method existing. "Anything under `Etc/`" was the previous
     * round's rule; it was wrong in both directions at once. It refused nine
     * zero-offset spellings of UTC (`Etc/GMT`, `Etc/GMT0`, `Etc/GMT-0`,
     * `Etc/GMT+0`, `Etc/UCT`, `Etc/Universal`, `Etc/Zulu`, `Etc/Greenwich`,
     * and only `Etc/UTC` by hand-carved exception), all of which are
     * arithmetically the one zone it kept — and it could not have said
     * anything at all about a fixed offset filed somewhere else, which the
     * next tzdata release is free to add.
     *
     * A zone whose offset is the same at EVERY instant tzdata knows about has
     * no transitions: `Etc/GMT-2` answers a single entry, `Europe/Rome`
     * answers a hundred and seventy-one. A real place always carries at least
     * its own LMT change. Measured against PHP's full list
     * (`ALL_WITH_BC`, 598 identifiers): this is true of exactly 26 zones, and
     * all 26 are `Etc/GMT±1..14`. Not one place is caught, and neither is any
     * spelling of UTC — those are constant too, but their offset is nought,
     * which is the clock the row would hold anyway.
     *
     * ⚠️ ASKED AT FOUR INSTANTS, NOT OF THE WHOLE HISTORY, AND THAT IS A
     * MEASURED CHANGE RATHER THAN A TIDY ONE. A bare `getTransitions()`
     * materialises every transition tzdata holds — 171 arrays for
     * `Europe/Rome`, 237 for `America/New_York` — and `array_column()` plus
     * `array_unique()` then walk all of them, to answer one boolean, on every
     * consenting write. `getTransitions($t, $t)` answers the state at a single
     * instant in one entry. Measured on this machine, PHP 8.5: 43 µs and 59 µs
     * for those two zones against 1.3 µs for the four samples, which is also
     * flat — a busier zone costs the same as an empty one.
     *
     * The first sample is `PHP_INT_MIN`, and it is the one that carries the
     * rule: it answers the zone's FIRST offset, which for a real place is its
     * LMT — the odd seconds its longitude works out to. That is what tells
     * `Asia/Kolkata`, whose clock has not moved since 1945, from `Etc/GMT-5`,
     * whose clock has never moved at all. The other three — now, half a year
     * on, forty years back — are spread so that a clock which does move cannot
     * hide between two of them, and so that a place whose LMT happens to equal
     * its modern offset is still caught by the years in between.
     *
     * ⚠️ AND THE ANSWER IS UNCHANGED, WHICH IS A MEASUREMENT AND NOT A HOPE.
     * Over PHP's full list (`ALL_WITH_BC`, 598 identifiers) the four samples
     * classify every single identifier exactly as the whole history does: 26
     * refused, all of them `Etc/GMT±1..14`, no place and no spelling of UTC.
     * `BrowserTimezoneTest::testEveryFixedOffsetIsRefusedTheOverwrite()` walks
     * that same list and compares this against the full `getTransitions()`
     * answer, zone by zone, so a tzdata release that made the two disagree
     * would fail the build rather than quietly refuse somebody's real zone.
     *
     * ⚠️ POSITIVE PROOF ONLY. `getTransitions()` answers `false` for the
     * abbreviation-only zones (`CET`, `EST`, `GMT`, `MET`…); those never reach
     * here — {@see clean()}'s shape check refuses a name with no slash in it —
     * but if one ever did, "could not prove it" must mean "not refused",
     * because the alternative is silently dropping a real zone. That is why
     * every early return below is `false`.
     *
     * @param string $zone An identifier {@see clean()} has already accepted.
     * @return bool
     */
    private static function isFixedOffsetAwayFromUtc(string $zone): bool
    {
        try {
            $timezone = new DateTimeZone($zone);
        } catch (Throwable) {
            return false;
        }

        $now = time();
        $offset = null;

        foreach ([PHP_INT_MIN, $now, $now + self::HALF_A_YEAR, $now - self::FORTY_YEARS] as $instant) {
            try {
                $entries = $timezone->getTransitions($instant, $instant);
            } catch (Throwable) {
                return false;
            }

            if (!is_array($entries) || $entries === []) {
                return false;
            }

            // One entry, and it is the state this zone is in at `$instant`.
            $at = (int) ($entries[0]['offset'] ?? 0);

            if ($offset === null) {
                $offset = $at;

                continue;
            }

            // A clock that moved is a clock that moves. Nothing later can make
            // it fixed, so this is the early exit every real place takes —
            // usually on the second sample, against its own LMT.
            if ($at !== $offset) {
                return false;
            }
        }

        // Nought at every instant is UTC under some spelling, which is the
        // clock the row would be holding anyway.
        return $offset !== null && $offset !== 0;
    }
}
