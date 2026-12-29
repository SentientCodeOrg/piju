<?php
/**
 * Formatting utilities class.
 * Consolidates number, currency, and date formatting functions into a static class.
 *
 * @package SentientOS\Core
 */

namespace App\Support;

use DateTime;
use DateTimeInterface;
use App\Contracts\HostClock;
use App\Services\RegionPreference;
use DateTimeZone;
use Exception;

class Formatter
{
    /**
     * Prevent instantiation
     */
    private function __construct() {}

    /**
     * The signed-in reader's id, or null for nobody — the same guard
     * {@see readerTimezone()} states in full: a console command, a queued job
     * or a bare container has no auth binding, and `auth()` throws resolving
     * it before `auth()->id()` ever runs.
     *
     * @return int|null
     */
    private static function currentUserId(): ?int
    {
        try {
            return (int) (auth()->id() ?? 0);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * The clock format a caller with no explicit reader falls back to: the
     * signed-in one, or `auto` resolved against the current locale for
     * everybody else — a console command, a queued job, a guest.
     *
     * @param int|null $userId
     * @return string `24h` or `12h`.
     */
    private static function resolveFormatFor(?int $userId): string
    {
        $userId ??= self::currentUserId();

        if ($userId !== null && $userId > 0) {
            return app(RegionPreference::class)->clock($userId);
        }

        return RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, (string) self::currentLocale());
    }

    /**
     * The same guard {@see currentUserId()} states in full, for
     * `app()->getLocale()`: a bare `Illuminate\Container\Container` — as
     * several unit tests over other services in this product construct,
     * {@see \App\Services\TaskDayCloseService}'s own docblock names one —
     * has no `getLocale()` method at all, and calling it throws before this
     * class ever gets an answer. `'en'` is the product's own shipped default.
     *
     * @return string
     */
    private static function currentLocale(): string
    {
        try {
            return (string) app()->getLocale();
        } catch (\Throwable) {
            return 'en';
        }
    }

    /**
     * A stored `H:i` as this reader's clock — plan D9: a 12h label reads
     * `1:30 PM`, `00:00` reads `12:00 AM`, `12:00` reads `12:00 PM`. Latin
     * am/pm, no `Intl`; `packages/core`'s `when/format.ts` `clockLabel()`
     * mirrors this exactly, and a fixture shared by both (P2) proves it.
     *
     * @param string|null $hhmm
     * @param int|null $userId Null means the signed-in reader — see
     *        {@see resolveFormatFor()}. {@see clockFor()} is for a public
     *        controller, which must never read the signed-in viewer's clock
     *        (plan D11).
     * @return string
     */
    public static function clock(?string $hhmm, ?int $userId = null): string
    {
        return self::formatClock($hhmm, self::resolveFormatFor($userId));
    }

    /**
     * The pure half of {@see clock()} — no container, no `auth()` — for a
     * caller that already knows the clock and must stay container-free
     * itself, such as {@see \App\Services\TodayPlanCard}, which unit tests
     * construct with a bare `PHPUnit\Framework\TestCase`. The same pairing
     * {@see hourWith()} is to {@see hour()}.
     *
     * @param string|null $hhmm
     * @param string $clock `24h` or `12h`.
     * @return string
     */
    public static function clockWith(?string $hhmm, string $clock): string
    {
        return self::formatClock($hhmm, $clock);
    }

    /**
     * The same label, resolved against a LOCALE rather than a reader — plan
     * D11: a public page (`/p/*`, `public/board/*`) has no signed-in viewer
     * and must not vary by who happens to be looking, so this always resolves
     * `auto` rather than reading anybody's stored preference.
     *
     * @param string|null $hhmm
     * @param string $locale
     * @return string
     */
    public static function clockFor(?string $hhmm, string $locale): string
    {
        return self::formatClock($hhmm, RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, $locale));
    }

    /**
     * A day in the reader's language AND ITS word order: "Thursday 15 October",
     * "Donnerstag, 15. Oktober", "10月15日木曜日"; `$short` is "Thu 15 Oct".
     *
     * ⚠️ A CLDR SKELETON, NOT A CARBON PATTERN: `translatedFormat('l j F')` translates
     * the words and keeps the English order, which is wrong for de, ja, ko, zh and hu.
     * English stays day-first (`en_GB`), as the rest of the product writes it.
     *
     * @param DateTimeInterface $day The instant, in the zone it should read in.
     * @param bool $short Weekday and month abbreviated.
     * @return string
     */
    public static function longDay(DateTimeInterface $day, bool $short = false): string
    {
        $locale = self::currentLocale();
        $locale = $locale === 'en' ? 'en_GB' : $locale;

        try {
            $pattern = (new \IntlDatePatternGenerator($locale))->getBestPattern($short ? 'EEEdMMM' : 'EEEEdMMMM');
            $said = (new \IntlDateFormatter($locale, \IntlDateFormatter::NONE, \IntlDateFormatter::NONE, $day->getTimezone(), null, $pattern))->format($day);
        } catch (\Throwable) {
            $said = false;
        }

        return is_string($said) ? $said : \Carbon\Carbon::parse($day)->translatedFormat($short ? 'D j M' : 'l j F');
    }

