<?php

namespace App\Services\System;

use Illuminate\Queue\RedisQueue;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * What the queue is holding, and what it has given up on.
 *
 * ⚠️ NOTHING IN THE PRODUCT READ THESE THREE TABLES. `failed_jobs` filled up
 * with notifications nobody received, and the only way to see one was a shell —
 * so the ordinary symptom of a dead worker ("my reminders stopped") had no
 * screen at all, and the ordinary symptom of a failing job (nothing) had none
 * either.
 *
 * ⚠️ THE OLDEST PENDING JOB IS THE WORKER'S HEARTBEAT, and it is the closest
 * thing there is to one. Nothing records that a worker is alive; a queue with
 * work in it that has not moved for an hour is a worker that is not running,
 * and a queue that is empty says nothing either way. Both are drawn, and the
 * page says which of the two it is looking at rather than implying health from
 * an empty table.
 *
 * ⚠️ THE EXCEPTION IS SHOWN AS ONE LINE, NOT AS A TRACE. `failed_jobs.exception`
 * is the whole stack, which on this product's jobs routinely contains bound
 * query parameters and, for the mail jobs, addresses. The first line names the
 * class and the message, which is what tells a reader whether to retry; the
 * rest is what the Log page exists for, behind the same gate.
 *
 * ⚠️ ON REDIS, A READY JOB'S AGE IS NOT MEASURABLE, AND THIS PAGE SAYS SO
 * RATHER THAN GUESSING. `RedisQueue::createObjectPayload()` writes no push
 * timestamp — a worker only ever needs the item at the head of the list, never
 * how long it has sat there — so `pending()` has nothing to read for a job
 * sitting in the ready list. `oldest` on that driver can only ever be the
 * earliest OVERDUE score in `:delayed` or `:reserved`, which Redis does stamp
 * with a real unix timestamp: a delayed job whose time has passed without
 * being migrated back to the ready list, or a reservation that expired
 * without a retry — both of which mean no worker is running. A queue whose
 * entire backlog is sitting untouched in the ready list, with nothing yet due
 * or reserved, reports `oldest: null` exactly as an empty queue would — the
 * new `age_tracked` key is what tells the two apart, and the screen must read
 * it rather than infer freshness from a null `oldest`.
 *
 * @package App\Services\System
 */
final class QueueHealth
{
    /** Failed jobs drawn on one page. */
    public const LIMIT = Pager::PER_PAGE;

    /**
     * A queue holding work older than this has nobody working it.
     *
     * ⚠️ MINUTES, NOT SECONDS. Jobs are queued and picked up continuously, so a
     * few seconds of backlog is a worker doing its job; this product's jobs are
     * notifications and mail, none of which are delayed on purpose.
     */
    public const STALE_MINUTES = 15;

    /**
     * What is waiting.
     *
     * ⚠️ DISPATCHES ON THE CONFIGURED QUEUE CONNECTION'S DRIVER, not on
     * whatever table happens to exist. `QUEUE_CONNECTION=redis` leaves `jobs`
     * in place but permanently empty — see
     * dev-docs/2026-09-07-pijuapp-database-capacity.md §5 — and a page that
     * kept reading it would report `pending: 0` for ever over a growing
     * backlog nobody is draining.
     *
     * @return array{pending: int, reserved: int, oldest: Carbon|null, stale: bool, delayed: int, age_tracked: bool}
     */
    public function pending(): array
    {
        $driver = config('queue.connections.' . config('queue.default') . '.driver');

        // ⚠️ REDIS OPTS IN; EVERYTHING ELSE KEEPS READING THE TABLE. This is
        // the same `jobs`-table query that ran unconditionally before this
        // method existed, and it is right for `sync` (the test suite's
        // default, which never touches the queue at all) exactly as it is for
        // `database` — the only driver that actually stops being true is
        // `redis`, so that is the only one that gets its own path.
        return $driver === 'redis' ? $this->pendingFromRedis() : $this->pendingFromDatabase();
    }

