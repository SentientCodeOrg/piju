<?php

namespace App\Services;

use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which columns the list draws, and in what order, for one reader.
 *
 * The table drew the same five columns plus one per custom field, in the order
 * the partial wrote them, for everybody. That is fine on a board with no fields
 * and unreadable on one with six: the column somebody actually works in is off
 * the right-hand edge, behind three their team never fills in.
 *
 * ⚠️ THE NAME COLUMN IS NOT IN HERE AT ALL. It is always first and can never be
 * hidden — it carries the tick box, the grip, the selection box and the way
 * into the drawer, so a list without it is a list of blank rows. Nothing in
 * this class can move or hide it, which is stronger than a rule somewhere that
 * says it must not.
 *
 * ⚠️ THE KEYS ARE TaskSort'S KEYS, not a second vocabulary. A column is sorted
 * and grouped from its own heading menu, so `field.12` here has to be the same
 * string `?sort=` and `?group=` carry — two spellings for one column is how the
 * heading menu comes to sort a column other than the one it is on.
 *
 * ⚠️ WHAT IS STORED IS ONE COMMA LIST: the keys in their order, with a leading
 * `-` on the hidden ones — `due,labels,-priority,assignee,field.12`. Order and
 * visibility are one fact (a hidden column still has a place to come back to),
 * so storing them apart would be two columns that can disagree.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. A column order is a convenience: an
 * instance whose table has not been migrated yet, or a write that loses a race,
 * must fall back to the order the partial always drew rather than take the list
 * down. Every call here is wrapped for that reason — the same rule
 * {@see ViewPreference} follows.
 *
 * @package App\Services
 */
class ColumnPreference
{
    /** The `space_id` of a row that means "this admin, any space". */
    public const ANY_SPACE = 0;

    /**
     * The column that is not a preference.
     *
     * Stated so the callers can name it — a heading has to know it draws no
     * menu — rather than so this class can special-case it. It is simply never
     * one of the keys handed in.
     */
    public const LOCKED = 'name';

    /**
     * The fixed columns, in the order a reader who has chosen nothing gets.
     *
     * ⚠️ NOT EVERY PAGE OFFERS EVERY ONE. `space` is a My tasks column — a
     * board is one space, so a column repeating its name down every row states
     * nothing. Which of these a page has is the `$available` argument below,
     * never this constant.
     */
    public const FIXED = ['labels', 'assignee', 'due', 'priority', 'space', 'workspace'];

    /** How a hidden column is written in the stored list. */
    private const HIDDEN_MARK = '-';

    /**
     * The columns to draw, in order, for one reader on one page.
     *
     * ⚠️ `$available` DECIDES WHAT EXISTS; the stored row only decides the
     * order and the hiding. So a key that is no longer a column — a custom
     * field somebody deleted, or `space` on a board — is dropped rather than
     * drawn as an empty column, and a column the reader has never seen — a
     * field added to the board this morning — is appended, visible, rather
     * than silently missing because it is not in a list written last week.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param array<int, string> $available The keys this page can draw, in the
     *        order somebody who has chosen nothing gets them.
     * @param array<int, string> $pageDecidesHiding The keys whose visibility
     *        $available decides whenever the stored row is the inherited one.
     * @return array<int, array{key: string, hidden: bool}> In draw order.
     */
    public function resolve(
        int $adminId,
        int $spaceId,
        array $available,
        array $pageDecidesHiding = []
    ): array {
        $stored = $this->stored($adminId, $spaceId);

        // ⚠️ AN INHERITED `-` IS NOT AN ANSWER ABOUT THIS PAGE. remember()
        // writes the admin-wide row from EVERY list this reader arranges, My
        // tasks included — and My tasks offers the assignee column hidden,
        // because every row on it is already their own work. Laid over a board
        // with five people on it, that stored `-assignee` hides the column the
        // board is read through, on a board the reader has never arranged.
        //
        // So for the keys a caller names: an INHERITED row still decides the
        // order, and the page decides the hiding. A row stored for THIS space
        // is the reader's answer about this space and wins outright.
        return self::apply(
            $stored['entries'],
            $available,
            $stored['own'] ? [] : $pageDecidesHiding
        );
    }

