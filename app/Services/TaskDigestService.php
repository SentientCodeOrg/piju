<?php

/**
 * Task Digest Service
 *
 * One mail a day per admin: the tasks assigned to them that are overdue or fall
 * due inside the configured window.
 *
 * @package App\Services
 */

namespace App\Services;

use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Contracts\HostMailer;
use App\Models\Task;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

class TaskDigestService
{
    /**
     * The per-admin opt-out key, in the product's own task_preferences store.
     *
     * Absent means on, so the digest reaches everyone entitled without a
     * backfill; 'off' stops it. This is unsolicited mail on a daily schedule
     * and it needs a way out.
     */
    public const OPT_OUT_SETTING = 'deadline_digest';

    /**
     * The day the digest is for; also the dedupe key.
     */
    private DateTimeImmutable $today;

    private TaskAccessService $access;

    /**
     * ⚠️ The deadline service is built here from $today rather than injected.
     * The Projects digest learned this the hard way: an injected one kept its
     * own clock, so the window was measured from one date while digest_date was
     * written from another.
     *
     * @param DateTimeImmutable|null $today
     * @param TaskAccessService|null $access
     */
    public function __construct(?DateTimeImmutable $today = null, ?TaskAccessService $access = null)
    {
        $this->today = $today ?? new DateTimeImmutable('today');
        $this->access = $access ?? app(TaskAccessService::class);
    }

    /**
     * Send today's digest for the workspaces in context.
     *
     * @param bool $testMode Build and report, send nothing, record nothing.
     * @param bool $force Send again even if today's digest already went out.
     *
     * @return array{sent: int, skipped: int, nothing_due: int, errors: int, items: int, log: string[]}
     */
    public function send(bool $testMode = false, bool $force = false): array
    {
        return $this->deliver($this->gather(), $testMode, $force);
    }

    /**
     * Everybody entitled, each with their own due tasks, added to what other
     * workspaces already gave.
     *
     * ⚠️ GATHERED PER WORKSPACE, MAILED ONCE. `digest_log` allows one mail per
     * person per day, so a sweep that mailed inside each workspace sent the
     * first one's tasks and dropped the rest.
     *
     * @param array<int, array{person: array<string, mixed>, deadlines: array<int, array<string, mixed>>}> $people
     * @return array<int, array{person: array<string, mixed>, deadlines: array<int, array<string, mixed>>}>
     */
    public function gather(array $people = []): array
    {
        $windowDays = $this->windowDays();

        foreach ($this->recipients() as $person) {
            $deadlines = array_merge(
                $people[$person['id']]['deadlines'] ?? [],
                $this->deadlinesFor($person['id'], $windowDays)
            );

            // Most urgent first across workspaces, as each one already is.
            usort($deadlines, static fn (array $a, array $b): int => $a['date_iso'] <=> $b['date_iso']);

            $people[$person['id']] = ['person' => $person, 'deadlines' => $deadlines];
        }

        ksort($people);

        return $people;
    }

