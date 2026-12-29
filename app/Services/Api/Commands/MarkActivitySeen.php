<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskActivityReads;
use Illuminate\Support\Carbon;

/**
 * `activity.seen {at}` — the reader opened their activity record at `at`.
 *
 * ⚠️ PERSON-SCOPED LIKE `focus.*`: `activity_reads` is one row per person and
 * never RLS-protected, so nothing resolves through {@see TaskCommand::task()}.
 *
 * ⚠️ A STATE THAT NEVER MOVES BACKWARDS — {@see TaskActivityReads::advance()}.
 * The queue may deliver an older open after a newer one; the later instant
 * wins, and a device clock ahead of the server's is capped at now. So a replay
 * lands where the first one did, and the command is not collapsible.
 *
 * @package App\Services\Api\Commands
 */
final class MarkActivitySeen extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        // ISO 8601 as a device writes it (`toISOString()`) or the feed does
        // (`+00:00`) — never `date`, which lets `Carbon::parse()` read "tomorrow".
        return ['at' => ['required', 'date_format:Y-m-d\TH:i:sP,Y-m-d\TH:i:s.vp,Y-m-d\TH:i:sp,Y-m-d\TH:i:s.vP']];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $seen = app(TaskActivityReads::class)->advance($actorId, Carbon::parse((string) $args['at']));

        return ['at' => $seen?->toIso8601String()];
    }
}
