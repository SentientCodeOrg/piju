<?php

namespace App\Http\Controllers\Concerns;

use App\Support\Tenancy\Lens;
use App\Support\Tenancy\Workspaces;
use Closure;
use Illuminate\Http\Request;

/**
 * `?workspace=` on a page that spans workspaces — Home, Focus, Plan my day.
 *
 * The page's reads all go through the `visibleTo()` scopes, and those ask
 * `TaskAccessService::visibleSpaceIds()` for the set of boards; {@see Lens}
 * narrows that set for the length of {@see underLens()}, after the access
 * rules and never instead of them. A filter, not a guard.
 */
trait NarrowsToWorkspace
{
    /**
     * What the request asked for, checked against the reader's workspaces.
     *
     * @return array{workspaces: array<int, string>, lens: int|null, query: array<string, int>}
     *         `workspaces` is empty for a reader in one, so the pills are
     *         not drawn; `query` is what a link on the page appends to keep
     *         the choice.
     */
    protected function workspaceLens(Request $request): array
    {
        $names = Workspaces::names();
        $several = Workspaces::several($names);
        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;
        $lens = $several && isset($names[$asked]) ? $asked : null;

        return [
            'workspaces' => $several ? $names : [],
            'lens' => $lens,
            'query' => $lens === null ? [] : ['workspace' => $lens],
        ];
    }

    /**
     * Build a page under the lens, and clear it whatever happens.
     *
     * @template T
     * @param Closure(): T $build
     * @return T
     */
    protected function underLens(?int $lens, Closure $build): mixed
    {
        Lens::narrow($lens);

        try {
            return $build();
        } finally {
            Lens::clear();
        }
    }
}
