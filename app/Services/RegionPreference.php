<?php

namespace App\Services;

use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Illuminate\Support\Facades\DB;

/**
 * Which day a reader's week starts on, and whether their clock reads 12h or 24h.
 *
 * ⚠️ ONE KEY IN `preferences`, THE SAME HOME {@see AppearancePreference} AND
 * {@see TimezonePreference} USE, FOR THE SAME REASON THEIRS GIVE: there is no
 * migration to deploy (AGENTS.md: no new `users` columns), and neither answer
 * is queried across people — each is read once per request, for the
 * signed-in reader only. `dev-docs/2026-09-25-week-start-and-time-format.md`
 * D4.
 *
 * ⚠️ THREE WEEK STARTS, NOT TWO. Monday, Sunday and Saturday — the set Google
 * Calendar and TickTick offer (plan D1). Monday is the default and today's
 * behaviour (plan D2): there is no "follow the language" for this one, because
 * every shipped locale but `en` is already Monday and `en` alone is ambiguous
 * between US and UK.
 *
 * ⚠️ `auto` FOLLOWS THE LANGUAGE, EVERYWHERE — plan D3, an owner decision:
 * `en` reads 12h and every other shipped locale reads 24h. {@see resolveClock()}
 * is the one function that decides this, mirrored in `packages/core`'s
 * `when/format.ts` `resolveClock()` (P2) so a fixture shared by both proves
 * they agree.
 *
 * ⚠️ RUBBISH READS BACK AS THE DEFAULTS, the same posture every preference in
 * this file's neighbourhood takes: a stored value nothing can parse is "never
 * chosen", not a thrown exception.
 *
 * @package App\Services
 */
class RegionPreference
{
    /** Where this lives in `preferences`. */
    public const SETTING_KEY = 'region';

    public const WEEK_MONDAY = 'monday';
    public const WEEK_SUNDAY = 'sunday';
    public const WEEK_SATURDAY = 'saturday';

    /** The three the screen offers and the request validates, in that order. */
    public const WEEK_STARTS = [self::WEEK_MONDAY, self::WEEK_SUNDAY, self::WEEK_SATURDAY];

    /** Follows the language — the one answer that is not a fixed clock. */
    public const FORMAT_AUTO = 'auto';
    public const FORMAT_24H = '24h';
    public const FORMAT_12H = '12h';

    /** The three the screen offers and the request validates. */
    public const TIME_FORMATS = [self::FORMAT_AUTO, self::FORMAT_24H, self::FORMAT_12H];

    /**
     * The ISO weekday number (1 Monday .. 7 Sunday) each week start answers
     * with — plan D6: "Core counts weekdays ISO: FirstDay = 1 | 6 | 7".
     */
    private const ISO_DAYS = [
        self::WEEK_MONDAY => 1,
        self::WEEK_SATURDAY => 6,
        self::WEEK_SUNDAY => 7,
    ];

    /**
     * Which shipped locales read `auto` as 12h. Everybody else reads 24h —
     * plan D3, stated as a set rather than an `=== 'en'` so a second 12h
     * locale is one entry, not a second branch.
     */
    private const TWELVE_HOUR_LOCALES = ['en'];

    /**
     * Answers already read this request, keyed by user id — the same shape
     * {@see AppearancePreference::$cache} keeps and for the same reason.
     *
     * @var array<int, array{week_start: string, time_format: string}>
     */
    private array $cache = [];

    /**
     * One reader's own resolved language, already read this request, keyed
     * by user id — {@see languageOf()}.
     *
     * @var array<int, string>
     */
    private array $languageCache = [];

    /**
     * One reader's two answers, or the product's own.
     *
     * @param int $userId
     * @return array{week_start: string, time_format: string}
     */
    public function forUser(int $userId): array
    {
        if (isset($this->cache[$userId])) {
            return $this->cache[$userId];
        }

        return $this->cache[$userId] = self::normalize(
            app(TaskPreferences::class)->get($userId, self::SETTING_KEY)
        );
    }

    /**
     * Remember both, together — never one without the other, the same rule
     * {@see AppearancePreference::remember()} follows for its own answers.
     *
     * @param int $userId
     * @param string $weekStart
     * @param string $timeFormat
     * @return bool Whether the write landed.
     */
    public function remember(int $userId, string $weekStart, string $timeFormat): bool
    {
        $answers = self::normalize(['week_start' => $weekStart, 'time_format' => $timeFormat]);

        if (!app(TaskPreferences::class)->put($userId, self::SETTING_KEY, $answers)) {
            return false;
        }

        $this->cache[$userId] = $answers;

        return true;
    }

