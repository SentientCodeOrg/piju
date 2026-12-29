<?php

namespace App\Services;

use App\Models\Activity;
use App\Models\Attachment;
use App\Services\Ordering\TextFold;
use App\Support\Bytes;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Reclaim what a soft delete leaves behind.
 *
 * Deleting a task or a space in this product is a SOFT delete, so the rows stay
 * and — the part that actually costs something — the uploaded files stay too.
 * `TaskAttachmentService::delete()` unlinks a file when a reader removes one
 * attachment, but nothing unlinks anything when the whole task goes: the
 * `ON DELETE CASCADE` on `task_attachments.task_id` fires on a hard delete and
 * never on the delete a reader performs.
 *
 * The retention window is what a reader can still reach a deleted task through:
 * `TaskTrashService` lists the bin and restores out of it, and this class is
 * what closes the window. A deleted SPACE is different — `TaskSpaceService::
 * restore()` un-ARCHIVES a space rather than un-deleting it, so a deleted space
 * has no undo in the UI at all.
 *
 * ⚠️ TWO WAYS IN. {@see purge()} is the nightly sweep and selects by age;
 * {@see purgeTaskIds()} is the same hard delete aimed at tasks a reader named
 * on the trash screen, where the window is beside the point. Only the selection
 * differs — every guard below applies to both.
 *
 * ⚠️ FILES GO BEFORE ROWS, deliberately. The reverse order loses the only
 * record of where a file was the moment the row is gone, so a crash between the
 * two steps would strand those bytes for ever — which is the exact fault this
 * class exists to end. Files first means a crash leaves the rows in place and
 * the next run repeats the whole task; `deleteDirectory()` on an already-gone
 * directory is a no-op, so repeating is free.
 *
 * ⚠️ A WHOLE DIRECTORY per task, not one unlink per attachment row. Two uploads
 * of the same filename to the same task overwrite one file on disk but write
 * two rows, so walking rows can leave a file no row names any more. The
 * directory is `tasks/{task_id}/` and belongs to exactly one task, so removing
 * it removes those strays with everything else.
 *
 * @package App\Services
 */
class TaskPurgeService
{
    /**
     * Largest number of tasks one run will hard-delete.
     *
     * A first run on an instance that has never purged has years of deletions
     * waiting, and a nightly job is the wrong place to discover how long that
     * takes. The remainder is reported and goes in the next run.
     */
    public const DEFAULT_LIMIT = 500;

    /**
     * Largest number of `task_events` rows one purge run removes.
     *
     * ⚠️ MUCH BIGGER THAN `DEFAULT_LIMIT`, because these rows cost nothing to
     * remove: no files, no cascades to walk, no space to reclaim on disk. The
     * task purge above is bounded by the work each deletion does; this one is
     * bounded only so a first run on an instance with years of history is a
     * long job rather than an endless one.
     */
    public const EVENT_LIMIT = 50000;

    /**
     * Rows removed per statement.
     */
    private const EVENT_BATCH = 2000;

    /**
     * The rows a purge never removes, at any age.
     *
     * ⚠️ ONE ROW PER TASK AND PER BOARD, which is what makes this affordable:
     * both tables are themselves bounded by `purge()` above. What it buys is
     * that no timeline ever begins in the middle of its own story.
     */
    private const EVENTS_KEPT_FOR_EVER = [
        Activity::TYPE_CREATED,
        Activity::TYPE_SPACE_CREATED,
        // ⚠️ AND HOW SOMEBODY GOT INTO THE WORKSPACE AT ALL. Nothing else in
        // the product holds that answer: `tenant_users` says who is in NOW,
        // an `invitations` row says a link was taken and not by which door,
        // and `system_audit` records superadmin acts rather than joins. It is
        // bounded like the two above — one row per person per workspace, ever
        // — so keeping it costs the table nothing it was not already paying
        // for the roster itself.
        Activity::TYPE_MEMBER_JOINED,
    ];

    /**
     * Tables holding rows that belong to one task, keyed by their task column.
     *
     * ⚠️ Deleted EXPLICITLY rather than left to `ON DELETE CASCADE`, even
     * though every one of these carries a real cascading foreign key on MySQL.
     * Two reasons. SQLite compiles `Schema::table()->foreign()` to nothing, so
     * under the unit suite those constraints do not exist and a purge that
     * leaned on them would be green while leaving every child row behind —
     * the behaviour would be untested exactly where it is asserted. And a
     * declared foreign key is not evidence of a live one anyway; this codebase
     * has measured that gap before. The constraint stays as the backstop.
     *
     * @var array<string, string>
     */
    private const TASK_CHILD_TABLES = [
        'attachments' => 'task_id',
        'comments' => 'task_id',
        'activity' => 'task_id',
        'field_values' => 'task_id',
        'followers' => 'task_id',
        'label_task' => 'task_id',
        'mine_label_task' => 'task_id',
        'mine_flags' => 'task_id',
        'mine_links' => 'task_id',
        'alerts' => 'task_id',
        'recurrences' => 'task_id',
        // ⚠️ AND IT HAS NO FOREIGN KEY EITHER — `tasks` is not in the
        // signedness snapshot, so its migration deliberately declares none. A
        // membership row left behind names a task that no longer exists, and
        // every board query in the product joins through this table.
        'space_links' => 'task_id',
        // ⚠️ NO FOREIGN KEY EITHER, same reason: `tasks` is not in the
        // signedness snapshot, so task_time_blocks' migration deliberately
        // declares none. A soft-deleted task's blocks are excluded from reads
        // by TaskTimeBlockService's own trashed-ness filter and survive a
        // restore untouched — this sweep is what finally removes them, once
        // the task itself is beyond that.
        'time_blocks' => 'task_id',
        // ⚠️ AND THE RULES THAT MAKE THEM. A block series names its template's
        // task, carries no foreign key for the same reason the blocks do not,
        // and would otherwise outlive the work entirely — the spawner would go
        // on drawing mornings for a task nobody can open, every night, with
        // nothing on screen left to stop it. A BARE series names no task and is
        // untouched by this sweep, correctly: it is the reader's own words and
        // has nothing to do with the board being tidied.
        'time_block_recurrences' => 'task_id',
        'time_entries' => 'task_id',
    ];

    /**
     * Tables holding rows that belong to one space, keyed by their space column.
     *
     * Same reasoning as {@see self::TASK_CHILD_TABLES}. The three preference
     * tables are absent on purpose and are swept through their own services
     * below — `task_view_preferences` and `task_column_preferences` because
     * their `space_id` also holds 0, meaning "this admin's default", so neither
     * can state a foreign key; `task_view_states` because its key only exists
     * on an instance whose `task_spaces` was already there when the migration
     * ran, and a sweep that is a no-op costs one indexed delete.
     *
     * @var array<string, string>
     */
    private const SPACE_CHILD_TABLES = [
        'field_definitions' => 'space_id',
        'labels' => 'space_id',
        'alerts' => 'space_id',
        'sections' => 'space_id',
        'space_links' => 'space_id',
        'space_members' => 'space_id',
        'space_pins' => 'space_id',
        'space_teams' => 'space_id',
        // ⚠️ WHICH SCREENS THE BOARD OFFERED, and it is here rather than in
        // TaskSpaceService's soft-delete sweep BECAUSE IT IS NOT A PREFERENCE.
        // The four rows swept there are the READER's — where they were, what
        // they had filtered, how they had the columns — and a board coming back
        // out of the bin should not come back narrowed by a filter somebody set
        // a month ago. This is the board's own SHAPE, like its sections and its
        // labels, which are in this list for the same reason: a restored board
        // must come back offering the tabs it offered. {@see \App\Services\SpaceTabs}.
        // ⚠️ AND THE BOARD'S PUBLIC ADDRESS GOES WITH THE BOARD. Deleting a
        // space with a live publication would leave a link whose fetch
        // resolves a row naming nothing — answered as a 404 by
        // SpacePublication::resolve(), which re-reads the space, but the row
        // has no business surviving what it publishes.
        'published_spaces' => 'space_id',
        // A board's death takes down every public address on it — the note
        // pages and the folder pages alike — without the sweep having to join
        // through `notes` to find them. A public link outliving the thing it
        // publishes is the exact failure this feature can have.
        'published_notes' => 'space_id',
        // The backlinks index is derived from bodies that die with the board.
        'note_links' => 'space_id',
        'space_tabs' => 'space_id',
        // A board's shelves; its notes are swept by purgeNoteIds() first.
        'note_folders' => 'space_id',
        // ⚠️ THE BOARD'S OWN HISTORY, which nothing else reaches. A task-keyed
        // event goes with its task through the foreign key; a BOARD row —
        // created, renamed, a grant, a note — carries `task_id` NULL and no
        // foreign key on `space_id` at all (deliberately: it has to outlive
        // every task on the board). Without this line those rows survive the
        // space itself, invisible to every reader because the space is gone,
        // and sit in the table until the retention sweep finds them a year
        // later — while this method reports the space fully reclaimed.
        'activity' => 'space_id',
    ];