    /**
     * An hour alone (0-23), as this reader's clock draws it: `09:00` at 24h,
     * `9 AM` at 12h — no minutes, because the callers this exists for (a
     * calendar's hour gutter) draw one label per hour line rather than per
     * instant.
     *
     * @param int $h
     * @param int|null $userId Null means the signed-in reader.
     * @return string
     */
    public static function hour(int $h, ?int $userId = null): string
    {
        return self::hourWith($h, self::resolveFormatFor($userId));
    }

    /**
     * The pure half of {@see hour()} — no container, no `auth()` — for a
     * caller that already knows the clock and must stay container-free
     * itself, such as {@see \App\Services\DayAgenda}'s hour gutter, which
     * unit tests construct with a bare `PHPUnit\Framework\TestCase`.
     *
     * @param int $h
     * @param string $clock `24h` or `12h`.
     * @return string
     */
    public static function hourWith(int $h, string $clock): string
    {
        if ($clock === RegionPreference::FORMAT_24H) {
            return sprintf('%02d:00', $h);
        }

        [$h12, $period] = self::twelveHour($h);

        return $h12 . ' ' . $period;
    }

    /**
     * A stored INSTANT (not an `H:i` string), drawn as this reader's clock
     * label in one call: {@see readerTimezone()} converts it and
     * {@see clock()} draws it, so a caller with a `DateTimeInterface` never
     * has to spell `->format('H:i')` itself (P3 guard §8: that argument is a
     * hit everywhere except here).
     *
     * @param \DateTimeInterface|string|int|null $when
     * @param int|null $userId Null means the signed-in reader.
     * @return string '' when there is nothing to draw.
     */
    public static function clockOf($when, ?int $userId = null): string
    {
        $resolved = self::resolveToUserTimezone($when);

        return $resolved === null ? '' : self::clock($resolved->format('H:i'), $userId);
    }

    /**
     * A date and clock label together, resolved against a LOCALE rather than
     * a reader — plan D11, for the same reason {@see clockFor()} exists: a
     * public controller (`NoteShareController::payload()`,
     * `PublicNoteController::forStrangers()`) must never print the
     * signed-in viewer's own clock preference on a page describing a
     * published artefact.
     *
     * @param \DateTimeInterface|string|int|null $when
     * @param string $locale
     * @return string|null Null when there is nothing to draw.
     */
    public static function whenFor($when, string $locale): ?string
    {
        $resolved = self::resolveToUserTimezone($when);

        if ($resolved === null) {
            return null;
        }

        return $resolved->format('d/m/Y') . ' ' . self::clockFor($resolved->format('H:i'), $locale);
    }

    /**
     * The one implementation behind {@see clock()} and {@see clockFor()}.
     *
     * @param string|null $hhmm
     * @param string $format `24h` or `12h`.
     * @return string
     */
    private static function formatClock(?string $hhmm, string $format): string
    {
        if ($hhmm === null || $hhmm === '' || !preg_match('/^(\d{1,2}):(\d{2})/', $hhmm, $m)) {
            return (string) $hhmm;
        }

        $h = (int) $m[1];
        $min = (int) $m[2];

        if ($format === RegionPreference::FORMAT_24H) {
            return sprintf('%02d:%02d', $h, $min);
        }

        [$h12, $period] = self::twelveHour($h);

        return sprintf('%d:%02d %s', $h12, $min, $period);
    }

    /**
     * A 24h hour split into its 12h number and period — `0` and `12` both
     * read `12`, everything else is `$h % 12`.
     *
     * @param int $h
     * @return array{0: int, 1: string}
     */
    private static function twelveHour(int $h): array
    {
        $period = $h < 12 ? 'AM' : 'PM';
        $h12 = $h % 12;

        return [$h12 === 0 ? 12 : $h12, $period];
    }

    /**
     * Format a number according to system settings
     *
     * @param float $number Number to format
     * @param int $decimals Number of decimal places (default: 2)
     * @return string Formatted number
     */
    public static function number(float $number, int $decimals = 2): string
    {
        $decimalSeparator = Settings::get('system_decimal_separator', ',');
        $thousandsSeparator = Settings::get('system_thousands_separator', '.');

        return number_format($number, $decimals, $decimalSeparator, $thousandsSeparator);
    }

