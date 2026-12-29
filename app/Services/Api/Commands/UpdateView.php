<?php

namespace App\Services\Api\Commands;

use App\Models\SavedView;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskSavedViewService;
use App\Services\ViewState;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/**
 * `view.update {view_id, name? | (view, mode?, state)? | is_default?}` — the
 * queued twin of `SavedViewController::updateOn()`'s three acts, each firing
 * only when the batch names it, atomically, exactly as the web's does.
 *
 * ⚠️ `view` AND `state` TRAVEL TOGETHER OR NOT AT ALL, `required_with` in
 * both directions below — {@see TaskSavedViewService::replaceState()}'s own
 * reason: a name pointed at a screen without its filters, or filters written
 * onto a screen the row does not open, is neither act the reader asked for.
 * `mode` rides along optionally; sent, it replaces the stored calendar
 * window, left out it is kept.
 *
 * ⚠️ THE ROW IS RESOLVED ONCE, BY `view_id` AND OWNER, ACROSS EVERY
 * WORKSPACE — {@see TaskCommand::savedView()} — and its own `space_id` is
 * what every act below is called with, so this command never trusts the
 * batch to say which board a view belongs to.
 */
final class UpdateView extends TaskCommand
{
    public function rules(): array
    {
        return [
            'view_id' => ['required', 'integer'],
            'name' => ['sometimes', 'string', 'max:' . SavedView::NAME_MAX],
            'view' => ['required_with:state', 'string'],
            'mode' => ['nullable', 'string'],
            'state' => ['required_with:view', 'string'],
            'is_default' => ['sometimes', 'boolean'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $saved = $this->savedView((int) $args['view_id'], $actorId);
        $spaceId = (int) $saved->space_id;

        try {
            // ⚠️ ALL NAMED ACTS OR NONE — `SavedViewController::updateOn()`'s
            // own transaction, ported.
            DB::transaction(function () use ($args, $saved, $spaceId, $actorId): void {
                $views = app(TaskSavedViewService::class);

                if (array_key_exists('name', $args)) {
                    $views->rename((int) $saved->id, $spaceId, $actorId, (string) $args['name']);
                }

                if (array_key_exists('state', $args)) {
                    $state = [];
                    parse_str((string) $args['state'], $state);
                    $state = array_intersect_key($state, array_flip(ViewState::PARAMS));

                    $views->replaceState(
                        (int) $saved->id,
                        $spaceId,
                        $actorId,
                        (string) $args['view'],
                        $state,
                        isset($args['mode']) ? (string) $args['mode'] : null
                    );
                }

                if (array_key_exists('is_default', $args)) {
                    $views->setDefault((int) $saved->id, $spaceId, $actorId, (bool) $args['is_default']);
                }
            });
        } catch (ModelNotFoundException $e) {
            // A race between resolving the row above and one of its own acts
            // below — the row went between the two. Never reached the batch
            // as a bare 500: `TaskCommandController` catches no
            // `ModelNotFoundException` of its own.
            throw CommandFailed::notFound();
        }

        return ['view_id' => (int) $saved->id];
    }
}
