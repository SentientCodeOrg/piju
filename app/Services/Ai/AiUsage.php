<?php

namespace App\Services\Ai;

use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use PDO;
use Throwable;

/**
 * Reads and writes the ai_usage log. Backs the GLOBAL monthly spend cap and
 * per-module usage readouts.
 *
 * ⚠️ `created_at` IS DB-CLOCK (column default), and the people it counts live
 * on the application's. The boundaries below are the READER's day and month,
 * expressed as the instants the database's clock knows them by — see
 * {@see UsageWindow} for why that is not the same as asking the database what
 * day it is.
 */
final class AiUsage
{
    /** @var int|null The database clock's offset from UTC, once asked for. */
    private ?int $offsetSeconds = null;

    public function __construct(private readonly PDO $pdo)
    {
    }

    /**
     * Sums the USD cost of AI requests since the given month boundary,
     * optionally for a single module.
     *
     * @param string|null $monthStart First-of-month timestamp (`Y-m-d H:i:s`); defaults to the reader's month, said on the DB clock.
     * @param string|null $module Module slug filter (e.g. 'newsletter'); null = all modules.
     * @param int|null $tenantId Workspace filter; null = every workspace RLS lets the reader see.
     * @return float Month-to-date spend in USD.
     */
    public function monthToDateUsd(?string $monthStart = null, ?string $module = null, ?int $tenantId = null): float
    {
        $monthStart ??= $this->databaseMonthStart();

        $sql = "SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage WHERE created_at >= ?";
        $params = [$monthStart];
        if ($module !== null) {
            $sql .= " AND module = ?";
            $params[] = $module;
        }
        if ($tenantId !== null) {
            $sql .= " AND tenant_id = ?";
            $params[] = $tenantId;
        }
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        return (float) $stmt->fetchColumn();
    }

    /**
     * Month-to-date spend per module, for the settings-page breakdown.
     *
     * @param string|null $monthStart First-of-month timestamp; defaults to the reader's month, said on the DB clock.
     * @return array<string,float> module => USD
     */
    public function monthToDateByModule(?string $monthStart = null): array
    {
        $monthStart ??= $this->databaseMonthStart();

        $stmt = $this->pdo->prepare(
            "SELECT module, COALESCE(SUM(cost_usd), 0) AS usd
             FROM ai_usage WHERE created_at >= ? GROUP BY module ORDER BY module"
        );
        $stmt->execute([$monthStart]);

        $out = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $out[(string) $row['module']] = (float) $row['usd'];
        }

