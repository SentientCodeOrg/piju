<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\SpaceVisits;

final class ForgetSpaceVisits extends TaskCommand
{
    public function rules(): array
    {
        return ['visits' => ['required', 'array', 'min:1', 'max:20'], 'visits.*' => ['required', 'integer', 'min:0']];
    }

    public function handle(array $args, int $actorId): array
    {
        app(SpaceVisits::class)->forget($actorId, $args['visits']);

        return [];
    }
}
