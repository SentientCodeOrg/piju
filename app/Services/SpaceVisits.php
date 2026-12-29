<?php

namespace App\Services;

use App\Models\Space;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class SpaceVisits
{
    public const KEY = 'space_visits';
    public const LIMIT = 20;

    /** Latest visit per space, across the reader's workspaces. */
    public function for(int $userId): array
    {
        $visits = (array) app(TaskPreferences::class)->get($userId, self::KEY);
        if ($visits === []) {
            return [];
        }
        $visible = Space::visibleTo($userId)->whereNull('personal_user_id')->whereNull('archived_at')
            ->whereIn('id', array_map(fn ($key) => (int) explode(':', $key)[1], array_keys($visits)))
            ->get(['id', 'tenant_id'])->map(fn ($space) => $space->tenant_id.':'.$space->id)->all();

        return array_intersect_key($visits, array_flip($visible));
    }

    public function remember(int $userId, Space $space, int $at): void
    {
        if ($space->personal_user_id !== null || $space->archived_at !== null) {
            return;
        }
        $at = min($at, (int) now()->getTimestampMs());
        DB::transaction(function () use ($userId, $space, $at): void {
            $query = DB::table(TaskPreferences::TABLE)->where('user_id', $userId)->where('key', self::KEY);
            // Materialize before locking: two devices can both make the first visit.
            DB::table(TaskPreferences::TABLE)->insertOrIgnore([
                'user_id' => $userId, 'key' => self::KEY, 'value' => '{}', 'created_at' => now(), 'updated_at' => now(),
            ]);
            $visits = (array) json_decode($query->lockForUpdate()->value('value'), true);
            $key = $space->tenant_id.':'.$space->id;
            $visits[$key] = max($at, $visits[$key] ?? 0);
            uksort($visits, fn ($a, $b) => ($visits[$b] <=> $visits[$a]) ?: strcmp($b, $a));
            if (!app(TaskPreferences::class)->put($userId, self::KEY, array_slice($visits, 0, self::LIMIT, true))) {
                throw new RuntimeException('Could not save the space visit.');
            }
        });
    }

    /** Remove only the visits the reader saw; a newer visit on another device survives. */
    public function forget(int $userId, array $removed): void
    {
        DB::transaction(function () use ($userId, $removed): void {
            $query = DB::table(TaskPreferences::TABLE)->where('user_id', $userId)->where('key', self::KEY);
            $visits = (array) json_decode($query->lockForUpdate()->value('value') ?? '{}', true);
            foreach ($removed as $key => $at) {
                if (isset($visits[$key]) && $visits[$key] <= $at) unset($visits[$key]);
            }
            if (!app(TaskPreferences::class)->put($userId, self::KEY, (object) $visits)) {
                throw new RuntimeException('Could not save the space visits.');
            }
        });
    }
}