        return $out;
    }

    /**
     * How many billed calls one module (optionally one admin) has made since a
     * moment.
     *
     * Counts rows rather than summing cost: the thing being bounded is how often
     * a button can be pressed, and a cheap call and a dear one occupy the same
     * amount of somebody's afternoon. The monthly cap already bounds the money.
     *
     * @param string $module Module slug.
     * @param int|null $adminId User filter; null counts everyone.
     * @param string|null $since Timestamp (`Y-m-d H:i:s`); defaults to the start of the reader's day, said on the DB clock.
     * @return int
     */
    public function countSince(string $module, ?int $adminId = null, ?string $since = null): int
    {
        $since ??= $this->databaseDayStart();

        $sql = "SELECT COUNT(*) FROM ai_usage WHERE module = ? AND created_at >= ?";
        $params = [$module, $since];
        if ($adminId !== null) {
            $sql .= " AND user_id = ?";
            $params[] = $adminId;
        }
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        return (int) $stmt->fetchColumn();
    }

    /**
     * Checks whether month-to-date spend is still under the given cap.
     *
     * ⚠️ THE ACTIVE WORKSPACE'S SPEND ONLY. The cap is read per workspace
     * (AiSettings), and RLS lets the sum see every workspace the person
     * belongs to — so without the filter, a busy team workspace refused the
     * same person in their own empty personal one.
     *
     * @param float $capUsd Monthly spend cap in USD; 0 (or negative) means no cap.
     * @param string|null $monthStart First-of-month timestamp (`Y-m-d H:i:s`); defaults to the reader's month, said on the DB clock.
     * @return bool True if under the cap (or no cap is configured).
     */
    public function withinCap(float $capUsd, ?string $monthStart = null): bool
    {
        if ($capUsd <= 0) {
            return true; // 0 / unset = no cap
        }

        return $this->monthToDateUsd($monthStart, null, TenantContext::active()) < $capUsd;
    }

    /**
     * Logs one AI request's token usage and computed cost.
     *
     * @param int $adminId User who made the request (Auth::id()).
     * @param string $module Module slug: 'newsletter' | 'ticketing' | 'global' (connection tests).
     * @param string $surface One of 'subject' | 'rephrase' | 'draft' | 'draft_prompt' | 'metadata' | 'test'.
     * @param string $model Model id used for the request.
     * @param int $inputTokens Input tokens billed.
     * @param int $outputTokens Output tokens billed.
     * @return void
     */
    public function record(int $adminId, string $module, string $surface, string $model, int $inputTokens, int $outputTokens): void
    {
        $cost = AiPricing::costUsd($inputTokens, $outputTokens);

        $stmt = $this->pdo->prepare(
            "INSERT INTO ai_usage
                (user_id, module, surface, model, input_tokens, output_tokens, cost_usd)
             VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        $stmt->execute([$adminId, $module, $surface, $model, $inputTokens, $outputTokens, $cost]);
    }

    /**
     * Logs what a FAILED call still cost, when it cost anything.
     *
     * The counterpart to record() for the path that throws. A 'truncated'
     * response is a completed API call billed in full — usually at the ceiling,
     * so the most expensive kind — and before it carried its spend the tokens
     * left no row here at all. The monthly cap reads this table, so the runs
     * that overshot were exactly the ones it could not see.
     *
     * Silent when the failure was free (auth, timeout, cap_reached), which is
     * why callers can put it in a blanket catch without asking what went wrong.
     *
     * @param AiAssistException $e The failure, carrying whatever was billed.
     * @param int $adminId User the spend is attributed to.
     * @param string $module Module slug.
     * @param string $surface The surface that made the call.
     * @param string $model Model id used for the request.
     * @return void
     */
    public function recordFailure(AiAssistException $e, int $adminId, string $module, string $surface, string $model): void
    {
        if (!$e->wasBilled()) {
            return;
        }

        $this->record($adminId, $module, $surface, $model, $e->inputTokens, $e->outputTokens);
    }

    /**
     * The first moment of the READER's month, said the way `created_at` is
     * written.
     *
     * ⚠️ Not "the database's month". It used to be, and the two are the same
     * only for a database whose clock matches the application's — see
     * {@see UsageWindow}.
     *
     * @return string
     */
    private function databaseMonthStart(): string
    {
        return UsageWindow::monthStart(Carbon::now(), $this->databaseOffsetSeconds());
    }

    /**
     * The first moment of the READER's day, said the way `created_at` is
     * written.
     *
     * ⚠️ THIS USED TO ASK THE DATABASE WHAT DAY IT WAS, which is a different
     * question. `created_at` is DB-clock and the database runs UTC here while
     * the application runs Europe/Rome, so the two agreed with each other and
     * with nobody else: a per-person daily allowance reset at 02:00 in the
     * morning, and any caller stamping a row on the application's clock — a
     * test fixture, say — landed on the wrong side of the boundary for the two
     * hours after local midnight.
     *
     * @return string
     */
    private function databaseDayStart(): string
    {
        return UsageWindow::dayStart(Carbon::now(), $this->databaseOffsetSeconds());
    }

    /**
     * How far the database's clock is from UTC, in seconds.
     *
     * ⚠️ ASKED OF THE DATABASE ITSELF, and never derived by comparing its "now"
     * to ours: a test that freezes the application clock would turn that
     * difference into a fictional timezone, and the boundary would be wrong in
     * exactly the tests written to check it.
     *
     * Memoised per instance — one round trip, and the answer cannot change
     * inside a request.
     *
     * ⚠️ Falls back to UTC rather than throwing. A database that will not say
     * makes a quota slightly off; an exception here makes every AI surface in
     * the application 500.
     *
     * @return int
     */
    private function databaseOffsetSeconds(): int
    {
        if ($this->offsetSeconds !== null) {
            return $this->offsetSeconds;
        }

        // ⚠️ POSTGRES, AND THE QUESTION ASKED IN ITS OWN WORDS. This came across
        // asking MySQL's `TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW())`, which
        // Postgres answers with a syntax error — swallowed below as "no offset",
        // and inside a transaction ALSO leaving it aborted (25P02), so the
        // INSERT that followed failed for a reason nobody was looking at.
        // `EXTRACT(TIMEZONE FROM NOW())` is the session's offset in seconds,
        // which is what UsageWindow shifts the app clock by.
        $driver = (string) $this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $sql = match ($driver) {
            'pgsql' => 'SELECT EXTRACT(TIMEZONE FROM NOW())',
            'sqlite' => "SELECT CAST(strftime('%s', 'now', 'localtime') AS INTEGER)"
                . " - CAST(strftime('%s', 'now') AS INTEGER)",
            default => 'SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW())',
        };

        try {
            return $this->offsetSeconds = (int) $this->pdo->query($sql)->fetchColumn();
        } catch (Throwable $e) {
            return $this->offsetSeconds = 0;
        }
    }
}