    /**
     * Format a currency value according to system settings
     *
     * @param float $amount Amount to format
     * @param string|null $currency Currency code (uses system default if null)
     * @param int $decimals Number of decimal places (default: 2)
     * @return string Formatted currency
     */
    public static function currency(float $amount, ?string $currency = null, int $decimals = 2): string
    {
        if ($currency === null) {
            $currency = Settings::get('system_currency', 'EUR');
        }
        $currency = strtoupper($currency);

        $formattedNumber = self::number($amount, $decimals);

        // Currency symbols map
        $currencySymbols = [
            'EUR' => '€',
            'USD' => '$',
            'GBP' => '£',
            'CHF' => 'Fr',
            'JPY' => '¥',
            'CNY' => '¥',
            'CAD' => '$',
            'AUD' => '$'
        ];

        $symbol = $currencySymbols[$currency] ?? $currency;

        // For Dollar currencies, place symbol before the number
        if (in_array($currency, ['USD', 'CAD', 'AUD', 'GBP'])) {
            return $symbol . ' ' . $formattedNumber;
        } else {
            return $formattedNumber . ' ' . $symbol;
        }
    }

    /**
     * Format a date according to system settings.
     *
     * The single implementation behind both this and the global formatDate()
     * helper. The two used to be near-clones that disagreed: only the helper
     * had the parseDateFlexible() fallback, so '01/02/2024' was 1 February
     * here and 2 January there — strtotime() reads a slashed date as m/d/Y
     * whatever the configured system format says.
     *
     * @param string|int|DateTimeInterface|null $date Date string, timestamp, DateTime or null
     * @param bool $includeTime Whether to include time (default: false)
     * @return string Formatted date, '' when the value is empty
     */
    public static function date($date, bool $includeTime = false): string
    {
        $dateFormat = Settings::get('system_date_format', 'd/m/Y');
        $outputFormat = $includeTime ? $dateFormat . ' H:i:s' : $dateFormat;

        $resolved = self::resolveToUserTimezone($date);
        if ($resolved !== null) {
            return $resolved->format($outputFormat);
        }

        // Unparseable input keeps the long-standing contract: a non-empty
        // string comes back as written so the raw value stays visible on the
        // page, anything else renders empty.
        return is_string($date) ? trim($date) : '';
    }

    /**
     * Parse a formatted number back to float
     * Useful for processing user input that uses system number format
     *
     * @param string $formattedNumber Formatted number string
     * @return float Parsed number
     */
    public static function parseNumber(string $formattedNumber): float
    {
        $decimalSeparator = Settings::get('system_decimal_separator', ',');
        $thousandsSeparator = Settings::get('system_thousands_separator', '.');

        // Remove thousands separator
        $cleaned = str_replace($thousandsSeparator, '', $formattedNumber);

        // Replace decimal separator with dot for float conversion
        $cleaned = str_replace($decimalSeparator, '.', $cleaned);

        return (float) $cleaned;
    }

    /**
     * Get system currency code
     *
     * @return string Currency code (e.g., 'EUR', 'USD')
     */
    public static function getSystemCurrency(): string
    {
        return Settings::get('system_currency', 'EUR');
    }

    /**
     * Get system date format
     *
     * @return string Date format string (e.g., 'd/m/Y')
     */
    public static function getSystemDateFormat(): string
    {
        return Settings::get('system_date_format', 'd/m/Y');
    }

