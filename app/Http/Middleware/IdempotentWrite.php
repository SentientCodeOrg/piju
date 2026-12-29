<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * A write the client may send twice, executed once.
 *
 * The offline outbox (resources/js/offline-outbox.js) replays writes that
 * never left the machine. Two things make a replay arrive twice however careful
 * it is, and neither is fixable in the browser: a reply lost on the way back is
 * indistinguishable from a request that never arrived, and the queue is shared
 * between tabs through localStorage, whose read-modify-write is not atomic.
 *
 * So the client sends `X-Idempotency-Key` and this keeps the first answer.
 *
 * ⚠️ NO HEADER, NO BEHAVIOUR. A request without the header passes straight
 * through, which is what every existing caller of these routes does — the
 * board, the drawer, curl, a test. This middleware can therefore be added to a
 * route without changing what that route does for anybody not asking for it.
 *
 * ⚠️ THE CLAIM IS AN INSERT, NOT A SELECT-THEN-INSERT. "Have I seen this key"
 * answered by reading and then writing is two statements with a gap, and the
 * gap is exactly the case this exists for — two tabs replaying the same entry
 * at the same moment both read "no" and both execute. The insert is the lock:
 * whoever wins it runs the request, and whoever loses is answered from what the
 * winner stored. The row goes in BEFORE the work, carrying a null status.
 *
 * ⚠️ AND A 5xx DELETES THE CLAIM. A stored 500 would mean the outbox retried,
 * got the same 500 back from this table without the server ever trying again,
 * and gave up on a write that a working server would have accepted. Only an
 * answer the server DECIDED — 2xx and 4xx — is worth keeping. A thrown
 * exception is the same case and is handled the same way.
 *
 * ⚠️ THE KEY IS SCOPED TO THE PERSON WHO MINTED IT. Keys are client-generated;
 * one presented by a different user than the one who claimed it is refused
 * outright rather than answered, because handing back a stored response would
 * tell one person what happened to another's write.
 *
 * ⚠️ "ADMIN" IS A TAKEN WORD HERE and deliberately not used: in this product it
 * means a TENANT admin, which is a billing and settings role with no space
 * access at all. The owner of a key is a user.
 *
 * ⚠️ AND THE CLAIM SPANS WORKSPACES, BECAUSE THE QUEUE DOES. `request_idempotency`
 * carries no `tenant_id` and is listed in {@see \App\Support\Tenancy\Rls::UNPROTECTED}
 * with the argument — a write can sit in the outbox across a workspace
 * switch, and a policy that hid the stored answer while the global primary key
 * still refused the claim would answer 425 for ever.
 */
class IdempotentWrite
{
    /** The header a client uses to say "you may have seen this already". */
    public const HEADER = 'X-Idempotency-Key';

    /** What this middleware puts on a response it did not execute. */
    public const REPLAY_HEADER = 'X-Idempotent-Replay';

    /**
     * "This answer is about the caller's context, not about this request."
     *
     * ⚠️ A 4xx IS NORMALLY WORTH KEEPING, AND THIS ONE IS NOT. The rule below
     * is that only an answer the server DECIDED — 2xx and 4xx — is stored, on
     * the reasoning that the same request would earn the same answer. A
     * tenancy refusal breaks that reasoning: it is a fact about which
     * workspace is active RIGHT NOW, and the person can change it from
     * their profile and try again. Stored, it would outlive the very thing it
     * describes — the outbox would replay the refusal for ever, and because
     * the outbox drains in order, it would block every write queued behind it.
     * Stamped by the 42501 handler in bootstrap/app.php.
     */
    public const RELEASE_HEADER = 'X-Idempotency-Release';

    /**
     * "Keep the verdict, not the body": the body carries a secret that is
     * shown once — today, a minted invitation link — and `request_idempotency`
     * has no RLS and keeps a row for days. A replay answers {@see UNRETAINED}.
     */
    public const UNRETAIN_HEADER = 'X-Idempotency-Unretain';

    /**
     * Bounded, and deliberately narrower than the column.
     *
     * ⚠️ NOT A FREE-TEXT KEY. It reaches a primary key and a WHERE clause, and
     * "the query builder binds it" is an argument about SQL injection, not
     * about a client filling the table with 64-byte rows of anything it likes.
     * 16 is short enough for a UUID with the dashes taken out and long enough
     * that two random keys will not meet.
     */
    private const KEY_PATTERN = '/^[A-Za-z0-9_-]{16,64}$/';

    /** Largest response body kept for a replay. */
    private const RESPONSE_LIMIT = 60000;

    /**
     * Set on a replay whose original body was too large to keep.
     *
     * ⚠️ A CLIENT THAT READS RESULTS MUST CHECK THIS. The work happened —
     * that is what the key guarantees and it is still true — but this
     * response is a SUBSTITUTE, and the per-item results the original
     * carried are gone. Re-read the affected records rather than treating
     * their absence as "nothing was returned, so nothing applied".
     */
    public const UNRETAINED = 'replay_body_unavailable';

