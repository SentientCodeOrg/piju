<?php

namespace App\Http\Controllers\Api;

use App\Contracts\HostDirectory;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\ColumnsUpdateRequest;
use App\Models\FieldDefinition;
use App\Models\Task;
use App\Services\ColumnPreference;
use App\Services\TaskFieldService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Which columns this reader's list draws, and in what order —
 * `GET|PATCH /api/v1/preferences/columns`.
 *
 * ⚠️ THE SAME ROW, AND THE SAME BUILDER, THE WEB'S LISTS USE. `column_preferences`
 * is keyed by `(user_id, space_id)`; a board's list is
 * {@see ColumnPreference::forBoard()} and My tasks' is
 * {@see ColumnPreference::forMine()} — the very methods `SpaceController` and
 * `MyTasksController` call — so hiding "priority" here hides it on the web's
 * own list and the other way round.
 *
 * ⚠️ `space_id = 0` FROM THE PHONE MEANS MY TASKS, which the web keys on the
 * reader's PERSONAL BOARD in the active workspace (`MyTasksController`'s
 * `$personalId`), never on {@see ColumnPreference::ANY_SPACE}. The answer
 * still says `space_id: 0`, the id the client asked about.
 *
 * ⚠️ AN UNREADABLE BOARD IS A 404. Every other id a phone names in this API
 * refuses that way — {@see ResolvesTaskAccess} — so this follows suit rather
 * than the web preference POST's own habit of quietly demoting an unreadable
 * `space_id` to the admin-wide row. `findSpaceOr404()` also puts the connection
 * in that board's own workspace, which a new row's `tenant_id` default reads.
 *
 * ⚠️ A WRITE THAT DID NOT LAND IS A 409, never a 200 carrying the old list —
 * see {@see update()}.
 *
 * @package App\Http\Controllers\Api
 */
class ColumnsController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * GET /api/v1/preferences/columns
     *
     * @param Request $request
     * @param ColumnPreference $columns
     * @return JsonResponse
     */
    public function show(Request $request, ColumnPreference $columns): JsonResponse
    {
        $spaceId = (int) $request->query('space_id', 0);

        return response()->json([
            'space_id' => $spaceId,
            'columns' => $this->resolved($columns, $spaceId, $this->rowId($spaceId)),
        ]);
    }

    /**
     * PATCH /api/v1/preferences/columns
     *
     * ⚠️ 409 WITH A BODY WHEN THE ROW DID NOT TAKE THE WRITE. remember() never
     * throws — a web page must not die over a preference — so it answers
     * false instead, and the phone, which asked for exactly this change, is
     * told so rather than handed the unchanged list with a 200.
     *
     * @param ColumnsUpdateRequest $request
     * @param ColumnPreference $columns
     * @return JsonResponse
     */
    public function update(ColumnsUpdateRequest $request, ColumnPreference $columns): JsonResponse
    {
        $spaceId = (int) $request->input('space_id', 0);
        $rowId = $this->rowId($spaceId);

        if (!$columns->remember($this->adminId(), $rowId, (array) $request->validated('columns'))) {
            return response()->json([
                'message' => 'The column arrangement could not be saved.',
                'space_id' => $spaceId,
                'columns' => $this->resolved($columns, $spaceId, $rowId),
            ], 409);
        }

        return response()->json([
            'space_id' => $spaceId,
            'columns' => $this->resolved($columns, $spaceId, $rowId),
        ]);
    }

    /**
     * The row a phone's `space_id` names: the board, authorized (404 when
     * unreadable), or for 0 the reader's personal board — each with the
     * connection moved into that board's workspace.
     *
     * @param int $spaceId
     * @return int
     */
    private function rowId(int $spaceId): int
    {
        if ($spaceId !== 0) {
            return (int) $this->findSpaceOr404($spaceId)->id;
        }

        $personal = app(TaskSpaceService::class)->personalFor($this->adminId());
        TenantContext::actIn((int) $personal->tenant_id);

        return (int) $personal->id;
    }

    /**
     * The list the web draws for this page, through the web's own builder.
     *
     * @param ColumnPreference $columns
     * @param int $spaceId The phone's id — 0 for My tasks.
     * @param int $rowId {@see rowId()}'s answer for it.
     * @return array<int, array{key: string, hidden: bool}>
     */
    private function resolved(ColumnPreference $columns, int $spaceId, int $rowId): array
    {
        $adminId = $this->adminId();
        $fields = app(TaskFieldService::class);

        if ($spaceId !== 0) {
            // `SpaceController::assignableAdmins()`'s count: the directory's
            // people among everybody who can read the board.
            $viewers = $this->access()->adminsWhoCanView($rowId);

            return $columns->forBoard(
                $adminId,
                $rowId,
                $viewers === [] ? 0 : count(app(HostDirectory::class)->users($viewers)),
                $fields->definitionsFor($rowId)->map(fn ($field): int => (int) $field->id)->all()
            );
        }

        return $columns->forMine(
            $adminId,
            $rowId,
            $this->hasAssignedTasks($adminId, $rowId),
            Workspaces::several(Workspaces::names()),
            $fields->definitionsFor($rowId)
                ->filter(fn (FieldDefinition $field): bool => $field->isTemplated())
                ->map(fn (FieldDefinition $field): int => (int) $field->id)
                ->values()
                ->all()
        );
    }

    /**
     * Whether My tasks has a row from somebody else's board — the web's
     * `$assigned` being non-empty.
     *
     * ponytail: answered for the unfiltered "all" scope; the web asks it of
     * the page's own scope and filters, which a preferences call has none of.
     *
     * @param int $adminId
     * @param int $personalId
     * @return bool
     */
    private function hasAssignedTasks(int $adminId, int $personalId): bool
    {
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$personalId];

        // access-checked: Task::visibleTo(), and only the reader's own
        // personal boards' links are read.
        return Task::visibleTo($adminId)
            ->where('assigned_to', $adminId)
            ->whereNotExists(function ($linked) use ($personalIds): void {
                $linked->from('space_links')
                    ->whereColumn('space_links.task_id', 'tasks.id')
                    ->whereIn('space_links.space_id', $personalIds)
                    ->where('space_links.is_listed', true);
            })
            ->exists();
    }
}
