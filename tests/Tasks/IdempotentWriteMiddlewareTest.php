<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Middleware\IdempotentWrite;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A write the offline outbox may send twice, executed once.
 *
 * ⚠️ THE CASE WITH TEETH is completing a REPEATING task: each completion spawns
 * a successor, so a duplicate replay grows a row nobody added. The queue's lease
 * narrows that window and cannot close it — localStorage's read-modify-write is
 * not atomic — and a reply lost on the way back is in any case
 * indistinguishable from a request that never arrived.
 *
 * ⚠️ AND IT CAUGHT THE PORT LOSING THE WHOLE MECHANISM. Arriving here the
 * table had no migration, the `idempotent` alias was registered nowhere, and
 * `isDuplicateKey()` still tested MySQL's 23000 rather than Postgres's 23505 —
 * three independent breaks, each of which on its own makes the guard degrade
 * to nothing and answer 200. That is what the degradation test at the foot of
 * this file now pins deliberately, so "the guard is absent" can never again
 * look like "the guard is working".
 *
 * Run with:
 *   php artisan test tests/Tasks/IdempotentWriteMiddlewareTest.php
 */
final class IdempotentWriteMiddlewareTest extends TestCase
{
    use BuildsTaskSchema;

    private const KEY = 'abcdef0123456789abcdef';

    /** The person who mints the key. */
    private User $owner;

    /** Somebody else, who must never be handed their answer. */
    private User $stranger;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ REAL ROWS, NOT UNSAVED MODELS. `request_idempotency.user_id` is a
        // foreign key now, so a claim by a person who does not exist fails with
        // 23503 — which `isDuplicateKey()` correctly says is not a duplicate,
        // so the middleware would let the write through and every assertion
        // below would be about a guard that never ran.
        $this->owner = $this->admin('owner');
        $this->stranger = $this->admin('stranger');