    /**
     * Rows that go WITH the person, keyed by the column naming them.
     *
     * ⚠️ THIS TABLE IS THE `ON DELETE CASCADE` HALF OF THE FORTY-FOUR FOREIGN
     * KEYS `admins` carries into this module, written out so it survives them.
     * Unit 9 of the PiJu Phase 0 plan drops those constraints — a package
     * cannot ship a foreign key to a table its host may not have — and from
     * that moment this list is the only thing deleting these rows.
     *
     * ⚠️ IT WAS READ OFF THE LIVE SCHEMA, NOT OFF THE MIGRATIONS. This
     * repository has measured the gap between the two before, and the delete
     * rules in particular are invisible in a `Schema::create()` that never ran:
     *
     *   SELECT rc.TABLE_NAME, kcu.COLUMN_NAME, rc.DELETE_RULE
     *   FROM information_schema.REFERENTIAL_CONSTRAINTS rc
     *   JOIN information_schema.KEY_COLUMN_USAGE kcu
     *     ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
     *   WHERE rc.REFERENCED_TABLE_NAME = 'users' AND rc.TABLE_NAME LIKE 'task%';
     *
     * @var array<string, string>
     */
    /**
     * ⚠️ PUBLIC BECAUSE THE ERASURE'S PROOF READS IT. {@see \App\Services\AccountDeletion::prove()}
     * asserts that nothing of the person survives, and a proof written against
     * its own second copy of this list would go stale the first time a table
     * was added here — which is the direction that passes for the wrong reason.
     *
     * @var array<string, string>
     */
    public const USER_OWNED_TABLES = [
        'activity_reads' => 'user_id',
        // Revoked at Apple first — AccountDeletion::erase() reads them before this sweep.
        'apple_grants' => 'user_id',
        'board_preferences' => 'user_id',
        'calendar_feeds' => 'user_id',
        'calendar_preferences' => 'user_id',
        'calendar_subscriptions' => 'user_id',
        'column_preferences' => 'user_id',
        'comment_reactions' => 'user_id',
        'compose_preferences' => 'user_id',
        'day_closes' => 'user_id',
        'day_priorities' => 'user_id',
        'digest_log' => 'user_id',
        'focus_preferences' => 'user_id',
        'followers' => 'user_id',
        'goal_preferences' => 'user_id',
        'habit_checkins' => 'user_id',
        'habit_quotes' => 'user_id',
        'habit_preferences' => 'user_id',
        'habit_reminder_sends' => 'user_id',
        'habit_reward_entries' => 'user_id',
        'habits' => 'user_id',
        'google_accounts' => 'user_id',
        'home_preferences' => 'user_id',
        'home_space_cards' => 'user_id',
        'mail_messages' => 'user_id',
        'mail_tokens' => 'user_id',
        'mine_label_task' => 'user_id',
        'mine_flags' => 'user_id',
        'mine_links' => 'user_id',
        'alert_batches' => 'user_id',
        'alerts' => 'user_id',
        'preferences' => 'user_id',
        // ⚠️ AN ERASED ACCOUNT MUST NOT LEAVE A PUBLIC PAGE STANDING. The
        // published board is rendered AS this person — it is their access
        // the visitor is reading through — so a row that outlived them
        // would be an address pointing at a reader who no longer exists.
        'published_spaces' => 'user_id',
        // A publication is a thing a person did, and an erased account must
        // not leave a live public page behind.
        'published_notes' => 'user_id',
        'push_devices' => 'user_id',
        'saved_views' => 'user_id',
        'sessions' => 'user_id',
        'space_members' => 'user_id',
        'space_pins' => 'user_id',
        'subscription_events' => 'user_id',
        'time_block_recurrences' => 'user_id',
        'time_blocks' => 'user_id',
        'time_runs' => 'user_id',
        'view_preferences' => 'user_id',
        'view_states' => 'user_id',
        'week_closes' => 'user_id',
        'week_intentions' => 'user_id',
    ];

    /**
     * Rows that hang off an OWNED row rather than off the person, keyed by the
     * owned table that reaches them.
     *
     * ⚠️ `google_calendars` AND `google_events` NAME NO PERSON AT ALL. They
     * carry `account_id`, and `google_accounts` is what carries `user_id` — so
     * a sweep that reads person-columns cannot see them, the guard below cannot
     * miss them (they have nothing to match on), and deleting the account row
     * leaves every event of theirs in the table keyed to an id nothing points
     * at. Measured against the schema, this is the only such chain: every other
     * child of an owned row carries `user_id` of its own.
     *
     * ⚠️ AND THE CHILDREN GO FIRST. The parent's ids are what finds them.
     *
     * ⚠️ BELT-AND-BRACES SINCE 2026-09-07, AND KEPT ON PURPOSE. Both children
     * now carry a cascading foreign key up to `google_accounts` — see
     * 2026_09_07_140000_a_cached_meeting_cannot_outlive_the_account_it_came_from
     * — so the rows go with the account whether this chain names them or not.
     * It stays for three reasons. A deploy checks the code out and THEN
     * migrates, so this has to keep working against a schema without those
     * constraints. These explicit deletes are what put `google_calendars` and
     * `google_events` in the counts {@see purgeUser()} returns and
     * `piju:erase-account` prints; a cascade removes them silently, and an
     * erasure that said nothing about them would be less legible, not more
     * correct. And this is where the intent is written down: the two tables
     * name no person, so no guard walking the schema can see them.
     *
     * @var array<string, array{key: string, children: array<string, string>}>
     */
    private const OWNED_CHAINS = [
        'google_accounts' => [
            'key' => 'id',
            'children' => [
                'google_events' => 'account_id',
                'google_calendars' => 'account_id',
            ],
        ],
    ];

    /**
     * Columns that merely NAME the person, and must outlive them.
     *
     * ⚠️ THE `ON DELETE SET NULL` HALF, and the reason it is not the list
     * above. "Who created this board", "who completed this task", "who wrote
     * this comment" are facts about work that happened; deleting the rows would
     * delete the work, and leaving the id would point at nobody. Nulling is the
     * only honest third answer, and it is what the schema has always done.
     *
     * ⚠️ THREE TABLES APPEAR IN BOTH LISTS — `task_saved_views`,
     * `task_space_members` and `task_time_entries` — because one column owns
     * the row and another only signs it. A saved view belongs to its reader
     * (`user_id`, gone) and remembers who first wrote it (`created_by`,
     * nulled). Order matters: the owned rows go first, so the nulling does not
     * touch rows that are about to be deleted anyway.
     *
     * ⚠️ PUBLIC FOR THE REASON {@see USER_OWNED_TABLES} IS. The erasure's proof
     * reads both lists — a nulling that did not happen leaves the deleted
     * person's id in a column, which is precisely as much of a survival as a
     * row is, and a proof that looked only at the owned tables passed sixteen
     * tasks still signed by an account that no longer existed.
     *
     * @var array<string, array<int, string>>
     */
    public const USER_NAMED_COLUMNS = [
        'tasks' => ['assigned_to', 'completed_by', 'created_by', 'deleted_by', 'updated_by'],
        'attachments' => ['uploaded_by'],
        'comments' => ['user_id', 'pinned_by'],
        'activity' => ['user_id'],
        'dependencies' => ['created_by'],
        'field_definitions' => ['created_by'],
        'field_values' => ['updated_by'],
        'labels' => ['created_by'],
        'note_folders' => ['created_by'],
        'note_templates' => ['created_by', 'updated_by'],
        'note_versions' => ['written_by'],
        'notes' => ['created_by', 'deleted_by', 'updated_by'],
        'recurrences' => ['created_by'],
        'saved_views' => ['created_by'],
        'sections' => ['created_by', 'updated_by'],
        'space_links' => ['linked_by'],
        'space_members' => ['created_by'],
        'space_tabs' => ['updated_by'],
        'space_teams' => ['created_by'],
        'space_templates' => ['created_by', 'updated_by'],
        'spaces' => ['created_by', 'deleted_by', 'demo_user_id', 'owner_user_id', 'personal_user_id', 'updated_by'],
        'teams' => ['created_by'],
        'tenants' => ['personal_for_user_id'],
        // ⚠️ `user_id` TOO SINCE 2026-10-16. Hours used to REFUSE the deletion
        // ("a timesheet cannot say work happened with nobody having done it");
        // App Store 5.1.1(v) needs every account deletable, so the owner chose
        // to keep the hours and take the name off. A null reads "Former member".
        'time_entries' => ['created_by', 'deleted_by', 'updated_by', 'user_id'],
    ];

    /**
     * jsonb columns that name a person — `activity.payload`, in three shapes
     * ({@see namedInPayload()}): the follower and grant rows' `user_id` and
     * `name` ({@see TaskEventRecorder::follower()}, `spaceMember()`), an
     * assignment's `to`/`from`, and an emailed task's `from`/`from_name` when
     * the sender is the person. Nulling `activity.user_id` above erased the
     * ACTOR and left the person the row was about; those keys go, and the
     * sentence falls back to "somebody".
     *
     * ⚠️ PUBLIC FOR THE REASON {@see USER_NAMED_COLUMNS} IS: the erasure spans
     * the workspaces these payloads name the person in, then proves none does.
     *
     * @var array<string, string>
     */
    public const USER_NAMED_PAYLOADS = ['activity' => 'payload'];

