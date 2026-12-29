<?php
/**
 * Poll Task Inbound Mail Command
 *
 * Fetches whatever staff have forwarded to their secret email-to-task addresses
 * and turns each matched message into a task in the sender's own backlog. Runs
 * every minute (see routes/console.php).
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E1.
 *
 * ⚠️ A QUIET NO-OP WHEN THERE IS NO MAILBOX, and that is the state every
 * instance ships in. {@see TasksMailboxSettings::isPollable()} is asked
 * first, so a per-minute scheduler entry on an instance that never turns this on
 * costs a handful of cached settings reads and an exit — no connection, no log
 * line, nothing in the output but a sentence for a human who ran it by hand.
 *
 * ⚠️ Scheduled with `Schedule::command()`, NOT `Schedule::call()`, for the reason
 * written beside ticketing's and DonorCare's pollers: this parses untrusted
 * mail, and memory exhaustion in a parser is a PHP fatal rather than a Throwable
 * — no catch, no finally, no shutdown handler. Run in-process it would kill
 * `schedule:run` itself, stranding every other scheduled job and holding the
 * overlap mutex for its full expiry; ticketing lost 8 hours of inbound mail to
 * exactly that in July 2026. As its own subprocess the same fatal is a non-zero
 * exit code.
 *
 * The memory limit is raised for the same measured reason both of those raise
 * it: parsing one message costs 7-10x its raw size end to end, and a subprocess
 * can be given headroom a web request cannot.
 *
 * Usage:
 *   php artisan tasks:poll-inbound
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\Mail\Inbound\ImapInboundSource;
use App\Services\Mail\Inbound\InboundMailSource;
use App\Services\Mail\Inbound\ImapLimits;
use App\Services\Mail\Inbound\ResendInboundApi;
use App\Services\Mail\Inbound\ResendInboundSource;
use App\Services\Mail\TasksImapStateStore;
use App\Services\Mail\TasksResendStateStore;
use App\Services\Mail\TasksInboundMailService;
use App\Services\Mail\TasksMailboxSettings;
use Illuminate\Console\Command;

class PollTaskInboundMail extends Command
{
    /**
     * The name and signature of the console command.
     *
     * ⚠️ NO `--mailbox` OPTION, unlike its two siblings. There is exactly one
     * tasks mailbox by construction — see {@see TasksMailboxSettings} — so an
     * option to pick one would be an option with one legal value.
     *
     * @var string
     */
    protected $signature = 'tasks:poll-inbound';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Turn mail forwarded to a secret tasks address into tasks';

    /**
     * Execute the console command.
     *
     * @param TasksInboundMailService $inbound
     * @return int
     */
    public function handle(TasksInboundMailService $inbound): int
    {
        $mailbox = new TasksMailboxSettings();

        // ⚠️ BEFORE ANYTHING ELSE, INCLUDING THE memory_limit RAISE. See the
        // class header: on an instance with no mailbox this is where the command
        // ends, every minute, in silence.
        if (!$mailbox->isPollable()) {
            $this->info('No tasks mailbox configured; nothing to poll.');

            // The literal is deliberate — {@see SendTaskReminders}' note, and
            // the convention of every command in this family. `Command::SUCCESS`
            // exists at runtime (0, from Symfony's Command) but PHPStan cannot
            // resolve it through Laravel's subclass at this level, and the
            // static-analysis gate fires on new findings.
            return 0;
        }

        @ini_set('memory_limit', (string) config('tasks.imap.memory_limit', '768M'));

        $source = $this->source($mailbox);

        // ⚠️ NO try/catch AROUND THIS. Its two siblings poll several mailboxes
        // and catch so one failure does not stop the others; there is only one
        // here, and the shared poller already swallows every connection and
        // parse error inside `fetch()` and records it through the state store.
        // Wrapping it again would only convert a genuine bug into a log line.
        $stats = $inbound->processPending($source, $mailbox);

        $this->info(sprintf(
            'Tasks inbound poll complete: processed=%d skipped=%d errors=%d',
            $stats['processed'],
            $stats['skipped'],
            $stats['errors']
        ));

        // Literals, as above.
        return $stats['errors'] > 0 ? 1 : 0;
    }

    /**
     * The source this poller reads through.
     *
     * ⚠️ `commitOnAck: true` IS THE RETRY, AND IT IS OPTED INTO HERE RATHER THAN
     * IN THE SOURCE. In the default mode {@see ImapInboundSource::fetch()}
     * commits each UID as it hands the message over and `ack()` does nothing —
     * so a message whose handling threw (a deadlock inside the create
     * transaction, say) left no task, no ledger row and no UID to come back to:
     * gone, with one log line. In this mode the watermark waits for the ack, and
     * {@see TasksInboundMailService::processPending()} withholds it on a failure.
     *
     * ⚠️ TICKETING AND DONORCARE DELIBERATELY STAY ON THE DEFAULT. The mode
     * re-offers any UID acked above a failed one, which is free only for a
     * consumer with an idempotency ledger — and only this module has one.
     *
     * ⚠️ A METHOD RATHER THAN FOUR LINES IN `handle()`, so the mode can be
     * asserted without an IMAP server: a flag that silently flipped back to
     * false would restore the bug with every test still green.
     *
     * ⚠️ AND THE OTHER TRANSPORT NEEDS NO MODE, because it never had the bug
     * the mode exists for. {@see ResendInboundSource} moves its watermark on
     * `ack()` only — there is no second behaviour to opt into, so there is no
     * flag that can silently flip back.
     *
     * @param TasksMailboxSettings $mailbox
     * @return InboundMailSource
     */
    protected function source(TasksMailboxSettings $mailbox): InboundMailSource
    {
        if ($mailbox->source() === TasksMailboxSettings::SOURCE_RESEND) {
            return new ResendInboundSource(
                new ResendInboundApi((string) config('services.resend.key', '')),
                new TasksResendStateStore(),
                ImapLimits::fromConfig('tasks.imap'),
                'Tasks Resend',
            );
        }

        return new ImapInboundSource(
            $mailbox,
            new TasksImapStateStore(),
            ImapLimits::fromConfig('tasks.imap'),
            'Tasks IMAP',
            commitOnAck: true,
        );
    }
}
