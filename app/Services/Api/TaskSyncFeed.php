<?php

namespace App\Services\Api;

use Carbon\CarbonImmutable;
use App\Contracts\HostClock;
use App\Services\CalendarChip;
use App\Models\Comment;
use App\Models\FieldDefinition;
use App\Models\CommentReaction;
use App\Models\Label;
use App\Models\Note;
use App\Models\Section;
use App\Models\Space;
use App\Services\SpaceGlyph;
use App\Models\SpaceLink;
use App\Models\Task;
use App\Models\TimeEntry;
use App\Services\FocusTimerPreferences;
use App\Services\HomeCardPreference;
use App\Services\HomeScreen;
use App\Services\NoteTemplateService;
use App\Services\NotePublication;
use App\Services\TaskAccessService;
use App\Services\TaskActivityFeed;
use App\Services\TaskActivityReads;
use App\Services\TaskComposeDefaults;
use App\Services\TaskDayCloseService;
use App\Services\TaskRecurrenceService;
use App\Services\TaskNotificationPreferences;
use App\Services\TaskReminders;
use App\Services\TaskSettings;
use App\Services\TaskWeekCloseService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The read half of the offline sync API: what changed since the client's
 * cursor, for one reader acting in one workspace.
 *
 * ⚠️ SCOPED TO THE ACTIVE TENANT EXPLICITLY, IN EVERY QUERY THIS CLASS RUNS.
 * Row-level security does NOT do this alone: the Postgres SELECT policy is
 * `tenant_id = ANY (app.tenant_ids)`, which {@see \App\Support\Tenancy\TenantContext}
 * sets to the UNION of every workspace the reader belongs to, not the one
 * they are acting in right now. `TaskAccessService::visibleSpaceIds()` reads
 * through that same policy, so left alone it hands back spaces across every
 * tenant the reader is a member of. A feed that trusted RLS for tenant
 * isolation would merge a two-workspace member's boards under one cursor,
 * and the client would merge them right back into one local store. This is
 * why {@see since()} intersects `visibleSpaceIds()` with this tenant's own
 * spaces before doing anything else, and why every query below carries its
 * own `where('tenant_id', $tenantId)` rather than leaning on the connection.
 *
 * ⚠️ `labels` AND `space_links` ARE SENT WHOLE, EVERY TIME — NOT PAGINATED,
 * AND THAT IS A CORRECTNESS DECISION. Neither table carries `updated_at` or
 * `deleted_at`: `labels` is created, renamed in place and deleted with
 * nothing recording when, and `space_links` — the row that says which board
 * a card sits on, in which section, at which rank — has no timestamp at all,
 * because a re-rank rewrites `rank` and touches nothing else. A table that
 * cannot say "this row changed" also cannot say "this row is gone", so an
 * incremental read over either would silently miss both an edit and a
 * delete. Sending the whole set makes a delete self-evident — absence from
 * the set IS the tombstone — but that trick only works if the set really is
 * complete. Capping either of them at {@see PAGE} would break the trick
 * immediately: a label past the cut-off would look deleted to the reader
 * exactly like one that really was, and there is no mark to advance past the
 * cut-off next time, so it would look deleted for ever. `{@see PAGE}` and
 * the incremental machinery below apply to spaces, sections and tasks only.
 * The cost of never paginating them is bounded by how many spaces the reader
 * can see, not by the tenant's whole history, which is what keeps it a
 * reasonable trade.
 *
 * ⚠️ THE MARK IS `(updated_at, ids[])`, NOT `(updated_at, id)`. `updated_at`
 * is `timestampTz` with precision 0 — whole seconds — so two rows can, and
 * routinely do, share a timestamp: bulk imports on insert, and — the case
 * that matters here — an edit or a soft delete landing on an EXISTING,
 * OLDER row in the same second as the row the previous mark already parked
 * on. An `(updated_at, id)` TUPLE comparison handles the insert case (a
 * fresh row's id is always higher than anything already synced) but not
 * this one: mark `(T, 50)`, task 10 edited at `T`, `(T, 10) > (T, 50)` is
 * false, so the edit is skipped and — because nothing ever moves the mark
 * past it — unrecoverable. The id tiebreak only works when id order tracks
 * write recency, which an edit or a soft delete of an existing row breaks.
 * Carrying the SET of ids already delivered at the mark's own timestamp,
 * and testing `updated_at > :ts OR (updated_at = :ts AND id NOT IN :ids)`,
 * does not depend on id order at all — a row is excluded because it was
 * already sent, not because of where its id happens to fall. See
 * {@see page()} and {@see nextMark()}.
 *
 * ⚠️ THE RESIDUAL: THE IDS LIST IS BOUNDED BY ONE SECOND'S WRITES, NOT BY
 * HISTORY, BUT IT IS NOT FREE. It holds only ids sharing the mark's own
 * newest timestamp, so it cannot grow across syncs — but a single second
 * that fills an entire page leaves it as large as {@see PAGE}, and the
 * controller caps an incoming cursor at 4096 characters. A genuinely
 * monotonic change sequence (a dedicated counter column, not a wall-clock
 * timestamp) would remove the need for an ids list altogether — that is the
 * right fix if this ever has to serve as a real feed rather than a
 * capture-and-triage one.
 *
 * ⚠️ THE NEW MARK IS THE LAST ROW ACTUALLY SENT, NEVER THE TABLE'S TRUE
 * MAXIMUM. A resource that filled its page has more rows waiting past what
 * this answer carried; recording the maximum as though everything had been
 * seen would make the walk skip straight past them on the next call. See
 * {@see page()} and {@see nextMark()}.
 *
 * @package App\Services\Api
 */
final class TaskSyncFeed
{
    /**
     * Rows per resource in one answer, before `more` is set.
     *
     * ⚠️ Governs spaces, sections and tasks only — see the class docblock for
     * why `labels` and `space_links` are never capped.
     */
    public const PAGE = 500;

    /**
     * Time entries per answer — smaller than {@see PAGE} because a first full
     * pull carries every resource's first page at once, and 500 entries on top
     * of 500 tasks broke the 200 kB budget (D20 of the mobile web-parity plan).
     * The walk converges the same way at any size: `more` sends the client
     * round again from the mark of the last entry actually sent.
     */
    public const TIME_ENTRY_PAGE = 100;

    /**
     * Activity rows per answer, and the days a device keeps (D2 of
     * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md).
     */
    public const ACTIVITY_PAGE = 100;
    public const ACTIVITY_DAYS = 30;

    /**
     * Seconds the activity walk stays behind the database's `now()`.
     * `activity.created_at` is PHP's `now()` ({@see \App\Services\TaskEventRecorder}),
     * stamped before its transaction commits, so a younger row may still be
     * uncommitted — and a mark issued past it would never walk it. Rows arrive
     * this much late and are never re-sent: `nextMark()`'s parking, by time.
     */
    public const ACTIVITY_OVERLAP = 5;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * Everything that changed for this reader, in this workspace, since
     * `$cursor` — or the reader's whole visible state when `$cursor` is null.
     *
     * @param SyncCursor|null $cursor  the client's last cursor, already
     *                                 decoded and already confirmed to be for
     *                                 this tenant — see {@see SyncCursor::decode()}
     * @param int              $actorId the authenticated caller
     * @param int              $tenantId the workspace this request acts in
     * @return array<string, mixed> the response body — see the controller
     */
    public function since(?SyncCursor $cursor, int $actorId, int $tenantId, ?array $retention = null, bool $habitNotes = false, bool $myRemindersAsked = false, bool $noteFiles = false, ?string $noteTemplatesSig = null): array
    {
        // Every pull, not only the first: a device that paired before this landed has a
        // cursor already and still holds no personal space. Two indexed lookups.
        $this->ensurePersonalSpace($actorId, $tenantId);

        // Rule 1 of the class docblock: intersected with this tenant's own
        // spaces before anything else runs, because visibleSpaceIds() alone
        // spans every tenant the actor belongs to.
        $visible = $this->access->visibleSpaceIdsIn($actorId, $tenantId);

        $knownSpaceIds = $cursor?->spaceIds ?? [];

        // ⚠️ NEWLY-VISIBLE SPACES ARE FULL, KNOWN ONES ARE INCREMENTAL. A
        // mark computed before the reader could see a space would hide every
        // row already in it — the mark only means something for a space the
        // cursor already walked.
        $fresh = array_values(array_diff($visible, $knownSpaceIds));
        $known = array_values(array_intersect($visible, $knownSpaceIds));

        $spaceMark = $cursor?->markFor('space');
        $sectionMark = $cursor?->markFor('section');
        $taskMark = $cursor?->markFor('task');
        $noteMark = $cursor?->markFor('note');
        $commentMark = $cursor?->markFor('comment');
        $timeMark = $cursor?->markFor('time_entry');

        [$spaceRows, $spacesMore] = $this->page(
            Space::query()->where('tenant_id', $tenantId)->withTrashed(),
            'spaces',
            $this->byColumn('id'),
            $fresh,
            $known,
            $spaceMark
        );

        [$sectionRows, $sectionsMore] = $this->page(
            Section::query()->where('tenant_id', $tenantId)->withTrashed(),
            'sections',
            $this->byColumn('space_id'),
            $fresh,
            $known,
            $sectionMark
        );

        $taskQuery = Task::query()->where('tenant_id', $tenantId)->withTrashed();
        $this->retainTasks($taskQuery, $retention);

        [$taskRows, $tasksMore] = $this->page(
            $taskQuery,
            'tasks',
            $this->byHomeOrLink(),
            $fresh,
            $known,
            $taskMark
        );

        // ⚠️ NOTES WALK INCREMENTALLY, WHICH `labels` AND `links` CANNOT. The
        // table was built the same shape as `tasks` — `updated_at`,
        // `deleted_at`, a rank, a globally unique `client_token` — so every
        // mechanism this feed already runs applies to it unchanged: the
        // (updated_at, ids[]) mark, a tombstone bucket, and paging at PAGE. A
        // note is prose and can be long, which is the other half of why it must
        // not be sent whole on every pull the way a label is.
        [$noteRows, $notesMore] = $this->page(
            Note::query()->where('tenant_id', $tenantId)->withTrashed(),
            'notes',
            $this->byColumn('space_id'),
            $fresh,
            $known,
            $noteMark,
            self::PAGE,
            // ⚠️ `touched_at`, NOT `updated_at` — a pin does not touch the
            // latter on purpose (`TaskNoteService::pin()`'s own comment), so
            // it is not a column this walk can mark by. See
            // `2026_09_24_120000_a_note_says_when_it_changed.php`.
            'touched_at'
        );

        // ⚠️ COMMENTS WALK INCREMENTALLY, AND THE COLUMN THAT LETS THEM DID NOT
        // EXIST UNTIL THE MIGRATION THAT ADDED IT. A thread is the one thing on
        // a task that grows without bound — a busy card outweighs every note in
        // the workspace — so sending it whole the way `attachments` are sent was
        // never available, and the table recorded four different acts
        // (`created_at`, `edited_at`, `pinned_at`, `deleted_at`) and no single
        // "changed" instant to order by. `comments.updated_at` is now written by
        // a trigger, so this is the same walk `tasks` and `notes` already do.
        //
        // ⚠️ SCOPED THROUGH THE TASK, WHICH IS THE ONLY ACCESS RULE A COMMENT
        // HAS. {@see \App\Models\Comment} says it: readable exactly when its
        // task is, no rule of its own. So the scope is `byHomeOrLink()` one
        // join further out — a comment on a task the reader reaches through a
        // LINKED board must arrive, or the thread is empty on the only board
        // they can see.
        [$commentRows, $commentsMore] = $this->page(
            // ⚠️ `reactions` EAGER-LOADED WITH THE PAGE, NOT PER ROW. `commentRow()`
            // reads `$comment->reactions` below; without this, a page of PAGE
            // comments would be PAGE + 1 queries every pull.
            // ⚠️ forReader(): the actor's OWN personal notes ride the walk, nobody
            // else's — Comment hides every personal row until asked.
            Comment::query()->forReader($actorId)->where('tenant_id', $tenantId)->withTrashed()->with('reactions'),
            'comments',
            $this->byCommentTask($tenantId, $retention),
            $fresh,
            $known,
            $commentMark
        );

        // ⚠️ TIME ENTRIES WALK LIKE COMMENTS (D20 of the mobile web-parity
        // plan), AND FOR THE SAME REASON: they grow with a task's history, and
        // sent whole they were 157 kB on every pull for 1,200 entries. A
        // trigger stamps `updated_at` on every write, including the raw moves
        // a merge and a transfer make, and a withdrawal is a soft delete — so
        // the mark, the tombstone bucket and the task scope are comments' own.
        // A cursor minted before this has no mark for it, so its first pull
        // sends every entry, like any resource new to a cursor.
        //
        // ⚠️ A BUILD THAT IGNORES `time_entries`, `recurrence` OR
        // `approval_status` STILL ADVANCES ITS CURSOR PAST THE ROWS THAT CARRIED
        // THEM, and will never be sent them again. So the client schema version
        // that starts storing any of the three must `delete from cursors` — the
        // next pull is then a full one, V19's own move
        // (`packages/core/store/schema.ts`) — and the client's apply must drop a
        // task's entries when that task is tombstoned: a task that departs (a
        // transfer) or is deleted names only itself, never its entries.
        [$timeRows, $timeMore] = $this->page(
            TimeEntry::query()->where('tenant_id', $tenantId)->withTrashed(),
            'time_entries',
            $this->byCommentTask($tenantId, $retention, 'time_entries'),
            $fresh,
            $known,
            $timeMark,
            self::TIME_ENTRY_PAGE
        );

        // Labels and space_links: whole, every time — see the class docblock.
        // An actor with no visible spaces at all gets none of either, rather
        // than every org-wide label leaking through the `space_id IS NULL`
        // branch below with nothing for it to attach to.
        $labels = empty($visible)
            ? new Collection()
            : Label::query()
                ->where('tenant_id', $tenantId)
                ->usableOn($visible)
                ->get();

        $retainedTaskIds = $this->retainedTaskIds($tenantId, $visible, $retention);

        $links = SpaceLink::query()
            ->where('tenant_id', $tenantId)
            ->whereIn('space_id', $visible)
            ->whereIn('task_id', $retainedTaskIds)
            ->get();

        // ⚠️ THIS READER'S OWN PINNED BOARDS — WHOLE, EVERY TIME, AND THEIRS
        // ALONE. `space_pins` is one person's shortcuts, ranked, capped at
        // `TaskSpacePins::LIMIT`; it carries a `user_id` and no `tenant_id` at
        // all, so nothing about it is filtered by row-level security and the
        // scope has to be written here. Both halves matter: `user_id` because a
        // pin is not a fact about the board, and `space_id IN visible` because
        // a person may have pinned a board in another workspace and this feed
        // answers one.
        //
        // ⚠️ AND NO TIMESTAMP EITHER, so it is a whole set like the two below:
        // a pin is made and unmade, and the row simply goes.
        $pins = empty($visible)
            ? new Collection()
            : DB::table('space_pins')
                ->where('user_id', $actorId)
                ->whereIn('space_id', $visible)
                ->orderBy('rank')
                ->get(['space_id', 'rank']);

        // ⚠️ WHICH BOARD IS THIS READER'S OWN — A WHOLE-SET FIELD, IN EVERY
        // ANSWER, AND NOT A COLUMN OF A SPACE ROW. The personal half of
        // {@see \App\Services\MyTaskQuery::tasks()} is "top-level, listed, on
        // your OWN board", and nothing else in this payload says which board
        // that is: a personal space is an ordinary private space except for
        // `spaces.personal_user_id` ({@see \App\Models\Space::isPersonal()}).
        //
        // ⚠️ IT CANNOT RIDE A SPACE ROW, AND THAT IS NOT A PREFERENCE. `spaces`
        // walks incrementally: a board the cursor already knows is re-sent only
        // when its own `updated_at` passes the mark. DEPLOYING A FEATURE MOVES
        // NO `updated_at` and {@see SyncCursor::VERSION} is unchanged, so every
        // device that has already synced pulls `spaces: []` — for ever. A
        // marker on the row would have reached every new install and no
        // existing one, and the phone's My tasks would have shown an empty
        // personal list behind an apology with no way back short of signing
        // out. Sent whole it arrives on the next pull, like `pins`.
        //
        // ⚠️ AND THE FACT IS THE READER'S, NOT THE BOARD'S — the other half of
        // the same argument. It changes when the caller changes, and a space
        // row is per tenant; `personal_user_id` is unique per (tenant, user),
        // so the answer is one id or none.
        //
        // ⚠️ THE READER'S OWN ID, NEVER `personal_user_id`. The column names a
        // PERSON and the only person it could ever name to a legitimate reader
        // is that reader; a colleague's personal board is unreachable by the
        // ordinary visibility scope TODAY, which is exactly the answer
        // {@see \App\Models\Space::isPersonalMineTo()}'s docblock says "stops
        // being safe the day that scope changes". Intersected with `$visible`
        // for the same reason every other set here is.
        $personalSpaceId = empty($visible)
            ? null
            : Space::query()
                ->where('tenant_id', $tenantId)
                ->where('personal_user_id', $actorId)
                ->whereIn('id', $visible)
                ->value('id');

        // ⚠️ WHOLE SET, EVERY TIME, LIKE `pins` ABOVE — AND FOR THE SAME
        // REASON `personal_space_id` IS. A role changes (a member promoted,
        // demoted or removed) without touching the space row at all, so
        // walking `spaces` by its own `updated_at` would never carry it: a
        // grant made after somebody's last sync would sit invisible on their
        // phone for ever. D5 of the reactions-and-menu plan.
        //
        // ⚠️ `rolesIn()`, NOT `roleIn()` IN A LOOP — one batched pair of
        // queries for every visible space in this pull rather than one pair
        // per space. See its own docblock.
        $spaceRoles = $this->access->rolesIn($visible, $actorId);

        // ⚠️ WHICH TASK WEARS WHICH LABEL — WHOLE, EVERY TIME, LIKE THE TWO
        // ABOVE. `label_task` has no `updated_at` and no `deleted_at`: a label
        // is put on a task and taken off it, and the row simply goes. So
        // absence from this set IS the removal, exactly as it is for `labels`
        // and `space_links`, and the same argument for never capping it
        // applies — half a set is a mass un-labelling.
        //
        // ⚠️ SCOPED BY THE TASK, NOT BY THE LABEL. A workspace-wide label has
        // `space_id IS NULL` and may sit on a task in a space this reader
        // cannot see; scoping on the label would then send that task's id to
        // somebody who is not allowed to know it exists. Joining through
        // `space_links` reuses the visibility the `links` set above already
        // expresses, and nothing else can get in.
        // ⚠️ A SEMI-JOIN, NOT A JOIN AND A `DISTINCT`. The predicate is the
        // same — a link is sent when its task sits on a board this reader can
        // see — but joining produced one row per (link, board the task is on)
        // and then hash-aggregated the duplicates away, so a task carried on
        // its home board and linked into two others multiplied every one of its
        // label rows by three before Postgres threw two of them back. `uq_label`
        // already makes `(task_id, label_id)` unique, so with the join gone
        // there is nothing left for `DISTINCT` to remove.
        $labelLinks = empty($visible)
            ? new Collection()
            : DB::table('label_task')
                ->where('label_task.tenant_id', $tenantId)
                ->whereIn(
                    'label_task.task_id',
                    $retainedTaskIds
                )
                ->get(['label_task.task_id', 'label_task.label_id']);

        // ⚠️ SAVED VIEWS — WHOLE, EVERY TIME, `note_folders`' RULE (mobile
        // web-parity D11, read-only). A deleted view hard-deletes, so absence is
        // the tombstone. Exactly what `TaskSavedViewService::forSpace()`/
        // `forMine()` let this reader apply: their own rows and the shared
        // (`user_id` null) ones, on boards they can see. `scope` set is a My
        // tasks view (on the personal board); null is the board's own.
        //
        // ⚠️ A MY TASKS VIEW ONLY FROM THE BOARD `forMine()` READS: the personal
        // board of the reader's personal workspace (`TaskSpaceService::
        // findPersonal()`'s rule — any workspace when there is none). A view
        // left on another workspace's personal board is not on the web's
        // picker, so it is not on the phone's either.
        $personalTenant = (int) (DB::table('tenants')->where('personal_for_user_id', $actorId)->value('id') ?? 0);
        $mineBoard = $personalTenant === 0 || $personalTenant === $tenantId ? $personalSpaceId : null;
        $savedViews = empty($visible)
            ? new Collection()
            : DB::table('saved_views')
                ->where('tenant_id', $tenantId)
                ->whereIn('space_id', $visible)
                ->where(static fn ($own) => $own->where('user_id', $actorId)->orWhereNull('user_id'))
                ->where(static fn ($kind) => $kind->whereNull('scope')
                    ->orWhere(static fn ($mine) => $mine->whereNotNull('scope')->where('space_id', $mineBoard ?? 0)))
                ->orderBy('name')->orderBy('id')
                ->get(['id', 'space_id', 'user_id', 'name', 'view', 'scope', 'state', 'is_default', 'mode']);

        $dependencies = empty($visible)
            ? new Collection()
            : DB::table('dependencies')
                ->leftJoin('tasks', 'tasks.id', '=', 'dependencies.blocker_task_id')
                ->where('dependencies.tenant_id', $tenantId)
                ->whereIn('dependencies.blocked_task_id', $retainedTaskIds)
                ->get([
                    'dependencies.blocker_task_id',
                    'dependencies.blocked_task_id',
                    DB::raw('(tasks.id is not null and tasks.completed_at is null and tasks.deleted_at is null) as blocker_open'),
                ]);

        // ⚠️ FOLLOWERS — WHOLE, EVERY TIME, `label_task`'S RULE. A follow is
        // a row that hard-deletes on unfollow and moves no `tasks.updated_at`,
        // so riding the task walk would reach a device once and never again.
        // Retained tasks only; in insertion order, which is the order the web's
        // `peopleOn()` reads them in.
        $followers = empty($visible)
            ? new Collection()
            : DB::table('followers')
                ->where('tenant_id', $tenantId)
                ->whereIn('task_id', $retainedTaskIds)
                ->orderBy('id')
                ->get(['task_id', 'user_id']);

        // ⚠️ CUSTOM FIELDS — WHOLE, EVERY TIME, `label_task`'S RULE. Both
        // tables hard-delete (a cleared answer is a deleted row, a removed
        // field takes its answers with it), and an answer moves no
        // `tasks.updated_at`, so riding the task walk would reach a device
        // once and never again. The answers are the board's, not the reader's,
        // so this is tenant data sent per workspace like `labels`. Definitions
        // are the visible boards'; answers are on retained tasks AND to one of
        // those definitions. Blank answers are not rows the web draws
        // ({@see \App\Services\TaskFieldService::valuesFor()}).
        //
        // ⚠️ PLUS WHAT THE WEB'S MY TASKS FOLDS, AND NOTHING MORE.
        // {@see \App\Services\TaskFieldService::valuesAcrossSpaces()} folds any
        // board's answer to a TEMPLATED field onto the reader's own board's
        // field with the same key — the tasks are the scoped set, not the
        // boards — so a task the reader holds shows the "Status" of a board
        // it is on that the reader cannot see. Those answers ship, with only
        // what the fold reads (id, type, template_key, options): `space_id` 0,
        // `name` and `rank` '' — the columns left out of the select below.
        // No board has id 0, so no column, no join and no local write lands on
        // one. A hidden board's own un-templated fields
        // are never folded on the web and never ship.
        $fieldDefinitions = empty($visible)
            ? new Collection()
            : FieldDefinition::query()
                ->where('tenant_id', $tenantId)
                ->whereIn('space_id', $visible)
                ->orderBy('space_id')->orderBy('rank')->orderBy('id')
                ->get(['id', 'space_id', 'name', 'type', 'template_key', 'options', 'rank']);

        $hiddenDefinitions = empty($visible)
            ? new Collection()
            : FieldDefinition::query()
                ->where('tenant_id', $tenantId)
                ->whereNotIn('space_id', $visible)
                ->whereNotNull('template_key')
                ->whereExists(fn ($answer) => $answer->from('field_values')
                    ->whereColumn('field_values.field_id', 'field_definitions.id')
                    ->where('field_values.tenant_id', $tenantId)
                    ->whereIn('field_values.task_id', $retainedTaskIds)
                    ->whereNotNull('field_values.value')
                    ->where('field_values.value', '<>', ''))
                ->orderBy('id')
                ->get(['id', 'type', 'template_key', 'options']);

        $fieldDefinitions = $fieldDefinitions->concat($hiddenDefinitions);

        $fieldValues = $fieldDefinitions->isEmpty()
            ? new Collection()
            : DB::table('field_values')
                ->where('tenant_id', $tenantId)
                ->whereIn('task_id', $retainedTaskIds)
                ->whereIn('field_id', $fieldDefinitions->modelKeys())
                ->whereNotNull('value')
                ->where('value', '<>', '')
                ->orderBy('task_id')->orderBy('field_id')
                ->get(['task_id', 'field_id', 'value']);

        // ⚠️ TIME BLOCKS ARE PER-PERSON, NOT PER-TENANT. Scoped by actorId, but
        // store tables are keyed by tenant_id: sending blocks in every tenant's
        // answer would duplicate them per membership and risk multi-workspace
        // collision. Rule: blocks ride the reader's default workspace answer only;
        // every other tenant's answer omits the `blocks` key entirely.
        $memberships = TenantContext::current()['ids'];
        if (empty($memberships)) {
            $memberships = TenantContext::membershipsFor($actorId);
        }
        $isDefaultWorkspace = ($tenantId === DefaultWorkspace::effectiveFor($actorId, $memberships));

        $timeBlocks = null;
        if ($isDefaultWorkspace) {
            $blocksQuery = DB::table('time_blocks')
                ->where('user_id', $actorId);

            $calendarFrom = $retention['calendarFrom'] ?? null;
            $calendarTo = $retention['calendarTo'] ?? null;

            if ($calendarFrom !== null && $calendarTo !== null) {
                $blocksQuery->whereBetween('block_date', [
                    $calendarFrom->format('Y-m-d'),
                    $calendarTo->format('Y-m-d'),
                ]);
            } elseif ($calendarFrom !== null) {
                $blocksQuery->where('block_date', '>=', $calendarFrom->format('Y-m-d'));
            } elseif ($calendarTo !== null) {
                $blocksQuery->where('block_date', '<=', $calendarTo->format('Y-m-d'));
            }

            $timeBlocks = $blocksQuery
                ->orderBy('block_date')
                ->orderBy('start_time')
                ->orderBy('id')
                ->get([
                    'id',
                    'task_id',
                    'title',
                    'block_date',
                    'start_time',
                    'duration_minutes',
                    'completed_at',
                ]);

            // ⚠️ A BLOCK WHOSE TASK IS IN THE BIN IS NOT SENT — the web's own
            // read ({@see TaskTimeBlockService::excludingTrashedTasks()}) draws
            // none, so a device must not either. Chunked, and a live read
            // through `Task`'s own SoftDeletes scope, exactly as that one.
            $taskIds = $timeBlocks->pluck('task_id')->filter()->unique()->values()->all();
            $live = [];
            foreach (array_chunk($taskIds, 200) as $chunk) {
                // access-checked: owner-scoped liveness read, TaskTimeBlockService's own.
                foreach (Task::query()->whereIn('id', $chunk)->pluck('id') as $id) {
                    $live[(int) $id] = true;
                }
            }
            $timeBlocks = $timeBlocks
                ->filter(static fn (object $block): bool => $block->task_id === null || isset($live[(int) $block->task_id]))
                ->values();
        }

        // ⚠️ THE HOME ARRANGEMENT RIDES THE SAME RULE `blocks` DOES, AND FOR
        // THE SAME REASON: `home_preferences` and `home_space_cards` are
        // Category D — `user_id`-scoped, never RLS-protected — so sending
        // them in every tenant's answer would duplicate one reader's front
        // page per membership. `stacks` is what the reader arranged, `-`
        // marks kept, so a desktop client can tell a put-away card from a
        // live one exactly as {@see HomeCardPreference}'s own docblock states
        // the wire format; `stock` is the same shape with an empty stored
        // arrangement, which is what "Reset layout" restores to without the
        // client needing its own copy of {@see HomeCardPreference::DEFAULT_LAYOUT}.
        //
        // ⚠️ NO CURSOR BUMP. Like `blocks`, `pins` and `personal_space_id`
        // above, this table carries no `updated_at` a cursor could walk —
        // sent whole, every default-workspace pull, key absent everywhere
        // else.
        $homeCards = null;
        $spaceSlots = [];
        if ($isDefaultWorkspace) {
            // `HomeScreen::resolvedCards()` inline, so `home_latest` reuses the slots.
            $removed = HomeScreen::removedSpaceCardNames($actorId);
            $spaceSlots = app(\App\Services\HomeSpaceCards::class)->forAdmin($actorId, $removed !== []);
            $extra = HomeScreen::spaceCardNames($spaceSlots, $removed, false);
            $namesOf = static fn (array $stacks): array => array_map(
                static fn (array $stack): array => array_map(
                    static fn (array $entry): string => ($entry['hidden'] ? '-' : '') . $entry['card'],
                    $stack
                ),
                $stacks
            );

            $homeCards = [
                'stacks' => $namesOf(app(HomeCardPreference::class)->layout($actorId, $extra)['stacks']),
                'stock' => $namesOf(HomeCardPreference::apply([], $extra)['stacks']),
            ];
        }

        // ⚠️ `focus_preferences` RIDES THE SAME RULE `home_cards` DOES, AND
        // FOR THE SAME REASON: Category C, `user_id`-scoped, never
        // RLS-protected ({@see \App\Support\Tenancy\Rls} `UNPROTECTED`), so
        // sending it in every tenant's answer would duplicate one reader's
        // settings per membership. Whole-value, no cursor bump: the table has
        // an `updated_at`, but one small row sent every time is cheaper than a
        // cursor mark to walk it. Absent means "leave the stored row alone" —
        // another workspace's answer, an old server, or a read that failed
        // ({@see FocusTimerPreferences::wire()}), which must not reach the
        // phone as "defaults, never chosen".
        $focusPreferences = $isDefaultWorkspace ? app(FocusTimerPreferences::class)->wire($actorId) : null;

        // ⚠️ `day_priorities` AND `week_intentions` RIDE THE SAME RULE (Category
        // D / C, per person, whole sets, default workspace only, no cursor
        // mark): a few small rows sent every time. Absent means "leave the
        // stored rows alone" — another workspace's answer, an old server, or a
        // read that failed. The window is two days either side, because a
        // device's own day can differ from the account's by that much
        // (dev-docs/2026-10-19-home-week-and-day-focus.md, "The window").
        $focusToday = $isDefaultWorkspace ? app(HostClock::class)->nowFor($actorId)->format('Y-m-d') : null;
        $dayPriorities = $isDefaultWorkspace
            ? rescue(fn () => app(TaskDayCloseService::class)->priorityWire($actorId, $focusToday), null, false)
            : null;
        $weekIntentions = $isDefaultWorkspace
            ? rescue(fn () => app(TaskWeekCloseService::class)->intentionsWire($actorId, $focusToday), null, false)
            : null;

        // ⚠️ `habits` RIDES `focus_preferences`' RULE (D14 of
        // dev-docs/2026-09-23-mobile-web-parity.md): Category C, whole set,
        // default workspace only, and a read that failed is omitted rather
        // than sent as "no habits" — BUT ONLY WHEN IT CHANGED. Its
        // {@see \App\Services\HabitService::stamp()} rides the cursor as a
        // `habits` mark (`[stamp, []]`, the shape every mark has); a poll
        // whose mark still matches sends nothing, so the set is built — and
        // settled, as a `/habits` page view settles — only when it is sent.
        // Absent still means "keep what you have".
        $habits = null;
        $habitsMark = null;
        if ($isDefaultWorkspace) {
            try {
                $habitService = app(\App\Services\HabitService::class);
                $habitsMark = $cursor?->markFor('habits');
                if ($habitsMark === null || $habitsMark[0] !== $habitService->stamp($actorId)) {
                    $habits = $habitService->wire($actorId);
                    $habitsMark = [$habitService->stamp($actorId), []];
                }
            } catch (\Throwable) {
                $habits = null;
            }
        }

        // ⚠️ THE READER'S OWN MY TASKS ARRANGEMENT — `mine_links` (a personal
        // section per task) and `mine_label_task` (personal labels per task) —
        // RIDES `home_cards`' RULE: Category D, `user_id`-scoped, no
        // `tenant_id`, never RLS-protected, so it is sent whole in the default
        // workspace's answer only, the key absent everywhere else, no cursor
        // mark. A placement can name a task in ANY workspace the reader is in,
        // so each row carries its task's own `tenant_id` and is trimmed to the
        // tasks this reader can see across every membership, retained by the
        // same completed-history cut-off as the task walk.
        $mine = $isDefaultWorkspace ? $this->mineArrangement($actorId, $retention) : null;

        // ⚠️ NOTE FOLDERS ARE A WHOLE SET, BECAUSE THAT TABLE HAS NO TIMESTAMPS
        // AT ALL. `note_folders` carries a name and a rank and nothing that
        // says when either changed — so a folder renamed or removed can only be
        // delivered by sending the set entire and letting absence be the
        // tombstone, exactly as `labels` is. Bounded by the boards this reader
        // can see, which is what makes that affordable.
        $noteFolders = empty($visible)
            ? new Collection()
            : DB::table('note_folders')
                ->where('tenant_id', $tenantId)
                ->whereIn('space_id', $visible)
                ->orderBy('rank')
                ->get(['id', 'space_id', 'parent_id', 'name', 'rank']);

        // One query; a folder is published when a `published_notes` row names it.
        $publishedFolders = app(NotePublication::class)->sharedFolderIds($visible);

        // ⚠️ A NOTE'S LABELS ARE A WHOLE SET, `label_links`' RULE, AND NOT A
        // FIELD ON THE NOTE ROW. `label_note` has no `updated_at` and labelling
        // is a `sync()` that never touches the note (`TaskNoteService::
        // setLabels()`), so a per-note field would reach a device that already
        // holds the note never. Absence from the set is the removal. Scoped by
        // the NOTE (live, on a visible board), never by the label — an
        // org-wide label says nothing about which boards it sits on.
        $noteLabels = empty($visible)
            ? new Collection()
            : DB::table('label_note')
                ->where('label_note.tenant_id', $tenantId)
                ->whereIn(
                    'label_note.note_id',
                    Note::query()->where('tenant_id', $tenantId)->whereIn('space_id', $visible)->select('id')
                )
                ->get(['label_note.note_id', 'label_note.label_id']);

        // ⚠️ ATTACHMENTS ARE A WHOLE SET TOO, AND FOR A SHARPER REASON THAN THE
        // OTHERS. That table has no `updated_at` AND no `deleted_at`: a file is
        // uploaded and destroyed, the row goes, and the bytes go with it. So
        // absence from this set is the only way a removal can be expressed.
        //
        // ⚠️ AND THE TASK'S OWN MARK WOULD NOT HAVE CARRIED IT. Attaching a
        // file calls `TaskLiveBroadcaster::touchTask()`, which collects a
        // WEBSOCKET message and does not write `tasks.updated_at` — so a file
        // added to an otherwise-unchanged task never enters the incremental
        // walk, and a per-page attachment set would have silently never
        // arrived. `label_task` has exactly this property and is sent exactly
        // this way; this is that decision applied to the same shape of table
        // rather than a new one.
        //
        // ⚠️ SCOPED BY THE TASK, THROUGH `space_links`, LIKE `label_task`. An
        // attachment names a task id, and a task can be linked to a board this
        // reader cannot see — scoping any other way would send that id to
        // somebody who is not allowed to know the task exists.
        //
        // ⚠️ AND `storage_path` IS NEVER SENT. It is where the file lives on
        // the server's disk; a client has no use for it and every reason not to
        // be told. The bytes come from a route, or not at all.
        // ⚠️ THE QUERY BUILDER, AND EIGHT NAMED COLUMNS. This hydrated a full
        // `Attachment` MODEL per row and then threw most of it away: every
        // pull paid for an Eloquent object, a `$casts` pass and a date object
        // per attachment on every visible board, plus `storage_path` and
        // `sha256` read off the disk row only to be dropped by
        // `attachmentRow()` — the two columns the comment above says must
        // never leave the server, fetched every time so they could be
        // discarded. Naming the columns is also what keeps that promise
        // structural rather than a habit of the mapper.
        //
        // ⚠️ `uploaded_by` IS SELECTED BUT NEVER SENT — see attachmentRow().
        // It is what `viewer_can_delete` is computed FROM, and computing it
        // here rather than trusting the client to know its own actor id is
        // the same reason `viewer_can_comment`/`viewer_can_edit` are computed
        // server-side on the web's own task drawer.
        $attachments = empty($visible)
            ? new Collection()
            : DB::table('attachments')
                ->where('attachments.tenant_id', $tenantId)
                // ⚠️ A NOTE'S FILES ONLY TO A CLIENT THAT ASKS (`note_files=1`):
                // an older store's `task_id integer not null` would choke on
                // them. Scoped by the note — live, on a visible board.
                ->where(fn ($owner) => $owner
                    ->whereIn('attachments.task_id', $retainedTaskIds)
                    ->when($noteFiles, fn ($q) => $q->orWhereIn(
                        'attachments.note_id',
                        Note::query()->where('tenant_id', $tenantId)->whereIn('space_id', $visible)->select('id')
                    )))
                ->orderBy('attachments.id')
                ->get([
                    'attachments.id',
                    'attachments.task_id',
                    'attachments.note_id',
                    'attachments.comment_id',
                    'attachments.filename',
                    'attachments.original_name',
                    'attachments.mime_type',
                    'attachments.size_bytes',
                    'attachments.created_at',
                    'attachments.uploaded_by',
                ]);

        // ⚠️ `editableAmong()`, NOT `canEditTask()` PER ROW. `canEditTask()`
        // reaches `TaskAccessService::taskSpaceIds()`, which that class's own
        // docblock says is deliberately UNCACHED — a bare loop over 200
        // attachments would run 200 uncached `space_links` queries for
        // exactly the same reason `editableAmong()`'s own docblock gives for
        // existing. This primes that one query, then answers every attachment
        // from the models fetched below plus `TaskAccessService`'s own
        // per-space role cache — so the added cost of this flag is one query
        // for the distinct owning tasks and one for their space links, not
        // one query per attachment.
        $attachmentTaskIds = $attachments->pluck('task_id')->filter()->map(fn ($id): int => (int) $id)->unique()->values()->all();

        // A note's file: editor on the note's board (role cache per space).
        $noteFileIds = $attachments->pluck('note_id')->filter()->map(fn ($id): int => (int) $id)->unique()->values()->all();
        $noteFileEditable = $noteFileIds === []
            ? []
            : Note::query()->whereIn('id', $noteFileIds)->pluck('space_id', 'id')
                ->map(fn ($spaceId): bool => $this->access->canEdit((int) $spaceId, $actorId))
                ->all();

        $attachmentEditable = $attachmentTaskIds === []
            ? []
            : $this->access->editableAmong(
                Task::query()->where('tenant_id', $tenantId)->whereIn('id', $attachmentTaskIds)->get(['id', 'space_id']),
                $actorId
            );

        // ⚠️ EACH TASK'S REPEAT RULE, ONE QUERY FOR THE PAGE rather than one per
        // row. It rides the task row (D1 of the mobile web-parity plan) because
        // setting or clearing one moves `tasks.updated_at` —
        // `TaskRecurrenceService::touchTask()` — so the incremental walk carries it.
        $rules = DB::table('recurrences')
            ->where('tenant_id', $tenantId)
            ->whereIn('task_id', $this->alive($taskRows)->pluck('id')->all())
            ->get()
            ->keyBy(static fn (object $rule): int => (int) $rule->task_id);

        // Rule 4, second source: a space the cursor knew about that is no
        // longer visible is a tombstone in its own right, whether or not it
        // was deleted — the reader simply lost access. Losing the space is
        // enough; the client drops everything filed under it, so nothing
        // inside it needs its own tombstone.
        $lostSpaceIds = array_values(array_diff($knownSpaceIds, $visible));

        $deletedSpaceIds = $this->deletedIds($spaceRows);
        $deletedSectionIds = $this->deletedIds($sectionRows);
        $deletedTaskIds = $this->deletedIds($taskRows);
        $deletedNoteIds = $this->deletedIds($noteRows);
        $deletedCommentIds = $this->deletedIds($commentRows);
        $deletedTimeIds = $this->deletedIds($timeRows);

        // The database's current second at the column's own precision — see
        // nextMark() for why a mark may not park on it.
        $open = Carbon::parse(DB::selectOne('select now()::timestamptz(0) as s')->s);

        [$departedTaskIds, $departureMark] = $this->departures($tenantId, $cursor, $open);
        [$departedNoteIds, $noteDepartureMark] = $this->departures($tenantId, $cursor, $open, 'note');

        // ⚠️ ONLY WHERE IT WENT OUT OF SIGHT. Moved onto a board this reader
        // sees, the note's own row rides the walk above — and tombstones apply
        // after rows, so its id here would delete what that row just wrote.
        if ($departedNoteIds !== []) {
            $departedNoteIds = array_values(array_diff($departedNoteIds, Note::query()->where('tenant_id', $tenantId)
                ->whereIn('id', $departedNoteIds)->whereIn('space_id', $visible)->pluck('id')->map(static fn ($id): int => (int) $id)->all()));
        }

        // ⚠️ ACTIVITY RIDES ONLY AN INCREMENTAL ANSWER WHOSE TASK PAGE IS NOT
        // FULL (D2 condition 4), with `activity_people`, `activity_seen` and
        // `compose_defaults` behind the same gate — a first page has no bytes
        // to spare (`TaskSyncFeedTest`'s budget). Held back, the marks carry.
        $settled = $cursor !== null && $taskRows->count() < self::PAGE;
        $activity = $settled
            ? $this->activity($cursor, $actorId, $tenantId, $visible)
            : ['rows' => null, 'more' => false, 'reset' => false,
                'mark' => $cursor?->markFor('activity'), 'scope' => $cursor?->markFor('activity_scope')];

        // ⚠️ `activity_people` IS SENT WHOLE, AND ONLY WHEN IT CHANGED: the
        // cursor keeps a hash of the last map sent. An erasure or a rename
        // changes the map without writing a row, and still reaches the device.
        // Per person, so the default workspace's answer only — see below.
        $people = null;
        $peopleMark = $cursor?->markFor('activity_people');

        if ($settled && $isDefaultWorkspace) {
            $map = app(TaskActivityFeed::class)->peopleSince($actorId, $this->activityFloor($actorId));
            ksort($map);
            $hash = sha1((string) json_encode($map));
            $people = ($peopleMark[0] ?? null) === $hash ? null : $map;
            $peopleMark = [$hash, []];
        }

        // ⚠️ `my_reminders` — THE READER'S OWN REMINDERS, WHOLE — R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md (D4). `activity_people`'s
        // own rule, exactly: default workspace only, never the first page's
        // bytes, sent whole and only when its hash moved. Absent means
        // unchanged (or never said); `[]` means none; a list replaces the
        // whole local set — never a field on the task row, because it is a
        // reader-scoped fact and those go top-level, whole.
        // ⚠️ ONLY TO A CLIENT THAT ASKS (`my_reminders=1`), `habit_notes`'
        // rule below and for its reason: a build that ignores the key must
        // not carry its mark, or the build after it inherits "already sent"
        // and never switches to the new table. Unasked, the mark is dropped.
        $myReminders = null;
        $myRemindersMark = $myRemindersAsked ? $cursor?->markFor('my_reminders') : null;

        if ($myRemindersAsked && $settled && $isDefaultWorkspace) {
            $set = app(TaskReminders::class)->wholeSetFor($actorId);
            $hash = sha1((string) json_encode($set));
            $myReminders = ($myRemindersMark[0] ?? null) === $hash ? null : $set;
            $myRemindersMark = [$hash, []];
        }

        // ⚠️ `habit_notes` — THE READER'S NOTES ON THEIR OWN TODAY — RIDES
        // `activity_people`' RULE: behind the same gate (never the first page's
        // bytes), default workspace only, sent whole and only when its hash
        // moved. The day is in the hash, so a new day re-sends it by itself.
        // ⚠️ ONLY TO A CLIENT THAT ASKS (`habit_notes=1`): a build that cannot
        // store the key must not carry its mark, or the build after it would
        // inherit "already sent" and never be told today's notes. Unasked,
        // the mark is dropped, never carried.
        $asked = $habitNotes;
        $habitNotes = null;
        $habitNotesMark = $asked ? $cursor?->markFor('habit_notes') : null;

        if ($asked && $settled && $isDefaultWorkspace) {
            try {
                $notes = app(\App\Services\HabitService::class)->todayNotes($actorId);
                $hash = substr(sha1((string) json_encode($notes)), 0, 12);
                $habitNotes = ($habitNotesMark[0] ?? null) === $hash ? null : $notes;
                $habitNotesMark = [$hash, []];
            } catch (\Throwable) {
                $habitNotes = null;
            }
        }

        // ⚠️ `home_latest` — WHAT HOME'S "LATEST TASKS" AND SPACE CARDS NEED
        // THAT THE DEVICE CANNOT DERIVE: `assignedRecently()` reads `alerts`
        // (a notification log, opt-out per person, never synced), the demo
        // boards `createdRecently()` skips carry no mark on the wire, and the
        // slots are `home_space_cards` + pins. Per person, so the default
        // workspace only, behind `activity_people`' gate (never a first
        // page's bytes). Sent whole every settled pull like `home_cards` —
        // no mark, so an older build that ignores it carries nothing.
        $homeLatest = ($settled && $isDefaultWorkspace) ? $this->homeLatest($actorId, $spaceSlots) : null;

        // ⚠️ NULL MARKS ARE DROPPED, NOT CARRIED. `nextMark()` returns null
        // for a resource with no rows yet — the ordinary state for a
        // brand-new space with no sections or tasks in it — and `markFor()`
        // already treats a MISSING key exactly like one holding null (see
        // its own docblock). Writing the null through into `$marks` instead
        // of omitting the key claimed the same thing twice in two different
        // ways, and `SyncCursor::hasValidShape()` accepts neither: it
        // requires every mark it DOES carry to be a real [string, ids] pair,
        // so a cursor holding a null mark failed to decode ever again. The
        // fix is to only ever assert what actually happened.
        $marks = array_filter(
            [
                'space' => $this->nextMark($spaceRows, $spaceMark, $open),
                'section' => $this->nextMark($sectionRows, $sectionMark, $open),
                'task' => $this->nextMark($taskRows, $taskMark, $open),
                'note' => $this->nextMark($noteRows, $noteMark, $open, self::PAGE, 'touched_at'),
                'comment' => $this->nextMark($commentRows, $commentMark, $open),
                'time_entry' => $this->nextMark($timeRows, $timeMark, $open, self::TIME_ENTRY_PAGE),
                'departure' => $departureMark,
                'note_departure' => $noteDepartureMark,
                'habits' => $habitsMark,
                'activity' => $activity['mark'],
                'activity_scope' => $activity['scope'],
                'activity_people' => $peopleMark,
                'my_reminders' => $myRemindersMark,
                'habit_notes' => $habitNotesMark,
            ],
            static fn (?array $mark): bool => $mark !== null
        );

        $issuedAt = Carbon::now()->toIso8601String();

        $newCursor = $cursor !== null
            ? $cursor->advanced($marks, $visible, $issuedAt)
            : new SyncCursor($tenantId, $visible, $marks, $issuedAt);

        $response = [
            'cursor' => $newCursor->encode(),
            'reset' => $cursor === null,
            'more' => $spacesMore || $sectionsMore || $tasksMore || $notesMore || $commentsMore || $timeMore || $activity['more'],
            'spaces' => $this->alive($spaceRows)->map(fn (Space $s) => $this->spaceRow($s))->values()->all(),
            'sections' => $this->alive($sectionRows)->map(fn (Section $s) => $this->sectionRow($s))->values()->all(),
            'tasks' => $this->alive($taskRows)->map(fn (Task $t) => $this->taskRow($t, $rules[(int) $t->id] ?? null, $actorId))->values()->all(),
            'links' => $links->map(fn (SpaceLink $l) => $this->linkRow($l))->values()->all(),
            'labels' => $labels->map(fn (Label $l) => $this->labelRow($l))->values()->all(),
            'pins' => $pins
                ->map(static fn ($row): array => [
                    'space_id' => (int) $row->space_id,
                    'rank' => (string) $row->rank,
                ])
                ->values()
                ->all(),
            // See where it is read, above: a whole-set field, in every answer,
            // because a space row would never reach a device already synced.
            'personal_space_id' => $personalSpaceId === null ? null : (int) $personalSpaceId,
            // Whole set, every time, like 'pins' — see where it is built, above.
            'space_roles' => collect($spaceRoles)
                ->map(static fn (string $role, int $spaceId): array => [
                    'space_id' => $spaceId,
                    'role' => $role,
                ])
                ->values()
                ->all(),
            'notes' => $this->alive($noteRows)->map(fn (Note $n) => $this->noteRow($n))->values()->all(),
            'note_folders' => $noteFolders
                ->map(static fn ($row): array => [
                    'id' => (int) $row->id,
                    'space_id' => (int) $row->space_id,
                    // Nested folders (D4); an older client ignores it and draws them flat.
                    'parent_id' => $row->parent_id === null ? null : (int) $row->parent_id,
                    'name' => (string) $row->name,
                    'rank' => (string) $row->rank,
                    'published' => isset($publishedFolders[(int) $row->id]),
                ])
                ->values()
                ->all(),
            'note_labels' => $noteLabels
                ->map(static fn ($row): array => [
                    'note_id' => (int) $row->note_id,
                    'label_id' => (int) $row->label_id,
                ])
                ->values()
                ->all(),
            'attachments' => $attachments
                ->map(fn (object $a) => $this->attachmentRow(
                    $a,
                    ($a->note_id !== null
                        ? ($noteFileEditable[(int) $a->note_id] ?? false)
                        : ($attachmentEditable[(int) $a->task_id] ?? false))
                        || ($a->uploaded_by !== null && (int) $a->uploaded_by === $actorId),
                    $noteFiles
                ))
                ->values()
                ->all(),
            'comments' => $this->alive($commentRows)
                ->map(fn (Comment $c) => $this->commentRow($c))
                ->values()
                ->all(),
            // Whole set, every time — see where it is read, above.
            'saved_views' => $savedViews
                ->map(static fn (object $v): array => [
                    'id' => (int) $v->id,
                    'space_id' => (int) $v->space_id,
                    'name' => (string) $v->name,
                    'view' => (string) $v->view,
                    'scope' => $v->scope === null ? null : (string) $v->scope,
                    // `ViewState::canonical()`'s query string, verbatim.
                    'state' => (string) $v->state,
                    'is_default' => (bool) $v->is_default,
                    'shared' => $v->user_id === null,
                    // ⚠️ ABSENT, NOT NULL, OFF CALENDAR — the byte budget's
                    // own rule (dev-docs/2026-09-24-mine-views-menu.md): a
                    // `list`/`board`/`timeline` row costs nothing extra on
                    // the wire, exactly as it did before this column existed.
                ] + ($v->mode !== null ? ['mode' => (string) $v->mode] : []))
                ->values()
                ->all(),
            'label_links' => $labelLinks
                ->map(static fn ($row): array => [
                    'task_id' => (int) $row->task_id,
                    'label_id' => (int) $row->label_id,
                ])
                ->values()
                ->all(),
            'dependencies' => $dependencies
                ->map(static fn ($row): array => [
                    'blocker_task_id' => (int) $row->blocker_task_id,
                    'blocked_task_id' => (int) $row->blocked_task_id,
                    'blocker_open' => (bool) $row->blocker_open,
                ])
                ->values()
                ->all(),
            'followers' => $followers
                ->map(static fn ($row): array => [
                    'task_id' => (int) $row->task_id,
                    'user_id' => (int) $row->user_id,
                ])
                ->values()
                ->all(),
            // Whole sets, every time — see where they are read, above.
            // `options` is the choices re-read through the model (blanks,
            // duplicates and bad hexes dropped), JSON, null off a select.
            'field_definitions' => $fieldDefinitions
                ->map(static fn (FieldDefinition $f): array => [
                    'id' => (int) $f->id,
                    // 0 = a board this reader cannot see; see where it is read.
                    'space_id' => (int) $f->space_id,
                    'name' => (string) $f->name,
                    'type' => (string) $f->type,
                    'template_key' => $f->template_key === null ? null : (string) $f->template_key,
                    'options' => $f->type === FieldDefinition::TYPE_SELECT ? json_encode($f->choicePairs()) : null,
                    'rank' => (string) $f->rank,
                ])
                ->values()
                ->all(),
            'field_values' => $fieldValues
                ->map(static fn (object $row): array => [
                    'task_id' => (int) $row->task_id,
                    'field_id' => (int) $row->field_id,
                    'value' => (string) $row->value,
                ])
                ->values()
                ->all(),
            // Whose minutes, how many, on which day, and the note — the web
            // drawer's list. Withdrawn rows go in `tombstones.time_entry`.
            'time_entries' => $this->alive($timeRows)
                ->map(static fn (TimeEntry $e): array => [
                    'id' => (int) $e->id,
                    'task_id' => (int) $e->task_id,
                    // ⚠️ 0, NOT NULL, FOR AN ERASED ACCOUNT'S HOURS: the device
                    // table says `user_id integer not null` and every phone has
                    // it. 0 names nobody in `people`, so the drawer reads "Former member".
                    'user_id' => (int) $e->user_id,
                    'minutes' => (int) $e->minutes,
                    'entry_date' => $e->entry_date?->format('Y-m-d'),
                    'note' => $e->note,
                ])
                ->values()
                ->all(),
            'tombstones' => [
                'space' => array_values(array_unique(array_merge($deletedSpaceIds, $lostSpaceIds))),
                'section' => $deletedSectionIds,
                'task' => array_values(array_unique(array_merge($deletedTaskIds, $departedTaskIds))),
                'note' => array_values(array_unique(array_merge($deletedNoteIds, $departedNoteIds))),
                'comment' => $deletedCommentIds,
                'time_entry' => $deletedTimeIds,
            ],
        ];

        if ($timeBlocks !== null) {
            $response['blocks'] = $timeBlocks
                ->map(static fn (object $b): array => [
                    'id' => (int) $b->id,
                    'task_id' => $b->task_id === null ? null : (int) $b->task_id,
                    'title' => $b->title === null ? null : (string) $b->title,
                    'block_date' => $b->block_date instanceof \DateTimeInterface
                        ? $b->block_date->format('Y-m-d')
                        : (string) $b->block_date,
                    'start_time' => CalendarChip::clockTime($b->start_time) ?? (string) $b->start_time,
                    'duration_minutes' => (int) $b->duration_minutes,
                    'completed_at' => $b->completed_at ? Carbon::parse($b->completed_at)->toIso8601String() : null,
                ])
                ->values()
                ->all();
        }

        if ($homeCards !== null) {
            $response['home_cards'] = $homeCards;
        }

        if ($focusPreferences !== null) {
            $response['focus_preferences'] = $focusPreferences;
        }

        if ($dayPriorities !== null) {
            $response['day_priorities'] = $dayPriorities;
        }

        if ($weekIntentions !== null) {
            $response['week_intentions'] = $weekIntentions;
        }

        if ($habits !== null) {
            $response['habits'] = $habits;
        }

        if ($mine !== null) {
            $response['mine_links'] = $mine['links'];
            $response['mine_label_task'] = $mine['labels'];
        }

        // ⚠️ `mine_flags` — PIN, SNOOZE, SOMEDAY — RIDES `mine_links`' RULE
        // (default workspace only, no mark) BUT WAITS FOR `$settled`, so the
        // first page carries none of it. WHOLE, NO HASH: a hash-gated set
        // cannot heal a refused optimistic flag on the device.
        // dev-docs/2026-10-12-simpler-surface-features.md, Data model.
        if ($settled && $isDefaultWorkspace) {
            $response['mine_flags'] = $this->mineFlags($actorId, $retention);
        }

        if ($activity['rows'] !== null) {
            $response['activity'] = $activity['rows'];

            if ($activity['reset']) {
                $response['activity_reset'] = true;
            }
        }

        // ⚠️ PER PERSON, SO THE DEFAULT WORKSPACE'S ANSWER ONLY, `home_cards`'
        // rule — and behind the same gate as `activity`. `activity_people` spans
        // every workspace's window: the names are the person's, not a tenant's.
        if ($people !== null) {
            $response['activity_people'] = (object) $people;
        }

        if ($myReminders !== null) {
            $response['my_reminders'] = $myReminders;
        }

        if ($habitNotes !== null) {
            $response['habit_notes'] = ['day' => $habitNotes['day'], 'notes' => (object) $habitNotes['notes']];
        }

        if ($homeLatest !== null) {
            $response['home_latest'] = $homeLatest;
        }

        if ($isDefaultWorkspace && !$response['more']) {
            $response['space_visits'] = (object) app(\App\Services\SpaceVisits::class)->for($actorId);
        }

        if ($settled && $isDefaultWorkspace) {
            $seen = app(TaskActivityReads::class)->lastSeen($actorId);

            $response['activity_seen'] = ['at' => $seen?->toIso8601String()];
            $response['compose_defaults'] = app(TaskComposeDefaults::class)->forAdmin($actorId);
            // What the phone needs to ring a reminder itself, at the instant
            // the server armed: the recipient's zone and the instance's
            // all-day hour ({@see \App\Services\TaskReminder::triggerAt()}), and whether
            // reminders are wanted by push at all. Absent = an older server,
            // and the phone schedules nothing.
            // See dev-docs/2026-09-25-phone-local-reminders.md.
            $response['reminders'] = [
                'zone' => app(HostClock::class)->timezoneFor($actorId)->getName(),
                'all_day_hour' => TaskSettings::allDayHour(),
                'push' => app(TaskNotificationPreferences::class)->wants($actorId, 'reminder', 'push'),
            ];
        }

        // ⚠️ NOTE TEMPLATES (D3): WHOLE SET, ONLY TO A CLIENT THAT ECHOES A SIG,
        // AND ONLY WHEN IT DIFFERS — bodies are not resent every pull. Last page
        // only, so a paged walk carries them once. The phone sends no sig and
        // gets no key until P.
        if ($noteTemplatesSig !== null && !$response['more']) {
            $templates = app(NoteTemplateService::class);
            $sig = $templates->signature($tenantId, $actorId);

            if ($sig !== $noteTemplatesSig) {
                $response['note_templates'] = $templates->listFor($tenantId, $actorId);
                $response['note_templates_sig'] = $sig;
            }
        }

        return $response;
    }

    /**
     * One page of this workspace's activity walk — see {@see ACTIVITY_PAGE}.
     *
     * ⚠️ `where tenant_id` ON TOP OF `readable()`, WHICH SPANS EVERY MEMBERSHIP.
     * The feed answers once per workspace and the wire row carries no tenant,
     * so without it every row would repeat under each workspace.
     *
     * ⚠️ THE MARK IS `(created_at, [last id])` AND THE WALK STOPS
     * {@see ACTIVITY_OVERLAP} SECONDS SHORT OF THE DATABASE'S `now()`: a row
     * stamped by PHP just before a pull can commit just after it, so the mark
     * never passes a row that may still be uncommitted. Nothing is re-read.
     *
     * ⚠️ A CHANGED SCOPE — locale, workspaces run, boards seen — STARTS THE
     * WALK AGAIN with `activity_reset`: a newly visible board's older rows are
     * behind the mark, and a locale change rewords every sentence held.
     *
     * @param int[] $visible This tenant's visible boards.
     * @return array{rows: array<int, array<string, mixed>>, more: bool, reset: bool, mark: array{0: string, 1: array<int, int>}|null, scope: array{0: string, 1: array<int, int>}}
     */
    private function activity(SyncCursor $cursor, int $actorId, int $tenantId, array $visible): array
    {
        $feed = app(TaskActivityFeed::class);
        $locale = \App\Support\Locales::forPerson(
            DB::table('users')->where('id', $actorId)->value('language_preference'),
            DefaultWorkspace::for($actorId)
        );
        $scope = $feed->syncScope($actorId, $visible, $locale);
        $reset = ($cursor->markFor('activity_scope')[0] ?? null) !== $scope;
        $mark = $reset ? null : $cursor->markFor('activity');
        $floor = $this->activityFloor($actorId);
        $query = $feed->readableSince($actorId, $floor)
            ->where('activity.tenant_id', $tenantId)
            ->whereRaw('created_at < now() - make_interval(secs => ?)', [self::ACTIVITY_OVERLAP]);

        if ($mark !== null) {
            [$at, [$lastId]] = [$mark[0], $mark[1] + [0]];
            $query->where(fn ($after) => $after->where('created_at', '>', $at)
                ->orWhere(fn ($tie) => $tie->where('created_at', $at)->where('id', '>', $lastId)));
        }

        $rows = $query->orderBy('created_at')->orderBy('id')->limit(self::ACTIVITY_PAGE + 1)->get();
        $more = $rows->count() > self::ACTIVITY_PAGE;
        $rows = $rows->take(self::ACTIVITY_PAGE)->values();

        $last = $rows->last();
        $next = $last === null
            ? $mark
            : [$last->created_at->format('Y-m-d\TH:i:s.uP'), [(int) $last->id]];

        $previous = app()->getLocale();
        app()->setLocale($locale);

        try {
            $wire = $feed->wireRows($rows);
        } finally {
            app()->setLocale($previous);
        }

        return ['rows' => $wire, 'more' => $more, 'reset' => $reset, 'mark' => $next, 'scope' => [$scope, []]];
    }

    /**
     * `home_latest` — see where {@see since()} sends it.
     *
     * @param array<int, int> $spaceSlots `HomeSpaceCards::forAdmin()`, already read for `home_cards`.
     * @return array{assigned: array<int, array{tenant_id: int, task_id: int, space_name: string, at: string|null}>, demo_spaces: array<int, int>, space_cards: object}
     */
    private function homeLatest(int $actorId, array $spaceSlots): array
    {
        $assigned = app(\App\Services\OverviewDigest::class)->assignedRecently($actorId);
        // The rows name no workspace, and the device holds several: one lookup.
        $tenants = DB::table('tasks')->whereIn('id', array_column($assigned, 'task_id'))->pluck('tenant_id', 'id');

        return [
            // `OverviewDigest::assignedRecently()`'s own rows, in its order.
            'assigned' => array_values(array_map(static fn (array $row): array => [
                'tenant_id' => (int) ($tenants[$row['task_id']] ?? 0),
                'task_id' => (int) $row['task_id'],
                'space_name' => (string) $row['space_name'],
                'at' => $row['created_at'] === null ? null : Carbon::parse($row['created_at'])->toIso8601String(),
            ], $assigned)),
            'demo_spaces' => Space::query()
                ->whereIn('id', $this->access->visibleSpaceIds($actorId))
                ->whereNotNull('demo_user_id')
                ->pluck('id')
                ->map(static fn ($id): int => (int) $id)
                ->all(),
            // `HomeScreen::spaceSlots()`: slot => board.
            'space_cards' => (object) $spaceSlots,
        ];
    }

    /** The start of the reader's own day {@see ACTIVITY_DAYS} ago — `ActivityController::unseen()`'s floor. */
    private function activityFloor(int $actorId): Carbon
    {
        return Carbon::instance(app(HostClock::class)->nowFor($actorId))->startOfDay()->subDays(self::ACTIVITY_DAYS);
    }

    /**
     * The reader's personal placements and labels, each row naming its task's
     * workspace — see where {@see since()} reads it.
     *
     * ⚠️ `Task::visibleTo()` SPANS EVERY MEMBERSHIP, AND HERE THAT IS THE
     * POINT: unlike every other query in this class the answer is the
     * person's, not the workspace's. The user id is the scope the table has;
     * the join is what keeps a placement on a task the reader lost access to
     * (or a soft-deleted one) from naming it.
     *
     * @param array{completedSince?: CarbonImmutable, calendarFrom?: CarbonImmutable, calendarTo?: CarbonImmutable}|null $retention
     * @return array{links: array<int, array<string, mixed>>, labels: array<int, array<string, int>>}
     */
    private function mineArrangement(int $actorId, ?array $retention): array
    {
        $tasks = Task::visibleTo($actorId)->select(['tasks.id', 'tasks.tenant_id']);
        $this->retainTasks($tasks, $retention);

        $links = DB::table('mine_links as ml')
            ->joinSub($tasks, 't', 't.id', '=', 'ml.task_id')
            ->where('ml.user_id', $actorId)
            ->orderBy('ml.task_id')
            ->get(['t.tenant_id', 'ml.task_id', 'ml.mine_section_id', 'ml.rank']);

        $labels = DB::table('mine_label_task as mlt')
            ->joinSub($tasks, 't', 't.id', '=', 'mlt.task_id')
            ->where('mlt.user_id', $actorId)
            ->orderBy('mlt.task_id')
            ->orderBy('mlt.mine_label_id')
            ->get(['t.tenant_id', 'mlt.task_id', 'mlt.mine_label_id']);

        return [
            'links' => $links->map(static fn (object $row): array => [
                'tenant_id' => (int) $row->tenant_id,
                'task_id' => (int) $row->task_id,
                'section_id' => $row->mine_section_id === null ? null : (int) $row->mine_section_id,
                'rank' => (string) $row->rank,
            ])->values()->all(),
            'labels' => $labels->map(static fn (object $row): array => [
                'tenant_id' => (int) $row->tenant_id,
                'task_id' => (int) $row->task_id,
                'label_id' => (int) $row->mine_label_id,
            ])->values()->all(),
        ];
    }

    /**
     * The reader's own pins and holds, each naming its task's workspace —
     * trimmed to tasks they can see, retained as {@see mineArrangement()}.
     *
     * @param array{completedSince?: CarbonImmutable, calendarFrom?: CarbonImmutable, calendarTo?: CarbonImmutable}|null $retention
     * @return array<int, array{tenant_id: int, task_id: int, pinned_at: string|null, snoozed_until: string|null, parked: bool}>
     */
    private function mineFlags(int $actorId, ?array $retention): array
    {
        $tasks = Task::visibleTo($actorId)->select(['tasks.id', 'tasks.tenant_id']);
        $this->retainTasks($tasks, $retention);

        return DB::table('mine_flags as mf')
            ->joinSub($tasks, 't', 't.id', '=', 'mf.task_id')
            ->where('mf.user_id', $actorId)
            ->orderBy('mf.task_id')
            ->get(['t.tenant_id', 'mf.task_id', 'mf.pinned_at', 'mf.snoozed_until', 'mf.parked_at'])
            ->map(static fn (object $row): array => [
                'tenant_id' => (int) $row->tenant_id,
                'task_id' => (int) $row->task_id,
                'pinned_at' => $row->pinned_at === null ? null : CarbonImmutable::parse($row->pinned_at)->toIso8601String(),
                'snoozed_until' => $row->snoozed_until === null ? null : substr((string) $row->snoozed_until, 0, 10),
                'parked' => $row->parked_at !== null,
            ])->values()->all();
    }

    /**
     * D18: a phone-only account pulling its own personal workspace before it
     * ever had a personal space gets one, so quick add has somewhere to land.
     *
     * ⚠️ ONLY THE ACTOR'S PERSONAL TENANT — `personalFor()` always creates
     * there, so in a team workspace this would write somewhere else. And a
     * non-editor is refused by `personalFor()`; caught, or the whole sync
     * breaks.
     */
    private function ensurePersonalSpace(int $actorId, int $tenantId): void
    {
        $personalTenant = (int) (DB::table('tenants')->where('personal_for_user_id', $actorId)->value('id') ?? 0);

        if ($personalTenant === 0 || $personalTenant !== $tenantId
            || Space::query()->where('tenant_id', $tenantId)->where('personal_user_id', $actorId)->exists()) {
            return;
        }

        try {
            TenantContext::actIn($tenantId);
            app(\App\Services\TaskSpaceService::class)->personalFor($actorId);
            $this->access->flush();
        } catch (\App\Services\TaskAccessDenied) {
            // Not an editor: no personal space, and the pull goes on without one.
        }
    }

    /**
     * One page of a resource that can express both an edit and a delete
     * through `updated_at`/`deleted_at` — spaces, sections, tasks.
     *
     * ⚠️ `$fresh` GETS NO MARK FILTER AND `$known` GETS ONE, IN THE SAME
     * QUERY, ORDERED AND PAGED TOGETHER. Splitting them into two separate
     * queries would need two separate page limits and two separate "more"
     * flags per resource for no benefit — the cursor keeps a single mark per
     * resource, so the next call needs a single, well-defined "last row
     * sent" regardless of which branch it came from.
     *
     * @param Builder        $query       already scoped to the tenant and to
     *                                    `withTrashed()`; not yet ordered or limited
     * @param string         $scopeColumn `id` for spaces themselves, `space_id`
     *                                    for everything filed inside one
     * @param int[]          $fresh       visible spaces the cursor has never reported
     * @param int[]          $known       visible spaces the cursor already walked
     * @param array{0: string, 1: array<int, int>}|null $mark the resource's own
     *                                    [newest delivered cursor value, ids
     *                                    delivered at that exact timestamp],
     *                                    or null when nothing has been sent
     *                                    for it yet
     * @param string $cursorColumn The column this walk orders and marks by —
     *                                    `updated_at` for every table but
     *                                    `notes`, which walks `touched_at`
     *                                    instead: a pin does not touch
     *                                    `updated_at` on purpose (it is not an
     *                                    edit to what the note says), so the
     *                                    column the feed marks by has to be
     *                                    one that changes on every act,
     *                                    `notes_touched`'s own trigger —
     *                                    see {@see \App\Services\TaskNoteService::pin()}
     *                                    and `2026_09_24_120000_a_note_says_when_it_changed.php`.
     * @return array{0: Collection<int, Model>, 1: bool} the page, capped at
     *                                    {@see PAGE}, and whether the page filled
     */
    private function page(
        Builder $query,
        string $table,
        callable $inSpaces,
        array $fresh,
        array $known,
        ?array $mark,
        int $limit = self::PAGE,
        string $cursorColumn = 'updated_at'
    ): array {
        $query->where(function (Builder $outer) use ($inSpaces, $fresh, $known, $mark, $table, $cursorColumn) {
            $outer->where(fn (Builder $q) => $inSpaces($q, $fresh))
                ->orWhere(function (Builder $inner) use ($inSpaces, $known, $mark, $table, $cursorColumn) {
                    $inner->where(fn (Builder $q) => $inSpaces($q, $known));

                    if ($mark !== null) {
                        [$markTimestamp, $markIds] = $mark;
                        $cursor = $table . '.' . $cursorColumn;

                        // ⚠️ QUALIFIED BY TABLE. The task scope below reaches
                        // into `space_links`, which has an `id` of its own; an
                        // unqualified one is resolved in the outer scope today
                        // and would become ambiguous the day this grows a join.
                        if ($markIds === []) {
                            // ⚠️ `id NOT IN ()` IS A POSTGRES SYNTAX ERROR, NOT
                            // "EXCLUDE NOTHING" — an empty ids list must never
                            // reach the query. It also means nothing is lost by
                            // dropping the second half of the predicate: an
                            // empty list can only happen when nothing is known
                            // to exclude at this timestamp, so strict `>` alone
                            // is already the whole rule.
                            $inner->whereRaw($cursor . ' > ?', [$markTimestamp]);
                        } else {
                            $placeholders = implode(',', array_fill(0, count($markIds), '?'));

                            // The row is included when it is strictly newer
                            // than the mark, OR it shares the mark's exact
                            // timestamp but was not among the ids already
                            // delivered at that timestamp — this is what
                            // catches an edit to an OLDER, already-delivered
                            // row landing in the same second as the mark,
                            // which an `(cursor, id) > (?, ?)` tuple
                            // compare cannot: see the class docblock.
                            $inner->whereRaw(
                                '(' . $cursor . ' > ? OR ('
                                    . $cursor . ' = ? AND '
                                    . $table . '.id NOT IN (' . $placeholders . ')))',
                                [$markTimestamp, $markTimestamp, ...$markIds]
                            );
                        }
                    }
                });
        });

        $rows = $query
            ->orderBy($table . '.' . $cursorColumn)
            ->orderBy($table . '.id')
            ->limit($limit + 1)
            ->get();

        $more = $rows->count() > $limit;

        return [$rows->take($limit)->values(), $more];
    }

    /**
     * A row belongs to this set of spaces because its own column says so.
     *
     * @param string $column
     * @return callable(Builder, array<int, int>): Builder
     */
    private function byColumn(string $column): callable
    {
        return static fn (Builder $query, array $spaceIds) => $query->whereIn($column, $spaceIds);
    }

    /**
     * A task belongs to this set of spaces if its HOME is one of them, or if it
     * is LINKED to one.
     *
     * ⚠️ THE LINK HALF IS NOT OPTIONAL, AND WITHOUT IT THE PAYLOAD CONTRADICTS
     * ITSELF. A task can sit on several boards — that is what `space_links` is
     * for — and a reader may see a linked board while the task's HOME board is
     * private to somebody else. `links` is scoped to the visible spaces, so
     * that card's link IS sent; walking tasks by `space_id` alone would then
     * send a link pointing at a task the client was never given, and the phone
     * would draw a gap it can never fill. This mirrors
     * {@see \App\Models\Task::scopeVisibleTo()}, which is the web's own rule,
     * and the two must not drift.
     *
     * @return callable(Builder, array<int, int>): Builder
     */
    private function byHomeOrLink(): callable
    {
        return static fn (Builder $query, array $spaceIds) => $query->where(
            function (Builder $scoped) use ($spaceIds) {
                $scoped->whereIn('tasks.space_id', $spaceIds)
                    ->orWhereExists(function ($linked) use ($spaceIds) {
                        $linked->from('space_links')
                            ->whereColumn('space_links.task_id', 'tasks.id')
                            ->whereIn('space_links.space_id', $spaceIds);
                    });
            }
        );
    }

    /**
     * Keep every open task and soft-delete tombstone. A retained client opts
     * out only of completed history older than its requested cut-off; omitting
     * the cut-off leaves the legacy full feed untouched.
     *
     * @param array{completedSince?: CarbonImmutable, calendarFrom?: CarbonImmutable, calendarTo?: CarbonImmutable}|null $retention
     */
    private function retainTasks(Builder $query, ?array $retention): void
    {
        $cutoff = $retention['completedSince'] ?? null;

        if ($cutoff === null) {
            return;
        }

        $query->where(function (Builder $tasks) use ($cutoff): void {
            $tasks->whereNotNull('tasks.deleted_at')
                ->orWhereNull('tasks.completed_at')
                ->orWhere('tasks.completed_at', '>=', $cutoff);
        });
    }

    /**
     * The whole-set relationship buckets must never point at task rows the
     * same answer deliberately left out. Unlike the task walk this excludes
     * soft-deleted rows: their tombstones, not a stale placement or label, are
     * what removes them on the client.
     *
     * @param int[] $visible
     * @param array{completedSince?: CarbonImmutable, calendarFrom?: CarbonImmutable, calendarTo?: CarbonImmutable}|null $retention
     * @return Builder<Task>
     */
    private function retainedTaskIds(int $tenantId, array $visible, ?array $retention): Builder
    {
        $tasks = Task::query()
            ->where('tasks.tenant_id', $tenantId)
            ->whereNull('tasks.deleted_at')
            ->where(function (Builder $scoped) use ($visible): void {
                $scoped->whereIn('tasks.space_id', $visible)
                    ->orWhereExists(function ($linked) use ($visible): void {
                        $linked->from('space_links')
                            ->whereColumn('space_links.task_id', 'tasks.id')
                            ->whereIn('space_links.space_id', $visible);
                    });
            })
            ->select('tasks.id');

        $this->retainTasks($tasks, $retention);

        return $tasks;
    }

    /**
     * A comment belongs to this set of spaces if its TASK does.
     *
     * ⚠️ ONE JOIN FURTHER OUT THAN {@see byHomeOrLink()}, AND IT REUSES THAT
     * RULE RATHER THAN RESTATING IT. {@see \App\Models\Comment} has no access
     * rule of its own — a comment is readable exactly when its task is — so any
     * second opinion expressed here would be a way for the two to disagree, and
     * the disagreement that matters is the LINKED board: a task whose home
     * space is private to somebody else is still visible through a board this
     * reader shares, and its thread has to come with it.
     *
     * ⚠️ THE TASK SUBQUERY CARRIES ITS OWN TENANT SCOPE, like every other query
     * in this class. Row-level security spans every workspace the reader is in,
     * so a subquery that leant on it would be answering about the union.
     *
     * @param int $tenantId
     * @param array{completedSince?: CarbonImmutable, calendarFrom?: CarbonImmutable, calendarTo?: CarbonImmutable}|null $retention
     * @return callable(Builder, array<int, int>): Builder
     */
    private function byCommentTask(int $tenantId, ?array $retention, string $table = 'comments'): callable
    {
        $cutoff = $retention['completedSince'] ?? null;

        return static fn (Builder $query, array $spaceIds) => $query->whereExists(
            function ($task) use ($spaceIds, $tenantId, $cutoff, $table) {
                $task->from('tasks')
                    ->whereColumn('tasks.id', $table . '.task_id')
                    ->where('tasks.tenant_id', $tenantId)
                    ->where(function ($scoped) use ($spaceIds) {
                        $scoped->whereIn('tasks.space_id', $spaceIds)
                            ->orWhereExists(function ($linked) use ($spaceIds) {
                                $linked->from('space_links')
                                    ->whereColumn('space_links.task_id', 'tasks.id')
                                    ->whereIn('space_links.space_id', $spaceIds);
                            });
                    });

                if ($cutoff !== null) {
                    $task->whereNull('tasks.deleted_at')
                        ->where(function ($retained) use ($cutoff): void {
                            $retained->whereNull('tasks.completed_at')
                                ->orWhere('tasks.completed_at', '>=', $cutoff);
                        });
                }
            }
        );
    }

    /**
     * The mark to carry forward for one resource: the newest `updated_at`
     * among the rows of the page actually sent, paired with every id that
     * bears exactly that timestamp — or the previous mark unchanged when
     * nothing was sent, NEVER null-ed out just because this particular
     * answer was quiet, or the next call would read that silence as "send
     * everything again". `nextMark()` itself may still return null — see
     * {@see since()}'s call site for why a null here and an absent key in
     * the cursor's marks map must be treated as the same claim.
     *
     * `$rows` is ordered `(updated_at, id)` ascending (see {@see page()}),
     * so every row sharing the last row's timestamp is contiguous at the
     * tail of the page — a single filter on the last timestamp is enough,
     * no need to re-sort.
     *
     * ⚠️ UNIONED WITH THE PREVIOUS MARK'S IDS WHEN ITS TIMESTAMP IS THE SAME.
     * A resource that fills more than one page inside the SAME second — the
     * page's own {@see PAGE} rows all sharing a timestamp — would otherwise
     * forget the first page's ids the moment the second page's mark
     * replaces it, and `id NOT IN (:ids)` in {@see page()} would then let
     * those already-sent rows straight back through, for ever. When the
     * timestamp moved on, the old ids need no such carry: `updated_at >
     * :ts` on the NEW mark already covers everything at the old one.
     *
     * ⚠️ NEVER PARKED ON THE SECOND THAT IS STILL OPEN. The ids list excludes
     * a row "already sent at this second" — but a row sent at second S can be
     * written AGAIN inside S (a second reaction stamps the same whole-second
     * `now()` as the first), and `id NOT IN (:ids)` would then drop it for
     * ever. When the last row's second has not closed yet on the DATABASE's
     * clock (`$open`, `now()` cast to the column's precision), the mark steps
     * back one second with no ids, so the next pull re-sends that second —
     * an idempotent upsert on the phone. ponytail: a page FILLED inside the
     * open second keeps the ordinary mark, or the walk would re-read the same
     * page until the second closes; a monotonic change counter (class
     * docblock) is the real fix.
     *
     * @param Collection<int, Model> $rows the page actually sent, alive and
     *                                tombstoned rows alike
     * @param array{0: string, 1: array<int, int>}|null $previous the resource's old mark
     * @return array{0: string, 1: array<int, int>}|null
     */
    private function nextMark(Collection $rows, ?array $previous, Carbon $open, int $limit = self::PAGE, string $cursorColumn = 'updated_at'): ?array
    {
        if ($rows->isEmpty()) {
            return $previous;
        }

        /** @var Model $last */
        $last = $rows->last();
        $lastAt = $last->getAttribute($cursorColumn);

        if ($lastAt->gte($open) && $rows->count() < $limit) {
            return [$lastAt->copy()->subSecond()->toIso8601String(), []];
        }

        $timestamp = $lastAt->toIso8601String();

        $ids = $rows
            ->filter(
                fn (Model $row): bool => $row->getAttribute($cursorColumn)->toIso8601String() === $timestamp
            )
            ->map(fn (Model $row): int => (int) $row->getAttribute('id'))
            ->values()
            ->all();

        if ($previous !== null && $previous[0] === $timestamp) {
            $ids = array_values(array_unique(array_merge($previous[1], $ids)));
        }

        return [$timestamp, $ids];
    }

    /**
     * Tasks that left this workspace since the cursor, as plain task
     * tombstones — the phone already drops a `tombstones.task` id with its
     * links, labels, files and thread.
     *
     * ⚠️ A FIRST SYNC SENDS NONE AND ONLY SEEDS THE MARK: a reset client holds
     * nothing to drop. A cursor from before this table carries no mark and gets
     * every departure still retained — harmless deletes, and exactly what clears
     * a ghost left by a transfer made before this shipped. Not paged: bounded by
     * transfers inside the retention window. Not narrowed by visibility: the
     * source is a personal workspace, and an id is all it says. Never parked on
     * the still-open second, for the reason {@see nextMark()} gives.
     *
     * ⚠️ `note` READS `note_departures` — a note moved to another board — the
     * same way; the caller drops the ids the reader can still see.
     *
     * @param string $kind `task` or `note`.
     * @return array{0: int[], 1: array{0: string, 1: array<int, int>}|null}
     */
    private function departures(int $tenantId, ?SyncCursor $cursor, Carbon $open, string $kind = 'task'): array
    {
        $query = DB::table($kind . '_departures')->where('tenant_id', $tenantId);
        $mark = $cursor?->markFor($kind === 'task' ? 'departure' : $kind . '_departure');

        if ($cursor === null) {
            $latest = (clone $query)->max('departed_at');

            if ($latest === null) {
                return [[], null];
            }

            $query->where('departed_at', $latest);
        } elseif ($mark !== null) {
            [$ts, $ids] = $mark;
            $query->where(function ($q) use ($ts, $ids): void {
                $q->where('departed_at', '>', $ts)
                    ->orWhere(fn ($same) => $same->where('departed_at', $ts)->whereNotIn('id', $ids));
            });
        }

        $rows = $query->orderBy('departed_at')->orderBy('id')->get(['id', $kind . '_id as subject_id', 'departed_at']);

        if ($rows->isEmpty()) {
            return [[], $mark];
        }

        $sent = $cursor === null ? [] : $rows->map(static fn (object $r): int => (int) $r->subject_id)->unique()->values()->all();
        $lastAt = Carbon::parse($rows->last()->departed_at);

        if ($lastAt->gte($open)) {
            return [$sent, [$lastAt->copy()->subSecond()->toIso8601String(), []]];
        }

        $last = $lastAt->toIso8601String();
        $ids = $rows
            ->filter(static fn (object $r): bool => Carbon::parse($r->departed_at)->toIso8601String() === $last)
            ->map(static fn (object $r): int => (int) $r->id)
            ->values()
            ->all();

        if ($mark !== null && $mark[0] === $last) {
            $ids = array_values(array_unique(array_merge($mark[1], $ids)));
        }

        return [$sent, [$last, $ids]];
    }

    /**
     * Rows from a page whose `deleted_at` is set — this resource's tombstones.
     *
     * @param Collection<int, Model> $rows
     * @return int[]
     */
    private function deletedIds(Collection $rows): array
    {
        return $rows->whereNotNull('deleted_at')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Rows from a page that are NOT tombstones — what actually goes in the
     * resource's own array in the response.
     *
     * @param Collection<int, Model> $rows
     * @return Collection<int, Model>
     */
    private function alive(Collection $rows): Collection
    {
        return $rows->whereNull('deleted_at');
    }

    /**
     * @param Space $space
     * @return array<string, mixed>
     */
    private function spaceRow(Space $space): array
    {
        return [
            'id' => (int) $space->id,
            'name' => (string) $space->name,
            'color' => $space->color,
            // ⚠️ THE WHOLE FACE, so the offline cache holds what the served
            // page holds. A board wearing a picture that syncs as a bare glyph
            // is a board that changes appearance the moment the connection
            // does. The class is still `icon`, and still the fallback for a
            // client that knows nothing about the other two.
            // {@see \App\Services\SpaceGlyph}.
            ...SpaceGlyph::payload($space),
            'visibility' => (string) $space->visibility,
            'archived_at' => $space->archived_at?->toIso8601String(),
            'updated_at' => $space->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @param Section $section
     * @return array<string, mixed>
     */
    private function sectionRow(Section $section): array
    {
        return [
            'id' => (int) $section->id,
            'space_id' => (int) $section->space_id,
            'name' => (string) $section->name,
            'rank' => (string) $section->rank,
            'is_done_section' => (bool) $section->is_done_section,
            'wip_limit' => $section->wip_limit === null ? null : (int) $section->wip_limit,
            'color' => $section->color === null ? null : (string) $section->color,
            'description' => $section->description === null ? null : (string) $section->description,
            'updated_at' => $section->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @param Task $task
     * @return array<string, mixed>
     */
    private function taskRow(Task $task, ?object $rule = null, int $actorId = 0): array
    {
        $row = [
            'id' => (int) $task->id,
            'space_id' => (int) $task->space_id,
            'parent_task_id' => $task->parent_task_id !== null ? (int) $task->parent_task_id : null,
            'title' => (string) $task->title,
            'description' => $task->description,
            'client_token' => $task->client_token,
            'type' => (string) $task->type,
            'assigned_to' => $task->assigned_to !== null ? (int) $task->assigned_to : null,
            // ⚠️ `->format('Y-m-d')`, NOT `(string)` — Task casts these
            // `date:Y-m-d` so the model's own JSON serialisation already gets
            // this right, but reading the attribute in PHP hands back a
            // Carbon whose default __toString() is not that format. See
            // Task's own docblock on why a bare `date` cast is unsafe here.
            'start_date' => $task->start_date?->format('Y-m-d'),
            'due_date' => $task->due_date?->format('Y-m-d'),
            // ⚠️ `H:i`, WHICH IS WHAT THIS FEED HAS ALWAYS SAID IT SENDS and
            // was not sending. `due_time` is a Postgres TIME read back as
            // `09:00:00`, and the seconds are always zero because nothing in
            // this product can set them — so they were three characters of
            // noise that a client either has to trim or, as ours did, prints
            // on a card as "Friday 09:00:00". Narrowing, so a stale build in an
            // app store starts reading better rather than breaking.
            'due_time' => self::clockTime($task->due_time),
            'duration_minutes' => $task->duration_minutes,
            'priority' => (string) $task->priority,
            'completed_at' => $task->completed_at?->toIso8601String(),
            'updated_at' => $task->updated_at?->toIso8601String(),
            // ⚠️ ADDITIVE (D1, D5): a build that predates them ignores both.
            // The drawer's own shape, null when the task does not repeat.
            'recurrence' => TaskRecurrenceService::wire($rule),
            'approval_status' => $task->approval_status === null ? null : (string) $task->approval_status,
            // ⚠️ ADDITIVE (D10): My tasks' creator and created sort, group and
            // filter (`TaskSort::CREATOR`/`CREATED`, `SpaceFilters::$creator`/
            // `$created`). EPOCH SECONDS, NOT ISO 8601: 12 bytes a row against
            // 29, on a page of 500 (the B2 review's size finding).
            'created_at' => $task->created_at?->getTimestamp(),
        ];

        // ⚠️ AND THE RAISER IS LEFT OUT WHEN IT IS THE READER — most of any
        // reader's rows. Absent next to a `created_at` means "you"; `null`
        // still means nobody (the store reads it so, `store.ts`'s `applyPull`).
        $creator = $task->created_by !== null ? (int) $task->created_by : null;

        if ($creator !== $actorId) {
            $row['created_by'] = $creator;
        }

        return $row;
    }

    /**
     * One note, as the client stores it.
     *
     * ⚠️ `updated_by` AS AN ID, AND NO `created_by`. The desktop's pane and row
     * say "Last edited by …" as the web's do (`NotesScreen::noteRow()`), and the
     * name comes from the `people` directory the client already holds — a name
     * in this row would go stale without the note changing, `commentRow()`'s
     * argument. Nothing draws the creator, so it stays off the wire: a field
     * nobody draws goes stale without anybody noticing.
     *
     * ⚠️ `pinned_at` IS SENT AS AN INSTANT RATHER THAN A BOOLEAN, because that
     * is what the column is: a note pinned at nine and another at ten have an
     * order, and a `pinned` flag would throw it away on the one screen that
     * would want it back.
     *
     * @param Note $note
     * @return array<string, mixed>
     */
    private function noteRow(Note $note): array
    {
        return [
            'id' => (int) $note->id,
            'space_id' => (int) $note->space_id,
            'folder_id' => $note->folder_id !== null ? (int) $note->folder_id : null,
            'title' => (string) $note->title,
            'body' => $note->body,
            'rank' => (string) ($note->rank ?? ''),
            'pinned_at' => $note->pinned_at?->toIso8601String(),
            'updated_at' => $note->updated_at?->toIso8601String(),
            'updated_by' => $note->updated_by !== null ? (int) $note->updated_by : null,
            // ⚠️ THE NOTE'S OWN COLOUR, OR NULL — never resolved against the
            // reader's appearance default here. That default is per-READER,
            // not per-note, and this feed answers one row to every workspace
            // member; resolving it here would show one member's own pink
            // "yellow" note as pink to somebody who chose blue.
            'postit_colour' => $note->postit_colour,
            // ⚠️ THE DAY, 10 characters or null: `Note` casts `date:Y-m-d`; an instant here would
            // give an east-of-UTC device yesterday.
            'journal_day' => $note->journal_day?->format('Y-m-d'),
        ];
    }

    /**
     * One comment in a thread.
     *
     * ⚠️ THE AUTHOR IS AN ID, LIKE `assigned_to` IS. A name is a fact about a
     * person and changes without the comment changing, so it belongs in the
     * directory `/v1/people` already serves and never in a row that would then
     * be stale — the same argument the task row makes, and the reason that
     * endpoint exists at all.
     *
     * ⚠️ NULL WHEN THE ACCOUNT IS GONE, and the client draws "somebody" rather
     * than dropping the comment. What was said stays; the name goes — see
     * {@see \App\Models\Comment::author()}.
     *
     * ⚠️ `edited_at` IS SENT AND `updated_at` IS NOT. The first is a fact about
     * the comment that a reader should see — an edited comment says so — and
     * the second is this feed's own bookkeeping, which the cursor already
     * carries. A client that stored it would have two answers to "when did this
     * change" and no reason to prefer either.
     *
     * ⚠️ AND `pinned_at` IS NOT HERE. Pinning a comment is a board convention
     * this client draws nothing for; a field nobody renders is a promise this
     * API keeps for as long as old builds are in the wild.
     *
     * @param Comment $comment
     * @return array<string, mixed>
     */
    private function commentRow(Comment $comment): array
    {
        return [
            'id' => (int) $comment->id,
            'task_id' => (int) $comment->task_id,
            'user_id' => $comment->user_id !== null ? (int) $comment->user_id : null,
            'body' => (string) $comment->body,
            'created_at' => $comment->created_at?->toIso8601String(),
            'edited_at' => $comment->edited_at?->toIso8601String(),
            // Only ever true for the actor's own note, which is all they are sent.
            'personal' => $comment->isPersonal(),
            // ⚠️ RAW ROWS, IN ID ORDER — NOT A GROUPED-AND-NAMED SHAPE. D1/D3
            // of the reactions-and-menu plan: the phone groups by emoji and
            // names reactors from its own `people` table, the way
            // `drawer.ts` already names comment authors — a name baked in
            // here would be stale by the next day. `reactions` was
            // eager-loaded onto the page this row came from, in since();
            // reading it here adds no query.
            'reactions' => $comment->reactions
                ->sortBy('id')
                ->map(static fn (CommentReaction $r): array => [
                    'user_id' => (int) $r->user_id,
                    'emoji' => (string) $r->emoji,
                ])
                ->values()
                ->all(),
        ];
    }

    /**
     * One attachment, as the client LISTS it.
     *
     * ⚠️ THE SAME SIX FIELDS THE UPLOAD ENDPOINT ANSWERS WITH, plus the task
     * that carries it. A client that reads a row back off an upload and one
     * that reads it out of the feed must be looking at the same shape, or the
     * list a phone draws after attaching a file differs from the list it draws
     * after syncing — which is the kind of thing nobody notices until a filename
     * is missing from one of them.
     *
     * ⚠️ AND `storage_path` IS NOT AMONG THEM. It is where the file sits on the
     * server's disk; a client has no use for it and every reason not to be
     * told. `sha256` is out for a duller reason — nothing here verifies a
     * download yet, and a field nobody checks is a promise this API would have
     * to keep for as long as old builds are in the wild.
     *
     * ⚠️ `viewer_can_delete` IS THE WEB'S OWN RULE, COMPUTED THE SAME WAY, NOT
     * A SECOND EXPRESSION OF IT. `TaskController@show`'s `$describe` closure
     * (around line 485) answers `canEditTask($task, $actor) || uploader`, and
     * the caller of this method carries the exact same predicate rather than
     * this method re-deriving it — see {@see since()}'s own note on why the
     * batched `editableAmong()` call has to happen there, outside the map.
     *
     * ⚠️ AND `uploaded_by` ITSELF IS NEVER SENT. The client has no use for an
     * actor id it cannot name — the question it actually asks is the boolean.
     *
     * @param object $attachment A row from the query builder, not a model.
     * @param bool $viewerCanDelete Computed by the caller — see {@see since()}.
     * @return array<string, mixed>
     */
    private function attachmentRow(object $attachment, bool $viewerCanDelete, bool $noteFiles = false): array
    {
        return [
            'id' => (int) $attachment->id,
            'task_id' => $attachment->task_id === null ? null : (int) $attachment->task_id,
        ] + ($noteFiles ? ['note_id' => $attachment->note_id === null ? null : (int) $attachment->note_id] : []) + [
            // The comment that carried it in, or null for a file on the task
            // itself — so an offline thread can draw a comment's own files.
            'comment_id' => $attachment->comment_id === null ? null : (int) $attachment->comment_id,
            'filename' => (string) $attachment->filename,
            'original_name' => (string) $attachment->original_name,
            'mime_type' => $attachment->mime_type,
            'size_bytes' => (int) $attachment->size_bytes,
            // ⚠️ PARSED HERE RATHER THAN CAST BY A MODEL, because this row now
            // comes off the query builder — see the bucket above. The wire
            // shape is unchanged: the same ISO 8601 string it always sent.
            'created_at' => $attachment->created_at === null
                ? null
                : CarbonImmutable::parse($attachment->created_at)->toIso8601String(),
            'viewer_can_delete' => $viewerCanDelete,
        ];
    }

    /**
     * @param SpaceLink $link
     * @return array<string, mixed>
     */
    private function linkRow(SpaceLink $link): array
    {
        return [
            'task_id' => (int) $link->task_id,
            'space_id' => (int) $link->space_id,
            'section_id' => $link->section_id !== null ? (int) $link->section_id : null,
            'rank' => (string) $link->rank,
            'is_home' => (bool) $link->is_home,
            // ⚠️ NOT A PERMISSION, AND NOT `is_home` EITHER — the two say
            // different things about the same row and a client that had only
            // one of them could not tell them apart. `is_home` is "this is the
            // board the task was created on"; `is_listed` is "this board draws
            // it as a row of its own". A sub-task carried onto a board with its
            // parent gets `is_listed = 0`: still readable, still reachable,
            // drawn UNDER its parent and never as a card.
            // {@see \App\Services\TaskSpaceLinkService}.
            //
            // ⚠️ AND MY TASKS CANNOT BE ANSWERED WITHOUT IT. The personal half
            // of {@see \App\Services\MyTaskQuery::tasks()} is
            // `is_listed = true` AND `parent_task_id IS NULL` — the two clauses
            // "have to agree", as that query's own comment says — so a client
            // holding only the second would list every inherited sub-task on
            // the reader's own board as a top-level card.
            'is_listed' => (bool) $link->is_listed,
        ];
    }

    /**
     * @param Label $label
     * @return array<string, mixed>
     */
    private function labelRow(Label $label): array
    {
        return [
            'id' => (int) $label->id,
            'space_id' => $label->space_id !== null ? (int) $label->space_id : null,
            'name' => (string) $label->name,
            'color' => $label->color,
        ];
    }
    /**
     * A time-of-day column as `H:i`.
     *
     * ⚠️ TRIMMED RATHER THAN PARSED. This value comes back from the driver as
     * text and may be `09:00`, `09:00:00`, or `09:00:00.000000` depending on
     * how it was written; running it through a date parser to print two of its
     * own fields would invent a date to hang it on, which is exactly what
     * {@see Task}'s own docblock says not to do to this column.
     *
     * @param string|null $value
     * @return string|null
     */
    private static function clockTime(?string $value): ?string
    {
        // ⚠️ ONE ANSWER, AND IT IS NOT THIS FILE'S. This was a second, looser
        // copy of {@see CalendarChip::clockTime()}: unanchored, no range check,
        // and it returned the RAW value on a miss — so `99:99` was accepted
        // here and refused on the board, and a value the web renders as "no
        // time" was passed through verbatim to a phone. The same column read
        // two ways by one product. `ScheduleTask` now calls it as well, which
        // is what keeps the read and the write paths agreeing.
        return CalendarChip::clockTime($value);
    }

}
