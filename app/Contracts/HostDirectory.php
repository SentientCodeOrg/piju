<?php

namespace App\Contracts;

/**
 * The people the Tasks module works with, as its host understands them.
 *
 * Tasks names `admins` 36 times across 21 files today. Every one of those is a
 * question about a person that only the host can answer — who may see this
 * module, who may edit in it, what this id is called, which group holds whom.
 * This interface is that question list, and it is deliberately short: the
 * module does not need to know what an admin is, only that the host can turn
 * an id into a name and a roster into ids.
 *
 * ⚠️ THE PERMISSION MODEL LIVES BEHIND `viewerIds()` AND `editorIds()`, not in
 * front of them. In Sentient OS those two fold together three separate rules —
 * superadmins short-circuit before the module-enabled check, the bare
 * `module_tasks` grant counts as well as the suffixed one, and deactivated
 * accounts are nobody. A standalone host will have none of those concepts and
 * still has to answer the same two questions.
 *
 * ⚠️ BOTH ROSTER METHODS ARE HOT. `adminIdsWithGrant()` caches per instance
 * today because every board render asks it; an implementation that does not
 * memoise turns one query into one per card.
 */
interface HostDirectory
{
    /**
     * Active people who may VIEW the Tasks module.
     *
     * @return int[] Ascending, unique.
     */
    public function viewerIds(): array;

    /**
     * Active people who may EDIT in the Tasks module.
     *
     * @return int[] Ascending, unique. Always a subset of {@see viewerIds()}.
     */
    public function editorIds(): array;

    /**
     * Whether this person overrides every grant the host issues.
     *
     * @param int $userId
     * @return bool
     */
    public function isSuperuser(int $userId): bool;

    /**
     * One person, or null if the id is unknown.
     *
     * ⚠️ RESOLVES DEACTIVATED PEOPLE TOO, and that is not an oversight — it is
     * the difference between this method and the rosters above. `viewerIds()`
     * answers "who may act"; this answers "who is this id", and the two must
     * not agree. Every name Tasks stores on an event row is read at write time
     * precisely so the row survives the account (`TaskService::personName()`
     * says so in its docblock), and a lookup that filtered on `is_active`
     * would turn "Ada gave 41 access" into "gave 41 access" the day Ada left.
     *
     * ⚠️ A FIXED SHAPE, not a projection API. The call sites this replaces each
     * selected their own column subset; unifying them costs a couple of unread
     * columns and buys one thing to stub in a standalone host.
     *
     * @param int $userId
     * @return array{id: int, name: string, username: string, email: string, language: string, avatar_url: string|null}|null
     */
    public function user(int $userId): ?array;

    /**
     * Several people at once, keyed by id. Unknown ids are simply absent.
     *
     * ⚠️ ONE ROUND TRIP. This exists so the batch call sites stay batch calls —
     * `TaskMentions` runs inside autocomplete and `TaskController` resolves a
     * whole board's assignees at once.
     *
     * ⚠️ Resolves deactivated people, for the reason {@see user()} gives.
     *
     * @param int[] $userIds
     * @return array<int, array{id: int, name: string, username: string, email: string, language: string, avatar_url: string|null}>
     */
    public function users(array $userIds): array;

    /**
     * The people behind a set of login handles — the `@name` in a comment.
     *
     * ⚠️ THIS ONE *DOES* FILTER ON `is_active`, unlike {@see users()}, and the
     * difference is the same one that method's docblock draws. Naming somebody
     * on an old row is a question about identity; mentioning them is a question
     * about who may act. It does NOT filter deactivated accounts — see below.
     *
     * ⚠️ NOT WHAT A MENTION IS WRITTEN WITH — a stored mention is `<@id>`,
     * never `@handle` (see `mention-contract.md`), so `TaskMentions` reads no
     * usernames at all.
     *
     * ⚠️ AND NOTHING CALLS THIS TODAY, said here rather than discovered by the
     * next reader. The mention parser was its last caller; the one other place
     * that finds somebody by handle — {@see \App\Services\WorkspaceRoster}'s
     * own lookup for an invitation — matches `username` in its own query
     * beside `email`, because it wants the ROW and not an id. Kept as a
     * directory capability rather than deleted, since a host that is not this
     * app may answer it differently.
     *
     * ⚠️ IT DOES NOT FILTER `is_active`, WHATEVER THE PARAGRAPH ABOVE USED TO
     * SAY. That claim — "a deactivated account cannot be pulled into a thread
     * it can no longer read" — was never true of the implementation, which
     * selects on `username` alone; the mention path it was written for has
     * been redesigned out from under it. A caller that cares has to say so
     * itself.
     *
     * @param string[] $usernames
     * @return int[] Ascending, unique. Unknown handles are simply absent.
     */
    public function idsForUsernames(array $usernames): array;

    /**
     * The host's groups of people — Teams, in Sentient OS.
     *
     * A space grants access to a group; what a group *is* belongs to the host.
     *
     * @return array<int, array{id: int, name: string}>
     */
    public function groups(): array;

    /**
     * The people in one group.
     *
     * @param int $groupId
     * @return int[] Ascending, unique. Empty for an unknown group.
     */
    public function groupMembers(int $groupId): array;

    /**
     * Forget anything memoised.
     *
     * ⚠️ THE MODULE ALREADY HAS THIS CONVENTION and this method exists to join
     * it. `TaskAccessService::flush()` drops its grant, role and superadmin
     * caches, and its tests call it after changing a permission — so once that
     * service reads its rosters from here, a flush that stopped at its own
     * properties would leave the stale answer one layer down.
     *
     * @return void
     */
    public function flush(): void;

    /**
     * A projection of people the module MAY join against in SQL.
     *
     * ⚠️ AN ESCAPE HATCH WITH EXACTLY ONE CALLER, and it is worth saying why so
     * that it stays that way. This was drafted for three joins; two of them —
     * `OverviewDigest::spaceLoad()` and `TaskUsageReport::heaviestFiles()` —
     * turned out to join `admins` only to FETCH a name, never to order or
     * filter by one, so both simply dropped the join and resolved their handful
     * of ids through {@see users()} afterwards.
     *
     * What is left is `TaskNoteSort`'s author order, which puts the name in an
     * `ORDER BY` across a paginated query. That one cannot be served by a
     * fetch: sorting a space's notes by their editor would mean loading every
     * note in the space to order them. So the host names one table, an id, and
     * the TWO columns its display name falls back through — a module that
     * COALESCEs them is applying the host's own rule, not inventing one.
     *
     * ⚠️ BEFORE ADDING A SECOND CALLER, check it really orders or groups by the
     * name. If it only reads one, `users()` is the answer and costs one query.
     *
     * A host that cannot offer such a projection cannot host this module.
     *
     * @return array{table: string, id: string, name: string, fallback: string}
     */
    public function joinable(): array;
}