    /**
     * What is waiting, read from the `jobs` table.
     *
     * @return array{pending: int, reserved: int, oldest: Carbon|null, stale: bool, delayed: int, age_tracked: bool}
     */
    private function pendingFromDatabase(): array
    {
        if (!Schema::hasTable('jobs')) {
            return ['pending' => 0, 'reserved' => 0, 'oldest' => null, 'stale' => false, 'delayed' => 0, 'age_tracked' => true];
        }

        $now = now()->getTimestamp();

        $row = DB::table('jobs')
            ->selectRaw('count(*) as pending')
            ->selectRaw('count(*) filter (where reserved_at is not null) as reserved')
            // ⚠️ NOT YET DUE IS NOT A BACKLOG. A delayed job sitting there is
            // the queue working exactly as asked, and counting it as waiting
            // would paint a healthy queue red every time something is scheduled
            // an hour out.
            ->selectRaw('count(*) filter (where available_at > ?) as delayed', [$now])
            // ⚠️ WAITING STARTS WHEN THE JOB BECAME DUE, NOT WHEN IT WAS PUSHED.
            // `created_at` is when the job entered the table, and a retry sets
            // `available_at` minutes or hours later — so the instant a backed-off
            // job becomes available, `min(created_at)` is already older than the
            // staleness window and the page announces "no worker is running"
            // over a worker that picks it up a second later. Every retried job
            // and every deliberately delayed one produced that false alarm on
            // the one signal this page leads with.
            ->selectRaw('min(greatest(created_at, available_at)) filter (where available_at <= ?) as oldest', [$now])
            ->first();

        $oldest = ($row->oldest ?? null) === null ? null : Carbon::createFromTimestamp((int) $row->oldest);

        return [
            'pending' => (int) ($row->pending ?? 0),
            'reserved' => (int) ($row->reserved ?? 0),
            'delayed' => (int) ($row->delayed ?? 0),
            'oldest' => $oldest,
            'stale' => $oldest !== null && $oldest->diffInMinutes(now()) >= self::STALE_MINUTES,
            // ⚠️ THE DATABASE PATH KNOWS EXACTLY HOW OLD EVERY ROW IS — see
            // `pendingFromRedis()` for the driver where that stops being true.
            'age_tracked' => true,
        ];
    }

    /**
     * The queue names this product's one worker actually drains, in the
     * priority order `docker/supervisord.conf` gives `queue:work --queue=`.
     *
     * ⚠️ NOT ONE CONFIG KEY HOLDS BOTH. `notifications` is hard-coded on every
     * notification job (`SendTaskNotificationEmail::$queue` and its siblings)
     * and on the supervisor's command line, because it carries mail a person
     * is waiting for and must drain first; `default` is the one name Laravel
     * itself keeps in config, at `queue.connections.redis.queue`. Reading only
     * that config value would silently drop the entire notifications backlog —
     * the queue a person is actually waiting on — from a page whose whole job
     * is to say when nothing is moving.
     *
     * @return array<int, string>
     */
    private function redisQueueNames(): array
    {
        // ⚠️ array_unique: `REDIS_QUEUE=notifications` would otherwise name the
        // same queue twice and double every count on the page.
        return array_values(array_unique([
            'notifications',
            (string) config('queue.connections.redis.queue', 'default'),
        ]));
    }

