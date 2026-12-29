<?php

namespace App\Services;

use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * The boards an admin keeps in the rail.
 *
 * A space somebody works in every day was three clicks away — Spaces, find it,
 * open it — and the rail had room. A pin is one person's shortcut to one board.
 *
 * ⚠️ A PIN IS NOT ACCESS, AND CANNOT BECOME ONE. Every read here is bounded by
 * `TaskAccessService::visibleSpaceIds()`, so a space somebody is removed from
 * leaves their rail on the next page load and the row behind it grants nothing.
 * That is the same rule My Tasks follows for an assignment that outlived its
 * membership: the list must not be the thing that keeps showing it.
 *
 * ⚠️ AND IT IS NOT A PREFERENCE ABOUT THE PRODUCT, it is a preference about a
 * space — so pinning needs only what READING that space needs. Nothing here is
 * gated on edit: a viewer with a board they read daily wants the shortcut most.
 *
 * @package App\Services
 */
class TaskSpacePins
{
    /**
     * How many boards may sit in the rail at once.
     *
     * A rail is a short list by nature; past a dozen it is a second spaces page
     * with worse typography, and the thing it was meant to shorten is long
     * again.
     */
    public const LIMIT = 12;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * The spaces this admin has pinned, in rail order.
     *
     * ⚠️ SCOPED, NOT JUST JOINED. The pin table says what somebody chose; the
     * access service says what they may see, and the second is what decides.
     *
     * ⚠️ AND IT DEGRADES. Called from the layout on every page in the product —
     * before the table exists on an instance that has not migrated yet, an
     * empty rail section is right and a 500 on every Tasks page is not.
     *
     * @param int $adminId
     * @return array<int, array{id: int, name: string, icon: string|null,
     *         emoji: string|null, image: string|null, color: string|null}>
     */
    public function forRail(int $adminId): array
    {
        return $this->rail($adminId);
    }

    /**
     * What the rail may SELECT, which is not what the schema will hold.
     *
     * ⚠️ A DEPLOY CHECKS THE CODE OUT AND THEN MIGRATES, so this code runs
     * against the old schema for as long as that takes — and naming a column
     * that is not there yet is not a missing face, it is `42703 undefined
     * column` on a query the RAIL makes, which is drawn on every page in the
     * product. The whole application, down, for the length of a migration.
     *
     * The same guard HostDirectory keeps around `avatar_path`, for the same
     * deploy and the same reason.
     *
     * @return array<int, string>
     */
    private static function railColumns(): array
    {
        static $columns = null;

        if ($columns !== null) {
            return $columns;
        }

        $columns = ['id', 'name', 'icon', 'color', 'tenant_id'];

        try {
            foreach (['icon_emoji', 'icon_path'] as $face) {
                if (Schema::hasColumn('spaces', $face)) {
                    $columns[] = $face;
                }
            }
        } catch (Throwable $e) {
            // A schema this cannot read is one to draw the old rail from.
        }

        return $columns;
    }

