<?php

/**
 * Publishing one board to the web, and taking it down again.
 *
 * The signed-in half of the feature whose other half is
 * {@see PublicSpaceController}. Three writes — publish (which is also edit),
 * re-issue the address, revoke — and every one of them decided by
 * {@see \App\Services\SpacePublication}, which asks for the board's OWNER
 * rather than an editor and refuses a personal board outright.
 *
 * ⚠️ POST FOR ALL THREE, INCLUDING THE REVOKE, which is this product's own
 * shape — see `/spaces/{space}/delete` beside these routes. A state-changing
 * GET is a one-click attack by construction, and taking a board off the web
 * with a prefetch would be a quiet one.
 *
 * ⚠️ ITS OWN CONTROLLER, NOT A CORNER OF SpaceSettingsController. That file is
 * membership, teams, sections, labels, fields and tabs — everything that shapes
 * a board for the people already inside it. This is the one screen that decides
 * whether anybody OUTSIDE can read it, and the reasoning belongs where somebody
 * looking for it will find it.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Concerns\ReadsScalarRequestInput;
use App\Models\PublishedSpace;
use App\Services\SpacePublication;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SpacePublishController extends Controller
{
    use ResolvesTaskAccess;
    use ReadsScalarRequestInput;

    /**
     * @param SpacePublication $publications
     */
    public function __construct(private readonly SpacePublication $publications)
    {
    }

    /**
     * The board's existing publication, address included, or null.
     *
     * GET /api/v1/spaces/{space}/publication
     *
     * ⚠️ THE OWNER ONLY, `no-store`, and the route is not `idempotent`: the
     * address is a standing read key, so nothing retains or logs this body.
     *
     * @param int $space
     * @return JsonResponse
     */
    public function show(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $published = $this->publications->forSpace((int) $found->id, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['publication' => $published === null ? null : self::payload($published)])
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * Publish this board, or change how it is published.
     *
     * POST /spaces/{space}/publish
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function store(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $published = $this->publications->publish((int) $found->id, $this->adminId(), [
                'view' => $this->scalarInput($request, 'view'),
                'title' => $this->scalarInput($request, 'title'),
                'show_assignees' => $request->boolean('show_assignees'),
                'show_completed' => $request->boolean('show_completed'),
                // ⚠️ THE PASSPHRASE IS READ ONLY WHERE IT WAS SENT, and the
                // service treats absent as "leave it alone". A form that posted
                // an empty box on every save would unlock a board every time
                // somebody changed its title.
                'passphrase' => $request->has('passphrase') ? $this->scalarInput($request, 'passphrase') : null,
                'clear_passphrase' => $request->boolean('clear_passphrase'),
            ]);
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->writeFailed($e);
        }

        return $this->withAddress($published);
    }

    /**
     * Issue a new address, killing the one that leaked.
     *
     * POST /spaces/{space}/publish/regenerate
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function regenerate(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $published = $this->publications->regenerate((int) $found->id, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->writeFailed($e);
        }

        return $this->withAddress($published);
    }

    /**
     * Take it off the web.
     *
     * POST /spaces/{space}/publish/delete
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function destroy(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->publications->revoke((int) $found->id, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (QueryException $e) {
            return $this->writeFailed($e);
        }

        return $this->ok(['publication' => null]);
    }

    /**
     * A write's answer carrying the board's address.
     *
     * ⚠️ UNRETAINED (A5): the address is a standing read key, so the
     * idempotency store keeps the verdict and never this body. The header is
     * read only by `IdempotentWrite`, which only the `/api/v1` mounts carry.
     *
     * @param PublishedSpace $published
     * @return JsonResponse
     */
    private function withAddress(PublishedSpace $published): JsonResponse
    {
        return $this->ok(['publication' => self::payload($published)])
            ->header(\App\Http\Middleware\IdempotentWrite::UNRETAIN_HEADER, '1');
    }

    /**
     * A write that met a schema this instance does not have yet, or a race.
     *
     * ⚠️ THE READS DEGRADE SILENTLY, THE WRITES SAY SO — the rule
     * SavedViewController::tableNotReady() states, and this endpoint had only
     * the first half of it. Between a deploy's checkout and its migrate, and on
     * the unique index when two owners press Publish at the same moment
     * (`published_spaces` allows one row per board), the reader was getting a
     * white screen where the product has a perfectly good sentence. The failure
     * is still report()ed, because a failed migration must stay loud in the
     * log.
     *
     * @param QueryException $e
     * @return JsonResponse
     */
    private function writeFailed(QueryException $e): JsonResponse
    {
        report($e);

        return response()->json([
            'success' => false,
            'error' => __('app.publish_write_failed'),
        ], 500);
    }

    /**
     * What the settings pane is told about a publication.
     *
     * ⚠️ THE TOKEN IS NEVER A FIELD OF ITS OWN, only the finished address. The
     * model hides the column from array and JSON for the same reason
     * {@see \App\Models\CalendarFeed} does; this is the one place that
     * assembles it, deliberately, so nothing can leak it by handing the row to
     * `json_encode()`.
     *
     * ⚠️ AND THE PASSPHRASE IS A BOOLEAN. Whether a board is locked is
     * something the pane must draw; what it is locked with is not readable by
     * anybody, including the person who set it.
     *
     * @param PublishedSpace $published
     * @return array<string, mixed>
     */
    public static function payload(PublishedSpace $published): array
    {
        return [
            'url' => self::addressOf($published),
            'view' => (string) $published->view,
            'title' => $published->title,
            'showAssignees' => (bool) $published->show_assignees,
            'showCompleted' => (bool) $published->show_completed,
            'locked' => $published->isLocked(),
            'lastViewedAt' => $published->last_viewed_at?->toIso8601String(),
        ];
    }

    /**
     * The address a publisher copies.
     *
     * ⚠️ THE APPLICATION HOST BY NAME, NOT `getFullUrl()` ALONE. That helper
     * answers from `APP_URL`, which is one of the two names this product is
     * served from — and a published board on the SIGN-IN host is the one thing
     * the split exists to prevent: `piju.app` is where passwords are typed and
     * where nobody's task titles are rendered. `RouteByHost` would send the
     * request across anyway (`/p` is on neither allowlist), so the wrong answer
     * here is a working link that teaches people the wrong hostname — which is
     * worse than a broken one, because nothing reports it.
     *
     * ⚠️ AND `getFullUrl()` IS STILL THE FALLBACK. The split is off unless BOTH
     * hosts are set — local, CI and previews serve everything from one name —
     * and there the request's own origin is the only truth there is.
     *
     * @param PublishedSpace $published
     * @return string
     */
    private static function addressOf(PublishedSpace $published): string
    {
        $appHost = (string) config('piju.hosts.app', '');
        $authHost = (string) config('piju.hosts.auth', '');

        if ($appHost !== '' && $authHost !== '') {
            return 'https://' . $appHost . $published->publicPath();
        }

        return getFullUrl($published->publicPath());
    }
}
