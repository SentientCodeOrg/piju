<?php

namespace Tests\Feature\Demo;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * Nothing is mailed to the shared demo account or its fake colleagues.
 *
 * ⚠️ THE ARRAY TRANSPORT, NEVER `Mail::fake()` / `Notification::fake()`. A
 * fake replaces the mailer, so `MessageSending` never fires and a test of the
 * listener passes with the listener deleted. The array transport is the real
 * mailer with a transport that keeps what it was given.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=demomail php vendor/bin/phpunit tests/Feature/Demo/DemoMailTest.php
 */
final class DemoMailTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config([
            'mail.default' => 'array',
            'piju.demo' => ['email' => 'demo@piju.test', 'password' => 'piju-demo'],
        ]);
        Mail::purge();
    }

    /** @param array<string, string|array<int, string>> $to  field => address(es) */
    private function send(array $to): int
    {
        Mail::raw('hello', function ($m) use ($to): void {
            foreach ($to as $field => $address) {
                $m->{$field}($address);
            }
            $m->subject('Test');
        });

        return count(Mail::mailer('array')->getSymfonyTransport()->messages());
    }

    public function test_mail_to_the_demo_is_dropped(): void
    {
        $this->assertSame(0, $this->send(['to' => 'demo@piju.test']));
    }

    public function test_mail_to_a_fake_colleague_is_dropped(): void
    {
        $this->assertSame(0, $this->send(['to' => 'demo+giulia@piju.test']));
    }

    public function test_a_real_recipient_with_the_demo_in_cc_or_bcc_is_dropped(): void
    {
        $this->assertSame(0, $this->send(['to' => 'real@piju.test', 'cc' => 'demo@piju.test']));
        $this->assertSame(0, $this->send(['to' => 'real@piju.test', 'bcc' => 'demo+sam@piju.test']));
    }

    public function test_a_normal_mail_is_sent(): void
    {
        $this->assertSame(1, $this->send(['to' => 'real@piju.test']));
    }

    public function test_the_guest_forgot_password_form_sends_the_demo_nothing(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'name' => 'Demo', 'full_name' => 'Demo', 'email' => 'demo@piju.test',
            'password_hash' => Hash::make('piju-demo'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->post('/forgot-password', ['email' => 'demo@piju.test']);

        $this->assertCount(0, Mail::mailer('array')->getSymfonyTransport()->messages());
    }

    public function test_the_guest_form_still_mails_a_real_person(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'name' => 'Real', 'full_name' => 'Real', 'email' => 'real@piju.test',
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->post('/forgot-password', ['email' => 'real@piju.test']);

        $this->assertCount(1, Mail::mailer('array')->getSymfonyTransport()->messages());
    }
}
