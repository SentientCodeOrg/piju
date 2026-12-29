<?php

namespace App\Services\Collab;

use App\Models\Comment;
use App\Models\Note;
use App\Models\Task;
use App\Services\EditorEngine;
use App\Services\NoteLinkIndex;
use App\Services\TaskAccessService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskNoteService;
use App\Services\TaskService;
use App\Services\TaskTree;
use App\Support\Tenancy\TenantContext;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * What the collaboration server asks of Laravel: load, store (compare-and-set), head.
 * Plan dev-docs/2026-10-05-collaborative-editing-build-plan.md §5.1–5.3, §5.5, §6.
 *
 * Every answer is `[status, body]`; a refusal's body is `['reason' => …]`. Node never
 * touches Postgres; the tenant context comes from the ROW, through the actor Node
 * names, exactly as {@see \App\Jobs\Middleware\ActsInTenants}.
 *
 * A "doc" is a note body (`note`) or a task description (`task`): the column is
 * `notes.body` or `tasks.description`, written only through the services.
 */
final class CollabDocs
{
    /** The `collab_docs` column naming each kind's row. */
    public const KINDS = ['note' => 'note_id', 'task' => 'task_id'];

    /** §5.8: a non-superadmin on `prose` joins a room stored this recently. */
    public const GRANT_WINDOW_SECONDS = 180;

    public function __construct(
        private readonly TaskNoteService $notes,
        private readonly TaskService $tasks,
        private readonly TaskAccessService $access
    ) {
    }

    /**
     * The column, its sha and the stored state. A state of another schema is
     * deleted here (§4.5: a schema bump breaks lineage with a new row id).
     *
     * @return array{0:int,1:array<string,mixed>}
     */
    public function load(int $actor, string $kind, int $id, int $schema): array
    {
        return $this->acting($actor, $kind, $id, function (Model $row) use ($kind, $id, $schema): array {
            if ($refused = $this->refusal($row)) {
                return $refused;
            }

            $column = self::column($row);
            $state = DB::selectOne(
                "SELECT id, schema, markdown_sha, encode(state, 'base64') AS state FROM collab_docs WHERE " . self::KINDS[$kind] . ' = ?',
                [$id]
            );

            if ($state !== null && (int) $state->schema !== $schema) {
                DB::table('collab_docs')->where('id', $state->id)->delete();
                $state = null;
            }

            return [200, [
                'id' => $state === null ? null : (int) $state->id,
                'markdown' => $column,
                'sha' => sha1($column),
                'state' => $state === null ? null : str_replace("\n", '', $state->state),
                'state_sha' => $state === null ? null : trim($state->markdown_sha),
            ]];
        });
    }

    /**
     * The 5 s poll: is the column still what Node last stored or folded?
     *
     * ⚠️ NO `touched_at` SHORTCUT: `timestamptz(0)` leaves a second write inside the same
     * second equal (S3 correction 3). The sha is the only comparison that cannot miss one.
     * `off` rides along so a switched-off room drains on its next poll (§6).
     *
     * `$rights`: Node asks before it lets an `rw` ticket into a room, because the ticket outlives the
     * role it was minted under (`collab.ticket_ttl`); `can_edit` is the answer as of now.
     *
     * @return array{0:int,1:array<string,mixed>}
     */
    public function head(int $actor, string $kind, int $id, ?string $knownSha, bool $rights = false): array
    {
        return $this->acting($actor, $kind, $id, function (Model $row) use ($knownSha, $actor, $rights): array {
            if ($row->trashed()) {
                return [410, ['reason' => 'gone']];
            }

            $column = self::column($row);
            $sha = sha1($column);
            $off = EditorEngine::collab() === 'off' ? ['off' => true] : [];

            return [200, ($sha === $knownSha ? ['unchanged' => true] : ['sha' => $sha, 'markdown' => $column]) + $off
                + ($rights ? ['can_edit' => $this->canEdit($row, $actor)] : [])];
        });
    }

