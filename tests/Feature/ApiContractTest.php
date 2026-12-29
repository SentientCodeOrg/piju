<?php

namespace Tests\Feature;

use App\Http\Middleware\SetApiTenantContext;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * The exact key names every `/api/v1` response carries.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE A RENAMED KEY IS A SILENT BREAK FOR A BUILD IN
 * THE WILD. Every other API test in this suite asserts BEHAVIOUR — that a
 * tombstone arrives, that a conflict refuses one field, that a replay lands
 * once — and behaviour tests keep passing when a key is renamed, because they
 * read the value through the same name the controller now writes. The client
 * cannot: an app-store build is compiled against the names it was written
 * against and can be six months stale, which is the whole reason
 * `routes/api.php` carries a `/v1` it does not yet need. The names are
 * therefore a contract, and a contract needs a test that fails when it
 * changes.
 *
 * ⚠️ EXACT SETS, NOT `assertJsonStructure()`. That helper asserts a key is
 * PRESENT and says nothing about the keys beside it, so it passes a response
 * that has quietly grown three fields — and a field added to a payload is a
 * decision about what every client must now parse and what the server must
 * keep sending for ever. {@see assertExactKeys()} compares the whole set, so
 * an addition fails here too and reaches production only in a diff that says
 * so.
 *
 * ⚠️ AND THE CONSTANTS ARE THE READABLE ARTEFACT. A client author should be
 * able to read this file top to bottom and write the types for a decoder
 * without opening a controller. Keep them in the order the server writes them
 * and keep the comment on any name whose meaning is not its spelling.
 *
 * Fixture conventions follow `TaskSyncFeedTest` and `TaskCommandApiTest`: a
 * real Sanctum bearer token rather than `actingAs()`, because `actingAs()`
 * never goes near the `auth:sanctum` guard {@see SetApiTenantContext} depends
 * on, and the token is what the phone actually holds.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=contract php artisan test tests/Feature/ApiContractTest.php
 */
