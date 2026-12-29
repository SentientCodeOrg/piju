<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;

/**
 * "When", as one word a URL can carry.
 *
 * Four of this product's filters ask about a date — the deadline, when a task
 * was created, when it was last touched, when it was finished — and they are
 * the same control four times over. This is that control's vocabulary, in one
 * place, so the four cannot drift into meaning different things by "this week".
 *
 * ⚠️ ROLLING DAYS, NOT CALENDAR WEEKS. "Week" is the next (or last) seven days
 * counted from today, and "month" thirty. A calendar week would have to decide
 * which day it starts on — an org setting this product does not read, and one
 * that would make the same link mean two different screens for two readers.
 * The translations say "Next 7 days" and "Last 7 days" out loud for exactly
 * that reason.
 *
 * ⚠️ TWO DIRECTIONS, ONE VOCABULARY. A deadline looks FORWARD and a timestamp
 * the database wrote looks BACK, so `week` is today→+6 on `due_date` and
 * −6→today on `created_at`. The word is the same and the arithmetic is not,
 * which is why {@see apply()} is told which way the column faces rather than
 * guessing from its name.
 *
 * ⚠️ whereDate(), NOT whereBetween() ON A FORMATTED STRING, and this is the
 * bug that makes the difference visible only on prod. `due_date` is a DATE
 * column and `created_at` a DATETIME; SQLite stores both as strings and
 * compares them lexically, so a task due '2026-08-21' falls OUTSIDE
 * `BETWEEN '2026-08-21 00:00:00' AND …` — the row silently vanishes under
 * sqlite and appears under MySQL, which casts. whereDate() compiles to
 * `date(col)` on MySQL and `strftime('%Y-%m-%d', col)` on SQLite and the two
 * engines then agree.
 *
 * ⚠️ OVERDUE DOES NOT MEAN "OVERDUE AND UNFINISHED". Whether completed work is
 * on screen is the "hide completed" checkbox's question, asked once for the
 * whole board; folding it in here would mean a reader who wants to see what
 * was delivered late has no way to ask.
 *
 * Pure: a query in, a query out, and a day it is told rather than one it reads
 * off the clock — so this is unit-testable without freezing time. That was half
 * true while `$today` had a `Carbon::today()` default; it is the whole truth
 * now that the day is required. {@see \App\Contracts\HostClock} answers it,
 * at the one caller.
 *
 * @package App\Services
 */
final class TaskDateWindow
{
    /** The column is null: no deadline, or not finished. */
    public const NONE = 'none';

    /** The column is set, whatever it says. */
    public const SET = 'set';

    /** Strictly before today. Only a deadline can be late. */
    public const OVERDUE = 'overdue';

    /** Today, whichever way the column faces. */
    public const TODAY = 'today';

    /** Today and the six days on this column's side of it. */
    public const WEEK = 'week';

    /** Today and the twenty-nine days on this column's side of it. */
    public const MONTH = 'month';

    /** How far WEEK reaches, today included. */
    public const WEEK_DAYS = 7;

    /** How far MONTH reaches, today included. */
    public const MONTH_DAYS = 30;

    /**
     * What a deadline may be asked. Forward-facing, and nullable — plenty of
     * work has no date on it, and "which of these has nobody dated" is a
     * question worth asking.
     */
    public const FUTURE = [self::OVERDUE, self::TODAY, self::WEEK, self::MONTH, self::SET, self::NONE];

    /**
     * What a stamp the database writes may be asked. Backward-facing, and
     * never null — `created_at` and `updated_at` are written on every row, so
     * NONE and SET there are controls that can only ever mean "everything" or
     * "nothing".
     */
    public const PAST = [self::TODAY, self::WEEK, self::MONTH];

    /**
     * What `completed_at` may be asked: backward-facing like the others, and
     * nullable like a deadline — NONE is the unfinished work, SET the finished.
     */
    public const PAST_OPTIONAL = [self::TODAY, self::WEEK, self::MONTH, self::SET, self::NONE];