    /**
     * Resolve a date value to a DateTime in the system timezone.
     *
     * The one parser behind date(), dateHuman() and every caller of the
     * formatDate() helper, which is what stops a relative label and the
     * precise date rendered beside it from naming different days.
     *
     * A bare 'Y-m-d H:i:s' is read as UTC, which is how the DB stores it. A
     * value with no time of day is treated as a calendar date instead: parsed
     * in the user's zone and pinned to midnight, never shifted.
     *
     * Returns a fresh DateTime — a DateTimeInterface passed in is never
     * mutated, which the previous formatDate() did via setTimezone().
     *
     * @param string|int|DateTimeInterface|null $date Date string, timestamp, DateTime or null
     * @return DateTime|null Null when the value is empty or unparseable
     */
    /**
     * The zone these dates are drawn in: the signed-in reader's own.
     *
     * ⚠️ IT USED TO BE `Settings::get('system_timezone', 'Europe/Rome')`, AND
     * THAT KEY IS WRITTEN NOWHERE IN THIS REPOSITORY. `settings` is
     * tenant-scoped, so the value would have been one per workspace even if
     * something had written it — and nothing did, which made the fallback the
     * only answer this method ever gave. Every date on every page was drawn in
     * Europe/Rome, hard-coded, while `app.timezone` said UTC and the surfaces
     * that ask {@see \App\Contracts\HostClock} said UTC too: two zones on one
     * screen, with nothing to say which was which.
     *
     * ⚠️ NO READER IS A REAL CASE — a console command, a queued job, a guest —
     * and the product default is the honest answer there rather than a guess.
     *
     * ⚠️ PUBLIC BECAUSE IT IS THE ONE ANSWER. `inReaderZone()` in
     * app/Helpers/functions.php is what the views call, and it asks this rather
     * than resolving a zone of its own — two implementations of "whose clock is
     * this" is the exact bug this class's own docblock records having had once.
     *
     * ⚠️ `auth()->id()` IS GUARDED, ON ITS OWN, NOT BY THE CALLER. A console
     * command, a queued job or a bare `Illuminate\Container\Container` (as
     * several unit tests over other services in this product construct)
     * has no `Illuminate\Contracts\Auth\Factory` binding, and `auth()` throws
     * resolving it — before `auth()->id()` ever runs. Every caller of
     * {@see inReaderZone()} downstream of this method inherits whichever
     * fallback this guard chooses, so the guard belongs here once rather than
     * repeated — or, worse, wrongly located — at each of them.
     *
     * @return DateTimeZone
     */
    public static function readerTimezone(): DateTimeZone
    {
        try {
            $userId = (int) (auth()->id() ?? 0);
        } catch (\Throwable) {
            $userId = 0;
        }

        if ($userId > 0) {
            try {
                return app(HostClock::class)->timezoneFor($userId);
            } catch (\Throwable) {
                // Container not booted, or no binding: fall through to the
                // product default, which is what a reader with no row gets too.
            }
        }

        try {
            return new DateTimeZone((string) config('piju.timezone', 'UTC'));
        } catch (\Throwable) {
            return new DateTimeZone('UTC');
        }
    }

    public static function resolveToUserTimezone($date): ?DateTime
    {
        if ($date === null) {
            return null;
        }

        $userTz = self::readerTimezone();

        if ($date instanceof DateTimeInterface) {
            return (new DateTime('@' . $date->getTimestamp()))->setTimezone($userTz);
        }

        if (is_string($date)) {
            $date = trim($date);
            if ($date === '') {
                return null;
            }

            // A string carrying no time of day is a calendar date, not an
            // instant. Parsing it in UTC and converting would move it: west of
            // Greenwich '2026-08-14' renders as the 13th. Parse it directly in
            // the user's zone and pin midnight — DateTime::createFromFormat()
            // fills unspecified fields from NOW, so a date-only string
            // formatted with $includeTime otherwise shows the CURRENT clock.
            $dateOnly = !preg_match('/\d{1,2}:\d{2}/', $date);

            if (preg_match('/^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/', $date)) {
                try {
                    return (new DateTime($date, $dateOnly ? $userTz : new DateTimeZone('UTC')))
                        ->setTimezone($userTz);
                } catch (Exception $e) {
                    // Fall through to the flexible parser, as formatDate() does.
                }
            }

            $parsed = parseDateFlexible($date);
            if ($parsed instanceof DateTime) {
                $parsed->setTimezone($userTz);

                return $dateOnly ? $parsed->setTime(0, 0, 0) : $parsed;
            }

            $timestamp = strtotime($date);
            if ($timestamp !== false) {
                $resolved = (new DateTime('@' . $timestamp))->setTimezone($userTz);

                return $dateOnly ? $resolved->setTime(0, 0, 0) : $resolved;
            }

            return null;
        }

        if (is_numeric($date)) {
            return (new DateTime('@' . (int) $date))->setTimezone($userTz);
        }

        return null;
    }

