<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\System\AppInstalls;
use App\Support\Formatter;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

/**
 * System › Desktop app and System › Mobile app: who has each app signed in,
 * on which build, and when it last reached the server.
 *
 * See {@see AppInstalls} for what counts as an install.
 */
class SystemAppsController extends Controller
{
    use RendersSystemScreen;

    public function __construct(private readonly AppInstalls $installs)
    {
    }

    /**
     * GET /system/apps/{kind}
     */
    public function show(Request $request, string $kind): InertiaResponse
    {
        $stats = $this->installs->stats($kind);
        $page = $this->installs->page($kind, $request->query('page'));
        $mobile = $kind === 'mobile';
        $number = static fn (int $n): string => Formatter::number((float) $n, 0);

        $cards = [
            ['label' => __('app.system_apps_installs'), 'value' => $number($stats['installs'])],
            ['label' => __('app.system_apps_active_week'), 'value' => $number($stats['week'])],
            ['label' => __('app.system_apps_active_month'), 'value' => $number($stats['month'])],
        ];
        if ($mobile) {
            foreach (['ios', 'android'] as $app) {
                $cards[] = ['label' => self::appLabel($app), 'value' => $number($stats['byApp'][$app] ?? 0)];
            }
        }

        $versions = array_map(static fn (array $row): array => [
            'app' => self::appLabel($row['app']),
            'version' => $row['version'],
            'installs' => $number($row['installs']),
            'lastSeen' => $row['last_seen'] === null ? '—' : Formatter::date($row['last_seen'], true),
        ], $this->installs->versions($kind));

        $rows = array_map(static fn (array $row): array => [
            'id' => $row['id'],
            'person' => $row['person'],
            'email' => $row['email'],
            'href' => '/system/users/' . $row['user_id'],
            'device' => $row['device'],
            'app' => self::appLabel($row['app']),
            'version' => $row['version'],
            'created' => $row['created'] === null ? '—' : Formatter::date($row['created']),
            'lastUsed' => $row['last_used'] === null ? '—' : Formatter::date($row['last_used'], true),
        ], $page['rows']);

        $title = __($mobile ? 'app.system_apps_mobile' : 'app.system_apps_desktop');

        return $this->systemScreen($request, 'System/Apps', $title, [
            'kind' => $kind,
            'cards' => $cards,
            'versions' => $versions,
            'installs' => $rows,
            'showApp' => $mobile,
            'countChip' => trans_choice('app.system_apps_count', $stats['installs'], ['count' => $number($stats['installs'])]),
            'pager' => $page['pager']->props('/system/apps/' . $kind, []),
            'labels' => [
                'intro' => __('app.system_apps_intro'),
                'versions' => __('app.system_apps_versions'),
                'installs' => __('app.system_apps_installs'),
                'colApp' => __('app.system_apps_col_app'),
                'colVersion' => __('app.system_apps_col_version'),
                'colInstalls' => __('app.system_apps_installs'),
                'colPerson' => __('app.system_apps_col_person'),
                'colDevice' => __('app.system_apps_col_device'),
                'colSignedIn' => __('app.system_apps_col_signed_in'),
                'colLastSeen' => __('app.system_apps_col_last_seen'),
                'none' => __('app.system_apps_none'),
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /** "Desktop", "iOS", "Android" — the word a `client_app` is shown as. */
    public static function appLabel(string $app): string
    {
        return __('app.system_apps_app_' . $app);
    }
}