    /**
     * §5.3 in order: gone (410) → seed (state only, no Markdown comparison) → moved (409,
     * with the column) → echo (state only) → write through the service, then state and sha
     * in the same transaction.
     *
     * The writer is the room's most recent typist who may still edit; a seed may be stored
     * for a viewer. `$forkColumn` (notes): a fold Node could not place keeps the column as a
     * copy before the room's text is written over it.
     *
     * ⚠️ NO WRITER SIGNS FOR A TYPIST WHO MAY NO LONGER EDIT (403, {@see storeLocked()}), and nothing is
     * stored past the limits a room opens under (413): the body cap every other writer keeps
     * (`NoteRequest` `max:100000`) and the state's own. Node closes the room on either.
     *
     * @param array<int,int> $actors The room's recent typists, newest first.
     * @param array<int,int> $typists Who typed since the room's last store, oldest first (D12).
     * @return array{0:int,1:array<string,mixed>}
     */
    public function store(array $actors, string $kind, int $id, int $schema, string $stateB64, ?string $markdown, string $baseSha, bool $seed, bool $first = false, bool $forkColumn = false, array $typists = []): array
    {
        if (strlen($stateB64) > intdiv((int) config('collab.max_state_bytes') + 2, 3) * 4
            || ($markdown !== null && mb_strlen($markdown) > (int) config('collab.max_bytes'))) {
            return [413, ['reason' => 'too_large']];
        }

        $seen = false;

        foreach ($actors as $actor) {
            [$status, , $writer] = $this->acting($actor, $kind, $id, fn (Model $row): array => [
                200, [], $row->trashed() || $seed || $this->canEdit($row, $actor),
            ]) + [2 => false];

            if ($status === 404) {
                continue;
            }

            $seen = true;

            if (!$writer) {
                continue;
            }

            return $this->acting($actor, $kind, $id, fn (): array => DB::transaction(
                fn (): array => $this->storeLocked($actor, $kind, $id, $schema, $stateB64, $markdown, $baseSha, $seed, $first, $forkColumn, $typists)
            ));
        }

        // 403: nobody in the room may write any more (Node closes it). 404: nobody can even see it.
        return [$seen ? 403 : 404, ['reason' => 'forbidden']];
    }

    /**
     * D-A: persist what a live room holds that the column does not yet (the last ≤10 s of
     * typing), before a path that reads the doc and then ENDS it (bin, convert, merge away) or
     * COPIES it (duplicate, template). Without it those words are in no row once the room
     * closes `gone`. `$end` (the doc may end: bin, conversion, merge, transfer): Node freezes the
     * editors before it answers, so nothing is typed after this read (P8); the room closes only
     * when the action calls {@see end()} for the docs it really ended. Without it the room stays as it is.
     *
     * Node answers the room's state and Laravel stores it HERE, in-process, through store();
     * then tells Node the answer, so the room's next store is not a pointless conflict.
     * ⚠️ NODE NEVER CALLS BACK: on a single-threaded dev server that call would queue behind
     * this request until the timeout.
     * ⚠️ NEVER INSIDE A TRANSACTION (skipped there): a rollback would undo a store Node has been
     * told about, and its next fold would then take the words out of the room. Callers flush at
     * their top, before their own transaction.
     * ⚠️ BEST EFFORT: Node down or slow (2 s) is logged, and the action carries on.
     *
     * Only docs that ever had a room (a `collab_docs` row) are asked about; a model handed in is
     * re-read after.
     *
     * @param Task|Note|Builder<Task>|Builder<Note> $docs
     * @return list<int> The docs asked about.
     */
    public function flush(Model|Builder $docs, bool $end = false): array
    {
        if (DB::transactionLevel() > 0 || (string) config('collab.internal_secret') === '') {
            return [];
        }

        $model = $docs instanceof Model ? $docs : $docs->getModel();
        $kind = $model instanceof Task ? 'task' : 'note';
        $query = $docs instanceof Model ? $docs->newQueryWithoutScopes()->whereKey($docs->getKey()) : $docs;
        $ids = $query->whereIn($model->getQualifiedKeyName(), DB::table('collab_docs')->select(self::KINDS[$kind]))->pluck($model->getQualifiedKeyName());

        foreach ($ids as $id) {
            // Node down or hung: every other doc would wait its own 2 s inside this request (a space bin).
            if (!$this->flushOne($kind, (int) $id, $end)) {
                break;
            }
        }

        // Re-read whoever stored: the room's own store (its last client gone) can land while we ask.
        if ($docs instanceof Model && $ids->isNotEmpty()) {
            $docs->refresh();
        }

        return $ids->map(fn ($id): int => (int) $id)->all();
    }

    /**
     * P8 review S1: close the rooms of the docs an action ENDED (`$ids`, binned or moved away), once its
     * transaction commits — never the ones it kept (a promoted sub-task) nor any when it was refused or
     * rolled back: a room frozen by the ending flush then thaws on its own (`THAW_WAIT`, 10 s).
     * Call it inside the action's transaction, before a row it reads (`collab_docs`) is dropped.
     * ⚠️ BEST EFFORT, AND THE FIRST FAILURE STOPS IT: Node down, every room closes on its own (410).
     *
     * @param list<int> $ids
     */
    public function end(string $kind, array $ids): void
    {
        if ($ids === [] || (string) config('collab.internal_secret') === '') {
            return;
        }

        $live = DB::table('collab_docs')->whereIn(self::KINDS[$kind], $ids)->pluck(self::KINDS[$kind]);

        DB::afterCommit(function () use ($kind, $live): void {
            foreach ($live as $id) {
                try {
                    $this->node($kind, (int) $id, ['close' => true]);
                } catch (\Throwable $e) {
                    Log::warning('collab close: Node did not answer', ['doc' => "{$kind}.{$id}", 'error' => $e->getMessage()]);

                    return;
                }
            }
        });
    }

