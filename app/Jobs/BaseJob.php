<?php

namespace App\Jobs;

use Illuminate\Bus\Queueable;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Shared queue defaults for PiJu jobs.
 */
abstract class BaseJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /**
     * The number of times the job may be attempted.
     *
     * @var int
     */
    public $tries = 3;

    /**
     * The number of seconds the job can run before timing out.
     *
     * @var int
     */
    public $timeout = 120;

    /**
     * Indicate if the job should be marked as failed on timeout.
     *
     * @var bool
     */
    public $failOnTimeout = true;

    /**
     * The number of seconds to wait before retrying the job.
     *
     * @var array<int>
     */
    public $backoff = [60, 300, 900]; // 1 min, 5 min, 15 min

    /**
     * Delete the job if its models no longer exist.
     *
     * @var bool
     */
    public $deleteWhenMissingModels = true;

    /**
     * Log a message
     *
     * @param string $message Log message
     * @param string $level Log level (info, warning, error)
     * @param array $context Additional context
     * @return void
     */
    protected function log(string $message, string $level = 'info', array $context = []): void
    {
        $jobClass = get_class($this);
        $contextStr = !empty($context) ? ' ' . json_encode($context) : '';

        error_log("[Queue:{$level}] [{$jobClass}] {$message}{$contextStr}");
    }

    /**
     * Handle a job failure.
     *
     * @param \Throwable $exception
     * @return void
     */
    public function failed(\Throwable $exception): void
    {
        $this->log(
            "Job failed after {$this->attempts()} attempts: " . $exception->getMessage(),
            'error',
            [
                'exception' => get_class($exception),
                'file' => $exception->getFile(),
                'line' => $exception->getLine(),
                'trace' => $exception->getTraceAsString(),
            ]
        );
    }

    /**
     * Get the middleware the job should pass through.
     *
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [];
    }

    // NOTE: no retryUntil() here, and none should be added. It is serialized
    // into the payload at dispatch time, and when it is present Laravel ignores
    // $tries entirely. Jobs dispatched with long delays expire the window
    // before the first pop and fail with MaxAttemptsExceededException.
    // Retries are governed by $tries/$backoff.
}
