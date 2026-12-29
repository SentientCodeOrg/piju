<?php

namespace App\Services\Mine;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Ordering\Rank;
use App\Services\Ordering\TextFold;
use App\Services\TaskGrouping;
use App\Services\TenantProvisioner;
use Illuminate\Support\Facades\DB;

/**
 * The one-time reconciliation behind `My tasks` anchoring to the personal
 * workspace.
 *
 * Before this, a personal board was made PER WORKSPACE: somebody in three
 * workspaces had three of them, each with its own sections and labels, and
 * `findPersonal()` returned whichever one the session happened to be acting in.
 * Now there is one, in the workspace every person already owns. This sweeps the
 * others into it. See dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.3.
 *
 * ⚠️ IT LIVES HERE AND NOT IN THE MIGRATION FILE SO THAT IT CAN BE TESTED.
 * The migration that calls it runs against a database with no legacy boards in
 * it — every test database is built from scratch — so the body would return at
 * the first `if` and never execute a line. It did, and shipped with six errors
 * against the real schema: a column that does not exist read three times, two
 * written, a `Rank::sequence()` called with one of its three arguments, and a
 * `spaces` insert missing a `NOT NULL`. {@see \Tests\Feature\MineVocabularyMigrationTest}
 * seeds the legacy shape and runs this, which is the only way any of that is
 * caught before a deploy.
 *
 * ⚠️ A CROSS-TENANT MOVE, WHICH NOTHING ELSE IN THIS APPLICATION MAY DO.
 * {@see run()} drops row-level security and the pin triggers for its duration
 * and puts them back in a `finally`. That is legitimate exactly once, offline,
 * on the migration connection, to reconcile data the schema has outgrown — and
 * it is why this class is not injectable anywhere near a request.
 */
class LegacyPersonalBoards
{
    /**
     * Tables whose RLS and pin triggers are stood down for the sweep.
     *
     * ⚠️ EVERY TABLE THE BODY WRITES TO, and the list is checked against the
     * body rather than inherited: a write to a protected table missing from
     * here does not fail loudly, it silently matches zero rows, because `UPDATE`
     * and `DELETE` are FILTERED by RLS rather than refused by it.
     */
    private const STOOD_DOWN = [
        // ⚠️ `tenants` TOO. The legacy probe joins `spaces` to `tenants`, and
        // `tenants` is FORCE RLS'd against `app.tenant_ids`. A migration has no
        // session context — without standing it down the join returns zero rows,
        // the sweep reports nothing drained, and every board stays where it was.
        // The same blind read would then make `personalTenantFor()` mint a
        // second personal workspace for every owner it cannot see.
        'tenants',
        'spaces', 'sections', 'labels', 'space_members', 'field_definitions',
        'tasks', 'attachments', 'comments', 'comment_reactions', 'activity',
        'field_values', 'followers', 'label_task', 'alerts', 'alert_batches',
        'recurrences', 'space_links', 'time_entries', 'dependencies',
        'saved_views', 'view_states', 'view_preferences', 'column_preferences',
    ];

    /** @var array{boards:int, moved:int, stayed:int, chips:int, sections:int, labels:int} */
    private array $counts = [
        'boards' => 0,
        'moved' => 0,
        'stayed' => 0,
        'chips' => 0,
        'sections' => 0,
        'labels' => 0,
    ];