    /**
     * The rail itself, once {@see forRail()} has named it.
     *
     * @param int $adminId
     * @return array<int, array<string, mixed>>
     */
    private function rail(int $adminId): array
    {
        try {
            if (!Schema::hasTable('space_pins')) {
                return [];
            }

            // access-checked: the ids are intersected with visibleSpaceIds()
            // below, which is the only thing allowed to answer that question.
            //
            // ⚠️ BY `rank` SINCE PHASE 3 STAGE 4, `position` underneath it —
            // see {@see RankOrder}. The guard there answers false for a table
            // that is not here at all, which is the same degraded answer the
            // `hasTable()` above gives and is why the two do not have to be one
            // check.
            $pinned = RankOrder::of()->by(
                DB::table('space_pins')->where('user_id', $adminId),
                'space_pins',
                RankOrder::COLUMN,
                'id'
            )
                ->pluck('space_id')
                ->map(static fn ($id): int => (int) $id)
                ->all();

            if (!$pinned) {
                return [];
            }

            $visible = array_values(array_intersect($pinned, $this->access->visibleSpaceIds($adminId)));

            if (!$visible) {
                return [];
            }

            // access-checked: $visible is the intersection of this admin's pins
            // with TaskAccessService::visibleSpaceIds(), so every id here has
            // already been through the one thing allowed to answer that — this
            // reads names for spaces they may see and nothing else.
            $spaces = Space::query()
                ->whereIn('id', $visible)
                ->whereNull('archived_at')
                // ⚠️ NEVER THE PERSONAL BOARD. It has a rail entry of its own,
                // above the pins, so a row for it would draw the same space
                // twice — and rows predating the refusal in pin() still exist.
                ->whereNull('personal_user_id')
                ->get(self::railColumns())
                ->keyBy('id');

            $rail = [];

            // The reader's order, not the database's: `whereIn` answers in
            // whatever order it likes, and the rail is a list somebody arranged.
            foreach ($visible as $id) {
                $space = $spaces->get($id);

                if ($space === null) {
                    continue;
                }

                $face = SpaceGlyph::of($space);

                $rail[] = [
                    'id' => (int) $space->id,
                    'name' => (string) $space->name,
                    // ⚠️ THE FACE, NOT THE CLASS. A board can wear an emoji or
                    // a picture, and the rail is where a reader recognises one
                    // without reading its name — so it draws what every other
                    // screen draws. {@see \App\Services\SpaceGlyph}.
                    'icon' => $space->icon,
                    // ⚠️ ONE CALL, NOT ONE PER FIELD. `of()` revalidates the
                    // stored emoji and builds a route URL; asked twice per row
                    // it does both twice for every pinned board on every page.
                    'emoji' => $face['emoji'],
                    'image' => $face['url'],
                    'color' => $space->color,
                    // The layout turns this into a name, and only for a
                    // reader in more than one workspace.
                    'tenant_id' => (int) $space->tenant_id,
                ];
            }

            return $rail;
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * Whether this admin has pinned this space.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function has(int $spaceId, int $adminId): bool
    {
        try {
            if (!Schema::hasTable('space_pins')) {
                return false;
            }

            // access-checked: keyed to the admin asking about their own pin,
            // and a pin discloses nothing about a space they cannot see — the
            // caller has already resolved the space through the scope.
            return DB::table('space_pins')
                ->where('user_id', $adminId)
                ->where('space_id', $spaceId)
                ->exists();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * Pin a space to this admin's rail.
     *
     * ⚠️ VIEW ACCESS IS THE WHOLE GATE, and it is checked here rather than
     * assumed from the caller: a pin for a space somebody cannot see would
     * never be drawn, but the row itself is a record that they know a space id
     * exists — and inventing one is the cheapest thing an attacker can do.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return void
     * @throws TaskAccessDenied When the space is not one they may read.
     * @throws TaskRuleViolation When the rail is full, or the board is the
     *         reader's own and therefore already in it.
     */
    public function pin(int $spaceId, int $adminId): void
    {
        if (!$this->access->canView($spaceId, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        // ⚠️ AFTER the access check, deliberately: refusing a personal board
        // first would answer differently for a space that exists and one that
        // does not, and "this is somebody's personal board" is more than a
        // stranger should learn from an id they guessed.
        if ($this->isPersonal($spaceId)) {
            throw TaskRuleViolation::personalSpaceIsAlreadyInTheRail();
        }

        if ($this->has($spaceId, $adminId)) {
            return;
        }

        $count = (int) DB::table('space_pins')->where('user_id', $adminId)->count();

        if ($count >= self::LIMIT) {
            throw TaskRuleViolation::railIsFull(self::LIMIT);
        }

        // ⚠️ ONE PAST THE LAST POSITION, NOT THE ROW COUNT. `position => $count`
        // is the same number as long as the rail has only ever grown — and
        // wrong the moment anything has been unpinned, because the count drops
        // and the positions do not. Two boards then shared a position and the
        // tie fell to `id`, so a re-pinned board landed in the middle of
        // somebody's rail. It only ever mattered as an ordering, and now that
        // the order is something people arrange by hand, it matters.

        // ⚠️ PHASE 3 STAGE 2 DUAL WRITE — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md. `rank`
        // gets the SAME "one past the last" treatment `position` just got
        // above, for the identical reason, and it is worth naming the
        // distinction: `rank` was never at risk of the `$count` bug in the
        // first place. `Rank::between($lastRank, null)` always asks the
        // GROUP what its highest rank currently is — there is no shortcut
        // through a row count for it to take instead — so an unpin-then-repin
        // cannot desync it from `position` the way a naive `position =>
        // count()` once could. The group is `user_id`, mirroring
        // `idx_task_space_pins_rank (user_id, rank)` — one person's rail,
        // never compared across admins — see
        // `2026_08_31_162253_add_rank_to_task_space_pins.php`.
        //
        // ⚠️ `MAX()` IGNORES NULL, which is what makes this correct over a
        // rail that is a mixture of pinned rows this dual write has touched
        // and ones it has not — the ordinary case until the backfill, a
        // later and separate commit, reaches every row. All-NULL reads the
        // same as empty, and `Rank::between()` treats a null "before" as "no
        // neighbour, put this first" either way.
        $lastRank = DB::table('space_pins')->where('user_id', $adminId)->max('rank');

        DB::table('space_pins')->insert([
            'user_id' => $adminId,
            'space_id' => $spaceId,
            'rank' => Rank::between($lastRank === null ? null : (string) $lastRank, null),
            'created_at' => now(),
        ]);
    }

    /**
     * Whether a space is somebody's personal board.
     *
     * Only ever asked about an id the caller has already resolved through
     * TaskAccessService, and it answers one boolean about a space they can see.
     *
     * @param int $spaceId
     * @return bool
     */
    private function isPersonal(int $spaceId): bool
    {
        try {
            // access-checked: only ever asked about an id the caller has
            // already resolved through TaskAccessService::canView(), and it
            // answers one boolean about a space the reader can see.
            return Space::query()
                ->whereKey($spaceId)
                ->whereNotNull('personal_user_id')
                ->exists();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * Put this admin's rail in the order they just dragged it into.
     *
     * ⚠️ THEIR OWN PINS AND NOTHING ELSE. The payload is a list of space ids
     * from a browser, so it is filtered against the rows this admin actually
     * has rather than trusted: an id they never pinned writes nothing, and an
     * id belonging to somebody else's rail is not reachable from here at all
     * because every statement is scoped by `user_id`.
     *
     * ⚠️ AND NO ACCESS CHECK, for the reason unpin() gives: arranging your own
     * shortcuts is not a read of anything. A pin for a board they have since
     * lost access to is already invisible — forRail() intersects with
     * visibleSpaceIds() — and it keeps its place here rather than being
     * silently dropped by a reorder that was never about it.
     *
     * ⚠️ ANYTHING THE CALLER LEFT OUT KEEPS ITS SLOT; the named pins are
     * rearranged among the slots they already held. The rail the browser can
     * see is the rail it can name — a lens narrowed to one workspace names only
     * that workspace's pins — and a hidden pin would otherwise be moved, or
     * deleted-by-omission, the first time they dragged anything.
     *
     * ⚠️ PHASE 3 STAGE 2 DUAL WRITE — see
     * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md. `rank` is
     * rewritten alongside `position` for the WHOLE of `$ordered` — every pin
     * this admin holds, the named ids in their new order and the rest in their
     * old slots — using
     * {@see Rank::sequence()} over that one final arrangement, so the two
     * columns are computed from the same list and cannot disagree.
     *
     * @param int[] $spaceIds The wanted order, first to last.
     * @param int $adminId
     * @return void
     */
    public function reorder(array $spaceIds, int $adminId): void
    {
        $own = DB::table('space_pins')
            ->where('user_id', $adminId)
            ->orderBy('rank')
            ->orderBy('id')
            ->pluck('space_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        if (!$own) {
            return;
        }

        $wanted = array_values(array_unique(array_map(
            static fn ($id): int => (int) $id,
            $spaceIds
        )));

        $named = array_values(array_filter(
            $wanted,
            static fn (int $id): bool => in_array($id, $own, true)
        ));

        // The named pins trade the slots they already held; the rest stay put.
        $ordered = $own;
        $next = 0;

        foreach ($ordered as $slot => $id) {
            if (in_array($id, $named, true)) {
                $ordered[$slot] = $named[$next++];
            }
        }

        // ⚠️ COMPUTED BEFORE THE TRANSACTION, over `$ordered` — the exact
        // list, in the exact order, the loop below writes `position` from.
        // `$own` is never empty here (the guard above returned already), so
        // `$ordered` cannot be either, and `Rank::sequence()` is never asked
        // for zero ranks by this path.
        $ranks = Rank::sequence(null, null, count($ordered));

        // ⚠️ ONE TRANSACTION. Half-written positions are a rail in an order
        // nobody chose, and this runs on a drop — the one moment the reader is
        // certain what they meant.
        DB::transaction(function () use ($ordered, $ranks, $adminId): void {
            foreach ($ordered as $index => $spaceId) {
                DB::table('space_pins')
                    ->where('user_id', $adminId)
                    ->where('space_id', $spaceId)
                    ->update(['rank' => $ranks[$index]]);
            }
        });
    }

    /**
     * Take a space off this admin's rail.
     *
     * No access check: removing your own shortcut is not a read of anything,
     * and refusing it for a space you have lost access to would leave a rail
     * item you cannot get rid of.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return void
     */
    public function unpin(int $spaceId, int $adminId): void
    {
        DB::table('space_pins')
            ->where('user_id', $adminId)
            ->where('space_id', $spaceId)
            ->delete();
    }
}
