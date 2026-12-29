<?php

/**
 * System › Bugs: bug reports and feature suggestions from signed-in people,
 * and the verbs for them — resolve, archive, delete.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WRITTEN ON THE DEFAULT CONNECTION — see
 * {@see \App\Services\BugReports\BugReportService}. The table has no policies,
 * so the application connection would answer the list perfectly well; the
 * reporting role is asked because a page that renders the queue and holds a
 * connection able to edit it is one refactor away from doing so.
 *
 * ⚠️ ATTACHMENTS STREAM FROM THE PRIVATE DISK, never from `public/`. The
 * download route sits in the superadmin group, the way waiver proofs do.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Models\BugReport;
use App\Services\BugReports\BugReportService;
use App\Services\SystemAudit;
use App\Support\Formatter;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class SystemBugReportsController extends Controller
{
    use RendersSystemScreen;

    public function __construct(
        private readonly BugReportService $reports,
        private readonly SystemAudit $audit,
    ) {
    }

    /**
     * GET /system/bugs
     */
    public function show(Request $request): InertiaResponse
    {
        $asked = $request->query('status');
        $status = is_string($asked) && in_array($asked, BugReport::STATUSES, true) ? $asked : null;

        $askedPage = $request->query('page');
        $pageNumber = is_string($askedPage) && ctype_digit($askedPage) ? (int) $askedPage : 1;

        $askedKind = $request->query('kind');
        $kind = is_string($askedKind) && in_array($askedKind, BugReport::KINDS, true) ? $askedKind : null;

        $page = $this->reports->page($status, $pageNumber, $kind);
        $pager = $page['pager'];
        $openCount = $page['openCount'];

        $reports = array_map(
            fn (BugReport $report): array => $this->listProps($report),
            $page['reports'],
        );

        return $this->systemScreen($request, 'System/BugReports', __('app.system_bugs'), [
            'reports' => $reports,
            'status' => $status,
            'statuses' => [
                ['value' => BugReport::STATUS_OPEN, 'label' => __('app.system_bugs_status_open')],
                ['value' => BugReport::STATUS_RESOLVED, 'label' => __('app.system_bugs_status_resolved')],
                ['value' => BugReport::STATUS_ARCHIVED, 'label' => __('app.system_bugs_status_archived')],
            ],
            'kind' => $kind,
            'kinds' => [
                ['value' => BugReport::KIND_BUG, 'label' => __('app.system_bugs_kind_bug')],
                ['value' => BugReport::KIND_FEATURE, 'label' => __('app.system_bugs_kind_feature')],
            ],
            'countChip' => trans_choice('app.system_bugs_open_count', $openCount, ['count' => $openCount]),
            'pager' => $pager->props('/system/bugs', ['status' => $status, 'kind' => $kind]),
            'labels' => [
                'intro' => __('app.system_bugs_intro'),
                'filter' => __('app.system_bugs_filter'),
                'filterAll' => __('app.system_bugs_filter_all'),
                'kindFilter' => __('app.system_bugs_kind_filter'),
                'kindAll' => __('app.system_bugs_kind_all'),
                'colKind' => __('app.system_bugs_col_kind'),
                'colTitle' => __('app.system_bugs_col_title'),
                'colSeverity' => __('app.system_bugs_col_severity'),
                'colStatus' => __('app.system_bugs_col_status'),
                'colReporter' => __('app.system_bugs_col_reporter'),
                'colWorkspace' => __('app.system_bugs_col_workspace'),
                'colWhen' => __('app.system_bugs_col_when'),
                'none' => __('app.system_bugs_none'),
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /**
     * GET /system/bugs/{id}
     */
    public function showOne(Request $request, int $id): InertiaResponse
    {
        $report = BugReport::query()->find($id);

        if ($report === null) {
            throw new NotFoundHttpException();
        }

        $attachments = [];
        foreach (array_values($report->attachments ?? []) as $index => $meta) {
            if (!is_array($meta)) {
                continue;
            }

            $attachments[] = [
                'name' => (string) ($meta['name'] ?? 'attachment'),
                'size' => self::fileSizeLabel((int) ($meta['size'] ?? 0)),
                'url' => url('/system/bugs/' . $report->id . '/attachments/' . $index),
            ];
        }

        $open = $report->status === BugReport::STATUS_OPEN;

        return $this->systemScreen($request, 'System/BugReport', __('app.system_bugs'), [
            'report' => [
                'id' => $report->id,
                'title' => $report->title,
                'description' => $report->description,
                'kindLabel' => __('app.system_bugs_kind_' . $report->kind),
                'severityLabel' => self::severityLabel($report),
                'statusLabel' => __('app.system_bugs_status_' . $report->status),
                'reporter' => $report->reporter_name ?: $report->reporter_email,
                'email' => $report->reporter_email,
                'workspace' => $report->workspace_label,
                'pageUrl' => $report->page_url,
                'pageTitle' => $report->page_title,
                'routeName' => $report->route_name,
                'viewport' => $report->viewport,
                'userAgent' => $report->user_agent,
                'locale' => $report->locale,
                'ip' => $report->ip_address,
                'at' => Formatter::date($report->created_at, true),
                'resolvedAt' => $report->resolved_at !== null
                    ? Formatter::date($report->resolved_at, true)
                    : null,
                'attachments' => $attachments,
                'open' => $open,
                'resolveUrl' => $open ? url('/system/bugs/' . $report->id . '/resolve') : null,
                'archiveUrl' => $report->status !== BugReport::STATUS_ARCHIVED
                    ? url('/system/bugs/' . $report->id . '/archive')
                    : null,
                'deleteUrl' => url('/system/bugs/' . $report->id),
                'back' => url('/system/bugs'),
            ],
            'labels' => [
                'back' => __('app.system_bugs_back'),
                'description' => __('app.system_bugs_field_description'),
                'context' => __('app.system_bugs_field_context'),
                'reporter' => __('app.system_bugs_col_reporter'),
                'attachments' => __('app.system_bugs_field_attachments'),
                'noAttachments' => __('app.system_bugs_attachments_none'),
                'resolve' => __('app.system_bugs_resolve'),
                'archive' => __('app.system_bugs_archive'),
                'delete' => __('app.system_bugs_delete'),
                'deleteBody' => __('app.system_bugs_delete_body'),
                'cancel' => __('app.system_bugs_cancel'),
                'resolvedAt' => __('app.system_bugs_resolved'),
                'contextPage' => __('app.system_bugs_field_page_url'),
                'contextPageTitle' => __('app.system_bugs_field_page_title'),
                'contextRoute' => __('app.system_bugs_field_route'),
                'contextBrowser' => __('app.system_bugs_field_user_agent'),
                'contextViewport' => __('app.system_bugs_field_viewport'),
                'contextLocale' => __('app.system_bugs_field_locale'),
                'contextIp' => __('app.system_bugs_field_ip'),
                'contextReceived' => __('app.system_bugs_col_when'),
                'download' => __('app.system_bugs_download'),
                'email' => __('app.system_bugs_field_email'),
                'workspace' => __('app.system_bugs_col_workspace'),
            ],
        ]);
    }

    /**
     * POST /system/bugs/{id}/resolve
     */
    public function resolve(int $id): RedirectResponse
    {
        $report = BugReport::query()->find($id);

        if ($report === null) {
            throw new NotFoundHttpException();
        }

        $actor = Auth::user();
        if ($actor === null) {
            abort(401);
        }

        $this->reports->resolve($report, $actor);

        $this->setFlashMessage(__('app.system_bugs_resolved_flash'), 'success');

        return redirect('/system/bugs/' . $id);
    }

    /**
     * POST /system/bugs/{id}/archive
     */
    public function archive(int $id): RedirectResponse
    {
        $report = BugReport::query()->find($id);

        if ($report === null) {
            throw new NotFoundHttpException();
        }

        $this->reports->archive($report);
        $this->audit->product(SystemAudit::BUG_ARCHIVED, $report->title, ['id' => $id]);

        $this->setFlashMessage(__('app.system_bugs_archived_flash'), 'success');

        return redirect('/system/bugs');
    }

    /**
     * DELETE /system/bugs/{id}
     */
    public function destroy(int $id): RedirectResponse
    {
        $report = BugReport::query()->find($id);

        if ($report === null) {
            throw new NotFoundHttpException();
        }

        $this->reports->delete($report);
        $this->audit->product(SystemAudit::BUG_DELETED, $report->title, ['id' => $id]);

        $this->setFlashMessage(__('app.system_bugs_deleted_flash'), 'success');

        return redirect('/system/bugs');
    }

    /**
     * GET /system/bugs/{id}/attachments/{index}
     */
    public function attachment(int $id, int $index): StreamedResponse
    {
        $report = BugReport::query()->find($id);

        if ($report === null) {
            throw new NotFoundHttpException();
        }

        return $this->reports->attachmentStream($report, $index);
    }

    /**
     * A feature suggestion has no severity.
     */
    private static function severityLabel(BugReport $report): ?string
    {
        return $report->severity === null ? null : __('bugreport.severity_' . $report->severity);
    }

    /**
     * A short size label for an attachment chip — finished here so Tier A
     * never formats a number.
     */
    private static function fileSizeLabel(int $bytes): string
    {
        if ($bytes < 1024) {
            return $bytes . ' B';
        }

        if ($bytes < 1024 * 1024) {
            return Formatter::number($bytes / 1024, 0) . ' KB';
        }

        return Formatter::number($bytes / (1024 * 1024), 1) . ' MB';
    }

    /**
     * @param BugReport $report
     * @return array<string, mixed>
     */
    private function listProps(BugReport $report): array
    {
        return [
            'id' => $report->id,
            'title' => $report->title,
            'kindLabel' => __('app.system_bugs_kind_' . $report->kind),
            'severityLabel' => self::severityLabel($report),
            'statusLabel' => __('app.system_bugs_status_' . $report->status),
            'reporter' => $report->reporter_name ?: $report->reporter_email,
            'workspace' => $report->workspace_label,
            'at' => Formatter::date($report->created_at, true),
            'href' => url('/system/bugs/' . $report->id),
        ];
    }
}
