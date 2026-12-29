<?php

namespace App\Services\BugReports;

use App\Models\BugReport;
use App\Models\User;
use App\Notifications\BugReportSubmitted;
use App\Services\System\Pager;
use App\Support\Locales;
use App\Services\PersonName;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Submit, list, resolve, archive, delete and serve bug reports and feature
 * suggestions.
 *
 * ⚠️ THE TABLE IS UNPROTECTED ON PURPOSE — see the migration and
 * `Rls::UNPROTECTED`. Reads go over `pgsql_reporting` (cannot write); writes
 * stay on the default connection. The same split SystemAudit uses for the
 * guarantee that a page holding a write-capable connection is one refactor
 * away from editing the queue.
 *
 * ⚠️ ATTACHMENTS LIVE ON THE PRIVATE `local` DISK under `bug-reports/{id}/`,
 * never in `public/`. The download route streams them to superadmins only.
 */
final class BugReportService
{
    public const MAX_FILES = 3;

    public const MAX_FILE_MB = 5;

    public const DISK = 'local';

    /** @var list<string> */
    private const ALLOWED_EXTENSIONS = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'pdf', 'txt', 'log'];

    /** @var list<string> */
    private const ALLOWED_MIMES = [
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'application/pdf',
        'text/plain',
    ];

    /**
     * Accept a report from a signed-in person and mail every superadmin.
     *
     * @param User $reporter
     * @param array<string, mixed> $input
     * @param array<int, UploadedFile> $files
     * @param Request $request
     * @return BugReport
     *
     * @throws ValidationException
     */
    public function submit(User $reporter, array $input, array $files, Request $request): BugReport
    {
        $validated = Validator::make(
            array_merge($input, ['attachments' => $files]),
            [
                'title' => ['required', 'string', 'max:200'],
                'description' => ['required', 'string', 'max:5000'],
                'kind' => ['nullable', 'string', Rule::in(BugReport::KINDS)],
                'severity' => ['nullable', 'required_unless:kind,' . BugReport::KIND_FEATURE, 'string', Rule::in(BugReport::SEVERITIES)],
                'page_url' => ['nullable', 'string', 'max:2000'],
                'page_title' => ['nullable', 'string', 'max:255'],
                'route_name' => ['nullable', 'string', 'max:255'],
                'viewport' => ['nullable', 'string', 'max:32'],
                'attachments' => ['nullable', 'array', 'max:' . self::MAX_FILES],
                'attachments.*' => [
                    'file',
                    'max:' . (self::MAX_FILE_MB * 1024),
                    'mimes:' . implode(',', self::ALLOWED_EXTENSIONS),
                ],
            ],
            [
                'title.required' => __('bugreport.error_title_required'),
                'description.required' => __('bugreport.error_description_required'),
                'attachments.max' => __('bugreport.error_too_many_files', ['count' => self::MAX_FILES]),
                'attachments.*.max' => __('bugreport.error_file_too_large', ['size' => self::MAX_FILE_MB]),
                'attachments.*.mimes' => __('bugreport.error_file_type'),
            ],
        )->validate();

        $workspaceId = TenantContext::active();
        $workspaceLabel = null;

        if ($workspaceId > 0) {
            $name = DB::table('tenants')->where('id', $workspaceId)->value('name');
            $workspaceLabel = is_string($name) && $name !== '' ? $name : null;
        }

        $kind = (string) ($validated['kind'] ?? BugReport::KIND_BUG);

        $report = new BugReport([
            'kind' => $kind,
            'title' => trim((string) $validated['title']),
            'description' => trim((string) $validated['description']),
            'severity' => $kind === BugReport::KIND_FEATURE ? null : (string) $validated['severity'],
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => (int) $reporter->getKey(),
            'reporter_email' => (string) $reporter->email,
            'reporter_name' => PersonName::of($reporter),
            'page_url' => self::nullableString($validated['page_url'] ?? null, 2000),
            'page_title' => self::nullableString($validated['page_title'] ?? null, 255),
            'route_name' => self::nullableString($validated['route_name'] ?? null, 255),
            'viewport' => self::nullableString($validated['viewport'] ?? null, 32),
            'user_agent' => self::nullableString($request->userAgent(), 2000),
            'locale' => self::nullableString(app()->getLocale(), 16),
            'ip_address' => self::nullableString($request->ip(), 45),
            'workspace_id' => $workspaceId > 0 ? $workspaceId : null,
            'workspace_label' => $workspaceLabel,
            'attachments' => [],
            'created_at' => now(),
        ]);
        $report->save();

        $stored = [];

        foreach (array_values($files) as $file) {
            if (!$file instanceof UploadedFile || !$file->isValid()) {
                continue;
            }

            $extension = strtolower((string) $file->getClientOriginalExtension());
            if ($extension === '' || !in_array($extension, self::ALLOWED_EXTENSIONS, true)) {
                $extension = 'bin';
            }

            $path = $file->storeAs(
                'bug-reports/' . $report->id,
                Str::uuid()->toString() . '.' . $extension,
                self::DISK,
            );

            if (!is_string($path) || $path === '') {
                continue;
            }

            $mime = (string) ($file->getMimeType() ?: 'application/octet-stream');
            if (!in_array($mime, self::ALLOWED_MIMES, true) && !str_starts_with($mime, 'text/')) {
                $mime = 'application/octet-stream';
            }

            $stored[] = [
                'path' => $path,
                'name' => mb_substr((string) $file->getClientOriginalName(), 0, 255),
                'size' => (int) $file->getSize(),
                'mime' => mb_substr($mime, 0, 127),
            ];
        }

        if ($stored !== []) {
            $report->attachments = $stored;
            $report->save();
        }

        $this->notifySuperadmins($report);

        return $report;
    }

    /**
     * One page of reports, newest first, with a total order on (created_at, id).
     *
     * @param string|null $status open|resolved|archived|null for all but archived
     * @param int $page
     * @param string|null $kind bug|feature|null for both
     * @return array{reports: list<BugReport>, pager: Pager, openCount: int}
     */
    public function page(?string $status, int $page, ?string $kind = null): array
    {
        $db = DB::connection(Reporting::CONNECTION);

        $openCount = (int) $db->table('bug_reports')
            ->where('status', BugReport::STATUS_OPEN)
            ->when($kind !== null && in_array($kind, BugReport::KINDS, true), fn ($q) => $q->where('kind', $kind))
            ->count();

        $base = $db->table('bug_reports');

        if ($status !== null && in_array($status, BugReport::STATUSES, true)) {
            $base->where('status', $status);
        } else {
            $base->where('status', '!=', BugReport::STATUS_ARCHIVED);
        }

        if ($kind !== null && in_array($kind, BugReport::KINDS, true)) {
            $base->where('kind', $kind);
        }

        $matched = (int) (clone $base)->count();
        $pager = Pager::from((string) $page, $matched);

        $rows = (clone $base)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->offset($pager->offset())
            ->limit($pager->perPage)
            ->get();

        // Hydrate through Eloquent on the reporting connection so jsonb casts
        // and datetime casts apply — `(array) $row` would leave attachments
        // as a JSON string.
        $reports = BugReport::on(Reporting::CONNECTION)
            ->whereIn('id', $rows->pluck('id')->all())
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get()
            ->all();

        return [
            'reports' => $reports,
            'pager' => $pager,
            'openCount' => $openCount,
        ];
    }

    /**
     * How many bug reports are still open — for System › Overview. Feature
     * suggestions are not counted: they wait, they are not broken.
     *
     * @return int
     */
    public function openCount(): int
    {
        return (int) DB::connection(Reporting::CONNECTION)
            ->table('bug_reports')
            ->where('status', BugReport::STATUS_OPEN)
            ->where('kind', BugReport::KIND_BUG)
            ->count();
    }

    /**
     * Mark a report resolved. Idempotent when already resolved.
     *
     * @param BugReport $report
     * @param User $actor
     * @return void
     */
    public function resolve(BugReport $report, User $actor): void
    {
        if ($report->status === BugReport::STATUS_RESOLVED) {
            return;
        }

        $report->status = BugReport::STATUS_RESOLVED;
        $report->resolved_at = now();
        $report->resolved_by_user_id = (int) $actor->getKey();
        $report->save();
    }

    /**
     * Take a report off the default list. Idempotent when already archived.
     */
    public function archive(BugReport $report): void
    {
        $report->status = BugReport::STATUS_ARCHIVED;
        $report->save();
    }

    /**
     * Delete a report and its files for good.
     */
    public function delete(BugReport $report): void
    {
        // Files first: a row left behind can be deleted again, orphaned
        // screenshots are found by nothing.
        if (!Storage::disk(self::DISK)->deleteDirectory('bug-reports/' . $report->id)) {
            throw new \RuntimeException('Could not delete the files of bug report ' . $report->id . '.');
        }

        $report->delete();
    }

    /**
     * Stream one attachment from the private disk.
     *
     * @param BugReport $report
     * @param int $index
     * @return StreamedResponse
     */
    public function attachmentStream(BugReport $report, int $index): StreamedResponse
    {
        $attachments = $report->attachments ?? [];

        if ($index < 0 || !isset($attachments[$index])) {
            throw new NotFoundHttpException();
        }

        $meta = $attachments[$index];
        $path = is_array($meta) ? (string) ($meta['path'] ?? '') : '';
        $name = is_array($meta) ? (string) ($meta['name'] ?? 'attachment') : 'attachment';
        $mime = is_array($meta) ? (string) ($meta['mime'] ?? 'application/octet-stream') : 'application/octet-stream';

        $disk = Storage::disk(self::DISK);

        if ($path === '' || !$disk->exists($path)) {
            throw new NotFoundHttpException();
        }

        return $disk->download($path, $name, [
            'Content-Type' => $mime,
        ]);
    }

    /**
     * @param BugReport $report
     * @return void
     */
    private function notifySuperadmins(BugReport $report): void
    {
        $admins = User::query()
            ->where('is_superadmin', true)
            ->where('is_active', true)
            ->get();

        foreach ($admins as $admin) {
            $userId = (int) $admin->getKey();
            $locale = Locales::forPersonOverReporting(
                is_string($admin->language_preference) ? $admin->language_preference : null,
                DefaultWorkspace::for($userId),
            );

            $admin->notify((new BugReportSubmitted($report))->locale($locale));
        }
    }

    /**
     * @param mixed $value
     * @param int $max
     * @return string|null
     */
    private static function nullableString(mixed $value, int $max): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $trimmed = trim($value);

        if ($trimmed === '') {
            return null;
        }

        return mb_substr($trimmed, 0, $max);
    }
}