    /**
     * Narrow `$query` to the rows whose `$column` payload names this person —
     * the purge's, the span's and the proof's one predicate. The keys are
     * `activity`'s, the only table {@see USER_NAMED_PAYLOADS} lists.
     *
     * @template T of \Illuminate\Database\Query\Builder
     * @param T $query
     * @param string $column
     * @param int $userId
     * @param string|null $email Their address, for the emailed-task rows.
     * @return T
     */
    public static function namedInPayload($query, string $column, int $userId, ?string $email)
    {
        $id = (string) $userId;

        return $query->where(static function ($named) use ($column, $id, $email): void {
            $named->whereRaw("{$column}->>'user_id' = ?", [$id])
                ->orWhere(static fn ($hands) => $hands->whereIn('event_type', [Activity::TYPE_ASSIGNED, Activity::TYPE_UNASSIGNED])
                    ->whereRaw("({$column}->>'to' = ? or {$column}->>'from' = ?)", [$id, $id]));

            if ($email !== null && $email !== '') {
                $named->orWhere(static fn ($mail) => $mail->where('event_type', Activity::TYPE_EMAIL_INBOUND)
                    ->whereRaw(TextFold::sql("{$column}->>'from'") . ' = ?', [TextFold::fold($email)]));
            }
        });
    }

    /**
     * Person-columns this sweep deliberately does not touch, and why.
     *
     * ⚠️ THE LIST EXISTS SO THE GUARD CAN BE TOTAL. `PurgeMapGuardTest` walks
     * every bigint column in the schema that names a person and fails the build
     * unless it is in one of the two maps above, cascaded from `users` by a
     * foreign key, or here with a reason. A table added tomorrow is therefore
     * a red test rather than a row that outlives the person who made it — which
     * is the failure this whole class is written against, and the one that had
     * already happened to twenty columns by the time this was written.
     *
     * @var array<string, string>
     */
    public const KEPT_COLUMNS = [
        'ai_usage.user_id' => 'The workspace\'s spend, not the person\'s content. '
            . 'It is what /system/ai-usage and the tenant cap are computed from, the column is NOT NULL, '
            . 'and a bill that changes when somebody leaves is a bill nobody can reconcile.',
        // ⚠️ THE RECORD OF THE DELETION MUST OUTLIVE THE DELETION, which is
        // the only reason this table exists. Both columns are dangling ids on
        // purpose — see the migration — and the commonest entry in the log
        // names an account that had already gone when the row was written.
        'system_audit.actor_user_id' => 'Who did it. An audit entry whose actor is nulled when '
            . 'that superadmin is later erased says an act happened with nobody having done it — '
            . 'the same reason tenant_users.suspended_by is a dangling id, one floor up.',
        'system_audit.subject_user_id' => 'Whom it was done TO, and for the commonest act here — '
            . 'erasing an account across every workspace — the row is written AFTER that person '
            . 'has gone. Erasing the record of an erasure is the one outcome this table exists to '
            . 'prevent; the label beside it is a copy for the same reason, never a join.',
        // ⚠️ THE REPORT OUTLIVES THE PERSON. Email and name are copies taken
        // at submit time; nulling the id would leave a report nobody filed.
        'bug_reports.reporter_user_id' => 'The report outlives the person; email and name are '
            . 'copies taken at submit. Cascading would erase the bug with the account.',
        'bug_reports.resolved_by_user_id' => 'Who resolved it. A dangling id is fine — losing '
            . 'the record of who closed a report with the superadmin would be worse.',
        // ⚠️ A DANGLING ID ON PURPOSE, and the migration that made the column
        // says so in as many words: "Not a foreign key: the admin who suspended
        // somebody may themselves be removed later, and losing the record of
        // the act with them would be worse than a dangling id."
        // See 2026_09_02_170000_organisation_lifecycle_and_suspension.php.
        'tenant_users.suspended_by' => 'The record of an act done TO somebody else. Nulling it leaves a '
            . 'still-suspended person with nobody having suspended them, which the migration that '
            . 'added the column rejects explicitly in favour of the dangling id.',
    ];

    /**
     * Whether {@see purgeUser()} has already swept the orphaned chain children.
     *
     * ⚠️ ONE PER INSTANCE, WHICH IS ONE PER ERASURE. The span calls that method
     * once per workspace; this sweep answers about tables that have no
     * workspace, so the second call onwards is pure re-scan.
     *
     * @var bool
     */
    private bool $sweptChains = false;

    /**
     * Tables confirmed present, resolved once per run.
     *
     * `Schema::hasTable()` queries the information_schema every call and is not
     * memoised, so asking per delete meant sixteen round-trips per purged space
     * about a schema that cannot change mid-run.
     *
     * @var array<string, bool>|null
     */
    private ?array $tablesPresent = null;

    /**
     * Columns confirmed present, resolved once per run. See {@see $tablesPresent}.
     *
     * @var array<string, bool>
     */
    private array $columnsPresent = [];

    /**
     * @param ViewPreference $preferences
     * @param ColumnPreference $columns
     * @param ViewState $states
     * @param TaskSavedViewService $savedViews
     */
    public function __construct(
        private readonly ViewPreference $preferences,
        private readonly ColumnPreference $columns,
        private readonly ViewState $states,
        private readonly TaskSavedViewService $savedViews
    ) {
    }

    /**
     * Hard-delete everything soft-deleted longer ago than the retention window.
     *
     * @param int $retentionDays Days a soft-deleted row is kept before purging.
     * @param bool $testMode Report what would go without deleting anything.
     * @param int $limit Largest number of tasks to purge in this run.
     * @return array{
     *     log: array<int, string>,
     *     spaces: int,
     *     tasks: int,
     *     notes: int,
     *     files: int,
     *     bytes: int,
     *     skipped: int,
     *     remaining: int,
     *     errors: int
     * }
     */
    public function purge(
        int $retentionDays,
        bool $testMode = false,
        int $limit = self::DEFAULT_LIMIT
    ): array {
        $retentionDays = max(1, $retentionDays);
        $limit = max(1, $limit);
        $cutoff = now()->subDays($retentionDays);

        $result = [
            'log' => [],
            'spaces' => 0,
            'tasks' => 0,
            'notes' => 0,
            'files' => 0,
            'bytes' => 0,
            'skipped' => 0,
            'remaining' => 0,
            'errors' => 0,
        ];

        $result['log'][] = sprintf(
            'Retention %d day(s): purging anything deleted before %s.',
            $retentionDays,
            $cutoff->format('Y-m-d H:i')
        );

        $this->tablesPresent = null;

        // ⚠️ ONE BUDGET ACROSS BOTH PASSES. The limit exists because a first run
        // on an instance that has never purged has years of deletions waiting —
        // and a deleted SPACE carries its whole task tree, so it is the pass
        // most likely to be enormous. Bounding only the task pass left the
        // option's promise ("largest number of tasks to purge in this run")
        // untrue on exactly the path it was written for.
        $budget = $limit;

        $spentOnSpaces = $this->purgeSpaces($cutoff, $testMode, $budget, $result);
        $budget -= $spentOnSpaces;

        if ($budget > 0) {
            $this->purgeTasks($cutoff, $testMode, $budget, $result);
        } elseif ($result['remaining'] === 0) {
            // Say so rather than let a run that spent everything on spaces look
            // like a run that found no deleted tasks.
            $result['remaining'] = $this->dueTaskCount($cutoff);

            if ($result['remaining'] > 0) {
                $result['log'][] = sprintf(
                    'Task pass skipped: the run limit (%d) was spent on spaces; %d deleted task(s) still due.',
                    $limit,
                    $result['remaining']
                );
            }
        }

        // Notes have no files and no children, so they take what the tasks left.
        $budget -= $result['tasks'] - $spentOnSpaces;

        if ($budget > 0) {
            $this->purgeNotes($cutoff, $testMode, $budget, $result);
        }

        // A departure is a tombstone too, and ages out with the same window:
        // past it a cursor is too old to be answered incrementally anyway.
        if (!$testMode) {
            DB::table('task_departures')->where('departed_at', '<', $cutoff)->delete();
            DB::table('note_departures')->where('departed_at', '<', $cutoff)->delete();
        }

        return $result;
    }

    // ------------------------------------------------------- named tasks

