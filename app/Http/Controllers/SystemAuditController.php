<?php

/**
 * System › Audit: what a superadmin did, and to whom.
 *
 * ⚠️ IT READS OVER `pgsql_reporting`, WHICH CANNOT WRITE — {@see \App\Services\SystemAudit::page()}
 * says why the guarantee is worth having on this table above every other. The
 * page has no verbs at all: there is nothing to edit, nothing to acknowledge
 * and nothing to delete, which is the whole of its design.
 *
 * ⚠️ AND IT WALKS BY ID WHERE THE REST OF THE SECTION PAGES BY OFFSET. Those
 * lists are the current state of something and an offset is the right shape for
 * them; this one is a RECORD, so an entry written between two page loads must
 * neither be skipped nor repeated — which only a keyset over a unique monotonic
 * column can promise. {@see \App\Services\SystemAudit::PER_PAGE}.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\SystemAudit;
use App\Support\Formatter;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class SystemAuditController extends Controller
{
    use RendersSystemScreen;

    public function __construct(private readonly SystemAudit $audit)
    {
    }

    /**
     * GET /system/audit
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        // Guarded rather than cast — `?action[]=` hands `query()` an array, and
        // `(string)` on one is the literal "Array" plus a warning. The same
        // rule every other page in this section states for its search box.
        $asked = $request->query('action');
        $action = is_string($asked) && in_array($asked, SystemAudit::ACTIONS, true) ? $asked : null;

        $asked = $request->query('before');
        $before = is_string($asked) && ctype_digit($asked) ? (int) $asked : null;

        $page = $this->audit->page($action, $before);
        $entries = array_map(static fn (array $entry): array => self::entryProps($entry), $page['entries']);
        $older = $page['older'];

        return $this->systemScreen($request, 'System/Audit', __('app.system_audit'), [
            'entries' => $entries,
            'actions' => array_map(static fn (string $value): array => [
                'value' => $value,
                'label' => __('app.system_audit_action_' . str_replace('.', '_', $value)),
            ], SystemAudit::ACTIONS),
            'action' => $action,
            // ⚠️ THE FIRST PAGE IS THE ONE WITH NO `before`, and the link back
            // to it has to survive a filter — a reader who has walked six pages
            // into `user.erase` wants the top of THAT, not the top of
            // everything.
            'topUrl' => $before === null ? null : '/system/audit' . ($action === null ? '' : '?' . http_build_query(['action' => $action])),
            'olderUrl' => $older === null ? null : '/system/audit?' . http_build_query(array_filter(['action' => $action, 'before' => $older])),
            'count' => count($entries),
            'countChip' => trans_choice('app.system_audit_count', count($entries), ['count' => count($entries)]),
            'labels' => [
                'intro' => __('app.system_audit_intro'),
                'filter' => __('app.system_audit_filter'),
                'filterAll' => __('app.system_audit_filter_all'),
                'colWhen' => __('app.system_audit_col_when'),
                'colWho' => __('app.system_audit_col_who'),
                'colAct' => __('app.system_audit_col_act'),
                'colSubject' => __('app.system_audit_col_subject'),
                'colDetails' => __('app.system_audit_col_details'),
                'console' => __('app.system_audit_console'),
                'newest' => __('app.system_audit_newest'),
                'older' => __('app.system_audit_older'),
                'none' => __('app.system_audit_none'),
            ],
        ]);
    }

    /**
     * One log entry, in the shape `AuditView.tsx` draws — subject link, `#id`
     * fragment and detail chips all decided here, exactly as
     * `audit.blade.php` decided them.
     *
     * ⚠️ A LINK IS A PROMISE THE PAGE CAN ANSWER, so `href` is null wherever
     * the Blade page declined to draw one — see {@see \App\Services\SystemAudit::page()}
     * for why half these rows name a board or account that no longer exists.
     *
     * ⚠️ `details` KEYS ARE NEVER TRANSLATED, deliberately — see this file's
     * own docblock and the Blade partial it replaces.
     *
     * @param array<string, mixed> $entry One row of {@see SystemAudit::page()}.
     * @return array<string, mixed>
     */
    private static function entryProps(array $entry): array
    {
        $label = null;
        $href = null;

        if ($entry['subject_type'] === SystemAudit::USER && $entry['subject_user_id'] !== null) {
            $label = $entry['subject_label'] ?? (string) $entry['subject_user_id'];
            $href = '/system/users/' . $entry['subject_user_id'];
        } elseif ($entry['subject_type'] === SystemAudit::WORKSPACE && $entry['subject_id'] !== null) {
            $label = $entry['subject_label'] ?? (string) $entry['subject_id'];
            $href = '/system/workspaces/' . $entry['subject_id'];
        } elseif ($entry['subject_label'] !== null) {
            $label = $entry['subject_label'];
        }

        $id = $entry['subject_user_id'] !== null
            ? '#' . $entry['subject_user_id']
            : ($entry['subject_id'] !== null ? '#' . $entry['subject_id'] : null);

        $details = [];

        foreach ($entry['details'] as $key => $value) {
            if ($value === null || $value === [] || $value === '') {
                continue;
            }

            $details[] = [
                'key' => (string) $key,
                'value' => is_array($value)
                    ? implode(', ', $value)
                    : (is_bool($value) ? ($value ? 'true' : 'false') : (string) $value),
            ];
        }

        return [
            'id' => $entry['id'],
            'at' => Formatter::date($entry['at'], true),
            'actor' => $entry['actor'],
            'actionLabel' => __('app.system_audit_action_' . str_replace('.', '_', $entry['action'])),
            'subject' => [
                'label' => $label,
                'href' => $href,
                'id' => $id,
                'typeLabel' => __('app.system_audit_subject_' . $entry['subject_type']),
            ],
            'details' => $details,
        ];
    }
}
