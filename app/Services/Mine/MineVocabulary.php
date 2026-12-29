<?php

namespace App\Services\Mine;

use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use App\Models\Label;
use App\Models\MineLabelTask;
use App\Models\MineLink;
use App\Models\Section;
use App\Models\Task;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

class MineVocabulary
{
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskSpaceService $spaces,
        private readonly TaskService $tasks,
    ) {}

    /**
     * Place a task in a personal section and/or rank in My Tasks.
     *
     * @param int $userId
     * @param Task $task
     * @param int|null $sectionId
     * @param int|null $afterId
     * @param int|null $beforeId
     * @param string|null $anchor
     * @return MineLink
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function place(
        int $userId,
        Task $task,
        ?int $sectionId = null,
        ?int $afterId = null,
        ?int $beforeId = null,
        ?string $anchor = null
    ): MineLink {
        if (!$this->access->canViewTask($task, $userId)) {
            throw new TaskAccessDenied('Cannot view task', (int) $task->space_id, $userId, false);
        }

        $personalSpace = $this->spaces->personalFor($userId);

        if ($sectionId !== null) {
            $section = Section::query()
                ->where('id', $sectionId)
                ->where('space_id', $personalSpace->id)
                ->first();

            if ($section === null) {
                throw TaskRuleViolation::sectionBelongsToAnotherSpace($sectionId, (int) $personalSpace->id);
            }
        }

        $priorSectionId = MineLink::query()
            ->where('user_id', $userId)
            ->where('task_id', (int) $task->id)
            ->value('mine_section_id');

        if ($priorSectionId === null && (int) $task->space_id === (int) $personalSpace->id) {
            $priorSectionId = DB::table('space_links')
                ->where('space_id', (int) $personalSpace->id)
                ->where('task_id', (int) $task->id)
                ->value('section_id');
        }

        return DB::transaction(function () use (
            $userId,
            $task,
            $personalSpace,
            $sectionId,
            $priorSectionId,
            $afterId,
            $beforeId,
            $anchor
        ): MineLink {
            $rank = $this->determineRank($userId, (int) $personalSpace->id, $task, $sectionId, $afterId, $beforeId, $anchor);

            $link = MineLink::query()->updateOrCreate(
                ['user_id' => $userId, 'task_id' => (int) $task->id],
                [
                    'mine_section_id' => $sectionId,
                    'rank' => $rank,
                    'updated_at' => now(),
                ]
            );

            $this->handleCompletionOnMove($userId, $task, $personalSpace->id, $priorSectionId, $sectionId);

            return $link;
        });
    }

    /**
     * Determine the rank for a placed task in My Tasks.
     */
    private function determineRank(
        int $userId,
        int $personalSpaceId,
        Task $task,
        ?int $sectionId,
        ?int $afterId,
        ?int $beforeId,
        ?string $anchor
    ): string {
        $named = $afterId !== null || $beforeId !== null;

        if ($named && $anchor !== null) {
            throw TaskRuleViolation::dropSaysTwoThings();
        }

        if (!$named && $anchor === null) {
            // Default anchor is end if neither neighbours nor anchor given
            $anchor = 'end';
        }

        $rows = $this->groupInReadOrder($userId, $personalSpaceId, $sectionId, (int) $task->id);
        $at = [];

        foreach ($rows as $index => $row) {
            $at[(int) $row->task_id] = $index;
        }

        foreach ([$afterId, $beforeId] as $neighbour) {
            if ($neighbour !== null && !array_key_exists($neighbour, $at)) {
                throw TaskRuleViolation::dropNeighbourIsNotHere();
            }
        }

        if ($afterId !== null && $beforeId !== null && $at[$afterId] >= $at[$beforeId]) {
            throw TaskRuleViolation::dropNeighboursAreOutOfOrder();
        }

        if (Rank::needsRenormalising($this->ranksOf($rows))) {
            $rows = $this->renormaliseGroup($userId, $sectionId, $rows);
        }

        if ($anchor !== null) {
            $index = $anchor === 'end' ? count($rows) : 0;
        } else {
            $index = $afterId !== null ? $at[$afterId] + 1 : $at[$beforeId];
        }

        return $this->rankAt($rows, $index);
    }

    /**
     * The rows My Tasks draws as this section's top-level rows, in read order.
     *
     * ⚠️ THE WEB'S OWN LANE, NOT "EVERY LINK NAMING THIS SECTION". A row is in
     * the group when {@see \App\Services\MyTaskQuery::tasks()} would draw it
     * there: listed (`is_listed`) on the reader's own board, top-level
     * (`parent_task_id IS NULL` — a sub-task draws under its parent or is
     * promoted, and neither is a slot), and filed under this section by
     * {@see Task::scopeWithPlaceOn()}: the reader's mine_links section when
     * they have one, the board link's otherwise. Reading the board link alone
     * pulled a task placed elsewhere into this group, and a renumber then
     * rewrote its section.
     *
     * @return array<int, object>
     */
    private function groupInReadOrder(int $userId, int $personalSpaceId, ?int $sectionId, int $excludeTaskId): array
    {
        $personalIds = $this->spaces->personalSpaceIds($userId) ?: [$personalSpaceId];

        $placed = Task::query()
            ->withPlaceOn($personalIds, $userId)
            ->selectRaw('ml.id is not null as from_mine_links')
            ->whereNull('tasks.parent_task_id')
            ->where('tasks.id', '!=', $excludeTaskId)
            ->whereExists(fn ($listed) => $listed->from('space_links')
                ->whereColumn('space_links.task_id', 'tasks.id')
                ->whereIn('space_links.space_id', $personalIds)
                ->where('space_links.is_listed', true));

        $all = DB::query()
            ->fromSub($placed, 'p')
            ->where('p.link_section_id', $sectionId)
            ->get(['p.id as task_id', 'p.link_rank as rank', 'p.from_mine_links'])
            ->all();

        usort($all, function ($a, $b): int {
            $cmp = strcmp((string) ($a->rank ?? ''), (string) ($b->rank ?? ''));
            return $cmp !== 0 ? $cmp : ((int) $a->task_id <=> (int) $b->task_id);
        });

        return array_values($all);
    }

    /**
     * @param array<int, object> $rows
     * @return array<int, string>
     */
    private function ranksOf(array $rows): array
    {
        return array_map(
            static fn ($row): string => isset($row->rank) ? (string) $row->rank : '',
            $rows
        );
    }

    /**
     * @param array<int, object> $rows
     * @param int $index
     * @return string
     */
    private function rankAt(array $rows, int $index): string
    {
        $before = $index > 0 ? (string) ($rows[$index - 1]->rank ?? '') : null;
        $after = $index < count($rows) ? (string) ($rows[$index]->rank ?? '') : null;

        return Rank::between($before, $after);
    }

    /**
     * Renormalise ranks for a group of mine_links rows.
     *
     * @param int $userId
     * @param array<int, object> $rows
     * @return array<int, object>
     */
    private function renormaliseGroup(int $userId, ?int $sectionId, array $rows): array
    {
        if ($rows === [] || count($rows) > Rank::MAX_GROUP) {
            return $rows;
        }

        $ranks = Rank::renormalise(count($rows));
        $now = now();

        foreach ($rows as $index => $row) {
            $row->rank = $ranks[$index];

            if (!empty($row->from_mine_links)) {
                DB::table('mine_links')
                    ->where('user_id', $userId)
                    ->where('task_id', (int) $row->task_id)
                    ->update(['rank' => $ranks[$index], 'updated_at' => $now]);
            } else {
                // Personal-board-only row (no mine_links yet): create one so its
                // renormalised rank actually persists, instead of updating nothing.
                MineLink::query()->updateOrCreate(
                    ['user_id' => $userId, 'task_id' => (int) $row->task_id],
                    ['mine_section_id' => $sectionId, 'rank' => $ranks[$index], 'updated_at' => $now]
                );
            }
        }

        return $rows;
    }

    /**
     * Complete or reopen task if moved into or out of a Done section.
     */
    private function handleCompletionOnMove(
        int $userId,
        Task $task,
        int $personalSpaceId,
        ?int $priorSectionId,
        ?int $newSectionId
    ): void {
        $newIsDone = false;
        if ($newSectionId !== null) {
            $newIsDone = Section::query()
                ->where('id', $newSectionId)
                ->where('space_id', $personalSpaceId)
                ->where('is_done_section', true)
                ->exists();
        }

        $priorIsDone = false;
        if ($priorSectionId !== null) {
            $priorIsDone = Section::query()
                ->where('id', $priorSectionId)
                ->where('space_id', $personalSpaceId)
                ->where('is_done_section', true)
                ->exists();
        }

        $was = TenantContext::active();
        $taskTenantId = (int) $task->tenant_id;

        if ($newIsDone && $task->completed_at === null) {
            if ($taskTenantId !== $was && $taskTenantId > 0) {
                TenantContext::actIn($taskTenantId);
            }
            try {
                $this->tasks->complete($task, $userId);
            } finally {
                if ($was !== 0 && $was !== TenantContext::active()) {
                    TenantContext::actIn($was);
                }
            }
        } elseif ($priorIsDone && !$newIsDone && $task->completed_at !== null) {
            if ($taskTenantId !== $was && $taskTenantId > 0) {
                TenantContext::actIn($taskTenantId);
            }
            try {
                $this->tasks->reopen($task, $userId);
            } finally {
                if ($was !== 0 && $was !== TenantContext::active()) {
                    TenantContext::actIn($was);
                }
            }
        }
    }

    /**
     * Sync personal labels on a task for a user.
     *
     * @param int $userId
     * @param Task $task
     * @param array<int, int> $labelIds
     * @return array<int, int>
     * @throws TaskAccessDenied
     */
    public function syncLabels(int $userId, Task $task, array $labelIds): array
    {
        if (!$this->access->canViewTask($task, $userId)) {
            throw new TaskAccessDenied('Cannot view task', (int) $task->space_id, $userId, false);
        }

        $personalSpace = $this->spaces->personalFor($userId);

        $validIds = Label::query()
            ->where('space_id', $personalSpace->id)
            ->whereIn('id', $labelIds)
            ->pluck('id')
            ->map('intval')
            ->all();

        DB::transaction(function () use ($userId, $task, $validIds): void {
            MineLabelTask::query()
                ->where('user_id', $userId)
                ->where('task_id', (int) $task->id)
                ->delete();

            $now = now();
            $records = [];
            foreach ($validIds as $labelId) {
                $records[] = [
                    'user_id' => $userId,
                    'task_id' => (int) $task->id,
                    'mine_label_id' => $labelId,
                    'created_at' => $now,
                ];
            }

            if ($records !== []) {
                DB::table('mine_label_task')->insert($records);
            }
        });

        return $validIds;
    }

    /**
     * The reader's own personal-label VOCABULARY — the `labels` rows on their
     * personal board, which is the set `syncLabels()` above validates against.
     *
     * ⚠️ THE TWIN OF {@see self::personalLabelsFor()}, AND THEY ANSWER TWO
     * DIFFERENT QUESTIONS. That one says which personal labels are ON a set of
     * tasks; this one says which personal labels EXIST to put there. The Mine
     * wire needs both, under `mineLabelIds` and `mineLabels` respectively —
     * exactly the split `labelIds`/`labels` already has for board labels.
     *
     * ⚠️ ORDINARY `labels` ROWS, NOT A `mine_labels` TABLE. "One My tasks"
     * §2 superseded that table: with one personal workspace there is one
     * personal board, and its own `labels` rows are already the person's one
     * set. `mine_label_task` is the person-scoped APPLICATION of them, which
     * is the half that survived.
     *
     * @return \Illuminate\Support\Collection<int, Label>
     */
    public function labelsFor(int $userId)
    {
        return Label::query()
            ->where('space_id', $this->spaces->personalFor($userId)->id)
            ->orderBy('name')
            ->get();
    }

    /**
     * Return personal labels for a set of tasks.
     *
     * @param int $userId
     * @param array<int, int> $taskIds
     * @return array<int, array<int, int>> Map of task_id => array of label_ids
     */
    public function personalLabelsFor(int $userId, array $taskIds): array
    {
        if ($taskIds === []) {
            return [];
        }

        $rows = DB::table('mine_label_task')
            ->where('user_id', $userId)
            ->whereIn('task_id', $taskIds)
            ->get(['task_id', 'mine_label_id']);

        $grouped = [];
        foreach ($taskIds as $id) {
            $grouped[$id] = [];
        }

        foreach ($rows as $row) {
            $grouped[(int) $row->task_id][] = (int) $row->mine_label_id;
        }

        return $grouped;
    }
}