    /**
     * Mail what {@see gather()} found.
     *
     * ⚠️ COLLECTED PER ADMIN, NOT ONCE. Unlike the Projects digest, which mails
     * the same org-wide list to everybody entitled, a task digest is personal:
     * it carries only the recipient's own tasks, in spaces only they can see.
     * One shared collection would mail every admin somebody else's private work.
     *
     * @param bool $testMode Build and report, send nothing, record nothing.
     * @param bool $force Send again even if today's digest already went out.
     * ⚠️ `skipped` counts SUPPRESSIONS — already sent today, no email address —
     * and not "had nothing due", which gets its own `nothing_due` count. They
     * were one number at first, and an operator reading `skipped: 47` would
     * reasonably read it as 47 people who should have been mailed and were not.
     *
     * @param array<int, array{person: array<string, mixed>, deadlines: array<int, array<string, mixed>>}> $people
     * @return array{sent: int, skipped: int, nothing_due: int, errors: int, items: int, log: string[]}
     */
    public function deliver(array $people, bool $testMode = false, bool $force = false): array
    {
        $result = ['sent' => 0, 'skipped' => 0, 'nothing_due' => 0, 'errors' => 0, 'items' => 0, 'log' => []];

        if (!$people) {
            $result['log'][] = 'No admin can view Tasks; nobody to tell.';

            return $result;
        }

        $digestDate = $this->today->format('Y-m-d');

        foreach ($people as $adminId => ['person' => $admin, 'deadlines' => $deadlines]) {
            if (!$deadlines) {
                $result['nothing_due']++;
                continue;
            }

            $result['items'] += count($deadlines);

            if ($admin['email'] === '') {
                $result['skipped']++;
                $result['log'][] = "Skipped admin {$adminId}: no email address.";
                continue;
            }

            if ($testMode) {
                if (!$force && $this->alreadySent($adminId, $digestDate)) {
                    $result['skipped']++;
                    $result['log'][] = "Skipped {$admin['email']}: today's digest already sent.";
                    continue;
                }

                $result['sent']++;
                $result['log'][] = "Would send to {$admin['email']}: " . count($deadlines) . ' item(s).';
                continue;
            }

            // Claim the day BEFORE sending: the unique key is the mutex. See
            // the migration's header for what reading-then-writing cost the
            // Projects digest.
            if (!$this->claim($adminId, $digestDate, count($deadlines), $force)) {
                $result['skipped']++;
                $result['log'][] = "Skipped {$admin['email']}: today's digest already sent.";
                continue;
            }

            try {
                // ⚠️ THE HANDLE NOW STANDS IN FOR A MISSING FULL NAME. This
                // greeted a nameless admin with an empty string; the contract
                // falls through to the login handle, as every other surface in
                // the product does.
                $this->mail(
                    $admin['email'],
                    $admin['name'],
                    $deadlines,
                    $admin['language']
                );

                $result['sent']++;
                $result['log'][] = "Sent to {$admin['email']}: " . count($deadlines) . ' item(s).';
            } catch (Throwable $e) {
                // Release the claim: a digest that failed to send must not
                // count as sent, or the admin loses the day's mail entirely.
                $this->releaseClaim($adminId, $digestDate);

                $result['errors']++;
                $result['log'][] = "Failed for {$admin['email']}: " . $e->getMessage();
                Log::error('Task digest failed', ['user_id' => $adminId, 'error' => $e->getMessage()]);
            }
        }

        return $result;
    }

    /**
     * One admin's due and overdue tasks.
     *
     * @param int $adminId
     * @param int $windowDays
     * @return array<int, array<string, mixed>>
     */
    private function deadlinesFor(int $adminId, int $windowDays): array
    {
        $deadlines = (new TaskDeadlineService(null, $this->today, $this->access))
            ->collect($windowDays, $adminId);

        if ($deadlines === []) {
            return [];
        }

        // ⚠️ A HELD TASK (snoozed or Someday) IS LEFT OUT, on the RECIPIENT's
        // day — the same definition every list of their tasks uses.
        $held = Task::query()
            ->whereIn('tasks.id', array_column($deadlines, 'id'))
            ->heldBy($adminId, app(HostClock::class)->nowFor($adminId)->format('Y-m-d'))
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        return array_values(array_filter($deadlines, static fn (array $row): bool => !in_array($row['id'], $held, true)));
    }

    /**
     * How far ahead to look.
     *
     * The same number the due-soon badges use, so the mail and the page cannot
     * disagree about what "due soon" means.
     *
     * @return int
     */
    private function windowDays(): int
    {
        // The setting first and the config behind it, exactly as before —
        // moved into TaskSettings only so that Settings › Reminders, which is
        // now the screen that writes `tasks_due_soon_days`, reads it back
        // through the same resolver.
        return TaskSettings::dueSoonDays();
    }

