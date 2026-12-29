<?php

namespace Tests\Unit;

use App\Models\User;
use App\Support\Demo;
use Illuminate\Support\Carbon;
use Tests\UnitTestCase;

/**
 * The demo account's one predicate.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Unit/DemoTest.php
 */
final class DemoTest extends UnitTestCase
{
    private function on(): void
    {
        config(['piju.demo' => ['email' => 'Demo@piju.test', 'password' => 'piju-demo']]);
    }

    private function user(string $email): User
    {
        return (new User())->forceFill(['email' => $email]);
    }

    public function test_off_unless_both_values_are_set(): void
    {
        config(['piju.demo' => ['email' => 'demo@piju.test', 'password' => null]]);

        $this->assertFalse(Demo::enabled());
        $this->assertFalse(Demo::is($this->user('demo@piju.test')));
        $this->assertFalse(Demo::isAddress('demo@piju.test'));
    }

    public function test_the_family_is_the_demo_and_its_plus_addresses(): void
    {
        $this->on();

        $this->assertTrue(Demo::is($this->user('demo@piju.test')));
        $this->assertTrue(Demo::is($this->user('DEMO+sam@PIJU.test')));
        $this->assertSame('demo+giulia@piju.test', Demo::memberEmail('giulia'));
        $this->assertTrue(Demo::isAddress(' demo+anything@piju.test '));
        $this->assertFalse(Demo::is($this->user('demo@other.test')));
        $this->assertFalse(Demo::is($this->user('ademo@piju.test')));
        $this->assertFalse(Demo::is($this->user('demo+x@piju.test.evil')));
        $this->assertFalse(Demo::is(null));
    }

    public function test_minutes_to_the_next_half_hour(): void
    {
        $this->assertSame(1, Demo::minutesToReset(Carbon::parse('2026-10-08 10:29:40')));
        $this->assertSame(29, Demo::minutesToReset(Carbon::parse('2026-10-08 10:31:00')));
        $this->assertSame(30, Demo::minutesToReset(Carbon::parse('2026-10-08 11:00:00')));
    }

    public function test_the_refusal_is_a_sentence_in_every_locale(): void
    {
        foreach (['en', 'it', 'de'] as $locale) {
            app()->setLocale($locale);
            $this->assertNotSame('demo.refused', Demo::refusal());
        }
    }
}