    /**
     * What is waiting, read from Redis.
     *
     * @return array{pending: int, reserved: int, oldest: Carbon|null, stale: bool, delayed: int, age_tracked: bool}
     */
    private function pendingFromRedis(): array
    {
        $connection = Queue::connection(config('queue.default'));

        // ⚠️ THE CONFIG STRING SAYS REDIS; THIS CHECKS THE OBJECT DOES TOO.
        // `pending()` dispatches on `queue.connections.*.driver` so this file
        // never has to change when a checkout flips `QUEUE_CONNECTION` — but a
        // future connection whose `driver` key happens to read `redis` while
        // resolving to something other than `Illuminate\Queue\RedisQueue`
        // would otherwise hit `pendingSize()` and friends as undefined methods,
        // or worse, methods that exist on that class and mean something else.
        // The rule this whole file states is that an unreadable number must
        // never be reported as zero; failing loudly here is the same rule
        // applied to a driver mismatch nobody asked for.
        if (!$connection instanceof RedisQueue) {
            throw new RuntimeException(
                'QueueHealth::pending(): queue.default driver is "redis" but the resolved '
                . 'connection is ' . $connection::class . ', not Illuminate\\Queue\\RedisQueue.'
            );
        }

        $now = now()->getTimestamp();

        $pending = 0;
        $delayed = 0;
        $reserved = 0;
        $oldest = null;

        foreach ($this->redisQueueNames() as $queue) {
            $pending += (int) $connection->pendingSize($queue);
            $delayed += (int) $connection->delayedSize($queue);
            $reserved += (int) $connection->reservedSize($queue);

            // ⚠️ `:DELAYED` AND `:RESERVED`, NEVER THE READY LIST. Those two
            // zsets are the only structures Redis stamps with a real unix
            // timestamp — see the class header's own ⚠️ block for why the
            // ready list has nothing of the kind to read.
            $key = $connection->getQueue($queue);

            foreach ([$key . ':delayed', $key . ':reserved'] as $zset) {
                $score = $this->earliestOverdueScore($connection, $zset, $now);

                if ($score !== null && ($oldest === null || $score < $oldest)) {
                    $oldest = $score;
                }
            }
        }

        $oldestAt = $oldest === null ? null : Carbon::createFromTimestamp($oldest);

        return [
            'pending' => $pending,
            'reserved' => $reserved,
            'delayed' => $delayed,
            'oldest' => $oldestAt,
            'stale' => $oldestAt !== null && $oldestAt->diffInMinutes(now()) >= self::STALE_MINUTES,
            // ⚠️ FALSE, ALWAYS, ON THIS DRIVER. See the class header: a ready
            // job's age genuinely cannot be read, not merely that this method
            // declines to look.
            'age_tracked' => false,
        ];
    }

    /**
     * The earliest score in a sorted set that is already due, or null when
     * nothing in it is overdue.
     *
     * ⚠️ EVAL, NOT A DIRECT CLIENT CALL. This product runs `predis` locally and
     * `phpredis` in production (see `.env.example`'s own note on
     * `REDIS_CLIENT`), and the two expose `ZRANGEBYSCORE`'s options with
     * incompatible argument shapes. `eval()` is the one primitive Laravel
     * normalises identically for both — the same reason `RedisQueue` itself
     * reaches every zset it reads through a script rather than a client
     * method call.
     *
     * @param RedisQueue $connection
     * @param string $key
     * @param int $now
     * @return int|null
     */
    private function earliestOverdueScore(RedisQueue $connection, string $key, int $now): ?int
    {
        $pair = $connection->getConnection()->eval(
            "return redis.call('zrangebyscore', KEYS[1], '-inf', ARGV[1], 'withscores', 'limit', 0, 1)",
            1,
            $key,
            $now
        );

        return isset($pair[1]) ? (int) $pair[1] : null;
    }

    /** How many jobs have been given up on: a COUNT, not a page of rows. */
    public function failedCount(): int
    {
        return Schema::hasTable('failed_jobs') ? (int) DB::table('failed_jobs')->count() : 0;
    }

