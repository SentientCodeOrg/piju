<?php

namespace App\Support;

use App\Contracts\HostDirectory;
use App\Services\Admin\AvatarService;
use App\Services\PersonName;
use Illuminate\Support\Facades\DB;

/**
 * Who exists, and who may be given a role.
 *
 * The Sentient OS binding answered this from `admins` plus module permissions.
 * Here there is no module gate — the whole application is the module — so
 * "everyone who can read" is everyone in the tenant, and the reads are ordinary
 * joins again rather than the cross-database problem that killed
 * {@see joinable()} under the severance plan.
 *
 * ⚠️ "IN THE TENANT" IS SINGULAR, AND EVERY QUERY BELOW HAS TO SAY SO ITSELF.
 * Row-level security does NOT narrow a read to the active workspace: the
 * SELECT policy is `tenant_id = ANY (app.tenant_ids)`, the caller's whole
 * membership list, because the product exists to show somebody both
 * workspaces' boards in one place. Reads SPAN; only writes land in the active
 * tenant.
 *
 * So an unfiltered read of `tenant_users` here answered "who are my colleagues"
 * with the union of every workspace the reader belongs to — and this class is
 * the ONLY resolver for that question, feeding the assignee picker, the
 * team-grant screen and the usage report. A person in two workspaces was
 * offered the other workspace's colleagues as assignees on this
 * workspace's board.
 *
 * ⚠️ AND THE MEMO IS KEYED PER TENANT for the same reason Settings' is: this is
 * a container singleton, so a per-tenant sweep asking twice would otherwise get
 * the first workspace's answer both times.
 */
final class Directory implements HostDirectory
{
    /** @var array<string, array<string, mixed>> tenant => key => value */
    private array $memo = [];

    /**
     * The workspace every read below is about.
     *
     * @return int
     */
    private function tenant(): int
    {
        try {
            return (int) DB::selectOne(
                "SELECT coalesce(current_setting('app.tenant_id', true), '0') AS t"
            )->t;
        } catch (\Throwable) {
            return 0;
        }
    }

    /**
     * The roster: who may act in this workspace at all.
     *
     * ⚠️ `is_active` IS PART OF THE ROSTER QUESTION, unlike in {@see users()}
     * below — and it was missing here. This is the answer
     * {@see \App\Services\TaskAccessService::canViewApp()} is built on, so
     * without the join a deactivated account kept every space it could read,
     * every notification it was entitled to, and every calendar address it had
     * ever minted: `resolve()` re-asks this on every unauthenticated fetch, and
     * this said yes. Deactivation is the ONLY lever an admin has over somebody
     * who must not be removed from the workspace outright (their name has to
     * survive on the activity rows they wrote), which is what made the gap
     * worth more than it looks.
     *
     * ⚠️ AND IT IS WHAT PUTS THIS BACK IN STEP WITH ITS MIRROR.
     * {@see \App\Services\ActivityNotificationRecipients::forModule()} has
     * always joined `users` and filtered on this column — the bell and the
     * access rule are pinned to each other by `TaskAccessMatrixTest`, and the
     * bell was the half that was right. {@see joinable()} below filters it too,
     * so until now a deactivated account could not be OFFERED as a member while
     * still being able to ACT.
     *
     * @return array<int,int>
     */
    public function viewerIds(): array
    {
        $tenant = $this->tenant();

        return $this->memo[$tenant]['viewers'] ??= DB::table('tenant_users')
            // `users` carries no `tenant_id` and no policy — it is deliberately
            // in `Rls::UNPROTECTED`, a person being global by design — so the
            // join narrows nothing beyond the clause written here.
            ->join('users', 'users.id', '=', 'tenant_users.user_id')
            ->where('tenant_users.tenant_id', $tenant)
            ->where('users.is_active', true)
            ->pluck('tenant_users.user_id')->map('intval')->unique()->values()->all();
    }

    /** @return array<int,int> */
    public function editorIds(): array
    {
        // No module split here: reaching the product at all means you may edit
        // what you have been granted. The grant is the gate, not a permission.
        return $this->viewerIds();
    }

    /**
     * ⚠️ ALWAYS FALSE, DELIBERATELY.
     *
     * In Sentient OS a superadmin took `owner` on every module-visible space.
     * Here a tenant admin is a FREE SEAT — they are billed only once they join a
     * team — so letting the role confer space access would make free admin
     * accounts worth farming. The tenant role gates settings, billing and
     * creating teams, and nothing else.
     */
    public function isSuperuser(int $userId): bool
    {
        return false;
    }

    /** @return array<string,mixed>|null */
    public function user(int $userId): ?array
    {
        $rows = $this->users([$userId]);

        return $rows[$userId] ?? null;
    }

