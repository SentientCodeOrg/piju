<?php

/**
 * Task Usage Report
 *
 * @package App\Services
 */

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Space;
use Illuminate\Support\Facades\DB;

/**
 * How the instance is using Tasks, counted across EVERY space.
 *
 * ⚠️ THIS CLASS DELIBERATELY DOES NOT SCOPE ITS READS, and it is the only
 * reader-facing thing in the product that does not. Every other read resolves
 * {@see TaskAccessService} first, because a private space belongs to the people
 * named on it and to nobody else — superadmins included, since 2026-08-24. The
 * question this class answers is a different one: *is the product being used,
 * and by whom* — and an answer that skipped every space the reader cannot open
 * would be an answer about the reader rather than about the instance.
 *
 * ⚠️ SO THE PRIVACY LINE IS DRAWN AT WHAT IT RETURNS, NOT AT WHAT IT READS.
 * **Counts, dates and admin identities. Never a space name, never a task title,
 * never a comment, never a note, never an id that could be pasted into a URL to
 * open one.** That is the contract: knowing that a colleague is on eleven
 * spaces discloses nothing about the work on them, while one space name in a
 * column would hand back exactly what the access rule just took away.
 * `TaskUsageReportTest` asserts it field by field — a metric added here without
 * a matching assertion there fails the build.
 *
 * ⚠️ WITH ONE DELIBERATE EXCEPTION, ADDED 2026-08-26: {@see heaviestFiles()}
 * returns the NAME of each of the ten heaviest files. A file name is content
 * and this is a real loosening, decided on rather than slipped in — a list of
 * ten weights nobody can match to a file is a page that says the product is
 * costing you disk and refuses to say which disk. What it still does not do is
 * become a way in: no task, no board, no id, no link, so acting on the row
 * needs access to the board like it always did. Nothing else here may follow
 * it; the exception is that method and the four fields it names.
 *
 * ⚠️ SUPERADMIN-ONLY, and the gate is the route's (`superadmin` middleware on
 * `/tasks/settings/usage`), not this class's. It answers about an arbitrary
 * instance with no actor at all, which is what lets the same numbers be reached
 * from a console command later; a service that read `Auth::user()` could not.
 * Nothing here takes an `$actorId`, and nothing here may start to — a
 * per-reader question belongs in another class.
 *
 * ⚠️ SOFT-DELETED ROWS ARE EXCLUDED EVERYWHERE, including the bin. A task in
 * the bin is work somebody decided against; counting it as open work would put
 * a number on this page that no screen in the product agrees with.
 *
 * ⚠️ AND SO IS WORK ON A DELETED SPACE, which is the same rule one step out and
 * needs saying because the schema does not enforce it: deleting a space
 * soft-deletes the `task_spaces` row ALONE, leaving every task, comment and
 * note on it with a null `deleted_at`. Every count here therefore goes through
 * {@see live()} rather than a bare `DB::table()`.
 */
final class TaskUsageReport
{
    /**
     * The numeric columns the table draws, in order: row key => lang key.
     *
     * ⚠️ ONE LIST, AND THE VIEW LOOPS IT for its headings AND its cells. It
     * used to be declared a second time in `usage.blade.php`, which meant a new
     * metric had to be added in both — and the two failure modes are silent
     * either way: a column missing from the view is sortable and undrawn, one
     * missing from here draws a heading whose link the controller falls back
     * from, so clicking it appears to do nothing.
     *
     * The person and last-active columns are NOT here: they are the two the
     * view draws by hand, being a face and a date rather than a count.
     */
    public const COLUMNS = [
        'spaces_created' => 'app.usage_col_spaces_created',
        'spaces_member' => 'app.usage_col_spaces_member',
        'spaces_via_teams' => 'app.usage_col_spaces_via_teams',
        'spaces_reachable' => 'app.usage_col_spaces_reachable',
        'tasks_created' => 'app.usage_col_tasks_created',
        'tasks_assigned_open' => 'app.usage_col_tasks_assigned_open',
        'tasks_assigned_overdue' => 'app.usage_col_tasks_assigned_overdue',
        'tasks_completed' => 'app.usage_col_tasks_completed',
        'comments' => 'app.usage_col_comments',
        'notes' => 'app.usage_col_notes',
        'files' => 'app.usage_col_files',
        'files_bytes' => 'app.usage_col_files_bytes',
    ];

