<?php

namespace App\Jobs;

use App\Jobs\BaseJob;
use App\Jobs\Middleware\ActsInTenants;
use App\Models\Attachment;
use App\Services\AttachmentDocumentConverter;
use Illuminate\Support\Facades\DB;

/**
 * Convert one uploaded document to a PDF before anybody asks to see it.
 *
 * ⚠️ AN OPTIMISATION, NOT A DEPENDENCY. The preview route converts on demand
 * and is correct with this job never running — a stopped queue, a worker behind,
 * an instance with no LibreOffice. All this does is move the seconds LibreOffice
 * takes off the reader's first click and onto the upload they were already
 * waiting through. Nothing may be written that assumes the cache exists.
 *
 * ⚠️ NO ACCESS CHECK, and none belongs here. It reads a file this application
 * already stored and writes a PDF beside it; it sends nothing to anybody and
 * shows nothing to anybody. The gate is on the route that serves the result.
 *
 * @package App\Jobs
 */
class ConvertAttachmentToPdf extends BaseJob
{
    /** @var string */
    public $queue = 'default';

    /**
     * ⚠️ ONE ATTEMPT. A document LibreOffice refused once it will refuse three
     * times, and the failure this retries against — a converter that is not
     * installed — is permanent on that instance. The preview route converts on
     * demand anyway, so a lost warm-up costs a reader some seconds, not a file.
     *
     * @var int
     */
    public $tries = 1;

    /**
     * Longer than the converter's own timeout, so the process is killed by the
     * limit that can explain itself rather than by the queue worker.
     *
     * @var int
     */
    public $timeout = 120;

    /**
     * @param int $attachmentId
     */
    public function __construct(private int $attachmentId)
    {
    }

    /**
     * Read in the attachment's own workspace — see {@see ActsInTenants}.
     *
     * ⚠️ THE TENANT COMES FROM THE ROW, over the reporting role: under the
     * application role the row is invisible until a context exists, which is
     * the very thing being chosen. A row that is gone answers 0, which sees
     * nothing, and handle() then finds no attachment.
     *
     * @return array<int, object>
     */
    public function middleware(): array
    {
        $tenantId = DB::connection('pgsql_reporting')
            ->table('attachments')
            ->where('id', $this->attachmentId)
            ->value('tenant_id');

        return [ActsInTenants::forTenant((int) $tenantId)];
    }

    /**
     * @param AttachmentDocumentConverter $converter
     * @return void
     */
    public function handle(AttachmentDocumentConverter $converter): void
    {
        $attachment = Attachment::find($this->attachmentId);

        if ($attachment === null) {
            return;
        }

        // The return value is deliberately ignored: null means "no preview for
        // this one", which the route will report as a 404 when somebody asks.
        // There is nothing for a queue to do about it.
        $converter->pdfFor($attachment);
    }
}
