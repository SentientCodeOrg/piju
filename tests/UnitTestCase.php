<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

/**
 * The application, and no database lifecycle at all.
 *
 * ⚠️ FOR A TEST THAT NEEDS THE CONTAINER BUT NOT THE SCHEMA — a service read
 * out of `config()`, a string read out of `__()`, a value object built by hand.
 * {@see \Tests\TestCase} empties the tables this test never filled and seeds an
 * workspace it never reads: measured, that is ~850ms of TRUNCATE plus a
 * second connection's handshake, per test, spent on nothing.
 *
 * ⚠️ AND IT IS NOT THE DEFAULT. Most of `tests/Unit` needs no container either
 * and extends PHPUnit's own TestCase, which is faster still — reach for that
 * first, and for this only when `app()`, `config()` or `__()` is what the test
 * is about.
 *
 * ⚠️ A TEST THAT TOUCHES THE DATABASE FROM HERE IS A TEST WITHOUT ISOLATION.
 * Nothing is truncated before it and nothing is seeded, so it reads whatever
 * the last run left and writes into the next one. If a test needs a row, it
 * belongs on {@see \Tests\TestCase}.
 *
 * @package Tests
 */
abstract class UnitTestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ `@vite` THROWS WITHOUT A BUILD — the same stand-in Tests\TestCase
        // installs, and for the same reason: a test that renders anything would
        // otherwise fail on a missing manifest rather than on its own subject.
        $this->app->instance(\Illuminate\Foundation\Vite::class, new \Tests\Support\ResolvingVite());
    }
}