    /**
     * Sweep every legacy personal board into its owner's personal workspace.
     *
     * Idempotent: each board is deleted once it has been drained, so a second
     * run finds nothing and does nothing.
     *
     * @return array{boards:int, moved:int, stayed:int, chips:int, sections:int, labels:int}
     */
    public function run(): array
    {
        foreach (self::STOOD_DOWN as $table) {
            DB::statement("ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY");
            DB::statement("ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY");
            DB::statement("ALTER TABLE {$table} DISABLE TRIGGER USER");
        }

        try {
            // ⚠️ THE COMPOSITE KEYS HAVE TO BE DEFERRED, exactly as the in-place
            // transfer defers them. `space_links_task_in_same_tenant` names the
            // pair `(task_id, tenant_id)`, so moving a task to another workspace
            // breaks it the instant the task row changes and cannot be satisfied
            // by reordering: the link cannot point at the new pair before the
            // task has it, and the task cannot have it while the link points at
            // the old one. Measured, without this: `23503 update or delete on
            // table "tasks" violates foreign key constraint`. The migration that
            // makes them deferrable is numbered to run before the one that calls
            // this.
            DB::transaction(function (): void {
                DB::statement('SET CONSTRAINTS ALL DEFERRED');

                // A personal board whose workspace is not its owner's personal one.
                $legacy = DB::table('spaces as s')
                    ->join('tenants as t', 't.id', '=', 's.tenant_id')
                    ->whereNotNull('s.personal_user_id')
                    ->where(function ($q): void {
                        $q->whereNull('t.personal_for_user_id')
                            ->orWhereColumn('t.personal_for_user_id', '!=', 's.personal_user_id');
                    })
                    ->select('s.*')
                    ->get();

                foreach ($legacy as $board) {
                    $this->drain($board);
                    $this->counts['boards']++;
                }
            });
        } finally {
            foreach (self::STOOD_DOWN as $table) {
                DB::statement("ALTER TABLE {$table} ENABLE TRIGGER USER");
                DB::statement("ALTER TABLE {$table} ENABLE ROW LEVEL SECURITY");
                DB::statement("ALTER TABLE {$table} FORCE ROW LEVEL SECURITY");
            }
        }

        return $this->counts;
    }

    private function drain(object $board): void
    {
        $userId = (int) $board->personal_user_id;
        $tenantId = $this->personalTenantFor($userId);
        $spaceId = $this->personalSpaceFor($userId, $tenantId);

        $sectionMap = $this->mergeSections($board, $tenantId, $spaceId);
        $labelMap = $this->mergeLabels($board, $tenantId, $spaceId);
        $fieldMap = $this->mergeFields($board, $tenantId, $spaceId);

        $this->moveTasks($board, $userId, $tenantId, $spaceId, $sectionMap, $labelMap, $fieldMap);
        $this->strandedLinks($board, $userId, $sectionMap);
        $this->moveArrangements($board, $spaceId, $tenantId, $sectionMap);

        // The vocabulary has been copied, the tasks have left, the links are
        // gone. `field_values` were repointed at the merged definitions in
        // mergeFields(), so nothing still names these rows.
        DB::table('field_definitions')->where('space_id', $board->id)->delete();
        DB::table('labels')->where('space_id', $board->id)->delete();
        DB::table('sections')->where('space_id', $board->id)->delete();
        DB::table('space_members')->where('space_id', $board->id)->delete();
        DB::table('spaces')->where('id', $board->id)->delete();
    }

    private function personalTenantFor(int $userId): int
    {
        $id = (int) (DB::table('tenants')->where('personal_for_user_id', $userId)->value('id') ?? 0);

        if ($id !== 0) {
            return $id;
        }

        // Somebody who predates personal workspaces. Give them the one signup
        // would have given them.
        $user = DB::table('users')->where('id', $userId)->first();
        $name = $user?->full_name ?: ($user?->username ?? "User {$userId}");

        return (new TenantProvisioner())->personalTenantFor($userId, (string) $name);
    }

    /**
     * ⚠️ THE SAME SHAPE {@see \App\Services\TaskSpaceService::personalFor()} MAKES.
     * `visibility` is `NOT NULL` and the owner row in `space_members` is what
     * every access check reads; a board built without them is one the person
     * cannot open. There is no `client_token`: it is globally unique and this
     * insert is already idempotent on `personal_user_id`.
     */
    private function personalSpaceFor(int $userId, int $tenantId): int
    {
        $existing = DB::table('spaces')
            ->where('tenant_id', $tenantId)
            ->where('personal_user_id', $userId)
            ->value('id');

        if ($existing !== null) {
            return (int) $existing;
        }

        $spaceId = (int) DB::table('spaces')->insertGetId([
            'tenant_id' => $tenantId,
            'name' => __('app.personal_space'),
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $userId,
            'personal_user_id' => $userId,
            'icon' => 'fas fa-user',
            'created_by' => $userId,
            'updated_by' => $userId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'tenant_id' => $tenantId,
            'space_id' => $spaceId,
            'user_id' => $userId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $userId,
            'created_at' => now(),
        ]);

        return $spaceId;
    }

