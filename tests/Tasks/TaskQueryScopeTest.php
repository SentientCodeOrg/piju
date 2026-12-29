<?php

namespace SentientOS\Tests\Tasks;

use PHPUnit\Framework\TestCase;

/**
 * Nothing in the Tasks module may query its tables without the access scope.
 *
 * `TaskAccessMatrixTest` proves the rule is right. This proves nobody walked
 * around it: a bare `Task::where(...)` or `DB::table('tasks')` in a service or
 * a controller reads every private space, and it looks exactly like correct
 * code at review time. The regression is silent, so the guard is static.
 *
 * ⚠️ Today the module has one service and no controllers, so scanning the real
 * files alone would pass whatever the detector did — including nothing. The
 * tests below therefore also feed the detector known-bad and known-good source,
 * so it is the DETECTOR that is under test and not just the current file list.
 * Keep those cases when the module grows.
 *
 * Plain PHPUnit: no container, no database.
 */
final class TaskQueryScopeTest extends TestCase
{
    /**
     * Directories whose contents must always scope their reads.
     */
    private const GUARDED_DIRECTORIES = [
        'app/Services/Tasks',
        'app/Http/Controllers/Tasks',
    ];

    /**
     * Files allowed to reach the tables directly, with the reason.
     *
     * `TaskAccessService` IS the scope — it resolves which spaces an admin may
     * read, so it necessarily queries membership without one.
     */
    private const ALLOWED = [
        'TaskAccessService.php' => 'defines the rule the others apply',
        // Walks parent/child pointers by id, inside one space, for a task whose
        // space the CALLER has already asserted. It has no reader to scope
        // against — a delete and a cross-space move both run over the whole
        // subtree regardless of who can see which part of it — and scoping the
        // walk would leave descendants behind whenever an actor's view of the
        // tree was narrower than the tree.
        'TaskTree.php' => 'walks a subtree the caller has already been granted',
        // Runs from the scheduler with no actor at all, so there is no reader
        // to scope against: it selects by `deleted_at` across every space by
        // definition, and a purge that skipped the spaces some admin cannot see
        // would leave exactly those files on disk for ever — the fault it
        // exists to end. Waiving its reads one by one was the alternative and
        // is worse: it would imply the unmarked ones are scoped, when none of
        // them are or can be.
        //
        // ⚠️ The cost of this entry is that a reader-facing method added to
        // that class would not be caught here. Nothing in it may take an
        // `$actorId`; if something ever needs to, it belongs in another class.
        'TaskPurgeService.php' => 'a scheduled sweep with no reader to scope against',
        // Counts the instance rather than answering a reader, so there is
        // nobody to scope against: the whole question is "is this product being
        // used, and by whom", and an answer that skipped the spaces the reader
        // cannot open would be an answer about the reader. It is reachable
        // only behind `superadmin` on /tasks/system/usage.
        //
        // ⚠️ The privacy line for that file is drawn at what it RETURNS —
        // counts, dates and admin identities, never a space name, a task title
        // or an id. `TaskUsageReportTest` asserts that field by field, which is
        // what this waiver leans on; the same entry in this list would be
        // indefensible for a class that handed back a name.
        'TaskUsageReport.php' => 'counts every space for the superadmin usage page, and returns no content',
        // Reads the READER'S OWN rows and nothing else — `user_id` is the
        // actor asking — so there is no other reader's view to scope against.
        // What it selects is the event's own `id` and its `payload`; it never
        // asks for `task_id`, so no task, board or title is reachable through
        // it even by inference, and what it returns is a handful of admin ids
        // that the caller then intersects with the people the space in
        // question already offers. Somebody learning which colleagues they
        // themselves put on tasks last week is not a disclosure.
        //
        // ⚠️ The privacy line for that file is drawn at the COLUMNS it asks
        // for, the way TaskUsageReport's is drawn at what it returns. Adding
        // `task_id` to that select, or a query not keyed to the actor, makes
        // this entry indefensible.
        'RecentPeople.php' => 'reads only the asking admin\'s own timeline rows, and never their task ids',
    ];