    /**
     * What has been given up on, newest first.
     *
     * @return array{rows: array<int, array<string, mixed>>, total: int}
     */
    public function failed(int $offset = 0): array
    {
        if (!Schema::hasTable('failed_jobs')) {
            return ['rows' => [], 'total' => 0];
        }

        $total = (int) DB::table('failed_jobs')->count();

        $rows = DB::table('failed_jobs')
            // ⚠️ THE ID BREAKS THE TIE, AND PAGING IS WHY. Two jobs can fail
            // in the same millisecond — a whole batch usually does — so an
            // order over `failed_at` alone lets the database choose between
            // them, which on a paged list is how one row appears twice and
            // another never appears at all.
            ->orderByDesc('failed_at')
            ->orderByDesc('id')
            ->offset($offset)
            ->limit(self::LIMIT)
            ->get(['uuid', 'connection', 'queue', 'payload', 'exception', 'failed_at'])
            ->map(static fn (object $row): array => [
                'uuid' => (string) $row->uuid,
                'connection' => (string) $row->connection,
                'queue' => (string) $row->queue,
                'job' => self::jobName((string) $row->payload),
                'why' => self::firstLine((string) $row->exception),
                'failed_at' => $row->failed_at,
            ])
            ->all();

        return ['rows' => $rows, 'total' => $total];
    }

    /**
     * How many batches are still running, and how many have failures in them.
     *
     * @return array{running: int, with_failures: int}
     */
    public function batches(): array
    {
        if (!Schema::hasTable('job_batches')) {
            return ['running' => 0, 'with_failures' => 0];
        }

        $row = DB::table('job_batches')
            ->selectRaw('count(*) filter (where finished_at is null and cancelled_at is null) as running')
            ->selectRaw('count(*) filter (where failed_jobs > 0) as with_failures')
            ->first();

        return [
            'running' => (int) ($row->running ?? 0),
            'with_failures' => (int) ($row->with_failures ?? 0),
        ];
    }

    /**
     * Whether a failed job by this id is there — asked before a verb acts, so
     * the page can say "already gone" rather than reporting a retry of nothing.
     *
     * @param string $uuid
     * @return array<string, mixed>|null
     */
    public function findFailed(string $uuid): ?array
    {
        if (!Schema::hasTable('failed_jobs')) {
            return null;
        }

        $row = DB::table('failed_jobs')->where('uuid', $uuid)->first(['uuid', 'queue', 'payload']);

        if ($row === null) {
            return null;
        }

        return [
            'uuid' => (string) $row->uuid,
            'queue' => (string) $row->queue,
            'job' => self::jobName((string) $row->payload),
        ];
    }

    /**
     * The class the payload names, which is what a reader recognises.
     *
     * @param string $payload
     * @return string
     */
    private static function jobName(string $payload): string
    {
        $decoded = json_decode($payload, true);

        if (is_array($decoded)) {
            foreach (['displayName', 'job'] as $key) {
                if (isset($decoded[$key]) && is_string($decoded[$key]) && $decoded[$key] !== '') {
                    return mb_substr($decoded[$key], 0, 160);
                }
            }
        }

        return '—';
    }

    /**
     * The first line of a stack trace. See the class header for why only one.
     *
     * @param string $exception
     * @return string
     */
    private static function firstLine(string $exception): string
    {
        $line = strtok($exception, "\n");

        return mb_substr(is_string($line) ? trim($line) : '', 0, 240);
    }

    /**
     * The exception class a stored trace opens with, or null.
     *
     * ⚠️ ONLY THE LEADING TOKEN, ONLY BEFORE A COLON. `failed_jobs.exception`
     * begins `Class: message`; a message that has no class ("Allowed memory
     * size …") would otherwise yield its first word. What passes the pattern
     * is a class name; anything else is null and the message is never emitted.
     *
     * @param string $exception
     * @return string|null
     */
    public static function exceptionClass(string $exception): ?string
    {
        return preg_match('/^([A-Za-z_][A-Za-z0-9_]*(?:\\\\[A-Za-z_][A-Za-z0-9_]*)*):/', $exception, $m) === 1 ? $m[1] : null;
    }
}