    /**
     * Remember one reader's arrangement, for this space and as their default.
     *
     * Both rows, always, for the reason {@see ViewPreference::remember()} gives:
     * the per-space row answers "how did I leave this board", the `space_id = 0`
     * row answers "how do I like a list" — and without the second, a reader who
     * has settled on an arrangement meets the stock one in every board they
     * open for the first time.
     *
     * ⚠️ THE WHOLE LIST, EVERY TIME. A caller sends the arrangement it is
     * drawing, hidden entries included; there is no "hide this one" write,
     * because a partial update could not say where a column that is not
     * mentioned belongs.
     *
     * ⚠️ AND WHAT IS SENT IS NOT VALIDATED AGAINST A BOARD. It cannot be: this
     * writes the admin-wide row too, and a key that is not a column of the
     * space in the request may well be a column of the next one. Nothing reads
     * a stored key without intersecting it with what the page actually offers
     * — see resolve() — so the worst a bad key does is take up bytes.
     *
     * ⚠️ EACH ROW IS WRITTEN IN ITS OWN WORKSPACE. `(user_id, space_id)` is
     * unique across every workspace, so the admin-wide row lives in whichever
     * one was active when it was first written — and an UPDATE from any other
     * active workspace is refused by the policy's `WITH CHECK` (42501). That
     * refusal used to be swallowed below, so arranging a list in a second
     * workspace silently changed nothing. An existing row is updated with the
     * connection moved into ITS workspace ({@see TenantContext::actIn()}), and
     * the context the caller had is put back afterwards.
     *
     * @param int $adminId
     * @param int $spaceId The space, or self::ANY_SPACE for the default alone.
     * @param array<int, array{key: string, hidden: bool}|string> $columns In
     *        draw order. A bare string is a visible column; a string opening
     *        with `-` is a hidden one, which is what the browser posts.
     * @return bool Whether every row was written — false for an empty
     *        arrangement or a write that failed. Still never throws.
     */
    public function remember(int $adminId, int $spaceId, array $columns): bool
    {
        $stored = self::encode($columns);

        if ($stored === '') {
            // An empty arrangement is not an arrangement. Writing one would
            // mean "this reader has chosen to see nothing", and the resolver
            // cannot tell that from "the browser posted junk".
            return false;
        }

        $targets = $spaceId === self::ANY_SPACE ? [self::ANY_SPACE] : [$spaceId, self::ANY_SPACE];
        $active = null;

        try {
            $active = TenantContext::active();

            foreach ($targets as $target) {
                $owner = DB::table('column_preferences')
                    ->where('user_id', $adminId)
                    ->where('space_id', $target)
                    ->value('tenant_id');

                TenantContext::actIn($owner === null ? $active : (int) $owner);

                DB::table('column_preferences')->updateOrInsert(
                    ['user_id' => $adminId, 'space_id' => $target],
                    ['columns' => $stored, 'updated_at' => now()]
                );
            }

            return true;
        } catch (Throwable $e) {
            // A preference nobody could save is a preference nobody notices.
            // Losing the page over it would be the actual failure — the
            // caller that must say so reads the false.
            return false;
        } finally {
            try {
                if ($active !== null) {
                    TenantContext::actIn($active);
                }
            } catch (Throwable $e) {
                // Same reasoning as above.
            }
        }
    }

    /**
     * A board's list — {@see \App\Http\Controllers\SpaceController} and the
     * phone's `ColumnsController` both draw exactly this.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param int $people Everybody who can read this board.
     * @param array<int, int> $fieldIds The board's own fields, in order.
     * @return array<int, array{key: string, hidden: bool}>
     */
    public function forBoard(int $adminId, int $spaceId, int $people, array $fieldIds): array
    {
        return $this->resolve(
            $adminId,
            $spaceId,
            [
                TaskSort::LABEL,
                $people > 1 ? TaskSort::ASSIGNEE : '-' . TaskSort::ASSIGNEE,
                // ⚠️ BESIDE THE ASSIGNEE, AND ON THE SAME CONDITION. The two
                // answer one question between them — who is on this card
                // — so a reader who has never arranged this board reads
                // them together, and a solo board offers neither. It is
                // {@see TaskSort}'s only column that is neither sortable
                // nor groupable (absent from `OPTIONS` and from every
                // grouping): the heading draws a name and no menu, and
                // the Gantt drops the key because it has no cell for it.
                $people > 1 ? TaskSort::COLLABORATORS : '-' . TaskSort::COLLABORATORS,
                TaskSort::DUE,
                TaskSort::PRIORITY,
                ...array_map(static fn (int $id): string => TaskSort::fieldKey($id), $fieldIds),
            ],
            [TaskSort::ASSIGNEE, TaskSort::COLLABORATORS]
        );
    }