    /**
     * The columns above that are a number of BYTES rather than a count.
     *
     * ⚠️ THE VIEW LOOPS {@see COLUMNS} AND HAS NO OTHER WAY TO TELL. Every
     * other cell is `Formatter::number()`, which would draw a file cabinet as
     * "1.469.882" — a figure that is not wrong and that nobody can read as a
     * weight. Sorting is unaffected: the row still carries the raw bytes, so
     * the order is by size and not by the label's leading digit.
     */
    public const BYTE_COLUMNS = ['files_bytes'];

    /**
     * How many of the heaviest files {@see heaviestFiles()} names.
     *
     * ⚠️ SHORT ON PURPOSE, AND NOT NEGOTIABLE BY THE CALLER. Every row there is
     * a file name out of a board the reader may not open, so the list is as
     * long as "which handful is costing me the disk" needs and not one row
     * longer. `heaviestFiles()` takes no argument at all: a limit that could be
     * raised — by a console command, by a future query string — is the bound on
     * the disclosure sitting somewhere it can be argued with.
     */
    public const HEAVIEST = 10;

    /**
     * The default order: who is carrying the most open work right now.
     */
    public const DEFAULT_SORT = 'tasks_assigned_open';

    /**
     * Every key the table may be ordered by.
     *
     * ⚠️ A WHITELIST, because the sort arrives in the query string. Anything
     * else falls back to the default rather than raising — a bookmark to a
     * column that has since been renamed should still draw the page.
     *
     * Derived from {@see COLUMNS} rather than written out beside it, so the
     * sortable set cannot drift from the drawn one. A method and not a constant
     * because a constant expression may not call `array_keys()`.
     *
     * @return string[]
     */
    public static function sortable(): array
    {
        return array_merge(['name'], array_keys(self::COLUMNS), ['last_active_at']);
    }

    /**
     * @var int[]|null Admins with any trace in the product.
     */
    private ?array $activeAdminCache = null;

    /**
     * @param TaskAccessService $access Only to enumerate who HOLDS the module —
     *                                  never to decide what may be counted.
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * The instance's own numbers, across every space.
     *
     * @return array<string, int> Counts only.
     */
    public function totals(): array
    {
        $spaces = $this->liveSpaces();

        $byVisibility = (clone $spaces)
            ->select('visibility', DB::raw('COUNT(*) as total'))
            ->groupBy('visibility')
            ->pluck('total', 'visibility')
            ->all();

        $tasks = $this->liveTasks();
        $files = $this->fileTotals();

        return [
            'spaces' => (clone $spaces)->count(),
            'spaces_private' => (int) ($byVisibility[Space::VISIBILITY_PRIVATE] ?? 0),
            'spaces_team' => (int) ($byVisibility[Space::VISIBILITY_TEAM] ?? 0),
            'spaces_module' => (int) ($byVisibility[Space::VISIBILITY_MODULE] ?? 0),
            'spaces_archived' => (clone $spaces)->whereNotNull('archived_at')->count(),
            // ⚠️ Counted, not listed. That a personal space exists for somebody
            // is the fact; what is on it is theirs.
            'spaces_personal' => (clone $spaces)->whereNotNull('personal_user_id')->count(),
            'tasks' => (clone $tasks)->count(),
            'tasks_open' => (clone $tasks)->whereNull('completed_at')->count(),
            'tasks_completed' => (clone $tasks)->whereNotNull('completed_at')->count(),
            // ⚠️ `where`, NOT `whereDate`. The column is already a DATE, so
            // wrapping it in MySQL's DATE() buys nothing and costs the index.
            'tasks_overdue' => (clone $tasks)
                ->whereNull('completed_at')
                ->whereNotNull('due_date')
                ->where('due_date', '<', now()->toDateString())
                ->count(),
            'tasks_unassigned' => (clone $tasks)->whereNull('completed_at')->whereNull('assigned_to')->count(),
            // ⚠️ ARCHIVED BROKEN OUT, the way `spaces_archived` is above — and
            // for the same reason: `teams` counts them all, so without the
            // second figure a superadmin reads "12 teams" here and sees nine on
            // the Teams tab, which hides archived ones by default
            // (Team::scopeActive() is `whereNull('archived_at')`), with nothing
            // on either screen to explain the difference.
            'teams' => DB::table('teams')->where('tenant_id', $this->tenant())->count(),
            'teams_archived' => DB::table('teams')
                ->where('tenant_id', $this->tenant())
                ->whereNotNull('archived_at')
                ->count(),
            'comments' => $this->liveComments()->count(),
            'notes' => $this->liveNotes()->count(),
            // ⚠️ WHAT THE PRODUCT IS COSTING IN DISK, which is the one number on
            // this page that is not about behaviour. A file is the only thing
            // Tasks stores outside the database, so nothing else on the
            // instance says how much of it there is.
            //
            // ⚠️ FOUR FIGURES, ONE QUERY, and the last two are what make the
            // first two add up — see fileTotals().
            'files' => $files['files'],
            'files_bytes' => $files['files_bytes'],
            'files_unattributed' => $files['files_unattributed'],
            'files_bytes_unattributed' => $files['files_bytes_unattributed'],
            'people_with_the_module' => count($this->access->appViewerIds()),
            'people_active' => count($this->activeAdminIds()),
        ];
    }

