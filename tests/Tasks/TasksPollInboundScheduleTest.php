<?php

namespace SentientOS\Tests\Tasks;

use App\Console\Commands\PollTaskInboundMail;
use App\Services\Mail\Inbound\ImapInboundSource;
use App\Services\Mail\TasksMailboxSettings;
use Illuminate\Console\Scheduling\CallbackEvent;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Tests\TestCase;

/**
 * `tasks:poll-inbound` is the only thing that reads the tasks mailbox, so its
 * presence in the scheduler IS the feature rather than a detail of it.
 *
 * Phase E1 of dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. The
 * product's other eight scheduler entries are unpinned and so is ticketing's own
 * poller; this one is pinned because everything else about email-to-task can be
 * perfectly correct while the feature does nothing at all, and the symptom of
 * that — mail sitting unread in a mailbox nobody looks at — reaches nobody.
 * {@see \SentientOS\Tests\Feature\Console\MeetPollScheduleTest} is the precedent
 * and makes the same argument about a poll that shipped unscheduled.
 *
 * The three facts below are the three the ticketing block's comment argues for,
 * and each of them cost somebody something to learn.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TasksPollInboundScheduleTest.php
 */
final class TasksPollInboundScheduleTest extends TestCase
{
    private const COMMAND = 'tasks:poll-inbound';

    /**
     * The scheduled event whose command line invokes COMMAND.
     *
     * @return Event|null
     */
    private function event(): ?Event
    {
        foreach (app(Schedule::class)->events() as $event) {
            if (str_contains($event->command ?? '', self::COMMAND)) {
                return $event;
            }
        }

        return null;
    }

    /**
     * ⚠️ THIS TEST USED TO ASSERT THE OPPOSITE, and the history is the point.
     * `tasks:poll-inbound` was deliberately unscheduled because it creates a
     * task in the recipient's personal space: `spaces` is tenant-scoped and
     * `mail_tokens` is not, so a token names a PERSON and a person can belong to
     * two workspaces. Run with no context, row-level security showed the
     * poller no space at all and every message became a `no_space` ledger row —
     * for everybody, in silence. The old test went red the moment somebody
     * scheduled it, which is exactly the moment the question had to be answered.
     *
     * It was answered on 2026-09-02: the recipient's DEFAULT WORKSPACE, which
     * is what the product already uses everywhere a create arrives with no
     * board, re-checked against `tenant_users`. So this now asserts the
     * schedule, and the three tests below it — cadence, mutex, subprocess — have
     * come back off skip.
     *
     * ⚠️ A PER-TENANT ADDRESS IS STILL THE BETTER SHAPE. Nothing here forecloses
     * it: with one address per workspace the token would carry the
     * workspace and nobody would need a default at all.
     */
    public function test_the_inbound_poll_is_scheduled(): void
    {
        $this->assertNotNull(
            $this->event(),
            self::COMMAND . ' is not scheduled, so no forwarded mail becomes a task and nobody is '
            . 'told why — the failure this whole feature was written to avoid.'
        );
    }

    /**
     * The cadence and the mutex expiry below were each bought with an incident,
     * and were kept skipped rather than deleted through the whole time this
     * command was unscheduled. They run again now.
     *
     * @return void
     */
    private function skipUntilScheduled(): void
    {
        // ⚠️ KEPT AS AN ASSERTION RATHER THAN DELETED. These three facts are
        // only checkable while the command is scheduled, and each was bought
        // with an incident; if it is ever unscheduled again they should fail
        // loudly here rather than quietly pass against nothing.
        $this->assertNotNull(
            $this->event(),
            self::COMMAND . ' is not scheduled, so the cadence and mutex below describe nothing.'
        );
    }

    /**
     * ⚠️ EVERY MINUTE IS THE PROMISE, not a cadence somebody picked. The
     * proposal's sentence is "forward a mail to your own secret address and it is
     * in your backlog by the next minute", and it costs nothing when no mailbox
     * is configured: the command asks TasksMailboxSettings first and exits
     * without connecting.
     */
    public function test_it_runs_every_minute(): void
    {
        $this->skipUntilScheduled();

        $event = $this->event();
        $this->assertNotNull($event);

        $this->assertSame('* * * * *', $event->expression);
    }