    /**
     * Handle an incoming request.
     *
     * ⚠️ NO RETURN TYPE, MATCHING SeedTasksDemoSpace AND THE REST OF THE
     * RECENT MIDDLEWARE HERE. The honest type is Symfony's Response — whatever
     * $next() hands back — and that is the one class PHPStan cannot resolve in
     * this project: seventy copies of "has invalid return type
     * Symfony\Component\HttpFoundation\Response" sit in phpstan-baseline.neon
     * because of it. Declaring it would add a seventy-first rather than say
     * anything true that `mixed` does not.
     *
     * @param Request $request
     * @param Closure $next
     * @return mixed
     */
    public function handle(Request $request, Closure $next)
    {
        $key = trim((string) $request->header(self::HEADER, ''));
        $userId = (int) (Auth::id() ?? 0);

        // ⚠️ A MALFORMED KEY IS TREATED AS NO KEY, NOT AS AN ERROR. The request
        // is a legitimate write either way; refusing it would turn a client bug
        // into lost work, and the reader would see a task refuse to close for a
        // reason nothing on screen could explain.
        if ($key === '' || $userId === 0 || preg_match(self::KEY_PATTERN, $key) !== 1) {
            return $next($request);
        }

        $seen = $this->claim($key, $userId, $request);

        if ($seen !== null) {
            return $seen;
        }

        try {
            $response = $next($request);
        } catch (\Throwable $e) {
            // The work may or may not have happened; what is certain is that
            // nobody has an answer to store. Releasing lets the retry try
            // properly rather than being told "already done" forever.
            $this->release($key);

            throw $e;
        }

        $content = $response->getContent();
        $this->remember(
            $key,
            $response->getStatusCode(),
            is_string($content) ? $content : null,
            $response->headers->has(self::RELEASE_HEADER),
            $response->headers->has(self::UNRETAIN_HEADER)
        );

        return $response;
    }

    /**
     * Take the key, or answer from what taking it found.
     *
     * @param string  $key
     * @param int     $userId
     * @param Request $request
     * @return JsonResponse|null null when the caller has the claim and should proceed
     */
    private function claim(string $key, int $userId, Request $request): ?JsonResponse
    {
        try {
            DB::table('request_idempotency')->insert([
                'key'        => $key,
                'user_id'   => $userId,
                'method'     => $request->getMethod(),
                'path'       => substr($request->getPathInfo(), 0, 255),
                'status'     => null,
                'response'   => null,
                'created_at' => now(),
            ]);

            return null;
        } catch (QueryException $e) {
            // ⚠️ ONLY A DUPLICATE KEY MEANS "SOMEBODY ELSE HAS IT". Every other
            // database failure — a table that is not there yet because the
            // deploy has not migrated, a connection dropped mid-request — must
            // let the write through rather than refuse it. An idempotency
            // guard that turns into an outage is worse than a duplicate.
            if (!$this->isDuplicateKey($e)) {
                return null;
            }
        }

        return $this->answerFrom($key, $userId, $request);
    }

    /**
     * What the row already under this key means for the request presenting it.
     *
     * @param string  $key
     * @param int     $userId
     * @param Request $request
     * @return JsonResponse
     */
    private function answerFrom(string $key, int $userId, Request $request): JsonResponse
    {
        $row = DB::table('request_idempotency')->where('key', $key)->first();

        // Deleted between the failed insert and this read — the pruner, or a
        // 5xx releasing it. Nobody holds it now, so let the write through.
        if ($row === null) {
            return $this->passThroughMarker();
        }

        if ((int) $row->user_id !== $userId) {
            // Two people cannot have generated the same 16+ character key by
            // accident, so this is either a bug or somebody trying it on.
            // Either way the stored answer is not theirs to read.
            return new JsonResponse([
                'success' => false,
                'error'   => __('http.idempotency_key_conflict'),
            ], 409);
        }

        // ⚠️ THE SAME KEY AGAINST A DIFFERENT ENDPOINT IS A CLIENT BUG, and
        // answering it from here would hide it — the caller would be told its
        // write succeeded, with the body of an entirely different one.
        if ($row->method !== $request->getMethod() || $row->path !== substr($request->getPathInfo(), 0, 255)) {
            return new JsonResponse([
                'success' => false,
                'error'   => __('http.idempotency_key_reused'),
            ], 409);
        }

        // ⚠️ STILL RUNNING. 425 Too Early, because that is what the outbox
        // classifies as "come back later" — a 409 here would make it DROP a
        // write that the other tab is at this moment completing successfully,
        // and report it to the reader as refused.
        if ($row->status === null) {
            return new JsonResponse([
                'success' => false,
                'error'   => __('http.idempotency_in_flight'),
            ], 425);
        }

        return (new JsonResponse(
            json_decode((string) $row->response, true) ?? ['success' => true],
            (int) $row->status
        ))->header(self::REPLAY_HEADER, '1');
    }