    /**
     * The heaviest files in the product, named.
     *
     * ⚠️ THE ONE PLACE THIS CLASS RETURNS CONTENT, and the class docblock says
     * why. The name is here because the whole use of the list is to go and
     * deal with the file; the task it is on, the board it is on, its id and any
     * link are NOT, so the row tells a superadmin what is heavy without telling
     * them anything about the work it belongs to, and without opening a door
     * the access rule closed.
     *
     * ⚠️ AND IT IS NOT SORTABLE, PAGED OR FILTERABLE. Each of those turns ten
     * names into a way to enumerate a private board's cabinet one page at a
     * time — the disclosure is bounded by being a fixed, tiny top of the list,
     * so the bound has to stay in the query rather than in the caller.
     *
     * ⚠️ AND IT TAKES NO ARGUMENT. {@see HEAVIEST} is the bound on the
     * disclosure, so it is a constant rather than a default a caller can raise.
     *
     * ⚠️ `uploader` IS null, NOT A WORDED ABSENCE. Every other field this class
     * returns is data for the view to word — `last_active_at` is a raw
     * timestamp the Blade hands to `Formatter::date()` — and a `__()` here
     * would bake the request's locale into a class whose whole argument for
     * taking no actor is that a console command can reach the same numbers.
     *
     * @return array<int, array{name: string, size_bytes: int, uploader: string|null, uploaded_at: string|null}>
     */
    public function heaviestFiles(): array
    {
        // ⚠️ NO JOIN TO THE HOST'S PEOPLE. This left-joined `admins` only to
        // read a name — the ordering and the bound are entirely about the
        // attachment — so the uploader is resolved afterwards, from at most
        // HEAVIEST ids, in one round trip. The join being LEFT mattered because
        // `uploaded_by` is nullable and an admin row can be deleted outright;
        // that same tolerance is now the `?? null` below, which is what keeps a
        // file in a list whose whole subject is files.
        $rows = $this->liveAttachments()
            ->orderByDesc('attachments.size_bytes')
            // ⚠️ A STABLE TIE-BREAK. Two files of the same size would otherwise
            // swap places between loads, on a page whose only job is to be
            // read twice — once to see the problem and once to check it went.
            ->orderByDesc('attachments.id')
            ->limit(self::HEAVIEST)
            ->get([
                'attachments.original_name',
                'attachments.size_bytes',
                'attachments.created_at',
                'attachments.uploaded_by',
            ]);

        $named = app(HostDirectory::class)->users(array_values(array_unique(array_filter(
            array_map(static fn ($row): ?int => $row->uploaded_by === null ? null : (int) $row->uploaded_by, $rows->all()),
            static fn (?int $id): bool => $id !== null
        ))));

        return $rows->map(fn ($row): array => [
            'name' => (string) $row->original_name,
            'size_bytes' => (int) $row->size_bytes,
            // ⚠️ STILL null AND NOT A WORDED ABSENCE, as the docblock argues:
            // personLabel() returns null for somebody with neither name, and an
            // unresolvable id reaches it as two nulls.
            'uploader' => SpaceFileLister::personLabel(
                $named[(int) $row->uploaded_by]['name'] ?? null,
                $named[(int) $row->uploaded_by]['username'] ?? null
            ),
            'uploaded_at' => $row->created_at === null ? null : (string) $row->created_at,
        ])->all();
    }

