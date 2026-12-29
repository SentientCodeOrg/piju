<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What a tile says besides its title, and who decided.
 *
 * Two screens ask this — a calendar chip ({@see CalendarPreference}) and a
 * board card ({@see BoardPreference}) — and the answer is stored the same way
 * for both:
 *
 *  1. what THIS admin chose, then
 *  2. the default a workspace admin set for that workspace — only where the
 *     screen belongs to one workspace (a space's board or calendar; `/mine`
 *     spans several and skips this level), then
 *  3. the product-wide `user_id = 0` row. No route writes it any more; it is
 *     still read, so an instance that set one keeps it.
 *
 * ⚠️ THE TWO WERE WRITTEN TWICE. The row cache, the miss cache, the write, the
 * silence on a missing table and the canonical ordering are one rule about one
 * shape of row; a second copy is a second place to fix the day one of them is
 * wrong. What genuinely differs — the table, the catalogue, what a row holds
 * besides the details, and what somebody who has never chosen gets — each
 * subclass states.
 *
 * ⚠️ `user_id = 0` IS NOT AN ADMIN. It is level 3, and only a subclass's
 * `rememberForEveryone()` writes it — reached by no route since level 2
 * replaced it.
 *
 * ⚠️ LEVEL 2 IS WORKSPACE-ADMIN-GATED, by the endpoint rather than here
 * ({@see \App\Http\Controllers\PreferenceController::boardDefault()}): it
 * changes what every colleague in that workspace sees on a screen they did not
 * open. Its table, `workspace_detail_defaults`, is RLS-protected.
 *
 * ⚠️ THE TWO `remember` METHODS STAY WITH THEIR SCREENS, and that is deliberate:
 * a calendar's row carries a window and a board's does not, so one shared
 * signature would either take a mode a board has no use for or take a bag of
 * arguments nobody can read at the call site. What they share is `write()`
 * below — the upsert, the cache drop and the silence — and that is the part
 * that was written twice.
 *
 * ⚠️ A ROW IS THE WHOLE STATE. Each control posts every detail it holds, so an
 * admin who has turned every one OFF has a row with an empty list — and that is
 * an answer, not a gap. Falling back to the instance default per field would
 * mean nobody could turn a detail off once somebody had turned it on for
 * everybody.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. A preference is a convenience: an
 * instance whose table has not been migrated yet must draw the screen it always
 * drew rather than take it down.
 *
 * @package App\Services
 */
abstract class DetailPreference
{
    /** The `user_id` of the row that means "everybody who has not chosen". */
    public const EVERYBODY = 0;

    /** Which screen a `workspace_detail_defaults` row is for. */
    protected const KIND = '';

    /**
     * What a tile can say besides its title.
     *
     * ⚠️ THE ORDER IS THE READING ORDER, not just a list: it is what
     * {@see canonical()} sorts into, so a stored row reads the same way
     * whichever order the switches were thrown in. Each subclass declares its
     * own; this one is empty so a subclass that forgets stores nothing rather
     * than storing the wrong catalogue.
     *
     * @var string[]
     */
    public const DETAILS = [];

    /** What a reader who has never chosen, on an instance nobody has set up, gets. */
    public const FALLBACK_DETAILS = [];

    /**
     * Rows already read, by admin id.
     *
     * ⚠️ PER REQUEST, and that is the whole point: a page resolves this
     * reader's row, falls back to row 0 when they have none, and then asks for
     * row 0 again to say what a colleague would get. Three reads of two rows
     * that cannot change under a single render.
     *
     * `false` is "looked and found nothing", which is not the same as "have not
     * looked" — without that distinction a reader with no row pays for the miss
     * every time.
     *
     * Keyed by admin id, or `w{tenant}` for a workspace's default.
     *
     * @var array<int|string, array<string, mixed>|false>
     */
    private array $seen = [];

    /**
     * The table one screen's rows live in.
     *
     * @return string
     */
    abstract protected function table(): string;

    /**
     * One stored row as this screen reads it.
     *
     * @param object $row Whatever `select()` in {@see columnsRead()} asked for.
     * @return array<string, mixed>
     */
    abstract protected function hydrate(object $row): array;

    /**
     * The columns to read, and to write.
     *
     * ⚠️ THE SAME LIST BOTH WAYS is not assumed: `details` is stored as a
     * string and read back as one, and a calendar row carries a mode besides.
     *
     * @return string[]
     */
    abstract protected function columnsRead(): array;

    /**
     * What somebody with no stored row gets.
     *
     * @return array<string, mixed>
     */
    abstract protected function fallback(): array;