    /**
     * The ISO weekday (1 Monday .. 7 Sunday) this reader's grids and pickers
     * start on. {@see \App\Services\TaskWeekCloseService} and its neighbours
     * do NOT ask this — plan D13, they stay ISO Monday.
     *
     * @param int $userId
     * @return int
     */
    public function firstDay(int $userId): int
    {
        return self::isoDay($this->forUser($userId)['week_start']);
    }

    /**
     * The same answer as {@see firstDay()}, in CARBON'S OWN day-of-week
     * convention (0 Sunday .. 6 Saturday) rather than ISO — what
     * {@see \App\Services\CalendarWindow} takes, since it stays container-free
     * and asks for the number rather than for this class. Monday and
     * Saturday are the identical digit in both conventions; only Sunday (7
     * in ISO) differs (0 in Carbon's).
     *
     * @param int $userId
     * @return int
     */
    public function carbonFirstDay(int $userId): int
    {
        $iso = $this->firstDay($userId);

        return $iso === 7 ? 0 : $iso;
    }

    /**
     * The ISO weekday (1|6|7) one already-normalized week start answers
     * with — public so a guest render (no row to read) can use it on the
     * default alone, without a query. {@see firstDay()} is the same lookup
     * for a real reader.
     *
     * @param string $weekStart One of {@see WEEK_STARTS}.
     * @return int
     */
    public static function isoDay(string $weekStart): int
    {
        return self::ISO_DAYS[$weekStart] ?? self::ISO_DAYS[self::WEEK_MONDAY];
    }

    /**
     * The resolved clock this reader's labels are drawn in.
     *
     * ⚠️ THIS READER'S OWN LANGUAGE, NOT THE AMBIENT REQUEST LOCALE. The two
     * agree for the common case — a signed-in reader viewing their own
     * page — but not always: a mail or push job passes the RECIPIENT here
     * (plan D11), who is never the request's own locale, and a profile save
     * that just moved `language_preference` in this same request must answer
     * with the NEW language before the browser is told to reload — the
     * ambient locale `SetUserLocale` resolved at the top of the request is
     * already stale by then. {@see \App\Support\Locales::forPerson()} is the
     * same resolution `Api\ProfileController::drawn()` computes for its own
     * `locale` key, reused here rather than re-derived.
     *
     * @param int $userId
     * @return string `24h` or `12h`.
     */
    public function clock(int $userId): string
    {
        return self::resolveClock($this->forUser($userId)['time_format'], $this->languageOf($userId));
    }

    /**
     * This reader's own resolved language — their `language_preference`, or
     * their default workspace's, or the installation's. A plain column read,
     * memoised per request the same way {@see forUser()} is: {@see clock()}
     * is drawn once per label in a loop (a calendar's hour gutter, a
     * timeline), and this is one indexed lookup, not one per label.
     *
     * @param int $userId
     * @return string A tag this application actually ships.
     */
    private function languageOf(int $userId): string
    {
        if (isset($this->languageCache[$userId])) {
            return $this->languageCache[$userId];
        }

        $preference = DB::table('users')->where('id', $userId)->value('language_preference');

        return $this->languageCache[$userId] = Locales::forPerson($preference, DefaultWorkspace::for($userId));
    }

    /**
     * `auto` resolved against a locale — the one function `packages/core`'s
     * `when/format.ts` `resolveClock()` mirrors, so a fixture shared by both
     * proves they agree (plan D6).
     *
     * @param string $format `auto`, `24h` or `12h`.
     * @param string $locale
     * @return string `24h` or `12h`.
     */
    public static function resolveClock(string $format, string $locale): string
    {
        if ($format === self::FORMAT_12H) {
            return '12h';
        }

        if ($format === self::FORMAT_24H) {
            return '24h';
        }

        $language = strtolower(substr($locale, 0, 2));

        return in_array($language, self::TWELVE_HOUR_LOCALES, true) ? '12h' : '24h';
    }

    /**
     * Coerce anything at all into two answers — pure, and public because it
     * is the part worth testing, the same shape {@see AppearancePreference::normalize()}
     * takes.
     *
     * @param mixed $stored
     * @return array{week_start: string, time_format: string}
     */
    public static function normalize($stored): array
    {
        if (is_string($stored)) {
            $stored = json_decode($stored, true);
        }

        if (!is_array($stored)) {
            $stored = [];
        }

        $weekStart = $stored['week_start'] ?? null;
        $timeFormat = $stored['time_format'] ?? null;

        return [
            'week_start' => in_array($weekStart, self::WEEK_STARTS, true) ? $weekStart : self::WEEK_MONDAY,
            'time_format' => in_array($timeFormat, self::TIME_FORMATS, true) ? $timeFormat : self::FORMAT_AUTO,
        ];
    }
}