    /**
     * Hard-delete a named set of tasks that are already in the bin, now.
     *
     * The retention window is what the nightly sweep waits for. This is the
     * path taken by a reader who does not want to wait — "delete permanently"
     * and "empty the trash" on the trash screen. Everything else is identical
     * and deliberately so: the same live-child guard, the same files-before-rows
     * order, the same refusal to delete a row whose bytes are still on disk.
     *
     * ⚠️ IT DECIDES NOTHING ABOUT WHO MAY CALL IT, and it takes no `$actorId`
     * on purpose — {@see TaskQueryScopeTest} exempts this whole class from the
     * visibility scope precisely because nothing in it has a reader to scope
     * against. The permission is asserted by {@see TaskTrashService}, which is
     * its only caller from a request.
     *
     * ⚠️ ONLY WHAT IS ALREADY SOFT-DELETED. A live id in the set is dropped
     * rather than purged: `tasks.id` is not a capability, and a live task
     * hard-deleted through the bin would be a delete with no undo at all —
     * not even the window.
     *
     * ⚠️ `tasks` AND `purged_ids` COUNT DIFFERENT THINGS, and a caller that
     * confuses them ships a lie. `tasks` is every row hard-deleted, descendants
     * included — three for a parent with two sub-tasks. `purged_ids` is the
     * subset of the ids the CALLER NAMED that actually went, which is what a
     * screen showing one row per deleted subtree has to count. They are equal
     * only when nothing named here has a sub-task, which is why reading `tasks`
     * as "rows removed" looks right in a test and drifts in production.
     *
     * ⚠️ A NAMED ID CAN BE ABSENT FROM `purged_ids` WHILE `tasks` IS NON-ZERO.
     * {@see withoutAncestorsOfSurvivors()} holds back a task with a live
     * sub-task under it *and every ancestor of it*, so a delete can take a
     * sibling branch and leave the task the reader actually clicked exactly
     * where it was.
     *
     * @param array<int, int> $taskIds Tops of deleted subtrees, normally. Their
     *        still-deleted descendants are pulled in here.
     * @return array{
     *     log: array<int, string>,
     *     spaces: int,
     *     tasks: int,
     *     purged_ids: array<int, int>,
     *     files: int,
     *     bytes: int,
     *     skipped: int,
     *     remaining: int,
     *     errors: int
     * }
     */
    public function purgeTaskIds(array $taskIds): array
    {
        $result = [
            'log' => [],
            'spaces' => 0,
            'tasks' => 0,
            'purged_ids' => [],
            'files' => 0,
            'bytes' => 0,
            'skipped' => 0,
            'remaining' => 0,
            'errors' => 0,
        ];

        $this->tablesPresent = null;

        $ids = array_values(array_filter(
            array_unique(array_map('intval', $taskIds)),
            fn (int $id): bool => $id > 0
        ));

        if ($ids === []) {
            return $result;
        }

        $ids = $this->deletedAmong($ids);

        if ($ids === []) {
            return $result;
        }

        // ⚠️ THE WHOLE DELETED SUBTREE, cutoff or no cutoff. `fk_tasks_parent`
        // cascades, so a descendant left out is one whose row the delete takes
        // anyway and whose FILES nothing would ever reclaim — the orphan this
        // class exists to prevent.
        $candidates = $this->withDueDescendants($ids, null);

        $purgeable = $this->withoutAncestorsOfSurvivors($candidates);
        $result['skipped'] = count($candidates) - count($purgeable);

        if ($result['skipped'] > 0) {
            $result['log'][] = sprintf(
                '%d task(s) held back: a live sub-task sits under them and fk_tasks_parent would cascade it away.',
                $result['skipped']
            );
        }

        if ($purgeable === []) {
            return $result;
        }

        $reclaimed = $this->reclaimFiles($purgeable, false, $result);

        // Same rule as the sweep: a row is only removed once its bytes are
        // confirmed gone, because after the row nothing can name them.
        $clean = array_values(array_diff($purgeable, $reclaimed['stuck']));

        if ($reclaimed['stuck'] !== []) {
            $result['skipped'] += count($reclaimed['stuck']);
            $result['log'][] = sprintf(
                '%d task(s) kept: their files could not be removed, so their rows stay to name them.',
                count($reclaimed['stuck'])
            );
        }

        if ($clean !== []) {
            try {
                $this->deleteTaskRows($clean);
            } catch (Throwable $e) {
                $result['errors']++;
                $result['log'][] = 'Tasks could not be purged: ' . $e->getMessage();

                return $result;
            }
        }

        $result['tasks'] = count($clean);
        // ⚠️ Intersected with the ids that came IN, not with $candidates: the
        // caller needs to know which of ITS rows went, and $clean is full of
        // descendants it never named.
        $result['purged_ids'] = array_values(array_intersect($ids, $clean));

        return $result;
    }

    /**
     * Which of the given ids are soft-deleted right now.
     *
     * @param array<int, int> $ids
     * @return array<int, int>
     */
    private function deletedAmong(array $ids): array
    {
        $found = [];

        foreach (array_chunk($ids, 200) as $chunk) {
            $rows = DB::table('tasks')
                ->whereIn('id', $chunk)
                ->whereNotNull('deleted_at')
                ->pluck('id')
                ->all();

            foreach ($rows as $id) {
                $found[] = (int) $id;
            }
        }

        return $found;
    }

    /**
     * How many soft-deleted tasks are past the cutoff.
     *
     * @param \Illuminate\Support\Carbon $cutoff
     * @return int
     */
    private function dueTaskCount($cutoff): int
    {
        return (int) DB::table('tasks')
            ->whereNotNull('deleted_at')
            ->where('deleted_at', '<', $cutoff)
            ->count();
    }

    // ------------------------------------------------------------------ notes

    /**
     * Hard-delete notes that are already in the bin, now.
     *
     * Like {@see purgeTaskIds()} it takes no actor: the permission is asserted
     * by {@see TaskTrashService}. A live id is dropped, not purged. Its files
     * are settled first ({@see settleNoteFiles()}); then its rows: its labels,
     * the backlinks it writes AND the ones pointing at it, and its public link.
     *
     * @param array<int, int> $noteIds
     * @param bool $onlyDeleted False for a space purge, where the board is gone
     *        and so is every note on it, live or not.
     * @return array{notes: int, purged_ids: array<int, int>, stuck: array<int, int>}
     */
    public function purgeNoteIds(array $noteIds, bool $onlyDeleted = true): array
    {
        $ids = [];

        foreach (array_chunk(array_values(array_unique(array_map('intval', $noteIds))), 200) as $chunk) {
            $ids = array_merge($ids, DB::table('notes')
                ->whereIn('id', $chunk)
                ->when($onlyDeleted, fn ($q) => $q->whereNotNull('deleted_at'))
                ->pluck('id')->map(fn ($id) => (int) $id)->all());
        }

        if ($ids === []) {
            return ['notes' => 0, 'purged_ids' => [], 'stuck' => []];
        }

        // ⚠️ FILES FIRST, ROWS ONLY AFTER. A note whose file could not be
        // removed keeps its rows for the next run, so something still names
        // the bytes.
        $stuck = $this->settleNoteFiles($ids);
        $ids = array_values(array_diff($ids, $stuck));

        if ($ids === []) {
            return ['notes' => 0, 'purged_ids' => [], 'stuck' => $stuck];
        }

        DB::transaction(function () use ($ids) {
            $this->deleteWhereIn('label_note', 'note_id', $ids);
            $this->deleteWhereIn('note_links', 'from_note_id', $ids);
            $this->deleteWhereIn('note_links', 'to_note_id', $ids);
            $this->deleteWhereIn('published_notes', 'note_id', $ids);
            $this->deleteWhereIn('note_versions', 'note_id', $ids);
            $this->deleteWhereIn('notes', 'id', $ids);
        });

        return ['notes' => count($ids), 'purged_ids' => $ids, 'stuck' => $stuck];
    }

    /**
     * The retention pass for notes, on whatever budget the tasks left.
     *
     * @param array<string, mixed> $result
     */
    private function purgeNotes($cutoff, bool $testMode, int $budget, array &$result): void
    {
        $due = DB::table('notes')->whereNotNull('deleted_at')->where('deleted_at', '<', $cutoff);

        $ids = (clone $due)->orderBy('deleted_at')->orderBy('id')->limit($budget)->pluck('id')
            ->map(fn ($id) => (int) $id)->all();

        if ($ids === []) {
            return;
        }

        try {
            $purged = $testMode ? ['notes' => count($ids), 'stuck' => []] : $this->purgeNoteIds($ids);
            $count = $purged['notes'];

            if ($purged['stuck'] !== []) {
                $result['errors']++;
                $result['log'][] = sprintf(
                    '%d note(s) kept: their files could not be removed, so their rows stay to name them.',
                    count($purged['stuck'])
                );
            }
        } catch (Throwable $e) {
            $result['errors']++;
            $result['log'][] = 'Notes could not be purged: ' . $e->getMessage();

            return;
        }

        $result['notes'] += $count;
        $result['remaining'] += max(0, (clone $due)->count() - $count);
        $result['log'][] = sprintf('%s %d deleted note(s).', $testMode ? 'Would purge' : 'Purged', $count);
    }

    // ----------------------------------------------------------------- spaces

