<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * `piju:mail-test`, which exists because the failure it looks for is silent.
 *
 * ⚠️ THE ONE THAT MATTERS IS THE `log` CASE. Nothing throws there, the message
 * is "sent", and the deployment is one where a second-factor code is minted,
 * hashed, stored and never delivered. A command that reported success would be
 * a second way of not finding out.
 *
 * @package Tests\Feature
 */
class MailTestCommandTest extends TestCase
{
    public function test_it_sends_through_the_configured_mailer(): void
    {
        Mail::fake();
        Config::set('mail.default', 'resend');

        $this->artisan('piju:mail-test', ['address' => 'someone@example.test'])
            ->expectsOutputToContain('mailer:  resend')
            ->assertExitCode(0);
    }

    /** Handing a message to the logger is not delivering it. */
    public function test_the_log_mailer_is_reported_as_a_failure(): void
    {
        Mail::fake();
        Config::set('mail.default', 'log');

        $this->artisan('piju:mail-test', ['address' => 'someone@example.test'])
            ->expectsOutputToContain('Nothing was delivered')
            ->assertExitCode(1);
    }

    public function test_an_address_that_is_not_one_is_refused_before_anything_is_sent(): void
    {
        Mail::fake();

        $this->artisan('piju:mail-test', ['address' => 'not-an-address'])
            ->assertExitCode(1);

        Mail::assertNothingSent();
    }
}
