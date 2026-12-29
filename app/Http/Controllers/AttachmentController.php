<?php

/**
 * Attachment Controller
 *
 * Uploading and serving files on tasks.
 *
 * ⚠️ SERVING IS THE DANGEROUS HALF. `TaskAttachmentService` gates storing but
 * deliberately not reading, so the download below has to check the owning
 * task's SPACE — not the Tasks module permission, and not a signed URL. That is
 * leak surface #5: module-level access to a private space's file is exactly the
 * disclosure the space exists to prevent.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Attachment;
use App\Models\Note;
use App\Services\AttachmentArchiveLister;
use App\Services\AttachmentDocumentConverter;
use App\Services\AttachmentPreview;
use App\Services\Markdown\ProseContext;
use App\Services\TaskAccessDenied;
use App\Services\TaskAttachmentService;
use App\Services\TaskMarkdown;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class AttachmentController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * How much Markdown this route will render — `web/filePreview.ts`'s own
     * `TEXT_MAX_BYTES`, restated on the server for the reason its comment
     * gives about the characters: over half a megabyte the layout costs more
     * than the reading is worth, and a download that works is the better
     * answer.
     */
    private const MARKDOWN_MAX_BYTES = 512 * 1024;

    /**
     * @param TaskAttachmentService $attachments
     * @param AttachmentDocumentConverter $converter
     * @param AttachmentArchiveLister $archives
     */
    public function __construct(
        private readonly TaskAttachmentService $attachments,
        private readonly AttachmentDocumentConverter $converter,
        private readonly AttachmentArchiveLister $archives
    ) {
    }

    /**
     * Attach a file to a task.
     *
     * POST /tasks/items/{task}/attachments
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function store(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);
        $file = $request->file('file');

        if ($file === null || !$file->isValid()) {
            return response()->json(['success' => false, 'error' => __('app.attachment_missing')], 422);
        }

        try {
            $attachment = $this->attachments->store($found, $file, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (RuntimeException $e) {
            return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
        }

        return $this->ok([
            'attachment_id' => (int) $attachment->id,
            'original_name' => $attachment->original_name,
        ]);
    }

    /**
     * Put a file in a note — the editor links or inlines what comes back.
     *
     * POST /notes/{note}/attachments
     *
     * @param Request $request
     * @param int $note
     * @return JsonResponse
     */
    public function storeOnNote(Request $request, int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);
        $file = $request->file('file');

        if ($file === null || !$file->isValid()) {
            return response()->json(['success' => false, 'error' => __('app.attachment_missing')], 422);
        }

        try {
            $attachment = $this->attachments->storeOnNote($found, $file, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (RuntimeException $e) {
            return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
        }

        return $this->ok([
            'attachment_id' => (int) $attachment->id,
            'original_name' => $attachment->original_name,
        ]);
    }

    /**
     * A note the signed-in admin may read, or a 404 — the workspace follows it.
     *
     * @param int $noteId
     * @return Note
     * @throws NotFoundHttpException
     */
    private function findNoteOr404(int $noteId): Note
    {
        $note = Note::visibleTo($this->adminId())->find($noteId);

        if ($note === null) {
            throw new NotFoundHttpException();
        }

        TenantContext::actIn((int) $note->tenant_id);

        return $note;
    }

    /**
     * Stream an attachment.
     *
     * GET /tasks/attachments/{attachment}
     *
     * ⚠️ Scoped through `Attachment::visibleTo()`, which resolves the
     * owning task's space. An attachment the admin may not read is a 404 and
     * never a 403 — the file's existence is itself the disclosure.
     *
     * @param int $attachment
     * @return BinaryFileResponse
     * @throws NotFoundHttpException
     */
    public function download(int $attachment): BinaryFileResponse
    {
        $found = $this->attachments->readableBy($attachment, $this->adminId());

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        return response()->download($this->attachments->absolutePath($found), (string) $found->original_name)->setPrivate();
    }

    /**
     * Show an attachment in the browser instead of saving it.
     *
     * GET /tasks/attachments/{attachment}/preview
     *
     * ⚠️ THE SAME 404 RULE AS download(), plus a second gate: only the types
     * {@see AttachmentPreview} names may be served inline at all. A document or
     * a spreadsheet is not served at all — {@see AttachmentDocumentConverter}
     * makes a PDF from it and that is what goes out. Inline means
     * the browser treats the bytes as a document on THIS origin — so an HTML
     * file, or an SVG, would be script running as this application with this
     * admin's session. Everything else keeps its download response, which
     * cannot execute.
     *
     * The headers are the other half of that:
     *  - `nosniff` stops a browser overruling the Content-Type we chose from
     *    the file's name by guessing from its bytes.
     *  - `X-Frame-Options: SAMEORIGIN` is set HERE because the global
     *    SecurityHeaders default is DENY, and DENY blocks our own lightbox
     *    iframe. Stated explicitly so the middleware leaves it alone.
     *  - The CSP is per kind — see {@see self::policyFor()}.
     *
     * ⚠️ THE UNION IS NOT `Symfony\...\Response`, which would say the same
     * thing more simply. PHPStan in this project cannot discover that class —
     * it resolves BinaryFileResponse and HeaderUtils from the same namespace
     * and not that one — so naming it fails the static-analysis gate. The union
     * is what the two branches actually return anyway.
     *
     * @param int $attachment
     * @return Response|BinaryFileResponse The generated listing for an archive,
     *                                     otherwise the file itself.
     * @throws NotFoundHttpException
     */
    public function preview(int $attachment): Response|BinaryFileResponse
    {
        $found = Attachment::visibleTo($this->adminId())->find($attachment);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        $stored = (string) $found->filename;
        $contentType = AttachmentPreview::contentType($stored);

        if ($contentType === null) {
            throw new NotFoundHttpException();
        }

        // ⚠️ AN ARCHIVE HAS NO BYTES TO SHOW. What goes out is a listing this
        // application generated from the zip's index — the archive itself is
        // never served inline and nothing is ever extracted from it. Handled
        // before the file branches below because there is no file to stream.
        if (AttachmentPreview::kind($stored) === AttachmentPreview::ARCHIVE) {
            $listing = $this->archives->listingFor($found);

            if ($listing === null) {
                throw new NotFoundHttpException();
            }

            return response($listing, 200, [
                'Content-Type' => $contentType,
                'Content-Disposition' => HeaderUtils::makeDisposition(
                    HeaderUtils::DISPOSITION_INLINE,
                    $this->withExtension($this->displayName((string) $found->original_name, $stored), 'txt'),
                    $this->withExtension($stored, 'txt')
                ),
                'X-Content-Type-Options' => 'nosniff',
                'X-Frame-Options' => 'SAMEORIGIN',
                'Content-Security-Policy' => $this->policyFor(AttachmentPreview::ARCHIVE),
            ]);
        }

        // ⚠️ TWO SOURCES OF BYTES. A document or a spreadsheet is shown as a
        // PDF this application produced from it — its own bytes never go
        // inline — so the path here is the converter's cache and not the
        // stored file. Everything else streams what was uploaded.
        $converted = AttachmentPreview::needsConversion($stored);
        $path = $converted
            ? $this->converter->pdfFor($found)
            : $this->attachments->absolutePath($found);

        // Null covers every ordinary conversion failure — no LibreOffice on
        // this instance, a file over the size cap, a document it refused. The
        // reader's answer to all of them is the download that still works.
        if ($path === null || !is_file($path)) {
            throw new NotFoundHttpException();
        }

        $policy = $this->policyFor((string) AttachmentPreview::kind($stored));
        $offered = $this->displayName((string) $found->original_name, $stored);

        return response()->file($path, [
            'Content-Type' => $contentType,
            // The stored name is the ASCII fallback because storage already
            // reduced it to [A-Za-z0-9._-]; the original is what the reader
            // recognises, so it is the one offered first — but only if it can
            // be, because makeDisposition() THROWS on a name containing / \ or
            // %, and the original name is whatever the uploading browser sent.
            //
            // ⚠️ BOTH NAMES END IN .pdf FOR A CONVERTED FILE. What is being
            // sent is a PDF; offering it as `budget.xlsx` makes every browser
            // that saves it write a PDF under a spreadsheet's name, which then
            // fails to open in the application the name promises.
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_INLINE,
                $converted ? $this->withExtension($offered, 'pdf') : $offered,
                $converted ? $this->withExtension($stored, 'pdf') : $stored
            ),
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'SAMEORIGIN',
            'Content-Security-Policy' => $policy,
        ])->setPrivate();
    }

    /**
     * The same Markdown file, rendered.
     *
     * GET /tasks/attachments/{attachment}/markdown
     *
     * ⚠️ RENDERED HERE RATHER THAN IN THE BROWSER, and that is the whole
     * reason this route exists. `web/filePreview.ts` draws a text file by setting
     * `textContent` on a `<pre>` — *"the bytes never become a document on this
     * origin at all, so there is nothing for a browser to parse and nothing a
     * CSP has to hold back"* — so a Markdown file shown as a document has to
     * arrive as HTML somebody has already made safe. `TaskMarkdown` is that
     * somebody: `html_input => strip` and `allow_unsafe_links => false`, the
     * same renderer every note and every description on this product goes
     * through.
     *
     * ⚠️ NO WIKI RESOLVER. `[[Title]]` in an attached file is not a link into
     * this workspace — the file came from somewhere else and its brackets are
     * whatever its author typed. `render()`'s own default leaves them alone.
     *
     * ⚠️ THE SAME CAP THE VIEWER APPLIES TO CHARACTERS, stated again here
     * because a client cap is not a limit: half a megabyte of Markdown is a
     * parse and a layout nobody asked for. Over it this route 404s and the
     * viewer falls back to the `<pre>` it was drawing before, which is the
     * answer it already has for a file too big to show.
     *
     * @param int $attachment
     * @return JsonResponse
     */
    public function markdown(Request $request, int $attachment): JsonResponse
    {
        $found = Attachment::visibleTo($this->adminId())->find($attachment);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        $stored = (string) $found->filename;

        if (!AttachmentPreview::isMarkdown($stored)) {
            throw new NotFoundHttpException();
        }

        $path = $this->attachments->absolutePath($found);

        if ($path === null || !is_file($path)) {
            throw new NotFoundHttpException();
        }

        $size = filesize($path);

        if ($size === false || $size > self::MARKDOWN_MAX_BYTES) {
            throw new NotFoundHttpException();
        }

        $source = file_get_contents($path);

        if ($source === false) {
            throw new NotFoundHttpException();
        }

        $reply = ['markdown' => $source, 'prose' => ProseContext::for([$source], null)];

        // ⚠️ `html` ONLY FOR A TAB THAT PREDATES `?prose=1`: its old JS reads
        // `html` and nothing else, and a plain fetch carries no asset version
        // to make it reload. Dropped with the flagless branch (step 9).
        if (!$request->query->has('prose')) {
            $reply['html'] = TaskMarkdown::render($source);
        }

        return response()->json($reply);
    }

    /**
     * The Content-Security-Policy an inline response of this kind carries.
     *
     * ⚠️ THIS IS DEFENCE IN DEPTH, NOT THE BOUNDARY. The boundary is
     * {@see AttachmentPreview}: nothing that can execute reaches this method at
     * all. What the policy adds is that even a browser bug in a decoder cannot
     * reach back out to the network or to this origin.
     *
     *  - A raster, a block of text and an archive listing (which IS a block of
     *    text) need NOTHING, so they get
     *    `default-src 'none'`. The `style-src 'unsafe-inline'` is for the
     *    browser's own wrapper document — Chrome renders both an image and a
     *    text/plain file inside a generated page with inline styles, and
     *    without it the file draws unstyled or, for text, not at all.
     *  - PDF, audio and video get only `frame-ancestors`. Each is drawn by a
     *    built-in viewer that is itself an embedded document, and a
     *    `default-src 'none'` on those is known to stop them drawing — an empty
     *    black box with no error, which reads as a broken file rather than a
     *    policy.
     *
     * `frame-ancestors 'self'` is on every branch: it is what lets our own
     * lightbox iframe hold the file and nobody else's page.
     *
     * @param string $kind An {@see AttachmentPreview} kind constant.
     * @return string
     */
    private function policyFor(string $kind): string
    {
        $inert = [AttachmentPreview::IMAGE, AttachmentPreview::TEXT, AttachmentPreview::ARCHIVE];

        if (in_array($kind, $inert, true)) {
            return "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
        }

        return "frame-ancestors 'self'";
    }

    /**
     * The filename a Content-Disposition header may carry.
     *
     * `HeaderUtils::makeDisposition()` throws on `/`, `\\` or `%`, and the
     * original name is client-supplied, so a crafted upload would turn every
     * later preview of it into a 500. The stored name is already reduced to
     * [A-Za-z0-9._-] and is always safe.
     *
     * @param string $original What the uploader called it.
     * @param string $stored What we called it on disk.
     * @return string
     */
    private function displayName(string $original, string $stored): string
    {
        if ($original === '' || preg_match('~[/\\\\%]~', $original) === 1) {
            return $stored;
        }

        return $original;
    }

    /**
     * The same name carrying a different extension.
     *
     * ⚠️ WHAT IS SENT IS NOT WHAT WAS UPLOADED on two of this route's branches:
     * a document goes out as the PDF made from it, and an archive as a text
     * listing of it. Offering either under the source's name makes a browser
     * that saves it write a file that will not open in the application the name
     * promises.
     *
     * A leading dot is left alone deliberately — `.gitignore` is a name, not an
     * extension, and stripping it would leave nothing to call the file.
     *
     * @param string $name
     * @param string $extension Without the dot.
     * @return string
     */
    private function withExtension(string $name, string $extension): string
    {
        $dot = strrpos($name, '.');

        return ($dot === false || $dot === 0 ? $name : substr($name, 0, $dot)) . '.' . $extension;
    }

    /**
     * Delete an attachment.
     *
     * POST /tasks/attachments/{attachment}/delete
     *
     * @param int $attachment
     * @return JsonResponse
     */
    public function destroy(int $attachment): JsonResponse
    {
        $found = Attachment::visibleTo($this->adminId())->find($attachment);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // The owner decides: a note's file asks the note's board. A note file
        // seen only through its converted task (visibleTo's third arm) finds no
        // note here and is a 404 — reading it is not owning it.
        $owner = $found->note_id !== null
            ? $this->findNoteOr404((int) $found->note_id)
            : $this->findTaskOr404((int) $found->task_id);

        try {
            $this->attachments->delete($found, $this->adminId(), $owner);
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }
}