    /**
     * Hard-delete spaces soft-deleted before the cutoff.
     *
     * A deleted space keeps its tasks — `TaskSpaceService::delete()` says so
     * explicitly, and the FK cascade that would remove them fires only on the
     * hard delete performed here. Those tasks are not themselves soft-deleted,
     * so the task pass below never sees them; without this pass their files
     * would be the one category the purge never reclaims.
     *
     * @param \Illuminate\Support\Carbon $cutoff
     * @param bool $testMode
     * @param int $budget Tasks this pass may account for before stopping.
     * @param array{log: array<int, string>, spaces: int, tasks: int, files: int, bytes: int, skipped: int, remaining: int, errors: int} $result
     * @return int Tasks accounted for, to subtract from the run's budget.
     */
    private function purgeSpaces($cutoff, bool $testMode, int $budget, array &$result): int
    {
        if ($budget <= 0) {
            return 0;
        }

        $spaceIds = DB::table('spaces')
            ->whereNotNull('deleted_at')
            ->where('deleted_at', '<', $cutoff)
            ->orderBy('deleted_at')
            // ⚠️ AND THE ID, BECAUSE A BUDGETED LIST NEEDS A TOTAL ORDER. See
            // the note on the task query below: `deleted_at` alone does not
            // determine the sequence, and everything here is cut off by a
            // limit.
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($spaceIds === []) {
            return 0;
        }

        $spent = 0;

        foreach ($spaceIds as $index => $spaceId) {
            if ($spent >= $budget) {
                $result['log'][] = sprintf(
                    '%d more deleted space(s) are due and were not touched this run (limit reached).',
                    count($spaceIds) - $index
                );

                break;
            }

            // ⚠️ Collected BEFORE the space goes: the cascade takes the tasks
            // with it, and after that nothing can say which directories were
            // theirs.
            $taskIds = DB::table('tasks')
                ->where('space_id', $spaceId)
                ->orderBy('id')
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $reclaimed = $this->reclaimFiles($taskIds, $testMode, $result);

            if (!$testMode) {
                // ⚠️ A space is all-or-nothing: its row cannot go while any of
                // its tasks still holds files, because the FK cascade would take
                // those tasks with it and leave the bytes with nothing naming
                // them. One stuck directory postpones the whole space to the
                // next run, which is the recoverable outcome.
                if ($reclaimed['stuck'] !== []) {
                    $result['log'][] = sprintf(
                        'Space #%d kept: %d task directory/ies could not be removed.',
                        $spaceId,
                        count($reclaimed['stuck'])
                    );

                    $spent += count($taskIds);

                    continue;
                }

                try {
                    $this->deleteTaskRows($taskIds);

                    $notes = $this->purgeNoteIds(
                        DB::table('notes')->where('space_id', $spaceId)->pluck('id')->all(),
                        false
                    );

                    // ⚠️ THE SPACE WAITS FOR ITS NOTES' FILES, as it waits
                    // for its tasks': its row cannot go while a note still
                    // names bytes on disk.
                    if ($notes['stuck'] !== []) {
                        $result['errors']++;
                        $result['log'][] = sprintf(
                            'Space #%d kept: %d note(s) hold files that could not be removed.',
                            $spaceId,
                            count($notes['stuck'])
                        );
                        $spent += count($taskIds);

                        continue;
                    }

                    foreach (self::SPACE_CHILD_TABLES as $table => $column) {
                        $this->deleteWhereIn($table, $column, [$spaceId]);
                    }

                    DB::table('spaces')->where('id', $spaceId)->delete();
                    $this->preferences->forgetSpace($spaceId);
                    // ⚠️ AND THE OTHER THREE. Only the view preference was
                    // swept here, so a hard-purged board left its column
                    // arrangement behind for the life of the instance —
                    // cosmetic, because ids are never reused and every
                    // resolver falls back, but it is a row per reader per
                    // purged board that nothing was ever going to collect.
                    //
                    // ⚠️ A PREFERENCE TABLE ADDED WITHOUT A LINE HERE LEAKS
                    // QUIETLY, and it has happened once already. Whatever is
                    // swept here is swept in TaskSpaceService too — that is the
                    // soft delete, this is the purge, and neither covers the
                    // other.
                    $this->columns->forgetSpace($spaceId);
                    $this->states->forgetSpace($spaceId);
                    $this->savedViews->forgetSpace($spaceId);
                } catch (Throwable $e) {
                    $result['errors']++;
                    $result['log'][] = sprintf('Space #%d could not be purged: %s', $spaceId, $e->getMessage());
                    $spent += count($taskIds);

                    continue;
                }
            }

            $spent += count($taskIds);
            $result['spaces']++;
            $result['tasks'] += count($taskIds);
            $result['log'][] = sprintf(
                '%s space #%d with %d task(s), %d file(s), %s.',
                $testMode ? 'Would purge' : 'Purged',
                $spaceId,
                count($taskIds),
                $reclaimed['files'],
                Bytes::human($reclaimed['bytes'])
            );
        }

        return $spent;
    }

    // ------------------------------------------------------------------ tasks

    /**
     * Hard-delete tasks soft-deleted before the cutoff.
     *
     * @param \Illuminate\Support\Carbon $cutoff
     * @param bool $testMode
     * @param int $limit
     * @param array{log: array<int, string>, spaces: int, tasks: int, files: int, bytes: int, skipped: int, remaining: int, errors: int} $result
     * @return void
     */
    private function purgeTasks($cutoff, bool $testMode, int $limit, array &$result): void
    {
        $total = $this->dueTaskCount($cutoff);

        if ($total === 0) {
            return;
        }

        // ⚠️ THE LIVE-CHILD EXCLUSION IS IN THE QUERY, not only in the pass
        // below. Held-back tasks are old by definition, so ordering by
        // `deleted_at` puts them at the front of every future run: filtering
        // them out only after selection let them occupy a slot for ever, and
        // once `$limit` of them existed the purge selected the same set every
        // run, reclaimed nothing, and still exited 0.
        $candidates = DB::table('tasks')
            ->whereNotNull('deleted_at')
            ->where('deleted_at', '<', $cutoff)
            ->whereNotExists(function ($query) {
                $query->select(DB::raw(1))
                    ->from('tasks as child')
                    ->whereColumn('child.parent_task_id', 'tasks.id')
                    ->whereNull('child.deleted_at');
            })
            ->orderBy('deleted_at')
            // ⚠️ AND THE ID, BECAUSE THIS IS A BUDGETED LIST AND `deleted_at`
            // ALONE DOES NOT DETERMINE THE SEQUENCE. Deleting a board, or a
            // parent and its sub-tasks, stamps one instant on every row — so
            // with a budget of 1 Postgres was free to return the CHILD, whose
            // "due descendants come too" step adds nothing, and the parent
            // waited for the next run. That is the exact failure the descendant
            // pull-in exists to prevent: the parent's delete cascades through
            // `fk_tasks_parent` and hard-deletes the child WITHOUT reclaiming
            // its files. It surfaced as one test failing about one run in
            // three, which is what an ordering that is not a total order
            // always looks like — see AGENTS.md's rule for the paged lists in
            // /system, which is the same rule.
            ->orderBy('id')
            ->limit($limit)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        // ⚠️ THE DUE DESCENDANTS COME TOO. `fk_tasks_parent` cascades, so
        // hard-deleting a parent removes any sub-task the run limit happened to
        // cut off — and that sub-task's files were never reclaimed, because
        // reclaimFiles only walks this set. Pulling the whole due subtree in is
        // what keeps the cascade from creating the orphans this class exists to
        // prevent.
        $candidates = $this->withDueDescendants($candidates, $cutoff);

        $result['remaining'] = max(0, $total - count($candidates));

        $purgeable = $this->withoutAncestorsOfSurvivors($candidates);
        $result['skipped'] = count($candidates) - count($purgeable);

        if ($result['skipped'] > 0) {
            // Loud, because this is data that should not exist: it means a
            // still-live sub-task is hanging under a deleted parent, which
            // TaskService::delete() cannot produce.
            $result['log'][] = sprintf(
                '%d task(s) held back: a live sub-task sits under them and fk_tasks_parent would cascade it away.',
                $result['skipped']
            );
        }

        if ($purgeable === []) {
            return;
        }

        $reclaimed = $this->reclaimFiles($purgeable, $testMode, $result);

        // ⚠️ ONLY TASKS WHOSE FILES ARE CONFIRMED GONE. reclaimFiles reports a
        // failure rather than throwing — `deleteDirectory()` returns false on
        // this disk, it does not raise — so deleting rows for everything in the
        // set would strand exactly the bytes the run was meant to reclaim, and
        // with the row gone nothing could ever name them again.
        $clean = array_values(array_diff($purgeable, $reclaimed['stuck']));

        if ($reclaimed['stuck'] !== []) {
            $result['log'][] = sprintf(
                '%d task(s) kept: their files could not be removed, so their rows stay to name them.',
                count($reclaimed['stuck'])
            );
        }

        if (!$testMode && $clean !== []) {
            try {
                $this->deleteTaskRows($clean);
            } catch (Throwable $e) {
                $result['errors']++;
                $result['log'][] = 'Tasks could not be purged: ' . $e->getMessage();
            }
        }

        $result['tasks'] += count($clean);
        $result['log'][] = sprintf(
            '%s %d deleted task(s), %d file(s), %s.',
            $testMode ? 'Would purge' : 'Purged',
            $testMode ? count($purgeable) : count($clean),
            $reclaimed['files'],
            Bytes::human($reclaimed['bytes'])
        );

        if ($result['remaining'] > 0) {
            $result['log'][] = sprintf(
                '%d more are due and were not touched this run (limit %d).',
                $result['remaining'],
                $limit
            );
        }
    }

    /**
     * Add every soft-deleted descendant of the given tasks that is also due.
     *
     * Walks level by level, bounded by the nesting cap, like {@see TaskTree}
     * and for the same reason: a cycle in data must fail rather than hang.
     *
     * @param array<int, int> $ids
     * @param \Illuminate\Support\Carbon|null $cutoff Null means every
     *        soft-deleted descendant, whenever it went — what an explicit
     *        "delete permanently" asks for, where the window is beside the
     *        point.
     * @return array<int, int>
     */
    private function withDueDescendants(array $ids, $cutoff): array
    {
        if ($ids === []) {
            return [];
        }

        $seen = array_fill_keys($ids, true);
        $frontier = $ids;

        for ($depth = 0; $depth < TaskTree::MAX_DEPTH && $frontier !== []; $depth++) {
            $children = [];

            foreach (array_chunk($frontier, 200) as $chunk) {
                $found = DB::table('tasks')
                    ->whereIn('parent_task_id', $chunk)
                    ->whereNotNull('deleted_at')
                    ->when($cutoff !== null, fn ($query) => $query->where('deleted_at', '<', $cutoff))
                    ->pluck('id')
                    ->all();

                foreach ($found as $id) {
                    $id = (int) $id;

                    if (isset($seen[$id])) {
                        continue;
                    }

                    $seen[$id] = true;
                    $children[] = $id;
                }
            }

            $frontier = $children;
        }

        return array_keys($seen);
    }