    /**
     * One row per person the product concerns, ordered as asked.
     *
     * Who is listed: everybody holding the module today, PLUS anybody with a
     * trace in it — a membership, a task, a comment. The second half is what
     * makes the page honest about somebody whose grant was taken away last week
     * and who still owns four spaces; the first is what makes it honest about
     * somebody who was given the module in March and has never opened it.
     *
     * @param string $sort One of {@see sortable()}.
     * @param string $direction 'asc' or 'desc'.
     * @return array<int, array<string, mixed>> User identity, counts, dates.
     */
    public function rows(string $sort = self::DEFAULT_SORT, string $direction = 'desc'): array
    {
        $spacesCreated = $this->countBy('spaces', 'created_by');
        $directRoles = $this->directMembershipsByAdmin();
        $viaTeams = $this->teamMembershipsByAdmin();
        $tasksCreated = $this->countBy('tasks', 'created_by');
        $assignedOpen = $this->assignedOpenByAdmin();
        $assignedOverdue = $this->assignedOverdueByAdmin();
        $completed = $this->countBy('tasks', 'completed_by', fn ($query) => $query->whereNotNull('completed_at'));
        $comments = $this->countBy('comments', 'user_id');
        $notes = $this->countBy('notes', 'created_by');
        $files = $this->countBy('attachments', 'uploaded_by');
        $fileBytes = $this->sumBy('attachments', 'uploaded_by', 'size_bytes');
        $lastActive = $this->lastActivityByAdmin();

        // ⚠️ FLIPPED ONCE, not scanned per row. `appViewerIds()` is
        // memoised in the access service, so re-asking is cheap — but an
        // `in_array()` inside the loop is a linear scan per admin, and the
        // hoist also makes it plain that the card above and the badge below
        // read the same set.
        $viewers = array_flip($this->access->appViewerIds());

        $rows = [];

        foreach ($this->people() as $admin) {
            $id = (int) $admin->id;
            $direct = $directRoles[$id] ?? [];
            $team = $viaTeams[$id] ?? [];

            $rows[] = [
                'user_id' => $id,
                // ⚠️ THE SAME COMPOSITION THE FILE CABINET USES. This was
                // `full_name ?: $admin->username`, which takes a single space
                // for a name where every other reader of these two columns
                // trims first.
                'name' => (string) (SpaceFileLister::personLabel($admin->full_name, $admin->username) ?? ''),
                'username' => (string) $admin->username,
                'avatar_path' => $admin->avatar_path ?? null,
                'is_active' => (bool) $admin->is_active,
                'is_superadmin' => (bool) $admin->is_superadmin,
                'has_the_module' => isset($viewers[$id]),
                'spaces_created' => $spacesCreated[$id] ?? 0,
                'spaces_member' => count($direct),
                'spaces_owner' => count(array_filter($direct, fn (string $role): bool => $role === 'owner')),
                'spaces_via_teams' => count($team),
                // The union, because the two overlap: somebody named directly
                // on a space their team also holds is on ONE space, and a page
                // that adds the columns up would say two.
                'spaces_reachable' => count(array_unique(array_merge(array_keys($direct), $team))),
                'tasks_created' => $tasksCreated[$id] ?? 0,
                'tasks_assigned_open' => $assignedOpen[$id] ?? 0,
                'tasks_assigned_overdue' => $assignedOverdue[$id] ?? 0,
                'tasks_completed' => $completed[$id] ?? 0,
                'comments' => $comments[$id] ?? 0,
                'notes' => $notes[$id] ?? 0,
                'files' => $files[$id] ?? 0,
                // Bytes, not a label. The view words it — see BYTE_COLUMNS —
                // and sorted() has to compare it as a number.
                'files_bytes' => $fileBytes[$id] ?? 0,
                'last_active_at' => $lastActive[$id] ?? null,
            ];
        }

        return $this->sorted($rows, $sort, $direction);
    }

    /**
     * Order the rows in PHP rather than in SQL.
     *
     * The row is assembled from ten aggregates, so there is no single query to
     * order — and the population is the staff list, which is hundreds at the
     * very most.
     *
     * ⚠️ NULLS LAST on every descending sort, `last_active_at` included:
     * "never" is not the top of "most recently active".
     *
     * @param array<int, array<string, mixed>> $rows
     * @param string $sort
     * @param string $direction
     * @return array<int, array<string, mixed>>
     */
    private function sorted(array $rows, string $sort, string $direction): array
    {
        $key = in_array($sort, self::sortable(), true) ? $sort : self::DEFAULT_SORT;
        $descending = strtolower($direction) !== 'asc';

        usort($rows, function (array $a, array $b) use ($key, $descending): int {
            $left = $a[$key];
            $right = $b[$key];

            if ($left === null || $right === null) {
                if ($left === $right) {
                    return strcasecmp((string) $a['name'], (string) $b['name']);
                }

                return $left === null ? 1 : -1;
            }

            $comparison = is_string($left)
                ? strcasecmp($left, (string) $right)
                : $left <=> $right;

            if ($comparison === 0) {
                return strcasecmp((string) $a['name'], (string) $b['name']);
            }

            return $descending ? -$comparison : $comparison;
        });

        return $rows;
    }