        Auth::setUser($this->owner);
    }

    // --- inert unless asked ---

    public function test_a_request_without_the_header_passes_straight_through(): void
    {
        // Every existing caller of these routes: the board, the drawer, curl, a
        // test. Adding this middleware to a route must change nothing for them.
        $ran = 0;

        $response = $this->send(null, function () use (&$ran) {
            $ran++;

            return $this->ok(['dependents' => []]);
        });

        $this->assertSame(1, $ran);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame(0, DB::table('request_idempotency')->count());
    }

    public function test_a_malformed_key_is_treated_as_no_key_rather_than_an_error(): void
    {
        // Refusing would turn a client bug into lost work, and the reader would
        // see a task refuse to close for a reason nothing on screen explains.
        foreach (['short', 'has spaces in it here', str_repeat('x', 65), 'semi;colon;injection'] as $bad) {
            $ran = 0;
            $response = $this->send($bad, function () use (&$ran) {
                $ran++;

                return $this->ok();
            });

            $this->assertSame(1, $ran, $bad);
            $this->assertSame(200, $response->getStatusCode(), $bad);
        }

        $this->assertSame(0, DB::table('request_idempotency')->count());
    }

    public function test_a_guest_is_passed_through_because_a_key_has_nobody_to_belong_to(): void
    {
        Auth::logout();
        $ran = 0;

        $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(1, $ran);
        $this->assertSame(0, DB::table('request_idempotency')->count());
    }

    // --- executed once ---

    public function test_the_second_arrival_is_answered_from_the_first_and_not_re_executed(): void
    {
        $ran = 0;
        $work = function () use (&$ran) {
            $ran++;

            return $this->ok(['dependents' => [4, 5]]);
        };

        $first = $this->send(self::KEY, $work);
        $second = $this->send(self::KEY, $work);

        $this->assertSame(1, $ran, 'the work happened once');
        $this->assertSame(200, $second->getStatusCode());
        $this->assertSame($first->getContent(), $second->getContent(), 'and the same answer came back');
        $this->assertSame('1', $second->headers->get(IdempotentWrite::REPLAY_HEADER));
        $this->assertNull($first->headers->get(IdempotentWrite::REPLAY_HEADER));
    }

    /**
     * ⚠️ A BODY TOO BIG TO KEEP IS SAID SO, NOT ANSWERED AS A BARE SUCCESS.
     *
     * The cap existed for storage, and the comment defending it said storing
     * nothing was safe "because answerFrom() falls back to a bare success,
     * which is what the outbox needs and all it reads". True — of the one
     * client that existed. The command endpoint returns a RESULT PER COMMAND,
     * so a replayed batch of fifty answering `{"success": true}` with no
     * results told the client everything worked and left which of them applied
     * unknowable. A 200, a success flag, and nothing to act on.
     *
     * The status is still 200 because the work still happened — that is the
     * guarantee the key makes and it survives losing the body. What the flag
     * says is that this response is a SUBSTITUTE.
     *
     * (Found by sentient-os-7e, building the caller the comment had not
     * imagined.)
     */
    public function test_a_response_too_large_to_keep_says_so_rather_than_claiming_bare_success(): void
    {
        $ran = 0;
        $work = function () use (&$ran) {
            $ran++;

            // Comfortably over the cap, shaped like a batch carrying a
            // conflicting value back for each of fifty commands.
            return $this->ok(['results' => array_fill(0, 50, str_repeat('x', 2000))]);
        };

        $first = $this->send(self::KEY, $work);
        $second = $this->send(self::KEY, $work);

        $this->assertSame(1, $ran, 'the work still happened exactly once');
        $this->assertSame(200, $second->getStatusCode(), 'and it still succeeded');

        $body = json_decode((string) $second->getContent(), true);

        $this->assertTrue($body[IdempotentWrite::UNRETAINED] ?? false, 'the replay must admit the body is gone');
        $this->assertArrayNotHasKey(
            'results',
            $body,
            'and must not appear to be the original: an empty results array reads as "nothing applied"'
        );
    }

    /**
     * The other side of it, or the assertion above passes against a middleware
     * that has simply stopped storing bodies at all.
     */
    public function test_a_response_within_the_cap_is_replayed_whole(): void
    {
        $work = fn () => $this->ok(['results' => ['one', 'two']]);

        $first = $this->send(self::KEY, $work);
        $second = $this->send(self::KEY, $work);

        $this->assertSame($first->getContent(), $second->getContent());

        $body = json_decode((string) $second->getContent(), true);

        $this->assertSame(['one', 'two'], $body['results']);
        $this->assertArrayNotHasKey(IdempotentWrite::UNRETAINED, $body);
    }

    public function test_a_refusal_the_server_decided_is_replayed_too(): void
    {
        // A 422 asked again produces the same 422; storing it means the outbox
        // learns the answer without the server re-deciding it.
        $ran = 0;
        $work = function () use (&$ran) {
            $ran++;

            return new JsonResponse(['success' => false, 'error' => 'Already closed'], 422);
        };

        $this->send(self::KEY, $work);
        $second = $this->send(self::KEY, $work);

        $this->assertSame(1, $ran);
        $this->assertSame(422, $second->getStatusCode());
        $this->assertStringContainsString('Already closed', (string) $second->getContent());
    }

    public function test_a_claim_still_running_is_told_to_come_back_rather_than_refused(): void
    {
        // 425, not 409: the outbox DROPS a 409 and reports it to the reader as
        // refused, which would be a lie about a write the other tab is at this
        // moment completing successfully.
        DB::table('request_idempotency')->insert([
            'key'        => self::KEY,
            'user_id'   => (int) $this->owner->id,
            'method'     => 'POST',
            'path'       => '/items/9/complete',
            'status'     => null,
            'created_at' => now(),
        ]);

        $ran = 0;
        $response = $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(0, $ran, 'the work is not done twice while the first is in flight');
        $this->assertSame(425, $response->getStatusCode());
    }

    // --- what must never be replayed ---

    public function test_a_server_error_releases_the_key_so_the_retry_really_retries(): void
    {
        // A stored 500 would mean the outbox got the same 500 back from the
        // table without the server ever trying again, and gave up on a write a
        // working server would have accepted.
        $this->send(self::KEY, fn () => new JsonResponse(['error' => true], 503));

        $this->assertSame(0, DB::table('request_idempotency')->count(), 'no claim survives a 5xx');

        $ran = 0;
        $response = $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(1, $ran, 'and the retry is executed properly');
        $this->assertSame(200, $response->getStatusCode());
    }

    public function test_a_thrown_exception_releases_the_key_as_well(): void
    {
        try {
            $this->send(self::KEY, function () {
                throw new \RuntimeException('the database went away');
            });
            $this->fail('the exception must not be swallowed');
        } catch (\RuntimeException $e) {
            $this->assertSame('the database went away', $e->getMessage());
        }

        $this->assertSame(0, DB::table('request_idempotency')->count());
    }

    // --- a key belongs to one person, and to one endpoint ---

    public function test_another_persons_key_is_refused_rather_than_answered(): void
    {
        // Handing back the stored response would tell one person what happened
        // to another's write.
        $this->send(self::KEY, fn () => $this->ok(['dependents' => [4]]));

        Auth::setUser($this->stranger);

        $ran = 0;
        $response = $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(0, $ran);
        $this->assertSame(409, $response->getStatusCode());
        $this->assertStringNotContainsString('dependents', (string) $response->getContent());
    }

    public function test_the_same_key_against_a_different_endpoint_is_refused_not_answered(): void
    {
        // Answering it would hide a client bug by telling the caller its write
        // succeeded, with the body of an entirely different one.
        $this->send(self::KEY, fn () => $this->ok(['dependents' => [4]]), '/items/9/complete');

        $response = $this->send(self::KEY, fn () => $this->ok(), '/items/9/reopen');

        $this->assertSame(409, $response->getStatusCode());
    }

    // --- and it is not allowed to become an outage ---

    public function test_a_missing_table_lets_the_write_through_instead_of_refusing_it(): void
    {
        // A deploy that added this middleware before its migration ran. An
        // idempotency guard that turns into an outage is worse than a
        // duplicate, so the write must still land.
        $this->dropTableForTest('request_idempotency');

        $ran = 0;
        $response = $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(1, $ran);
        $this->assertSame(200, $response->getStatusCode());

        // ⚠️ AND THE SECOND ARRIVAL RUNS AS WELL — the honest statement of what
        // the degradation costs, asserted rather than left implied. Without the
        // table there is no claim to lose, so a replay executes a second time
        // and on a REPEATING task grows a successor nobody added. The port
        // shipped this state, and it was invisible precisely because the
        // response is an ordinary 200: only counting the executions separates
        // "guarded" from "guard absent".
        $this->send(self::KEY, function () use (&$ran) {
            $ran++;

            return $this->ok();
        });

        $this->assertSame(2, $ran, 'no table means no protection, and that is the trade');
    }

    // --- helpers ---

    /**
     * Push one request through the middleware.
     *
     * @param string|null $key
     * @param callable    $next
     * @param string      $path
     * @return \Symfony\Component\HttpFoundation\Response
     */
    private function send(?string $key, callable $next, string $path = '/items/9/complete')
    {
        $request = Request::create($path, 'POST', [], [], [], [], '{}');

        if ($key !== null) {
            $request->headers->set(IdempotentWrite::HEADER, $key);
        }

        return (new IdempotentWrite())->handle($request, fn () => $next());
    }

    /**
     * The shape TaskController answers a completion with.
     *
     * @param array $payload
     * @return JsonResponse
     */
    private function ok(array $payload = []): JsonResponse
    {
        return new JsonResponse(['success' => true] + $payload);
    }
}
