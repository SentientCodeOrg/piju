<?php

/**
 * Task Deadline Service
 *
 * Task due dates that are near or already past, for the admin header's
 * deadlines bell and for the daily digest.
 *
 * @package App\Services
 */

namespace App\Services;

use DateTimeImmutable;
use PDO;
use App\Support\Database;

class TaskDeadlineService
{
    /**
     * How many rows this will ever return.
     *
     * The bell polls on page load and every five minutes, for every admin. The
     * menu renders a handful of rows, so anything past the most urgent few is
     * weight nobody sees — the same reason ProjectDeadlineService caps at 50
     * and UpcomingDeadlinesService caps CRM tasks there too.
     */
    private const MAX_ROWS = 50;

    private PDO $pdo;

    /**
     * The day the window is measured from. Injectable so tests do not drift
     * with the wall clock.
     */
    private DateTimeImmutable $today;

    private TaskAccessService $access;

    /**
     * @param PDO|null $pdo
     * @param DateTimeImmutable|null $today
     * @param TaskAccessService|null $access
     */
    public function __construct(
        ?PDO $pdo = null,
        ?DateTimeImmutable $today = null,
        ?TaskAccessService $access = null
    ) {
        $this->pdo = $pdo ?? Database::getConnection();
        $this->today = $today ?? new DateTimeImmutable('today');
        $this->access = $access ?? app(TaskAccessService::class);
    }

    /**
     * Everything due within the window, plus everything already overdue.
     *
     * ⚠️ SCOPED TO THE SPACES THIS ADMIN CAN READ, AND ONLY TO TASKS ASSIGNED
     * TO THEM. Both halves matter: the space scope is what stops a private
     * task's title reaching the bell of somebody outside it (leak surface #1),
     * and the assignee filter is what stops the bell becoming a list of
     * everybody's work.
     *
     * No lower bound, matching every other source here: an overdue task stays
     * until it is completed or its date moves.
     *
     * @param int $daysAhead
     * @param int $adminId
     * @return array<int, array<string, mixed>>
     */
    public function collect(int $daysAhead, int $adminId): array
    {
        // ⚠️ INSIDE THE TRY, NOT BEFORE IT. Resolving the visible spaces reads
        // `admins` and the module's own tables, and this source runs for every
        // caller of UpcomingDeadlinesService — including instances and tests
        // where the Tasks module was never installed. A throw here does not
        // lose this source, it takes the whole deadlines bell down with it,
        // which is the failure that file warns about in its own header.
        try {
            $spaceIds = $this->access->visibleSpaceIds($adminId);

            if ($spaceIds === []) {
                return [];
            }

            $windowEnd = $this->today->modify('+' . max(0, $daysAhead) . ' days');

            try {
                $rows = $this->due($windowEnd->format('Y-m-d'), $adminId, $spaceIds, true);
            } catch (\Throwable $e) {
                // ⚠️ THE COLUMN MAY NOT BE THERE YET, and losing the whole bell
                // over it would be a worse fault than the one the exclusion
                // fixes. A deploy checks out code before it migrates, and the
                // digest runs once a day — landing in that window with no
                // fallback costs everybody a day's mail, not a demo board.
                // Once the migration has run this branch is never taken again.
                $rows = $this->due($windowEnd->format('Y-m-d'), $adminId, $spaceIds, false);
            }
        } catch (\Throwable $e) {
            // The module may not be installed on this instance, or its tables may
            // not exist yet in a partially-migrated one. Either way this source
            // is absent, never fatal.
            return [];
        }

        $deadlines = [];

        foreach ($rows as $row) {
            $due = $this->parseDate((string) $row['due_date']);

            if ($due === null) {
                continue;
            }

            $deadlines[] = [
                // ⚠️ NOT 'task'. That type belongs to the CRM tasks
                // UpcomingDeadlinesService reads out of `entity_tasks`, and the
                // bell keys both its badge and its click target off this value:
                // sharing the type labelled every Tasks-module row "CRM Task"
                // and sent every click to /entities/crm, which is not where the
                // task is.
                'type' => 'space_task',
                'name' => (string) $row['title'],
                'context' => (string) $row['space_name'],
                'date' => $row['due_date'],
                'date_iso' => $due->format('Y-m-d'),
                'date_formatted' => $due->format('d/m/Y'),
                'days_remaining' => $this->daysRemaining($due),
                'id' => (int) $row['id'],
                'space_id' => (int) $row['space_id'],
                // ⚠️ THE TASK, not the space. `/open` is the product's one
                // stable link to a task — it redirects to the space with
                // `?task=` so the drawer opens over it — and it is what My
                // Tasks links to for the same reason: a board of other
                // people's work with nothing open is not an answer.
                'url' => '/items/' . (int) $row['id'] . '/open',
            ];
        }

        return $deadlines;
    }