    /**
     * A comment carrying this marker waives the statement that follows it.
     *
     * For writes keyed by an id whose space the caller already asserted — those
     * cannot carry `visibleTo()` and are not leaks. The marker keeps them
     * greppable, and the reason next to it is what a reviewer argues with.
     */
    private const WAIVER = 'access-checked:';

    /**
     * Models whose reads must carry `visibleTo()`.
     */
    private const GUARDED_MODELS = ['Task', 'Space', 'Comment', 'Attachment', 'Activity'];

    /**
     * Methods that START a read. A write cannot leak what the writer already
     * had to name, and `::class` and `::CONSTANT` are not queries at all — so
     * the guard names the reads rather than excluding everything else, which is
     * what made an earlier version flag `Activity::TYPE_CREATED`.
     */
    private const READ_METHODS = [
        'where', 'whereIn', 'whereNull', 'whereNotNull', 'whereHas', 'has',
        'find', 'findOrFail', 'findMany', 'first', 'firstWhere', 'firstOrFail',
        'all', 'query', 'get', 'count', 'exists', 'pluck', 'select',
        'latest', 'oldest', 'orderBy', 'withTrashed', 'onlyTrashed',
        'paginate', 'simplePaginate', 'chunk', 'cursor', 'each',
        'sum', 'max', 'min', 'avg', 'with',
    ];

    /**
     * Tables that must not be reached through the query builder.
     *
     * `task_followers` is deliberately absent: it holds nothing but a pair of
     * ids, so reading it discloses no space content. Every table that carries
     * text somebody wrote is here.
     *
     * ⚠️ `task_space_links` IS HERE THOUGH IT CARRIES NO TEXT, which is the one
     * exception to that rule and the reason it needs saying. A membership row
     * is a pair of ids like a follower row — but the ids are a TASK and a
     * PRIVATE BOARD, so an unscoped read of this table is a list of which
     * confidential boards a piece of work is on. That is the fact the whole
     * feature is careful about.
     */
    private const GUARDED_TABLES = [
        'tasks', 'spaces', 'comments', 'attachments',
        'activity', 'sections', 'labels', 'space_links',
    ];

    public function test_no_module_file_queries_a_task_table_without_the_scope(): void
    {
        $offences = [];

        foreach (self::GUARDED_DIRECTORIES as $relative) {
            $directory = $this->repositoryRoot() . '/' . $relative;

            if (!is_dir($directory)) {
                continue;
            }

            foreach (glob($directory . '/*.php') ?: [] as $file) {
                if (isset(self::ALLOWED[basename($file)])) {
                    continue;
                }

                foreach ($this->unscopedReads((string) file_get_contents($file)) as $line) {
                    $offences[] = basename($file) . ': ' . $line;
                }
            }
        }

        $this->assertSame(
            [],
            $offences,
            "These read a task table without visibleTo(). Route them through "
            . "TaskAccessService, or add the file to ALLOWED with a reason:\n"
            . implode("\n", $offences)
        );
    }

    public function test_the_detector_catches_a_bare_model_query(): void
    {
        $this->assertSame(
            ['$open = Task::where(\'completed_at\', null)->get();'],
            $this->unscopedReads($this->php('$open = Task::where(\'completed_at\', null)->get();'))
        );
    }

    public function test_the_detector_catches_a_bare_query_builder_read(): void
    {
        // ⚠️ `comments`, NOT `task_comments`. The tables lost the `task_`
        // prefix in the extraction and GUARDED_TABLES above lists them by their
        // names here — so this case named a table the detector is not watching,
        // and the detector correctly found nothing. A test of a detector that
        // hands it something it does not guard proves neither half.
        $this->assertSame(
            ['DB::table(\'comments\')->where(\'task_id\', $id)->get();'],
            $this->unscopedReads($this->php('DB::table(\'comments\')->where(\'task_id\', $id)->get();'))
        );
    }

