<?php

namespace App\Services\System;

use Illuminate\Support\Collection;

/**
 * A list that was cut short says so.
 *
 * ⚠️ EVERY OTHER CAPPED LIST IN THIS SECTION ALREADY DOES. /system/users draws
 * "Showing :shown of :matched", the workspace picker states the rule, and the
 * audit log offers a pager — so a detail page that silently returned the first
 * twenty-five of thirty workspaces reads as completeness on the one screen
 * somebody consults BEFORE erasing an account or winding up a company.
 *
 * ⚠️ ONE EXTRA ROW, NOT AN EXTRA COUNT. Asking `count()` beside every list
 * would double the queries on a page that already makes a great many; fetching
 * `LIMIT + 1` and looking at what came back costs nothing and answers the only
 * question the page asks — is there more than this.
 *
 * @package App\Services\System
 */
trait CapsItsLists
{
    /**
     * @template T
     * @param int $limit
     * @param Collection<int, object> $rows Fetched with `limit($limit + 1)`.
     * @param callable(object): T $shape
     * @return array{0: array<int, T>, 1: bool}
     */
    private function capAt(int $limit, Collection $rows, callable $shape): array
    {
        return [
            $rows->take($limit)->map($shape)->values()->all(),
            $rows->count() > $limit,
        ];
    }
}