    /**
     * Admins entitled to hear about Tasks, minus the ones who said no.
     *
     * Entitlement is the module gate only. WHICH tasks each of them then sees
     * is decided per space by TaskAccessService, inside deadlinesFor().
     *
     * @return array<int, array{id: int, name: string, username: string, email: string, language: string, avatar_url: string|null}>
     */
    private function recipients(): array
    {
        $ids = $this->access->appViewerIds();

        if (!$ids) {
            return [];
        }

        // No store on this instance means nobody has opted out, which is the
        // same answer as an empty result — the store returns [] either way.
        $optedOut = app(TaskPreferences::class)->usersWith($ids, self::OPT_OUT_SETTING, 'off');

        $ids = array_values(array_diff($ids, $optedOut));

        if (!$ids) {
            return [];
        }

        // ⚠️ ORDERED BY ID STILL, because the digest log and the `log` lines
        // this method feeds are read as a run in id order — the directory keys
        // its answer by id but promises no order, so the sort is explicit.
        $people = app(HostDirectory::class)->users($ids);

        ksort($people);

        return array_values($people);
    }

    /**
     * @param int $adminId
     * @param string $digestDate
     * @return bool
     */
    private function alreadySent(int $adminId, string $digestDate): bool
    {
        return DB::table('digest_log')
            ->where('user_id', $adminId)
            ->where('digest_date', $digestDate)
            ->exists();
    }

    /**
     * Take today for this admin, or discover somebody already has.
     *
     * @param int $adminId
     * @param string $digestDate
     * @param int $itemCount
     * @param bool $force
     * @return bool True when the claim is ours and the mail should go.
     */
    private function claim(int $adminId, string $digestDate, int $itemCount, bool $force): bool
    {
        if ($force) {
            $this->releaseClaim($adminId, $digestDate);
        }

        return DB::table('digest_log')->insertOrIgnore([
            'user_id' => $adminId,
            'digest_date' => $digestDate,
            'item_count' => $itemCount,
        ]) === 1;
    }

    /**
     * @param int $adminId
     * @param string $digestDate
     * @return void
     */
    private function releaseClaim(int $adminId, string $digestDate): void
    {
        DB::table('digest_log')
            ->where('user_id', $adminId)
            ->where('digest_date', $digestDate)
            ->delete();
    }

    /**
     * @param string $to
     * @param string $name
     * @param array<int, array<string, mixed>> $deadlines
     * @param string $locale
     * @return void
     */
    private function mail(string $to, string $name, array $deadlines, string $locale): void
    {
        $previousLocale = app()->getLocale();
        app()->setLocale($locale);

        try {
            $subject = __('app.digest_subject', ['count' => count($deadlines)]);
            // Where the reader goes to stop this. The digest is on unless they
            // said otherwise, so the address is the opt-out and the body has to
            // carry the sentence with or without it — getFullUrl() is absent
            // from some console bootstraps, and this runs from the scheduler.
            $settingsUrl = function_exists('getFullUrl')
                ? getFullUrl('/account/notifications')
                : null;
            $html = view('app.emails.digest', [
                'name' => $name,
                'deadlines' => $deadlines,
                'settingsUrl' => $settingsUrl,
            ])->render();

            $altBody = $this->plainText($deadlines)
                . "\n\n" . __('app.digest_footer', ['app' => config('app.name')])
                . ' ' . __('app.notify_email_manage', ['app' => config('app.name')])
                . ($settingsUrl !== null ? "\n" . $settingsUrl : '');
            $fromName = (string) config('app.name');
        } finally {
            // Restored before the send so a throw cannot leave the whole
            // process in the recipient's language.
            app()->setLocale($previousLocale);
        }

        // ⚠️ THE false IS TURNED BACK INTO A THROW. The contract answers with a
        // bool because a standalone host cannot raise this application's
        // exception class, but run() catches a Throwable to release the day's
        // claim — a digest that failed to send must not count as sent, or the
        // reader loses the day's mail entirely.
        if (!app(HostMailer::class)->send($to, $subject, $html, $name, $altBody, $fromName)) {
            throw new RuntimeException('Task digest mail was not accepted for ' . $to);
        }
    }

    /**
     * @param array<int, array<string, mixed>> $deadlines
     * @return string
     */
    private function plainText(array $deadlines): string
    {
        $lines = [];

        foreach ($deadlines as $deadline) {
            $lines[] = sprintf(
                '- %s (%s) — %s',
                $deadline['name'],
                $deadline['context'] ?? '',
                $deadline['date_formatted'] ?? ''
            );
        }

        return implode("\n", $lines);
    }
}
