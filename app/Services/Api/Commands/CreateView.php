<?php

namespace App\Services\Api\Commands;

use App\Models\SavedView;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use App\Services\ViewState;

/**
 * `view.create {name, view, mode?, scope?, space_id?, state, is_default?, client_token}`
 * — the queued twin of `SavedViewController::storeOn()`/`storeMine()`, one
 * command for both pickers.
 *
 * ⚠️ THE SURFACE IS `space_id`'S PRESENCE, THE WEB'S OWN SPLIT
 * (`SavedViewController`'s own docblock: "the surface is the route"). No
 * `space_id` means My Tasks — resolved through `personalFor()`, exactly as
 * `storeMine()` resolves it — and `scope` is then required, never defaulted:
 * a My Tasks row with no workload is a row nobody chose. A `space_id` means a
 * board view, and `scope` must be absent there for the identical reason
 * `storeOn()` never reads it off a board request.
 *
 * ⚠️ MINTS A ROW, NOT A TASK, so it takes no `temp_id` and the new id comes
 * back as `view_id` — `habit.create`'s shape. Replay-safe through the
 * required `client_token` (`uq_saved_views_client_token`):
 * {@see TaskSavedViewService::create()}'s locked transaction answers a retry
 * with the row the first application made, matched to this actor.
 */
final class CreateView extends TaskCommand
{
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:' . SavedView::NAME_MAX],
            'view' => ['required', 'string'],
            'mode' => ['nullable', 'string'],
            'scope' => ['nullable', 'string'],
            'space_id' => ['nullable', 'integer'],
            'state' => ['nullable', 'string'],
            'is_default' => ['nullable', 'boolean'],
            'client_token' => ['required', 'string', 'max:64'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $scope = isset($args['scope']) ? (string) $args['scope'] : null;
        $spaceId = isset($args['space_id']) ? (int) $args['space_id'] : null;

        if ($spaceId === null) {
            if ($scope === null) {
                throw CommandFailed::invalidArgs(['scope' => ['required for a My Tasks view']]);
            }

            $spaceId = (int) app(TaskSpaceService::class)->personalFor($actorId)->id;
        } elseif ($scope !== null) {
            throw CommandFailed::invalidArgs(['scope' => ['must not be sent for a board view']]);
        }

        $this->space($spaceId, $actorId);

        $state = [];
        parse_str((string) ($args['state'] ?? ''), $state);
        $state = array_intersect_key($state, array_flip(ViewState::PARAMS));

        $saved = app(TaskSavedViewService::class)->create(
            $spaceId,
            $actorId,
            (string) $args['name'],
            (string) $args['view'],
            $state,
            (bool) ($args['is_default'] ?? false),
            $scope,
            isset($args['mode']) ? (string) $args['mode'] : null,
            (string) $args['client_token']
        );

        return ['view_id' => (int) $saved->id];
    }
}