    /**
     * Merge the legacy board's sections into the personal board, by folded name.
     *
     * ⚠️ {@see TextFold}, NOT `mb_strtolower()`. It is the fold that agrees with
     * the `lower()` the database uses when `createSection()` decides two names
     * collide, so a merge here and a create later reach the same verdict about
     * the same pair of names.
     *
     * @return array<int, int> old section id => surviving section id
     */
    private function mergeSections(object $board, int $tenantId, int $spaceId): array
    {
        // ⚠️ BY `rank`, NOT `position`. There is no `position` column on
        // `sections`; `rank` is the order every reader sees, and merging in a
        // different order would file the new sections in an order nobody chose.
        $legacy = DB::table('sections')
            ->where('space_id', $board->id)
            ->whereNull('deleted_at')
            ->orderBy('rank')
            ->orderBy('id')
            ->get();

        if ($legacy->isEmpty()) {
            return [];
        }

        $survivors = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->get()
            ->keyBy(static fn ($s): string => TextFold::fold((string) $s->name));

        $last = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->orderByDesc('rank')
            ->value('rank');

        $map = [];

        foreach ($legacy as $section) {
            $folded = TextFold::fold((string) $section->name);

            if (isset($survivors[$folded])) {
                $map[(int) $section->id] = (int) $survivors[$folded]->id;
                continue;
            }

            // Appended after everything already there, one at a time, so the
            // legacy board's own order survives the merge.
            $last = Rank::between($last, null);

            $newId = (int) DB::table('sections')->insertGetId([
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
                'name' => $section->name,
                'rank' => $last,
                'is_done_section' => $section->is_done_section,
                'wip_limit' => $section->wip_limit,
                'description' => $section->description,
                'color' => $section->color,
                'created_at' => $section->created_at,
                'created_by' => $section->created_by,
                'updated_at' => $section->updated_at,
                'updated_by' => $section->updated_by,
            ]);

            $map[(int) $section->id] = $newId;
            $survivors[$folded] = (object) ['id' => $newId, 'name' => $section->name];
            $this->counts['sections']++;
        }

        return $map;
    }

    /**
     * ⚠️ `labels` HAS NEITHER `deleted_at` NOR `updated_at`. It is not soft
     * deleted and it is not touched after creation; its whole column list is
     * `id, tenant_id, space_id, name, client_token, color, created_at, created_by`.
     *
     * @return array<int, int> old label id => surviving label id
     */
    private function mergeLabels(object $board, int $tenantId, int $spaceId): array
    {
        $legacy = DB::table('labels')->where('space_id', $board->id)->orderBy('id')->get();

        if ($legacy->isEmpty()) {
            return [];
        }

        $survivors = DB::table('labels')
            ->where('space_id', $spaceId)
            ->get()
            ->keyBy(static fn ($l): string => TextFold::fold((string) $l->name));

        $map = [];

        foreach ($legacy as $label) {
            $folded = TextFold::fold((string) $label->name);

            if (isset($survivors[$folded])) {
                $map[(int) $label->id] = (int) $survivors[$folded]->id;
                continue;
            }

            $newId = (int) DB::table('labels')->insertGetId([
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
                'name' => $label->name,
                'color' => $label->color,
                'created_at' => $label->created_at,
                'created_by' => $label->created_by,
            ]);

            $map[(int) $label->id] = $newId;
            $survivors[$folded] = (object) ['id' => $newId, 'name' => $label->name];
            $this->counts['labels']++;
        }

        return $map;
    }