    /**
     * Format a date as a CALENDAR-relative label: "Today", "Yesterday",
     * "9 days ago", "2 months ago", "1 year ago".
     *
     * Use this for "last seen"-style fields, where the reader thinks in days.
     * Use timeAgo() instead for activity feeds, where sub-day precision is the
     * point — the two differ deliberately: something logged at 23:50 last night
     * reads "Yesterday" here at 00:10 and "20 minutes ago" there.
     *
     * Future dates and unparseable values fall back to the plain formatted
     * date, so a caller never has to guard the return value.
     *
     * Pair it with a formatDate($date, true) tooltip — this label is
     * deliberately imprecise.
     *
     * @param string|int|DateTimeInterface|null $date Date string, timestamp, DateTime or null
     * @param bool $includeTime Whether the fallback rendering includes the time
     * @return string Relative label, or '' when $date is empty
     */
    public static function dateHuman($date, bool $includeTime = false): string
    {
        $resolved = self::resolveToUserTimezone($date);
        if ($resolved === null) {
            return formatDate($date, $includeTime);
        }

        $userTz = $resolved->getTimezone();
        $todayMidnight = (new DateTime('now', $userTz))->setTime(0, 0, 0);
        $thatMidnight = (clone $resolved)->setTime(0, 0, 0);

        $signedDays = (int) $todayMidnight->diff($thatMidnight)->format('%r%a');
        if ($signedDays > 0) {
            // A date in the future: "in 3 days" is not what any of these
            // fields mean, so show the plain date instead of inventing wording.
            return formatDate($date, $includeTime);
        }

        if ($signedDays === 0) {
            return __('app.activity_date_today');
        }
        if ($signedDays === -1) {
            return __('app.activity_date_yesterday');
        }

        $diff = $thatMidnight->diff($todayMidnight);

        if ($diff->y >= 1) {
            return self::relativePhrase($diff->y, 'app.time_year', 'app.time_years');
        }
        if ($diff->m >= 1) {
            return self::relativePhrase($diff->m, 'app.time_month', 'app.time_months');
        }

        return self::relativePhrase(-$signedDays, 'app.time_day', 'app.time_days');
    }

    /**
     * Build a complete relative phrase ("3 days ago", "in 2 hours") in the
     * current locale.
     *
     * The count/unit phrase and the ago/in wording are assembled through a
     * per-language pattern because their order is language-specific: "ago"
     * trails the value in EN/IT ("3 giorni fa") but leads it in ES
     * ("hace 3 días"). Concatenating __('time_ago') onto the end produced
     * "3 días hace".
     *
     * @param int $count Number of units
     * @param string $singularKey Translation key for the singular unit
     * @param string $pluralKey Translation key for the plural unit
     * @param string $patternKey time_ago_pattern (past) or time_from_now_pattern (future)
     * @return string Localized phrase
     */
    private static function relativePhrase(
        int $count,
        string $singularKey,
        string $pluralKey,
        string $patternKey = 'app.time_ago_pattern'
    ): string {
        $unit = $count === 1 ? __($singularKey) : __($pluralKey);

        return __($patternKey, ['value' => $count . ' ' . $unit]);
    }

    /**
     * Format an ELAPSED-time string: "5 minutes ago", "2 hours ago", and
     * "in 2 hours" for a date that has not arrived yet.
     *
     * Buckets by time elapsed, so it never says "Today"/"Yesterday" — see
     * dateHuman() for the calendar-day variant. This is the right one for
     * activity feeds, message timestamps and SLA deadlines, where the reader
     * cares about hours and minutes.
     *
     * @param string|int|DateTimeInterface|null $datetime The date to format
     * @return string Localized phrase, '' when $datetime is empty
     */
    public static function timeAgo($datetime): string
    {
        if (empty($datetime)) {
            return '';
        }

        try {
            $utc = new DateTimeZone('UTC');
            $now = new DateTime('now', $utc);

            if ($datetime instanceof DateTimeInterface) {
                // Normalized through the timestamp so a DateTimeImmutable (and
                // so a CarbonImmutable) behaves like a DateTime here.
                $point = (new DateTime('@' . $datetime->getTimestamp()))->setTimezone($utc);
            } else {
                // A bare string out of the DB is UTC.
                $point = new DateTime((string) $datetime, $utc);
            }

            $diff = $now->diff($point);
        } catch (Exception $e) {
            return '';
        }

        // DateInterval components are absolute values: without consulting
        // invert, a deadline two hours away reads "2 hours ago".
        $patternKey = $diff->invert === 1 ? 'app.time_ago_pattern' : 'app.time_from_now_pattern';

        if ($diff->y > 0) {
            return self::relativePhrase($diff->y, 'app.time_year', 'app.time_years', $patternKey);
        }
        if ($diff->m > 0) {
            return self::relativePhrase($diff->m, 'app.time_month', 'app.time_months', $patternKey);
        }
        if ($diff->d > 0) {
            return self::relativePhrase($diff->d, 'app.time_day', 'app.time_days', $patternKey);
        }
        if ($diff->h > 0) {
            return self::relativePhrase($diff->h, 'app.time_hour', 'app.time_hours', $patternKey);
        }
        if ($diff->i > 0) {
            return self::relativePhrase($diff->i, 'app.time_minute', 'app.time_minutes', $patternKey);
        }

        return __('app.time_just_now');
    }
}
