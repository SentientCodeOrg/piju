<?php

namespace App\Mcp\Tools\System;

use App\Services\Api\DeviceTokens;
use App\Services\System\AccountRecord;
use App\Services\System\AppInstalls;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * One account: {@see AccountRecord::find()}, its installs and its live tokens by kind.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemUser extends SystemTool
{
    protected string $name = 'system_user';

    protected string $title = 'System: user';

    protected string $description = 'One account: status, sign-in methods, workspaces and roles, installs and agent tokens. No content.';

    protected const SUBJECT = 'user';

    public function schema(JsonSchema $schema): array
    {
        return ['user_id' => $schema->integer()->min(1)->required()];
    }

    protected function rules(): array
    {
        return ['user_id' => ['required', 'integer', 'min:1']];
    }

    protected function read(array $args): ?array
    {
        $id = (int) $args['user_id'];
        $a = app(AccountRecord::class)->find($id);

        if ($a === null) {
            return null;
        }

        $s = $a['signin'];
        $tokens = ['read' => 0, 'write' => 0, 'agent' => 0, 'agent_admin' => 0];

        $live = DB::connection(Reporting::CONNECTION)->table('personal_access_tokens')
            ->where('tokenable_type', \App\Models\User::class)->where('tokenable_id', $id)
            ->where(static fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->pluck('abilities');

        foreach ($live as $abilities) {
            // A people token is an agent token with more tools: one count in this fixed shape.
            $kind = DeviceTokens::kind((array) json_decode((string) $abilities, true));
            $tokens[$kind === 'agent_people' ? 'agent' : $kind]++;
        }

        $a['signin'] = [
            'password' => $s['password'],
            'providers' => array_values(array_unique(array_column($s['identities'], 'provider'))),
            'passkeys' => count($s['passkeys']),
            'totp' => $s['totp'],
            'email_codes' => $s['email_codes'],
            'recovery_codes' => $s['recovery_codes'],
            'trusted_devices' => count(array_filter($s['devices'], static fn (array $d): bool => $d['trusted_until'] !== null && \Illuminate\Support\Carbon::parse($d['trusted_until'])->isFuture())),
            'sessions' => $s['sessions'],
        ];
        $a['apps'] = array_map(static fn (array $i): array => self::dates($i, ['last_used']), app(AppInstalls::class)->forUser($id));
        $a['tokens'] = $tokens;
        $a['footprint'] = ['goes' => array_map('intval', $a['goes']), 'stays' => array_map('intval', $a['stays'])];
        $a['workspaces'] = array_map(static fn (array $w): array => self::dates($w, ['suspended_at', 'delete_after', 'joined_at']), $a['workspaces']);
        $a = self::dates($a, ['created', 'last_login']);

        return self::pick($a, [
            'id', 'name', 'username', 'email', 'verified', 'active', 'superadmin', 'created', 'last_login', 'timezone', 'locale',
            'workspaces' => ['id', 'name', 'plan', 'role', 'personal', 'suspended_at', 'delete_after', 'joined_at'],
            'teams' => ['id', 'workspace', 'role', 'archived'],
            'signin' => ['password', 'providers' => self::STRINGS, 'passkeys', 'totp', 'email_codes', 'recovery_codes', 'trusted_devices', 'sessions'],
            'apps' => ['app', 'version', 'last_used'],
            'tokens' => ['read', 'write', 'agent', 'agent_admin'],
            'footprint' => ['goes' => self::COUNTS, 'stays' => self::COUNTS],
            'last_admin_of' => self::STRINGS,
            'capped' => ['workspaces', 'teams', 'identities', 'passkeys', 'devices'],
        ]);
    }
}
