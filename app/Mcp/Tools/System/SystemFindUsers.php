<?php

namespace App\Mcp\Tools\System;

use App\Services\System\AccountRecord;
use App\Services\WorkspacePicker;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Accounts matching a term: {@see AccountRecord::whereMatches()}, the filter of `/system/users`.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemFindUsers extends SystemTool
{
    protected string $name = 'system_find_users';

    protected string $title = 'System: find users';

    protected string $description = 'Find accounts by part of an email, name or username, or by id.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'query' => $schema->string()->min(2)->max(100)->required(),
            'limit' => $schema->integer()->min(1)->max(25)->default(10),
        ];
    }

    protected function rules(): array
    {
        return ['query' => ['required', 'string', 'min:2', 'max:100'], 'limit' => ['nullable', 'integer', 'min:1', 'max:25']];
    }

    protected function read(array $args): ?array
    {
        $limit = (int) ($args['limit'] ?? 10);
        $db = DB::connection(Reporting::CONNECTION);

        $query = $db->table('users as u')
            ->select('u.id', 'u.full_name', 'u.name', 'u.email', 'u.is_active', 'u.is_superadmin', 'u.created_at', 'u.last_login_at')
            ->selectSub($db->table('tenant_users')->selectRaw('count(*)')->whereColumn('user_id', 'u.id'), 'workspaces');

        AccountRecord::whereMatches($query, WorkspacePicker::search($args['query']));

        $matched = (int) $query->getCountForPagination();

        $users = $query->orderBy('u.id')->limit($limit)->get()->map(static fn (object $u): array => [
            'id' => (int) $u->id,
            'name' => (string) ($u->full_name ?: $u->name),
            'email' => (string) $u->email,
            'active' => (bool) $u->is_active,
            'superadmin' => (bool) $u->is_superadmin,
            'created' => self::iso($u->created_at),
            'last_login' => self::iso($u->last_login_at),
            'workspaces' => (int) $u->workspaces,
        ])->all();

        return [
            'users' => self::pickAll($users, ['id', 'name', 'email', 'active', 'superadmin', 'created', 'last_login', 'workspaces']),
            'matched' => $matched,
            'truncated' => $matched > count($users),
        ];
    }
}