    /**
     * Drop from a purge set any task that a live task still descends from.
     *
     * `fk_tasks_parent` is `ON DELETE CASCADE`, so hard-deleting a task takes
     * its children with it whether or not they were deleted too — and a live
     * child under a deleted parent is unrecoverable data loss rather than
     * reclaimed space. `TaskService::delete()` soft-deletes the whole subtree
     * and so cannot produce one, but a hand-edited row or an import can, and
     * the cost of being wrong here is not symmetric with the cost of keeping a
     * few megabytes another day.
     *
     * Excluding a parent is not enough on its own: its own parent would still
     * cascade through it. So the pass repeats until nothing more is excluded,
     * bounded by the nesting cap.
     *
     * @param array<int, int> $ids
     * @return array<int, int> The subset that is safe to hard-delete.
     */
    private function withoutAncestorsOfSurvivors(array $ids): array
    {
        $set = array_fill_keys($ids, true);

        for ($pass = 0; $pass <= TaskTree::MAX_DEPTH; $pass++) {
            $current = array_keys($set);

            if ($current === []) {
                break;
            }

            $survivorParents = [];

            $inSet = array_fill_keys($current, true);

            foreach (array_chunk($current, 200) as $chunk) {
                // ⚠️ The membership test is in PHP, not a second IN list. It
                // used to be `whereNotIn('id', $current)` over the WHOLE set
                // while the other side was chunked, so a large `--limit` bound
                // one placeholder per candidate and blew MySQL's packet limit —
                // aborting the run rather than degrading.
                $found = DB::table('tasks')
                    ->whereIn('parent_task_id', $chunk)
                    ->select('id', 'parent_task_id')
                    ->get();

                foreach ($found as $row) {
                    if (isset($inSet[(int) $row->id])) {
                        continue;
                    }

                    $survivorParents[(int) $row->parent_task_id] = true;
                }
            }

            if ($survivorParents === []) {
                break;
            }

            foreach (array_keys($survivorParents) as $parentId) {
                unset($set[$parentId]);
            }
        }

        return array_keys($set);
    }

    // ------------------------------------------------------------------- rows

    /**
     * Remove the given tasks and every row that hangs off them.
     *
     * Children first, then the tasks themselves — the order a foreign key would
     * enforce if one were present, so the same code is correct on an engine
     * that has the constraints and on one that does not.
     *
     * ⚠️ A sub-task left out of this set by the run limit keeps a
     * `parent_task_id` pointing at a row that is gone. It is soft-deleted
     * already, so nothing can reach it, and the next run purges it.
     *
     * @param array<int, int> $taskIds
     * @return void
     */
    private function deleteTaskRows(array $taskIds): void
    {
        if ($taskIds === []) {
            return;
        }

        // ⚠️ A GRANDCHILD, AND IT GOES FIRST. Reactions hang off a COMMENT, not
        // off a task, so they cannot be a row in the map above — and the map's
        // own note says why leaving them to `ON DELETE CASCADE` is not enough:
        // sqlite compiles the constraint to nothing, and a declared foreign key
        // is not evidence of a live one on any instance either. Without this
        // sweep every reaction on a purged task's comments outlives them for
        // ever, pointing at comment ids that no longer exist.
        //
        // ⚠️ BEFORE `task_comments` IS SWEPT, which is why it is here rather
        // than in the loop: the ids it needs come from the rows that loop is
        // about to delete.
        $this->deleteCommentChildren($taskIds);

        foreach (self::TASK_CHILD_TABLES as $table => $column) {
            $this->deleteWhereIn($table, $column, $taskIds);
        }

        // ⚠️ TWO COLUMNS, WHICH IS WHY IT IS NOT IN THE MAP ABOVE. A dependency
        // names a task at each end and either can be the one being purged, so
        // sweeping only `blocked_task_id` would leave every row where the purged
        // task was the BLOCKER — a link pointing at an id that no longer exists,
        // holding live work up for ever with nothing on screen to say what.
        //
        // ⚠️ AND IT HAS NO FOREIGN KEY TO FALL BACK ON: `tasks` is not in the
        // signedness snapshot, so the migration deliberately declares none. For
        // this table the explicit delete is not a backstop, it IS the cascade.
        $this->deleteWhereIn('dependencies', 'blocker_task_id', $taskIds);
        $this->deleteWhereIn('dependencies', 'blocked_task_id', $taskIds);

        // ⚠️ NOT IN THE MAP ABOVE, WHICH DELETES. A priority is the reader's own
        // sentence for a day; only its pointer at the purged task goes.
        if ($this->tableExists('day_priorities')) {
            foreach (array_chunk($taskIds, 200) as $chunk) {
                DB::table('day_priorities')->whereIn('task_id', $chunk)->update(['task_id' => null]);
            }
        }

        $this->deleteWhereIn('tasks', 'id', $taskIds);
    }

    /**
     * Rows that hang off a COMMENT of a task being purged.
     *
     * ⚠️ THE COMMENT IDS ARE READ, NOT JOINED. `deleteWhereIn()` chunks its ids
     * because the set can be five hundred tasks wide; a delete with a subquery
     * against `task_comments` would be one unbounded statement over a table the
     * very next line is emptying, and MySQL cannot read a table it is deleting
     * from inside the same statement anyway.
     *
     * ⚠️ SOFT-DELETED COMMENTS COUNT. This runs on a task already past the bin,
     * so `withTrashed` is the whole point: a comment somebody withdrew still has
     * its reactions, and they are exactly the rows nothing else will ever reach.
     * A raw query builder reads the table without the model's scope, which is
     * what makes that true here.
     *
     * @param array<int, int> $taskIds
     * @return void
     */
    private function deleteCommentChildren(array $taskIds): void
    {
        if ($taskIds === [] || !$this->tableExists('comments')) {
            return;
        }

        if (!$this->tableExists('comment_reactions')) {
            return;
        }

        foreach (array_chunk($taskIds, 200) as $chunk) {
            // access-checked: keyed to tasks this sweep has already resolved as
            // purgeable, and it reads nothing but their comments' ids.
            $commentIds = DB::table('comments')
                ->whereIn('task_id', $chunk)
                ->pluck('id')
                ->map(static fn ($id): int => (int) $id)
                ->all();

            $this->deleteWhereIn('comment_reactions', 'comment_id', $commentIds);
        }
    }

    /**
     * Delete rows matching a set of ids, in chunks, if the table is there.
     *
     * The `hasTable()` guard is not defensiveness for its own sake: the three
     * instances do not all run the same migrations at the same moment, and a
     * purge that fataled on a table one of them has not created yet would stop
     * reclaiming anything at all on that instance.
     *
     * @param string $table
     * @param string $column
     * @param array<int, int> $ids
     * @return void
     */
    private function deleteWhereIn(string $table, string $column, array $ids): void
    {
        if ($ids === [] || !$this->tableExists($table)) {
            return;
        }

        foreach (array_chunk($ids, 200) as $chunk) {
            DB::table($table)->whereIn($column, $chunk)->delete();
        }
    }

    // ------------------------------------------------------ a person leaving