    public function test_the_detector_accepts_a_scoped_read(): void
    {
        $this->assertSame([], $this->unscopedReads($this->php('$open = Task::visibleTo($adminId)->open()->get();')));
        $this->assertSame([], $this->unscopedReads($this->php('$rows = Comment::visibleTo($id)->latest()->get();')));
    }

    public function test_the_detector_ignores_comments_and_relationship_calls(): void
    {
        $this->assertSame([], $this->unscopedReads($this->php('// Task::where() would be wrong here')));
        $this->assertSame([], $this->unscopedReads($this->php('$rows = $space->tasks()->get();')));
        $this->assertSame([], $this->unscopedReads($this->php('return $this->belongsTo(Task::class, \'task_id\');')));
    }

    public function test_the_detector_ignores_constants_and_writes(): void
    {
        // Neither is a query. An earlier version excluded everything except
        // ::class and ::visibleTo, and so flagged both of these.
        $this->assertSame([], $this->unscopedReads($this->php('$type = Activity::TYPE_CREATED;')));
        $this->assertSame([], $this->unscopedReads($this->php('if ($v === Space::VISIBILITY_MODULE) { return; }')));
        $this->assertSame([], $this->unscopedReads($this->php('$row = Comment::create($values);')));
    }

    public function test_a_waiver_comment_excuses_the_statement_that_follows_it(): void
    {
        $source = "<?php\n\n// access-checked: keyed by an id whose space was asserted.\nDB::table('tasks')->where('parent_task_id', \$id)->update(\$values);\n";

        $this->assertSame([], $this->unscopedReads($source));
    }

    public function test_a_waiver_does_not_carry_past_the_statement_it_excuses(): void
    {
        // The second read is a fresh statement and must be flagged on its own.
        $source = "<?php\n\n// access-checked: fine.\nDB::table('tasks')->where('id', \$id)->update(\$v);\nDB::table('comments')->get();\n";

        $this->assertSame(["DB::table('comments')->get();"], $this->unscopedReads($source));
    }

    /**
     * One line of PHP as the detector would meet it in a file — on its own
     * line, not sharing one with the opening tag.
     *
     * @param string $line
     * @return string
     */
    private function php(string $line): string
    {
        return "<?php\n\n" . $line . "\n";
    }

    /**
     * Lines that start a read on a guarded model or table without `visibleTo`.
     *
     * Line-based on purpose: it is the shape a reviewer scans for, it produces
     * an offence they can go and look at, and a multi-line builder chain still
     * has its entry point on one line.
     *
     * @param string $source
     * @return string[] The offending lines, trimmed.
     */
    private function unscopedReads(string $source): array
    {
        $models = implode('|', self::GUARDED_MODELS);
        $tables = implode('|', self::GUARDED_TABLES);
        $reads = implode('|', self::READ_METHODS);

        $modelRead = '~\b(?:' . $models . ')::(?:' . $reads . ')\s*\(~';
        $tableRead = '~DB::table\(\s*[\'"](?:' . $tables . ')[\'"]~';

        $offences = [];
        $waived = false;

        foreach (preg_split('~\R~', $source) ?: [] as $line) {
            $trimmed = trim($line);

            // Comment lines are prose about the rule, not uses of it — but a
            // comment block carrying `access-checked:` waives the statement
            // that follows it. A write keyed by an id whose space was already
            // asserted is legitimate and unscopeable, and it needs an exception
            // that a reviewer can grep for and argue with, not a silent hole.
            if ($trimmed === '' || str_starts_with($trimmed, '//') || str_starts_with($trimmed, '*') || str_starts_with($trimmed, '/*')) {
                $waived = $waived || str_contains($trimmed, self::WAIVER);
                continue;
            }

            if (str_contains($trimmed, 'visibleTo') || $waived) {
                $waived = false;
                continue;
            }

            if (preg_match($modelRead, $trimmed) === 1 || preg_match($tableRead, $trimmed) === 1) {
                $offences[] = $trimmed;
            }

            $waived = false;
        }

        return $offences;
    }

    /**
     * @return string
     */
    private function repositoryRoot(): string
    {
        return dirname(__DIR__, 2);
    }
}
