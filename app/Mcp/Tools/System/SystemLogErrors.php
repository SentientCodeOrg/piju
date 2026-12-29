<?php

namespace App\Mcp\Tools\System;

use App\Services\System\LogTail;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * The log by class and origin; the message and its context never leave ({@see LogTail::exceptionOf()}).
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemLogErrors extends SystemTool
{
    protected string $name = 'system_log_errors';

    protected string $title = 'System: log errors';

    protected string $description = 'Recent entries of the application log at exactly one level: when, level, exception class and file:line. Never the message.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'level' => $schema->string()->enum(LogTail::LEVELS)->default('error'),
            'limit' => $schema->integer()->min(1)->max(50)->default(25),
        ];
    }

    protected function rules(): array
    {
        return [
            'level' => ['nullable', 'string', 'in:' . implode(',', LogTail::LEVELS)],
            'limit' => ['nullable', 'integer', 'min:1', 'max:50'],
        ];
    }

    protected function read(array $args): ?array
    {
        $level = $args['level'] ?? 'error';
        $limit = (int) ($args['limit'] ?? 25);
        $tail = LogTail::read(storage_path('logs/laravel.log'));

        $counts = [];
        $entries = [];
        $matched = 0;

        foreach ($tail['entries'] as $entry) {
            // ⚠️ ONLY THE EIGHT PSR LEVELS ARE COUNTED: a logged message holding a
            // newline and a fake header would otherwise add a key of its choosing.
            if (!in_array($entry['level'], LogTail::LEVELS, true)) {
                continue;
            }

            $counts[$entry['level']] = ($counts[$entry['level']] ?? 0) + 1;

            if ($entry['level'] !== $level) {
                continue;
            }

            if (++$matched <= $limit) {
                // ⚠️ ONLY THESE FOUR KEYS ARE BUILT: the message is never copied.
                $entries[] = ['at' => self::iso($entry['at']), 'level' => $entry['level']] + LogTail::exceptionOf($entry['detail']);
            }
        }

        return [
            'entries' => self::pickAll($entries, ['at', 'level', 'exception', 'origin']),
            'counts' => $counts,
            'size' => $tail['size'],
            'window_truncated' => $tail['truncated'],
            'truncated' => $matched > $limit,
        ];
    }
}
