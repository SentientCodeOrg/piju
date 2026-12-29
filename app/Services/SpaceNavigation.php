<?php

namespace App\Services;

use App\Models\Space;
use App\Support\Tenancy\Workspaces;
use Illuminate\Support\Collection;

/** Navigation uses the same visible directory as Spaces, never pins as access. */
class SpaceNavigation
{
    public static function matching(SpaceFilters $filters, int $userId): array
    {
        if ($filters->space !== null || $filters->assignee !== null || mb_strlen(trim($filters->search ?? '')) < 2) {
            return [];
        }
        $term = mb_strtolower(trim($filters->search));
        return array_values(array_filter(self::for($userId), fn (array $space): bool =>
            ($filters->workspace === null || $space['tenantId'] === $filters->workspace)
            && str_contains(mb_strtolower($space['name'].' '.$space['workspace']), $term)));
    }

    public static function for(int $userId, ?Collection $spaces = null): array
    {
        $spaces ??= Space::visibleTo($userId)->whereNull('personal_user_id')
            ->whereNull('archived_at')->orderBy('name')->get();
        app(OverviewDigest::class)->withCounts($spaces, $userId);
        $pins = array_column(app(TaskSpacePins::class)->forRail($userId), 'id');
        $names = Workspaces::names();

        return $spaces->map(fn (Space $space): array => [
            'key' => $space->tenant_id.':'.$space->id,
            'id' => (int) $space->id, 'tenantId' => (int) $space->tenant_id,
            'name' => (string) $space->name,
            'workspace' => $names[(int) $space->tenant_id] ?? __('app.workspace'),
            'pinned' => in_array((int) $space->id, $pins, true),
            'taskCount' => (int) $space->open_count,
            'lateText' => $space->late_count > 0 ? trans_choice('app.home_space_late_count', $space->late_count, ['count' => $space->late_count]) : null,
            'lateTitle' => $space->late_count > 0 ? __('app.home_space_late_title') : null,
            'href' => space_path($space),
            'face' => SpaceGlyph::of($space),
            'color' => preg_match('/^#[0-9a-fA-F]{6}$/', (string) $space->color) === 1 ? $space->color : null,
        ])->values()->all();
    }
}
