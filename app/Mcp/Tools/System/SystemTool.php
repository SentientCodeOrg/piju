<?php

namespace App\Mcp\Tools\System;

use App\Mcp\Tools\PijuTool;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\SystemAudit;
use App\Support\Tenancy\Reporting;
use Carbon\CarbonInterface;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use Laravel\Sanctum\PersonalAccessToken;
use Throwable;

/**
 * A read-only system tool for a superadmin — `dev-docs/2026-10-03-mcp-system-tools.md`.
 *
 * ⚠️ THE GATE IS {@see allowed()}, CALLED THREE TIMES: by `shouldRegister()` (so a
 * refused caller gets the unknown-tool error byte for byte), at the top of
 * {@see run()} (a direct call cannot skip the list), and by `PijuServer::boot()`.
 * It reads the PersonalAccessToken ROW, never `tokenCan()`, which honours `['*']`.
 *
 * ⚠️ EVERY ANSWER GOES THROUGH {@see pick()}, an allowlist at every depth: a key a
 * service gains tomorrow never reaches a model provider.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
abstract class SystemTool extends PijuTool
{
    /** Calls per person per minute, on top of the route's shared throttle. */
    public const PER_MINUTE = 30;

    /** Longest a reporting read may run. */
    private const TIMEOUT = '5s';

    /** Spec marker: a map of counts. Any key, but only integer values survive. */
    public const COUNTS = '#counts';

    /** Spec marker: a list of strings. Anything else in it is dropped. */
    public const STRINGS = '#strings';

    /** What the audit row is about: `user`, `workspace` or `product`. */
    protected const SUBJECT = 'product';

    /** The current token is a real Sanctum row holding `mcp:admin`. */
    public static function adminToken(?User $user): bool
    {
        $token = $user?->currentAccessToken();

        return $token instanceof PersonalAccessToken
            && in_array(DeviceTokens::MCP_ADMIN, (array) $token->abilities, true);
    }

    public static function allowed(?User $user): bool
    {
        return $user !== null
            && self::adminToken($user)
            && in_array(DeviceTokens::MCP, (array) $user->currentAccessToken()->abilities, true)
            && (bool) $user->is_superadmin
            && (bool) $user->is_active;
    }

    public function shouldRegister(): bool
    {
        return self::allowed(request()->user());
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [];
    }

    /** @return array<string, mixed> `validate()` rules. */
    protected function rules(): array
    {
        return [];
    }

    /**
     * The answer, or null for "a valid id that matches nothing".
     *
     * @param array<string, mixed> $args The validated arguments.
     * @return array<string, mixed>|null
     */
    abstract protected function read(array $args): ?array;

    final protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $user = request()->user();

        if (!self::allowed($user)) {
            return Response::error('Tool not found.');
        }

        if (!RateLimiter::attempt('mcp-system:' . $actor, self::PER_MINUTE, static fn (): bool => true, 60)) {
            return Response::error('Too many system calls this minute. Wait and retry.');
        }

        // A failure throws ValidationException: no read, no audit row.
        $args = $request->validate($this->rules());

        $tokenId = (int) $user->currentAccessToken()->getKey();

        // ⚠️ A READ ATTEMPT IS AUDITED WHETHER OR NOT IT ANSWERS, and nothing a
        // failure says reaches the model: the package would print `getMessage()`
        // under APP_DEBUG, and a QueryException message carries bound values.
        try {
            // ⚠️ BOTH CONNECTIONS ARE BOUND: a few reads (queue, schedule, push) use the
            // default one, whose tables are unprotected.
            $data = DB::transaction(function () use ($args): ?array {
                DB::statement("SET LOCAL statement_timeout = '" . $this->timeout() . "'");

                return DB::connection(Reporting::CONNECTION)->transaction(function () use ($args): ?array {
                    DB::connection(Reporting::CONNECTION)->statement("SET LOCAL statement_timeout = '" . $this->timeout() . "'");

                    return $this->read($args);
                });
            });
        } catch (Throwable $e) {
            $timedOut = $e instanceof QueryException && ($e->errorInfo[0] ?? null) === '57014';

            if (!$timedOut) {
                report($e);
            }

            $this->audit($args, $tokenId);

            return Response::error($timedOut ? 'That read took too long and was cancelled.' : 'That read failed. Nothing was changed.');
        }

        $this->audit($args, $tokenId);

        return $data === null ? Response::error('No such record.') : $this->ok($data);
    }

    /** Longest a reporting read may run; a test shortens it. */
    protected function timeout(): string
    {
        return self::TIMEOUT;
    }

    /**
     * @param array<string, mixed> $args
     */
    private function audit(array $args, int $tokenId): void
    {
        $audit = app(SystemAudit::class);
        $details = ['tool' => $this->name(), 'token_id' => $tokenId] + array_filter($args, static fn ($v): bool => $v !== null);

        match (static::SUBJECT) {
            'user' => $audit->user(SystemAudit::MCP_READ, (int) $args['user_id'], $this->name(), $details),
            'workspace' => $audit->workspace(SystemAudit::MCP_READ, (int) $args['workspace_id'], $this->name(), $details),
            default => $audit->product(SystemAudit::MCP_READ, $this->name(), $details),
        };
    }

    /** String, Carbon or null to ISO 8601 or null. */
    public static function iso(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return ($value instanceof CarbonInterface ? $value : Carbon::parse((string) $value))->toIso8601String();
    }

    /**
     * Keep only what the spec names, at every depth.
     *
     * `['id', 'workspaces' => ['id', 'role']]`: a bare name keeps a scalar or
     * null and NOTHING ELSE, so an array under a bare name is dropped; a name
     * with an inner spec picks each row of a list, or the one map; a map names
     * its keys. The two markers are the only other shapes: `self::COUNTS` keeps
     * a map's integer values, `self::STRINGS` keeps a list's strings.
     *
     * @param array<string, mixed> $row
     * @param array<int|string, mixed> $spec
     * @return array<string, mixed>
     */
    public static function pick(array $row, array $spec): array
    {
        $out = [];

        foreach ($spec as $k => $inner) {
            $key = is_int($k) ? $inner : $k;

            if (!array_key_exists($key, $row)) {
                continue;
            }

            $value = $row[$key];

            if ($value instanceof CarbonInterface) {
                $value = $value->toIso8601String();
            }

            if (is_int($k)) {
                if ($value === null || is_scalar($value)) {
                    $out[$key] = $value;
                }

                continue;
            }

            if ($inner === self::COUNTS || $inner === self::STRINGS) {
                if (is_array($value)) {
                    $out[$key] = $inner === self::COUNTS
                        ? array_filter($value, 'is_int')
                        : array_values(array_filter($value, 'is_string'));
                }

                continue;
            }

            if (!is_array($value)) {
                $out[$key] = null;

                continue;
            }

            $out[$key] = array_is_list($value)
                ? array_map(static fn ($r): array => is_array($r) ? self::pick($r, $inner) : [], $value)
                : self::pick($value, $inner);
        }

        return $out;
    }

    /**
     * Rows picked by one spec.
     *
     * @param iterable<array<string, mixed>> $rows
     * @param array<int|string, mixed> $spec
     * @return array<int, array<string, mixed>>
     */
    protected static function pickAll(iterable $rows, array $spec): array
    {
        $out = [];

        foreach ($rows as $row) {
            $out[] = self::pick($row, $spec);
        }

        return $out;
    }

    /**
     * ISO the named date keys of a row.
     *
     * @param array<string, mixed> $row
     * @param array<int, string> $keys
     * @return array<string, mixed>
     */
    protected static function dates(array $row, array $keys): array
    {
        foreach ($keys as $key) {
            if (array_key_exists($key, $row)) {
                $row[$key] = self::iso($row[$key]);
            }
        }

        return $row;
    }
}
