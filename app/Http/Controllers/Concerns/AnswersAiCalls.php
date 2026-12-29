<?php

namespace App\Http\Controllers\Concerns;

use App\Contracts\HostAi;
use App\Http\Middleware\IdempotentWrite;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiConsent;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;

/**
 * What every AI surface shares BY IDENTITY: one `tasks-ai:{admin}` budget
 * ("asked the model" is one thing a reader does, whichever button) and one
 * status per failure slug, so a single client-side handler serves them all.
 * Used by `TaskAiController` and `NoteAiController`.
 */
trait AnswersAiCalls
{
    /**
     * ⚠️ TIGHTER THAN THE EDITING SURFACES ELSEWHERE: a billed call that runs
     * for several seconds, and nobody legitimately asks for ten a minute.
     *
     * @throws AiAssistException
     */
    private function assertRateLimit(): void
    {
        // ⚠️ BEFORE THE HIT AND BEFORE ANY FILE IS READ: a refusal that is lifted by
        // allowing must not spend the budget or the extraction. `configured()` keeps
        // `disabled` first, as `Ai::metered()` does; `metered()` stays the backstop.
        if (app(HostAi::class)->configured() && !AiConsent::given((int) Auth::id())) {
            throw new AiAssistException('ai_consent_required');
        }

        $key = 'tasks-ai:' . (Auth::id() ?? 'guest');

        if (RateLimiter::tooManyAttempts($key, 10)) {
            throw new AiAssistException('rate_limit');
        }

        RateLimiter::hit($key, 60);
    }

    /**
     * ⚠️ NAMED `aiError` RATHER THAN `error`, which ResolvesTaskAccess already
     * uses for a refusal.
     */
    private function aiError(AiAssistException $e, array $replace = []): JsonResponse
    {
        $status = match ($e->errorCode) {
            'disabled', 'ai_consent_required' => 403,
            'cap_reached', 'rate_limit' => 429,
            'changed_links', 'new_links', 'too_long' => 422,
            // auth / overloaded / timeout / invalid / unknown → upstream failure
            default => 502,
        };

        $response = response()->json([
            'success' => false,
            'error' => $e->errorCode,
            'message' => __('ai.error_' . $e->errorCode, $replace),
        ], $status);

        // ⚠️ A REFUSAL THE PERSON LIFTS BY ALLOWING: the client asks, grants and
        // re-sends under the SAME idempotency key, which a stored 403 would answer.
        return $e->errorCode === 'ai_consent_required'
            ? $response->header(IdempotentWrite::RELEASE_HEADER, '1')
            : $response;
    }
}
