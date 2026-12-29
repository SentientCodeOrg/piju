<?php

/**
 * Task Controller
 *
 * Task writes. Every one of them is a POST: Laravel's `PreventRequestForgery`
 * refuses a cross-site POST and exempts a GET outright (`isReading()`), so a
 * state-changing GET would be the one shape no check looks at — a one-click
 * GET-CSRF.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Support\LikeSearch;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Concerns\ReadsScalarRequestInput;
use App\Http\Requests\ApprovalRequest;
use App\Http\Requests\AssignTaskRequest;
use App\Http\Requests\BulkRequest;
use App\Http\Requests\ChecklistBoxRequest;
use App\Http\Requests\ConvertTaskRequest;
use App\Http\Requests\DeleteTaskRequest;
use App\Http\Requests\FieldValueRequest;
use App\Http\Requests\LabelRequest;
use App\Http\Requests\MoveTaskRequest;
use App\Http\Requests\RecurrenceRequest;
use App\Http\Requests\ReparentRequest;
use App\Http\Requests\ScheduleRequest;
use App\Http\Requests\SpaceLinkRequest;
use App\Http\Requests\TaskLabelsRequest;
use App\Http\Requests\TaskReminderRequest;
use App\Http\Requests\TaskMergeRequest;
use App\Http\Requests\TaskFollowerRequest;
use App\Http\Requests\TaskDependencyRequest;
use App\Http\Requests\TaskRequest;
use App\Http\Requests\TimeEntryRequest;
use App\Models\TimeEntry;
use App\Services\SpaceGlyph;
use App\Services\TaskTimeService;
use App\Models\Task;
use App\Models\Label;
use App\Models\Space;
// ⚠️ IMPORTED FOR THE STOP'S TWO DESIGNED 404s — see stopRefused(). The model
// class rides the exception, which is the only thing that tells a refused block
// from a binned task.
use App\Models\TimeBlock;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use App\Services\AssigneeHasNoAccess;
use App\Services\Ai\AiSettings;
use App\Services\AssigneeWouldLoseAccess;
use App\Services\FollowerHasNoAccess;
use App\Services\Admin\AvatarService;
use App\Services\AttachmentDocumentConverter;
use App\Services\DueLabel;
use App\Services\AttachmentPreview;
use App\Services\NoteLinkIndex;
use App\Services\Markdown\ProseContext;
use App\Services\NoteWikiLinks;
use App\Services\Ordering\RankOrder;
use App\Services\PersonInitials;
use App\Services\RichEditorChrome;
use App\Services\ScheduleChrome;
use App\Services\SpaceFileLister;
use App\Services\TaskAccessDenied;
use App\Services\TaskDependencyService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskBulkService;
use App\Services\TaskChecklist;
use App\Services\TaskFieldService;
use App\Services\TaskHistoryFilter;
use App\Services\TaskMarkdown;
use App\Services\TaskMergeService;
use App\Services\TaskRecurrenceService;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeline;
use App\Services\TaskTree;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Response as InertiaResponse;
// ⚠️ IMPORTED, AND THAT IS NOT A TIDY-UP — TaskTimeService's own note, and the
// same trap. Inside a namespace a bare `catch (Throwable $e)` resolves to
// `App\Http\Controllers\Throwable`, a class that does not exist, so the
// catch never matches and the guard it was written to be is inert.
use Throwable;
use App\Support\Formatter;
use App\Support\SpacePath;

class TaskController extends Controller
{
    /**
     * How many tasks the "waiting for" picker will offer.
     *
     * ⚠️ A BOUND ON THE PAYLOAD, not on what can be linked. The picker searches
     * inside what it was given, so a board bigger than this is one where the
     * search can miss — which is why the endpoint says when it has cut the list
     * rather than letting it look complete.
     */
    private const DEPENDENCY_OPTIONS = 200;

    use ResolvesTaskAccess;
    use ReadsScalarRequestInput;
    use RendersAppScreen;

    /**
     * The backlinks index, built once per request rather than per write.
     *
     * ⚠️ NOT A CONSTRUCTOR ARGUMENT, because {@see NoteLinkIndex::tableExists()}
     * memoises a `Schema::hasTable()` per INSTANCE — a fresh
     * `app(NoteLinkIndex::class)` at each of the four call sites would be a
     * catalogue query at each of them. Held here, a request asks once.
     *
     * @var NoteLinkIndex|null
     */
    private ?NoteLinkIndex $links = null;

    /**
     * @param TaskService $tasks
     */
    public function __construct(
        private readonly TaskService $tasks,
        private readonly TaskRecurrenceService $recurrences,
        private readonly TaskDependencyService $dependencies
    ) {
    }

    /**
     * What a task's description points at, so the other direction can be asked.
     *
     * @return NoteLinkIndex
     */
    private function links(): NoteLinkIndex
    {
        return $this->links ??= new NoteLinkIndex();
    }

    /**
     * One task with everything the drawer shows.
     *
     * GET /tasks/items/{task}
     *
     * @param int $task
     * @return JsonResponse
     */
    public function show(Request $request, int $task): JsonResponse
    {
        // ⚠️ `description_html`/`body_html` ONLY FOR A TAB THAT PREDATES `?prose=1`.
        // Its old JS seeds the editor with `description_html`, and a payload
        // without it seeds an EMPTY box that the next blur saves over the
        // description — no history. A plain fetch carries no asset version to
        // make that tab reload, so the flagless branch stays until step 9.
        return $this->ok($this->detailPayload(
            $this->findTaskOr404($task),
            !$request->query->has('prose')
        ));
    }

    /**
     * The drawer's Activity tab alone — the three keys {@see detailPayload()}
     * sends it under, for a device that reads the history online and holds
     * the rest of the task already (D6 of the mobile web-parity plan).
     *
     * GET /api/v1/tasks/{task}/history, and GET /tasks/items/{task}/history for the web
     *
     * `?before=<event id>` pages: only changes older than that event, a page of the same size.
     * `?before_at=<its stamp>` lets the page continue when that event has since been purged.
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function history(Request $request, int $task): JsonResponse
    {
        $asked = $request->validate(['before' => ['sometimes', 'integer', 'min:1'], 'before_at' => ['sometimes', 'date']]);
        $before = $asked['before'] ?? null;
        $timeline = app(TaskTimeline::class);

        return $this->ok([
            'timeline' => $timeline->for($this->findTaskOr404($task), $this->adminId(), TaskTimeline::LIMIT, $before === null ? null : (int) $before, $asked['before_at'] ?? null),
            'timeline_limit' => TaskTimeline::LIMIT,
            'timeline_more' => $timeline->hadMore(),
            // The reader's saved "All activity | Comments" choice, so a device that reads only this page has it.
            'history_filter' => app(TaskHistoryFilter::class)->for($this->adminId()),
        ]);
    }

    /**
     * One task, as a page of its own.
     *
     * GET /tasks/t/{task}
     *
     * ⚠️ WORK SURFACES PAGE 10, BATCH 10D — THE FLIP ITSELF. `Chrome::REACT`
     * has named `/t` since batch 10a, one batch ahead of this: the payload
     * this method hands `Inertia::render()` is exactly {@see detailPayload()},
     * the same array `show()` answers over JSON and the drawer fetches. Two
     * callers, one answer — a page that built its own would be the "second
     * place a task can be" that method's own docblock exists to prevent.
     *
     * ⚠️ AND IT IS INLINED RATHER THAN FETCHED, same as it always was. The
     * drawer opens over a screen the reader is already looking at, so a round
     * trip costs them nothing they can see; a page IS the round trip. Handing
     * the payload to `Inertia::render()` means a link pasted into a chat
     * paints the task on first load instead of showing a spinner over an
     * empty page.
     *
     * ⚠️ THE SCHEDULE CHROME USED TO BE BUILT HERE, NOT IN `detailPayload()` —
     * until work-surfaces page 10 stage 2, and this paragraph is rewritten
     * rather than deleted so the reason does not disappear with the code.
     * Until then `detailPayload()` was shared with `show()`'s JSON answer,
     * which nothing on an Inertia page's own JavaScript build read a
     * `schedule` prop out of: the drawer ran the vanilla `schedule-picker.js`
     * against `window.TASKS_REMINDER_ALL_DAY_HOUR` and the `js` group, and
     * building the array here kept it off a response nothing consumed. Stage
     * 2's React panel fetches this same task over `show()` — the panel opens
     * from Home and Search, not only from this page — and reads
     * `props.schedule` directly, so the array now lives in
     * {@see detailPayload()}, once, and both callers answer it the same way.
     * This method builds nothing of its own any more; it only spreads that
     * array.
     *
     * @param Request $request
     * @param int $task
     * @return InertiaResponse
     */
    public function page(Request $request, int $task): InertiaResponse
    {
        $found = $this->findTaskOr404($task);

        return $this->appScreen($request, 'App/Task', (string) $found->title, $this->detailPayload($found));
    }

    /**
     * Everything a task's detail panel draws, as an array.
     *
     * ⚠️ ITS OWN METHOD BECAUSE THERE ARE TWO WAYS IN NOW. The drawer fetches
     * it over {@see show()}; the task PAGE inlines the same array into its own
     * markup so a pasted link paints on first load instead of after a round
     * trip. Two callers, one answer — a page that built its own would be the
     * "second place a task can be" the detail partial exists to prevent.
     *
     * ⚠️ THE CALLER RESOLVES THE TASK. Both entry points go through
     * findTaskOr404(), which is where Task::visibleTo() is applied; this method
     * is handed something already checked and never checks again, so it must
     * never be called with a task straight off a request.
     *
     * ⚠️ `schedule` MOVED IN HERE FROM `page()` AT WORK-SURFACES PAGE 10 STAGE
     * 2 — see `page()`'s own docblock for the rule this replaces. Before stage
     * 2 this method deliberately left `schedule` out, because nothing but
     * `page()`'s own inlined payload read it; the React task panel now opens
     * from Home and Search too, over `show()`'s JSON answer, and reads
     * `schedule` off it the same way `page()`'s inlined props always did.
     * `allDayHour` and the picker's translated `labels` are
     * unchanged — only where they are assembled moved, from one caller's
     * method to the one both callers share.
     *
     * @param \App\Models\Task $found A task the caller has already resolved
     *        and access-checked.
     * @param bool $withHtml Also send `description_html` and each comment's
     *        `body_html` — only for `show()` without `?prose=1`; see there.
     * @return array<string, mixed>
     */
    private function detailPayload($found, bool $withHtml = false): array
    {
        // `subtasks.assignee` and `parent` because a sub-task is a task: the
        // drawer draws it with the same facts a top-level row gets, and can be
        // opened as one.
        //
        // ⚠️ DIRECT CHILDREN ONLY. Sub-tasks nest, and loading the whole
        // subtree here would put a task's entire tree in every drawer payload
        // to render one list. The COUNT of each child's own children comes
        // along instead, so a row that opens onto more says so.
        //
        // ⚠️ ORDERED LIKE EVERY OTHER PLACE SUB-TASKS ARE DRAWN, and by a
        // scope rather than by hand: where a sub-task sits is a membership's
        // fact now, and this payload names no board — see Task::inSiblingOrder(),
        // which is the reason that question still has an answer.
        //
        // ⚠️ ORDERED AT ALL, WHICH IT WAS NOT.
        // The relation declares no order, so this list came back in whatever
        // order the rows happened to be read — id order in practice. The list
        // view sorts the same children by (position, id), so a branch dragged
        // into shape there opened in the drawer in a DIFFERENT order, and the
        // drawer's own reordering had nothing to write into.
        $found->load([
            'subtasks' => fn ($query) => $query->with('assignee')
                ->withCount('subtasks')
                ->inSiblingOrder(),
            // ⚠️ `comments.reactions.admin` AND NOT A COUNT. The chips say who
            // as well as how many — hovering one names the people — so the
            // rows are needed anyway, and eager-loading them here is what
            // keeps a forty-comment thread from asking forty-one queries to
            // draw them.
            // ⚠️ ORDERED, OLDEST FIRST. The thread's sort toggle only ever
            // reverses what arrives, so it trusts the wire for the order — and
            // the relation declares none, so an edited or pinned row came back
            // wherever the engine happened to read it.
            // ⚠️ forReader(): the reader's OWN personal notes come with the thread,
            // nobody else's — Comment hides every personal row until asked.
            'comments' => fn ($query) => $query->forReader($this->adminId())->orderBy('created_at')->orderBy('id'),
            'comments.author', 'comments.attachments',
            // ⚠️ ORDERED, AND BY ID. The chips are drawn first-reacted-first so
            // the row does not reshuffle under somebody's finger as counts
            // change — which only holds if the rows arrive in that order. The
            // relation declares none, so without this they come back in
            // whatever order the engine happened to read them.
            'comments.reactions' => fn ($query) => $query->orderBy('id'),
            'comments.reactions.admin',
            'attachments', 'labels', 'assignee', 'parent',
            // The board it is on: the drawer names it, because it opens from
            // pages that span every space the reader belongs to.
            'space',
        ]);

        // ⚠️ THE READER'S OWN DAY, ASKED OF `HostClock` — never `Carbon::today()`
        // and never `APP_TIMEZONE`, which is the STORAGE zone (this file says so
        // again at the comment thread below, for `Formatter::date()`). "Is this
        // late" and "does this say Yesterday" are both questions about a
        // person's midnight, and the two people on one board are not always in
        // one place.
        $readerNow = Carbon::instance(app(HostClock::class)->nowFor($this->adminId()));

        foreach ($found->subtasks as $subtask) {
            // ⚠️ TWO FINISHED ANSWERS ABOUT `due_date`, FOR THE SAME REASON THE
            // ATTACHMENT'S `when_label` AND `size_label` ARE FINISHED HERE: a
            // browser deriving them is a second opinion, and in this case a
            // LATER one. The React panel's own words come from `web/dueLabel.ts`,
            // which rides the drawer bundle — fourteen sequentially-awaited
            // dynamic imports — so a sub-task due yesterday painted as
            // "2026-09-07" in ordinary ink and only then became "Yesterday" in
            // `--brick`. `DateCell.tsx` states the rule the rest of the product
            // already follows: "`said` arrives finished — `DueLabel::forDate()`
            // on the first paint", which is how `HomeScreen::taskRows()` and
            // `SearchScreen` have always sent one.
            //
            // ⚠️ THE BROWSER STILL DERIVES BOTH once it can, and these are its
            // fallback rather than its replacement — see `dueSaidFor()` in
            // `web/app/task/TaskSurface.tsx`. A row's date can move under the
            // reader (the sub-task composer holds a draft with no round trip at
            // all) and a page left open past midnight would otherwise keep
            // saying "Today".
            //
            // ⚠️ EMPTY, NOT A DASH, for a row with no date — `DueLabel::for()`'s
            // own contract: "a caller with nothing to say says nothing".
            $due = $subtask->due_date?->format('Y-m-d');

            $subtask->setAttribute('due_said', $due === null ? '' : DueLabel::for($due, $readerNow));
            // ⚠️ THE ROW'S OWN COMPLETION, exactly as the browser's `overdue()`
            // reads it: a sub-task finished last week is finished, not owed.
            // `date-field.js:52-67` said so originally; round 6 (2026-09-18)
            // deleted it, and the rule is now reproduced as `dueOverdueFor()`
            // in `web/app/task/TaskSurface.tsx:1241` and `isDueOverdue()` in
            // `web/app/mine/ListHost.tsx:1393`.
            $subtask->setAttribute(
                'due_overdue',
                $subtask->completed_at === null && DueLabel::lateBy($due, $readerNow) !== null
            );

            // A scalar, and then the relation is dropped: a sub-task row shows
            // a name, and serialising a whole User per row would put twenty
            // user records in a payload that needs twenty strings.
            $subtask->setAttribute('assignee_name', $subtask->assignee?->full_name);
            // ⚠️ AND THE SAME TWO LETTERS THE PEOPLE ROW USES, from the same
            // method. The row draws its assignee as an initials disc, and a
            // name split into initials in the browser instead would make one
            // person "MR" at the top of the panel and "MG" ten lines down —
            // exactly what peopleOn() computes them here to prevent.
            $subtask->setAttribute(
                'assignee_initials',
                $subtask->assignee === null ? null : $this->initials((string) $subtask->assignee->full_name)
            );
            // ⚠️ AND THE PHOTO, FOR THE SAME REASON THE LETTERS ARE HERE. The
            // assignee picker at the top of this panel draws people as faces —
            // /tasks/{space}/assignable has carried `avatar` since photos
            // existed — while every sub-task three lines below drew two
            // letters, so one colleague appeared twice in one panel as two
            // different things.
            //
            // ⚠️ NULL IS THE ORDINARY ANSWER, and the disc falls back to the
            // letters above: nobody has a photo until they choose one, and the
            // column itself is optional — urlFor() answers null for an absent
            // path, which is what a missing `avatar_path` attribute reads as.
            $subtask->setAttribute(
                'assignee_avatar',
                $subtask->assignee === null
                    ? null
                    : AvatarService::urlFor((int) $subtask->assignee->id, $subtask->assignee->avatar_path ?? null)
            );
            $subtask->unsetRelation('assignee');
        }

        // Where the reader is, when the thing they opened is a sub-task. The
        // drawer renders it as a link back up — without it a sub-task opened
        // from My Tasks is a task with no context at all.
        //
        // ⚠️ Read into a local FIRST, and the relation dropped after. Eloquent
        // resolves `->parent` to the attribute once one exists under that name,
        // and `toArray()` lets the relation win over the attribute — so setting
        // it without unsetting would serialise the whole parent row and read
        // back the wrong thing on the next line.
        //
        // ⚠️ AND ONLY A PARENT THE READER CAN SEE. A sub-task linked onto a
        // board on its own is readable there while its parent is not — the
        // design's parent-chip rule (2026-08-23 §3) — and the chip would read
        // a private task's title out loud. One `exists`, for one row.
        $parent = $found->parent;

        if ($parent !== null && !Task::visibleTo($this->adminId())->whereKey($parent->id)->exists()) {
            $parent = null;
        }

        $found->setAttribute(
            'parent',
            $parent === null ? null : ['id' => (int) $parent->id, 'title' => (string) $parent->title]
        );
        $found->unsetRelation('parent');

        // ⚠️ WHAT IT WAITS FOR, AND WHAT WAITS FOR IT — flattened to the three
        // facts the panel draws, not two lists of task rows. Asked of the
        // service, which is where the "is the table even there" guard lives:
        // between a deploy and its migrate, a drawer that 500s because a
        // feature has not arrived is worse than one that does not show it.
        $links = $this->dependencies->linksFor($found);

        $found->setAttribute('blocked_by', $links['blocked_by']);
        $found->setAttribute('blocking', $links['blocking']);

        // ⚠️ THE RELATIONS ARE DROPPED, for the reason `parent` is above:
        // `toArray()` lets a relation win over an attribute of the same name,
        // so a payload that set both would serialise two whole task rows per
        // link and read back the wrong shape.
        $found->unsetRelation('blockedBy');
        $found->unsetRelation('blocking');

        // How it repeats, if it does. Flattened to the fields the control
        // needs: the drawer draws a picker, not a database row.
        $found->setAttribute('recurrence', TaskRecurrenceService::wire($this->recurrences->ruleFor((int) $found->id)));

        // ⚠️ THE VIEWER'S OWN REMINDERS — R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md (D8). No UI reads
        // this yet (the drawer's Reminders column is R2); it rides along now
        // so that work does not also need a server round.
        $found->setAttribute('reminders', app(\App\Services\TaskReminders::class)->forTask((int) $found->id, $this->adminId()));

        // The drawer hides its comment box when this is false. Without it the
        // box keyed off edit rights alone, so a COMMENTER — the role whose
        // entire purpose is commenting — was shown a task they could not reply
        // to. The server refuses either way; this only stops the UI lying.
        //
        // ⚠️ ASKED OF THE TASK, NOT OF ITS HOME BOARD. A task can be on several
        // and the rights over it are the union of them, which is what the
        // service enforces — so asking the home here hid the comment box from
        // somebody the server would have accepted, on a board they were invited
        // to precisely so they could join in.
        //
        // ⚠️ CAPTURED IN A LOCAL, NOT RE-ASKED BELOW. `TaskAttachmentService::
        // store()` authorises an upload with this exact same call —
        // `canViewTask()` then `canCommentTask()`, commenter role, never
        // editor — so the three `rich_editor` chromes' own `uploads` flag
        // below is this value and not a second, independent computation of
        // it: two calls that happened to agree today is how a control comes
        // to be offered on a fact that quietly stopped matching the one the
        // server enforces.
        $viewerCanComment = $this->access()->canCommentTask($found, $this->adminId());

        $found->setAttribute('viewer_can_comment', $viewerCanComment);

        // Same reasoning for the editing controls: the drawer hides what the
        // reader cannot use, so it never offers a field whose save would 403.
        $found->setAttribute(
            'viewer_can_edit',
            $this->access()->canEditTask($found, $this->adminId())
        );

        // A commenter may close what was assigned to THEM, which is neither
        // "can edit" nor "can comment" on its own.
        $found->setAttribute(
            'viewer_can_complete',
            $this->access()->canEditTask($found, $this->adminId())
                || ($found->assigned_to !== null && (int) $found->assigned_to === $this->adminId())
        );

        // Per file, because the rule is per file: TaskAttachmentService lets the
        // uploader remove their own even without edit rights. Computed here so
        // the drawer never has to know who is signed in.
        $canEditSpace = $this->access()->canEditTask($found, $this->adminId());

        // ⚠️ ASKED ONCE, OUTSIDE THE LOOP, and asked at all because a .docx
        // preview is a PDF LibreOffice has to make first. The deploy hook does
        // not rebuild the Docker image, so an instance can be running this code
        // with no converter — and a tile offered there would 404 on every
        // click. See AttachmentDocumentConverter::isAvailable().
        $canConvert = app(AttachmentDocumentConverter::class)->isAvailable();

        // ⚠️ APPLIED TO BOTH COLLECTIONS, and that is the point of it being a
        // closure. `comments.attachments` is a SEPARATE relation holding
        // separate model instances, so a loop over `$found->attachments` alone
        // left every comment's own file with no `preview_kind` at all — the
        // drawer's chip fell through to a paperclip for an image it could have
        // drawn properly, and the branch that reads it was dead code.
        $describe = function ($attachment) use ($canEditSpace, $canConvert): void {
            $attachment->setAttribute(
                'viewer_can_delete',
                $canEditSpace
                    || ($attachment->uploaded_by !== null
                        && (int) $attachment->uploaded_by === $this->adminId())
            );

            // Whether the drawer may show it rather than only offer to save it.
            // Decided HERE, from the stored filename, so the JavaScript never
            // has to guess a type from a name — and so the answer is the same
            // one the preview route will give, rather than a second opinion
            // that could disagree with it. Null for a document on an instance
            // with no converter, for exactly that reason.
            $storedName = (string) $attachment->filename;
            $needsConverter = AttachmentPreview::needsConversion($storedName);

            $attachment->setAttribute(
                'preview_kind',
                $needsConverter && !$canConvert
                    ? null
                    : AttachmentPreview::kind($storedName)
            );

            // ⚠️ TWO FINISHED STRINGS, NOT TWO RAW COLUMNS. Leaving
            // `size_bytes` and `created_at` for the browser to format is
            // exactly the disagreement this page exists to stop: a byte count
            // rounded by `Intl.NumberFormat` and a date rendered against
            // whatever zone the SCREEN happens to be in are two ways a file
            // reads differently in two places. `sizeLabel()` is the same
            // rounding `fileSize()` in task-drawer.js used to do by hand
            // (that file is deleted, 2026-09-18, round 5, and nothing
            // recreated its own copy) — reused here rather than re-derived,
            // so the two can never disagree — and `Formatter::date()` asks
            // `HostClock` for the READER's own zone through
            // `readerTimezone()`, never `APP_TIMEZONE`, which is the STORAGE
            // zone.
            $attachment->setAttribute(
                'size_label',
                SpaceFileLister::sizeLabel((int) $attachment->size_bytes)
            );
            $attachment->setAttribute(
                'when_label',
                Formatter::date($attachment->created_at, true)
            );
        };

        foreach ($found->attachments as $attachment) {
            $describe($attachment);
        }

        foreach ($found->comments as $comment) {
            foreach ($comment->attachments as $attachment) {
                $describe($attachment);
            }
        }

        $adminId = $this->adminId();

        // Per comment, because the rule is per comment: only the author may
        // edit their own, and a space owner may remove anybody's.
        $canManage = $this->access()->canManageTask($found, $adminId);

        // ⚠️ ONE ANSWER FOR THE WHOLE THREAD, asked once. Pinning and reacting
        // are commenter-level and about the TASK, not about whose comment it
        // is — so unlike edit and delete below there is nothing per-row to
        // decide, and asking the access service per comment would be forty
        // identical questions.
        $canJoinIn = $this->access()->canCommentTask($found, $adminId);

        // ⚠️ LOADED ONLY IF SOMETHING IS ACTUALLY PINNED, unlike the relations
        // above it. `pinned_by` is null on effectively every comment in the
        // instance, so eager-loading it with the thread meant an extra query
        // against `admins` on every open of every task — the product's hottest
        // endpoint — to resolve a column that is null in every row it read.
        if ($found->comments->contains(fn ($comment): bool => $comment->isPinned())) {
            $found->comments->loadMissing('pinner');
        }

        // ⚠️ ONE CALL FOR THE WHOLE THREAD, the identical reason the `pinner`
        // load above is conditional rather than per-row: `HostDirectory::users()`
        // is NOT memoised — see its own docblock — so resolving each comment's
        // author one at a time would be a query per comment, the exact N+1 the
        // conditional load two lines up exists to dodge for `pinned_by`.
        $authorIds = $found->comments
            ->pluck('user_id')
            ->filter()
            ->map(static fn ($id): int => (int) $id)
            ->unique()
            ->values()
            ->all();

        $authors = $authorIds === [] ? [] : app(HostDirectory::class)->users($authorIds);

        foreach ($found->comments as $comment) {
            // ⚠️ FLATTENED TO `PersonRef`, THE IDENTICAL DEFECT `task.assignee`
            // CARRIED: `author` is eager-loaded above (`comments.author`) and
            // an unflattened comment ships it as the raw `User` row — `email`,
            // `is_superadmin`, the works — to anyone who can open the task.
            // Resolved from the batch above rather than `$comment->author`
            // directly, so a person's name here can never disagree with the
            // one `peopleOn()` resolves for the same id — and so this reads
            // `name`, never `full_name`: `HostDirectory::users()`'s own key is
            // already "full name, or the login handle when it was never
            // filled in".
            $authorId = $comment->user_id === null ? null : (int) $comment->user_id;
            $authorRow = $authorId === null ? null : ($authors[$authorId] ?? null);

            $comment->setAttribute('author', $authorRow === null ? null : [
                'id' => $authorRow['id'],
                'name' => $authorRow['name'],
                'initials' => $this->initials($authorRow['name']),
                'avatar' => $authorRow['avatar_url'],
            ]);
            $comment->unsetRelation('author');

            // ⚠️ FINISHED HERE, like the attachment's. A thread drawn in the
            // browser from the raw `created_at` would be a second opinion
            // about the reader's own day: `Formatter::date()` asks
            // `HostClock` for their zone, and `APP_TIMEZONE` is the STORAGE
            // zone, not theirs.
            $comment->setAttribute('when_label', Formatter::date($comment->created_at, true));

            $isAuthor = $comment->user_id !== null && (int) $comment->user_id === $adminId;

            $comment->setAttribute('viewer_can_edit', $isAuthor);
            $comment->setAttribute('viewer_can_delete', $isAuthor || $canManage);
            $comment->setAttribute('viewer_can_pin', $canJoinIn && !$comment->isPersonal());
            $comment->setAttribute('viewer_can_react', $canJoinIn);

            // Only ever true for the reader's own note, which is all they are sent.
            $comment->setAttribute('personal', $comment->isPersonal());

            // ⚠️ A BOOLEAN BESIDE THE TIMESTAMP, because `pinned_at` is what
            // the thread SORTS on and "is it pinned" is what a chip is drawn
            // from — a browser deriving the second from the first would be a
            // second opinion about a question already answered here.
            $comment->setAttribute('pinned', $comment->isPinned());
            // ⚠️ `relationLoaded()`, NOT `?->`. The relation is loaded above
            // only when the thread has a pin at all — reading it here on a
            // thread that has none would resolve it lazily, one query per
            // comment, which is the N+1 the conditional load exists to avoid.
            $comment->setAttribute(
                'pinned_by_name',
                $comment->relationLoaded('pinner') ? $comment->pinner?->full_name : null
            );
            $comment->unsetRelation('pinner');

            // ⚠️ GROUPED HERE, NOT IN THE BROWSER. The thread draws one chip
            // per emoji with a count and the names behind it; sending the raw
            // rows would mean every caller that renders comments — the drawer,
            // the page, whatever comes next — writing the same grouping again
            // and being free to disagree about it.
            $comment->setAttribute('reactions', $this->reactionsOn($comment, $adminId));
            $comment->unsetRelation('reactions');
        }

        // access-checked: the task was resolved through Task::visibleTo() above,
        // and this reads one row keyed by that task and the signed-in admin.
        $found->setAttribute(
            'viewer_is_following',
            DB::table('followers')
                ->where('task_id', $found->id)
                ->where('user_id', $adminId)
                ->exists()
        );

        // Who is on this task: whoever it is assigned to, then its followers —
        // the people a comment here reaches.
        $people = $this->peopleOn((int) $found->id, $found->assigned_to);
        $found->setAttribute('people', $people);

        // ⚠️ FLATTENED, THE SAME WAY parent/space/blockedBy/blocking ALREADY
        // ARE — this one never was, and it shipped the assignee's whole User
        // row (email, is_superadmin, the works, minus only $hidden) to
        // anyone who could open the task. `peopleOn()` two lines up already
        // resolved this exact person's name/initials/avatar for the picker;
        // reused here rather than resolved a second time, so the two never
        // have room to disagree.
        $assignee = null;

        foreach ($people as $person) {
            if ($person['assignee']) {
                $assignee = $person;

                break;
            }
        }

        $found->setAttribute('assignee', $assignee);
        $found->unsetRelation('assignee');

        // Spaces this task could be moved to: ones the reader may EDIT, since
        // the service refuses a target they cannot write to, and never the one
        // it is already in.
        $found->setAttribute('move_targets', $this->moveTargets($found, $adminId));

        // The board's own columns, so the drawer can say which one this task is
        // in and move it to another without the reader going back to the board
        // and dragging it. Sent with the task for the same reason the labels
        // and the custom fields are: the drawer opens from My Tasks, the
        // calendar and search, where the page has no idea which board it is
        // looking at and could not fetch them for itself.
        //
        // ⚠️ THE COLUMNS OF THE BOARD NAMED BELOW, NOT ALWAYS THE HOME'S.
        // Task::visibleTo() admits a task through ANY board it is on, so a task
        // reached through a board it was linked onto may be homed on a private
        // one — and that board's columns, labels and fields are not this
        // reader's to read. They get the board they reached it through
        // ({@see Task::shownSpace()}): its columns here, its labels and fields
        // further down, so the pickers still work.
        $visible = $this->access()->visibleSpaceIds($adminId);
        $homeSeen = in_array((int) $found->space_id, $visible, true);
        $space = $found->shownSpace($visible);

        $found->setAttribute('sections', $space === null ? [] : $this->sectionsOf($found, (int) $space->id));

        // WHICH BOARD THIS IS ON. The drawer opens from Home, the calendar
        // and search — pages that span every space the reader belongs to — and
        // a title with no board under it is a task the reader cannot place.
        //
        // ⚠️ SAME DANCE AS `parent` ABOVE: read the relation into a local, set
        // the attribute, then drop the relation. Eloquent's `toArray()` lets a
        // loaded relation win over an attribute of the same name, so without
        // the unset this would serialise the whole space row instead.
        //
        // `personal` is answered against THIS reader rather than by
        // Space::isPersonal(), which only says the space belongs to
        // somebody. Another admin's personal board is unreadable by
        // construction, so the two answers agree today — and if that ever
        // stops being true, "Personal task" must not be said about a board
        // that is somebody else's.
        //
        // ⚠️ A BOARD THIS READER CAN SEE, NOT ALWAYS THE HOME — `$space`, read
        // above with the columns.
        $found->setAttribute('space', $space === null ? null : [
            'id' => (int) $space->id,
            'name' => (string) $space->name,
            'personal' => $space->personal_user_id !== null
                && (int) $space->personal_user_id === $adminId,
        ]);
        $found->unsetRelation('space');

        // WHICH BOARDS IT IS ON, and where it sits on each. The drawer draws
        // this as a list with a section picker beside every row — the same
        // shape Asana's Projects block has — so each entry carries that board's
        // own sections rather than the drawer fetching them per row.
        //
        // ⚠️ ONLY BOARDS THIS READER MAY SEE. A task can be on a private board
        // they have no role in, and naming it here would disclose that board's
        // existence and its name through a task they reached some other way.
        //
        // ⚠️ AND THE RELATION IS DROPPED, exactly as `space` above drops its
        // own a few lines up and for the identical reason stated there:
        // *"Eloquent's `toArray()` lets a loaded relation win over an
        // attribute of the same name."* `Task::spaces()` is a real
        // `BelongsToMany` (`app/Models/Task.php:258-262`). Nothing eager-loads
        // it on this path today, so this changes no payload — but the day
        // anything does, every board row silently loses `sections`, `is_home`
        // and `can_edit` at once, which is precisely the shape of the "the new
        // space row has no section picker" report this was found under.
        $found->setAttribute('spaces', $this->boardsOf($found, $adminId));
        $found->unsetRelation('spaces');

        // ⚠️ FIX ROUND — `only_mine` DRIVES THE PHONE/DESKTOP FOLLOW CONTROLS
        // (`view.onlyMine`, `packages/core/view/drawer.ts`'s `onlyMine()`) and
        // the web's own Follow/add-person hiding — but `spaces` ABOVE is only
        // the LISTED, reader-visible half (`boardsOf()`'s own docblock). An
        // unlisted link — a sub-task whose parent was added with "Include
        // sub-tasks" off — or a private board the reader was since removed
        // from, both drop out of `spaces`, and a task other people can still
        // read would then look personal-only. This reads EVERY link row
        // (`linkedSpaceIds($id, false)`, the unlisted ones included) and the
        // `spaces` TABLE directly rather than through `Space::visibleTo()` —
        // that scope is an application-level membership filter, not RLS, and
        // is exactly the thing that must NOT narrow this particular answer.
        // No cross-tenant read is needed for it either: every link on this
        // task's own row lives in this task's own tenant, which is already
        // the active one on this connection.
        $found->setAttribute('only_mine', $this->onlyMinePayload($found, $adminId));

        // Time logged against this task, with the total the activity roll-up
        // is built from. Per entry, because withdrawing one is the author's or
        // a manager's act and the drawer draws the button against that answer
        // rather than offering something the server would refuse.
        $time = app(TaskTimeService::class);
        $spaceId = (int) $found->space_id;

        $found->setAttribute(
            'time_entries',
            $time->forTask((int) $found->id)->map(
                // ⚠️ THE SERVICE ANSWERS, not a second copy of the rule here.
                // This used to be `author || canManage`, while the service also
                // requires comment rights for the author branch — so an author
                // since narrowed to viewer was drawn a Delete button the server
                // then refused.
                fn ($entry): array => [
                    'id' => (int) $entry->id,
                    'minutes' => (int) $entry->minutes,
                    'entry_date' => $entry->entry_date?->format('Y-m-d'),
                    'note' => $entry->note,
                    // A null `user_id` is an erased account's hours — kept, unnamed.
                    'who' => $entry->user_id === null
                        ? __('app.js.time_former_member')
                        : ($entry->admin?->full_name ?: $entry->admin?->username),
                    'viewer_can_delete' => $time->mayChange($entry, $found, $adminId),
                ]
            )->all()
        );

        $found->setAttribute('time_total_minutes', $time->totalForTask((int) $found->id));
        // ⚠️ THE READER'S RUN, NOT THIS TASK'S. One admin has at most one clock
        // going, and the drawer has to be able to say so on the other eleven
        // tasks too — a control that simply vanished everywhere else would
        // leave somebody hunting for a timer they know they started. The
        // payload carries the task id it belongs to and the view compares.
        $openRun = $time->openRun($adminId);
        $found->setAttribute('time_run', $openRun === null ? null : $time->runPayload($openRun));
        // Logging is a commenter-level right, like completing: doing the work
        // and being unable to record it is not a state this product should have.
        $found->setAttribute('viewer_can_log_time', $this->access()->canCommentTask($found, $adminId));

        // The browser draws the Markdown itself (`task.prose` below says what
        // it needs to). The finished HTML below is for a tab that predates
        // that, and only `show()` without `?prose=1` sends it.
        //
        // ⚠️ AND WITH A RESOLVER, so `[[Rota]]` typed in a description is the
        // link the editor's `[[` trigger promised. {@see NoteWikiLinks::forTask()}
        // answers for the task's home board and only for notes THIS reader may
        // open: somebody on the task but not on its board must not be told
        // which notes are on it.
        $wiki = NoteWikiLinks::forTask($found, $adminId);

        if ($withHtml) {
            $found->setAttribute('description_html', TaskMarkdown::render($found->description, $wiki));
        }

        // ⚠️ WORK SURFACES PAGE 10, FIX BATCH V1 — the rich editor's own
        // chrome, for the description and the comment composer. Set as
        // ATTRIBUTES ON `$found`, not as a top-level sibling of `task` the
        // way `schedule` below is — unlike that chrome (translated labels and
        // a config value, identical wherever a schedule popover opens),
        // these props bake in ids built from THIS task's own id, so they are a
        // fact about this task rather than reusable furniture, and belong
        // beside `description` for the same reason that does.
        //
        // ⚠️ PROPS NOW, NOT 500 LINES OF RENDERED BLADE. The chrome is built
        // in the browser by `resources/js/web/rich/chrome.ts`, a line-by-line
        // port of `app.partials.rich-editor` — so what travels is the box's
        // own arguments. The partial's WORDS travel once for all three boxes,
        // as `rich_editor.labels` beside the task: they are identical on every
        // one of them, and {@see \App\Services\RichEditorChrome} says why they
        // cannot be `t()`d in the browser.
        //
        // ⚠️ `richHtml` IS NEVER PASSED HERE, the identical rule
        // `App\Services\NotesScreen::pane()` states for its own note editor:
        // `chrome` is the chrome, seeded EMPTY, and the task's own body ships
        // separately — `description` above, already on the wire — for the
        // container to inject into the contenteditable with `fill()`.
        //
        // ⚠️ THE IDS ARE SCOPED TO THIS TASK, NOT THE VANILLA'S BARE
        // `tasks-drawer-description-box`. The vanilla's own docblock
        // (`task-detail.blade.php`) requires "there must never be two of
        // these on one page" and relies on the Blade drawer and the task's
        // own Blade page never being included together to keep that true. On
        // an Inertia host the SAME invariant does not hold: `Shell.tsx`
        // mounts `TaskPanelHost` unconditionally on every route, including
        // `/t/{task}` itself, so a panel opened over a task's own page would
        // otherwise duplicate this task's ids — or, opened for a DIFFERENT
        // task, collide on the bare vanilla ones outright. Scoping by id
        // resolves the second case completely; the first (the SAME task open
        // as both the page and a panel at once) is not something any caller
        // in this codebase does today and is reported rather than solved
        // here.
        $descriptionBoxId = 'task-' . (int) $found->id . '-description-box';
        $descriptionValueId = 'task-' . (int) $found->id . '-description-body';

        // ⚠️ THE WORDS AND FLAGS COME FROM `RichEditorChrome::spec()` NOW —
        // only `box`/`value` (this task's own ids) and `uploads` (the
        // permission gate below) stay here. `spec()` ships a placeholder
        // `uploads` entry in the right ARRAY POSITION so overwriting it below
        // does not move it to the end — `DrawerPermissionPayloadTest`'s
        // `assertSame` on the whole `chrome` array checks order too.
        $descriptionChrome = ['box' => $descriptionBoxId, 'value' => $descriptionValueId]
            + RichEditorChrome::spec('description');
        // ⚠️ `$viewerCanComment`, NOT A FRESH CHECK AND NOT `viewer_can_edit`
        // — see that local's own comment above. `TaskAttachmentService::store()`
        // authorises an upload with the commenter role, so a control offered
        // on the editor role would draw a paperclip for somebody the endpoint
        // still refuses, and one withheld from a commenter who lacks edit
        // rights would hide a control the endpoint would have accepted.
        $descriptionChrome['uploads'] = $viewerCanComment;

        $found->setAttribute('description_editor', [
            'boxId' => $descriptionBoxId,
            'valueId' => $descriptionValueId,
            'chrome' => $descriptionChrome,
        ]);

        // ⚠️ THE COMMENT COMPOSER'S OWN CHROME, SEPARATE FROM ANY COMMENT.
        // `task-detail.blade.php:1525-1548`'s box is for a comment that does
        // not exist yet, so there is no seed at all — always empty, on every
        // task, which is also why remounting this island (a new task opened
        // in the panel) can never leak a half-typed draft from the task it
        // replaced: the props themselves carry nothing to leak.
        $commentBoxId = 'task-' . (int) $found->id . '-comment-box';
        $commentValueId = 'task-' . (int) $found->id . '-comment-body';

        // ⚠️ SEE `description_editor` ABOVE for why only `box`/`value`/`uploads`
        // are built here. `$viewerCanComment` — this box is only ever mounted
        // where the whole composer form is (`CommentComposer`'s own
        // `if (props.disabled) return null`, `disabled={!task.
        // viewer_can_comment}`), so the flag is never seen by a reader who
        // could not attach — restated here rather than relied upon, because
        // the endpoint's own gate is what this is answering to, not the
        // composer's visibility.
        $commentChrome = ['box' => $commentBoxId, 'value' => $commentValueId]
            + RichEditorChrome::spec('comment');
        $commentChrome['uploads'] = $viewerCanComment;

        $found->setAttribute('comment_composer', [
            'boxId' => $commentBoxId,
            'valueId' => $commentValueId,
            'chrome' => $commentChrome,
        ]);

        // ⚠️ THE COMMENT EDITOR'S OWN CHROME, MOVED INTO WHICHEVER ROW IS
        // BEING EDITED. The vanilla used to park ONE rich editor outside the
        // list and move it into the row being edited, because
        // web/rich/editor.ts wires every `[data-rich]` on the page once at
        // load (`task-detail.blade.php:1576-1615`, `task-drawer.js`'s own
        // `startEditComment()`, deleted 2026-09-18, round 5); React draws it
        // in place instead (`CommentThread.tsx`'s own `editor` prop) — the
        // same "one at a time" property, no moving.
        //
        // ⚠️ ITS OWN BOX, NOT THE COMPOSER'S — `task-detail.blade.php`'s own
        // reason: borrowing the composer's would put somebody's unsent draft
        // into the comment being edited and lose it when the edit was saved.
        $commentEditBoxId = 'task-' . (int) $found->id . '-comment-edit-box';
        $commentEditValueId = 'task-' . (int) $found->id . '-comment-edit-body';

        // ⚠️ SEE `description_editor` ABOVE. The composer's own flags,
        // because this edits what the composer wrote, and THREE rows not
        // five — an edit opens INSIDE a row already on screen.
        $commentEditChrome = ['box' => $commentEditBoxId, 'value' => $commentEditValueId]
            + RichEditorChrome::spec('commentEdit');
        $commentEditChrome['uploads'] = $viewerCanComment;

        $found->setAttribute('comment_editor', [
            'boxId' => $commentEditBoxId,
            'valueId' => $commentEditValueId,
            'chrome' => $commentEditChrome,
        ]);

        $comments = app(\App\Services\TaskCommentService::class);

        // ⚠️ AND THE DESCRIPTION'S OWN, now that a handle in one reaches the
        // person. A mention that notified somebody and is drawn as plain grey
        // prose tells the reader it did nothing — the comments below have been
        // chipped since they were written, for exactly that reason.
        $found->setAttribute(
            'description_mentions',
            $this->mentionsIn((string) ($found->description ?? ''), $found, $comments)
        );

        foreach ($found->comments as $comment) {
            // ⚠️ NO RESOLVER, AND THAT IS THE DECISION RATHER THAN AN OMISSION.
            // `note_links` has `from_note_id` and `from_task_id` and no column
            // for a comment, so a `[[Rota]]` typed in one could never be
            // indexed and Rota's panel could never point back at it. Drawing it
            // as a link anyway would be link-styled prose that resolves for
            // nobody and is listed nowhere — see TaskMarkdown's header, which
            // is where that argument was settled. The brackets somebody typed
            // stay brackets.
            if ($withHtml) {
                $comment->setAttribute('body_html', TaskMarkdown::render($comment->body));
            }

            // ⚠️ ONLY THE ONES THAT RESOLVED. A mention of somebody who cannot
            // see this space notifies nobody and stays plain text — drawing it
            // as a tag would tell the reader it reached a person it did not.
            // A personal note reaches nobody, so it has no "reached" chips.
            $comment->setAttribute(
                'mentions',
                $comment->isPersonal() ? [] : $this->mentionsIn((string) $comment->body, $found, $comments)
            );
        }

        // ⚠️ ONE `prose` FOR THE DESCRIPTION AND EVERY COMMENT, but `wiki` is built
        // from the description alone: comments never resolve (see the loop
        // above), so a title only a comment names must not be told to the
        // reader as a note that exists.
        $found->setAttribute('prose', ProseContext::for(
            [(string) $found->description, ...$found->comments->map(fn ($c) => (string) $c->body)->all()],
            $wiki,
            [(string) $found->description]
        ));

        // The picker's whole vocabulary, with the task: the drawer opens from My
        // Tasks too, where the page has no idea which space it is looking at
        // and could not fetch this for itself.
        //
        // access-checked: the labels of the board named above — the home when the
        // reader can see it, else one of theirs (`$homeSeen`) — plus the
        // org-wide ones. A private home's vocabulary is not theirs to read; the
        // labels ON the task still draw, on every board it is on (design §5).
        $available = Label::query()
            ->usableOn((int) $space?->id)
            ->orderBy('name')
            ->get(['id', 'name', 'color']);

        // The board's own fields, with this task's answers. Sent whole rather
        // than fetched separately: the drawer opens from My Tasks too, where
        // the page has no idea which board it is looking at and could not ask.
        //
        // ⚠️ `$readerNow`, THREADED — never a second `readerToday()` resolved
        // inside `forTask()` itself. This payload's other dates are already
        // finished against this same instant (see the note above `$readerNow`
        // itself); a date-typed field answering from a second resolution of
        // "today" is how two labels on one screen come to disagree.
        //
        // ⚠️ THE FIELDS OF THE BOARD NAMED ABOVE: a private home's names and
        // choices describe a board that is not this reader's. `forTask()` reads
        // the board off `space_id`, so a link-only reader's copy names the board
        // they see — whose fields this task may answer
        // ({@see TaskFieldService::setValue()} takes any board it is on).
        $found->setAttribute('custom_fields', match (true) {
            $homeSeen => app(TaskFieldService::class)->forTask($found, $readerNow),
            $space === null => [],
            default => app(TaskFieldService::class)->forTask((clone $found)->setAttribute('space_id', (int) $space->id), $readerNow),
        });

        // ⚠️ AND NO RAW ID OF WHAT THE READER CANNOT SEE. `task` is the model
        // itself, so its columns serialise: the home's id when it is not
        // theirs, a parent's id when that parent was hidden above. Nothing in
        // the drawer reads either — it reads `space.id` and `parent.id`.
        $found->makeHidden(array_merge(
            $homeSeen ? [] : ['space_id'],
            $found->parent_task_id !== null && $found->getAttribute('parent') === null ? ['parent_task_id'] : []
        ));

        // ⚠️ HELD, NOT RESOLVED TWICE. `hadMore()` answers about the call that
        // has just been made on THAT instance, so a second `app()` would be a
        // second, untouched service answering false for a timeline it never
        // built.
        $timeline = app(TaskTimeline::class);

        return [
            'task' => $found,
            'ai_steps_enabled' => AiSettings::forModule('tasks')->isUsable(),
            'available_labels' => $available,
            // The rows TaskEventRecorder has been writing on every task write
            // since the product shipped, read for the first time.
            'timeline' => $timeline->for($found, $adminId),
            // ⚠️ SENT SO THE PANEL CAN SAY IT. A list that silently stops at
            // fifty reads as a complete history — and the tab's own "oldest
            // first" then means the oldest of the most recent fifty, which is a
            // different claim from the one the button appears to make.
            'timeline_limit' => TaskTimeline::LIMIT,
            // ⚠️ AND WHETHER IT ACTUALLY WAS CUT, which the length alone cannot
            // say: a task with exactly fifty events answers with fifty rows and
            // nothing hidden, so the panel used to warn about rows that were all
            // in front of the reader. Read straight after for(), which is what
            // sets it.
            'timeline_more' => $timeline->hadMore(),
            // This reader's "All activity | Comments" choice for the timeline.
            'history_filter' => app(TaskHistoryFilter::class)->for($this->adminId()),
            // ⚠️ MOVED IN FROM `page()` AT WORK-SURFACES PAGE 10 STAGE 2 — see
            // this method's own docblock. The schedule panel's whole chrome:
            // the all-day cutoff hour, the reader's own day and the picker's
            // translated vocabulary, read by the React panel wherever it opens
            // from, not only from this task's own page.
            //
            // ⚠️ THE CLASS, NOT A THIRD HAND-TYPED COPY, WHICH IS WHAT STOOD
            // HERE. {@see ScheduleChrome} carried the same labels for `/` and
            // `/mine` while these were written out again for the drawer, and
            // `MineScheduleChromeTest::test_the_drawer_draws_the_panel_from_the_same_one_bundle()`
            // existed only to keep the two in step "until somebody folds it
            // in". `zoneNote` is what made folding it in compulsory rather
            // than tidy: it is built from the READER's zone, and a copy with
            // no reader in scope cannot compute one. `$readerNow` is the same
            // `HostClock::nowFor()` answer this payload's dates are already
            // finished against, so the panel's "Today" and the rows' "late"
            // cannot disagree either.
            'schedule' => ScheduleChrome::for($readerNow),
            // ⚠️ ONE BUNDLE FOR THREE BOXES, beside the task rather than on
            // it — the same split `schedule` above keeps, and for the same
            // reason. The description, the comment composer and the comment
            // editor each carry their OWN `chrome` (ids, placeholder, flags:
            // facts about this task) and all three say the SAME forty words,
            // so the words ride once. {@see RichEditorChrome} for why they
            // cannot be looked up in the browser at all.
            'rich_editor' => ['labels' => RichEditorChrome::labels()],
        ];
    }

    /**
     * The mentions in a comment that reached somebody, by id.
     *
     * ⚠️ THE SERVICE DECIDES WHO IS REACHED, not this. It is the same call the
     * notifier makes, so a tag in the thread and a notification in somebody's
     * bell are the same answer to the same question — and a mention of an
     * admin outside the space resolves to nobody in both.
     *
     * ⚠️ `id` ALONGSIDE `username` AND `name` — see `mention-contract.md` §6.
     * `id` is what a stored `<@id>` names and never goes stale; `username`
     * (which may be `''`) and `name` are still sent for whatever on this
     * surface still reads them.
     *
     * @param string $body
     * @param \App\Models\Task $task
     * @param \App\Services\TaskCommentService $comments
     * @return array<int, array{id: int, username: string, name: string}>
     */
    private function mentionsIn(string $body, $task, $comments): array
    {
        $ids = $comments->mentionedAdminIds($body, $task);

        if (!$ids) {
            return [];
        }

        // access-checked: the ids come from mentionedAdminIds(), which has
        // already filtered them to admins who can view this task through one of
        // the boards it is on.
        return array_values(array_map(static fn (array $person): array => [
            'id' => $person['id'],
            'username' => $person['username'],
            'name' => $person['name'],
        ], app(HostDirectory::class)->users($ids)));
    }

    /**
     * How many reactors one chip names before it says "and N more".
     *
     * ⚠️ A TOOLTIP'S WORTH, NOT A LIST. The chip already carries the true
     * count; these are the names, and past a handful they stop being a fact
     * somebody reads and become a string that overflows the tooltip and is
     * shipped in every drawer payload.
     */
    private const REACTION_NAMES = 8;

    /**
     * One comment's reactions, gathered per emoji.
     *
     * ⚠️ THE ORDER IS FIRST-REACTED, NOT COMMONEST. A row of chips that
     * reshuffles itself as counts change is a row nobody can press twice in the
     * same place — the second nod would land on whichever emoji had just
     * overtaken it. Ties on a count are also far commoner here than they look:
     * most comments carry two chips of one each.
     *
     * ⚠️ AND THE NAMES COME WITH IT, UP TO {@see self::REACTION_NAMES}. "3" says
     * how many; the chip's title says who, which is the fact somebody actually
     * wants when they hover one. The `count` is always the true total — it is
     * the number drawn on the chip — while `who` is the first few, because a
     * tooltip carrying two hundred names is one no tooltip can show and no
     * screen reader can usefully read out, shipped on every drawer open.
     *
     * @param \App\Models\Comment $comment
     * @param int $adminId
     * @return array<int, array{emoji: string, count: int, mine: bool,
     *         who: array<int, string>, more: int}>
     */
    private function reactionsOn($comment, int $adminId): array
    {
        $grouped = [];

        foreach ($comment->reactions as $reaction) {
            $emoji = (string) $reaction->emoji;

            if (!isset($grouped[$emoji])) {
                $grouped[$emoji] = [
                    'emoji' => $emoji,
                    'count' => 0,
                    'mine' => false,
                    'who' => [],
                    'more' => 0,
                ];
            }

            $grouped[$emoji]['count']++;

            // ⚠️ ASKED BEFORE THE NAME IS, and never inside the branch below.
            // Whether this chip is the READER's own decides how it is drawn and
            // what pressing it does; making it depend on the name being present,
            // or on the row landing inside the first few, would leave a reader
            // whose account has no full name unable to see that their own
            // reaction is on.
            if ((int) $reaction->user_id === $adminId) {
                $grouped[$emoji]['mine'] = true;
            }

            $name = (string) ($reaction->admin?->full_name ?? '');

            // ⚠️ A NAMELESS ROW IS NOT ONE OF THE FEW. It would spend a slot on
            // an empty string and read as ", , Marta" in the tooltip. It is not
            // counted into `more` either: "and 1 more" pointing at nobody is a
            // worse answer than saying nothing.
            if ($name === '') {
                continue;
            }

            if (count($grouped[$emoji]['who']) < self::REACTION_NAMES) {
                $grouped[$emoji]['who'][] = $name;
            } else {
                $grouped[$emoji]['more']++;
            }
        }

        return array_values($grouped);
    }

    /**
     * The people on a task: whoever it is assigned to, then its followers.
     *
     * ⚠️ ONLY OF ADMINS ALREADY ON THIS TASK, and the two letters are computed
     * here rather than in the browser, because a name split into initials in
     * two places is a person who is "MR" on one screen and "MG" on another.
     *
     * ⚠️ AND THE PHOTO, which this used to say did not exist. `admins` grew an
     * optional `avatar_path` and every other picker in the product has drawn
     * faces from it since — so the stack at the top of the drawer was the last
     * place a colleague was still two letters, directly above an assignee
     * picker showing their face. The column is OPTIONAL and asking for one that
     * is not there is a SQL error rather than a missing face, which is what
     * AvatarService::columnExists() is for; SpaceController guards it the same
     * way.
     *
     * The assignee comes first and is never repeated among the followers, so
     * somebody who is both appears once.
     *
     * @param int $taskId
     * @param int|null $assigneeId
     * @return array<int, array{id: int, name: string, initials: string,
     *         avatar: ?string, assignee: bool}>
     */
    private function peopleOn(int $taskId, ?int $assigneeId): array
    {
        // access-checked: keyed to a task already resolved through
        // Task::visibleTo(), and it reads nothing but the names of admins who
        // are already on it.
        $followerIds = DB::table('followers')
            ->where('task_id', $taskId)
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $ids = array_values(array_unique(array_filter(array_merge(
            $assigneeId === null ? [] : [(int) $assigneeId],
            $followerIds
        ))));

        if (!$ids) {
            return [];
        }

        // ⚠️ THE HANDLE NOW STANDS IN FOR A MISSING FULL NAME HERE TOO, and
        // that is a change. This row alone used to select `full_name` and skip
        // anybody whose was blank, while every other picker in the product fell
        // through to the login handle — which is exactly the "MR on one screen
        // and MG on another" inconsistency this method's own docblock argues
        // against. A follower with no full name was silently absent from the
        // stack; they are now drawn under their handle.
        //
        // The skip survives for somebody with NEITHER, because a disc with no
        // letters in it is not a person the reader can identify.
        $rows = app(HostDirectory::class)->users($ids);
        $people = [];

        foreach ($ids as $id) {
            $name = $rows[$id]['name'] ?? '';

            if ($name === '') {
                continue;
            }

            $people[] = [
                'id' => $id,
                'name' => $name,
                'initials' => $this->initials($name),
                // Null until somebody chooses one, which is the ordinary state:
                // the disc falls back to the letters above.
                'avatar' => $rows[$id]['avatar_url'],
                'assignee' => $assigneeId !== null && $id === (int) $assigneeId,
            ];
        }

        return $people;
    }

    /**
     * Two letters that stand for a name, or a `?` for a name with none.
     *
     * ⚠️ THE RULE ITSELF MOVED to {@see PersonInitials}, because the picker
     * that SETS an assignee is served by SpaceController and has to draw the
     * same person the same way. What is left here is this endpoint's answer for
     * a nameless admin: a disc always has something in it, and an empty one
     * reads as a rendering that failed rather than as a person without a name.
     *
     * @param string $name
     * @return string
     */
    private function initials(string $name): string
    {
        return PersonInitials::of($name) ?: '?';
    }

    /**
     * Spaces this task can be moved into.
     *
     * ⚠️ Filtered by EDIT rights, not by visibility. Moving a task somewhere
     * the reader can only read would be refused by the service, so offering it
     * is offering a 422 — and the picker is the one place that can tell the
     * difference before the click.
     *
     * @param \App\Models\Task $task
     * @param int $adminId
     * @return array<int, array{id: int, name: string}>
     */
    private function moveTargets($task, int $adminId): array
    {
        return Space::visibleTo($adminId)
            // ⚠️ THE TASK'S OWN WORKSPACE, for the reason spaceOptions()
            // gives at length: reads span every membership, so this offered
            // every workspace's boards as somewhere to move one task — and
            // the composite foreign key refuses the write, so the offer was a
            // 500 waiting under a menu. It also drew the reader's personal
            // board once per workspace, three rows all called "My tasks",
            // two of them wrong.
            ->where('tenant_id', (int) $task->tenant_id)
            ->whereNull('archived_at')
            ->where('id', '!=', $task->space_id)
            ->orderBy('name')
            ->get(['id', 'name'])
            ->filter(fn ($space): bool => $this->access()->canEdit((int) $space->id, $adminId))
            ->map(fn ($space): array => ['id' => (int) $space->id, 'name' => (string) $space->name])
            ->values()
            ->all();
    }

    /**
     * The board's columns as the drawer's picker needs them.
     *
     * ⚠️ THE UNSECTIONED BUCKET IS NOT IN HERE. It has no row in
     * `task_sections` — it is where a task is when it is in none of them — so
     * the drawer draws that option itself, exactly as the board draws that
     * column itself.
     *
     * ⚠️ EMPTY FOR A SUB-TASK, and that is the same answer the drawer reaches
     * on its own: a sub-task is drawn under its parent in every view, so it
     * gets no picker, and reading a board's columns to hand over a list nobody
     * will draw is a query per drawer open for nothing.
     *
     * @param Task $task
     * @return array<int, array{id: int, name: string, done: bool}>
     */
    /**
     * The boards a task is on, home first, as the drawer draws them.
     *
     * ⚠️ FILTERED TO WHAT THE READER MAY SEE. `linkedSpaceIds()` answers about
     * the TASK; this answers about the reader. A task can be on a private board
     * they have no role in — that is the whole point of being able to put one
     * somewhere shared — and naming it here would disclose the board's
     * existence and its name through a task reached some other way.
     *
     * ⚠️ `can_edit` PER ROW, because it differs per row. The reader may own the
     * campaign board and be a viewer on the team's, and the section picker
     * beside each one has to be a control on the first and a `<span>` on the
     * second. A greyed control says "you could change this, but not now", which
     * is not what a viewer's rights mean.
     *
     * ⚠️ THE SECTIONS TRAVEL WITH EACH BOARD. The drawer opens from My tasks,
     * the calendar and search, where the page has no idea which boards it is
     * looking at and could not fetch them for itself — the same reason the
     * labels and the custom fields are in this payload.
     *
     * ⚠️ NOT DRAWN FOR A SUB-TASK'S INHERITED ROWS. `linkedSpaceIds($id, true)`
     * asks for the LISTED memberships only, so a sub-task carried onto a board
     * with its parent does not offer that board as something to remove here —
     * removing it is removing the parent, which is done on the parent.
     *
     * @param \App\Models\Task $task
     * @param int $adminId
     * @return array<int, array<string, mixed>>
     */
    private function boardsOf($task, int $adminId): array
    {
        $ids = app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $task->id, true);

        if ($ids === []) {
            return [];
        }

        // access-checked: Space::visibleTo() is the product's own scope, and
        // it is what narrows the task's boards to the reader's.
        $spaces = Space::visibleTo($adminId)
            ->whereIn('id', $ids)
            ->get(['id', 'name', 'color', 'icon', 'personal_user_id'])
            ->keyBy('id');

        $sections = app(TaskSpaceService::class);
        $access = $this->access();
        $rows = [];

        // ⚠️ WALKED IN `linkedSpaceIds()` ORDER, which is home first. The first
        // row is the board the task calls home — what its activity link is
        // validated against and what every one-line summary names — and an
        // order that moved when somebody added a board would move that meaning
        // with it.
        foreach ($ids as $spaceId) {
            $space = $spaces->get($spaceId);

            if ($space === null) {
                continue;
            }

            $canEdit = $access->canEdit($spaceId, $adminId);

            $rows[] = [
                'id' => $spaceId,
                // The personal board answers to a translated name everywhere
                // else in this product, so it does here too.
                'name' => $space->personal_user_id === null
                    ? (string) $space->name
                    : __('app.personal_space'),
                'personal' => $space->personal_user_id !== null
                    && (int) $space->personal_user_id === $adminId,
                'color' => $space->color,
                // ⚠️ THE WHOLE FACE, from the one place that decides it. A
                // board can wear an emoji or a picture as well as a glyph, so a
                // payload carrying only the class describes a board that looks
                // like itself on every server-rendered screen and like a grey
                // rectangle here. Spread rather than listed: a client that
                // knows only `icon` still finds it, and still falls back to it.
                // {@see \App\Services\SpaceGlyph}.
                ...SpaceGlyph::payload($space),
                'is_home' => $spaceId === (int) $task->space_id,
                'section_id' => app(TaskSpaceLinkService::class)->sectionFor((int) $task->id, $spaceId),
                'can_edit' => $canEdit,
                // ⚠️ EMPTY FOR A SUB-TASK, like `sections` above: a sub-task is
                // drawn inside its parent in every view and takes no place in a
                // column, so a picker offering one would write a claim no
                // screen makes.
                'sections' => $task->parent_task_id !== null ? [] : $sections->sectionsFor($spaceId)
                    ->map(fn ($section): array => [
                        'id' => (int) $section->id,
                        'name' => (string) $section->name,
                        'done' => (bool) $section->is_done_section,
                    ])
                    ->all(),
            ];
        }

        return $rows;
    }

    /**
     * True only when EVERY board this task is on — listed or not, visible to
     * this reader or not — is this reader's own personal board.
     *
     * ⚠️ NOT {@see boardsOf()}'s LIST. That one is what the drawer draws, so
     * it is deliberately narrowed to listed, reader-visible boards; this one
     * is an access question, so it deliberately is not. A task with zero
     * links (which {@see TaskSpaceLinkService} says never happens once
     * created) answers false rather than vacuously true.
     *
     * @param \App\Models\Task $task
     * @param int $adminId
     * @return bool
     */
    private function onlyMinePayload($task, int $adminId): bool
    {
        $ids = app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $task->id);

        if ($ids === []) {
            return false;
        }

        $personalIds = Space::whereIn('id', $ids)
            ->where('personal_user_id', $adminId)
            ->pluck('id');

        if ($personalIds->count() !== count($ids)) {
            return false;
        }

        // ⚠️ MATCHING CORE'S OWN `onlyMine()` (`packages/core/view/drawer.ts`):
        // every board personal is not enough on its own. A follower who is
        // not the reader, or an assignee who is neither null nor the reader,
        // is somebody else this task is already shared with — the server
        // KNOWS this synchronously, so it must not answer true and leave the
        // phone/desktop's own offline hardening as the only place this is
        // caught.
        $otherFollower = DB::table('followers')
            ->where('task_id', $task->id)
            ->where('user_id', '!=', $adminId)
            ->exists();

        if ($otherFollower) {
            return false;
        }

        return $task->assigned_to === null || (int) $task->assigned_to === $adminId;
    }

    /**
     * @param \App\Models\Task $task
     * @param int $spaceId The board whose columns these are — the one the
     *        reader is shown, {@see Task::shownSpace()}.
     */
    private function sectionsOf($task, int $spaceId): array
    {
        if ($task->parent_task_id !== null) {
            return [];
        }

        return app(TaskSpaceService::class)
            ->sectionsFor($spaceId)
            ->map(fn ($section): array => [
                'id' => (int) $section->id,
                'name' => (string) $section->name,
                // The drawer says so on the option: a column that completes what
                // lands in it is not the same kind of choice as the others.
                'done' => (bool) $section->is_done_section,
            ])
            ->all();
    }

    /**
     * Create a task.
     *
     * POST /tasks/spaces/{space}/items
     *
     * @param TaskRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function store(TaskRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $task = $this->tasks->create((int) $found->id, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        $this->indexNewTask($task);

        return $this->ok(['task_id' => (int) $task->id]);
    }

    /**
     * Record what a NEW task's description points at, if it has one.
     *
     * ⚠️ THE `if` IS THE POINT. A create is not an edit: there are no previous
     * rows to delete, so a task made from the quick-add box — a title and
     * nothing else, which is most of them — has nothing to index and must not
     * pay a statement to discover that. An EDIT has no such shortcut: emptying
     * a description is exactly when the old rows have to go.
     *
     * @param Task $task
     * @return void
     */
    private function indexNewTask(Task $task): void
    {
        if (trim((string) ($task->description ?? '')) !== '') {
            $this->links()->forTask($task);
        }
    }

    /**
     * Add a task to the reader's own space.
     *
     * POST /tasks/personal/items
     *
     * ⚠️ ITS OWN ENDPOINT because the space is not something the CALLER may
     * name. A space id in the payload would let anybody post work into anybody
     * else's personal space by guessing a number; here the space is resolved
     * from the signed-in admin and cannot be anything else.
     *
     * ⚠️ THE SPACE IS MADE HERE, on first use — see
     * {@see TaskSpaceService::personalFor()}. Creating one for everybody who
     * opens a calendar would fill the space list with empty boards.
     *
     * ⚠️ AND IT IS ASSIGNED TO THEM. Without that a task added from the
     * cross-space calendar landed in a space nothing on that page lists and
     * vanished: My Tasks shows what is assigned to the reader, so a personal
     * task that is not assigned to them is one they have no way back to.
     *
     * @param TaskRequest $request
     * @return JsonResponse
     */
    public function storePersonal(TaskRequest $request): JsonResponse
    {
        // ⚠️ IGNORE ANY `tenant_id` ON THE REQUEST. The add-task box used to
        // name a company workspace so the create could land on that
        // workspace's "My tasks". There is one My tasks now, and
        // {@see TaskSpaceService::personalFor()} already builds it in the
        // personal workspace — but it also restores the session's active
        // tenant afterwards, so without the `actIn` below the task would be
        // inserted under the company tenant while the board lives in the
        // personal one, and `space_links_space_in_same_tenant` would refuse.
        try {
            $space = app(TaskSpaceService::class)->personalFor($this->adminId());
            TenantContext::actIn((int) $space->tenant_id);

            // ⚠️ array_merge, NOT `+`. The union operator keeps the LEFT
            // operand's value for a duplicate key, so a payload carrying
            // `assigned_to` won — and a personal task could be assigned to
            // somebody who cannot see the space it is in, which the service
            // then refused with an error the reader could not act on. The
            // assignee of a personal task is not the caller's to choose.
            $task = $this->tasks->create(
                (int) $space->id,
                array_merge($request->validated(), ['assigned_to' => $this->adminId()]),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        $this->indexNewTask($task);

        return $this->ok([
            'task_id' => (int) $task->id,
            // The caller has no other way to learn where it went, and the
            // calendar links a chip to the space it belongs to.
            'space_id' => (int) $space->id,
        ]);
    }

    /**
     * Edit a task's own fields.
     *
     * POST /tasks/items/{task}/update
     *
     * ⚠️ THE ONE ENDPOINT THIS PRODUCT'S PER-FIELD CONFLICT CHECK WAS BUILT FOR,
     * because it is the one that writes SEVERAL fields at once. An edit may
     * carry a `base` map — field name to the value the client last saw — and
     * each field is then written only if nobody has moved it since. Phase 4 of
     * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`.
     *
     * ⚠️ A CONFLICT REFUSES ONE FIELD AND NEVER THE REQUEST. One stale title
     * must not throw away the four good edits sent beside it — a phone and a
     * laptop belonging to ONE person produce this daily, not just two people
     * touching one task — so the unconflicted fields are written and the answer
     * names both values for the ones that were not. {@see conflicted()} argues
     * the 409.
     *
     * ⚠️ AND NO `base` IS TODAY'S BEHAVIOUR TO THE BYTE. Every caller written
     * before this phase sends none, and each of them still gets one `update()`
     * with the payload it always sent and a 200 with the same body.
     *
     * @param TaskRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function update(TaskRequest $request, int $task): JsonResponse
    {
        try {
            // P8: a description that left its room as the task went to the bin keeps its words (a comment there).
            if ($request->boolean('fork') && $request->has('description')
                && ($kept = $this->tasks->keepForkOnBinned($task, (string) $request->input('description'), $this->adminId())) !== null) {
                if ($kept === []) {
                    throw new NotFoundHttpException(); // the bin row already says them: today's answer
                }

                return $this->conflicted($kept);
            }
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        $found = $this->findTaskOr404($task);

        try {
            $split = $this->tasks->splitOnBase(
                $found,
                $request->edits(),
                $request->baseValues(),
                $this->adminId(),
                $request->boolean('fork')
            );

            // ⚠️ THE WRITE IS SKIPPED ONLY WHEN A CONFLICT LEFT NOTHING TO
            // WRITE. Saving an empty edit is not free — it stamps `updated_by`
            // and `updated_at`, so a wholly refused edit would show in the UI
            // as "edited by" the person whose edit was thrown away. The
            // condition is written from that end rather than as "apply is
            // empty", because a payload with no writable field in it and no
            // base at all must still take the path it always took.
            if ($split['conflicts'] === [] || $split['applied'] !== []) {
                $found = $this->tasks->update($found, $split['apply'], $this->adminId());

                // ⚠️ THE BACKLINKS INDEX, AND ONLY WHERE THE PROSE WAS WRITTEN.
                // A drawer save that moved a due date must not pay a DELETE and
                // an INSERT over `note_links`, and a conflict that refused the
                // description leaves the key out of `apply` — so the condition
                // is what was WRITTEN, not what was sent.
                if (array_key_exists('description', $split['apply'])) {
                    $this->links()->forTask($found);
                }
            }
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        // ⚠️ THE STORED VALUE COMES BACK, and only this one. The drawer draws
        // a source link from what it holds, and every other field in that panel
        // is re-read rather than assumed — the custom-field save says so out
        // loud ("Re-rendered from what came BACK, not from what was typed").
        // Answering with the column means a normalisation on the way in can
        // never leave the panel disagreeing with the row.
        $answer = ['source_url' => $found->source_url];

        // ⚠️ AND THE STORED DESCRIPTION WHEN ONE WAS WRITTEN: Focus ticks
        // again with it as `base`, and what it sent was trimmed on the way in.
        if (array_key_exists('description', $split['apply'])) {
            $answer['description'] = $found->description;
        }

        if ($split['conflicts'] !== []) {
            return $this->conflicted($split['conflicts'], $split['applied'], $answer);
        }

        return $this->ok($answer);
    }

    /**
     * Tick one box in a task's description, and change nothing else in it.
     *
     * POST /tasks/items/{task}/description/box
     *
     * ⚠️ THIS EXISTS BECAUSE NOT EVERY SCREEN THAT DRAWS A DESCRIPTION IS AN
     * EDITOR. In the drawer and on the task page the prose is a
     * contenteditable: a tick flips the input and web/rich/text.ts serialises
     * the whole box back to Markdown, which is right, because the reader is in an
     * editor and all of it is theirs. Focus draws {@see TaskMarkdown}'s output
     * instead — read-only HTML, not the editor's normalised DOM — so the same
     * round trip would rewrite bullets, wrapping and emphasis that nobody
     * touched, in prose the reader meant to tick one line of.
     *
     * ⚠️ THE INDEX IS ABOUT THE RENDERED HTML AND THE EDIT IS TO MARKDOWN, and
     * {@see TaskChecklist} is where those two are reconciled — including the
     * refusals, which are the point of it. A null answer means it could not be
     * done SAFELY: the box is gone, somebody else already ticked it, or the
     * scan and the render disagree about what the list is. None of those may
     * end with a different line being ticked instead.
     *
     * ⚠️ AND IT SAVES THROUGH THE SAME SERVICE AS EVERY OTHER EDIT, so the
     * rights, the audit column and the mention rules are the ones the product
     * already has. A tick names nobody new, so it notifies nobody.
     *
     * @param ChecklistBoxRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function checkDescriptionBox(ChecklistBoxRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $wanted = (bool) $request->validated('checked');

        $written = TaskChecklist::flip(
            $found->description,
            (int) $request->validated('index'),
            $wanted
        );

        // ⚠️ 409 AND NOT 422, and the difference matters to the reader. The
        // payload is fine and the act is legal; what has gone is the agreement
        // between the page in front of them and the row. The browser puts the
        // box back and says the description has moved on.
        if ($written === null) {
            return response()->json([
                'success' => false,
                'error' => __('app.description_box_stale'),
                'stale' => true,
                'description_html' => TaskMarkdown::render(
                    $found->description,
                    NoteWikiLinks::forTask($found, $this->adminId())
                ),
            ], 409);
        }

        try {
            $found = $this->tasks->update($found, ['description' => $written], $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        // A tick rewrites the Markdown, so it can carry a `[[Title]]` away with
        // it — TaskChecklist flips one box and hands back the WHOLE body.
        $this->links()->forTask($found);

        // ⚠️ RE-RENDERED FROM WHAT WAS STORED, never from what was sent. It is
        // the rule the custom-field save states in as many words, and here it
        // is also what lets the caller redraw a description that another
        // writer has changed underneath it.
        return $this->ok([
            'checked' => $wanted,
            'description_html' => TaskMarkdown::render(
                $found->description,
                NoteWikiLinks::forTask($found, $this->adminId())
            ),
        ]);
    }

    /**
     * "This one waits for that one."
     *
     * POST /tasks/items/{task}/depends-on
     *
     * ⚠️ BOTH TASKS ARE RESOLVED THROUGH THE SCOPE that makes a board the
     * reader cannot see a 404 rather than a 403 — the blocker as well as the
     * blocked one. `blocker_task_id` is a number somebody typed into a request,
     * and answering "that is on another board" about a task they cannot open
     * would confirm it exists.
     *
     * @param TaskDependencyRequest $request
     * @param int $task The task that WAITS.
     * @return JsonResponse
     */
    public function dependOn(TaskDependencyRequest $request, int $task): JsonResponse
    {
        $blocked = $this->findTaskOr404($task);
        $blocker = $this->findTaskOr404((int) $request->validated('blocker_task_id'));

        try {
            $this->dependencies->link($blocked, $blocker, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'blocker_task_id' => (int) $blocker->id,
            'title' => (string) $blocker->title,
            // Whether it is still in the way, which is what the row draws. A
            // blocker that is already finished blocks nothing.
            'open' => $blocker->completed_at === null,
        ]);
    }

    /**
     * What folding another task into this one would move.
     *
     * GET /tasks/items/{task}/merge-preview?from={id}
     *
     * ⚠️ A READ THAT ASSERTS THE WRITE'S RULES. The confirm dialog is built
     * from it, so a merge the server would refuse is refused here — with the
     * same sentence, before the reader has agreed to anything. One rule, one
     * place, two moments.
     *
     * ⚠️ AND THE COUNTS ARE THE POINT OF THE DIALOG. A merge that quietly eats
     * a thread is worse than no merge, so the panel says "3 comments, 2 files,
     * 1 sub-task, 4h" before it says "Merge".
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function mergePreview(Request $request, int $task): JsonResponse
    {
        $survivor = $this->findTaskOr404($task);
        $absorbed = $this->findTaskOr404((int) $request->query('from'));

        try {
            $moved = app(TaskMergeService::class)->preview($survivor, $absorbed, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'moved' => $moved,
            // The two titles, so the dialog can say which one survives without
            // the browser having to hold a second task's payload.
            'survivor' => (string) $survivor->title,
            'absorbed' => (string) $absorbed->title,
        ]);
    }

    /**
     * One search term as a LIKE pattern, with its metacharacters escaped.
     *
     * ⚠️ `%` AND `_` ARE OPERATORS IN A LIKE, and a search box hands them over
     * as ordinary typing. Unescaped, a lone `%` matches every task the reader
     * can see and offers the lot as duplicate candidates, while `report_v2`
     * quietly also matches `reportXv2`. The value is bound either way, so this
     * is a wrong result set rather than an injection.
     *
     * Same three replacements as {@see NoteController::like()},
     * {@see \App\Services\SpaceFilters} and
     * {@see \App\Services\TaskNoteFilters} — the backslash first, or
     * it would escape the escapes added after it.
     *
     * @param string $term
     * @return string
     */
    private function likePattern(string $term): string
    {
        return \App\Support\LikeSearch::contains($term);
    }

    /**
     * Fold another task into this one.
     *
     * POST /tasks/items/{task}/merge
     *
     * ⚠️ THE TASK IN THE URL SURVIVES. The payload names the one that goes to
     * the bin, and there is no flag to reverse it — see
     * {@see TaskMergeService}. The panel's swap control flips which id is in
     * the URL, which is the only place the direction is written down.
     *
     * @param TaskMergeRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function merge(TaskMergeRequest $request, int $task): JsonResponse
    {
        $survivor = $this->findTaskOr404($task);
        $absorbed = $this->findTaskOr404((int) $request->validated('from_task_id'));

        try {
            $moved = app(TaskMergeService::class)->merge($survivor, $absorbed, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['moved' => $moved]);
    }

    /**
     * Cut a dependency.
     *
     * POST /tasks/items/{task}/depends-on/remove
     *
     * @param TaskDependencyRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function undependOn(TaskDependencyRequest $request, int $task): JsonResponse
    {
        $blocked = $this->findTaskOr404($task);
        $blocker = $this->findTaskOr404((int) $request->validated('blocker_task_id'));

        try {
            $this->dependencies->unlink($blocked, $blocker, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Replace the labels on a task.
     *
     * POST /tasks/items/{task}/labels
     *
     * @param TaskLabelsRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function labels(TaskLabelsRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->setLabels(
                $found,
                array_map('intval', (array) $request->validated('label_ids')),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Replace the VIEWER'S OWN reminders on a task — R1 of
     * dev-docs/2026-09-25-multiple-task-reminders.md (D4).
     *
     * PUT /tasks/items/{task}/reminders
     *
     * ⚠️ VIEWING IS ENOUGH. `findTaskOr404()` already resolves through
     * `Task::visibleTo()`, which is the whole of this endpoint's access rule
     * — "anyone who can see the task can add reminders for themselves." No
     * `assertCanEditTask()`, unlike `labels()` above: a reminder is the
     * viewer's own, not a property of the task itself.
     *
     * @param TaskReminderRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function reminders(TaskReminderRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $rows = app(\App\Services\TaskReminders::class)->replace(
                $found,
                $this->adminId(),
                (array) $request->validated('reminders')
            );
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['reminders' => $rows->map(fn ($row): array => $row->spec())->values()->all()]);
    }

    /**
     * Assign a task, or clear its assignee.
     *
     * POST /tasks/items/{task}/assign
     *
     * @param AssignTaskRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function assign(AssignTaskRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $assignee = $request->validated('assigned_to');

        try {
            $this->tasks->assign($found, $assignee === null ? null : (int) $assignee, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            // Carries the assignee id so the UI can offer to add them rather
            // than silently granting them the space.
            return $this->assigneeRefused($e);
        }

        return $this->ok();
    }

    /**
     * Drag a card.
     *
     * POST /tasks/items/{task}/move
     *
     * ⚠️ TWO WIRES, ONE ENDPOINT. `after_id`/`before_id` name the rows the card
     * now sits between — phase 3 stage 5 of
     * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md` — and
     * `position` is the absolute index every client sent before it. Both are
     * passed straight through; the service decides which one it reads, and
     * refuses a neighbour that is not in the group the card is landing in with a
     * 422 rather than dropping it at the end.
     *
     * ⚠️ AND `position` IS NOT GOING ANYWHERE IN THIS COMMIT. `public/sw.js`
     * caches board pages deliberately, so a reader on a cached page after a
     * deploy is running the OLD JavaScript and posts the OLD shape. Stage 3.6
     * removes it, once none can.
     *
     * @param MoveTaskRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function move(MoveTaskRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $sectionId = $request->validated('section_id');

        try {
            $spaceId = $request->validated('space_id');
            $afterId = $request->validated('after_id');
            $beforeId = $request->validated('before_id');
            $anchor = $request->validated('at');

            $this->tasks->move(
                $found,
                $sectionId === null ? null : (int) $sectionId,
                $this->adminId(),
                $spaceId === null ? null : (int) $spaceId,
                $afterId === null ? null : (int) $afterId,
                $beforeId === null ? null : (int) $beforeId,
                $anchor === null ? null : (string) $anchor
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['completed' => $found->fresh()?->completed_at !== null]);
    }

    /**
     * Move a task to a different space.
     *
     * POST /tasks/items/{task}/move-to-space
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function moveToSpace(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $target = $this->intValue($request->input('space_id'));

        // Resolved through the scope, so a target the admin cannot see is a
        // 404 and never an error message confirming it exists.
        $this->findSpaceOr404($target);

        try {
            $this->tasks->moveToSpace($found, $target, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * Transfer a task from the caller's personal workspace to a company workspace.
     *
     * POST /tasks/items/{task}/transfer
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function transfer(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $target = $this->intValue($request->input('space_id'));
        $sectionId = $request->filled('section_id') ? $this->intValue($request->input('section_id')) : null;

        $this->findSpaceOr404($target);

        try {
            app(\App\Services\TaskTransferService::class)->transfer($found, $target, $sectionId, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * Put a task on another board.
     *
     * POST /tasks/items/{task}/spaces
     *
     * ⚠️ THIS GRANTS ACCESS. Everyone who can see the target board can now read
     * this task's description, its comments, its attachments and its whole
     * timeline. The service demands editor on both ends for exactly that
     * reason; this method only carries the request to it.
     *
     * @param SpaceLinkRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function linkSpace(SpaceLinkRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $target = (int) $request->validated('space_id');

        // Resolved through the scope, so a board the admin cannot see is a 404
        // and never an error message confirming it exists.
        $this->findSpaceOr404($target);

        $sectionId = $request->validated('section_id');

        try {
            app(TaskSpaceLinkService::class)->link(
                $found,
                $target,
                $sectionId === null ? null : (int) $sectionId,
                $this->adminId(),
                // ⚠️ `?? true`, NOT `boolean()`. An absent key means inherit —
                // see the request class for why this one boolean reads the
                // opposite way round from the others in this product.
                (bool) ($request->validated('include_subtasks') ?? true)
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['spaces' => app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $found->id, true)]);
    }

    /**
     * Take a task off a board.
     *
     * POST /tasks/items/{task}/spaces/remove
     *
     * ⚠️ AND THIS CAN REVOKE IT — including from the task's own assignee, who
     * would then hold work that has left their My tasks, their deadline bell
     * and their daily digest with nobody told. The first press answers 409
     * naming everybody at risk and writes nothing; the second carries
     * `confirm`. See {@see AssigneeWouldLoseAccess} for why it warns rather
     * than refuses.
     *
     * @param SpaceLinkRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function unlinkSpace(SpaceLinkRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $target = (int) $request->validated('space_id');

        $this->findSpaceOr404($target);

        try {
            app(TaskSpaceLinkService::class)->unlink(
                $found,
                $target,
                $this->adminId(),
                (bool) $request->validated('confirm')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeWouldLoseAccess $e) {
            return $this->confirmNeeded($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['spaces' => app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $found->id, true)]);
    }

    /**
     * Name a different board as the task's home.
     *
     * POST /tasks/items/{task}/spaces/home
     *
     * @param SpaceLinkRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function homeSpace(SpaceLinkRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $target = (int) $request->validated('space_id');

        $this->findSpaceOr404($target);

        try {
            app(TaskSpaceLinkService::class)->setHome($found, $target, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['space_id' => (int) $found->fresh()?->space_id]);
    }

    /**
     * The boards this task could be added to.
     *
     * GET /tasks/items/{task}/spaces/options
     *
     * ⚠️ BOARDS THE ACTOR MAY **EDIT**, not merely see. Offering one they can
     * only read is offering a refusal — and the boards the task is already on
     * are left out, because the control that reads this is an "add" and the
     * ones it is already on are drawn above it.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function spaceOptions(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $adminId = $this->adminId();

        $already = app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $found->id, true);

        // ⚠️ THE TASK'S OWN WORKSPACE, AND NO OTHER. Reads span every
        // workspace the reader is in, so this list offered a 4L1 task the
        // reader's personal board in Ripa Network — and taking the offer was a
        // 23503 on `space_links_task_in_same_tenant`, a 500 under a menu. A task
        // cannot move between workspaces (the separation design, §5.1); the
        // service refuses it, and the picker does not offer what it refuses.
        $options = $this->editableSpaceOptions((int) $found->tenant_id, $already);

        $names = Workspaces::names();
        $personalTenantId = (int) (DB::table('tenants')->where('personal_for_user_id', $adminId)->value('id') ?? 0);

        $transferSpaces = [];
        // ⚠️ ONE "MY TASKS" → ANY COMPANY BOARD IS A TRANSFER, not a link.
        // Same-tenant `spaces` above stay empty for a personal task (the home
        // board is already linked); these are the boards in every other
        // workspace the reader may edit. Offered whenever the task is in the
        // personal workspace — `several` is not the gate: a person in one
        // company still has somewhere to join.
        if ((int) $found->tenant_id === $personalTenantId && $personalTenantId !== 0) {
            $otherSpaces = Space::visibleTo($adminId)
                ->where('tenant_id', '!=', $personalTenantId)
                ->whereNull('archived_at')
                ->whereNull('personal_user_id')
                ->with(['teamGrants.team'])
                ->orderBy('name')
                ->get(['id', 'name', 'color', 'icon', 'tenant_id']);

            foreach ($otherSpaces as $otherSpace) {
                if (!$this->access()->canEdit((int) $otherSpace->id, $adminId)) {
                    continue;
                }
                $transferSpaces[] = [
                    'id' => (int) $otherSpace->id,
                    'name' => (string) $otherSpace->name,
                    'color' => $otherSpace->color,
                    'workspace' => $names[(int) $otherSpace->tenant_id] ?? null,
                    'workspace_id' => (int) $otherSpace->tenant_id,
                    ...SpaceGlyph::payload($otherSpace),
                    // ⚠️ TEAMS TOO, SAME AS `spaces` ABOVE. The React picker
                    // groups transfer destinations by workspace first; teams
                    // stay available if a later surface wants them.
                    'teams' => $otherSpace->teamGrants
                        ->filter(static fn ($grant): bool => $grant->team !== null)
                        ->unique(static fn ($grant): int => (int) $grant->team_id)
                        ->map(static fn ($grant): array => [
                            'id' => (int) $grant->team_id,
                            'name' => (string) $grant->team->name,
                        ])
                        ->values()
                        ->all(),
                ];
            }
        }

        return $this->ok([
            'spaces' => $options,
            'transfer_spaces' => $transferSpaces,
            // Whether the Include-sub-tasks question is worth asking at all.
            'has_subtasks' => $found->subtasks()->exists(),
            'workspace' => $names[(int) $found->tenant_id] ?? null,
            'several_workspaces' => Workspaces::several($names),
            'is_personal' => (int) $found->tenant_id === $personalTenantId,
            'personal_workspace_id' => $personalTenantId,
        ]);
    }

    /**
     * Who can see this task, and through which spaces.
     *
     * GET /tasks/items/{task}/access
     *
     * ⚠️ A READ, AND ITS OWN REQUEST. The drawer's payload is already the
     * largest in the product and this is the one question in it nobody asks on
     * most opens: {@see TaskAccessService::adminsWhoCanView()} walks every
     * module viewer against every space the task is on, which is cheap once and
     * pointless on a panel opened to read a description. The Access popover
     * fetches it when it opens, like the space-add picker does.
     *
     * ⚠️ NOT `boardsOf()`, WHICH ANSWERS A DIFFERENT QUESTION. That one lists
     * the spaces the task is FILED on — `linkedSpaceIds(…, true)`, listed
     * memberships only — because the block it feeds offers a section picker and
     * a Remove for each. Access flows down the unlisted links too: a sub-task
     * carried onto a space with its parent is readable by that space's members
     * and appears on no list. {@see TaskAccessService::taskSpaceIds()} is the
     * set the permission code itself decides with, so it is the set this
     * answers from — anything narrower would be a panel that says "who can see
     * this" and names fewer people than can.
     *
     * ⚠️ STILL FILTERED TO SPACES THE READER MAY SEE, for the reason
     * {@see boardsOf()} states: a task can be on a private space the reader has
     * no role in, and naming it here would disclose the space and its members
     * through a task reached some other way. The popover says so in a line that
     * is drawn WHETHER OR NOT anything is hidden — a caveat shown only when
     * there is something to hide is itself the disclosure it was avoiding.
     *
     * ⚠️ NAMING A SPACE'S READERS DISCLOSES NOTHING NEW. The same list is the
     * assignee picker and the assignee filter on that space
     * ({@see SpaceController::assignableAdmins()}), and this only names spaces
     * the reader can already open.
     *
     * ⚠️ NOT NAMED `access()`, which is taken. {@see ResolvesTaskAccess} gives
     * every controller in this product a protected `access()` returning the
     * TaskAccessService, and a public method of that name here overrides it —
     * so the first `$this->access()->…` inside this very method called ITSELF
     * with no argument. PHP has nothing to say about that until the request
     * runs.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function accessPanel(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $adminId = $this->adminId();

        // Home first, then the rest in link order — the same order the spaces
        // block is drawn in, so the two lists over one task agree.
        $ids = array_values(array_unique(array_merge(
            [(int) $found->space_id],
            $this->access()->taskSpaceIds((int) $found->id, (int) $found->space_id)
        )));

        // access-checked: Space::visibleTo() is the product's own scope, and
        // it is what narrows the task's spaces to the reader's.
        $spaces = Space::visibleTo($adminId)
            ->whereIn('id', $ids)
            ->get(['id', 'name', 'color', 'icon', 'personal_user_id'])
            ->keyBy('id');

        $spaces_on = [];
        $everyone = [];

        foreach ($ids as $spaceId) {
            $space = $spaces->get($spaceId);

            if ($space === null) {
                continue;
            }

            $readers = $this->access()->adminsWhoCanView($spaceId);
            $everyone = array_merge($everyone, $readers);

            $spaces_on[] = [
                'id' => $spaceId,
                // The personal space answers to a translated name everywhere
                // else in this product, so it does here too.
                'name' => $space->personal_user_id === null
                    ? (string) $space->name
                    : __('app.personal_space'),
                'color' => $space->color,
                // ⚠️ THE WHOLE FACE, from the one place that decides it. A
                // board can wear an emoji or a picture as well as a glyph, so a
                // payload carrying only the class describes a board that looks
                // like itself on every server-rendered screen and like a grey
                // rectangle here. Spread rather than listed: a client that
                // knows only `icon` still finds it, and still falls back to it.
                // {@see \App\Services\SpaceGlyph}.
                ...SpaceGlyph::payload($space),
                'is_home' => $spaceId === (int) $found->space_id,
                'readers' => $readers,
            ];
        }

        return $this->ok([
            'spaces' => $spaces_on,
            // ⚠️ A MAP, NOT A LIST PER SPACE. Most people can read most spaces,
            // so the same twenty names would otherwise travel once per space;
            // the browser joins on the id it already has.
            'people' => $this->peopleByIds(array_values(array_unique($everyone))),
        ]);
    }

    /**
     * Admins by id, drawn the way every other face in this product is drawn.
     *
     * ⚠️ A NAMELESS ADMIN IS STILL LISTED, unlike {@see peopleOn()}, which
     * skips one. That list is who is ON the task and a row with no name says
     * nothing; this list is who can SEE it, and dropping somebody from that
     * answer because their profile is incomplete is the one failure this panel
     * must not have. The login handle stands in.
     *
     * @param int[] $ids
     * @return array<string, array{id: int, name: string, initials: string, avatar: ?string}>
     */
    private function peopleByIds(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        // ⚠️ THE PHOTO COLUMN GUARD LIVES IN HostDirectory NOW, and it still
        // matters for the reason this block used to state: asking for a column
        // that is not there is a SQL error rather than a missing face, and a
        // deploy checks the code out before it migrates.
        //
        // access-checked: the ids come from adminsWhoCanView() on spaces this
        // reader can already open, and nothing but a name and a face is read.
        $people = [];

        foreach (app(HostDirectory::class)->users($ids) as $id => $person) {
            $people[(string) $id] = [
                'id' => $person['id'],
                'name' => $person['name'],
                'initials' => $this->initials($person['name']),
                'avatar' => $person['avatar_url'],
            ];
        }

        return $people;
    }

    /**
     * Turn a task into a space of its own.
     *
     * POST /tasks/items/{task}/to-space
     *
     * ⚠️ THE ASANA ACT PEOPLE ASK FOR BY NAME. A task turns out to be a
     * project: its sub-tasks are the work, its description is the brief, and
     * one card with eleven children has stopped being a useful shape.
     *
     * ⚠️ IT ANSWERS WITH A URL, like the note conversion beside it in the same
     * menu — the task this was asked about is in the bin by the time the reply
     * arrives, so a reload would answer "what happened to it" with a 404. The
     * browser navigates instead.
     *
     * ⚠️ THE WARNING IS THE CALLER'S, and it does not stop to argue: what this
     * grants (the sub-tasks' assignees become members) and what it drops (this
     * task's own comments, files and labels) are stated before anybody agrees.
     * See convertToSpace() in web/menu/row.ts.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function toSpace(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $space = app(TaskSpaceService::class)->fromTask($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (AssigneeHasNoAccess $e) {
            // ⚠️ REACHABLE HERE, AND IT DOES NOT LOOK IT. fromTask() makes every
            // sub-task assignee a member of the new space precisely so the move
            // is not refused — but membership is not access: visibleSpaceIds()
            // returns nothing at all for an admin who fails canViewApp(), so
            // a sub-task still held by a DEACTIVATED colleague, or by one whose
            // Tasks grant was taken away, is refused however many rows were
            // written for them. Nothing nulls `assigned_to` when an account is
            // switched off, so this is ordinary, not exotic. Without this arm it
            // was a 500 — AssigneeHasNoAccess extends Exception and is neither
            // of the two above — where every other endpoint that can reach
            // moveToSpace() answers 422 and names the person.
            return $this->assigneeRefused($e);
        }

        return $this->ok([
            'space_id' => (int) $space->id,
            'url' => SpacePath::for((int) $space->id, $space->name),
        ]);
    }

    /**
     * Mark a task done.
     *
     * POST /tasks/items/{task}/complete
     *
     * @param int $task
     * @return JsonResponse
     */
    public function complete(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        // Read BEFORE the write: completing a repeating task repoints its rule
        // at the successor, so afterwards there is nothing left to compare.
        $repeatedBefore = $this->stillTheLiveOccurrence((int) $found->id);

        try {
            $this->tasks->complete($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        // ⚠️ WHOSE MARKERS THE PAGE HAS TO REDRAW. Finishing this task takes it
        // out of the way of everything that waits for it directly, and each of
        // those rows is on screen carrying a count rendered before the tick. A
        // page that did not adjust them went on asking "this is still waiting
        // for 1 unfinished task" about work that was free to start, and the
        // reader learns to dismiss the question. Direct dependents only: a task
        // two links away is not released by this one.
        return $this->ok([
            'dependents' => $this->dependencies->directDependentIds((int) $found->id),
            // ⚠️ THE COMPLETED TASK'S OWN CHILDREN, NEVER THE SUCCESSOR'S. A
            // repeating parent's open children stay put — only the
            // `repeats_with_parent` ones are copied onto the new occurrence
            // ({@see \App\Services\TaskService::copyRepeatingDescendants()}) —
            // so "3 sub-tasks still open" always names rows still parented on
            // `$found`, unfiltered like the tick itself.
            'openSubtaskIds' => $this->openSubtaskIds((int) $found->id),
            // ⚠️ WHETHER A SUCCESSOR APPEARED, so a caller that patched its own
            // screen knows when it cannot. Ticking a sub-task changes two facts
            // the browser already holds — that row's done state and the
            // parent's progress — and the drawer patches both rather than
            // re-fetching the whole task. A REPEATING one also produces a task
            // nobody on that screen has ever seen, which no patch can invent.
            //
            // ⚠️ ASKED AS A FACT, NOT PREDICTED. The rule is repointed at each
            // new occurrence, so "it no longer points at this task" is the
            // spawn having happened rather than a guess from a flag that was
            // read before it. A rule that ENDED — its last occurrence — answers
            // true here too, and a re-fetch is the safe answer to that.
            'repeated' => $repeatedBefore && !$this->stillTheLiveOccurrence((int) $found->id),
        ]);
    }

    /**
     * Open, non-trashed direct children of a task, unfiltered and
     * unauthorised — the toast offers every one and the bulk endpoint refuses
     * what the actor cannot complete.
     *
     * @param int $taskId
     * @return array<int, int>
     */
    private function openSubtaskIds(int $taskId): array
    {
        return Task::where('parent_task_id', $taskId)
            ->whereNull('completed_at')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Whether a repeat rule still names this task as its live occurrence.
     *
     * ⚠️ THE TABLE IS ASKED ABOUT FIRST, the way TaskDependencyService asks
     * about its own: a deploy checks the code out and then migrates, so new
     * code runs against the old schema for as long as that takes. No table
     * means no repeat, which is the answer that makes the caller patch in
     * place — the cheap path, and the right one on an instance with no
     * recurrences.
     *
     * @param int $taskId
     * @return bool
     */
    private function stillTheLiveOccurrence(int $taskId): bool
    {
        if (!Schema::hasTable('recurrences')) {
            return false;
        }

        // access-checked: an existence check keyed by a task already resolved
        // through Task::visibleTo(), reading no content.
        return DB::table('recurrences')->where('task_id', $taskId)->exists();
    }

    /**
     * Reopen a completed task.
     *
     * POST /tasks/items/{task}/reopen
     *
     * @param int $task
     * @return JsonResponse
     */
    public function reopen(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->reopen($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        // The same set, for the same reason and in the other direction: this
        // task is back in the way of everything that waits for it. See
        // complete().
        return $this->ok(['dependents' => $this->dependencies->directDependentIds((int) $found->id)]);
    }

    /**
     * Soft-delete a task, and answer for its sub-tasks.
     *
     * POST /tasks/items/{task}/delete
     *
     * ⚠️ THE DEFAULT IS THE OLD BEHAVIOUR, deliberately. A payload with no
     * `subtasks` key takes the subtree, which is what this endpoint did before
     * the choice existed — see DeleteTaskRequest for why an absent key must not
     * be read as the gentler answer.
     *
     * @param DeleteTaskRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function destroy(DeleteTaskRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->delete(
                $found,
                $this->adminId(),
                $request->validated('subtasks') === 'promote'
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ A DELETE CAN BREAK A RULE NOW. It could not before: it wrote
            // two statements and asked nothing. It now promotes sub-tasks
            // through reparent(), which declares this throw — and without the
            // arm every sibling write in this controller has, one would leave
            // the reader a 500 and the dialog the word "Could not save" in
            // place of the reason.
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * What deleting this task would cost, for the dialog that asks.
     *
     * GET /tasks/items/{task}/delete-preview
     *
     * ⚠️ A READ ON AN `,edit` ROUTE, and the exception is on purpose: the only
     * reason to call it is to prepare a delete, and gating it like the delete
     * keeps one answer to "may this admin act on this task" rather than two.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function deletePreview(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            return $this->ok($this->tasks->deletionPreview($found, $this->adminId()));
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }
    }

    /**
     * Indent a task under another, or promote it back to the top.
     *
     * POST /tasks/items/{task}/parent
     *
     * ⚠️ Separate from `/move`, which is about position within a section. This
     * changes where a task sits in the TREE, and the two refusals it can hit —
     * a cycle, and the depth limit — have nothing to do with ordering.
     *
     * @param ReparentRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function reparent(ReparentRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $parentId = $request->validated('parent_task_id');
        // ⚠️ WHETHER THE KEY WAS SENT, not whether it came through as null —
        // and `section_id` is `sometimes`, so `validated()` carries it only
        // when it was. A drag NAMES a section, and naming null is how it says
        // "the unsectioned bucket"; the outdent button names none, and the
        // service then files the task where its former parent is. A bare null
        // cannot tell those two apart, which is why this is a separate answer.
        $named = array_key_exists('section_id', $request->validated());
        $sectionId = $request->validated('section_id');
        // ⚠️ Null and absent MEAN THE SAME here, unlike section_id above: a
        // drag names the slot it was dropped in, the buttons name none, and
        // "no slot named" is an append either way — so no $named twin.
        $spaceId = $request->validated('space_id');
        // ⚠️ The stage 5 wire, and null and absent MEAN THE SAME here too: a
        // null `after_id` is the head of the arriving group, a null `before_id`
        // its tail, and neither being sent at all is what a client running
        // service-worker-cached JavaScript still does — answered by $position.
        $afterId = $request->validated('after_id');
        $beforeId = $request->validated('before_id');
        $anchor = $request->validated('at');

        try {
            $this->tasks->reparent(
                $found,
                $parentId === null ? null : (int) $parentId,
                $this->adminId(),
                $sectionId === null ? null : (int) $sectionId,
                $named,
                $spaceId === null ? null : (int) $spaceId,
                true,
                $afterId === null ? null : (int) $afterId,
                $beforeId === null ? null : (int) $beforeId,
                $anchor === null ? null : (string) $anchor
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'parent_task_id' => $found->parent_task_id,
            // ⚠️ THE SECTION ON THE BOARD THE ACT HAPPENED ON, which is what
            // the caller is about to redraw. There is no board-less answer to
            // ask for: the same task is filed in Doing here and in Planned
            // there, so the board is named or the question is not asked.
            'section_id' => app(\App\Services\TaskSpaceLinkService::class)
                ->sectionFor((int) $found->id, $spaceId === null ? (int) $found->space_id : (int) $spaceId),
        ]);
    }

    /**
     * Move a task in time.
     *
     * POST /tasks/items/{task}/schedule
     *
     * What dragging a chip onto another day means, and the only thing it means.
     * Separate from update() because that endpoint requires a title — see
     * {@see ScheduleRequest} — and because a date change has one obvious
     * failure the caller must be able to roll back cleanly.
     *
     * ⚠️ Only the keys that were SENT are applied. A calendar drag carries a
     * due date and no start date, and treating the absent one as null would
     * silently clear a start date the reader never touched.
     *
     * @param ScheduleRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function schedule(ScheduleRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $conflicts = [];
        $applied = [];

        try {
            // ⚠️ THE SECOND ENDPOINT THAT GETS A BASE CHECK, and for the reason
            // the first one did: it writes FIVE fields at once. The drawer's
            // schedule popover commits the day, the hour, the length and the
            // reminder on one OK, so a stale day must not take the length and
            // the reminder down with it — which is exactly what a whole-request
            // refusal would do. Phase 4 of
            // `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`.
            //
            // ⚠️ AND A DRAG SENDS NO BASE TODAY, so every calendar and agenda
            // drag behaves exactly as it did before this phase.
            $split = $this->tasks->splitOnBase(
                $found,
                array_intersect_key(
                    $request->validated(),
                    // ⚠️ DEFENCE IN DEPTH, NOT THE LOAD-BEARING FILTER — the
                    // comment here used to claim the opposite and was wrong.
                    // `validated()` returns only the keys that were actually
                    // SENT (verified in vendor: Laravel's validator collects
                    // its data by attribute presence, so an absent nullable
                    // rule contributes no key), which is already what protects
                    // a chip dropped on another day from clearing the time it
                    // was at. This intersect is the second lock: it pins the
                    // endpoint to the fields it is allowed to move, so a rule
                    // added to ScheduleRequest for some other purpose cannot
                    // quietly become writable through here.
                    $request->only([
                        'start_date', 'due_date', 'due_time', 'duration_minutes',
                    ])
                ),
                $request->baseValues(),
                $this->adminId()
            );

            $conflicts = $split['conflicts'];
            $applied = $split['applied'];

            // See update(): skipped only when a conflict left nothing to write,
            // so that a payload carrying no base takes the path it always took.
            if ($conflicts === [] || $applied !== []) {
                $this->tasks->update($found, $split['apply'], $this->adminId());
            }
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        $answer = [
            'start_date' => $found->start_date?->format('Y-m-d'),
            'due_date' => $found->due_date?->format('Y-m-d'),
            // ⚠️ READ BACK OFF THE MODEL, not echoed from the request. The
            // service clears a time whose date has gone, and the agenda has to
            // hear about that — it is the difference between a block and a row
            // in the all-day band.
            'due_time' => \App\Services\CalendarChip::clockTime($found->due_time),
            'duration_minutes' => $found->duration_minutes,
        ];

        // ⚠️ THE FIVE FIELDS TRAVEL BACK EVEN ON A 409, because the picker
        // redraws from the answer rather than from what it sent — and a
        // partially applied reschedule is precisely the moment the panel and
        // the row are most likely to disagree.
        if ($conflicts !== []) {
            return $this->conflicted($conflicts, $applied, $answer);
        }

        return $this->ok($answer);
    }

    /**
     * Set or clear how a task repeats.
     *
     * POST /tasks/items/{task}/recurrence
     *
     * An empty `frequency` is how the drawer says "stop repeating": the same
     * control turns it off, so a second endpoint doing the inverse would be a
     * second thing to keep in step.
     *
     * @param RecurrenceRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function recurrence(RecurrenceRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $rule = $request->validated();

        try {
            if (($rule['frequency'] ?? null) === null) {
                $this->recurrences->clear($found, $this->adminId());

                return $this->ok(['repeats' => false]);
            }

            $this->recurrences->set($found, $rule, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['repeats' => true]);
    }

    /**
     * Copy a task, with everything under it.
     *
     * POST /tasks/items/{task}/duplicate
     *
     * ⚠️ The title is composed HERE, not in the service. "Copy of …" is a
     * translated string and the service layer is not where translations live —
     * the same split {@see followUp()} makes for the same reason.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function duplicate(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $copy = $this->tasks->duplicate($found, $this->copyTitle($found), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        // The copy carries the original's prose, links and all — so whatever
        // the original was a backlink of, the copy is one of too.
        $this->indexNewTask($copy);

        return $this->ok(['task_id' => (int) $copy->id]);
    }

    /**
     * Start the work this task leads to.
     *
     * POST /tasks/items/{task}/follow-up
     *
     * The new task carries a line back to the one it came from, because a
     * follow-up read on its own six weeks later says nothing about why it
     * exists — and the original's timeline records the other direction.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function followUp(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        $title = $this->clip(__('app.follow_up_title', ['title' => (string) $found->title]));
        $description = __('app.follow_up_body', [
            'title' => (string) $found->title,
            'url' => '/items/' . (int) $found->id . '/open',
        ]);

        try {
            $next = $this->tasks->followUp($found, $title, $description, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        // ⚠️ AND THIS ONE IS A LINK BY CONSTRUCTION. `app.follow_up_body` is
        // `Follows on from [:title](:url)` with a `/items/{id}/open` url — the
        // exact shape NoteLinkIndex::TASK_HREF matches — so the follow-up
        // genuinely points at the task it came from, and the index says so.
        $this->indexNewTask($next);

        return $this->ok(['task_id' => (int) $next->id]);
    }

    /**
     * Change what kind of thing a task is.
     *
     * POST /tasks/items/{task}/type
     *
     * ⚠️ Converting to a SUB-TASK is not here — that is a move in the tree and
     * needs a parent, so it goes through {@see reparent()}.
     *
     * @param ConvertTaskRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function convert(ConvertTaskRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->convertType($found, (string) $request->validated('type'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'type' => $found->kind(),
            // Sent back because converting to a milestone DROPS it: the caller
            // showed a start date a moment ago and has to stop showing it.
            'start_date' => $found->start_date?->format('Y-m-d'),
        ]);
    }

    /**
     * Answer an approval.
     *
     * POST /tasks/items/{task}/approve
     *
     * @param ApprovalRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function approve(ApprovalRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->approve($found, (string) $request->validated('outcome'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'approval_status' => $found->approval_status,
            // ⚠️ Two of the three outcomes close the task and one does not, so
            // the caller cannot infer this from the outcome it sent.
            'completed' => $found->fresh()?->completed_at !== null,
        ]);
    }

    /**
     * Answer one of the board's custom fields.
     *
     * POST /tasks/items/{task}/fields
     *
     * An empty value CLEARS the answer — see {@see FieldValueRequest} for why
     * absent and null have to be different things here.
     *
     * @param FieldValueRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function field(FieldValueRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $value = $request->validated('value');

        try {
            app(TaskFieldService::class)->setValue(
                $found,
                (int) $request->validated('field_id'),
                $value === null ? null : (string) $value,
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        // The whole set back, because the service NORMALISES: "1,5" is stored
        // as "1.5" and a checkbox as "1", and a drawer still showing what was
        // typed would disagree with every other screen.
        //
        // ⚠️ THE READER'S OWN DAY, ASKED OF `HostClock` — same as
        // `detailPayload()` above and for the same reason: a date-typed field
        // says "Today"/"Tomorrow" through `DueLabel`, and that is a question
        // about this reader's midnight, never the process clock's.
        $readerNow = Carbon::instance(app(HostClock::class)->nowFor($this->adminId()));

        return $this->ok([
            'custom_fields' => app(TaskFieldService::class)->forTask($found, $readerNow),
        ]);
    }

    /**
     * Make a label and put it on this task, in one act.
     *
     * POST /tasks/items/{task}/labels/create
     *
     * ⚠️ Two writes behind one endpoint on purpose. Creating the label and
     * attaching it from the browser is two round trips with a window between
     * them, and the failure in that window leaves a label nobody asked for
     * attached to nothing.
     *
     * ⚠️ The label is scoped to the task's SPACE, never org-wide. Making an
     * org-wide label needs edit access to the module — a different gate — and
     * the place to do that deliberately is the settings screen.
     *
     * @param LabelRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function createLabel(LabelRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $space = $this->findSpaceOr404((int) $found->space_id);

        try {
            // ⚠️ ONE TRANSACTION, or this endpoint does not do what it exists
            // to do. Moving both writes behind one route only moved the window
            // in which the label exists and is attached to nothing — it did not
            // close it. If setLabels() refuses, the label must not survive the
            // refusal.
            $label = DB::transaction(function () use ($request, $space, $found) {
                $made = app(TaskSpaceService::class)->createLabel(
                    $space,
                    (string) $request->validated('name'),
                    $request->validated('color'),
                    $this->adminId(),
                    // ⚠️ PASSED THROUGH UNTOUCHED, INCLUDING ITS ABSENCE —
                    // see SpaceSettingsController::createSection()'s
                    // identical line. A retry that lands here again attaches
                    // the SAME label it made the first time — setLabels()
                    // below is a sync, so re-attaching it is a no-op, not a
                    // second row.
                    $request->validated('client_token')
                );

                $carried = $found->labels()->pluck('labels.id')->map(fn ($id): int => (int) $id)->all();

                $this->tasks->setLabels($found, array_merge($carried, [(int) $made->id]), $this->adminId());

                return $made;
            });
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['label' => [
            'id' => (int) $label->id,
            'name' => (string) $label->name,
            'color' => $label->color,
        ]]);
    }

    /**
     * Tasks this one could be nested under.
     *
     * GET /tasks/items/{task}/parent-options
     *
     * What the "make this a sub-task" picker offers. Computed server-side
     * because the refusals are: a parent in another space, the task itself, one
     * of its own descendants, and anything that would nest deeper than
     * TaskTree::MAX_DEPTH. A picker built from what happens to be on the page
     * would offer all four and learn about them from a 422.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function parentOptions(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        // ⚠️ A VISIBLE TASK DOES NOT MEAN A VISIBLE HOME. A reader who reaches
        // it only through a linked board may have no role on its home, and a
        // parent has to live there — so there is nothing to offer, and listing
        // the home's titles would read a private board out loud.
        if (!$this->access()->canView((int) $found->space_id, $this->adminId())) {
            return $this->ok(['options' => []]);
        }

        $tree = app(TaskTree::class);

        // How much room this task's own subtree needs underneath it.
        $height = $tree->heightOf((int) $found->id);
        $forbidden = array_merge([(int) $found->id], $tree->descendantIds((int) $found->id));

        // ⚠️ ONE query for every candidate's depth, not one WALK each.
        // depthOf() climbs a row's ancestors a query at a time, so asking it
        // per candidate cost up to a thousand round trips to draw one menu.
        $depths = $tree->depthMap((int) $found->space_id);

        // access-checked: scoped to this task's home, which the reader was
        // just shown to be able to view.
        $candidates = Task::where('space_id', $found->space_id)
            ->whereNull('completed_at')
            ->whereNotIn('id', $forbidden)
            ->orderBy('title')
            ->limit(200)
            ->get(['id', 'title', 'parent_task_id']);

        $options = [];

        foreach ($candidates as $candidate) {
            // The same arithmetic reparent() refuses on, done before the click
            // rather than after it.
            if (($depths[(int) $candidate->id] ?? 0) + 1 + $height >= TaskTree::MAX_DEPTH) {
                continue;
            }

            $options[] = ['id' => (int) $candidate->id, 'title' => (string) $candidate->title];
        }

        return $this->ok(['options' => $options]);
    }

    /**
     * What this task could absorb.
     *
     * GET /tasks/items/{task}/merge-options?q=…
     *
     * ⚠️ A SEARCH, NOT A LIST, and that is what tells it apart from
     * {@see parentOptions()} and {@see dependencyOptions()}. Those two answer
     * about one space — a parent and a blocker both have to be near the task —
     * whereas a duplicate is very often the whole problem: somebody filed the
     * same job on another space and nobody noticed. So the haystack is every
     * task the reader may see, and the only way to draw that is to make them
     * type.
     *
     * ⚠️ EVERY OPTION IT OFFERS WILL BE ACCEPTED, which is the standard this
     * product holds a picker to. The four refusals a query can see are applied
     * here — itself, its own ancestors and descendants, anything the reader may
     * not edit, and a task with sub-tasks that lives on another space, which
     * {@see TaskMergeService} refuses because a sub-task cannot cross one.
     *
     * ⚠️ THE SPACE NAME TRAVELS WITH EACH ROW. Duplicates have similar titles
     * by definition, so a list of them with nothing else on it is a list the
     * reader cannot choose from.
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function mergeOptions(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $adminId = $this->adminId();
        $wanted = trim((string) $request->query('q', ''));

        if ($wanted === '') {
            return $this->ok(['options' => []]);
        }

        $tree = app(TaskTree::class);
        $forbidden = array_merge(
            [(int) $found->id],
            $tree->descendantIds((int) $found->id),
            $tree->ancestorIds((int) $found->id)
        );

        // ⚠️ OVER-FETCHED ON PURPOSE. The edit filter below cannot be expressed
        // in this query — it is a role per space, memoised in the service — so
        // limiting to 25 here would return fewer than 25 after filtering and
        // read as "no more matches".
        //
        // access-checked: Task::visibleTo() is the product's own scope.
        $candidates = Task::visibleTo($adminId)
            ->whereNotIn('tasks.id', $forbidden)
            ->whereRaw(LikeSearch::folded('tasks.title'), [$this->likePattern($wanted)])
            ->orderBy('tasks.title')
            ->limit(120)
            ->get(['tasks.id', 'tasks.space_id', 'tasks.title', 'tasks.completed_at']);

        if ($candidates->isEmpty()) {
            return $this->ok(['options' => []]);
        }

        // One query rather than one per row: which of them are parents.
        //
        // access-checked: keyed by the ids of $candidates, which came out of
        // Task::visibleTo() one query above. It answers "is this row a parent"
        // about rows the reader may already see, and discloses nothing about
        // any other.
        $parents = DB::table('tasks')
            ->whereIn('parent_task_id', $candidates->pluck('id')->all())
            ->whereNull('deleted_at')
            ->distinct()
            ->pluck('parent_task_id')
            ->map('intval')
            ->all();

        // ⚠️ SCOPED, THOUGH THE CANDIDATES WERE ALREADY FILTERED. `visibleTo()`
        // on a TASK is a union across the boards it is on, so a task whose HOME
        // is a private board the reader has no role on still arrives here when
        // somebody linked it onto a shared one. Naming its home board out of an
        // unscoped map handed the reader the name of a board they may not open,
        // two characters of typing at a time. A board that drops out leaves the
        // row with an empty label rather than removing the row: the task is
        // genuinely offerable, it is only its address that is not the reader's
        // to know. {@see accessPanel()} scopes the identical lookup and its
        // docblock argues the same point.
        //
        // ⚠️ `visibleTo()` RETURNS A BUILDER, which is also what keeps PHPStan
        // quiet — it runs at level 1 with no larastan, so a bare Eloquent magic
        // static here would be an undefined method.
        $names = Space::visibleTo($adminId)
            ->whereIn('id', $candidates->pluck('space_id')->unique()->all())
            ->pluck('name', 'id');

        $links = app(TaskSpaceLinkService::class);
        $survivorIsOn = $links->linkedSpaceIds((int) $found->id);

        // ⚠️ ONE QUERY FOR THE WHOLE LIST, not one per row. `canEditTask()`
        // reaches `taskSpaceIds()`, which is deliberately uncached, so filtering
        // 120 candidates cost 120 uncached SELECTs on every debounced keystroke
        // the search made. The prime is scoped to this closure and dropped on
        // the way out — see the method's own warning about why it is not a cache.
        $options = $this->access()->withTaskSpacesPrimed(
            $candidates->pluck('id')->all(),
            function () use ($candidates, $found, $adminId, $parents, $names, $links, $survivorIsOn): array {
                $options = [];

                foreach ($candidates as $candidate) {
                    if (count($options) >= 25) {
                        break;
                    }

                    if (!$this->access()->canEditTask($candidate, $adminId)) {
                        continue;
                    }

                    if (
                        (int) $candidate->space_id !== (int) $found->space_id
                        && in_array((int) $candidate->id, $parents, true)
                    ) {
                        continue;
                    }

                    if ($this->mergeWouldTouchAnUnreachableSpace($candidate, $links, $survivorIsOn, $adminId)) {
                        continue;
                    }

                    $options[] = [
                        'id' => (int) $candidate->id,
                        'title' => (string) $candidate->title,
                        'space' => (string) ($names[(int) $candidate->space_id] ?? ''),
                        // Drawn faint, like everywhere else: a finished duplicate
                        // is still a duplicate, and it is worth knowing before you
                        // pick it.
                        'done' => $candidate->completed_at !== null,
                    ];
                }

                return $options;
            }
        );

        return $this->ok(['options' => $options]);
    }

    /**
     * Whether merging this candidate would need a role the reader has not got.
     *
     * ⚠️ THE FIFTH QUERY-VISIBLE REFUSAL, and the reason it is here rather than
     * left to the write: {@see TaskMergeService::mergeSpaces()} puts the
     * survivor onto every board the absorbed task is filed on, and
     * `TaskSpaceLinkService::link()` asserts editor on each one. `canEditTask()`
     * cannot stand in for that — `roleInTask()` takes the STRONGEST role across
     * a task's boards, so a task reachable through a shared board passes it
     * while a private board it is also on refuses the write.
     *
     * ⚠️ TaskMergeService OWNS THIS RULE; this is the query-side half of it, the
     * way the sub-task rule above is. The service refuses the same case with
     * {@see TaskRuleViolation::mergeNeedsEveryBoard()}, so a candidate that
     * slipped past here is still refused — with a sentence, not a 404.
     *
     * @param Task $candidate
     * @param TaskSpaceLinkService $links
     * @param array<int, int> $survivorIsOn Boards the survivor already sits on.
     * @param int $adminId
     * @return bool
     */
    private function mergeWouldTouchAnUnreachableSpace(
        Task $candidate,
        TaskSpaceLinkService $links,
        array $survivorIsOn,
        int $adminId
    ): bool {
        foreach ($links->linkedSpaceIds((int) $candidate->id) as $spaceId) {
            // The survivor is already there, so the merge writes nothing and
            // asks nothing of the reader on that board.
            if (in_array($spaceId, $survivorIsOn, true)) {
                continue;
            }

            if (!$this->access()->canEdit((int) $spaceId, $adminId)) {
                return true;
            }
        }

        return false;
    }

    /**
     * What this task could be told to wait for.
     *
     * GET /tasks/items/{task}/dependency-options
     *
     * ⚠️ EVERY OPTION IT OFFERS WILL BE ACCEPTED, which is the whole reason
     * this is a query rather than "the board's tasks, minus a couple". The
     * three refusals a picker can see are excluded here — itself, what it
     * already waits for, and anything DOWNSTREAM of it, which is exactly the
     * set that would close a ring — so a reader never picks a name and then
     * meets an error.
     *
     * ⚠️ FINISHED TASKS ARE STILL OFFERED. "This waited for the audit" is a
     * true and useful thing to record after the audit is done — the plan is
     * being written down, not enforced — and the drawer draws such a blocker
     * ticked rather than in the way.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function dependencyOptions(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $downstream = $this->dependencies->dependentIds((int) $found->id);
        } catch (TaskRuleViolation $e) {
            // ⚠️ NOTHING RATHER THAN SOMETHING UNSAFE. The walk refuses where it
            // cannot finish, and the set it could not finish is precisely the
            // set this picker has to exclude — so there is no list that can be
            // offered here without breaking the promise above. `capped` is what
            // the drawer already draws a note for: the reader is told the list
            // is not everything rather than handed choices the server will
            // refuse one at a time.
            return $this->ok(['options' => [], 'capped' => true]);
        }

        $forbidden = array_merge(
            [(int) $found->id],
            $downstream,
            // Through the service, which is where the "is the table there"
            // guard lives — see linksFor().
            array_column($this->dependencies->linksFor($found)['blocked_by'], 'id')
        );

        // ⚠️ THE SECTION COMES WITH EACH ONE, and the order is the BOARD's, not
        // the alphabet's. A picker over a plan is read the way the plan is —
        // "the thing before this one" is a couple of rows up in "Preparation",
        // not somewhere in a flat list of two hundred titles sorted by first
        // letter. The client draws one group per section.
        //
        // ⚠️ A LEFT JOIN, because "No section" is a real place a task sits in
        // and an inner one would silently drop every task that is in none.
        //
        // access-checked: scoped to a board of this task that the reader was
        // shown below to be able to view.
        // ⚠️ MEMBERSHIP, NOT THE HOME COLUMN. A blocker has to share a board
        // with what it blocks — TaskDependencyService's own rule — and a task
        // PUT on this board is on it. Reading `tasks.space_id` offered a
        // shorter list than the rule allows and drew each candidate under the
        // section of a board the reader may not be looking at.
        //
        // ⚠️ AND NOT `inSpace()` EITHER, WHICH REQUIRES `is_listed`. A sub-task
        // carried onto a board with Include-sub-tasks unticked draws nowhere on
        // it and is still a legal blocker — the rule is "shares a board", not
        // "is drawn on it" — so a picker built on that scope silently withheld
        // candidates the endpoint would have accepted.
        //
        // ⚠️ THE BOARD IS IN THE `ON` CLAUSE, which is what keeps this join
        // per-board by construction: with `uniq_task_space_link` one task has
        // at most one row here, so it cannot multiply a task into two options.
        //
        // ⚠️ THE HOME ONLY IF THE READER CAN OPEN IT, else the first of the
        // task's other boards they can. Reaching a task through a linked board
        // says nothing about its home, and joining the home unchecked read a
        // private board's titles and section names out loud. Any board the
        // task shares is one the dependency rule accepts.
        $board = collect([(int) $found->space_id, ...$this->access()->taskSpaceIds((int) $found->id, (int) $found->space_id)])
            ->first(fn (int $spaceId): bool => $this->access()->canView($spaceId, $this->adminId()));

        $candidates = Task::query()
            ->join('space_links', function ($join) use ($board) {
                $join->on('space_links.task_id', '=', 'tasks.id')
                    ->where('space_links.space_id', '=', (int) $board);
            })
            ->whereNotIn('tasks.id', $forbidden)
            ->leftJoin('sections', 'sections.id', '=', 'space_links.section_id')
            // ⚠️ THREE BUCKETS, AND THE SUB-TASKS ARE ONE OF THEM. The client
            // starts a new <optgroup> wherever the heading changes from the row
            // before — which is only a grouping if rows that share a heading
            // arrive together. A sub-task has no section, so ordering on the
            // section alone dropped them into the same bucket as unsectioned
            // top-level work and INTERLEAVED the two: the picker drew "No
            // section", "Sub-tasks", "No section", "Sub-tasks" all the way
            // down, which is the opposite of a heading of their own.
            ->orderByRaw(
                'CASE WHEN tasks.parent_task_id IS NOT NULL THEN 2'
                . ' WHEN sections.id IS NULL THEN 1 ELSE 0 END'
            );

        // ⚠️ THE BUCKET TEST ASKS WHETHER THE LEFT JOIN MATCHED, and now says
        // so directly. It used to test `position IS NULL` as a proxy — a column
        // that is NOT NULL on any row that exists, so a null meant "no section
        // row" rather than "no position". That worked and named the wrong
        // thing, and it broke twice over: `position` is gone at stage 3.6, and
        // the table it named — `task_sections` — had not existed since the
        // module was renamed, so this expression was a missing-FROM-clause
        // error waiting for whoever first opened the dependency picker.
        // `sections.id IS NULL` is what was always meant and depends on no
        // column's nullability.
        //
        // ⚠️ THE TWO ORDERINGS UNDER IT ARE BOTH RANKS NOW, each guarded on its
        // own table: the columns in their own order, then the cards in theirs.
        // Phase 3 stage 4 — {@see \App\Services\Ordering\RankOrder}.
        $ranks = RankOrder::of();
        $ranks->by($candidates, 'sections', 'sections.rank');
        $ranks->by($candidates, 'space_links', 'space_links.rank');

        $candidates = $candidates
            ->orderBy('tasks.title')
            ->limit(self::DEPENDENCY_OPTIONS)
            ->get([
                'tasks.id',
                'tasks.title',
                'tasks.completed_at',
                'tasks.parent_task_id',
                'sections.name as section_name',
            ]);

        return $this->ok([
            'options' => $candidates->map(fn (Task $candidate): array => [
                'id' => (int) $candidate->id,
                'title' => (string) $candidate->title,
                'open' => $candidate->completed_at === null,
                // ⚠️ A SUB-TASK HAS NO SECTION — the product clears it on
                // anything with a parent — so it is filed under its own
                // heading rather than under "No section", where it would sit
                // beside top-level work it has nothing to do with.
                'section' => $candidate->parent_task_id !== null
                    ? null
                    : ($candidate->section_name === null ? '' : (string) $candidate->section_name),
            ])->all(),
            // ⚠️ SAID OUT LOUD WHEN THE LIST WAS CUT. A picker that quietly
            // stops at two hundred on a board with three is a search that
            // cannot find what the reader knows is there.
            'capped' => $candidates->count() >= self::DEPENDENCY_OPTIONS,
        ]);
    }

    /**
     * Open a task, wherever the reader is coming from.
     *
     * GET /tasks/items/{task}/open
     *
     * The product's long-standing stable link to a task, and the reason it has
     * to keep working: it is in notification emails, deadline digests, search
     * results, three Home cards and the global header — 14 callers — and
     * some of those have been sitting in inboxes for months.
     *
     * ⚠️ IT USED TO LAND ON THE BOARD, with `?task=` asking the drawer to open
     * over it. It sends the reader to the task's own PAGE now. A link followed
     * from outside the app has nothing to keep its place in — there is no board
     * scroll to preserve, which is the whole argument for a drawer — and the
     * board route depended on the task's `space_id` naming a board the reader
     * would recognise, which for a task on several spaces it need not.
     *
     * ⚠️ THE IN-APP DEEP LINK IS UNCHANGED. `/tasks/{space}?task={id}` still
     * opens the drawer over that board; this route is what OUTSIDE links use.
     *
     * ⚠️ A GET, and the only new one: it changes nothing. Every write in this
     * controller is a POST because the CSRF check exempts a GET, so a GET that
     * wrote would be unprotected by construction.
     *
     * @param int $task
     * @return RedirectResponse
     */
    public function open(int $task): RedirectResponse
    {
        $found = $this->findTaskOr404($task);

        return redirect('/t/' . (int) $found->id);
    }

    /**
     * What a copy is called.
     *
     * @param \App\Models\Task $task
     * @return string
     */
    private function copyTitle($task): string
    {
        return $this->clip(__('app.copy_of', ['title' => (string) $task->title]));
    }

    /**
     * A title that fits the column.
     *
     * ⚠️ mb_substr, not substr: "Copia di …" prefixed onto a 250-character
     * Italian title would otherwise be cut mid-character and stored as a broken
     * byte sequence.
     *
     * @param string $title
     * @return string
     */
    private function clip(string $title): string
    {
        return mb_substr($title, 0, 255);
    }

    /**
     * Log time against a task.
     *
     * POST /tasks/items/{task}/time
     *
     * @param TimeEntryRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function logTime(TimeEntryRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $entry = app(TaskTimeService::class)->log(
                $found,
                // Absent means "mine". Filing for somebody else is a manager's
                // act and the service is what decides that, not this line.
                (int) ($request->validated('admin_id') ?? $this->adminId()),
                (int) $request->validated('minutes'),
                (string) $request->validated('entry_date'),
                $request->validated('note'),
                $this->adminId(),
                // Not a run: this endpoint files a figure somebody typed, and
                // `started_at` is the stopwatch's own provenance.
                null,
                // ⚠️ WHICH PLANNED HOUR THESE MINUTES CAME OUT OF, optional and
                // never load-bearing. The block menu's log offer sends it; the
                // drawer's own time form does not, and a client from before
                // this key existed sends nothing — all three are answered the
                // same way, because the service treats an id it cannot vouch
                // for as no id at all rather than refusing the entry.
                $request->validated('block_id') === null
                    ? null
                    : (int) $request->validated('block_id'),
                $request->validated('client_token')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['entry_id' => (int) $entry->id, 'total_minutes' => app(TaskTimeService::class)->totalForTask((int) $found->id)]);
    }

    /**
     * Withdraw a time entry.
     *
     * POST /tasks/time/{entry}/delete
     *
     * ⚠️ THE TASK IS RESOLVED FIRST, THROUGH THE VISIBILITY SCOPE. An entry id
     * on its own says nothing about who may touch it, and answering 404 for an
     * entry on an invisible task is the same rule every other id here follows.
     *
     * @param int $entry
     * @return JsonResponse
     */
    public function deleteTime(int $entry): JsonResponse
    {
        $row = TimeEntry::find($entry);

        if ($row === null) {
            throw new NotFoundHttpException();
        }

        $found = $this->findTaskOr404((int) $row->task_id);

        try {
            app(TaskTimeService::class)->withdraw($row, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['total_minutes' => app(TaskTimeService::class)->totalForTask((int) $found->id)]);
    }

    /** The reader's own running clock for device agenda screens. */
    public function currentTimer(): JsonResponse
    {
        return $this->ok(['run' => app(TaskTimeService::class)->openRunFacts($this->adminId())]);
    }

    /**
     * Start the clock on a task.
     *
     * POST /tasks/items/{task}/timer/start
     *
     * ⚠️ THE RUN IS ALWAYS THE SENDER'S. There is no admin id in the payload
     * and the service takes none: a clock is a claim about the next few hours
     * of one named person's day, and nobody else can know when they began.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function startTimer(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $service = app(TaskTimeService::class);

        try {
            $run = $service->startRun($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['timer' => $service->runPayload($run)]);
    }

    /**
     * Pause the running clock, without stopping it.
     *
     * POST /tasks/timer/pause
     *
     * ⚠️ NO TASK IN THE PATH, no body, and no id anywhere — the same reason
     * {@see discardTimer()} takes none: the reader has at most one running
     * clock, and it is always the sender's own.
     *
     * @return JsonResponse
     */
    public function pauseTimer(): JsonResponse
    {
        $service = app(TaskTimeService::class);

        try {
            $run = $service->pauseRun($this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['timer' => $service->runPayload($run)]);
    }

    /**
     * Resume a paused clock.
     *
     * POST /tasks/timer/resume
     *
     * @return JsonResponse
     */
    public function resumeTimer(): JsonResponse
    {
        $service = app(TaskTimeService::class);

        try {
            $run = $service->resumeRun($this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['timer' => $service->runPayload($run)]);
    }

    /**
     * Stop the clock and write what the reader says the run was worth.
     *
     * POST /tasks/timer/stop
     *
     * ⚠️ NO TASK IN THE PATH, because the run knows which one it is on and the
     * reader has only one. A task id here would be a second opinion about the
     * same fact, free to disagree with the row.
     *
     * ⚠️ AND THE MINUTES ARE THE READER'S. The clock proposes a figure while
     * the run is plausible and proposes NOTHING past
     * {@see TaskTimeService::RUNAWAY_HOURS} — but either way what is written is
     * what was sent, validated exactly as a hand-typed entry is.
     *
     * ⚠️ AND THE ANSWER MAY CARRY A BLOCK, WHICH IS AN OFFER AND NOT AN ACT.
     * Nothing here ticks anything: `time_block` names a stretch this reader
     * had set aside for this task and is standing inside right now, so the
     * client can ASK whether to mark it done. The run may have been a false
     * start — the design doc's own words — so the question is the point.
     *
     * ⚠️ THE REQUEST MAY NAME A BLOCK, WHICH IS THE OTHER DIRECTION ENTIRELY.
     * `time_block` above is the answer's offer; `block_id` in the BODY is the
     * press saying which planned hour it came out of — a stop pressed on
     * today's clock, where the reader is looking at the very block they set
     * aside. It rides {@see TimeEntryRequest}'s existing key (`nullable`,
     * `integer`, and deliberately no `exists:` rule) and reaches
     * {@see TaskTimeService::stopRun()}, which refuses an id that is not this
     * reader's own block on the very task the clock was on — a 404, the
     * family's answer for that table. Absent is exactly the old behaviour.
     *
     * ⚠️ AND IT MAY NAME THE CLOCK IT WAS LOOKING AT. `started_at` is the run's
     * own identity — one per admin, so the start is enough — and the service
     * refuses a stop whose start is not the open run's, because a tab left open
     * on last Tuesday otherwise banks its stale figure against whatever is
     * running now. Absent is accepted, which is what keeps Focus and every
     * older caller working.
     *
     * @param TimeEntryRequest $request
     * @return JsonResponse
     */
    public function stopTimer(TimeEntryRequest $request): JsonResponse
    {
        $service = app(TaskTimeService::class);

        try {
            $entry = $service->stopRun(
                $this->adminId(),
                (int) $request->validated('minutes'),
                (string) $request->validated('entry_date'),
                $request->validated('note'),
                $request->validated('block_id') === null
                    ? null
                    : (int) $request->validated('block_id'),
                $request->validated('started_at') === null
                    ? null
                    : (string) $request->validated('started_at'),
                $request->validated('client_token')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (ModelNotFoundException $e) {
            return $this->stopRefused($e);
        }

        $payload = [
            'entry_id' => (int) $entry->id,
            'task_id' => (int) $entry->task_id,
            'total_minutes' => $service->totalForTask((int) $entry->task_id),
        ];

        $offer = $this->blockToOffer((int) $entry->task_id);

        // ⚠️ THE KEY IS ABSENT WHEN THERE IS NOTHING TO OFFER, never present
        // and null. A client from before this shipped reads a response it has
        // never seen the key in either way, and one from after it reads
        // "absent means no offer" — which is the same sentence. Additive, in
        // both directions, inside one deploy.
        if ($offer !== null) {
            $payload['time_block'] = $offer;
        }

        return $this->ok($payload);
    }

    /**
     * Say, in words, which of the two designed refusals a stopped clock met.
     *
     * ⚠️ THE STATUS IS STILL 404 AND THE BODY IS NOW THE FAMILY'S. Both cases
     * reach here as a bare `ModelNotFoundException`, which Laravel renders as
     * `{"message": "No query results for model [App\\Models\\…] 12"}` — a
     * sentence written for a stack trace, shown to somebody who pressed stop.
     * The product's rule is that the server writes every sentence a reader sees,
     * so the shape `denied()` and `ruleBroken()` already publish is written here
     * too, at the status the design chose.
     *
     * ⚠️ AND THE STATUS IS WHAT MUST NOT MOVE. 404 for a foreign, missing or
     * wrong-task block is {@see TaskTimeService::runBlockId()}'s stated rule —
     * telling the three apart would tell a caller which ids exist — and 404 for
     * a soft-deleted task is {@see TaskTimeService::stopRun()}'s. Only the words
     * are added.
     *
     * ⚠️ THE TWO ARE TOLD APART BY THE MODEL THE EXCEPTION CARRIES, never by
     * whether a `block_id` was sent: a stop that named a block can still be
     * refused for the task, and guessing from the request would put the wrong
     * way out on screen — the block sentence says "try again", the task
     * sentence says "throw the clock away", and they are not interchangeable.
     *
     * @param ModelNotFoundException $e
     * @return JsonResponse
     */
    private function stopRefused(ModelNotFoundException $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => $e->getModel() === TimeBlock::class
                ? __('app.run_stop_block_unknown')
                : __('app.run_stop_task_gone'),
        ], 404);
    }

    /**
     * The block this reader is standing inside on a task they have just
     * stopped a clock on, as the two things an offer needs to name it.
     *
     * ⚠️ YOUNG-TABLE GUARDED, AND THAT IS WHY THIS IS A METHOD. Stopping a
     * clock is the one act in this pair that has already WRITTEN something —
     * the entry is in the table and the run is gone — so a `task_time_blocks`
     * that a deploy has not migrated yet must cost the reader a question they
     * would have answered "no" to, never the 200 that tells them their
     * afternoon was recorded. The offer degrades to silence; the WRITE it
     * would have led to keeps the loud posture every block endpoint has.
     * {@see \App\Services\TimeBlockReader::chips()} draws the same
     * read/write split.
     *
     * ⚠️ OWNER-SCOPED BY CONSTRUCTION.
     * {@see TaskTimeBlockService::openBlockCovering()} is `WHERE user_id = ?`
     * like every other read of that table, and the admin it is given is the
     * session's own — there is no id in the payload to disagree with it.
     *
     * ⚠️ NOW, NOT `entry_date`. The reader may file a stopped run against
     * yesterday (the drawer pre-fills the day the RUN began), and a plan for
     * yesterday morning is not a thing they are standing in. "Which stretch
     * am I in" is a question about the clock on the wall.
     *
     * @param int $taskId
     * @return array{id: int, label: string}|null
     */
    private function blockToOffer(int $taskId): ?array
    {
        $now = Carbon::now();

        try {
            $block = app(TaskTimeBlockService::class)->openBlockCovering(
                $this->adminId(),
                $taskId,
                $now->format('Y-m-d'),
                ($now->hour * 60) + $now->minute
            );
        } catch (Throwable $e) {
            return null;
        }

        if ($block === null) {
            return null;
        }

        return [
            'id' => (int) $block->id,
            // The words the offer says back — "09:00 · 1h". Resolved here
            // because the browser has no block on screen to read them off:
            // the drawer draws no clock, and this answer is all it will have.
            'label' => TaskTimeBlockService::windowLabel($block),
        ];
    }

    /**
     * Throw the clock away, writing nothing.
     *
     * POST /tasks/timer/discard
     *
     * ⚠️ THE ESCAPE HATCH, AND IT HAS TO EXIST. A run nobody can remember has
     * no honest number, and without a way to say so one forgotten timer would
     * block the reader's only slot for ever — leaving them to invent a figure,
     * which is the thing the whole design refuses.
     *
     * @return JsonResponse
     */
    public function discardTimer(): JsonResponse
    {
        return $this->ok(['discarded' => app(TaskTimeService::class)->discardRun($this->adminId())]);
    }

    /**
     * Follow or unfollow a task.
     *
     * POST /tasks/items/{task}/follow
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function follow(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        if ($request->boolean('unfollow')) {
            $this->tasks->unfollow($found, $this->adminId());

            return $this->ok(['following' => false]);
        }

        $this->tasks->follow($found, $this->adminId());

        return $this->ok(['following' => true]);
    }

    /**
     * Put somebody else on this task.
     *
     * POST /tasks/items/{task}/followers
     *
     * ⚠️ A DIFFERENT ACT FROM /follow, WHICH IS ONLY EVER ABOUT THE CALLER.
     * That one needs no rights beyond reading — anybody may choose to hear
     * about a task — and this one acts on another person, so it takes editor
     * and refuses somebody who cannot already read the task. The service draws
     * both lines; this only reports them.
     *
     * @param TaskFollowerRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function addFollower(TaskFollowerRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->addFollower($found, (int) $request->validated('admin_id'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (FollowerHasNoAccess $e) {
            // Carries the admin id so the UI can offer to add them to a board
            // rather than silently handing them this task.
            return $this->followerRefused($e);
        }

        return $this->ok(['people' => $this->peopleOn(
            (int) $found->id,
            $found->assigned_to === null ? null : (int) $found->assigned_to
        )]);
    }

    /**
     * Take somebody off this task.
     *
     * POST /tasks/items/{task}/followers/remove
     *
     * ⚠️ REMOVING YOURSELF IS ALWAYS ALLOWED and needs no editor — see
     * TaskService::removeFollower(), which also refuses to take the ASSIGNEE
     * off on somebody else's say-so.
     *
     * @param TaskFollowerRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function removeFollower(TaskFollowerRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $this->tasks->removeFollower($found, (int) $request->validated('admin_id'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['people' => $this->peopleOn(
            (int) $found->id,
            $found->assigned_to === null ? null : (int) $found->assigned_to
        )]);
    }

    /**
     * One act, applied to many tasks.
     *
     * POST /tasks/items/bulk
     *
     * ⚠️ IT ANSWERS 200 WITH A TALLY, not 403 or 404, for a selection it could
     * only partly apply. The rows come from one screen and may sit on boards
     * the reader holds different roles on — My tasks lists work from every
     * board theirs is on — so "you may not do this" is rarely the whole truth,
     * and a status code cannot say "nineteen of twenty". The tally can, and
     * TaskBulkService is where each task's own refusal is made.
     *
     * ⚠️ AND `skipped` IS THE SAME ANSWER for an id that never existed, one
     * deleted in another tab, and one on a board the reader cannot see — which
     * is the 404-not-403 rule of this product, kept in a shape a batch can
     * carry.
     *
     * The two refusals that ARE fatal are refusals about the CALL rather than
     * about a task: an act this endpoint does not have, and a batch above
     * TaskBulkService::MAX. Both are 422.
     *
     * @param BulkRequest $request
     * @return JsonResponse
     */
    public function bulk(BulkRequest $request): JsonResponse
    {
        try {
            $result = app(TaskBulkService::class)->apply(
                $request->validated('task_ids'),
                (string) $request->validated('action'),
                [
                    'priority' => $request->validated('priority'),
                    'assigned_to' => $request->validated('assigned_to'),
                    'section_id' => $request->validated('section_id'),
                    'due_date' => $request->validated('due_date'),
                ],
                $this->adminId()
            );
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok($result);
    }
}
