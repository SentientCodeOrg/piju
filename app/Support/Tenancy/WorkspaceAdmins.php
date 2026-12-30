<?php

namespace App\Support\Tenancy;

use App\Models\User;
use App\Support\Locales;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The people who run a workspace, for a letter.
 *
 * Read over reporting: the caller may be a superadmin in none of these
 * workspaces, or a command with no context at all.
 */
final class WorkspaceAdmins
{
    /**
     * @param int $tenantId
     * @return Collection<int, User> Those who can sign in: not suspended here, not deactivated.
     */
    public static function reachable(int $tenantId): Collection
    {
        $ids = DB::connection(Reporting::CONNECTION)->table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('role', Membership::ROLE_ADMIN)
            ->whereNull('suspended_at')
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        return $ids === []
            ? new Collection()
            : User::query()->whereIn('id', $ids)->where('is_active', true)->get()->toBase();
    }

    /**
     * One letter each, in their own language. One that cannot be sent is logged
     * and the others still go; it throws only when none could be.
     *
     * ⚠️ THROUGH `Locales`, NEVER OFF THE COLUMN. Somebody who has chosen NO
     * language reads their WORKSPACE's before the installation's, and the value
     * is concatenated onto `lang/` by the translation FileLoader, so an
     * unchecked one is a traversal rather than a language.
     * {@see \App\Services\SecurityMail::passwordChanged()} is the same call.
     *
     * ⚠️ AND IT IS THE `OverReporting` SPELLING, WHICH IS THE HALF THAT IS EASY
     * TO GET WRONG. `settings` is RLS-protected, and the plain
     * {@see Locales::forWorkspace()} reads it on the REQUEST connection — so
     * for a caller with no context the workspace's language row is invisible
     * and the letter degrades silently to `config('app.locale')`.
     *
     * @param int $tenantId
     * @param Collection<int, User> $people
     * @param callable(User): Notification $letter
     */
    public static function write(int $tenantId, Collection $people, callable $letter): void
    {
        $locales = Locales::forPeopleOverReporting(
            $tenantId,
            $people->mapWithKeys(static fn (User $person): array => [
                (int) $person->getKey() => $person->language_preference,
            ])->all()
        );

        $failed = [];

        foreach ($people as $person) {
            try {
                $person->notify($letter($person)->locale($locales[(int) $person->getKey()]));
            } catch (Throwable $e) {
                report($e);
                $failed[] = $e;
            }
        }

        if ($failed !== [] && count($failed) === $people->count()) {
            throw $failed[0];
        }
    }
}