    /**
     * Keep an answer the server decided, so the next arrival gets it back.
     *
     * ⚠️ THE STATUS AND THE BODY, NOT THE RESPONSE. Typing this against
     * Symfony's Response is the one thing PHPStan cannot resolve in this
     * project — see the seventy baselined copies of that finding — and the
     * method has no use for the object beyond these two facts.
     *
     * @param string      $key
     * @param int         $status
     * @param string|null $body
     * @return void
     */
    private function remember(string $key, int $status, ?string $body, bool $release = false, bool $unretain = false): void
    {
        // See the class comment: a stored 500 makes the outbox give up on a
        // write a working server would have accepted.
        //
        // ⚠️ AND SO DOES A REFUSAL THE CALLER CAN LIFT. $release carries
        // {@see self::RELEASE_HEADER} — today, the tenancy refusal, which says
        // "not in the workspace you are currently acting in" and stops
        // being true the moment they switch. Keeping it would answer the
        // retry from this table without the server ever trying again, which
        // is the exact failure the 5xx rule above exists to prevent; the only
        // difference is that this one wears a 4xx.
        if ($status >= 500 || $release) {
            $this->release($key);

            return;
        }

        try {
            DB::table('request_idempotency')->where('key', $key)->update([
                'status' => $status,
                // ⚠️ STILL CAPPED, FOR A DIFFERENT REASON THAN IT WAS. On
                // MySQL this guarded a 64KB TEXT ceiling that throws on a
                // strict server and truncates on a lax one; Postgres `text`
                // has no such ceiling, so what the cap now buys is a bound on
                // what one client can store per key.
                //
                // ⚠️ AND WHAT SITS ABOVE THE CAP IS NO LONGER null. The line
                // this replaces said "storing nothing is safe — answerFrom()
                // falls back to a bare success, which is what the outbox needs
                // and all it reads". That was true, and it was true only of the
                // one client that existed. The command endpoint returns a
                // RESULT PER COMMAND, so a replay answering `{"success": true}`
                // with no results array tells a batch of fifty that everything
                // worked and which of them applied is unknowable — a 200, a
                // success flag, and no way to tell. Found by sentient-os-7e
                // building the caller my comment had not imagined.
                //
                // The cap stays rather than growing: a bigger cap is the same
                // cliff further along. What changes is that going over it is
                // now VISIBLE.
                'response' => $this->retainable($body, $unretain),
                'completed_at' => now(),
            ]);
        } catch (QueryException $e) {
            // The write itself has already happened and its response is on its
            // way out. Failing to record it costs the guard, not the work.
        }
    }

    /**
     * The body as it will be stored: itself, or a marker saying it is not here.
     *
     * ⚠️ A MARKER, NOT null, AND THE TWO ARE DIFFERENT SITUATIONS. A null
     * response also means "the endpoint returned no body", which is a complete
     * answer that a replay may repeat faithfully. "Too large to keep" is not an
     * answer at all, and the only honest thing to hand back is a flag saying so.
     *
     * The status is stored unchanged either way, because the work DID happen —
     * that is the whole guarantee the key exists to make, and it survives losing
     * the body.
     *
     * @param string|null $body
     * @param bool $unretain {@see UNRETAIN_HEADER}: never keep this body.
     * @return string|null
     */
    private function retainable(?string $body, bool $unretain = false): ?string
    {
        if (!$unretain && ($body === null || strlen($body) <= self::RESPONSE_LIMIT)) {
            return $body;
        }

        return (string) json_encode([
            'success'        => true,
            self::UNRETAINED => true,
        ]);
    }

    /**
     * Give the key back, so a retry may take it.
     *
     * @param string $key
     * @return void
     */
    private function release(string $key): void
    {
        try {
            DB::table('request_idempotency')->where('key', $key)->delete();
        } catch (QueryException $e) {
            // Nothing left to do about it here; the pruner clears the row by
            // age and the retry meanwhile gets a 425, which it retries.
        }
    }

    /**
     * A response that says "carry on" without being one.
     *
     * @return JsonResponse
     */
    private function passThroughMarker(): JsonResponse
    {
        // ⚠️ 425, NOT AN EXECUTION. Reaching here means the row vanished under
        // us, which is rare enough that re-running the write on a guess is the
        // wrong trade — the outbox retries a 425 and the next attempt claims
        // the key cleanly.
        return new JsonResponse([
            'success' => false,
            'error'   => __('http.idempotency_in_flight'),
        ], 425);
    }

    /**
     * Is this the unique-constraint violation, or something worse?
     *
     * @param QueryException $e
     * @return bool
     */
    private function isDuplicateKey(QueryException $e): bool
    {
        // ⚠️ 23505, NOT 23000, AND THE DIFFERENCE IS THE WHOLE MECHANISM.
        // 23000 is the integrity-constraint CLASS, which is what MySQL reports
        // for a duplicate key and what this line was ported reading. Postgres
        // reports the specific code 23505 and never the bare class, so against
        // this database the old test answered "not a duplicate" to every
        // duplicate — claim() then returned null, the caller proceeded, and
        // the replay executed a second time. No error, no log line: the guard
        // was inert and reported 200. Measured 2026-09-01.
        //
        // The class is kept beside it so a driver that reports only the class
        // is not silently un-guarded the same way.
        return in_array($e->getCode(), ['23505', '23000', 23505, 23000], true);
    }
}
