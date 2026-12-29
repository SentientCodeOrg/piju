<?php

namespace App\Http\Controllers;

use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\Mine\MineFlags;
use App\Services\Mine\MineVocabulary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MineItemController extends Controller
{
    use ResolvesTaskAccess;

    public function __construct(
        private readonly MineVocabulary $vocabulary,
    ) {}

    /**
     * Place a task in personal sections / rank for My Tasks.
     *
     * POST /mine/items/{task}/place
     */
    public function place(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        $rawSection = $request->input('section_id') ?? $request->input('mine_section_id');
        $sectionId = $rawSection !== null ? (int) $rawSection : null;
        $afterId = $request->input('after_id') !== null ? (int) $request->input('after_id') : null;
        $beforeId = $request->input('before_id') !== null ? (int) $request->input('before_id') : null;
        $anchor = $request->input('at') !== null ? (string) $request->input('at') : null;

        try {
            $this->vocabulary->place(
                $this->adminId(),
                $found,
                $sectionId,
                $afterId,
                $beforeId,
                $anchor
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['completed' => $found->fresh()?->completed_at !== null]);
    }

    /**
     * Sync personal labels on a task in My Tasks.
     *
     * POST /mine/items/{task}/labels
     */
    public function labels(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        $rawLabels = $request->input('mine_label_ids') ?? $request->input('label_ids') ?? $request->input('labels') ?? [];
        $labelIds = array_values(array_map('intval', (array) $rawLabels));

        try {
            $synced = $this->vocabulary->syncLabels($this->adminId(), $found, $labelIds);
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['labels' => $synced]);
    }

    /**
     * The reader's own pin, snooze or someday on a task — `task.flags`' web twin.
     * An absent key is unchanged; null or false clears.
     *
     * POST /mine/items/{task}/flags
     */
    public function flags(Request $request, int $task, MineFlags $flags): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        $changes = $request->validate([
            'pinned' => ['sometimes', 'nullable', 'boolean'],
            'snoozed_until' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'parked' => ['sometimes', 'nullable', 'boolean'],
        ]);

        try {
            $state = $flags->set($this->adminId(), $found, $changes);
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['flags' => $state]);
    }
}
