<?php

/**
 * Task Note Folder Model
 *
 * A shelf on one board's notes screen. It holds notes and other shelves —
 * `parent_id`, at most {@see self::MAX_DEPTH} levels (D4 of
 * dev-docs/2026-10-02-notes-bigger-items.md) — and nothing else: no
 * description, no colour, no owner. Names are unique among siblings
 * (`uq_note_folder_name`, NULLS NOT DISTINCT); rank orders siblings.
 *
 * ⚠️ READABLE EXACTLY WHEN ITS BOARD IS, like {@see Note}. There is no
 * folder-level access rule, and any query that reaches a folder must already
 * have passed its board through {@see \App\Services\TaskAccessService}.
 *
 * ⚠️ NO SOFT DELETE. Deleting a shelf does not delete the books:
 * {@see \App\Services\TaskNoteService::deleteFolder()} lifts its notes and
 * subfolders one level up and drops the row. There is nothing left to restore
 * and nothing that would read a withdrawn one.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * @property int $id
 * @property int $space_id
 * @property int|null $parent_id
 * @property string $name
 * @property int $position
 * @property string|null $rank
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 * @method static \Illuminate\Database\Eloquent\Builder inSpace(int $spaceId)
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static NoteFolder create(array $attributes)
 * @method static NoteFolder|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class NoteFolder extends Model
{
    /** Levels a shelf may sit at: a top-level one is depth 1. Owner default (D4). */
    public const MAX_DEPTH = 3;

    protected $table = 'note_folders';
    protected $guarded = ['id'];

    /**
     * 0 for a top-level shelf — set by {@see self::depthFirst()}, never stored.
     * ⚠️ A DECLARED PROPERTY, so Eloquent never mistakes it for a column.
     */
    public int $depth = 0;

    /**
     * Shelves in reading order: each followed by its subtree, siblings in the
     * order they arrived (rank), each board's kept together in first-seen
     * order. A parent that is not in the list reads as top level.
     *
     * @param iterable<NoteFolder> $folders Already in sibling (rank) order.
     * @return Collection<int, NoteFolder>
     */
    public static function depthFirst(iterable $folders): Collection
    {
        $all = collect($folders)->values();
        $known = $all->keyBy(fn (NoteFolder $one): int => (int) $one->id);
        $children = [];
        $roots = [];

        foreach ($all as $one) {
            $parent = $one->parent_id === null ? null : (int) $one->parent_id;

            if ($parent !== null && $known->has($parent) && $parent !== (int) $one->id) {
                $children[$parent][] = $one;
            } else {
                $roots[(int) $one->space_id][] = $one;
            }
        }

        $out = [];
        $seen = [];
        $walk = function (NoteFolder $one, int $depth) use (&$walk, &$out, &$seen, $children): void {
            if (isset($seen[(int) $one->id])) {
                return;
            }

            $seen[(int) $one->id] = true;
            $one->depth = $depth;
            $out[] = $one;

            foreach ($children[(int) $one->id] ?? [] as $child) {
                $walk($child, $depth + 1);
            }
        };

        foreach ($roots as $boardRoots) {
            foreach ($boardRoots as $root) {
                $walk($root, 0);
            }
        }

        // A cycle written by hand has no root: drawn at the top, never dropped.
        foreach ($all as $one) {
            $walk($one, 0);
        }

        return collect($out);
    }

    /**
     * SQL naming every shelf in the subtrees under `$rootsSql` (roots
     * included). `UNION`, not `UNION ALL`, so a cycle somebody wrote by hand
     * ends the walk instead of the query.
     *
     * @param string $rootsSql A `select id ...` naming the roots.
     * @return string
     */
    public static function subtreeSql(string $rootsSql): string
    {
        return 'with recursive nf_tree(id) as (' . $rootsSql
            . ' union select nf_child.id from note_folders nf_child join nf_tree on nf_child.parent_id = nf_tree.id)'
            . ' select id from nf_tree';
    }

    /**
     * Every shelf under these (roots included), one query.
     *
     * @param array<int, int> $ids
     * @return array<int, int>
     */
    public static function subtreeIds(array $ids): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));

        if ($ids === []) {
            return [];
        }

        $rows = DB::select(
            self::subtreeSql('select id from note_folders where id in (' . implode(',', array_fill(0, count($ids), '?')) . ')'),
            $ids
        );

        return array_map(static fn ($row): int => (int) $row->id, $rows);
    }

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * The board this shelf is on.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * What is on it.
     *
     * @return HasMany
     */
    public function notes(): HasMany
    {
        return $this->hasMany(Note::class, 'folder_id');
    }

    /**
     * Only folders on boards this admin may read.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->whereIn('space_id', Space::visibleTo($adminId)->select('id'));
    }

    /**
     * One board's folders.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $spaceId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSpace($query, int $spaceId)
    {
        return $query->where('space_id', $spaceId);
    }

    /**
     * Several boards' folders — the shelves of every personal board a reader
     * has, for My tasks. {@see \App\Models\Note::scopeInSpaces()} for why an
     * empty list must mean none rather than all.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param array<int, int> $spaceIds
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSpaces($query, array $spaceIds)
    {
        return $query->whereIn('space_id', array_map('intval', $spaceIds));
    }
}
