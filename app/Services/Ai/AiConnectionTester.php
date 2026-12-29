<?php

namespace App\Services\Ai;

/**
 * Verifies the configured key + model with one minimal Claude call.
 *
 * Deliberately independent of any module's enable toggle and of the monthly
 * cap: an admin must be able to test connectivity during first-time setup or
 * when the budget is exhausted. The tiny call is still logged (module
 * 'global', surface 'test') so its cost is accounted for.
 */
final class AiConnectionTester
{
    /**
     * @param ClaudeClient $client Client built with the key/model under test.
     * @param AiUsage $usage Usage writer for the cost log.
     * @param string $model Model id, echoed into the usage log.
     */
    public function __construct(
        private readonly ClaudeClient $client,
        private readonly AiUsage $usage,
        private readonly string $model,
    ) {
    }

    /**
     * Runs the connectivity check.
     *
     * @param int $adminId The admin running the test, for usage logging.
     * @return ClaudeResult The raw result (token usage backs the readout).
     * @throws AiAssistException On any auth/transport/API failure.
     */
    public function run(int $adminId): ClaudeResult
    {
        try {
            $result = $this->client->complete(
                'You are a connectivity check for an email tool.',
                'Reply with just the word: OK',
                16,
            );
        } catch (AiAssistException $e) {
            // A model that answers the check with a sentence rather than "OK"
            // runs into the 16-token ceiling and throws 'truncated' — a billed
            // call, and one this class exists to account for.
            $this->usage->recordFailure($e, $adminId, 'global', 'test', $this->model);

            throw $e;
        }

        $this->usage->record($adminId, 'global', 'test', $this->model, $result->inputTokens, $result->outputTokens);

        return $result;
    }
}
