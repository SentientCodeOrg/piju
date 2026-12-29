<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The workspace a person's writes land in when nothing names one.
 *
 * ⚠️ A DEFAULT, NOT A MODE. Reads span every workspace, every write
 * follows its row, and a create asks — so this decides only what is left:
 * which "My tasks" a task with no board goes to, where a new board or team
 * lands when the dialog is not asked, and which workspace the
 * workspace-wide settings tabs show. It is chosen in Settings and kept in
 * `preferences` (orgless, the person's own), so it survives a sign-out; the
 * session carries a copy so it is read once per sign-in rather than once per
 * request.
 */
final class DefaultWorkspace
{
    private const KEY = 'default_workspace';

    /** @return int|null The stored choice, or null when none was ever made. */
    public static function for(int $userId): ?int
    {
        try {
            $raw = DB::table('preferences')->where('user_id', $userId)->where('key', self::KEY)->value('value');
        } catch (Throwable) {
            return null;
        }

        if ($raw === null) {
            return null;
        }

        $value = json_decode((string) $raw, true);
        $id = is_array($value) ? ($value['tenant_id'] ?? null) : $value;

        return is_numeric($id) && (int) $id > 0 ? (int) $id : null;
    }

    /**
     * The workspace a request that names none actually lands in.
     *
     * ⚠️ ONE INVARIANT ASKED IN TWO PLACES, WHICH IS WHY IT IS A METHOD
     * RATHER THAN THREE LINES REPEATED. {@see for()} answers what was CHOSEN,
     * which is null for the great majority of accounts — nobody visits that
     * setting until they are in a second workspace. What a caller almost
     * always wants is where a write with no workspace on it goes, and that is
     * the choice only when the choice is still a membership, and the first
     * membership otherwise.
     *
     * {@see \App\Http\Middleware\SetApiTenantContext} resolves a headerless
     * request this way, and
     * {@see \App\Http\Controllers\Api\WorkspaceController} TELLS a client
     * the same answer so it need not send a request to find out. Written
     * twice, the two would drift — and the drift is silent: the client would
     * draw one workspace as the default and every unheadered write would land
     * in another.
     *
     * ⚠️ AND {@see \App\Http\Middleware\SetTenantContext} DELIBERATELY DOES
     * NOT CALL THIS, though it applies the same rule. The web path reads the
     * session first and, on a miss, COPIES the stored choice into the session
     * — a side effect that only happens when a choice was actually made, and
     * one this method must not have. The two agree on the answer (both end at
     * `TenantContext::apply()`, which falls back to the first membership);
     * folding them together would mean either losing that copy or giving this
     * method a session dependency it has no business holding.
     *
     * @param array<int, int> $memberships Every workspace this person is in,
     *        as {@see TenantContext::membershipsFor()} returns them.
     * @return int|null null only for a person in no workspace at all.
     */
    public static function effectiveFor(int $userId, array $memberships): ?int
    {
        $stored = self::for($userId);

        if ($stored !== null && in_array($stored, $memberships, true)) {
            return $stored;
        }

        return $memberships[0] ?? null;
    }

    /**
     * ⚠️ THE CALLER HAS CHECKED THE MEMBERSHIP. This stores what it is given;
     * `SetTenantContext` re-validates it against `tenant_users` on every
     * request, so a stale choice falls back rather than granting anything.
     */
    public static function set(int $userId, int $tenantId): void
    {
        DB::table('preferences')->updateOrInsert(
            ['user_id' => $userId, 'key' => self::KEY],
            ['value' => json_encode(['tenant_id' => $tenantId]), 'updated_at' => now(), 'created_at' => now()]
        );
    }
}