    /**
     * The rows themselves.
     *
     * ⚠️ `$excludeDemo` IS NOT AN OPTION ANY CALLER GETS. It is true, and false
     * only on the retry above, for an instance whose `demo_user_id` column has
     * not been migrated yet.
     *
     * A demo board's tasks are seeded, assigned to the reader and dated around
     * the day they first opened the product, so leaving them in would open every
     * new admin's bell — and their first daily digest, which is this same query
     * — on practice work presented as things they owe somebody. They still see
     * it in My Tasks and on the calendar, which is where they went looking.
     *
     * @param string $windowEnd
     * @param int $adminId
     * @param int[] $spaceIds
     * @param bool $excludeDemo
     * @return array<int, array<string, mixed>>
     */
    private function due(string $windowEnd, int $adminId, array $spaceIds, bool $excludeDemo): array
    {
        $placeholders = implode(',', array_fill(0, count($spaceIds), '?'));
        $demoClause = $excludeDemo ? 'AND s.demo_user_id IS NULL' : '';

        // ⚠️ THE SAME UNION `Task::visibleTo()` COMPILES TO, BY HAND. This is
        // the one reader in the product written in raw SQL, so it cannot inherit
        // the scope — and a task the reader reaches only through a board it was
        // ADDED to would otherwise be missing from their bell while sitting on
        // a board they are looking at. The home clause stays as the fast path
        // and as the answer if a membership row is ever missing, exactly as the
        // scope keeps it.
        //
        // ⚠️ AND `EXISTS`, NOT A JOIN. A task on three of the reader's boards
        // must be ONE row in the bell; a join would put it there three times,
        // and `DISTINCT` over the selected columns would be a second thing to
        // remember every time a column is added to the SELECT.
        //
        // ⚠️ THE BOARD NAMED IS ONE THE READER CAN SEE, NOT THE TASK'S HOME.
        // A task reached through a board it was ADDED to may be homed on a
        // private board this reader has no role in — and `JOIN task_spaces ON
        // s.id = t.space_id` would then print that board's NAME in their bell
        // and link them to a page that answers 404. The subquery picks the
        // reader's own board, preferring the home when the home is one of
        // theirs, and falls back to `t.space_id` only in the case that clause
        // already required to be visible.
        $stmt = $this->pdo->prepare("
            SELECT t.id, t.title, t.due_date, t.priority,
                   COALESCE((
                       SELECT l.space_id FROM space_links l
                       WHERE l.task_id = t.id
                         AND l.space_id IN ($placeholders)
                       ORDER BY l.is_home DESC, l.id ASC
                       LIMIT 1
                   ), t.space_id) AS space_id,
                   s.name AS space_name
            FROM tasks t
            JOIN spaces s ON s.id = COALESCE((
                       SELECT l.space_id FROM space_links l
                       WHERE l.task_id = t.id
                         AND l.space_id IN ($placeholders)
                       ORDER BY l.is_home DESC, l.id ASC
                       LIMIT 1
                   ), t.space_id)
            WHERE t.deleted_at IS NULL
              AND s.deleted_at IS NULL
              $demoClause
              AND t.completed_at IS NULL
              AND t.due_date IS NOT NULL
              AND t.due_date <= ?
              AND t.assigned_to = ?
              AND (
                    t.space_id IN ($placeholders)
                 OR EXISTS (
                        SELECT 1 FROM space_links l
                        WHERE l.task_id = t.id
                          AND l.space_id IN ($placeholders)
                    )
              )
            ORDER BY t.due_date ASC
            LIMIT " . self::MAX_ROWS);

        // Four bindings of the visible-board list: the two COALESCE subqueries
        // in the SELECT and the JOIN, then the two halves of the access union.
        $stmt->execute(array_merge(
            $spaceIds,
            $spaceIds,
            [$windowEnd, $adminId],
            $spaceIds,
            $spaceIds
        ));

        return $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }

    /**
     * @param string $value
     * @return DateTimeImmutable|null
     */
    private function parseDate(string $value): ?DateTimeImmutable
    {
        try {
            return new DateTimeImmutable(substr($value, 0, 10));
        } catch (\Exception $e) {
            return null;
        }
    }

    /**
     * @param DateTimeImmutable $date
     * @return int
     */
    private function daysRemaining(DateTimeImmutable $date): int
    {
        return (int) $this->today->diff($date)->format('%r%a');
    }
}