    /**
     * The admins the page has a row for.
     *
     * @return array<int, object>
     */
    private function people(): array
    {
        $ids = array_unique(array_merge($this->access->appViewerIds(), $this->activeAdminIds()));

        if ($ids === []) {
            return [];
        }

        $columns = ['id', 'username', 'full_name', 'is_active', 'is_superadmin'];

        // ⚠️ THE PHOTO COLUMN IS OPTIONAL on this schema — asking for one that
        // is not there is a SQL error rather than a missing face. Every other
        // people-listing screen in the product guards it the same way.
        if (\App\Services\Admin\AvatarService::columnExists()) {
            $columns[] = 'avatar_path';
        }

        // ⚠️ THE LAST RAW `admins` READ IN THE PRODUCT, AND IT IS DELIBERATE.
        // HostDirectory hands out a built avatar URL; this row is passed to
        // usage-body.blade.php and on into person-disc.blade.php, which takes
        // the raw `avatar_path` and calls urlFor() itself — a partial shared
        // with list-row and list-subtree. Moving this one means changing that
        // partial's contract from a path to a URL in three views at once, which
        // is a Blade concern rather than an identity one, so it travels with
        // them. It also wants `is_active` and `is_superadmin`, which the
        // contract deliberately does not carry.
        //
        // No ORDER BY: rows() hands every row to sorted(), which usorts them
        // by the column asked for and keeps nothing of the order they arrived
        // in. Sorting here would be the database doing work thrown away one
        // call later, and a second ordering for the next reader to reconcile.
        return DB::table('users')
            ->whereIn('id', $ids)
            ->get($columns)
            ->all();
    }

    /**
     * Admins with any trace in the product, grant or no grant.
     *
     * ⚠️ EVERY SOURCE IS SCOPED TO LIVE SPACES, and the id set is then narrowed
     * to admins who still exist. `people()` filters the same ids through
     * `admins` anyway, so an unnarrowed count here made the "Have used it" card
     * disagree with the number of rows under it — seven people over a table of
     * six, with no way for the reader to tell whether the seventh was hidden or
     * had been deleted.
     *
     * ⚠️ MEMOISED PER INSTANCE. It is five DISTINCT scans over the product's
     * largest tables and it is asked twice per page — once by {@see totals()}
     * and once by {@see people()} — which also let the two disagree if a write
     * landed between them. The service is resolved fresh per request, so this
     * cannot go stale within one; a test that mutates rows and re-reads through
     * the same instance must build a new one.
     *
     * @return int[]
     */
    private function activeAdminIds(): array
    {
        if ($this->activeAdminCache !== null) {
            return $this->activeAdminCache;
        }

        $ids = array_merge(
            // ⚠️ JOINED, like directMembershipsByAdmin(). A membership row
            // outlives the space it names, so without this somebody whose only
            // trace is a seat on a deleted space gets a row of ten zeroes.
            // ⚠️ AND SCOPED TO THIS WORKSPACE, like every sibling below it
            // — this one was not. Reads span every workspace the reader
            // belongs to, so a person with a seat in one of the OTHER ones got
            // a row on this workspace's page: ten zeros and a chip saying
            // they "no longer hold the module", which was true of this
            // workspace and meaningless about them.
            DB::table('space_members as m')
                ->join('spaces as s', 's.id', '=', 'm.space_id')
                ->where('s.tenant_id', $this->tenant())
                ->whereNull('s.deleted_at')
                ->distinct()->pluck('m.user_id')->all(),
            $this->liveSpaces()->whereNotNull('created_by')->distinct()->pluck('created_by')->all(),
            $this->liveTasks()->whereNotNull('created_by')->distinct()->pluck('created_by')->all(),
            $this->liveTasks()->whereNotNull('assigned_to')->distinct()->pluck('assigned_to')->all(),
            $this->liveComments()->distinct()->pluck('user_id')->all(),
            // ⚠️ A FILE IS A TRACE LIKE A COMMENT IS. Without this, somebody
            // whose only mark on the product is the receipt they attached has
            // no row — and the instance's file total is then bigger than the
            // per-person column under it adds up to, with nothing on the page
            // to explain where the difference went.
            $this->liveAttachments()->whereNotNull('uploaded_by')->distinct()->pluck('uploaded_by')->all()
        );

        $ids = array_values(array_unique(array_map('intval', array_filter($ids, fn ($id): bool => $id !== null))));

        if ($ids === []) {
            return $this->activeAdminCache = [];
        }

        // Only people who are still here. An admin row can be deleted outright,
        // and a count that included them would name nobody.
        //
        // ⚠️ THE DIRECTORY OMITS AN ID IT CANNOT RESOLVE, which is exactly this
        // question — so the keys of its answer ARE the people who still exist.
        return $this->activeAdminCache = array_keys(
            app(HostDirectory::class)->users($ids)
        );
    }