    /**
     * Read one query-string value, keeping only what this column can be asked.
     *
     * ⚠️ NEVER throws and never narrows on junk, exactly as
     * {@see SpaceFilters} does not: a word this column has no meaning for is
     * no filter at all. A board that silently shows nothing because of a typo
     * in a URL is indistinguishable from a board somebody emptied.
     *
     * @param mixed $raw The raw query-string value, if any.
     * @param array<int, string> $allowed FUTURE, PAST or PAST_OPTIONAL.
     * @return string|null
     */
    public static function read($raw, array $allowed): ?string
    {
        return is_string($raw) && in_array($raw, $allowed, true) ? $raw : null;
    }

    /**
     * Narrow a query to one window of one column.
     *
     * @param Builder $query
     * @param string $column The column being asked about.
     * @param string $key One of this class's words.
     * @param bool $future Whether the column looks forward (a deadline) or
     *        back (a timestamp something already did).
     * @param CarbonInterface $today The day "today" means, on the READER's
     *        clock — {@see \App\Services\SpaceFilters::apply()} resolves it
     *        from {@see \App\Contracts\HostClock}. Stated rather than read,
     *        so this is testable without freezing the clock.
     * @param bool $dateOnly Whether $column is a `date` (true) or a
     *        `timestamptz` (false). See the ⚠️ below: the two need different
     *        SQL, and getting it wrong is silent.
     * @return Builder
     */
    public static function apply(
        Builder $query,
        string $column,
        string $key,
        bool $future,
        CarbonInterface $today,
        bool $dateOnly
    ): Builder {
        // ⚠️ REQUIRED, AND IT USED TO DEFAULT TO `Carbon::today()` — the last
        // of the two audited reader-relative gaps. "Due today" is a question
        // about the reader's day, and the fallback answered it with the
        // server's; the comment here said the seam was this parameter and that
        // what was missing was a caller who knew whose today to pass. There
        // was one all along, one level up: SpaceFilters::apply() already takes
        // the `int $viewerId` it resolves "assigned to me" against.
        //
        // ⚠️ SO THERE IS NO DEFAULT ANY MORE. A caller who cannot say whose
        // today it is must not be silently given the machine's — the whole
        // failure is that the wrong answer still returns rows, just somebody
        // else's day of them.
        //
        // ⚠️ AND IT DOES NOT MUTATE WHAT IT WAS HANDED. `startOfDay()` on a
        // MUTABLE Carbon moves the caller's own object, and SpaceFilters passes
        // one instant to this method four times in a row — so the first filter
        // would reset the clock the next three read. HostClock deals in
        // CarbonImmutable, so today that cannot happen; the parameter is typed
        // `CarbonInterface` and the next caller need not know why.
        //
        // ⚠️ AND `whereDate()` IS ONLY RIGHT FOR A `date` COLUMN. On Postgres
        // it compiles to `column::date <op> ?`, and casting a `timestamptz` to
        // `date` resolves in the SESSION's zone — `config/database.php` sets no
        // `timezone` on the `pgsql` connection, so that zone is UTC. Binding
        // the READER's local day against a UTC truncation is two clocks in one
        // predicate: for a reader in Auckland, `?modified=today` asked at 09:00
        // local returned nothing they had touched before noon and a tail of
        // tomorrow's work, because their day starts at 12:00 UTC. It agreed
        // only while the day being bound was the server's too, which is what
        // moving this parameter onto HostClock quietly ended.
        //
        // `due_date` is a real `date` column and keeps the truncation, which is
        // exactly right for it: a date has no zone to be wrong about. The three
        // timestamp columns get a half-open range of INSTANTS instead, built
        // from the reader's own midnight.
        $day = CarbonImmutable::instance($today)->startOfDay();

        if ($dateOnly) {
            return match ($key) {
                self::NONE => $query->whereNull($column),
                self::SET => $query->whereNotNull($column),
                self::OVERDUE => $query->whereNotNull($column)
                    ->whereDate($column, '<', $day->format('Y-m-d')),
                self::TODAY => $query->whereDate($column, '=', $day->format('Y-m-d')),
                self::WEEK => self::between($query, $column, $day, self::WEEK_DAYS, $future),
                self::MONTH => self::between($query, $column, $day, self::MONTH_DAYS, $future),
                default => $query,
            };
        }

        return match ($key) {
            self::NONE => $query->whereNull($column),
            self::SET => $query->whereNotNull($column),
            self::OVERDUE => $query->whereNotNull($column)
                ->where($column, '<', self::instant($day)),
            self::TODAY => $query->whereNotNull($column)
                ->where($column, '>=', self::instant($day))
                ->where($column, '<', self::instant($day->addDay())),
            self::WEEK => self::spanning($query, $column, $day, self::WEEK_DAYS, $future),
            self::MONTH => self::spanning($query, $column, $day, self::MONTH_DAYS, $future),
            default => $query,
        };
    }

