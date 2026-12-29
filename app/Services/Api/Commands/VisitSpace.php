<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\SpaceVisits;

final class VisitSpace extends TaskCommand
{
    public function rules(): array
    {
        return ['space_id' => ['required', 'integer'], 'at' => ['required', 'integer', 'min:0']];
    }

    public function handle(array $args, int $actorId): array
    {
        $space = $this->space((int) $args['space_id'], $actorId);
        app(SpaceVisits::class)->remember($actorId, $space, (int) $args['at']);

        return ['space_id' => (int) $space->id];
    }
}
