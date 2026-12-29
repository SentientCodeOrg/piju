<?php

namespace App\Services\Api\Commands;

/** `habit.restore {habit_id}` — `POST /habits/{habit}/restore`, queued; {@see ArchiveHabit}'s inverse. */
final class RestoreHabit extends ArchiveHabit
{
    protected const ARCHIVED = false;
}
