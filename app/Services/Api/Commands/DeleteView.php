<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskSavedViewService;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * `view.delete {view_id}` — the queued twin of `SavedViewController::destroyOn()`.
 *
 * ⚠️ A REPLAY 404s HERE, ON THE SERVER — `TaskCommand::savedView()` cannot
 * find a row that is already gone. That is deliberate: the client side of
 * this idempotency is `packages/core/store/queue.ts`'s own rule, "treat a
 * `view.delete` answered `not_found` as done", `block.delete`'s story. This
 * command does not paper over the second application; the queue does.
 */
final class DeleteView extends TaskCommand
{
    public function rules(): array
    {
        return ['view_id' => ['required', 'integer']];
    }

    public function handle(array $args, int $actorId): array
    {
        $saved = $this->savedView((int) $args['view_id'], $actorId);

        try {
            app(TaskSavedViewService::class)->delete((int) $saved->id, (int) $saved->space_id, $actorId);
        } catch (ModelNotFoundException $e) {
            // Same race window as UpdateView — the row went between resolving
            // it above and deleting it below.
            throw CommandFailed::notFound();
        }

        return [];
    }
}