    /**
     * What a reader who has never chosen gets on this instance.
     *
     * Read so the control can say what it is about to overwrite: "save for
     * everybody" is a button nobody should press without seeing the current
     * answer.
     *
     * @return array<string, mixed>
     */
    public function forEveryone(int $tenantId = 0): array
    {
        return $this->workspaceRow($tenantId) ?? $this->row(self::EVERYBODY) ?? $this->fallback();
    }

    /**
     * The details worth storing, in reading order and without repeats.
     *
     * ⚠️ `static::DETAILS`, never `self::`: the catalogue belongs to the screen
     * whose class was called, and late static binding is the whole reason this
     * can live here at all.
     *
     * @param mixed $raw Anything a request body might hold.
     * @return string[]
     */
    public static function canonical($raw): array
    {
        if (is_string($raw)) {
            $raw = explode(',', $raw);
        }

        if (!is_array($raw)) {
            return [];
        }

        $wanted = array_filter($raw, 'is_string');

        // Intersecting the catalogue with what was asked for, rather than the
        // other way round, is what fixes the order and drops anything invented.
        $base = array_values(array_filter(
            static::DETAILS,
            static fn (string $detail): bool => in_array($detail, $wanted, true)
        ));
        $fields = array_values(array_unique(array_filter(
            $wanted,
            static fn (string $detail): bool => preg_match('/^field\.[1-9][0-9]{0,18}$/D', $detail) === 1
        )));
        sort($fields, SORT_NATURAL);

        return array_merge($base, $fields);
    }

    /**
     * One stored row, already validated, or null.
     *
     * @param int $adminId
     * @return array<string, mixed>|null
     */
    protected function row(int $adminId): ?array
    {
        return $this->read($adminId, fn () => DB::table($this->table())
            ->where('user_id', $adminId)
            ->first($this->columnsRead()));
    }

    /**
     * One workspace's default for this screen, or null — and null for tenant
     * 0, which is `/mine` asking.
     *
     * @param int $tenantId
     * @return array<string, mixed>|null
     */
    protected function workspaceRow(int $tenantId): ?array
    {
        if ($tenantId <= 0) {
            return null;
        }

        return $this->read("w{$tenantId}", fn () => DB::table('workspace_detail_defaults')
            ->where('tenant_id', $tenantId)
            ->where('kind', static::KIND)
            ->first(array_values(array_intersect($this->columnsRead(), ['mode', 'span', 'details']))));
    }

    /**
     * @param int|string $key
     * @param callable(): ?object $query
     * @return array<string, mixed>|null
     */
    private function read(int|string $key, callable $query): ?array
    {
        if (array_key_exists($key, $this->seen)) {
            return $this->seen[$key] ?: null;
        }

        try {
            $row = $query();
        } catch (Throwable $e) {
            // Cached as a miss as well. On an instance whose table is not there
            // yet every call throws, and one page makes two or three of them.
            $this->seen[$key] = false;

            return null;
        }

        if ($row === null) {
            $this->seen[$key] = false;

            return null;
        }

        return $this->seen[$key] = $this->hydrate($row);
    }

    /**
     * Set one workspace's default for this screen.
     *
     * ⚠️ NOT SILENT, unlike {@see write()}: an admin pressed a button that says
     * it saved for everybody, so a write that did not land must not answer 200.
     * The caller has already moved the active tenant to `$tenantId`
     * (`findSpaceOr404()`); RLS refuses the row otherwise.
     *
     * @param int $tenantId
     * @param array<string, mixed> $columns
     * @return void
     */
    protected function writeForWorkspace(int $tenantId, array $columns): void
    {
        // One statement, so two admins' first saves racing cannot both INSERT
        // and trip unique(tenant_id, kind).
        $columns += ['updated_at' => now()];
        DB::table('workspace_detail_defaults')->upsert(
            ['tenant_id' => $tenantId, 'kind' => static::KIND] + $columns,
            ['tenant_id', 'kind'],
            array_keys($columns)
        );

        unset($this->seen["w{$tenantId}"]);
    }

    /**
     * @param int $adminId
     * @param array<string, mixed> $columns
     * @return void
     */
    protected function write(int $adminId, array $columns): void
    {
        try {
            DB::table($this->table())->updateOrInsert(
                ['user_id' => $adminId],
                $columns + ['updated_at' => now()]
            );

            // ⚠️ The read cache is about one request, and a write inside that
            // request makes it wrong. Dropped rather than updated, so there is
            // one place that decides what a stored row means.
            unset($this->seen[$adminId]);
        } catch (Throwable $e) {
            // A preference nobody could save is a preference nobody notices.
            // Losing the page over it would be the actual failure.
        }
    }
}
