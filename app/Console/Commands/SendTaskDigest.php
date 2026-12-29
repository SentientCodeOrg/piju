<?php
/**
 * Send Task Digest Command
 *
 * One mail per person: the tasks assigned to THEM, in every workspace they
 * belong to, that are overdue or fall due inside the configured window.
 *
 * Usage:
 *   php artisan tasks:send-digest
 *   php artisan tasks:send-digest --test
 *   php artisan tasks:send-digest --force
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Services\TaskDigestService;
use Throwable;

class SendTaskDigest extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:send-digest
                            {--test : Report what would be sent without sending or recording anything}
                            {--force : Send again even if today\'s digest already went out}';

    /**
     * The digest's recipient list comes from `tenant_users` — blind here and
     * it mails nobody, indistinguishable from a quiet day with nothing due.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['tenant_users'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Email each admin their own task deadlines that are due or overdue';

    /**
     * Execute the console command.
     *
     * @return int
     */
    public function handle(): int
    {
        // Non-zero on a send failure so the scheduler's own logging notices;
        // "nobody had anything due" is a success, not a failure.
        //
        // The literals are deliberate. Command::SUCCESS and Command::FAILURE
        // exist at runtime (0 and 1, from Symfony's Command) but PHPStan cannot
        // resolve them through Laravel's subclass at this level, and the
        // static-analysis gate fires on new findings — the sibling
        // SendProjectDeadlineDigest only passes because its copy predates the
        // baseline.
        $people = [];

        // One workspace that cannot be read must not cost everybody their mail:
        // the rest is still sent, and the run still fails.
        try {
            $exit = $this->eachTenant(function (object $tenant) use (&$people): int {
                try {
                    $people = (new TaskDigestService())->gather($people);
                } catch (Throwable $e) {
                    return $this->unreadable($tenant->name, $e);
                }

                return self::SUCCESS;
            });
        } catch (Throwable $e) {
            $exit = $this->unreadable('sweep', $e);
        }

        return max($exit, $this->sendDigest($people));
    }

    private function unreadable(string $what, Throwable $e): int
    {
        report($e);
        $this->error(sprintf('— %s: %s', $what, $e->getMessage()));

        return self::FAILURE;
    }

    /**
     * Mail what every workspace together had for each person.
     *
     * @param array<int, array{person: array<string, mixed>, deadlines: array<int, array<string, mixed>>}> $people
     */
    private function sendDigest(array $people): int
    {
        $testMode = (bool) $this->option('test');

        if ($testMode) {
            $this->warn('TEST MODE: no mail is sent and nothing is recorded.');
        }

        $result = (new TaskDigestService())->deliver($people, $testMode, (bool) $this->option('force'));

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        // 'nothing due' is reported apart from 'skipped' on purpose: one is
        // people who had no work outstanding, the other is people who should
        // have been mailed and were not. Reading them as one number would make
        // a quiet day look like a fault.
        $this->info(sprintf(
            '%s: %d, nothing due: %d, skipped: %d, errors: %d, items: %d',
            $testMode ? 'Would send' : 'Sent',
            $result['sent'],
            $result['nothing_due'],
            $result['skipped'],
            $result['errors'],
            $result['items']
        ));

        // ⚠️ NON-ZERO ON A SEND FAILURE, so the scheduler's own logging notices.
        // A digest is once a day: a failure that reports success is a day of
        // nobody's morning mail, found by somebody asking rather than by the
        // machine. One person's failure fails the run, which is right, because
        // the run is the thing that was supposed to have mailed everybody.
        return $result['errors'] > 0 ? 1 : 0;
    }
}