    /**
     * Custom fields defined on the legacy board, and the values naming them.
     *
     * ⚠️ THE MAP ONLY. Values are remapped (or dropped) later, per task, once
     * stay-vs-move is known. Doing it here would point a company task that
     * STAYS at a definition in the personal workspace — a row its colleagues
     * cannot read and whose `tenant_id` no longer matches the definition.
     * Merged on name AND type, because two fields with one name and different
     * types are not the same field and their values are not interchangeable.
     *
     * @return array<int, int> old definition id => surviving definition id
     */
    private function mergeFields(object $board, int $tenantId, int $spaceId): array
    {
        $legacy = DB::table('field_definitions')->where('space_id', $board->id)->orderBy('rank')->get();

        if ($legacy->isEmpty()) {
            return [];
        }

        $survivors = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->get()
            ->keyBy(static fn ($f): string => TextFold::fold((string) $f->name) . '|' . $f->type);

        $last = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->orderByDesc('rank')
            ->value('rank');

        $map = [];

        foreach ($legacy as $field) {
            $key = TextFold::fold((string) $field->name) . '|' . $field->type;

            if (isset($survivors[$key])) {
                $map[(int) $field->id] = (int) $survivors[$key]->id;
                continue;
            }

            $last = Rank::between($last, null);

            $newId = (int) DB::table('field_definitions')->insertGetId([
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
                'name' => $field->name,
                'type' => $field->type,
                'template_key' => $field->template_key,
                'options' => $field->options,
                'rank' => $last,
                'created_by' => $field->created_by,
                'created_at' => $field->created_at,
                'updated_at' => $field->updated_at,
            ]);

            $map[(int) $field->id] = $newId;
            $survivors[$key] = (object) ['id' => $newId];
        }

        return $map;
    }