    /**
     * Clear one person out of the product: their own rows go, their name stays.
     *
     * ⚠️ THE ORDER IS LOAD-BEARING and it is owned-rows-first. Three tables
     * appear in both maps, so nulling before deleting would write to rows that
     * are about to be removed — harmless but wasteful — and, worse, would make
     * the counts this returns describe work that did not need doing.
     *
     * ⚠️ NOT WRAPPED IN A TRANSACTION HERE. `AdminUserService::deleteAdmin()`
     * already opens one and this runs inside it; a second `beginTransaction()`
     * on the same PDO nests on a SAVEPOINT and would commit independently of
     * the delete it belongs to.
     *
     * @param int $userId
     * @return array{deleted: array<string, int>, cleared: array<string, int>}
     */
    public function purgeUser(int $userId): array
    {
        $deleted = [];
        $cleared = [];

        foreach (self::USER_OWNED_TABLES as $table => $column) {
            if (!$this->tableExists($table) || !$this->columnExists($table, $column)) {
                continue;
            }

            // ⚠️ THE CHILDREN FIRST, WHILE THE PARENT IS STILL THERE TO NAME
            // THEM. {@see OWNED_CHAINS}.
            $chain = self::OWNED_CHAINS[$table] ?? null;

            if ($chain !== null) {
                $parents = DB::table($table)->where($column, $userId)->pluck($chain['key'])->all();

                foreach ($chain['children'] as $child => $childColumn) {
                    if ($parents === [] || !$this->tableExists($child) || !$this->columnExists($child, $childColumn)) {
                        continue;
                    }

                    $count = DB::table($child)->whereIn($childColumn, $parents)->delete();

                    if ($count > 0) {
                        $deleted[$child] = ($deleted[$child] ?? 0) + $count;
                    }
                }
            }

            $count = DB::table($table)->where($column, $userId)->delete();

            if ($count > 0) {
                $deleted[$table] = $count;
            }
        }

        foreach (self::USER_NAMED_COLUMNS as $table => $columns) {
            if (!$this->tableExists($table)) {
                continue;
            }

            foreach ($columns as $column) {
                // ⚠️ THE COLUMN IS CHECKED, NOT JUST THE TABLE. A deploy checks
                // the code out and THEN migrates, so a table can be present
                // with a column this sweep names still missing — and this runs
                // inside the host's delete transaction, where a throw does not
                // skip one column, it fails the whole deletion.
                if (!$this->columnExists($table, $column)) {
                    continue;
                }

                $count = DB::table($table)->where($column, $userId)->update([$column => null]);

                if ($count > 0) {
                    $cleared[$table . '.' . $column] = $count;
                }
            }
        }

        $email = DB::table('users')->where('id', $userId)->value('email');

        foreach (self::USER_NAMED_PAYLOADS as $table => $column) {
            if (!$this->tableExists($table) || !$this->columnExists($table, $column)) {
                continue;
            }

            $id = (string) $userId;
            DB::table($table)->whereRaw("{$column}->>'user_id' = ?", [$id])
                ->update([$column => DB::raw("{$column} - 'user_id' - 'name'")]);

            foreach (['to', 'from'] as $key) {
                DB::table($table)->whereIn('event_type', [Activity::TYPE_ASSIGNED, Activity::TYPE_UNASSIGNED])
                    ->whereRaw("{$column}->>'{$key}' = ?", [$id])
                    ->update([$column => DB::raw("jsonb_set({$column}, '{{$key}}', 'null')")]);
            }

            if (is_string($email) && $email !== '') {
                DB::table($table)->where('event_type', Activity::TYPE_EMAIL_INBOUND)
                    ->whereRaw(TextFold::sql("{$column}->>'from'") . ' = ?', [TextFold::fold($email)])
                    ->update([$column => DB::raw("{$column} - 'from' - 'from_name'")]);
            }
        }

        // ⚠️ AND THE CHILDREN THE CHAIN ABOVE CANNOT REACH. It finds them
        // through the ids of the parent rows it is about to delete, so a child
        // whose parent went earlier — a disconnect that half-failed, an
        // erasure from before this chain existed — is invisible to it for ever:
        // `google_calendars` and `google_events` name no person at all, so no
        // person-column sweep and no guard walking the schema can see them
        // either. A row whose `account_id` matches no `google_accounts` row is
        // unreachable by construction, which is what makes deleting it safe
        // regardless of whose erasure happened to run.
        //
        // ⚠️ ONCE PER RUN, NOT ONCE PER WORKSPACE. This method is called by the
        // span — once for every workspace the person is in, and once more with
        // the context cleared — and the sweep below is answerable only about
        // the whole table: it carries no `tenant_id`, so every pass after the
        // first re-scans both children to find, by construction, nothing.
        //
        // ⚠️ AND SINCE 2026-09-07 EVEN THE FIRST PASS FINDS NOTHING. The
        // migration named in {@see OWNED_CHAINS} deleted every orphan that
        // existed and made another one impossible — a child row whose parent is
        // gone is now refused by the database rather than swept up afterwards.
        // This is a sweep over a set that is empty by construction; it is kept
        // because it is cheap, because a deploy runs this code before that
        // migration, and because it is the record of a fault that was real.
        foreach ($this->chainsToSweep() as $parent => $chain) {
            if (!$this->tableExists($parent)) {
                continue;
            }

            foreach ($chain['children'] as $child => $childColumn) {
                if (!$this->tableExists($child) || !$this->columnExists($child, $childColumn)) {
                    continue;
                }

                $count = DB::table($child)
                    ->whereNotIn($childColumn, DB::table($parent)->select($chain['key']))
                    ->delete();

                if ($count > 0) {
                    $deleted[$child] = ($deleted[$child] ?? 0) + $count;
                }
            }
        }

        $this->sweptChains = true;

        return ['deleted' => $deleted, 'cleared' => $cleared];
    }

    /**
     * The chains still to sweep, which after the first pass is none.
     *
     * @return array<string, array{key: string, children: array<string, string>}>
     */
    private function chainsToSweep(): array
    {
        return $this->sweptChains ? [] : self::OWNED_CHAINS;
    }

    /**
     * Every column of every table this sweep touches, keyed by table.
     *
     * ⚠️ ONE READING OF BOTH LISTS, BECAUSE THREE TABLES ARE IN BOTH and a
     * naive `+` between them keeps the first key and silently drops the
     * second's columns — `space_members` would lose `created_by`, `saved_views`
     * and `time_entries` the same. Two callers need this shape and both are
     * about completeness: the erasure spans the workspaces these columns name
     * the person in, and then proves nothing of theirs is left in any of them.
     *
     * @return array<string, array<int, string>>
     */
    public static function personColumns(): array
    {
        $columns = [];

        foreach (self::USER_OWNED_TABLES as $table => $column) {
            $columns[$table][] = $column;
        }

        foreach (self::USER_NAMED_COLUMNS as $table => $named) {
            foreach ($named as $column) {
                if (!in_array($column, $columns[$table] ?? [], true)) {
                    $columns[$table][] = $column;
                }
            }
        }

        ksort($columns);

        return $columns;
    }

    /**
     * Whether a column is present, asked at most once per run.
     *
     * ⚠️ MEMOISED FOR THE REASON {@see tableExists()} GIVES. `Schema::hasColumn()`
     * queries the information_schema every call, and the person-sweep asks
     * about thirty-three columns.
     *
     * @param string $table
     * @param string $column
     * @return bool
     */
    private function columnExists(string $table, string $column): bool
    {
        $key = $table . '.' . $column;

        if (!isset($this->columnsPresent[$key])) {
            $this->columnsPresent[$key] = Schema::hasColumn($table, $column);
        }

        return $this->columnsPresent[$key];
    }

    /**
     * Whether a table is present, asked at most once per run.
     *
     * @param string $table
     * @return bool
     */
    private function tableExists(string $table): bool
    {
        if (!isset($this->tablesPresent[$table])) {
            $this->tablesPresent[$table] = Schema::hasTable($table);
        }

        return $this->tablesPresent[$table];
    }

    // ------------------------------------------------------------------ files

    /**
     * Remove the storage directory of each given task, counting what went.
     *
     * ⚠️ `deleteDirectory()` DOES NOT THROW ON THIS DISK. There is no
     * config/filesystems.php here, so `local` resolves with `'throw' => false`,
     * and `FilesystemAdapter::deleteDirectory()` catches the Flysystem failure
     * and returns false. A `catch (Throwable)` around it is therefore dead code
     * for the one failure that matters — a directory holding a file this
     * process cannot unlink, which is exactly what a bare `docker exec` as root
     * leaves on prod. Unchecked, the run reported those bytes as reclaimed and
     * let the rows be deleted, stranding the files with nothing left to name
     * them: the very fault this class exists to end.
     *
     * @param array<int, int> $taskIds
     * @param bool $testMode
     * @param array{log: array<int, string>, spaces: int, tasks: int, files: int, bytes: int, skipped: int, remaining: int, errors: int} $result
     * @return array{files: int, bytes: int, stuck: array<int, int>} Counts for
     *         this call, and the tasks whose files are still on disk.
     */
    private function reclaimFiles(array $taskIds, bool $testMode, array &$result): array
    {
        $files = 0;
        $bytes = 0;
        $stuck = [];
        $disk = Storage::disk('local');

        foreach ($taskIds as $taskId) {
            if ($taskId <= 0) {
                continue;
            }

            $directory = sprintf('tasks/%d', $taskId);

            try {
                // ⚠️ BYTES THIS TASK'S ROWS NAME OUTSIDE ITS OWN FOLDER — a
                // merge moves the rows to the survivor and leaves the files in
                // the absorbed task's folder. They go with this task's rows.
                $strays = DB::table('attachments')
                    ->where('task_id', $taskId)
                    ->where('storage_path', 'not like', $directory . '/%')
                    ->pluck('storage_path')
                    ->all();

                [$found, $size, $failed] = $this->deleteEach($disk, $strays, $testMode);

                if ($failed) {
                    $stuck[] = $taskId;
                    $result['errors']++;
                    $result['log'][] = sprintf(
                        'Files for task #%d could not be removed; its rows are kept so they still name them.',
                        $taskId
                    );

                    continue;
                }

                $files += $found;
                $bytes += $size;

                if (!$disk->directoryExists($directory)) {
                    continue;
                }

                // Measured from the disk rather than summed from size_bytes, so
                // a file no row names any more is still counted as reclaimed.
                $found = 0;
                $size = 0;

                foreach ($disk->allFiles($directory) as $path) {
                    $found++;
                    $size += (int) $disk->size($path);
                }

                // ⚠️ ANOTHER OWNER MAY HOLD FILES IN THIS DIRECTORY: a note
                // (a converted task keeps its files where they were, plan
                // 2026-10-02 D1 A0), or a merge's survivor. Those stay, with
                // the directory; everything else under it goes one by one,
                // caches included — they regenerate. ⚠️ READ ACROSS
                // WORKSPACES: the purge runs per tenant, and a note moved to
                // another workspace is invisible to this one's context.
                $kept = DB::connection(Reporting::CONNECTION)->table('attachments')
                    ->where('storage_path', 'like', $directory . '/%')
                    ->where(fn ($q) => $q->whereNull('task_id')->orWhere('task_id', '<>', $taskId))
                    ->pluck('storage_path')
                    ->all();

                if ($kept !== []) {
                    [$found, $size, $failed] = $this->deleteEach(
                        $disk,
                        array_values(array_diff($disk->allFiles($directory), $kept)),
                        $testMode
                    );

                    if ($failed) {
                        $stuck[] = $taskId;
                        $result['errors']++;
                        $result['log'][] = sprintf(
                            'Files for task #%d could not be removed; its rows are kept so they still name them.',
                            $taskId
                        );

                        continue;
                    }

                    $files += $found;
                    $bytes += $size;

                    continue;
                }

                if ($testMode) {
                    $files += $found;
                    $bytes += $size;

                    continue;
                }

                if ($disk->deleteDirectory($directory) === false) {
                    $stuck[] = $taskId;
                    $result['errors']++;
                    $result['log'][] = sprintf(
                        'Files for task #%d could not be removed; its rows are kept so they still name them.',
                        $taskId
                    );

                    continue;
                }

                $files += $found;
                $bytes += $size;
            } catch (Throwable $e) {
                $stuck[] = $taskId;
                $result['errors']++;
                $result['log'][] = sprintf('Files for task #%d: %s', $taskId, $e->getMessage());
            }
        }

        $result['files'] += $files;
        $result['bytes'] += $bytes;

        return ['files' => $files, 'bytes' => $bytes, 'stuck' => $stuck];
    }