    /**
     * My tasks' list — {@see \App\Http\Controllers\MyTasksController} and the
     * phone's `ColumnsController` both draw exactly this.
     *
     * ⚠️ KEYED ON THE READER'S PERSONAL BOARD, never on ANY_SPACE.
     *
     * @param int $adminId
     * @param int $personalId The reader's personal board in the active workspace.
     * @param bool $hasAssignedTasks Whether any row is somebody else's board's
     *        — with none, the collaborators column is drawn hidden whatever
     *        is stored, because it would be empty down every row.
     * @param bool $workspaceColumn Whether there is more than one workspace.
     * @param array<int, int> $fieldIds The personal board's templated fields.
     * @return array<int, array{key: string, hidden: bool}>
     */
    public function forMine(
        int $adminId,
        int $personalId,
        bool $hasAssignedTasks,
        bool $workspaceColumn,
        array $fieldIds
    ): array {
        $columns = $this->resolve(
            $adminId,
            $personalId,
            array_merge(
                [
                    TaskSort::DUE,
                    $hasAssignedTasks ? TaskSort::COLLABORATORS : ('-' . TaskSort::COLLABORATORS),
                    '-' . TaskSort::ASSIGNEE,
                    TaskSort::LABEL,
                    TaskSort::PRIORITY,
                    // "Only me" on every row says nothing: hidden until asked for, like the assignee.
                    '-' . TaskSort::SPACE,
                ],
                // The workspace column exists only where there is more
                // than one to tell apart — the same line every other
                // workspace control on these screens draws.
                $workspaceColumn ? [TaskSort::WORKSPACE] : [],
                array_map(static fn (int $id): string => TaskSort::fieldKey($id), $fieldIds)
            )
        );

        if (! $hasAssignedTasks) {
            foreach ($columns as &$col) {
                if ($col['key'] === TaskSort::COLLABORATORS) {
                    $col['hidden'] = true;
                }
            }
            unset($col);
        }

        return $columns;
    }

    /**
     * Drop every arrangement pointing at a space that is gone.
     *
     * ⚠️ Called by TaskSpaceService, because there is no foreign key to do it:
     * `space_id` also holds 0, which references nothing.
     *
     * @param int $spaceId
     * @return void
     */
    public function forgetSpace(int $spaceId): void
    {
        if ($spaceId === self::ANY_SPACE) {
            return;
        }

        try {
            DB::table('column_preferences')->where('space_id', $spaceId)->delete();
        } catch (Throwable $e) {
            // Same reasoning as above.
        }
    }

    /**
     * One stored arrangement, this space's if there is one.
     *
     * @param int $adminId
     * @param int $spaceId
     * @return array{entries: array<int, string>, own: bool} The raw stored
     *         keys, `-` marks included, and which of the two rows answered.
     */
    private function stored(int $adminId, int $spaceId): array
    {
        try {
            $row = DB::table('column_preferences')
                ->where('user_id', $adminId)
                ->whereIn('space_id', [$spaceId, self::ANY_SPACE])
                // This space first, the admin-wide default second.
                ->orderByDesc('space_id')
                ->first(['space_id', 'columns']);
        } catch (Throwable $e) {
            return ['entries' => [], 'own' => false];
        }

        $columns = $row->columns ?? null;

        return [
            'entries' => self::split(is_string($columns) ? $columns : ''),
            // ⚠️ WHICH ROW ANSWERED, not whether one did. The admin-wide row
            // is this reader's own answer when the caller ASKED for ANY_SPACE,
            // and an inherited one everywhere else — resolve() reads exactly
            // that difference and nothing else does.
            'own' => $row !== null && (int) $row->space_id === $spaceId,
        ];
    }

