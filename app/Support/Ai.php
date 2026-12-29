<?php

namespace App\Support;

use App\Contracts\HostAi;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiConsent;
use App\Services\Ai\AiSettings;
use App\Services\Ai\AiUsage;
use App\Services\Ai\ClaudeClient;
use App\Services\Ai\ClaudeResult;
use App\Support\Database;
use Throwable;

/**
 * Sentient OS's answer to {@see HostAi}: the shared Claude client, metered into
 * `ai_usage` against the instance's single monthly cap.
 *
 * ⚠️ THE CAP IS THE INSTANCE'S, NOT THIS MODULE'S. `AiUsage::withinCap()` sums
 * `ai_usage` across every module that writes to it — eight of them — so Tasks
 * competes for the same budget as Newsletter, Ticketing and the rest. That is
 * exactly why the meter lives here: a module keeping its own would spend the
 * instance's cap a second time.
 *
 * ⚠️ SETTINGS ARE READ PER CALL, NOT CACHED. The key, the model and the cap are
 * all editable from the settings tab while the app is running, and an assist
 * that used a key the admin has just revoked is worse than one that pays for a
 * second settings read.
 *
 * ⚠️ A BILLED FAILURE IS STILL RECORDED. `AiAssistException` carries the tokens
 * spent before it was raised — a `truncated` answer is a completed, fully
 * billed call whose text cannot be parsed — and `recordFailure()` is what keeps
 * the cap in step with the bill. A free failure records nothing.
 */
class Ai implements HostAi
{
    /**
     * ⚠️ THE CAP IS THE TENANT'S, NOT AN INSTALLATION'S.
     *
     * In Sentient OS this summed `ai_usage` across eight modules because the
     * cap belonged to the instance. Here there is one product and many tenants,
     * and the cap is a billing lever — so a call is charged to the tenant of
     * the SPACE it acts on, not to whichever tenant the reader is currently
     * looking at. In a list spanning workspaces those differ.
     */
    private const MODULE = 'tasks';

    /**
     * Surfaces whose answer is long enough to outrun the client's default 30 s:
     * a note rewrite returns the whole note. Every other surface keeps 30 s.
     */
    private const TIMEOUTS = ['note_rewrite' => 90];

    /**
     * {@inheritDoc}
     */
    public function configured(): bool
    {
        try {
            return AiSettings::forModule(self::MODULE)->isUsable();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * {@inheritDoc}
     */
    public function available(): bool
    {
        try {
            $config = AiSettings::forModule(self::MODULE);

            if (!$config->isUsable()) {
                return false;
            }

            return $this->usage()->withinCap($config->monthlyCapUsd);
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * {@inheritDoc}
     */
    public function complete(
        string $system,
        string $userText,
        int $maxTokens,
        string $surface,
        int $userId,
    ): array {
        return $this->metered(
            static fn (ClaudeClient $client): ClaudeResult => $client->complete($system, $userText, $maxTokens),
            $surface,
            $userId
        );
    }

    /**
     * {@inheritDoc}
     */
    public function completeWithFiles(
        string $system,
        string $userText,
        array $files,
        int $maxTokens,
        string $surface,
        int $userId,
    ): array {
        return $this->metered(
            static fn (ClaudeClient $client): ClaudeResult => $client->completeWithAttachments(
                $system,
                $userText,
                $files,
                $maxTokens
            ),
            $surface,
            $userId
        );
    }

    /**
     * The gate, the cap, the call and the meter — once, for both shapes of call.
     *
     * ⚠️ THE TWO PUBLIC METHODS DIFFER ONLY IN WHAT THEY ASK THE CLIENT, and
     * everything else here is a RULE rather than a detail: refuse when the
     * instance has not set AI up, refuse at the cap, record a success, record a
     * BILLED failure. A second copy of that list is four rules with two homes,
     * and the one that would drift is the failure record — the half nobody
     * looks at until the cap and the bill disagree.
     *
     * @param callable(ClaudeClient): ClaudeResult $call
     * @param string $surface
     * @param int $userId
     * @return array{text: string, error: string|null}
     */
    private function metered(callable $call, string $surface, int $userId): array
    {
        try {
            $config = AiSettings::forModule(self::MODULE);

            if (!$config->isUsable()) {
                return ['text' => '', 'error' => 'disabled'];
            }

            // ⚠️ THE ONE DOOR EVERY SEND PASSES, SO THE ONE PLACE CONSENT IS ASKED.
            // App Store 5.1.2(i): nothing goes to Anthropic until THIS person
            // has allowed it, on any client. Checked after `disabled` (nobody is
            // asked about a feature their workspace has off) and before the cap.
            if (!AiConsent::given($userId)) {
                return ['text' => '', 'error' => 'ai_consent_required'];
            }

            $usage = $this->usage();

            // ⚠️ CHECKED HERE TOO, not only in available(). The module used to
            // ask before building its prompt and may still; a caller that does
            // not must not be able to overspend by skipping the question.
            if (!$usage->withinCap($config->monthlyCapUsd)) {
                return ['text' => '', 'error' => 'cap_reached'];
            }

            $client = $this->client($config->apiKey, $config->model, self::TIMEOUTS[$surface] ?? 30);

            try {
                $result = $call($client);
            } catch (AiAssistException $e) {
                $usage->recordFailure($e, $userId, self::MODULE, $surface, $config->model);

                return ['text' => '', 'error' => $e->errorCode];
            }

            $usage->record(
                $userId,
                self::MODULE,
                $surface,
                $config->model,
                $result->inputTokens,
                $result->outputTokens
            );

            return ['text' => $result->text, 'error' => null];
        } catch (Throwable $e) {
            return ['text' => '', 'error' => 'unknown'];
        }
    }

    /**
     * {@inheritDoc}
     */
    public function spendThisMonthUsd(): float
    {
        try {
            return $this->usage()->monthToDateUsd(null, self::MODULE);
        } catch (Throwable $e) {
            return 0.0;
        }
    }

    /**
     * The Messages API client.
     *
     * ⚠️ A SEAM, AND THE ONLY REASON THIS CLASS IS NOT `final`-BY-HABIT. The
     * metering rules this class owns — record on success, record a BILLED
     * failure, refuse at the cap — cannot be asserted without stopping the call
     * from leaving the machine, and the two module services used to be tested
     * by subclassing `ClaudeClient` for exactly the same reason.
     *
     * @param string $apiKey
     * @param string $model
     * @return ClaudeClient
     */
    protected function client(string $apiKey, string $model, int $timeoutSeconds = 30): ClaudeClient
    {
        return new ClaudeClient($apiKey, $model, $timeoutSeconds);
    }

    /**
     * ⚠️ BUILT PER CALL, on the module's own PDO. `App\Support\Database`'s
     * connection IS Laravel's, so a usage row written inside a transaction
     * nests on the same savepoint as everything else in the request.
     *
     * @return AiUsage
     */
    private function usage(): AiUsage
    {
        return new AiUsage(Database::getConnection());
    }
}