    /**
     * Delete the given files one by one; a path already gone is skipped.
     *
     * @param \Illuminate\Contracts\Filesystem\Filesystem $disk
     * @param array<int, string> $paths
     * @return array{0: int, 1: int, 2: bool} Files and bytes removed (or that
     *         would be, in test mode), and whether any delete failed.
     */
    private function deleteEach($disk, array $paths, bool $testMode): array
    {
        $found = 0;
        $size = 0;

        foreach ($paths as $path) {
            if (!$disk->exists($path)) {
                continue;
            }

            $bytes = (int) $disk->size($path);

            if (!$testMode && $disk->delete($path) === false) {
                return [$found, $size, true];
            }

            $found++;
            $size += $bytes;
        }

        return [$found, $size, false];
    }

    /**
     * Settle the files notes own before the notes' rows go: a file a live note
     * on the SAME board still names is re-homed to the newest such note (never
     * across boards — that would widen who can read it); one a live task in
     * whose folder it sits still names goes back to that task; any other is deleted
     * with both preview caches. The class rule: files first, rows only after.
     *
     * @param array<int, int> $noteIds The notes being purged.
     * @return array<int, int> Notes holding a file that could not be removed.
     */
    private function settleNoteFiles(array $noteIds): array
    {
        $stuck = [];
        $disk = Storage::disk('local');
        $converter = app(AttachmentDocumentConverter::class);
        $lister = app(AttachmentArchiveLister::class);
        $spaces = DB::table('notes')->whereIn('id', $noteIds)->pluck('space_id', 'id');

        foreach (Attachment::query()->whereIn('note_id', $noteIds)->orderBy('id')->get() as $file) {
            $noteId = (int) $file->note_id;

            $heir = DB::table('notes')
                ->whereNull('deleted_at')
                ->where('space_id', (int) ($spaces[$noteId] ?? 0))
                ->whereNotIn('id', $noteIds)
                ->whereRaw('body ~ ?', ['/attachments/' . (int) $file->id . '([^0-9]|$)'])
                ->orderByDesc('id')
                ->value('id');

            if ($heir !== null) {
                $file->update(['note_id' => (int) $heir]);

                continue;
            }

            // ⚠️ OR BACK TO ITS TASK, when the folder it sits in is a live
            // task's (a converted task restored from the bin) whose
            // description still names it.
            if (preg_match('~^tasks/(\d+)/~', (string) $file->storage_path, $folder) === 1) {
                $description = DB::table('tasks')->where('id', (int) $folder[1])->whereNull('deleted_at')->value('description');

                if ($description !== null && in_array((int) $file->id, Attachment::namedIn((string) $description), true)) {
                    $file->update(['task_id' => (int) $folder[1], 'note_id' => null]);

                    continue;
                }
            }

            try {
                $gone = $disk->delete((string) $file->storage_path)
                    && $disk->delete($converter->cachePath($file))
                    && $disk->deleteDirectory($lister->cacheDir($file));
            } catch (Throwable) {
                $gone = false;
            }

            if ($gone) {
                $file->delete();
            } else {
                $stuck[] = $noteId;
            }
        }

        // ⚠️ THEN EACH NOTE'S OWN FOLDER, `notes/{id}` (A1 uploads) — unless a
        // re-homed file still lives in it, which keeps the folder and its caches.
        // ponytail: such a folder outlives its last file; sweep empty folders if it matters.
        foreach (array_diff($noteIds, $stuck) as $noteId) {
            $folder = 'notes/' . (int) $noteId;

            if (!$disk->directoryExists($folder)
                || Attachment::query()->where('storage_path', 'like', $folder . '/%')->exists()) {
                continue;
            }

            if ($disk->deleteDirectory($folder) === false) {
                $stuck[] = (int) $noteId;
            }
        }

        return array_values(array_unique($stuck));
    }

    /**
     * Forget what happened longer ago than the product remembers.
     *
     * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md, phase 7.
     *
     * ⚠️ `task_events` IS THE ONE TABLE IN THIS PRODUCT THAT ONLY EVER GROWS.
     * Every create, move, comment, completion, deadline change and grant since
     * the product shipped is a row, and nothing had ever removed one. A bounded
     * table is also what keeps the activity feed's measured query times honest:
     * the index behind it was measured at 200,000 rows, not at five years of
     * them.
     *
     * ⚠️ THIS PRUNES THE DRAWER'S TIMELINE TOO, and that is the decision worth
     * being loud about. The record page and the task drawer read the SAME rows,
     * so a task worked on for longer than the window shows its history back to
     * the cutoff and nothing before it.
     *
     * ⚠️ EXCEPT THE ROW THAT SAYS A THING BEGAN, which is never removed at any
     * age. A timeline whose first line is "moved it to Doing" reads as data
     * loss rather than as a retention window, and one row per task and per
     * board is bounded by those tables — which `purge()` above already bounds.
     *
     * ⚠️ AND IT DELETES BY ID IN BATCHES rather than with one dated DELETE.
     * `DELETE ... LIMIT` is MySQL-only — SQLite refuses it unless compiled with
     * an option this project cannot assume — and an unbounded delete over a
     * year of rows holds a lock for as long as it takes, on a table every task
     * write appends to.
     *
     * @param int $days The window, in days.
     * @param bool $testMode Report what would go without deleting anything.
     * @param int $limit Largest number of rows to remove in this run.
     * @return array{deleted: int, kept: int, cutoff: string, more: bool}
     */
    public function purgeEvents(
        int $days,
        bool $testMode = false,
        int $limit = self::EVENT_LIMIT
    ): array {
        $days = max(1, $days);
        $limit = max(1, $limit);
        $cutoff = Carbon::now()->subDays($days)->format('Y-m-d H:i:s');

        // access-checked: a scheduled sweep with no reader to scope against —
        // see this class's entry in TaskQueryScopeTest::ALLOWED. It selects by
        // age across every board by definition.
        $stale = static fn () => DB::table('activity')
            ->where('created_at', '<', $cutoff)
            ->whereNotIn('event_type', self::EVENTS_KEPT_FOR_EVER);

        $deleted = 0;

        if ($testMode) {
            $deleted = (int) $stale()->count();

            return [
                'deleted' => min($deleted, $limit),
                'kept' => (int) DB::table('activity')->count() - min($deleted, $limit),
                'cutoff' => $cutoff,
                'more' => $deleted > $limit,
            ];
        }

        while ($deleted < $limit) {
            $ids = $stale()
                ->orderBy('id')
                ->limit(min(self::EVENT_BATCH, $limit - $deleted))
                ->pluck('id')
                ->all();

            if ($ids === []) {
                break;
            }

            $removed = (int) DB::table('activity')->whereIn('id', $ids)->delete();

            // ⚠️ A BATCH THAT REMOVES NOTHING ENDS THE RUN. The rows were
            // selected a statement ago, so zero means somebody else took them,
            // a lock rolled the delete back, or something is refusing it — and
            // in every one of those cases re-selecting the same window and
            // deleting it again is a loop with no way out, in a weekly job
            // whose `withoutOverlapping()` would then suppress every later run.
            if ($removed === 0) {
                break;
            }

            $deleted += $removed;
        }

        return [
            'deleted' => $deleted,
            'kept' => (int) DB::table('activity')->count(),
            'cutoff' => $cutoff,
            // Whether the window still holds rows this run did not reach, so a
            // first run on an instance with five years of history says so
            // rather than looking finished.
            'more' => $stale()->exists(),
        ];
    }

    /**
     * Bytes in the largest unit that leaves a number worth reading.
     *
     * Kept as the name the command already calls; the implementation is
     * {@see \App\Support\Bytes::human()}, which `FormUploadPolicy` had first
     * and which now serves both so one number cannot render two ways.
     *
     * @param int $bytes
     * @return string
     */
    public function humanBytes(int $bytes): string
    {
        return Bytes::human($bytes);
    }
}