    /** {@see flush()} a task and every sub-task under it: what binning it takes along. */
    public function flushTree(Task $task, bool $end = false): void
    {
        $this->flush($task, $end);
        $this->flush(Task::whereIn('id', app(TaskTree::class)->descendantIds((int) $task->id)), $end);
    }

    /** One room: ask, store, report. False when Node did not answer. */
    private function flushOne(string $kind, int $id, bool $end = false): bool
    {
        $node = fn (array $body): array => $this->node($kind, $id, ($end ? ['end' => true] : []) + $body);

        try {
            // A 409 is the room's own store landing first, or an outside write it has not folded
            // yet: ask again, for the room's new base.
            for ($try = 0; $try < 3; $try++) {
                $room = $node([]);

                if (!isset($room['state'])) {
                    return true; // no room here, or nothing it has not stored
                }

                // The request's own person stays the actor of its broadcast; the store would name the typist.
                if (Auth::id() !== null) {
                    app(TaskLiveBroadcaster::class)->actor((int) Auth::id());
                }

                [$status, $answer] = $this->store(
                    array_map('intval', $room['actors']), $kind, $id, (int) $room['schema'], (string) $room['state'], (string) $room['markdown'],
                    (string) $room['base_sha'], false, (bool) $room['first'], (bool) $room['fork_column'], array_map('intval', $room['typists'])
                );

                if ($status === 200) {
                    // P8 review S2: the room's text was one change of this request among others (a fork's comment, a
                    // title): bound peers re-ask for them, so the request's message is not `live_doc`.
                    app(TaskLiveBroadcaster::class)->ordinary();
                    $node(['epoch' => $room['epoch'], 'typists' => $room['typists'], 'markdown' => $room['markdown'], 'stored' => $answer]);

                    return true;
                }

                if ($status !== 409) {
                    break;
                }

                usleep(100_000);
            }

            Log::warning('collab flush: not stored', ['doc' => "{$kind}.{$id}", 'status' => $status]);
        } catch (\Throwable $e) {
            Log::warning('collab flush: Node did not answer', ['doc' => "{$kind}.{$id}", 'error' => $e->getMessage()]);

            return false;
        }

        return true;
    }

    /** `POST /collab/flush` on the local Node. */
    private function node(string $kind, int $id, array $body): array
    {
        return (array) Http::timeout(2)->connectTimeout(1)->withHeaders(['X-Collab-Secret' => (string) config('collab.internal_secret')])
            ->post('http://127.0.0.1:' . (int) config('collab.port') . '/collab/flush', ['doc' => $kind, 'id' => $id] + $body)->throw()->json();
    }

    /**
     * §5.8's per-document half of the grant rule: a room stored in the last three minutes.
     * Runs in the caller's tenant context, which has already followed the row.
     */
    public static function storedRecently(string $kind, int $id): bool
    {
        return DB::table('collab_docs')->where(self::KINDS[$kind], $id)
            ->where('updated_at', '>=', now()->subSeconds(self::GRANT_WINDOW_SECONDS))->exists();
    }