    /**
     * Spaces that still exist.
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function liveSpaces()
    {
        return DB::table('spaces')
            ->where('tenant_id', $this->tenant())
            ->whereNull('deleted_at');
    }

    /**
     * The workspace this report is about.
     *
     * ⚠️ THIS CLASS SAYS "THE INSTANCE'S OWN NUMBERS" AND MEANT IT, and row-
     * level security does not deliver it. The SELECT policy is
     * `tenant_id = ANY (app.tenant_ids)` — every workspace the reader belongs
     * to — so a superadmin who is a member of two saw their spaces, tasks,
     * teams, comments, notes and files SUMMED, with nothing on the page saying
     * so. A usage figure is a billing-shaped figure; a wrong one is not a
     * cosmetic error.
     *
     * Only liveSpaces() and liveTasks() need it: liveComments(), liveNotes() and
     * liveAttachments() are all built by narrowing one of those two, so the
     * scope travels with them.
     *
     * @return int
     */
    private function tenant(): int
    {
        return \App\Support\Tenancy\TenantContext::current()['active'];
    }

    /**
     * Tasks that still exist AND still have somewhere to be drawn.
     *
     * ⚠️ A SPACE'S DELETE DOES NOT TOUCH ITS TASKS. `TaskSpaceService::delete()`
     * soft-deletes the `task_spaces` row and nothing else, so without the
     * clause below a space deleted with forty open tasks on it takes one off
     * the space count and leaves all forty in the work counts — a page claiming
     * more open work than every screen in the product put together can draw.
     *
     * ⚠️ AND IT IS "ANY LIVE SPACE", not "its home space". A task can be on
     * several since multi-homing, and one whose home was deleted while it was
     * still linked elsewhere is drawn and workable — the same union
     * `Task::visibleTo()` resolves.
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function liveTasks()
    {
        return DB::table('tasks')
            ->where('tasks.tenant_id', $this->tenant())
            ->whereNull('tasks.deleted_at')
            ->where(function ($any) {
                $any->whereExists(function ($home) {
                    $home->select(DB::raw(1))
                        ->from('spaces')
                        ->whereColumn('spaces.id', 'tasks.space_id')
                        ->whereNull('spaces.deleted_at');
                })->orWhereExists(function ($linked) {
                    $linked->select(DB::raw(1))
                        ->from('space_links')
                        ->join('spaces as ls', 'ls.id', '=', 'space_links.space_id')
                        ->whereColumn('space_links.task_id', 'tasks.id')
                        ->whereNull('ls.deleted_at');
                });
            });
    }

    /**
     * Comments that still exist, on tasks that do.
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function liveComments()
    {
        return DB::table('comments')
            ->whereNull('comments.deleted_at')
            // ⚠️ NOT COUNTED: a per-person tally would tell an admin who keeps notes.
            ->whereNull('comments.private_user_id')
            ->whereIn('comments.task_id', $this->liveTasks()->select('tasks.id'));
    }

    /**
     * Notes that still exist, on spaces that do.
     *
     * A note hangs off a space rather than a task, so its liveness is the
     * space's and there is no subtree to follow.
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function liveNotes()
    {
        return DB::table('notes')
            ->whereNull('notes.deleted_at')
            ->whereIn('notes.space_id', $this->liveSpaces()->select('id'));
    }

    /**
     * Files that still hang off work that still counts.
     *
     * ⚠️ A FILE'S LIVENESS IS ITS TASK'S, and it has none of its own:
     * `task_attachments` has no `deleted_at`, so a binned task's files are
     * excluded here by the task scope alone. That matches the bin, where the
     * files come back with the task.
     *
     * ⚠️ AND THE BYTES ARE THE DATABASE'S OPINION, not the disk's. Nothing
     * reconciles `size_bytes` against what is actually under storage/, so this
     * is what was uploaded rather than what is currently stored — an orphaned
     * file left behind by a hard delete is not in this figure.
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function liveAttachments()
    {
        // A file is a live task's or a live note's (`attachments_one_owner`).
        return DB::table('attachments')
            ->where(fn ($owner) => $owner
                ->whereIn('attachments.task_id', $this->liveTasks()->select('tasks.id'))
                ->orWhereIn('attachments.note_id', $this->liveNotes()->select('notes.id')));
    }

    /**
     * The instance's four file figures, in ONE scan.
     *
     * ⚠️ THE LAST TWO EXIST SO THE FIRST TWO ADD UP. `fk_task_attachments_
     * uploader` is `ON DELETE SET NULL`, so deleting an admin leaves their
     * files with a null `uploaded_by` — and the per-person columns are built by
     * {@see countBy()}/{@see sumBy()}, which group by that column and therefore
     * skip those rows entirely. The card read 12 files / 2.2 MB over a table
     * whose Files column summed to 11 / 1.6 MB, with nothing on the page to say
     * where the difference went. It goes here: work nobody is left to attribute
     * it to, still on the disk, drawn as its own card.
     *
     * ⚠️ ONE QUERY, NOT FOUR. This was two builders — `count()` then
     * `sum('size_bytes')` — over a table reached through a correlated subquery
     * whose own builder carries two `whereExists`. The conditional sums cost
     * nothing on top of the scan that was already happening twice.
     *
     * @return array{files: int, files_bytes: int, files_unattributed: int, files_bytes_unattributed: int}
     */
    private function fileTotals(): array
    {
        $row = $this->liveAttachments()
            ->selectRaw('COUNT(*) as files')
            ->selectRaw('COALESCE(SUM(size_bytes), 0) as bytes')
            ->selectRaw('COALESCE(SUM(CASE WHEN uploaded_by IS NULL THEN 1 ELSE 0 END), 0) as loose_files')
            ->selectRaw('COALESCE(SUM(CASE WHEN uploaded_by IS NULL THEN size_bytes ELSE 0 END), 0) as loose_bytes')
            ->first();

        return [
            'files' => (int) ($row->files ?? 0),
            'files_bytes' => (int) ($row->bytes ?? 0),
            'files_unattributed' => (int) ($row->loose_files ?? 0),
            'files_bytes_unattributed' => (int) ($row->loose_bytes ?? 0),
        ];
    }

