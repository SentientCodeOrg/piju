<?php

/**
 * Task Event Model
 *
 * One entry in a task's append-only timeline.
 *
 * ⚠️ APPEND ONLY. Nothing updates a row here and nothing deletes one — a
 * timeline that can be rewritten answers no question worth asking. Writes go
 * through `App\Services\TaskEventRecorder`, which only inserts; this
 * model deliberately offers no helper that would edit one.
 *
 * Shaped after `ticket_events`, which answers the same question for a ticket.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $tenant_id The workspace, written by the tenancy default and
 *           read as the ACCESS CHECK on a row that names no board — see
 *           {@see self::TYPE_MEMBER_JOINED}.
 * @property int|null $space_id The board. Display only on a task row; the
 *           access check on a board row; NULL on a workspace row.
 * @property int|null $task_id NULL on a row about the BOARD rather than a task.
 * @property int|null $user_id
 * @property string $event_type
 * @property array|null $payload
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 * @method static \Illuminate\Database\Eloquent\Builder chronological()
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Activity create(array $attributes)
 * @method static Activity|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Activity extends Model
{
    protected $table = 'activity';
    protected $guarded = ['id'];

    /**
     * Append only, so there is nothing for an updated_at to record.
     */
    public const UPDATED_AT = null;

    public const TYPE_CREATED = 'created';
    public const TYPE_ASSIGNED = 'assigned';
    public const TYPE_UNASSIGNED = 'unassigned';
    public const TYPE_MOVED = 'moved';
    public const TYPE_COMPLETED = 'completed';
    public const TYPE_REOPENED = 'reopened';
    public const TYPE_RESTORED = 'restored';
    public const TYPE_COMMENTED = 'commented';
    public const TYPE_ATTACHED = 'attached';
    public const TYPE_LABELLED = 'labelled';
    public const TYPE_DUPLICATED = 'duplicated';
    public const TYPE_FOLLOWED_UP = 'followed_up';
    public const TYPE_TYPE_CHANGED = 'type_changed';
    /** ⚠️ An approval OUTCOME, which is not the same event as completing. */
    public const TYPE_APPROVAL = 'approval';
    /**
     * A dependency was drawn or cut.
     *
     * ⚠️ ONE TYPE FOR BOTH DIRECTIONS AND BOTH ACTS, told apart by the payload
     * (`added`, and which end this task is). Four types would be four rows to
     * render for one fact, and the timeline reads better as "waits for X" than
     * as a taxonomy.
     */
    public const TYPE_DEPENDENCY = 'dependency';

    /**
     * A board was added to the task, or taken off it.
     *
     * ⚠️ ONE TYPE FOR BOTH ACTS, told apart by the payload (`added`), on the
     * same reasoning as {@see self::TYPE_DEPENDENCY}: the timeline reads better
     * as "put it on Fundraising" than as a taxonomy, and two types would be two
     * rows to render for one idea.
     *
     * ⚠️ NOT {@see self::TYPE_MOVED}. That one records a change of section
     * WITHIN a board and is read as "moved it to Doing"; this one records which
     * boards the task is on at all, which is an access fact. Folding them
     * together would make a timeline that says "moved" mean two things a reader
     * has to open the payload to tell apart.
     */
    public const TYPE_SPACE_LINK = 'space_link';

    /**
     * The task's home board changed.
     *
     * ⚠️ ITS OWN TYPE, though it always accompanies a link. The home is
     * `tasks.space_id` — what the activity link is validated against and what
     * every one-line summary names — so "it is also on Fundraising now" and "it
     * belongs to Fundraising now" are different facts, and the second is the
     * one that explains why a project rollup changed.
     */
    public const TYPE_HOME_CHANGED = 'home_changed';

    /**
     * The task stopped being work and became a page of the board's knowledge.
     *
     * ⚠️ RECORDED ON A TASK THAT IS THEN BINNED, and that is the point of
     * recording it. The row is read when somebody restores the task and asks
     * why it went — the note it became is named in the payload, so the answer
     * is one click rather than a search.
     */
    public const TYPE_CONVERTED_TO_NOTE = 'converted_to_note';

    /**
     * The task began as a note — {@see self::TYPE_CONVERTED_TO_NOTE} the other
     * way round, on the new task, naming the note that went to the bin for it.
     */
    public const TYPE_CONVERTED_FROM_NOTE = 'converted_from_note';

    /**
     * Another task was folded into this one.
     *
     * ⚠️ ON THE SURVIVOR ONLY, and it is the whole record of the merge. The
     * absorbed task keeps its OWN history and goes to the bin with it: an event
     * is a statement about a task at a time, and moving "Marta created this"
     * onto a task Marta never touched is a claim the timeline has no way to
     * qualify. What did move is counted in the payload, so the row answers
     * "where did these three comments come from" without rewriting anything.
     */
    public const TYPE_MERGED = 'merged';

    /**
     * The task turned out to be a project, and is one now.
     *
     * ⚠️ RECORDED ON A TASK THAT IS THEN BINNED, like
     * {@see self::TYPE_CONVERTED_TO_NOTE} and for the same reason: the row is
     * read when somebody restores the task and asks where its eleven sub-tasks
     * went. The space is named in the payload, so the answer is one click.
     */
    public const TYPE_CONVERTED_TO_SPACE = 'converted_to_space';

    /**
     * Somebody was put on this task, or taken off it.
     *
     * ⚠️ ONE TYPE FOR BOTH ACTS, told apart by the payload's `added`, on the
     * same reasoning as {@see self::TYPE_DEPENDENCY} and
     * {@see self::TYPE_SPACE_LINK}: the timeline reads better as "put Marta on
     * this" than as a taxonomy, and two types would be two rows to render for
     * one idea.
     *
     * ⚠️ ONLY WHEN SOMEBODY ELSE DECIDED IT. Following a task yourself is a
     * choice about your own notifications and belongs on nobody's timeline;
     * this records the act that starts every other notification about the task
     * arriving for a person who did not ask for it.
     */
    public const TYPE_FOLLOWER = 'follower';

    /**
     * A comment was held at the top of its thread, or let fall back.
     *
     * ⚠️ ONE TYPE FOR BOTH DIRECTIONS, like TYPE_FOLLOWER above and for its
     * reason: the payload's `pinned` flag says which way it went, and two types
     * would be two rows to render for one idea.
     *
     * ⚠️ RECORDED AT ALL BECAUSE PINNING IS COMMENTER-LEVEL. Anybody who can
     * join a discussion can move somebody else's remark to the top of it — or
     * take an owner's decision back down — and unpinning nulls `pinned_by` as
     * it goes, so without this row there is no way left in the product to
     * answer "who moved this".
     */
    public const TYPE_COMMENT_PINNED = 'comment_pinned';

    /**
     * The task arrived by email — somebody forwarded a message to their own
     * secret address and this is what it became.
     *
     * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
     *
     * ⚠️ A SECOND ROW BESIDE {@see self::TYPE_CREATED}, NOT INSTEAD OF IT.
     * `TaskService::insert()` records the create for every path in the product and
     * this one is no exception; what this adds is where it came from, which is a
     * different fact and the one the drawer needs to say "arrived by email from
     * …". Replacing the create would make email-born tasks invisible to anything
     * counting creations.
     *
     * ⚠️ THE PAYLOAD CARRIES THE SENDER, WHO IS PROVENANCE AND NOT AUTHORITY.
     * Routing is decided by the plus-token alone — see
     * {@see \App\Services\Mail\TasksInboundMailService} — so this address
     * is a note about where the words came from and must never be read as a
     * permission. It is stored rather than looked up because the sender is
     * usually not an admin at all.
     *
     * ⚠️ AND IT CARRIES NO SUBJECT OR BODY. The task's own title and first note
     * hold those; a copy in the timeline would be a second place to redact from
     * when somebody forwards something they should not have.
     */
    public const TYPE_EMAIL_INBOUND = 'email_inbound';

    /**
     * The deadline moved, was set, or was taken off.
     *
     * ⚠️ ONE TYPE FOR ALL THREE, told apart by the payload's `from` and `to`
     * being null or not — the rule TYPE_DEPENDENCY and TYPE_SPACE_LINK already
     * follow. Three types would be three rows to render for one idea, and the
     * reader asks one question: when is this owed now, and when was it owed
     * before.
     *
     * ⚠️ `Y-m-d` STRINGS IN THE PAYLOAD, NEVER CARBONS. The payload is JSON,
     * and a Carbon serialised by the framework's default hands a consumer east
     * of UTC the wrong day — the argument TYPE_EMAIL_INBOUND's `received_at`
     * already makes.
     */
    public const TYPE_DUE_DATE = 'due_date';

    /**
     * The priority changed.
     *
     * ⚠️ ONE TYPE FOR SET, RAISED, LOWERED AND CLEARED, on TYPE_DUE_DATE's
     * reasoning. The payload carries `from` and `to`, either of which may be
     * null.
     */
    public const TYPE_PRIORITY = 'priority';

    /**
     * The task was given a different name.
     *
     * ⚠️ THE OLD TITLE IS STORED, and it is the whole point of the row. The new
     * one is on the task and always current; the old one exists nowhere else
     * the moment the save lands, so a reader searching for what a thing "used
     * to be called" has this row or nothing.
     */
    public const TYPE_RENAMED = 'renamed';

    /**
     * The description was edited.
     *
     * ⚠️ THE FACT, NEVER THE TEXT — the argument {@see self::TYPE_COMMENTED}
     * makes about comment bodies, and it is stronger here. A description is
     * rewritten far more often than a comment, the drawer saves on every pause,
     * and a copy in the timeline would be a second place to redact from when
     * somebody pastes something they should not have.
     */
    public const TYPE_DESCRIBED = 'described';

    /**
     * The task went to the bin.
     *
     * ⚠️ RECORDED ON A TASK THAT IS THEN SOFT-DELETED, like
     * {@see self::TYPE_CONVERTED_TO_NOTE}, and read in the same place: the
     * drawer of a task somebody has just restored, asking why it went and what
     * went with it. There was a `restored` row and no `deleted` one, so the
     * timeline of every restored task began in the middle of the story.
     *
     * ⚠️ THE COUNT IS OF THE SUBTREE THAT WENT WITH IT, the mirror of
     * `restored`'s `also_restored` — and the two numbers may differ, because a
     * sub-task somebody had put on a board of their own is never taken by this
     * delete in the first place.
     */
    public const TYPE_DELETED = 'deleted';

    /**
     * One of the board's own fields was answered, or cleared.
     *
     * ⚠️ THE FIELD'S NAME IS STORED, like the label event's: a field can be
     * deleted or renamed, and "set field 14 to Blocked" is a row nobody can
     * read afterwards.
     *
     * ⚠️ THE VALUE IS STORED BUT TRIMMED. A field answer is a word or two in
     * every type the product offers except one, and a long-text answer belongs
     * to the task rather than to the record of it moving; the recorder caps
     * what it copies so a timeline row cannot become a document.
     */
    public const TYPE_FIELD_SET = 'field_set';

    /**
     * Somebody filed minutes against this task.
     *
     * ⚠️ WRITTEN WHEREVER MINUTES LAND, which is one place: `TaskTimeService`'s
     * private `write()`. A hand-typed claim and the stop of a running timer are
     * the same fact about the task, and recording only the typed one would make
     * the timeline disagree with the total beside it.
     *
     * ⚠️ THE MINUTES ARE THE PAYLOAD AND THE NOTE IS NOT. A note on a time
     * entry is somebody's own working remark, kept on the entry it belongs to;
     * copying it here would be a second place to redact from and a second thing
     * to keep in step with an amendment.
     */
    public const TYPE_TIME_LOGGED = 'time_logged';

    /**
     * A board was made.
     *
     * ⚠️ THE FIRST OF THE ROWS THAT HAVE NO TASK IN THEM, and `task_id` is NULL
     * on every one of them. See the migration
     * `2026_08_31_140000_allow_board_rows_in_task_events`: some of the acts a
     * record is most asked about — who was given the keys, what this board used
     * to be called — happen to the board and not to any task on it.
     *
     * ⚠️ AND `space_id` IS THE ACCESS CHECK FOR THESE ROWS, where on a task row
     * it is display only. There is no task to scope through, so a board row is
     * readable by exactly the people who may read that board.
     */
    public const TYPE_SPACE_CREATED = 'space_created';

    /**
     * A board was made by duplicating another.
     *
     * ⚠️ BESIDE {@see self::TYPE_SPACE_CREATED}, which create() always writes:
     * this records that the board started as a copy (and of which).
     */
    public const TYPE_SPACE_DUPLICATED = 'space_duplicated';

    /**
     * A board was given a different name.
     *
     * ⚠️ THE OLD NAME IS STORED, for {@see self::TYPE_RENAMED}'s reason: the new
     * one is on the board and always current, and the old one exists nowhere
     * else the moment the save lands.
     */
    public const TYPE_SPACE_RENAMED = 'space_renamed';

    /**
     * Somebody was given a role on a board, or taken off it.
     *
     * ⚠️ THE MOST AUDIT-SHAPED ROW IN THIS TABLE. Access to a private board is
     * the fact a nonprofit back office is actually asked about — "who could see
     * the payroll board in March" — and until this type existed the answer was
     * nowhere: `task_space_members` holds who can see it NOW and forgets every
     * grant that has since been revoked.
     *
     * ⚠️ ONE TYPE FOR BOTH ACTS, told apart by the payload's `added`, on the
     * reasoning TYPE_FOLLOWER and TYPE_DEPENDENCY already follow.
     */
    public const TYPE_SPACE_MEMBER = 'space_member';

    /**
     * A whole team was given a role on a board, or taken off it.
     *
     * ⚠️ ITS OWN TYPE RATHER THAN A FLAG ON {@see self::TYPE_SPACE_MEMBER},
     * because the subject is a different KIND of thing: a team's membership
     * moves on its own afterwards, so "the finance team may read this" and
     * "Marta may read this" age differently and a reader has to be able to tell
     * which was granted.
     */
    public const TYPE_SPACE_TEAM = 'space_team';

    /**
     * A board changed who may see it at all.
     *
     * ⚠️ AN ACCESS FACT, AND THE WIDEST ONE THE PRODUCT HAS. Going from private
     * to module-wide hands every task on the board to everybody with the module
     * in one act, and nothing recorded it.
     */
    public const TYPE_SPACE_VISIBILITY = 'space_visibility';

    /**
     * A board was set aside, or brought back.
     *
     * ⚠️ ONE TYPE FOR BOTH DIRECTIONS, told apart by the payload's `archived`.
     */
    public const TYPE_SPACE_ARCHIVED = 'space_archived';

    /**
     * A page of the board's knowledge was written, rewritten or deleted.
     *
     * ⚠️ A BOARD ROW, NOT A TASK ROW, WHICH IS WHY IT COULD NOT EXIST BEFORE.
     * A note has no task — that is the whole point of a note — so until
     * `task_id` could be null the product recorded conversions INTO notes and
     * nothing that happened to one afterwards.
     *
     * ⚠️ THREE ACTS, ONE TYPE, chosen by the payload's `action`. The body is
     * never copied, for {@see self::TYPE_DESCRIBED}'s reason: a note is
     * rewritten constantly, and a copy in the timeline would be a second place
     * to redact from.
     */
    public const TYPE_NOTE = 'note';

    /**
     * Somebody joined the workspace on an invitation.
     *
     * ⚠️ THE FIRST ROW THAT IS ABOUT THE WORKSPACE AND NOT ABOUT A BOARD, so
     * `task_id` AND `space_id` are both NULL on it — a join happens before the
     * person can read any board, and filing it under one would be a claim
     * about access that the act itself does not make.
     *
     * ⚠️ AND `tenant_id` IS THE ACCESS CHECK ON IT, read by exactly the people
     * who RUN that workspace. Who got in, and by which door, is an admin's
     * question — the same question {@see self::TYPE_SPACE_MEMBER} answers one
     * floor down — and a member has no business reading the roster's history.
     * {@see \App\Services\TaskActivityFeed::readable()} spells the ground out.
     *
     * ⚠️ THE ACTOR IS THE PERSON WHO JOINED, not the admin who minted the
     * link. The link may have been minted a fortnight ago by somebody since
     * erased; what happened here is that this account walked in, and the
     * payload's `via` says which door — a link bound to their address
     * (`invitation`) or one anybody holding it may take (`link`).
     *
     * ⚠️ AND THE PAYLOAD CARRIES NO NAME, unlike every board row here. The
     * actor IS the subject, so `TaskEventSentence::actorName()` already reads
     * it from the account — and a copy would be a second place to redact from
     * when that account is erased.
     */
    public const TYPE_MEMBER_JOINED = 'member_joined';

    /**
     * Every type the recorder can write, in the order the product grew them.
     *
     * ⚠️ THE LIST EXISTS SO A FILTER CAN BE VALIDATED AGAINST IT. The activity
     * feed takes event types from a query string, and an unvalidated one would
     * reach `whereIn` as whatever the reader typed — harmless to the database
     * and not harmless to the page above it, which builds translation keys from
     * the same value.
     *
     * ⚠️ IT IS NOT A CHECK ON THE COLUMN. Rows written before a type was named
     * here are still rows, and `TaskEventSentence` renders an unknown type as a
     * dot and a vague sentence rather than refusing it — old rows are never
     * going to be re-written.
     */
    public const TYPES = [
        self::TYPE_CREATED,
        self::TYPE_ASSIGNED,
        self::TYPE_UNASSIGNED,
        self::TYPE_MOVED,
        self::TYPE_COMPLETED,
        self::TYPE_REOPENED,
        self::TYPE_RESTORED,
        self::TYPE_COMMENTED,
        self::TYPE_COMMENT_PINNED,
        self::TYPE_ATTACHED,
        self::TYPE_LABELLED,
        self::TYPE_DUPLICATED,
        self::TYPE_FOLLOWED_UP,
        self::TYPE_TYPE_CHANGED,
        self::TYPE_APPROVAL,
        self::TYPE_DEPENDENCY,
        self::TYPE_SPACE_LINK,
        self::TYPE_HOME_CHANGED,
        self::TYPE_CONVERTED_TO_NOTE,
        self::TYPE_MERGED,
        self::TYPE_CONVERTED_TO_SPACE,
        self::TYPE_FOLLOWER,
        self::TYPE_EMAIL_INBOUND,
        self::TYPE_DUE_DATE,
        self::TYPE_PRIORITY,
        self::TYPE_RENAMED,
        self::TYPE_DESCRIBED,
        self::TYPE_DELETED,
        self::TYPE_FIELD_SET,
        self::TYPE_TIME_LOGGED,
        self::TYPE_CONVERTED_FROM_NOTE,
        // The rows with no task in them — see the migration named in
        // TYPE_SPACE_CREATED's own note.
        self::TYPE_SPACE_CREATED,
        self::TYPE_SPACE_DUPLICATED,
        self::TYPE_SPACE_RENAMED,
        self::TYPE_SPACE_MEMBER,
        self::TYPE_SPACE_TEAM,
        self::TYPE_SPACE_VISIBILITY,
        self::TYPE_SPACE_ARCHIVED,
        self::TYPE_NOTE,
        // The row with no board in it either — see TYPE_MEMBER_JOINED's own note.
        self::TYPE_MEMBER_JOINED,
    ];

    protected $casts = [
        'payload' => 'array',
        'created_at' => 'datetime',
    ];

    /**
     * The task this happened to.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * Who did it. Null for system actions, and null once the account is closed
     * — the event happened either way.
     *
     * @return BelongsTo
     */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * Only events on tasks this admin may read.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->whereIn('task_id', Task::visibleTo($adminId)->select('id'));
    }

    /**
     * Events oldest-first, the order a timeline reads in.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeChronological($query)
    {
        return $query->orderBy('created_at')->orderBy('id');
    }
}