    /**
     * @param  array<int,int> $userIds
     * @return array<int, array<string,mixed>>
     */
    /**
     * Several people at once, keyed by id. Unknown ids are simply absent.
     *
     * ⚠️ THE KEY IS `name`, NOT `full_name`, and the distinction is load-bearing:
     * the sentences this feeds read "put ___ on this task". An earlier version
     * of this class returned `full_name` and every consumer got
     * `Undefined array key "name"`.
     *
     * ⚠️ NO `is_active` FILTER. This answers "who is this id", not "who may
     * act" — the rosters answer that. Every name stored on an activity row is
     * read at write time so the row survives the account, and filtering here
     * would empty those rows the day somebody leaves.
     *
     * ⚠️ NOT MEMOISED, unlike the rosters below. A person renaming themselves
     * must not be served their old name out of an object that outlives the
     * write — the queue worker is where that bites, because it keeps the
     * container between jobs.
     *
     * @param  array<int,int> $userIds
     * @return array<int, array<string,mixed>>
     */
    public function users(array $userIds): array
    {
        $userIds = array_values(array_unique(array_map('intval', $userIds)));

        if ($userIds === []) {
            return [];
        }

        $rows = DB::table('users')
            ->whereIn('id', $userIds)
            ->get(['id', 'username', 'full_name', 'name', 'email', 'avatar_path']);

        $resolved = [];

        foreach ($rows as $row) {
            $id = (int) $row->id;

            $resolved[$id] = [
                'id' => $id,
                // ⚠️ THE RULE MOVED TO {@see \App\Services\PersonName}, and the
                // note it carried moved with it: `?:` and trimmed, never `??`,
                // because an empty full_name must fall through to the handle.
                // Two mails wrote the same chain out again rather than calling
                // this, which is how a rule with one documented subtlety comes
                // to exist in three places and be right in one.
                'name' => PersonName::of($row),
                'username' => (string) ($row->username ?? ''),
                'email' => (string) ($row->email ?? ''),
                'language' => 'en',
                // ⚠️ A URL, NOT THE STORED PATH. The contract says `avatar_url`
                // and every caller hands it straight to `data-avatar` or an
                // `<img src>` — this returned `avatar_path` raw, so a person
                // WITH a photo drew a broken image the disc could not fall back
                // from, and one without drew correctly. That is why the picker
                // and the list's assignee cells showed letters while
                // person-disc, which calls urlFor() itself, showed the face.
                //
                // ⚠️ AND urlFor(), NEVER route(): the address is keyed by the
                // person and held for a week, so the stored name's random half
                // has to ride along in `?v=` or a replaced photo never reaches
                // anybody.
                'avatar_url' => AvatarService::urlFor($id, $row->avatar_path ?? null),
            ];
        }

        // Preserve the caller's order, and drop ids that do not exist.
        $found = [];

        foreach ($userIds as $id) {
            if (isset($resolved[$id])) {
                $found[$id] = $resolved[$id];
            }
        }

        return $found;
    }

    /**
     * @param  array<int,string> $usernames
     * @return array<int,int>
     */
    public function idsForUsernames(array $usernames): array
    {
        if ($usernames === []) {
            return [];
        }

        return DB::table('users')->whereIn('username', $usernames)
            ->pluck('id')->map('intval')->all();
    }

    /** @return array<int, array<string,mixed>> */
    public function groups(): array
    {
        $tenant = $this->tenant();

        return $this->memo[$tenant]['groups'] ??= DB::table('teams')
            ->where('tenant_id', $tenant)
            ->whereNull('archived_at')
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(static fn ($t) => ['id' => (int) $t->id, 'name' => $t->name])
            ->all();
    }

    /** @return array<int,int> */
    public function groupMembers(int $groupId): array
    {
        // ⚠️ SCOPED TOO, even though a team id already implies a workspace.
        // It implies one only if the id came from groups(), and the caller is a
        // request parameter as often as not — an id from the other workspace
        // would otherwise return that workspace's roster to somebody who was
        // never shown the team.
        return DB::table('team_members')
            ->where('tenant_id', $this->tenant())
            ->where('team_id', $groupId)
            ->pluck('user_id')->map('intval')->all();
    }

    /**
     * An ordinary join again. Under the severance plan this was impossible —
     * `users` would have been in another database — and it was the one
     * capability that plan cost. Separation gave it back.
     *
     * ⚠️ IT RETURNED A LIST OF PEOPLE, WHICH IS A DIFFERENT METHOD. The
     * contract asks for the NAMING of a table the module may join against —
     * `{table, id, name, fallback}` — and its one caller, TaskNoteSort's author
     * order, reads `$people['table']` and `$people['id']` to build a LEFT JOIN.
     * Handed a list of rows it read `Undefined array key "table"`, so sorting a
     * board's notes by who last edited them was a 500. See HostDirectory, which
     * describes the shape and why this escape hatch has exactly one caller.
     *
     * ⚠️ AND IT IS A NAMING RATHER THAN A QUERY FOR A REASON: ordering a
     * paginated list by the editor's name cannot be served by fetching people
     * afterwards — it would mean loading every note on the board to sort them.
     *
     * ⚠️ `full_name` FALLING BACK TO `username`, which is the same rule
     * {@see users()} applies when it composes a display name, said here in the
     * two columns a SQL COALESCE can reach. `users.name` is the framework's own
     * and deliberately not part of it — see AGENTS.md on leaving `users` to
     * Laravel.
     *
     * @return array{table: string, id: string, name: string, fallback: string}
     */
    public function joinable(): array
    {
        return [
            'table' => 'users',
            'id' => 'id',
            'name' => 'full_name',
            'fallback' => 'username',
        ];
    }

    public function flush(): void
    {
        $this->memo = [];
    }
}
