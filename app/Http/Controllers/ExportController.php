<?php

/**
 * Taking your data with you.
 *
 * ⚠️ TWO DOWNLOADS, TWO GATES. The personal export is the signed-in person's
 * own, from every workspace they belong to, and needs nothing but `auth`; the
 * workspace export names a workspace in the path, checked against the
 * membership list and then for the admin role — the two steps every write in
 * the workspace section takes. Both are GETs that write nothing, which is what
 * TaskRouteGuardTest demands of a GET.
 *
 * ⚠️ THROTTLED, BECAUSE EACH ONE IS A FULL READ. A personal export walks
 * every workspace the person is in; a workspace export walks every table of
 * one. The limits are on the routes, per person.
 *
 * ⚠️ THE PATHS AVOID `/account`. The settings dialog's capture listener
 * (`resources/js/web/settings/capture.ts`) intercepts every href carrying
 * that segment and opens it as a dialog tab, which is not what a
 * download link wants. `/export/personal` is drawn ON the Account tab and left
 * to the browser.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\DataExport;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ExportController extends Controller
{
    use ManagesWorkspace;
    use ResolvesTaskAccess;

    public function __construct(private readonly DataExport $export)
    {
    }

    /**
     * GET /export/personal
     */
    public function personal(): StreamedResponse
    {
        $data = $this->export->personal($this->adminId());

        return $this->json($data, 'piju-my-data-' . now()->toDateString() . '.json');
    }

    /**
     * GET /export/workspace/{tenant}?format=json|csv
     */
    public function workspace(Request $request, int $tenant): StreamedResponse|BinaryFileResponse
    {
        abort_unless(in_array($tenant, TenantContext::current()['ids'], true), 404);
        $this->assertAdminOf($tenant);

        $name = (string) (\Illuminate\Support\Facades\DB::table('tenants')->where('id', $tenant)->value('name') ?? 'workspace');
        $slug = trim((string) preg_replace('/[^A-Za-z0-9._-]+/', '-', $name), '-') ?: 'workspace';
        $stamp = now()->toDateString();

        if ($request->query('format') === 'csv') {
            $zip = $this->export->workspaceCsvZip($tenant);

            return response()
                ->download($zip, 'piju-' . $slug . '-' . $stamp . '.zip', ['Content-Type' => 'application/zip'])
                ->setPrivate()
                ->deleteFileAfterSend(true);
        }

        return $this->json($this->export->workspace($tenant), 'piju-' . $slug . '-' . $stamp . '.json');
    }

    /**
     * @param array<string, mixed> $data
     */
    private function json(array $data, string $filename): StreamedResponse
    {
        $body = (string) json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return response()->streamDownload(static function () use ($body): void {
            echo $body;
        }, $filename, ['Content-Type' => 'application/json; charset=UTF-8']);
    }
}
