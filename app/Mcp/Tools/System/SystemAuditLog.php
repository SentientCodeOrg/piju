<?php

namespace App\Mcp\Tools\System;

use App\Services\SystemAudit;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * The superadmin audit log, `details` through a per-action key allowlist and never an `ip`.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemAuditLog extends SystemTool
{
    protected string $name = 'system_audit_log';

    protected string $title = 'System: audit log';

    protected string $description = 'What superadmins did, newest first, including these tool calls.';

    /** Keys of `details` that may leave, by action (or action prefix). */
    private static function detailKeys(string $action): array
    {
        return match (true) {
            str_starts_with($action, 'waiver.') => ['until', 'months'],
            $action === SystemAudit::SPACE_TRASHED => ['workspace_id', 'reason'],
            str_starts_with($action, 'job.') => ['uuid', 'queue'],
            $action === SystemAudit::USER_ERASED => ['failed', 'error', 'workspaces_*'],
            $action === SystemAudit::MCP_READ => ['tool', 'token_id'],
            $action === SystemAudit::TOKEN_ADMIN_MINTED => ['token_id', 'expires_at'],
            default => [],
        };
    }

    public function schema(JsonSchema $schema): array
    {
        return [
            'action' => $schema->string()->enum(SystemAudit::ACTIONS),
            'before' => $schema->integer()->min(1)->description('Entries older than this id.'),
        ];
    }

    protected function rules(): array
    {
        return ['action' => ['nullable', 'string', 'in:' . implode(',', SystemAudit::ACTIONS)], 'before' => ['nullable', 'integer', 'min:1']];
    }

    protected function read(array $args): ?array
    {
        $page = app(SystemAudit::class)->page($args['action'] ?? null, isset($args['before']) ? (int) $args['before'] : null);

        $entries = array_map(static function (array $e): array {
            $keep = self::detailKeys($e['action']);
            $details = [];

            foreach ($e['details'] as $key => $value) {
                $named = in_array($key, $keep, true) || (in_array('workspaces_*', $keep, true) && str_starts_with((string) $key, 'workspaces_'));

                if ($named && ($value === null || is_scalar($value))) {
                    $details[$key] = $value;
                }
            }

            return [
                'subject_label' => $e['subject_type'] === SystemAudit::SPACE ? null : $e['subject_label'],
                'details' => $details,
                'at' => self::iso($e['at']),
            ] + $e;
        }, $page['entries']);

        return [
            'entries' => array_map(
                // `details` was filtered to named scalar keys above, so it rides outside the pick.
                static fn (array $e): array => self::pick($e, ['id', 'action', 'actor', 'subject_type', 'subject_id', 'subject_user_id', 'subject_label', 'at']) + ['details' => $e['details']],
                $entries
            ),
            'older' => $page['older'],
        ];
    }
}