    /**
     * One instant, written the way Postgres will read it.
     *
     * ⚠️ CONVERTED TO UTC BEFORE IT IS FORMATTED, AND THAT IS THE WHOLE POINT.
     * The query builder binds a `DateTimeInterface` through
     * `format('Y-m-d H:i:s')`, which DROPS the offset — so handing it a Carbon
     * in `Pacific/Auckland` sends Postgres a naked local wall clock that it
     * then reads in the session's zone, which is the same two-clock bug one
     * layer down. Converting first makes the string true.
     *
     * @param CarbonInterface $at
     * @return string
     */
    private static function instant(CarbonInterface $at): string
    {
        return $at->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    /**
     * {@see self::between()}, for a column that carries a time as well.
     *
     * ⚠️ HALF-OPEN AT THE TOP — `< the day after the last one`, never
     * `<= the last one`. The closed form on a timestamp keeps only the first
     * instant of the final day, so "the last 7 days" silently loses everything
     * done after midnight this morning.
     *
     * @param Builder $query
     * @param string $column
     * @param CarbonInterface $day
     * @param int $days
     * @param bool $future
     * @return Builder
     */
    private static function spanning(
        Builder $query,
        string $column,
        CarbonInterface $day,
        int $days,
        bool $future
    ): Builder {
        $edge = $future
            ? $day->copy()->addDays($days - 1)
            : $day->copy()->subDays($days - 1);

        [$from, $to] = $future ? [$day, $edge] : [$edge, $day];

        return $query->whereNotNull($column)
            ->where($column, '>=', self::instant($from))
            ->where($column, '<', self::instant($to->copy()->addDay()));
    }

    /**
     * Today and the $days − 1 days on this column's side of it, inclusive.
     *
     * ⚠️ TODAY IS IN BOTH, which is why it is $days − 1 and not $days: "the
     * next 7 days" spans today plus six, not today plus seven. Off by one here
     * makes "last 7 days" and "last 30 days" overlap by a day at the near end,
     * where nobody looks.
     *
     * @param Builder $query
     * @param string $column
     * @param CarbonInterface $day
     * @param int $days
     * @param bool $future
     * @return Builder
     */
    private static function between(
        Builder $query,
        string $column,
        CarbonInterface $day,
        int $days,
        bool $future
    ): Builder {
        $edge = $future
            ? $day->copy()->addDays($days - 1)
            : $day->copy()->subDays($days - 1);

        [$from, $to] = $future ? [$day, $edge] : [$edge, $day];

        // ⚠️ NOT NULL FIRST. whereDate() on a null column is neither true nor
        // false in SQL — the row is dropped — which is the answer wanted here,
        // but stating it makes the intent readable and costs nothing.
        return $query->whereNotNull($column)
            ->whereDate($column, '>=', $from->format('Y-m-d'))
            ->whereDate($column, '<=', $to->format('Y-m-d'));
    }
}
