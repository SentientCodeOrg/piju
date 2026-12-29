<?php

/**
 * Files somebody dropped on the notes screen, as notes.
 *
 * Two ways in, and they differ in what happens to the words rather than in how
 * they are read: {@see store()} makes ONE NOTE PER FILE, and
 * {@see convert()} hands the Markdown back for the editor to insert into the
 * note somebody already has open. `NoteImport` is the one converter behind
 * both.
 *
 * ⚠️ THE EXTENSION IS THE VALIDATION, and nothing else decides. A MIME type
 * arrives from the browser and is whatever the browser felt like saying; the
 * extension is at least what the person named the file. `NoteImport` then
 * reads the bytes and answers with prose or with nothing.
 *
 * ⚠️ NOTHING IS STORED ON DISK. The uploads are read and thrown away — an
 * imported note is its words, and keeping the original would be a second copy
 * of somebody's document that nothing in the product ever offers back.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\NoteImport;
use App\Services\TaskAccessDenied;
use App\Services\TaskNoteService;
use App\Services\TaskRuleViolation;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

class NoteImportController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * Most files one press may bring in.
     *
     * ⚠️ A PRESS, NOT A QUOTA. Somebody selecting a folder of two hundred
     * documents has not decided to make two hundred notes — they have selected
     * a folder. Twenty is more than anybody means to import at once and small
     * enough that the answer arrives while they are still looking at it.
     */
    private const MAX_FILES = 20;

    /**
     * @param TaskNoteService $notes
     * @param NoteImport $import
     */
    public function __construct(
        private readonly TaskNoteService $notes,
        private readonly NoteImport $import
    ) {
    }

    /**
     * One note per file.
     *
     * POST /spaces/{space}/notes/import
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function store(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $spaceId = (int) $found->id;

        $files = $this->filesIn($request);

        if ($files === []) {
            return $this->refused(__('app.note_import_nothing'));
        }

        $folderId = $request->input('folder_id');
        $folderId = is_numeric($folderId) && (int) $folderId > 0 ? (int) $folderId : null;

        $made = [];

        foreach ($files as $file) {
            $read = $this->readOr($file);

            if ($read === null) {
                continue;
            }

            try {
                $note = $this->notes->create($spaceId, [
                    'title' => $read['title'],
                    'body' => $read['markdown'],
                    'folder_id' => $folderId,
                ], $this->adminId());
            } catch (TaskAccessDenied $e) {
                return $this->denied($e);
            } catch (TaskRuleViolation $e) {
                return $this->ruleBroken($e);
            } catch (QueryException $e) {
                report($e);

                return $this->refused(__('app.publish_write_failed'));
            }

            $made[] = ['id' => (int) $note->id, 'title' => (string) $note->title];
        }

        if ($made === []) {
            return $this->refused(__('app.note_import_nothing'));
        }

        return $this->ok([
            'made' => $made,
            // ⚠️ SAID BY THE SERVER, because the sentence counts and a count is
            // a plural rule per locale.
            'said' => (string) trans_choice('app.note_import_made', count($made), ['count' => count($made)]),
        ]);
    }

    /**
     * One file, as Markdown, for the note already open.
     *
     * POST /spaces/{space}/notes/convert
     *
     * ⚠️ IT WRITES NOTHING. The editor holds unsaved words; a server-side
     * append would have to choose between clobbering them and merging with
     * them, and neither is a choice a converter should be making. It answers
     * with prose and the editor puts it where the caret is.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function convert(Request $request, int $space): JsonResponse
    {
        $this->findSpaceOr404($space);

        $files = $this->filesIn($request);
        $read = $files === [] ? null : $this->readOr($files[0]);

        if ($read === null) {
            return $this->refused(__('app.note_import_nothing'));
        }

        return $this->ok([
            'title' => $read['title'],
            'markdown' => $read['markdown'],
        ]);
    }

    /**
     * The uploads on this request, capped and sane.
     *
     * @param Request $request
     * @return array<int, UploadedFile>
     */
    private function filesIn(Request $request): array
    {
        $files = $request->file('files');
        $files = is_array($files) ? $files : ($files === null ? [] : [$files]);

        return array_slice(
            array_values(array_filter($files, static fn ($one): bool => $one instanceof UploadedFile && $one->isValid())),
            0,
            self::MAX_FILES
        );
    }

    /**
     * One upload as a title and a body, or null where it is not something this
     * product can read.
     *
     * ⚠️ A REFUSED FILE IS SKIPPED, NOT FATAL, when several were sent. Somebody
     * selecting a folder gets the notes for the documents in it rather than one
     * message about the first `.png`; the count in the answer is what tells
     * them how many arrived.
     *
     * @param UploadedFile $file
     * @return array{title: string, markdown: string}|null
     */
    private function readOr(UploadedFile $file): ?array
    {
        $name = (string) $file->getClientOriginalName();
        $extension = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));

        if (!in_array($extension, NoteImport::EXTENSIONS, true)) {
            return null;
        }

        // ⚠️ THIS IS THE SIZE ON THE WIRE, AND IT BOUNDS ONLY THAT. A `.docx`
        // is a zip: two megabytes of upload was a 300 MB `document.xml` and a
        // dead worker until `NoteImport` began reading a part's INFLATED size
        // before the part. The line to change if that ever needs revisiting is
        // `NoteImport::MAX_INFLATED_BYTES`, not this one.
        if ($file->getSize() === false || $file->getSize() > NoteImport::MAX_BYTES) {
            return null;
        }

        $contents = @file_get_contents($file->getRealPath());

        if ($contents === false) {
            return null;
        }

        $read = $this->import->read($name, $contents);

        // A document with no words in it is not a note. A `.docx` this class
        // could not parse arrives here as an empty body, which is the same
        // answer and wants the same treatment.
        return trim($read['markdown']) === '' ? null : $read;
    }

    /**
     * One refusal, said.
     *
     * @param string $said
     * @return JsonResponse
     */
    private function refused(string $said): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $said], 422);
    }
}