    /**
     * @param array<int, int> $sectionMap
     * @param array<int, int> $labelMap
     * @param array<int, int> $fieldMap
     */
    private function moveTasks(
        object $board,
        int $userId,
        int $tenantId,
        int $spaceId,
        array $sectionMap,
        array $labelMap,
        array $fieldMap
    ): void {
        $homed = DB::table('tasks')->where('space_id', $board->id)->get(['id']);
        $movingIds = [];

        foreach ($homed as $row) {
            $taskId = (int) $row->id;

            $link = DB::table('space_links')
                ->where('task_id', $taskId)
                ->where('space_id', $board->id)
                ->first();

            $section = ($link && $link->section_id !== null)
                ? ($sectionMap[(int) $link->section_id] ?? null)
                : null;

            // ⚠️ COMPANY WORK STAYS IN THE COMPANY. A task that is also on a
            // shared board is somebody's colleagues' too, and moving it into a
            // private workspace would take it away from them. It keeps its
            // tenant, takes its home from the shared board, and stays on this
            // reader's own list through `mine_links` — which is the whole
            // reason that table exists.
            $elsewhere = DB::table('space_links as sl')
                ->join('spaces as s', 's.id', '=', 'sl.space_id')
                ->where('sl.task_id', $taskId)
                ->where('sl.space_id', '!=', $board->id)
                ->whereNull('s.personal_user_id')
                ->select('sl.space_id')
                ->first();

            if ($elsewhere !== null) {
                DB::table('tasks')->where('id', $taskId)->update(['space_id' => $elsewhere->space_id]);
                DB::table('space_links')
                    ->where('task_id', $taskId)
                    ->where('space_id', $elsewhere->space_id)
                    ->update(['is_home' => true]);

                DB::table('mine_links')->insertOrIgnore([
                    'user_id' => $userId,
                    'task_id' => $taskId,
                    'mine_section_id' => $section,
                    'rank' => $link?->rank ?? '',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                // The personal board's labels were this person's private
                // categorisation. They become chips only they can see.
                $chips = DB::table('label_task')
                    ->where('task_id', $taskId)
                    ->whereIn('label_id', array_keys($labelMap))
                    ->get(['label_id', 'created_at']);

                foreach ($chips as $chip) {
                    DB::table('mine_label_task')->insertOrIgnore([
                        'user_id' => $userId,
                        'task_id' => $taskId,
                        'mine_label_id' => $labelMap[(int) $chip->label_id],
                        'created_at' => $chip->created_at,
                    ]);
                    $this->counts['chips']++;
                }

                DB::table('label_task')
                    ->where('task_id', $taskId)
                    ->whereIn('label_id', array_keys($labelMap))
                    ->delete();

                // ⚠️ DROP, DO NOT REPOINT. A company task that stayed cannot
                // keep a value naming a definition that now lives in the
                // personal workspace — colleagues would read a blank (or
                // worse, a cross-tenant id). Private chips have `mine_label_task`;
                // private field values have nowhere equivalent, so they go.
                if ($fieldMap !== []) {
                    DB::table('field_values')
                        ->where('task_id', $taskId)
                        ->whereIn('field_id', array_keys($fieldMap))
                        ->delete();
                }

                DB::table('space_links')
                    ->where('task_id', $taskId)
                    ->where('space_id', $board->id)
                    ->delete();

                $this->counts['stayed']++;
                continue;
            }

            // Nobody else's. It belongs to the person, so it goes with them.
            $movingIds[] = $taskId;

            DB::table('tasks')->where('id', $taskId)->update([
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
            ]);

            foreach ([
                'attachments', 'comments', 'activity', 'followers',
                'alerts', 'alert_batches', 'recurrences', 'time_entries',
            ] as $child) {
                DB::table($child)->where('task_id', $taskId)->update(['tenant_id' => $tenantId]);
            }

            // Values follow the merged definitions into the personal workspace.
            DB::table('field_values')->where('task_id', $taskId)->update(['tenant_id' => $tenantId]);
            foreach ($fieldMap as $old => $new) {
                DB::table('field_values')
                    ->where('task_id', $taskId)
                    ->where('field_id', $old)
                    ->update(['field_id' => $new]);
            }

            $commentIds = DB::table('comments')->where('task_id', $taskId)->pluck('id')->all();
            if ($commentIds !== []) {
                DB::table('comment_reactions')
                    ->whereIn('comment_id', $commentIds)
                    ->update(['tenant_id' => $tenantId]);
            }

            DB::table('space_links')
                ->where('task_id', $taskId)
                ->where('space_id', $board->id)
                ->update([
                    'tenant_id' => $tenantId,
                    'space_id' => $spaceId,
                    'section_id' => $section,
                ]);

            foreach ($labelMap as $old => $new) {
                DB::table('label_task')
                    ->where('task_id', $taskId)
                    ->where('label_id', $old)
                    ->update(['tenant_id' => $tenantId, 'label_id' => $new]);
            }

            $this->counts['moved']++;
        }

        if ($movingIds === []) {
            return;
        }

        // ⚠️ INTERNAL EDGES ONLY. An edge that reaches a task still in the
        // company workspace cannot follow one end into the personal one —
        // that is the same refusal {@see TaskTransferService} makes, and the
        // bare `orWhere` rewrite was quietly moving the company end's
        // `tenant_id` with it. Cut the cross ones; move the rest.
        DB::table('dependencies')
            ->where(function ($q) use ($movingIds): void {
                $q->whereIn('blocker_task_id', $movingIds)
                    ->whereNotIn('blocked_task_id', $movingIds);
            })
            ->orWhere(function ($q) use ($movingIds): void {
                $q->whereIn('blocked_task_id', $movingIds)
                    ->whereNotIn('blocker_task_id', $movingIds);
            })
            ->delete();

        DB::table('dependencies')
            ->whereIn('blocker_task_id', $movingIds)
            ->whereIn('blocked_task_id', $movingIds)
            ->update(['tenant_id' => $tenantId]);
    }

    /**
     * Links to tasks homed on somebody else's board, left on the legacy one.
     *
     * These are company tasks the reader had pulled onto their own list. The
     * task does not move; the arrangement does.
     *
     * @param array<int, int> $sectionMap
     */
    private function strandedLinks(object $board, int $userId, array $sectionMap): void
    {
        $links = DB::table('space_links')->where('space_id', $board->id)->get();

        foreach ($links as $link) {
            DB::table('mine_links')->insertOrIgnore([
                'user_id' => $userId,
                'task_id' => (int) $link->task_id,
                'mine_section_id' => $link->section_id !== null
                    ? ($sectionMap[(int) $link->section_id] ?? null)
                    : null,
                'rank' => $link->rank,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('space_links')->where('id', $link->id)->delete();
        }
    }

    /**
     * Saved views and the reader's own arrangement of the board being deleted.
     *
     * ⚠️ NO STORED `state` NAMES A SECTION, and that was worth checking rather
     * than assuming: `space_links.section_id` and `mine_links.mine_section_id`
     * are the only columns in the schema that hold one, and neither `ViewState`
     * nor `TaskSavedViewService` writes a section id into its JSON. The one
     * exception is `column_preferences.hidden`, where a hidden BOARD LANE is
     * keyed by its section id — see {@see \App\Services\HiddenLanes}.
     *
     * ⚠️ A SAVED VIEW IS AN ARTEFACT; A PREFERENCE IS NOT. The views somebody
     * named and kept move to the personal board. The three singleton preference
     * rows are per `(user, space)` and the personal board may already have its
     * own, which wins — a last-used view is not worth a collision.
     *
     * @param array<int, int> $sectionMap
     */
    private function moveArrangements(object $board, int $spaceId, int $tenantId, array $sectionMap): void
    {
        DB::table('saved_views')
            ->where('space_id', $board->id)
            ->update(['space_id' => $spaceId, 'tenant_id' => $tenantId]);

        // ⚠️ ONLY `view_states` IS KEYED BY THE VIEW. `uq_view_pref` and
        // `uq_col_pref` are `(user_id, space_id)` — one row per reader per board,
        // whatever they are looking at — and treating all three alike answers
        // `23505 duplicate key value violates unique constraint`.
        foreach ([
            'view_preferences' => false,
            'view_states' => true,
            'column_preferences' => false,
        ] as $table => $perView) {
            $rows = DB::table($table)->where('space_id', $board->id)->get();

            foreach ($rows as $row) {
                $taken = DB::table($table)
                    ->where('user_id', $row->user_id)
                    ->where('space_id', $spaceId)
                    ->when($perView, fn ($q) => $q->where('view', $row->view))
                    ->exists();

                if ($taken) {
                    DB::table($table)->where('id', $row->id)->delete();
                    continue;
                }

                $update = ['space_id' => $spaceId, 'tenant_id' => $tenantId];

                if ($table === 'column_preferences') {
                    $update['hidden'] = $this->remapLanes($row->hidden, $sectionMap);
                }

                DB::table($table)->where('id', $row->id)->update($update);
            }
        }
    }

    /**
     * Rewrite hidden board lanes that are section ids; drop the ones that are
     * not in the map, and leave every other lane key alone — a lane can also be
     * a person id, a window name or a field choice.
     *
     * @param array<int, int> $sectionMap
     */
    private function remapLanes(?string $hidden, array $sectionMap): ?string
    {
        if ($hidden === null || $hidden === '') {
            return $hidden;
        }

        $decoded = json_decode($hidden, true);

        if (!is_array($decoded)) {
            return $hidden;
        }

        // ⚠️ WHAT A LANE KEY MEANS IS DECIDED BY ITS GROUPING, NOT BY ITS SHAPE.
        // Under `assignee` a lane is a person id and under `field.<id>` it can
        // be anything; both look exactly like a section id. Rewriting every
        // numeric lane deleted the reader's hidden assignee columns, because no
        // person id is in a section map. Only the section grouping is touched.
        $lanes = $decoded[TaskGrouping::SECTION] ?? null;

        if (!is_array($lanes)) {
            return $hidden;
        }

        $decoded[TaskGrouping::SECTION] = array_values(array_filter(array_map(
            static function ($lane) use ($sectionMap) {
                // The unsectioned bucket is the empty string on either board.
                if (!is_numeric($lane)) {
                    return $lane;
                }

                return isset($sectionMap[(int) $lane])
                    ? (string) $sectionMap[(int) $lane]
                    : null;
            },
            $lanes
        ), static fn ($lane): bool => $lane !== null));

        return json_encode($decoded);
    }
}
