<?php

namespace Tests\Unit;

use App\Contracts\HostMailer;
use Illuminate\Support\Facades\Mail;
use Tests\UnitTestCase;

/**
 * The sender's display name, which {@see \App\Support\Mailer} declared and
 * dropped.
 *
 * ⚠️ FOUR CALLERS HAD BEEN PASSING IT SINCE THE CLASS WAS WRITTEN. The contract
 * names a `$fromName`, so every one of them had reason to believe it set one;
 * the closure handed to `Mail::html()` simply did not `use` it, and the From
 * line came from `MAIL_FROM_NAME` alone. Nothing failed, which is why it
 * survived — a dead argument reads exactly like a live one.
 *
 * ⚠️ IT EXTENDS `UnitTestCase`, AGENTS.md's rule: this needs the container for
 * the Mail facade and the config, and no schema at all.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Unit/MailerFromNameTest.php
 */
final class MailerFromNameTest extends UnitTestCase
{
    /**
     * @return array<int, \Symfony\Component\Mime\Email>
     */
    private function posted(): array
    {
        /** @var \Symfony\Component\Mailer\Transport\NullTransport|\Illuminate\Mail\Transport\ArrayTransport $transport */
        $transport = Mail::mailer()->getSymfonyTransport();

        return array_map(
            static fn ($sent) => $sent->getOriginalMessage(),
            iterator_to_array($transport->messages())
        );
    }

    public function test_a_named_sender_reaches_the_message(): void
    {
        app(HostMailer::class)->send(
            'someone@piju.test',
            'A subject',
            '<p>A body</p>',
            'Ada Lovelace',
            'A body',
            'PiJu Security',
        );

        $from = $this->posted()[0]->getFrom();

        $this->assertCount(1, $from);
        $this->assertSame('PiJu Security', $from[0]->getName());
        // ⚠️ THE ADDRESS IS STILL THE CONFIGURED ONE. Only the display name is
        // the caller's; a mail that chose its own envelope sender would be one
        // that no verified sending domain stands behind.
        $this->assertSame((string) config('mail.from.address'), $from[0]->getAddress());
    }

    public function test_a_caller_that_names_nobody_keeps_the_configured_sender(): void
    {
        app(HostMailer::class)->send('someone@piju.test', 'A subject', '<p>A body</p>');

        $from = $this->posted()[0]->getFrom();

        $this->assertSame((string) config('mail.from.address'), $from[0]->getAddress());
        $this->assertSame((string) config('mail.from.name'), $from[0]->getName());
    }
}