final class ApiContractTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    // ------------------------------------------------------- the contract

    /** `GET /api/v1/tasks/sync` — the envelope. */
    private const SYNC_ENVELOPE = [
        'cursor',       // opaque, tenant-bound, expires with tasks.purge_retention_days
        'reset',        // true when the client must drop its store and keep its queue
        'more',         // true when the page was capped at TaskSyncFeed::PAGE and the caller must go round again
        'spaces',
        'sections',
        'tasks',
        'links',        // whole set, every time — absence IS the tombstone
        'labels',
        'label_links',  // whole set, every time — same reason
        'saved_views',  // whole set, every time — the reader's own and the shared ones (D11)
        'pins',         // whole set, every time — this reader's own, and theirs alone
        // ⚠️ A WHOLE-SET FIELD RATHER THAN A COLUMN OF A SPACE ROW, and the
        // envelope is where it has to be asserted. `spaces` walks by row
        // mtime, a deploy moves none, and a device already synced would never
        // have been told — see TaskSyncFeed::since().
        'personal_space_id',
        // ⚠️ WHOLE SET, LIKE 'pins' AND 'personal_space_id' ABOVE. A role
        // changes without touching the space row, so it must ride its own
        // field rather than a column of 'spaces' — see TaskSyncFeed::since().
        'space_roles',
        // Additive whole-value field: latest visit milliseconds by workspace:space.
        // Default workspace's final page only; older clients ignore it.
        'space_visits',
        'notes',        // incremental, like tasks: the table has updated_at AND deleted_at
        'note_folders', // whole set — that table has no timestamps at all
        'note_labels',  // whole set, 'label_links'' rule — labelling never touches the note
        'attachments',  // whole set — no updated_at, no deleted_at, and the row simply goes
        'comments',     // incremental, like notes: a trigger writes comments.updated_at
        // ⚠️ WHOLE SET, AND A BUCKET RATHER THAN A COLUMN ON A TASK ROW. The
        // table has no updated_at and no deleted_at, so absence is the
        // tombstone; and a dependency added to task B does not move B's
        // updated_at, so a blocked_count riding tasks would be right once and
        // stale for ever — see TaskSyncFeed::since().
        'dependencies',
        // ⚠️ WHOLE SET, EVERY WORKSPACE, 'label_links'' RULE: a follow
        // hard-deletes and moves no task mtime — see TaskSyncFeed::since().
        'followers',
        // ⚠️ WHOLE SET WITHIN THE CALENDAR WINDOW, AND UNDER THE READER'S
        // DEFAULT WORKSPACE ALONE. time_blocks is user_id-scoped rather than
        // tenant_id-scoped, so the feed — which answers per tenant — emits it
        // once rather than in every workspace's answer.
        'blocks',
        // ⚠️ PRE-EXISTING, NOT PART OF THE REACTIONS-AND-MENU BATCH — added
        // here because its absence from this list left the envelope test
        // broken since the Home-arrangement feed field shipped
        // (TaskSyncFeed::since(), 'home_cards' below `if ($homeCards !== null)`).
        // Present in the default workspace, like 'blocks'.
        'home_cards',
        // ⚠️ WHOLE-VALUE, DEFAULT-WORKSPACE-ONLY, SAME RULE AS 'home_cards'
        // ABOVE. `focus_preferences` is Category C, user_id-scoped and never
        // RLS-protected — see TaskSyncFeed::since().
        'focus_preferences',
        // The reader's habits, 'focus_preferences'' rule (mobile web-parity C,
        // D14) — HabitService::wire()'s `{from, rows}`.
        'habits',
        // ⚠️ WHOLE SET, DEFAULT-WORKSPACE-ONLY, 'home_cards'' RULE: the reader's
        // own My tasks placements and personal labels, each row naming its
        // task's workspace — see TaskSyncFeed::mineArrangement().
        'mine_links',
        'mine_label_task',
        // ⚠️ WHOLE SETS, DEFAULT-WORKSPACE-ONLY, 'focus_preferences'' RULE: the
        // reader's top priority for recent days and their week intentions —
        // see TaskSyncFeed::since() and 2026-10-19-home-week-and-day-focus.md.
        'day_priorities',
        'week_intentions',
        // ⚠️ WHOLE SETS, EVERY WORKSPACE, 'label_links'' RULE: both tables
        // hard-delete and an answer moves no task mtime — see TaskSyncFeed::since().
        'field_definitions',
        'field_values',
        // Incremental, like comments: a trigger writes time_entries.updated_at
        // and a withdrawal is a soft delete — see TaskSyncFeed::since().
        'time_entries',
        'tombstones',
    ];

    /**
     * The tombstone buckets.
     *
     * ⚠️ THERE IS DELIBERATELY NO `link`, `label`, `attachment` OR
     * `note_folder` BUCKET. Each of those tables is sent WHOLE on every pull
     * precisely because it cannot say when a row changed or went — so absence
     * from the set is already the tombstone, and a second way of saying it
     * would be a second thing to keep in step. `note` and `comment` are here
     * because both walk incrementally, exactly as `task` does — a comment can
     * say when it changed since the migration that gave that table an
     * `updated_at` and a trigger to write it.
     */
    private const SYNC_TOMBSTONES = ['space', 'section', 'task', 'note', 'comment', 'time_entry'];

    private const SPACE_ROW = [
        'id',
        'name',
        'color',
        'icon',         // the class — the fallback for a client that knows neither of the next two
        'icon_emoji',
        'icon_url',
        'visibility',
        // ⚠️ AND NOTHING HERE SAYS WHOSE BOARD IT IS. "Is this the reader's own
        // personal board" is answered once per ANSWER, as `personal_space_id`
        // in the envelope above, because a space row reaches a device that has
        // already synced only when its own `updated_at` moves.
        'archived_at',
        'updated_at',
    ];

    private const SECTION_ROW = [
        'id',
        'space_id',
        'name',
        'rank',         // base-36 fractional rank; compare with RankOrder, never with the platform's default comparator
        'is_done_section',
        // Added with the queued section verbs (batch 3c): the WIP limit, colour
        // and description a board column draws. Additive; nullable.
        'wip_limit',
        'color',
        'description',
        'updated_at',
    ];

    private const TASK_ROW = [
        'id',
        'space_id',
        'parent_task_id',
        'title',
        'description',
        'client_token', // the client's own idempotency token, globally unique
        'type',
        'assigned_to',
        'start_date',   // Y-m-d, not ISO 8601 — see TaskSyncFeed::taskRow()
        'due_date',     // Y-m-d
        'due_time',
        'duration_minutes',
        // No `reminder_offset_minutes` since R3: reminders are `my_reminders`.
        'priority',
        'completed_at',
        'updated_at',
        // Additive (mobile web-parity D1, D5): the drawer's repeat shape or
        // null, and the approval's answer or null.
        'recurrence',
        'approval_status',
        // Additive (D10): My tasks' creator and created sort, group and filter.
        // `created_at` is epoch seconds. `created_by` is sent ONLY when the
        // raiser is not the reader (absent = the reader, null = nobody), so the
        // reader's own row here carries none — TaskSyncFeedTest pins both.
        'created_at',
    ];

    /** A logged time entry (D20): whose, how long, which day, and the note. */
    private const TIME_ENTRY_ROW = ['id', 'task_id', 'user_id', 'minutes', 'entry_date', 'note'];

    /** The drawer's repeat shape, `TaskRecurrenceService::wire()`. */
    private const RECURRENCE_ROW = ['frequency', 'interval', 'weekdays', 'mode', 'ends_on', 'max_occurrences'];

    /** Where a card sits: the row a re-rank rewrites without touching a timestamp. */
    // ⚠️ `is_listed` IS NOT `is_home`. The first says this board draws the task
    // as a row of its own; the second says the task was created here. A
    // sub-task carried onto a board with its parent is listed = false.
    private const LINK_ROW = ['task_id', 'space_id', 'section_id', 'rank', 'is_home', 'is_listed'];

    private const LABEL_ROW = ['id', 'space_id', 'name', 'color'];

    /** `POST /api/v1/tasks/commands` — the envelope. */
    private const COMMAND_ENVELOPE = ['success', 'results'];

    /** One command that applied. `temp_id` is echoed only when the caller sent one. */
    private const COMMAND_RESULT_OK = ['id', 'type', 'status', 'data'];

    /** One command that did not. */
    private const COMMAND_RESULT_ERROR = ['id', 'type', 'status', 'error'];

    /** The `error` object inside a failed result. `http_status` is what that command ALONE would have answered. */
    private const COMMAND_ERROR = ['code', 'message', 'http_status'];

    /**
     * One command the batch never reached.
     *
     * ⚠️ THREE KEYS AND NO `data`, WHICH IS THE CONTRACT RATHER THAN AN
     * OMISSION. The batch stops at the first refusal and reports every command
     * behind it as untouched instead of leaving it out of `results` — so a
     * client can tell "this did not run" from "this ran and I lost the answer",
     * which is the difference between requeuing the entry and doing the work
     * twice. Inferring the same list by slicing after the refusal happens to
     * agree today and is not what the server promises.
     */
    private const COMMAND_RESULT_SKIPPED = ['id', 'type', 'status'];

    /** `POST /api/v1/tasks/{task}/attachments`. No `storage_path` — that is internal. */
    private const ATTACHMENT_ROW = ['id', 'filename', 'original_name', 'mime_type', 'size_bytes', 'created_at'];

    /** `GET|POST /api/v1/devices/push`. */
    private const PUSH_DEVICE_ROW = ['id', 'platform', 'last_seen_at', 'created_at'];

    /**
     * `GET /api/v1/workspaces`.
     *
     * ⚠️ FOUR FIELDS, AND THE RESTRAINT IS DELIBERATE — no plan, no role, no
     * seat count. Every one of those is a screen the client does not have, and
     * a field nobody reads goes stale without anybody noticing. `image` joined
     * when the desktop rail's switcher came to wear it (an absolute URL on the
     * bearer route, or null). Adding one later is compatible; removing one is
     * not.
     */
    private const WORKSPACE_ROW = ['id', 'name', 'is_default', 'image'];

    /**
     * `GET /api/v1/people` — one person, and `me` in the same shape.
     *
     * ⚠️ `avatar` IS `PeopleController::photo()`'S URL, NEVER
     * `profile.avatar.show`'s. That route is inside `routes/app.php`'s `auth`
     * group — the SESSION guard — so a bearer token cannot fetch it; this
     * field points at the bearer-reachable sibling instead
     * ({@see \App\Services\Admin\AvatarService::apiUrlFor()}), null for
     * anybody with no photo.
     *
     * ⚠️ AND NO `username` OR `email`. The handle is what a MENTION is
     * written with and this client has no comments; the address is how a
     * person signs in. Neither is needed to draw a name on a card, and both
     * are facts about a colleague that this endpoint would then be
     * publishing to every paired device for ever.
     */
    private const PERSON_ROW = ['id', 'name', 'initials', 'avatar'];

    /**
     * A roster row: a person plus `spaces`, which of the READER's boards they
     * can see — so a client's assignee picker offers what the web's does for
     * the task's board. `me` does not carry it.
     */
    private const ROSTER_ROW = ['id', 'name', 'initials', 'avatar', 'spaces'];

    /**
     * A note, as the feed sends it.
     *
     * ⚠️ NO `created_by` OR `updated_by`, THOUGH BOTH COLUMNS EXIST. "Who wrote
     * it" became answerable the day `GET /api/v1/people` shipped, and a field
     * nobody draws is a field that goes stale without anybody noticing. Adding
     * one later is compatible; removing one is not.
     */
    private const NOTE_ROW = [
        'id', 'space_id', 'folder_id', 'title', 'body', 'rank', 'pinned_at', 'updated_at', 'updated_by', 'postit_colour', 'journal_day',
    ];

    /**
     * `note.update`'s `data`. `forked` and `theirs` are null unless a `base`
     * the stored body had moved past forked the text into a copy (D1).
     */
    private const NOTE_UPDATE_DATA = [
        'note_id', 'space_id', 'folder_id', 'title', 'postit_colour', 'updated_at', 'forked', 'theirs',
    ];

    /** A fork's copy, inside {@see NOTE_UPDATE_DATA}. */
    private const NOTE_FORKED = ['note_id', 'title', 'folder_id'];

    /** The original as it stands, beside a fork; null when it is in the bin. */
    private const NOTE_THEIRS = ['title', 'body'];

    /** A note folder. No timestamps on that table, so no `updated_at` to send. */
    private const NOTE_FOLDER_ROW = ['id', 'space_id', 'parent_id', 'name', 'rank', 'published'];

    /**
     * An attachment, as the feed LISTS it.
     *
     * ⚠️ THE SAME SIX FIELDS {@see ATTACHMENT_ROW} CARRIES, PLUS `task_id`. A
     * client reading a row back off an upload and one reading it out of the
     * feed must see the same shape, or the list a phone draws after attaching
     * differs from the one it draws after syncing.
     *
     * ⚠️ AND NO `storage_path`. It is where the file sits on the server's disk:
     * a client has no use for it and every reason not to be told.
     *
     * ⚠️ `viewer_can_delete` IS ADDED, NOT `uploaded_by`. The feed computes the
     * web's own delete rule — see `TaskSyncFeed::attachmentRow()` — and sends
     * only the answer; the actor id it was computed from is never on the wire.
     *
     * ⚠️ `comment_id` IS ADDED TOO — null for a file on the task itself, the
     * comment's id for one a comment carried in — so an offline thread can
     * draw a comment's own files.
     */
    private const SYNC_ATTACHMENT_ROW = [
        'id', 'task_id', 'comment_id', 'filename', 'original_name', 'mime_type', 'size_bytes', 'created_at', 'viewer_can_delete',
    ];

    /**
     * A comment, as the feed sends it.
     *
     * ⚠️ THE AUTHOR IS AN ID AND NEVER A NAME, like `assigned_to`. A name
     * changes without the comment changing, so it belongs in the directory
     * `/v1/people` serves and nowhere else — a row carrying one would be right
     * on the day it was sent and wrong for as long as the client kept it.
     *
     * ⚠️ NO `pinned_at` AND NO `updated_at`. Pinning is a board convention this
     * client draws nothing for, and `updated_at` is the feed's own bookkeeping,
     * already carried by the cursor — a client storing it would have two
     * answers to "when did this change" and no reason to prefer either.
     */
    private const COMMENT_ROW = ['id', 'task_id', 'user_id', 'body', 'created_at', 'edited_at', 'personal', 'reactions'];

    /** A `space_roles` entry — D5 of the reactions-and-menu plan. */
    private const SPACE_ROLE_ROW = ['space_id', 'role'];

    /** `GET|PATCH /api/v1/profile`. */
    private const PROFILE_ROW = [
        'id', 'name', 'initials', 'email', 'timezone', 'username', 'language', 'languages',
        'has_photo', 'has_password', 'since',

        // ⚠️ ADDED 2026-09-06 WITH EMAIL CONFIRMATION, and additive on purpose
        // — this docblock's own rule: a client compiled against the old names
        // still reads every one of them. `email` keeps meaning "the address
        // this account signs in with", which is exactly what did NOT change
        // when a change was asked for; `pendingEmail` is null, or the address
        // waiting on a link, and it is the only way a phone can tell "the save
        // did nothing" apart from "the save is waiting on a mailbox".
        'pendingEmail',

        // ⚠️ ADDED 2026-09-15, additive for the same reason. The PATCH has
        // accepted `timezone_auto` since the standing "follow my device"
        // preference shipped, and the GET did not report it — so a phone
        // could set the switch and never draw its state. Same spelling on
        // both verbs, deliberately.
        'timezone_auto',

        // ⚠️ ADDED 2026-10-12, additive: quick add's suggestions switch, ON when
        // absent. Same spelling on both verbs, like `timezone_auto`.
        'quick_add_suggestions',

        // ⚠️ ADDED 2026-10-12, additive: how the person arranged the sidebar,
        // `{order, more}` of the web's row keys, or null for the default.
        // Same spelling on both verbs.
        'rail_layout',

        // ⚠️ ADDED 2026-09-24 for the desktop's quick language switch, also
        // additive. `language` stays the unresolved preference the phone
        // reads; `locale` is the same resolved answer `SetApiActionLocale`
        // and the activity feed's sync scope compute
        // ({@see \App\Support\Locales::forPerson()}), and `language_names`
        // is `languages` with a display name attached to each tag.
        'locale',
        'language_names',

        // ⚠️ ADDED 2026-09-25 for the week-start/time-format plan, additive
        // for the same reason as `timezone_auto` above. `week_start` and
        // `time_format` are the stored choices (`time_format` includes
        // `auto`, a real answer); `clock` is `time_format` RESOLVED to
        // `24h|12h` — {@see \App\Services\RegionPreference::clock()}.
        'week_start',
        'time_format',
        'clock',

        // ⚠️ ADDED 2026-10-16, additive: whether the person allowed AI sends
        // to Anthropic ({@see \App\Services\Ai\AiConsent}).
        'ai_consent',
    ];

    /** `GET|PATCH /api/v1/appearance`, which is the web's own preference row. */
    private const APPEARANCE_ROW = [
        'theme', 'accent', 'themes', 'accents', 'high_contrast', 'postit_colour', 'postits', 'text_size', 'text_sizes',
        'density', 'densities', 'mute_colours', 'reduce_motion', 'pure_black',
    ];

    // ------------------------------------------------------------ fixture

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->access->flush();

        $this->spaces->createSection($space, 'To do', (int) $this->owner->id);
        $this->spaces->createLabel($space, 'Urgent', '#ff0000', (int) $this->owner->id);
        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Seed'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------ helpers


    /**
     * The whole key set, order-insensitively.
     *
     * ⚠️ SORTED BEFORE COMPARING, because JSON object order is not a contract
     * and asserting it would fail on a harmless reordering while saying
     * nothing about the thing that matters. What matters is that the SET is
     * the same: nothing renamed, nothing dropped, nothing added.
     *
     * @param array<int, string>   $expected
     * @param array<string, mixed> $actual
     */
    private function assertExactKeys(array $expected, mixed $actual, string $what): void
    {
        $this->assertIsArray($actual, $what . ' should be a JSON object');

        $expectedKeys = $expected;
        $actualKeys = array_keys($actual);
        sort($expectedKeys);
        sort($actualKeys);

        $this->assertSame(
            $expectedKeys,
            $actualKeys,
            $what . ' has changed shape. A client compiled against the old names cannot be redeployed with the '
            . 'server, so this is a breaking change even when every test that reads a VALUE still passes. Either '
            . 'restore the names, or change them deliberately here and add a /v2 route.'
        );
    }


    /**
     * @param array<int, array<string, mixed>> $commands
     */
    private function commands(array $commands): TestResponse
    {
        return $this->postJson('/api/v1/tasks/commands', ['commands' => $commands], $this->headers());
    }

    /**
     * A note on the seeded board, written straight in.
     *
     * ⚠️ RAW RATHER THAN THROUGH `TaskNoteService`, and this test file is the
     * one place that is right. A contract test asserts the SHAPE the feed
     * sends; going through the service would make it fail when the service
     * changes, which is a different fact and has its own tests.
     */
    private function seedNote(): int
    {
        return (int) DB::table('notes')->insertGetId([
            'tenant_id' => self::TENANT,
            'space_id' => $this->spaceId,
            'title' => 'Running order',
            'body' => 'Doors at seven.',
            'rank' => 'm',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** A comment on the seeded task, written straight in. */
    private function seedComment(string $body = 'Looks right to me.'): int
    {
        return (int) DB::table('comments')->insertGetId([
            'tenant_id' => self::TENANT,
            'task_id' => $this->taskId,
            'user_id' => (int) $this->owner->id,
            'body' => $body,
            'created_at' => now(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function firstRow(TestResponse $response, string $key): array
    {
        $rows = $response->json($key);

        $this->assertIsArray($rows, $key . ' should be a list');
        $this->assertNotEmpty($rows, $key . ' is empty, so this test asserts nothing — fix the fixture');

        return $rows[0];
    }

    // ------------------------------------------------- GET /v1/tasks/sync

    public function test_the_sync_envelope_carries_exactly_the_documented_keys(): void
    {
        $response = $this->sync();

        $response->assertOk();
        $this->assertExactKeys(self::SYNC_ENVELOPE, $response->json(), 'The sync envelope');
    }

    /**
     * The activity record's keys (S1 of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md):
     * absent from a first page, carried by the incremental one behind it.
     */
    public function test_an_incremental_answer_carries_the_activity_shapes(): void
    {
        $first = $this->sync()->assertOk();

        foreach (['activity', 'activity_reset', 'activity_people', 'activity_seen', 'compose_defaults', 'home_latest', 'reminders'] as $key) {
            $this->assertArrayNotHasKey($key, $first->json());
        }

        // The walk stops `TaskSyncFeed::ACTIVITY_OVERLAP` seconds short of now.
        DB::table('activity')->update(['created_at' => DB::raw("created_at - interval '1 minute'")]);
        $next = $this->sync((string) $first->json('cursor'))->assertOk();

        $this->assertExactKeys(
            ['id', 'task_id', 'space_id', 'actor_id', 'type', 'at', 'text'],
            $this->firstRow($next, 'activity'),
            'An activity row'
        );
        $this->assertTrue($next->json('activity_reset'), 'the first walk of a cursor starts from nothing');
        $this->assertExactKeys(['at'], $next->json('activity_seen'), 'activity_seen');
        $this->assertExactKeys(
            ['priority', 'due', 'duration', 'work_start', 'work_end', 'chosen'],
            $next->json('compose_defaults'),
            'compose_defaults'
        );
        $this->assertSame('Owner', $next->json('activity_people.' . $this->owner->id));
        $this->assertExactKeys(['assigned', 'demo_spaces', 'space_cards'], $next->json('home_latest'), 'home_latest');
        $this->assertExactKeys(['zone', 'all_day_hour', 'push'], $next->json('reminders'), 'reminders');
    }

    /** `mine_flags` (dev-docs/2026-10-12-simpler-surface-features.md): absent from a first page, whole behind it. */
    public function test_an_incremental_answer_carries_the_mine_flags_shape(): void
    {
        $this->commands([['id' => 'c1', 'type' => 'task.flags', 'args' => [
            'task_id' => $this->taskId,
            'pinned' => true,
        ]]])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $first = $this->sync()->assertOk();
        $this->assertArrayNotHasKey('mine_flags', $first->json());

        $next = $this->sync((string) $first->json('cursor'))->assertOk();
        $this->assertExactKeys(
            ['tenant_id', 'task_id', 'pinned_at', 'snoozed_until', 'parked'],
            $this->firstRow($next, 'mine_flags'),
            'A mine_flags row'
        );
    }

    public function test_the_tombstone_buckets_are_exactly_space_section_and_task(): void
    {
        $response = $this->sync();

        $response->assertOk();
        $this->assertExactKeys(self::SYNC_TOMBSTONES, $response->json('tombstones'), 'The tombstone buckets');
    }

    public function test_a_space_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::SPACE_ROW, $this->firstRow($this->sync(), 'spaces'), 'A space row');
    }

    public function test_a_section_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::SECTION_ROW, $this->firstRow($this->sync(), 'sections'), 'A section row');
    }

    public function test_a_task_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::TASK_ROW, $this->firstRow($this->sync(), 'tasks'), 'A task row');
    }

    public function test_a_repeating_task_row_carries_the_drawers_recurrence_shape(): void
    {
        $this->commands([['id' => 'c1', 'type' => 'task.repeat', 'args' => [
            'task_id' => $this->taskId,
            'rule' => ['frequency' => 'weekly', 'weekdays' => '1,4'],
        ]]])->assertOk();

        $row = $this->firstRow($this->sync(), 'tasks');

        $this->assertExactKeys(self::RECURRENCE_ROW, $row['recurrence'], 'A task row\'s recurrence');
        $this->assertSame('1,4', $row['recurrence']['weekdays']);
        $this->assertNull($row['approval_status']);
    }

    public function test_a_time_entry_row_carries_exactly_the_documented_keys(): void
    {
        DB::table('time_entries')->insert([
            'tenant_id' => self::TENANT,
            'task_id' => $this->taskId,
            'user_id' => (int) $this->owner->id,
            'minutes' => 25,
            'entry_date' => '2026-09-23',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $row = $this->firstRow($this->sync(), 'time_entries');

        $this->assertExactKeys(self::TIME_ENTRY_ROW, $row, 'A time entry row');
        $this->assertSame('2026-09-23', $row['entry_date']);
    }

    /**
     * `GET /api/v1/tasks/{task}` — `TaskController::show()`, the same
     * `detailPayload()` the web's `/items/{task}` drawer reads. Fix round:
     * `only_mine` drives the phone/desktop/web Follow-hiding on a
     * personal-only task; a client reading this endpoint directly needs the
     * same boolean the web page already gets.
     */
    public function test_the_task_detail_carries_only_mine(): void
    {
        $response = $this->getJson('/api/v1/tasks/' . $this->taskId, $this->headers());

        $response->assertOk();
        $this->assertIsBool($response->json('task.only_mine'));
    }

    public function test_the_history_carries_exactly_the_documented_keys(): void
    {
        $response = $this->getJson('/api/v1/tasks/' . $this->taskId . '/history', $this->headers());

        $response->assertOk();
        $this->assertExactKeys(['success', 'timeline', 'timeline_limit', 'timeline_more', 'history_filter'], $response->json(), 'The history');
    }

    /**
     * ⚠️ THE PARITY MOUNTS (D6, D9, D16, D22) AND THEIR ABILITIES: every GET
     * answers a READ-only token, and every POST refuses one — the precedent's
     * own split.
     */
    public function test_the_parity_mounts_read_on_read_and_write_on_write(): void
    {
        $gets = [
            '/api/v1/tasks/' . $this->taskId . '/merge-options?q=x',
            '/api/v1/tasks/' . $this->taskId . '/history',
            '/api/v1/stats',
            '/api/v1/account/goals',
            '/api/v1/plan/close/facts',
            '/api/v1/plan/week/facts',
        ];
        $posts = [
            '/api/v1/tasks/' . $this->taskId . '/merge',
            '/api/v1/spaces/' . $this->spaceId . '/sections',
            '/api/v1/account/goals',
            '/api/v1/account/goals/reset',
            '/api/v1/plan/close',
            '/api/v1/plan/close/tomorrow',
            '/api/v1/plan/week/intentions',
            '/api/v1/plan/week/intentions/held',
            '/api/v1/plan/week/close',
            '/api/v1/account/google-calendar/connect',
            '/api/v1/account/google-calendar/finish',
        ];
        $reader = ['Authorization' => 'Bearer ' . $this->owner->createToken('read', [DeviceTokens::READ])->plainTextToken];

        foreach ($gets as $url) {
            $this->app['auth']->forgetGuards();
            $this->getJson($url, $reader)->assertOk();
        }

        foreach ($posts as $url) {
            $this->app['auth']->forgetGuards();
            $this->postJson($url, [], $reader)->assertForbidden();
        }
    }

    /**
     * `GET /api/v1/plan/week/facts` carries the close's review step
     * (dev-docs/2026-10-12-simpler-surface-features.md D12): three lists and
     * the server's own sentences, so no client does date arithmetic or prose.
     */
    public function test_the_week_facts_carry_the_review_step_with_exact_keys(): void
    {
        $this->app['auth']->forgetGuards();
        $review = $this->getJson('/api/v1/plan/week/facts', [
            'Authorization' => 'Bearer ' . $this->owner->createToken('read', [DeviceTokens::READ])->plainTextToken,
        ])->assertOk()->json('review');

        $this->assertExactKeys([
            'can_complete', 'overdue', 'returning', 'stale',
            'snooze_until',   // the reader's today + 7, Y-m-d
            'snooze_said', 'someday_label', 'someday_said', 'someday_count',
        ], $review, 'plan/week/facts review');
    }

    /**
     * ⚠️ THE KEY LIST IS NOT THE CONTRACT — THE SHAPE IS, AND THIS ONE HAD
     * DRIFTED. `due_time` is a Postgres TIME, read back as `09:00:00`, and this
     * feed has always documented `H:i`; a key-name assertion could not see the
     * difference, so the phone printed "Friday 09:00:00" onto a card. The
     * seconds are always zero — nothing in this product can set them — so they
     * were three characters of noise a client had to know to trim.
     *
     * @return void
     */
    public function test_a_task_row_sends_a_time_of_day_as_hours_and_minutes(): void
    {
        $this->tasks->update(
            \App\Models\Task::findOrFail($this->taskId),
            ['due_date' => '2026-09-05', 'due_time' => '09:00'],
            (int) $this->owner->id
        );

        $rows = $this->sync()->json('tasks');
        $found = null;

        foreach ($rows as $row) {
            if ((int) $row['id'] === $this->taskId) {
                $found = $row;
            }
        }

        $this->assertNotNull($found, 'The seeded task should be in the feed.');
        $this->assertSame('09:00', $found['due_time']);
        $this->assertSame('2026-09-05', $found['due_date']);
    }

    /**
     * ⚠️ AND THE COMMAND THAT SETS IT ANSWERS IN THE SAME SHAPE. The fix above
     * landed on the READ path only: `task.schedule` returned the column raw, so
     * a phone read `09:00` out of the feed and `09:00:00` out of its own reply
     * to editing the time — and the client writes a command's answer straight
     * back into its local row, so the card the feed had drawn correctly flipped
     * to "Friday 09:00:00" on the first edit. One tap to reach, and invisible to
     * a test that only reads the feed.
     *
     * @return void
     */
    public function test_the_schedule_command_answers_the_same_time_shape_as_the_feed(): void
    {
        $response = $this->commands([
            [
                'id' => 'c1',
                'type' => 'task.schedule',
                'args' => [
                    'task_id' => $this->taskId,
                    'due_date' => '2026-09-05',
                    'due_time' => '09:00',
                ],
            ],
        ]);

        $response->assertOk();

        $this->assertSame(
            '09:00',
            $response->json('results.0.data.due_time'),
            'the command must answer H:i, as the feed does'
        );
    }

    /**
     * R3 of dev-docs/2026-09-25-multiple-task-reminders.md: a legacy VALUE
     * is refused (a 422 inside the batch, with a translated message) and the
     * dates beside it are not written; a null is accepted and ignored.
     * Reminders are `task.reminders`.
     *
     * @return void
     */
    public function test_the_schedule_command_refuses_a_legacy_reminder_offset_and_ignores_a_null_one(): void
    {
        $send = fn ($offset, string $day) => $this->commands([[
            'id' => 'c1',
            'type' => 'task.schedule',
            'args' => ['task_id' => $this->taskId, 'due_date' => $day, 'reminder_offset_minutes' => $offset],
        ]]);

        $response = $send(30, '2031-01-01');
        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame([__('app.reminder_offset_retired')], $response->json('results.0.error.errors.reminder_offset_minutes'));
        $this->assertNotSame('2031-01-01', \App\Models\Task::query()->find($this->taskId)?->due_date?->format('Y-m-d'));

        $response = $send(null, '2031-02-02');
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('2031-02-02', $response->json('results.0.data.due_date'));
        $this->assertArrayNotHasKey('reminder_offset_minutes', $response->json('results.0.data'));
    }

    /**
     * ⚠️ WHICH TASK WEARS WHICH LABEL, WHICH THE FEED DID NOT SEND UNTIL NOW.
     * `labels` carries the DEFINITIONS — id, space, name, colour — and said
     * nothing about assignment, so a client could draw a label list and never a
     * chip on a card. The mobile plan named the shape this should take before
     * anything needed it: a set sent whole beside `labels`, because the pivot
     * has no `updated_at` and no `deleted_at` either, and absence from the set
     * is already this feed's tombstone.
     *
     * @return void
     */
    public function test_a_label_link_row_carries_exactly_the_documented_keys(): void
    {
        $task = \App\Models\Task::findOrFail($this->taskId);
        $label = \App\Models\Label::query()->where('tenant_id', self::TENANT)->firstOrFail();

        DB::table('label_task')->insert([
            'tenant_id' => self::TENANT,
            'task_id' => (int) $task->id,
            'label_id' => (int) $label->id,
            'created_at' => now(),
        ]);

        $rows = $this->sync()->json('label_links');

        $this->assertNotEmpty($rows, 'The feed should carry the label a task wears.');
        $this->assertExactKeys(['task_id', 'label_id'], $rows[0], 'A label link row');
    }

    /**
     * ⚠️ THE THREE ROWS WHOSE SHAPES WERE WRITTEN DOWN AND NEVER ASSERTED. The
     * constants for a note, a note folder and an attachment landed with the
     * buckets that carry them and nothing compared anything to them — which is
     * a contract test that documents a contract instead of enforcing one. The
     * comment row arrives with its assertion rather than after it.
     *
     * @return void
     */
    public function test_a_note_row_carries_exactly_the_documented_keys(): void
    {
        $this->seedNote();

        $this->assertExactKeys(self::NOTE_ROW, $this->firstRow($this->sync(), 'notes'), 'A note row');
    }

    public function test_a_note_folder_row_carries_exactly_the_documented_keys(): void
    {
        DB::table('note_folders')->insert([
            'tenant_id' => self::TENANT,
            'space_id' => $this->spaceId,
            'name' => 'Minutes',
            'rank' => 'm',
        ]);

        $this->assertExactKeys(
            self::NOTE_FOLDER_ROW,
            $this->firstRow($this->sync(), 'note_folders'),
            'A note folder row'
        );
    }

    public function test_an_attachment_row_carries_exactly_the_documented_keys(): void
    {
        DB::table('attachments')->insert([
            'tenant_id' => self::TENANT,
            'task_id' => $this->taskId,
            'uploaded_by' => (int) $this->owner->id,
            'filename' => 'plan.pdf',
            'original_name' => 'Floor plan.pdf',
            'storage_path' => 'tasks/1/plan.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 1024,
            'created_at' => now(),
        ]);

        $this->assertExactKeys(
            self::SYNC_ATTACHMENT_ROW,
            $this->firstRow($this->sync(), 'attachments'),
            'An attachment row'
        );
    }

    public function test_a_note_file_row_carries_note_id_only_to_a_client_that_asks(): void
    {
        Storage::fake('local');
        $note = app(\App\Services\TaskNoteService::class)->create($this->spaceId, ['title' => 'N', 'body' => ''], (int) $this->owner->id);

        $response = $this->post(
            '/api/v1/notes/' . $note->id . '/attachments',
            ['file' => UploadedFile::fake()->create('brief.pdf', 12, 'application/pdf')],
            $this->headers()
        )->assertOk();
        $this->assertExactKeys(['success', 'attachment'], $response->json(), 'The note attachment envelope');
        $this->assertExactKeys(self::ATTACHMENT_ROW, $response->json('attachment'), 'A note attachment row');

        $this->app['auth']->forgetGuards();
        \Illuminate\Support\Facades\Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $row = $this->getJson('/api/v1/tasks/sync?note_files=1', $this->headers())->assertOk()->json('attachments.0');

        $this->assertExactKeys([...self::SYNC_ATTACHMENT_ROW, 'note_id'], $row, 'A note file row');
        $this->assertNull($row['task_id']);
        $this->assertSame((int) $note->id, $row['note_id']);
    }

    public function test_a_comment_row_carries_exactly_the_documented_keys(): void
    {
        $this->seedComment();

        $this->assertExactKeys(self::COMMENT_ROW, $this->firstRow($this->sync(), 'comments'), 'A comment row');
    }

    public function test_a_space_roles_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::SPACE_ROLE_ROW, $this->firstRow($this->sync(), 'space_roles'), 'A space_roles row');
    }

    /**
     * ⚠️ A PIN IS ONE PERSON'S SHORTCUT, NOT A FACT ABOUT THE BOARD.
     * `space_pins` carries a `user_id` and no `tenant_id` at all, so nothing
     * about it is filtered by row-level security — the feed scopes it itself,
     * to this caller AND to the workspace being asked for. Both halves are
     * asserted, because getting either wrong hands somebody another person's
     * rail.
     *
     * @return void
     */
    public function test_the_pins_are_this_readers_own_and_carry_their_rank(): void
    {
        $stranger = $this->admin('stranger');

        DB::table('space_pins')->insert([
            ['user_id' => (int) $this->owner->id, 'space_id' => $this->spaceId, 'rank' => 'i', 'created_at' => now()],
            ['user_id' => (int) $stranger->id, 'space_id' => $this->spaceId, 'rank' => 'a', 'created_at' => now()],
        ]);

        $rows = $this->sync()->json('pins');

        $this->assertCount(1, $rows, 'Only the caller\'s own pin should be sent.');
        $this->assertExactKeys(['space_id', 'rank'], $rows[0], 'A pin row');
        $this->assertSame($this->spaceId, $rows[0]['space_id']);
        $this->assertSame('i', $rows[0]['rank']);
    }

    public function test_a_link_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::LINK_ROW, $this->firstRow($this->sync(), 'links'), 'A link row');
    }

    public function test_a_label_row_carries_exactly_the_documented_keys(): void
    {
        $this->assertExactKeys(self::LABEL_ROW, $this->firstRow($this->sync(), 'labels'), 'A label row');
    }

    /**
     * ⚠️ THE CURSOR IS OPAQUE AND MUST STAY A STRING. A client stores it
     * verbatim and sends it back; the moment it is an object, a client that
     * round-tripped it through its own decoder starts losing fields the server
     * later adds.
     */
    public function test_the_cursor_is_an_opaque_string(): void
    {
        $this->assertIsString($this->sync()->json('cursor'));
    }

    // -------------------------------------------- POST /v1/tasks/commands

    public function test_a_note_update_answers_the_documented_keys_with_and_without_a_fork(): void
    {
        $noteId = $this->seedNote();

        $plain = $this->commands([['id' => 'c1', 'type' => 'note.update', 'args' => [
            'note_id' => $noteId, 'body' => 'Doors at eight.', 'base' => ['body' => 'Doors at seven.'],
        ]]])->assertOk();

        $this->assertExactKeys(self::NOTE_UPDATE_DATA, $plain->json('results.0.data'), 'A note.update answer');
        $this->assertNull($plain->json('results.0.data.forked'));
        $this->assertNull($plain->json('results.0.data.theirs'));

        $this->app['auth']->forgetGuards();
        $forked = $this->commands([['id' => 'c1', 'type' => 'note.update', 'args' => [
            'note_id' => $noteId, 'body' => 'Doors at nine.', 'base' => ['body' => 'Doors at seven.'],
        ]]])->assertOk();

        $this->assertExactKeys(self::NOTE_UPDATE_DATA, $forked->json('results.0.data'), 'A forked note.update answer');
        $this->assertExactKeys(self::NOTE_FORKED, $forked->json('results.0.data.forked'), 'A fork');
        $this->assertExactKeys(self::NOTE_THEIRS, $forked->json('results.0.data.theirs'), 'Theirs');
    }

    public function test_the_command_envelope_carries_exactly_the_documented_keys(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $this->taskId]],
        ]);

        $response->assertOk();
        $this->assertExactKeys(self::COMMAND_ENVELOPE, $response->json(), 'The command envelope');
    }

    public function test_a_command_that_applied_carries_exactly_the_documented_keys(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $this->taskId]],
        ]);

        $response->assertOk();
        $this->assertExactKeys(self::COMMAND_RESULT_OK, $response->json('results.0'), 'An applied command result');
        $this->assertSame('ok', $response->json('results.0.status'));
    }

    /**
     * ⚠️ `temp_id` IS PRESENT ONLY WHEN THE CALLER SENT ONE, which is why it
     * is not in {@see COMMAND_RESULT_OK}. A client keying its queue on the
     * echo must treat an absent key as "this command minted nothing", never as
     * a missing field.
     */
    public function test_a_create_echoes_the_temp_id_it_was_given(): void
    {
        $response = $this->commands([
            [
                'id' => 'c1',
                'type' => 'task.create',
                'temp_id' => 'draft-a',
                'args' => [
                    'space_id' => $this->spaceId,
                    'title' => 'From the phone',
                    'client_token' => 'tok-' . bin2hex(random_bytes(6)),
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertExactKeys(
            array_merge(self::COMMAND_RESULT_OK, ['temp_id']),
            $response->json('results.0'),
            'A create result carrying a temp id'
        );
        $this->assertSame('draft-a', $response->json('results.0.temp_id'));
        $this->assertArrayHasKey('task_id', $response->json('results.0.data'));
    }

    public function test_a_command_that_failed_carries_exactly_the_documented_keys(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 987654321]],
        ]);

        $response->assertOk();
        $this->assertExactKeys(self::COMMAND_RESULT_ERROR, $response->json('results.0'), 'A failed command result');
        $this->assertSame('error', $response->json('results.0.status'));
    }

    public function test_the_error_object_inside_a_failed_result_carries_exactly_the_documented_keys(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 987654321]],
        ]);

        $response->assertOk();
        $this->assertExactKeys(self::COMMAND_ERROR, $response->json('results.0.error'), 'A command error object');
        $this->assertIsInt($response->json('results.0.error.http_status'));
        $this->assertIsString($response->json('results.0.error.code'));
    }

    public function test_a_command_the_batch_never_reached_carries_exactly_the_documented_keys(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 987654321]],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => $this->taskId]],
        ]);

        $response->assertOk();
        $this->assertExactKeys(
            self::COMMAND_RESULT_SKIPPED,
            $response->json('results.1'),
            'A skipped command result'
        );
        $this->assertSame('skipped', $response->json('results.1.status'));
    }

    /**
     * ⚠️ EVERY COMMAND GETS A SLOT, INCLUDING THE ONES THAT DID NOT RUN. A
     * `results` array shorter than the batch would leave a client guessing
     * which entries to requeue, and guessing wrong in the direction that does
     * the work twice.
     */
    public function test_every_command_gets_a_slot_even_when_the_batch_stops(): void
    {
        $response = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 987654321]],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => $this->taskId]],
            ['id' => 'c3', 'type' => 'task.reopen', 'args' => ['task_id' => $this->taskId]],
        ]);

        $response->assertOk();
        $this->assertCount(3, $response->json('results'));
        $this->assertSame(['error', 'skipped', 'skipped'], array_column($response->json('results'), 'status'));
        $this->assertSame(['c1', 'c2', 'c3'], array_column($response->json('results'), 'id'));
    }

    /**
     * ⚠️ THE BATCH ANSWERS 200 WITH A FAILED COMMAND INSIDE IT, and that is
     * the contract rather than an accident: the envelope succeeded, and the
     * per-command verdict is in `results`. A client that branches on the HTTP
     * status alone drops the refusal on the floor.
     */
    public function test_a_batch_containing_a_refusal_is_still_a_200(): void
    {
        $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 987654321]],
        ])->assertOk();
    }

    // -------------------------------- POST /v1/tasks/{task}/attachments

    public function test_an_attachment_response_carries_exactly_the_documented_keys(): void
    {
        Storage::fake('local');

        $response = $this->post(
            '/api/v1/tasks/' . $this->taskId . '/attachments',
            ['file' => UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf')],
            $this->headers()
        );

        $response->assertOk();
        $this->assertExactKeys(['success', 'attachment'], $response->json(), 'The attachment envelope');
        $this->assertExactKeys(self::ATTACHMENT_ROW, $response->json('attachment'), 'An attachment row');
    }

    // ------------------------------------------- /v1/devices/push

    public function test_a_registered_push_device_carries_exactly_the_documented_keys(): void
    {
        $response = $this->postJson(
            '/api/v1/devices/push',
            ['platform' => 'apns', 'device_token' => 'handset-1'],
            $this->headers()
        );

        $response->assertOk();
        $this->assertExactKeys(['success', 'device'], $response->json(), 'The push registration envelope');
        $this->assertExactKeys(self::PUSH_DEVICE_ROW, $response->json('device'), 'A push device row');
    }

    public function test_the_push_device_list_carries_exactly_the_documented_keys(): void
    {
        $headers = $this->headers();

        $this->postJson('/api/v1/devices/push', ['platform' => 'apns', 'device_token' => 'handset-1'], $headers)
            ->assertOk();

        $response = $this->getJson('/api/v1/devices/push', $headers);

        $response->assertOk();
        $this->assertExactKeys(['success', 'devices'], $response->json(), 'The push device list envelope');
        $this->assertExactKeys(self::PUSH_DEVICE_ROW, $response->json('devices.0'), 'A listed push device');
    }

    // ------------------------------------------- GET /v1/workspaces

    /**
     * @return TestResponse
     */
    private function workspaces(array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.workspaces');

        return $this->getJson('/api/v1/workspaces', $this->headers($extra));
    }

    public function test_the_workspace_list_carries_exactly_the_documented_keys(): void
    {
        $response = $this->workspaces();

        $response->assertOk();
        $this->assertExactKeys(['success', 'workspaces'], $response->json(), 'The workspace list envelope');
        $this->assertExactKeys(self::WORKSPACE_ROW, $this->firstRow($response, 'workspaces'), 'A workspace row');
    }

    public function test_a_workspace_row_carries_the_types_a_client_decodes_it_as(): void
    {
        $row = $this->firstRow($this->workspaces()->assertOk(), 'workspaces');

        // ⚠️ `is_default` IS A BOOLEAN, NOT 0/1 OR "1". The client's type says
        // boolean; a driver that started answering with an int would decode as
        // truthy for both values and the picker would preselect every row.
        $this->assertIsInt($row['id']);
        $this->assertIsString($row['name']);
        $this->assertIsBool($row['is_default']);
    }

    /**
     * ⚠️ THIS IS THE ONE THAT MATTERS, AND IT IS A DRIFT GUARD RATHER THAN A
     * SHAPE ONE. `is_default` is a promise about what a request naming NO
     * workspace will do — where a create with no board lands. The middleware
     * resolves that through `DefaultWorkspace::effectiveFor()` and so does the
     * endpoint, and if those two ever stop agreeing the client draws one
     * workspace as the default while every unheadered write goes to another.
     * Nothing else in either suite would notice: both answers are valid ids
     * belonging to the caller.
     */
    public function test_the_default_it_names_is_the_one_a_headerless_request_acts_in(): void
    {
        // ⚠️ WITH TWO WORKSPACES, BECAUSE ONE PROVES ALMOST NOTHING. Against a
        // single membership every wrong answer is still "the only row there
        // is"; it takes a second before naming the wrong one is visible.
        $this->secondWorkspace('Second Org', $this->owner);

        $listed = $this->workspaces()->assertOk()->json('workspaces');
        $defaults = array_values(array_filter($listed, static fn (array $row): bool => $row['is_default'] === true));

        $this->assertCount(2, $listed, 'The fixture must hold two workspaces or this test asserts nothing');

        $this->assertCount(1, $defaults, 'Exactly one workspace is the default; a picker preselects one row');

        // The echo on a request that named nothing is what the server actually
        // chose — see `SetApiTenantContext::HEADER`.
        $echo = $this->sync()->assertOk()->headers->get(SetApiTenantContext::HEADER);

        $this->assertSame((string) $defaults[0]['id'], $echo);
    }

    public function test_it_lists_a_second_workspace_the_account_is_added_to(): void
    {
        // The mobile plan's Phase 3 gate, from this end: a phone holds one
        // cursor per membership and cannot discover a new one any other way —
        // `SetApiTenantContext` answers 403 identically for a workspace that
        // does not exist and one that is merely not yours, so probing is out.
        $second = $this->secondWorkspace('Second Org', $this->owner);

        $ids = array_column($this->workspaces()->assertOk()->json('workspaces'), 'id');

        $this->assertContains(self::TENANT, $ids);
        $this->assertContains($second, $ids);
    }

    public function test_it_names_no_workspace_the_caller_is_not_in(): void
    {
        $stranger = DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Somebody Else Ltd',
            'plan' => 'free',
            'max_teams' => 1,
            'max_admins' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $ids = array_column($this->workspaces()->assertOk()->json('workspaces'), 'id');

        $this->assertNotContains($stranger, $ids);
    }

    /**
     * ⚠️ GATED ON `READ`, AND A TOKEN WITHOUT IT IS REFUSED. Sanctum matches
     * abilities by exact string, so a route registered with a typo'd ability
     * name is a route no token can reach — and one registered with none is a
     * route every token can. Only a negative test tells those apart.
     */
    public function test_a_token_without_the_read_ability_may_not_list_workspaces(): void
    {
        $token = $this->owner->createToken('write-only', [DeviceTokens::WRITE])->plainTextToken;

        $this->getJson('/api/v1/workspaces', ['Authorization' => 'Bearer ' . $token])
            ->assertForbidden();
    }

    public function test_an_unauthenticated_caller_is_refused(): void
    {
        $this->getJson('/api/v1/workspaces')->assertUnauthorized();
    }

    // ----------------------------------------------- GET /v1/people

    /**
     * @return TestResponse
     */
    private function people(array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.people');

        return $this->getJson('/api/v1/people', $this->headers($extra));
    }

    public function test_the_people_list_carries_exactly_the_documented_keys(): void
    {
        $response = $this->people();

        $response->assertOk();
        $this->assertExactKeys(['success', 'me', 'people'], $response->json(), 'The people envelope');
        $this->assertExactKeys(self::ROSTER_ROW, $this->firstRow($response, 'people'), 'A person row');
    }

    /**
     * ⚠️ `spaces` IS THE WEB PICKER'S RULE PER BOARD — `assignableAdmins()`,
     * i.e. `canView()` — AND NAMES ONLY BOARDS THE READER CAN SEE. A colleague
     * on one of the reader's two boards is offered on that board alone; their
     * own private board, invisible to the reader, is never named.
     */
    public function test_each_person_carries_the_readers_boards_they_can_see(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();

        $side = $this->spaces->create(['name' => 'Side'], (int) $this->owner->id);
        $this->spaces->addMember($side, (int) $colleague->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $hidden = $this->spaces->create(['name' => 'Theirs'], (int) $colleague->id);
        $this->access->flush();

        $rows = array_column($this->people()->assertOk()->json('people'), 'spaces', 'id');

        $this->assertSame([(int) $side->id], $rows[(int) $colleague->id]);
        $this->assertEqualsCanonicalizing([$this->spaceId, (int) $side->id], $rows[(int) $this->owner->id]);
        $this->assertNotContains((int) $hidden->id, array_merge(...array_values($rows)));
    }

    /**
     * ⚠️ `null` UNTIL THERE IS A REAL FILE — the behaviour of the field
     * itself, once there is one and once the caller may not see it, is
     * `PeoplePhotoApiTest`'s; this is the contract test's own narrower claim,
     * that the key is there and answers `null` for nobody's default state.
     */
    public function test_a_person_with_no_photo_carries_a_null_avatar(): void
    {
        $me = $this->people()->assertOk()->json('me');

        $this->assertNull($me['avatar']);
    }

    /**
     * Adversarial round finding (hardening): `pathsFor()` must not throw over
     * one missing column, the same shape {@see \App\Services\Admin\AvatarService::pathFor()}
     * already had — a caller gets an empty answer rather than a fatal error.
     *
     * ⚠️ AT THE SERVICE, NOT THROUGH `GET /v1/people`. The endpoint's own
     * `avatar` field survives this exact scenario end to end, but the ROUTE
     * would still 500 today over the same missing column through a second,
     * UNGUARDED read of it — {@see \App\Support\Directory::users()}'s own
     * `avatar_path` select, called before `pathsFor()` ever runs. That read
     * predates this feature, backs the web's own `avatar_url`, and guarding
     * it is a wider change than this round's own scope; flagged rather than
     * silently left for the next person to rediscover the hard way.
     */
    public function test_avatar_service_paths_for_never_throws_when_avatar_path_is_not_migrated_yet(): void
    {
        DB::statement('alter table users drop column avatar_path');

        try {
            $paths = app(\App\Services\Admin\AvatarService::class)->pathsFor([(int) $this->owner->id]);

            $this->assertSame([], $paths);
        } finally {
            DB::statement('alter table users add column avatar_path varchar(500) null');
        }
    }

    /**
     * ⚠️ `me` IS THE ONE FACT A TOKEN CANNOT WORK OUT ABOUT ITSELF, and it is
     * the whole reason this endpoint carries anything besides a list. Every
     * task row sends `assigned_to` as an integer; without an id of its own a
     * client cannot compute "assigned to me" at all — not approximately, not
     * at all — so this is asserted as its own fact rather than as one row of
     * `people` that happens to match.
     */
    public function test_the_reader_is_told_which_of_these_ids_is_their_own(): void
    {
        $me = $this->people()->assertOk()->json('me');

        $this->assertExactKeys(self::PERSON_ROW, $me, '`me`');
        $this->assertSame((int) $this->owner->id, $me['id']);
    }

    /**
     * ⚠️ THE SAME LIST THE WEB'S PICKER OFFERS, WHICH IS `adminsWhoCanView()`
     * OVER THE BOARDS THE READER CAN SEE — never every account in the
     * workspace. Assignment does not grant access, so somebody outside that
     * set is a choice the server refuses and a filter that returns nothing:
     * offering them would be offering an assignee the write cannot accept.
     */
    public function test_it_names_only_people_who_can_see_a_board_this_reader_can_see(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $ids = array_column($this->people()->assertOk()->json('people'), 'id');

        $this->assertContains((int) $this->owner->id, $ids);
        $this->assertNotContains(
            (int) $stranger->id,
            $ids,
            'A member of the workspace who is on none of this reader\'s boards was offered as an assignee.'
        );
    }

    /**
     * ⚠️ INTERSECTED WITH THE WORKSPACE FIRST, exactly as the sync feed is.
     * `visibleSpaceIds()` reads through a SELECT policy set to the UNION of
     * every membership, so a directory that trusted it would put a colleague
     * from another company into this board's assignee filter.
     *
     * ⚠️ AND THE FIXTURE HAS TO MAKE THEM VISIBLE THE OTHER WAY, or this proves
     * nothing. It used to put `elsewhere` on no board at all, so the roster
     * excluded them because they were on nothing — delete the intersection and
     * the test still passed. They now share a board with the reader in the
     * SECOND workspace, which is exactly the row `visibleSpaceIds()` returns
     * and the intersection removes: asked about this workspace they must be
     * absent, and asked about the other one they must be there. Same person,
     * two answers, differing only by the workspace named in the header.
     *
     * @return void
     */
    public function test_the_directory_does_not_reach_into_another_workspace(): void
    {
        $second = $this->secondWorkspace('Second Org', $this->owner);

        $elsewhere = $this->admin('elsewhere');

        // ⚠️ THROUGH `pgsql_provisioning`, because a membership in a workspace
        // the WRITER is acting outside of is refused by the INSERT policy on
        // `tenant_users` — which is the same reason signup cannot use the
        // request connection. See the tenancy design.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insertOrIgnore([
            'tenant_id' => $second,
            'user_id' => (int) $elsewhere->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // A board in the OTHER workspace that both of them are on. Written
        // under that workspace's context, because a create has no row to
        // follow — AGENTS.md's rule for `POST /spaces`.
        TenantContext::actIn($second);

        $far = $this->spaces->create(['name' => 'Their board'], (int) $this->owner->id);
        $this->spaces->addMember($far, (int) $elsewhere->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);

        TenantContext::actIn(self::TENANT);
        $this->access->flush();

        $here = array_column(
            $this->people([SetApiTenantContext::HEADER => (string) self::TENANT])->assertOk()->json('people'),
            'id'
        );

        $this->assertNotContains((int) $elsewhere->id, $here);

        // ⚠️ THE OTHER HALF, WITHOUT WHICH THE FIRST IS A TEST OF NOTHING.
        // They are reachable — the directory simply must not reach for them
        // from here.
        $this->access->flush();

        $there = array_column(
            $this->people([SetApiTenantContext::HEADER => (string) $second])->assertOk()->json('people'),
            'id'
        );

        $this->assertContains((int) $elsewhere->id, $there);
    }

    public function test_a_token_without_the_read_ability_may_not_read_the_directory(): void
    {
        $token = $this->owner->createToken('write-only', [DeviceTokens::WRITE])->plainTextToken;

        $this->getJson('/api/v1/people', ['Authorization' => 'Bearer ' . $token])
            ->assertForbidden();
    }

    public function test_an_unauthenticated_caller_may_not_read_the_directory(): void
    {
        $this->getJson('/api/v1/people')->assertUnauthorized();
    }


    // --------------------------------------- GET|PATCH /v1/profile, appearance

    /**
     * ⚠️ THE PROFILE GREW FOUR FIELDS AND THE OLD SHAPE IS STILL A CONTRACT.
     * `username`, `language`, `has_photo` and `since` arrived with the profile
     * PAGE — a phone that could name the account but not show a face, a handle
     * or the language its emails arrive in. Adding keys is compatible; the
     * assertion is here so that removing or renaming one is not silent.
     *
     * ⚠️ `has_photo` RATHER THAN A URL, and the reason is worth keeping: the
     * address is one fixed route, so sending it would be a constant; what a
     * client cannot know is whether asking will 404, and a face that flashes a
     * broken frame before falling back to initials is what that answers.
     */
    public function test_the_profile_carries_exactly_the_documented_keys(): void
    {
        $response = $this->getJson('/api/v1/profile', $this->headers());

        $response->assertOk();
        $this->assertExactKeys(['success', 'profile'], $response->json(), 'The profile envelope');
        $this->assertExactKeys(self::PROFILE_ROW, $response->json('profile'), 'The profile');
    }

    /**
     * ⚠️ THE SAME ROW THE WEB'S APPEARANCE TAB WRITES, which is what makes this
     * endpoint worth having: a theme chosen on a phone is the theme on the
     * laptop. The choices travel with the choice so that a build in the wild
     * can at least name an accent it does not know about.
     */
    public function test_the_appearance_carries_exactly_the_documented_keys(): void
    {
        $response = $this->getJson('/api/v1/appearance', $this->headers());

        $response->assertOk();
        $this->assertExactKeys(['success', 'appearance'], $response->json(), 'The appearance envelope');
        $this->assertExactKeys(self::APPEARANCE_ROW, $response->json('appearance'), 'The appearance');
    }

    // ------------------------------------------------------ the header

    /**
     * ⚠️ THE ECHO IS THE CONTRACT, NOT THE REQUEST HEADER. `SetApiTenantContext`
     * sets it on every successful response INCLUDING when the caller named no
     * workspace — without it, "I did not say which workspace" and "I said one
     * and it was honoured" produce identical output, and a client merging a
     * feed cannot tell which board it is holding. A phone holds one cursor per
     * membership, so this is the header it files the answer under.
     */
    public function test_every_api_response_echoes_the_workspace_it_acted_in(): void
    {
        $sync = $this->sync();
        $sync->assertOk();
        $this->assertSame((string) self::TENANT, $sync->headers->get(SetApiTenantContext::HEADER));

        $commands = $this->commands([
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $this->taskId]],
        ]);
        $commands->assertOk();
        $this->assertSame((string) self::TENANT, $commands->headers->get(SetApiTenantContext::HEADER));
    }
}