    /** @return array{0:int,1:array<string,mixed>} */
    private function storeLocked(int $actor, string $kind, int $id, int $schema, string $stateB64, ?string $markdown, string $baseSha, bool $seed, bool $first, bool $forkColumn, array $typists = []): array
    {
        app(TaskLiveBroadcaster::class)->actor($actor);
        $row = ($kind === 'note' ? Note::withTrashed() : Task::withTrashed())->whereKey($id)->lockForUpdate()->first();

        if ($row === null || $row->trashed()) {
            return [410, ['reason' => 'gone']];
        }

        $column = self::column($row);

        if (!hash_equals(sha1($column), $baseSha)) {
            return [409, ['markdown' => $column, 'sha' => sha1($column)]];
        }

        // ⚠️ A SEED COMPARES NO MARKDOWN: B's spelling of a seeded doc may differ from the
        // column (D3 ties), and comparing it would refuse that room forever (§5.3 step 2).
        $echo = $seed || $markdown === null || $markdown === $column;

        if (!$echo) {
            // ⚠️ THE STATE IS EVERY TYPIST'S WORDS MERGED, and it cannot be taken apart. One who lost the right to
            // edit since they typed (their ticket outlives their role, `collab.ticket_ttl`) would have them, their
            // history entry and their `@mentions` signed by `$actor`. Refused whole: Node closes the room unstored,
            // and each editor still there keeps their own text as a copy, under their own name.
            foreach ($typists as $typist) {
                if (!$this->canEdit($row, $typist)) {
                    return [403, ['reason' => 'forbidden']];
                }
            }

            if ($kind === 'note') {
                if ($forkColumn) {
                    $this->notes->forkCopy($row, $column, (int) ($row->updated_by ?? $actor), $actor, 'fork-column-' . sha1($id . "\0" . $baseSha));
                }

                $row = $this->notes->update($row, ['body' => $markdown], $actor, live: true, first: $first);
            } else {
                // D13: a fold that could not place the outside edit keeps its text as a comment, by
                // its writer. Written straight to `comments`, not through TaskCommentService, so the
                // `@mentions` inside it notify nobody a second time. The token makes a retry find it.
                if ($forkColumn && trim($column) !== '') {
                    $token = 'fold-' . sha1($id . "\0" . $baseSha);

                    if (!Comment::withTrashed()->withoutGlobalScope(Comment::PERSONAL_SCOPE)->where('client_token', $token)->exists()) {
                        Comment::create([
                            'task_id' => $id, 'user_id' => $row->updated_by, 'client_token' => $token, 'created_at' => now(),
                            'body' => __('app.collab_description_kept') . "\n\n" . $column,
                        ]);
                        // A new comment, which a box bound to this room must re-ask for: no `live_doc` this time.
                        app(TaskLiveBroadcaster::class)->ordinary();
                    }
                }

                // D12: each person who typed since the last store gets their own entry.
                $row = $this->tasks->update($row, ['description' => $markdown], $actor, live: true, typists: $typists);
                (new NoteLinkIndex())->forTask($row);
            }

            $column = self::column($row);
        }

        // ⚠️ THE ROW'S STAMP AS STORED, re-read: timestamptz(0) rounds what PHP's Carbon carried, and a
        // desktop compares it with later pulls (`writeFreshNote`), so it must be the database's own.
        $updatedAt = $echo ? null : $row->newQueryWithoutScopes()->whereKey($id)->value('updated_at');
        $sha = sha1($column);
        $col = self::KINDS[$kind];
        // ⚠️ A SEED ONLY INSERTS: a state already there is another lineage, and replacing it would
        // have connected clients merge two Y histories (the S3 duplicate). 409, and Node refuses the room.
        $conflict = $seed ? 'DO NOTHING' : 'DO UPDATE SET state = excluded.state, markdown_sha = excluded.markdown_sha, schema = excluded.schema, updated_at = excluded.updated_at';
        $stored = DB::selectOne(
            "INSERT INTO collab_docs ({$col}, state, markdown_sha, schema, updated_at) VALUES (?, decode(?, 'base64'), ?, ?, ?)
             ON CONFLICT (tenant_id, {$col}) WHERE {$col} IS NOT NULL
             {$conflict}
             RETURNING id",
            // ⚠️ PHP's clock, as storedRecently() reads it: never mix it with the database's.
            [$id, $stateB64, $sha, $schema, now()]
        );

        if ($stored === null) {
            return [409, ['reason' => 'exists']];
        }

        return [200, ['id' => (int) $stored->id, 'sha' => $sha, 'markdown' => $column, 'echo' => $echo, 'updated_at' => $updatedAt === null ? null : Carbon::parse($updatedAt)->toIso8601String()]];
    }

    /** A doc no room may open: binned, or over the size cap. */
    private function refusal(Model $row): ?array
    {
        if ($row->trashed()) {
            return [410, ['reason' => 'gone']];
        }

        if (EditorEngine::collab() === 'off') {
            return [423, ['reason' => 'off']];
        }

        return mb_strlen(self::column($row)) > (int) config('collab.max_bytes') ? [413, ['reason' => 'too_large']] : null;
    }

    private function canEdit(Model $row, int $actor): bool
    {
        return $row instanceof Task
            ? $this->access->canEditTask($row, $actor)
            : $this->access->canEdit((int) $row->space_id, $actor);
    }

    private static function column(Model $row): string
    {
        return (string) ($row instanceof Task ? $row->description : $row->body);
    }

    /**
     * Run `$work` as `$actor`, in the workspace the ROW belongs to. A row the actor cannot
     * see — in another tenant, another space, or none — is a 404, never a different answer.
     *
     * @param Closure(Model):array $work
     * @return array<mixed>
     */
    private function acting(int $actor, string $kind, int $id, Closure $work): array
    {
        $snapshot = TenantContext::snapshot();

        try {
            TenantContext::apply(TenantContext::membershipsFor($actor), null, $actor);
            $this->access->flush();

            $row = ($kind === 'note' ? Note::withTrashed() : Task::withTrashed())->visibleTo($actor)->find($id);

            if ($row === null) {
                return [404, ['reason' => 'forbidden']];
            }

            TenantContext::actIn((int) $row->tenant_id);

            return $work($row);
        } finally {
            TenantContext::restore($snapshot);
            $this->access->flush();
        }
    }
}
