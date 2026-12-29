<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * `/up`, which is what the uptime monitor watches.
 *
 * ⚠️ IT MUST NOT START A SESSION, AND THAT IS THE WHOLE POINT OF THE ROUTE.
 * The monitor probes every 60 seconds; the page it used to watch was `/`, and
 * because that one is in the `web` group each probe minted and stored a guest
 * session — about 1,900 rows a day nobody would ever read. The health route is
 * registered outside that group, so it sets no cookie and writes nothing, and
 * this file is what keeps it that way: putting `/up` behind `web` would be a
 * one-word change with no visible symptom at all.
 *
 * ⚠️ AND IT MUST STILL PROVE THE DATABASE. `/` was, by accident, the only
 * thing checking that Postgres was answering; moving the monitor without
 * App\Providers\AppServiceProvider::provedTheHealthCheck() would have dropped
 * that check silently. The listener throws on a dead service and the route
 * turns a throw into a 500 — so a green answer here means both services spoke.
 */
class HealthCheckTest extends TestCase
{
    public function test_it_answers_up_when_postgres_and_redis_answer(): void
    {
        $response = $this->getJson('/up');

        $response->assertOk();
        $response->assertJson(['status' => 'up']);
    }

    public function test_it_sets_no_session_cookie(): void
    {
        $response = $this->get('/up');

        $response->assertOk();
        $response->assertCookieMissing((string) config('session.cookie'));

        // The XSRF cookie rides with the session, so its absence is the same
        // fact said twice — and it is the one a reader would spot in a browser.
        $response->assertCookieMissing('XSRF-TOKEN');
    }
}