    /**
     * `admin id => count`, for one column of one table.
     *
     * ⚠️ IT COUNTS OFF THE `live*()` BUILDERS, never a bare `DB::table()`. That
     * is what keeps a per-admin column from disagreeing with the instance
     * total above it about work on a deleted space.
     *
     * @param string $table
     * @param string $column
     * @param (callable(\Illuminate\Database\Query\Builder): mixed)|null $narrow
     * @return array<int, int>
     */
    private function countBy(string $table, string $column, ?callable $narrow = null): array
    {
        $query = $this->live($table)->whereNotNull($column);

        if ($narrow !== null) {
            $narrow($query);
        }

        return $query
            ->select($column, DB::raw('COUNT(*) as total'))
            ->groupBy($column)
            ->pluck('total', $column)
            ->mapWithKeys(fn ($total, $id): array => [(int) $id => (int) $total])
            ->all();
    }

    /**
     * `admin id => sum`, for one numeric column of one table.
     *
     * ⚠️ COUNTED OFF THE `live*()` BUILDERS like {@see countBy()}, for the same
     * reason: a per-person weight that included files on a deleted board would
     * add up to more than the instance total above it.
     *
     * ⚠️ THE SUMMED COLUMN IS ALLOWLISTED, NOT INTERPOLATED. It reaches a
     * `DB::raw()`, and this class already takes a column name from the query
     * string for the sort — whitelisted against {@see COLUMNS}, which now holds
     * `files_bytes`. One refactor that routed a reader's column into an
     * aggregate helper is all it would take, so the guard sits here rather than
     * in a comment asking callers to be careful.
     *
     * @param string $table
     * @param string $column The column to group by.
     * @param string $of The column to add up. Must be one of the names below.
     * @return array<int, int>
     */
    private function sumBy(string $table, string $column, string $of): array
    {
        $summed = match ($of) {
            'size_bytes' => 'size_bytes',
            default => throw new \InvalidArgumentException('Not a summable column: ' . $of),
        };

        return $this->live($table)
            ->whereNotNull($column)
            ->select($column, DB::raw('SUM(' . $summed . ') as total'))
            ->groupBy($column)
            ->pluck('total', $column)
            ->mapWithKeys(fn ($total, $id): array => [(int) $id => (int) $total])
            ->all();
    }

