<?php

namespace App\Support\Tenancy;

use App\Services\WorkspaceImage;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The workspaces the signed-in person belongs to, by name.
 *
 * Reads span every membership, so a screen listing teams or boards is showing
 * rows from several workspaces at once — and a row with no workspace on
 * it looks exactly like every other row. This is what a page asks when it
 * needs to say which is which.
 *
 * ⚠️ NAMED IN THE QUERY rather than left to row-level security. The SELECT
 * policy on `tenants` is `id = ANY (app.tenant_ids)`, which would answer this
 * correctly today — and that is exactly the reliance this repository has been
 * bitten by before. A read that must be about a known set names the set.
 */
final class Workspaces
{
    /**
     * Every workspace this person is in, id => name, in name order.
     *
     * @return array<int, string>
     */
    public static function names(): array
    {
        $ids = TenantContext::current()['ids'];

        if ($ids === []) {
            return [];
        }

        return DB::table('tenants')
            ->whereIn('id', $ids)
            ->orderBy('name')
            ->orderBy('id')
            ->pluck('name', 'id')
            ->mapWithKeys(static fn (string $name, int|string $id): array => [(int) $id => $name])
            ->all();
    }

    /**
     * The picture each of those workspaces wears, id => URL, for the ones
     * that wear one at all.
     *
     * ⚠️ SEPARATE FROM {@see names()}, WHICH TEN CALLERS ALREADY READ AS
     * `id => name`. A chip on a card, a column in My tasks and a group heading
     * in search all want the word and nothing else; the rail's switcher is the
     * one place a mark earns its row. Widening the shape everybody reads for
     * the sake of one caller is how a map becomes a struct.
     *
     * ⚠️ AND A MISSING COLUMN IS AN EMPTY LIST, not a 500. The rail is drawn on
     * every page of the product, and a deploy checks the code out and THEN
     * migrates — so there is a window in which this runs against the old
     * schema. `AvatarService::columnExists()` guards its column for the same
     * reason and says so at length.
     *
     * @param string $route Which guard the URL is for — see {@see WorkspaceImage::urlFor()}.
     * @return array<int, string> Only the workspaces with a picture.
     */
    public static function images(string $route = 'app.workspace.image.show'): array
    {
        $ids = TenantContext::current()['ids'];

        if ($ids === []) {
            return [];
        }

        try {
            $rows = DB::table('tenants')
                ->whereIn('id', $ids)
                ->whereNotNull('image_path')
                ->pluck('image_path', 'id');
        } catch (Throwable $e) {
            return [];
        }

        $urls = [];

        foreach ($rows as $id => $path) {
            $url = WorkspaceImage::urlFor((int) $id, is_string($path) ? $path : null, $route);

            if ($url !== null) {
                $urls[(int) $id] = $url;
            }
        }

        return $urls;
    }

    /**
     * Whether there is more than one, which is when a page has to say which.
     *
     * A person in one workspace has nothing to distinguish, and a chip on
     * every card naming the only workspace there is would be noise on every
     * screen for the commonest kind of account.
     *
     * @param array<int, string> $names What {@see names()} answered.
     * @return bool
     */
    public static function several(array $names): bool
    {
        return count($names) > 1;
    }
}