    /**
     * ⚠️ THE EXPIRY IS THE LESSON, NOT THE MUTEX. `withoutOverlapping()` alone
     * takes the framework's default of 1440 minutes; a mutex stranded by a PHP
     * fatal mid-parse then blocks every later poll for a day. Ticketing lost 8
     * hours of inbound mail to exactly that, and its block in routes/console.php
     * carries the note. At a per-minute cadence the expiry has to be small.
     */
    public function test_it_does_not_overlap_and_its_mutex_expires_quickly(): void
    {
        $this->skipUntilScheduled();

        $event = $this->event();
        $this->assertNotNull($event);

        $this->assertTrue($event->withoutOverlapping);
        $this->assertLessThanOrEqual(
            5,
            $event->expiresAt,
            'A stranded overlap mutex is mail nobody receives until it expires.'
        );
    }

    /**
     * ⚠️ A SUBPROCESS, NOT AN INLINE CALLBACK. This command parses untrusted
     * mail, and memory exhaustion in a parser is a PHP fatal rather than a
     * Throwable — no catch, no finally, no shutdown handler. Run in-process that
     * fatal kills `schedule:run` itself, taking every other scheduled job with it
     * and stranding the mutex above. As its own process it is a non-zero exit
     * code.
     */
    public function test_it_runs_as_a_subprocess(): void
    {
        $this->skipUntilScheduled();

        $event = $this->event();
        $this->assertNotNull($event);

        $this->assertNotInstanceOf(CallbackEvent::class, $event);
    }

    /**
     * ⚠️ THE FOURTH FACT, AND THE NEWEST. `ImapInboundSource` defaults to
     * committing each UID as it hands the message over, with `ack()` a no-op —
     * which is right for ticketing and DonorCare and was catastrophic here: a
     * handler that threw left no task, no ledger row and no UID to come back to.
     * The poller opts into commit-on-ack, and a flag that quietly flipped back
     * would restore that with every other test still green.
     */
    public function test_the_poller_reads_through_a_commit_on_ack_source(): void
    {
        $source = $this->sourceFor(new TasksMailboxSettings());

        $this->assertInstanceOf(ImapInboundSource::class, $source);
        $this->assertTrue(
            $source->commitsOnAck(),
            'Without commit-on-ack a message whose handling throws is lost, not retried.'
        );
    }

    /**
     * ⚠️ THE TRANSPORT THE SETTING NAMES, AND NOTHING ELSE DECIDES IT. The two
     * sources read different mailboxes; picking the wrong one is a poller that
     * connects, succeeds, and finds nothing — which looks exactly like nobody
     * forwarding anything, the failure this whole feature's comments keep
     * naming as the worst to diagnose.
     */
    public function test_the_transport_setting_decides_which_source_is_built(): void
    {
        \App\Support\SystemSettings::set(TasksMailboxSettings::KEY_SOURCE, TasksMailboxSettings::SOURCE_RESEND);
        \App\Support\SystemSettings::clearCache();

        $this->assertInstanceOf(
            \App\Services\Mail\Inbound\ResendInboundSource::class,
            $this->sourceFor(new TasksMailboxSettings())
        );

        \App\Support\SystemSettings::set(TasksMailboxSettings::KEY_SOURCE, TasksMailboxSettings::SOURCE_IMAP);
        \App\Support\SystemSettings::clearCache();

        $this->assertInstanceOf(
            ImapInboundSource::class,
            $this->sourceFor(new TasksMailboxSettings())
        );
    }

    /**
     * @param TasksMailboxSettings $mailbox
     * @return \App\Services\Mail\Inbound\InboundMailSource
     */
    private function sourceFor(TasksMailboxSettings $mailbox): \App\Services\Mail\Inbound\InboundMailSource
    {
        $command = new class extends PollTaskInboundMail {
            public function sourceForTest(TasksMailboxSettings $mailbox): \App\Services\Mail\Inbound\InboundMailSource
            {
                return $this->source($mailbox);
            }
        };

        return $command->sourceForTest($mailbox);
    }

    /**
     * The ledger's other scheduled half: skip rows are trimmed, weekly.
     */
    public function test_the_ledger_prune_is_scheduled_and_does_not_overlap(): void
    {
        $event = null;

        foreach (app(Schedule::class)->events() as $candidate) {
            if (str_contains($candidate->command ?? '', 'tasks:prune-mail-ledger')) {
                $event = $candidate;
                break;
            }
        }

        $this->assertNotNull(
            $event,
            'tasks:prune-mail-ledger is not registered — the ledger grows by one row per stranger\'s letter, for ever.'
        );
        $this->assertTrue($event->withoutOverlapping);
        $this->assertNotInstanceOf(CallbackEvent::class, $event);
    }
}