    /**
     * `admin id => [space id => role]`, direct memberships only.
     *
     * ⚠️ THE SPACE IDS ARE COUNTED AND THROWN AWAY. They are here to make the
     * union with the team grants exact, never to leave this class — an id is
     * the one thing on this page that could be pasted into a URL.
     *
     * ⚠️ AND SCOPED TO THIS WORKSPACE, exactly as
     * {@see activeAdminIds()} is — this one was not. Nothing narrows a read
     * here: the report runs over `piju_reporting`, which is BYPASSRLS, so a
     * clause this query does not write itself is a clause nobody writes. An
     * unscoped join therefore answered "which boards is this person on" with
     * every board in the product, and somebody in two workspaces was drawn
     * on THIS workspace's page holding boards it has never had — a seat
     * count is a billing-shaped figure, and Beta reporting a seat for a board
     * in Alpha is the same error the row-of-zeros leak was, with the sign
     * flipped.
     *
     * @return array<int, array<int, string>>
     */
    private function directMembershipsByAdmin(): array
    {
        $rows = DB::table('space_members as m')
            ->join('spaces as s', 's.id', '=', 'm.space_id')
            ->where('s.tenant_id', $this->tenant())
            ->whereNull('s.deleted_at')
            ->get(['m.user_id', 'm.space_id', 'm.role']);

        $byAdmin = [];

        foreach ($rows as $row) {
            $byAdmin[(int) $row->user_id][(int) $row->space_id] = (string) $row->role;
        }

        return $byAdmin;
    }

    /**
     * `admin id => [space id, …]`, reached through a team grant.
     *
     * ⚠️ SCOPED ON THE SPACE, like {@see directMembershipsByAdmin()} above and
     * for the same reason. The space is the end of the chain, so narrowing it
     * narrows the grant and the roster behind it in one clause.
     *
     * @return array<int, array<int, int>>
     */
    private function teamMembershipsByAdmin(): array
    {
        $rows = DB::table('space_teams as tst')
            ->join('team_members as tm', 'tm.team_id', '=', 'tst.team_id')
            ->join('spaces as s', 's.id', '=', 'tst.space_id')
            ->where('s.tenant_id', $this->tenant())
            ->whereNull('s.deleted_at')
            ->get(['tm.user_id', 'tst.space_id']);

        $byAdmin = [];

        foreach ($rows as $row) {
            // `tm.user_id` — team_members is the HOST's table and keeps its name.
            $byAdmin[(int) $row->user_id][] = (int) $row->space_id;
        }

        return array_map(fn (array $ids): array => array_values(array_unique($ids)), $byAdmin);
    }

    /**
     * `admin id => open tasks assigned to them`.
     *
     * @return array<int, int>
     */
    private function assignedOpenByAdmin(): array
    {
        return $this->countBy('tasks', 'assigned_to', fn ($query) => $query->whereNull('completed_at'));
    }

    /**
     * `admin id => open tasks assigned to them whose due date has passed`.
     *
     * @return array<int, int>
     */
    private function assignedOverdueByAdmin(): array
    {
        // ⚠️ `where`, NOT `whereDate` — see the note on the instance total.
        return $this->countBy('tasks', 'assigned_to', fn ($query) => $query
            ->whereNull('completed_at')
            ->whereNotNull('due_date')
            ->where('due_date', '<', now()->toDateString()));
    }

    /**
     * `admin id => the last time they did anything in the product`.
     *
     * Read from the timeline, which is the product's own record of who acted
     * when — every write in it records an event, so a date here is a fact
     * rather than an inference from a row's `updated_at`.
     *
     * @return array<int, string>
     */
    private function lastActivityByAdmin(): array
    {
        return DB::table('activity')
            ->whereNotNull('user_id')
            // ⚠️ ON A TASK THAT STILL COUNTS, like every other figure on the
            // row. This was the one read in the class that went straight to
            // `DB::table()` instead of through live(), and the row it produced
            // contradicted the ten beside it: somebody whose whole history is
            // on a deleted board was drawn as ten zeroes with a date from last
            // Friday against them — "has done nothing, was active on Friday".
            // The events themselves are not deleted with the board, and should
            // not be; they are simply not evidence of use that still exists.
            ->whereIn('task_id', $this->live('tasks')->select('tasks.id'))
            ->select('user_id', DB::raw('MAX(created_at) as last_at'))
            ->groupBy('user_id')
            ->pluck('last_at', 'user_id')
            ->mapWithKeys(fn ($at, $id): array => [(int) $id => (string) $at])
            ->all();
    }

    /**
     * The builder that counts one table's rows that still count.
     *
     * ⚠️ ONE ROUTER, so "which rows are live" is answered in a single place
     * for the totals and the per-admin columns alike. A table with no liveness
     * of its own falls through to a plain builder.
     *
     * @param string $table
     * @return \Illuminate\Database\Query\Builder
     */
    private function live(string $table)
    {
        return match ($table) {
            'tasks' => $this->liveTasks(),
            'spaces' => $this->liveSpaces(),
            'comments' => $this->liveComments(),
            'notes' => $this->liveNotes(),
            'attachments' => $this->liveAttachments(),
            default => DB::table($table),
        };
    }
}