    /**
     * A stored list laid over what a page actually offers.
     *
     * Pure, and separated from the query above so it can be unit-tested with no
     * container and no database — which is where every rule in the docblock on
     * resolve() is actually pinned.
     *
     * @param array<int, string> $stored The raw stored keys, `-` marks included.
     * @param array<int, string> $available
     * @param array<int, string> $pageDecidesHiding The keys whose `-` mark is
     *        taken from $available rather than from $stored. Order is still
     *        the stored row's. See resolve(), which is the only caller that
     *        passes any — and only for a row it did not store for this page.
     * @return array<int, array{key: string, hidden: bool}>
     */
    public static function apply(array $stored, array $available, array $pageDecidesHiding = []): array
    {
        // ⚠️ THE LOCKED COLUMN IS NOT ARRANGEABLE WHEREVER IT COMES FROM. A
        // caller passing it in `$available`, or a stored row naming it, must
        // not end up with a "name" column that can be moved behind "Due".
        $offered = [];
        $defaultHidden = [];

        foreach (array_unique($available) as $raw) {
            if (!is_string($raw) || $raw === '') {
                continue;
            }

            $isDefHidden = str_starts_with($raw, self::HIDDEN_MARK);
            $key = $isDefHidden ? substr($raw, strlen(self::HIDDEN_MARK)) : $raw;

            if ($key === '' || $key === self::LOCKED) {
                continue;
            }

            if (!in_array($key, $offered, true)) {
                $offered[] = $key;
            }

            if ($isDefHidden) {
                $defaultHidden[$key] = true;
            }
        }

        $pageDecides = [];

        foreach ($pageDecidesHiding as $key) {
            if (is_string($key) && $key !== '' && $key !== self::LOCKED) {
                $pageDecides[$key] = true;
            }
        }

        $columns = [];
        $placed = [];

        foreach ($stored as $entry) {
            $hidden = str_starts_with($entry, self::HIDDEN_MARK);
            $key = $hidden ? substr($entry, strlen(self::HIDDEN_MARK)) : $entry;

            // Not a column of this page, or one already placed: a stale field
            // id, `space` on a board, or a list somebody sent twice.
            if (!in_array($key, $offered, true) || isset($placed[$key])) {
                continue;
            }

            $placed[$key] = true;
            // ⚠️ THE PLACE IS STILL THE STORED ROW'S, only the hiding is not:
            // a named key keeps the column where this reader put it and takes
            // the visibility the page offers it with.
            $columns[] = [
                'key' => $key,
                'hidden' => isset($pageDecides[$key]) ? isset($defaultHidden[$key]) : $hidden,
            ];
        }

        // ⚠️ APPENDED, at the end. A column this reader has never seen defaults
        // to visible, or to hidden if the page marked it with a leading `-`.
        foreach ($offered as $key) {
            if (!isset($placed[$key])) {
                $columns[] = ['key' => $key, 'hidden' => isset($defaultHidden[$key])];
            }
        }

        return $columns;
    }

    /**
     * An arrangement as it is stored.
     *
     * @param array<int, array{key: string, hidden: bool}|string> $columns
     * @return string '' when nothing usable was passed, which the caller reads
     *         as "do not write this".
     */
    public static function encode(array $columns): string
    {
        $keys = [];
        $seen = [];

        foreach ($columns as $column) {
            if (is_array($column)) {
                $key = (string) ($column['key'] ?? '');
                $mark = !empty($column['hidden']) ? self::HIDDEN_MARK : '';
            } elseif (is_string($column)) {
                $mark = str_starts_with($column, self::HIDDEN_MARK) ? self::HIDDEN_MARK : '';
                $key = $mark === '' ? $column : substr($column, strlen(self::HIDDEN_MARK));
            } else {
                continue;
            }

            // ⚠️ THE SHAPE OF A KEY IS CHECKED, not its meaning. What a page
            // offers is the page's answer (see apply()), but a comma or a `-`
            // inside a key would come back out as two keys or as a hidden one
            // — so the stored list has to be free of both by construction.
            if ($key === '' || $key === self::LOCKED || isset($seen[$key])) {
                continue;
            }

            if (preg_match('/^[a-z][a-z0-9_.]*$/', $key) !== 1) {
                continue;
            }

            $seen[$key] = true;
            $keys[] = $mark . $key;
        }

        return implode(',', $keys);
    }

    /**
     * A stored string back into its entries.
     *
     * @param string $stored
     * @return array<int, string>
     */
    public static function split(string $stored): array
    {
        if (trim($stored) === '') {
            return [];
        }

        return array_values(array_filter(
            array_map('trim', explode(',', $stored)),
            static fn (string $entry): bool => $entry !== ''
        ));
    }

    /**
     * Which of a resolved arrangement is actually drawn.
     *
     * The locked column is counted, because every colspan in the list has to
     * count it too.
     *
     * @param array<int, array{key: string, hidden: bool}> $columns
     * @return int
     */
    public static function visibleCount(array $columns): int
    {
        return 1 + count(array_filter($columns, static fn (array $column): bool => empty($column['hidden'])));
    }
}
