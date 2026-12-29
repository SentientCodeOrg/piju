<?php

/**
 * Sharing one note, or one folder of them, to the web — and taking it back.
 *
 * {@see SpacePublishController} is this file one screen back and everything it
 * says holds: the reads degrade silently and the writes say so, the address is
 * assembled against the APPLICATION host by name rather than from `APP_URL`,
 * and every refusal comes out of `NotePublication` rather than being decided
 * here.
 *
 * ⚠️ ONE SET OF ENDPOINTS FOR BOTH KINDS, keyed by the path rather than by a
 * posted field. What is being shared is a fact about which button was pressed,
 * and a `kind` in the body would be a value the route could not check — the
 * shape that lets a note id be published as a folder.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Concerns\ReadsScalarRequestInput;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\PublishedNote;
use App\Models\Note;
use App\Models\NoteFolder;
use App\Services\NotePublication;
use App\Services\NotesScreen;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Support\Hosts;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class NoteShareController extends Controller
{
    use ResolvesTaskAccess;
    use ReadsScalarRequestInput;

    /**
     * @param NotePublication $publications
     */
    public function __construct(private readonly NotePublication $publications)
    {
    }

    /** Publication controls for one open note in the desktop app. */
    public function showNote(int $note): JsonResponse
    {
        try {
            $published = $this->publications->forNote($note, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return response()->json([
            'canShare' => true,
            'share' => $published === null ? null : self::payload($published),
            'shareLabels' => NotesScreen::shareLabels(),
        ]);
    }

    /** Folder publication for the desktop list: every visible folder whose board the reader owns. */
    public function folderShares(TaskAccessService $access): JsonResponse
    {
        $adminId = $this->adminId();
        $folders = NoteFolder::visibleTo($adminId)->get(['id', 'space_id']);
        $owns = $folders->pluck('space_id')->unique()
            ->filter(fn ($space): bool => $access->canManageSpace((int) $space, $adminId))
            ->flip();
        $mine = $folders->filter(fn (NoteFolder $folder): bool => $owns->has($folder->space_id));
        $published = PublishedNote::query()->whereIn('folder_id', $mine->pluck('id'))->get()->keyBy('folder_id');

        return response()->json([
            'folders' => $mine->map(fn (NoteFolder $folder): array => [
                'id' => (int) $folder->id,
                'share' => $published->has($folder->id) ? self::payload($published->get($folder->id)) : null,
            ])->values()->all(),
            'shareLabels' => NotesScreen::folderShareLabels(),
        ]);
    }

    /** Shared note IDs for the desktop list, including notes in shared folders. */
    public function sharedNotes(): JsonResponse
    {
        $notes = Note::visibleTo($this->adminId())->get(['id', 'space_id', 'folder_id']);
        $shared = $this->publications->publicNoteIds(
            $notes->pluck('space_id')->map(fn ($id): int => (int) $id)->all(),
            $notes->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $notes->mapWithKeys(fn (Note $note): array => [(int) $note->id => $note->folder_id === null ? null : (int) $note->folder_id])->all()
        );

        return response()->json(['ids' => array_keys($shared)]);
    }

    /**
     * Share a note, or edit the sharing it already has.
     *
     * POST /notes/{note}/share
     *
     * @param Request $request
     * @param int $note
     * @return JsonResponse
     */
    public function storeNote(Request $request, int $note): JsonResponse
    {
        return $this->store($request, 'note', $note);
    }

    /**
     * POST /notes/folders/{folder}/share
     *
     * @param Request $request
     * @param int $folder
     * @return JsonResponse
     */
    public function storeFolder(Request $request, int $folder): JsonResponse
    {
        return $this->store($request, 'folder', $folder);
    }

    /**
     * POST /notes/{note}/share/regenerate
     *
     * @param int $note
     * @return JsonResponse
     */
    public function regenerateNote(int $note): JsonResponse
    {
        return $this->regenerate('note', $note);
    }

    /**
     * POST /notes/folders/{folder}/share/regenerate
     *
     * @param int $folder
     * @return JsonResponse
     */
    public function regenerateFolder(int $folder): JsonResponse
    {
        return $this->regenerate('folder', $folder);
    }

    /**
     * POST /notes/{note}/share/delete
     *
     * @param int $note
     * @return JsonResponse
     */
    public function destroyNote(int $note): JsonResponse
    {
        return $this->destroy('note', $note);
    }

    /**
     * POST /notes/folders/{folder}/share/delete
     *
     * @param int $folder
     * @return JsonResponse
     */
    public function destroyFolder(int $folder): JsonResponse
    {
        return $this->destroy('folder', $folder);
    }

    /**
     * @param Request $request
     * @param string $kind
     * @param int $id
     * @return JsonResponse
     */
    private function store(Request $request, string $kind, int $id): JsonResponse
    {
        try {
            $published = $this->publications->publish($kind, $id, $this->adminId(), [
                'title' => $this->scalarInput($request, 'title'),
                'show_authors' => $request->boolean('show_authors'),
                'follow_links' => $request->boolean('follow_links'),
                // Absent means "leave it alone" — see SpacePublishController.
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

        return $this->ok(['share' => self::payload($published)]);
    }

    /**
     * @param string $kind
     * @param int $id
     * @return JsonResponse
     */
    private function regenerate(string $kind, int $id): JsonResponse
    {
        try {
            $published = $this->publications->regenerate($kind, $id, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->writeFailed($e);
        }

        return $this->ok(['share' => self::payload($published)]);
    }

    /**
     * @param string $kind
     * @param int $id
     * @return JsonResponse
     */
    private function destroy(string $kind, int $id): JsonResponse
    {
        try {
            $this->publications->revoke($kind, $id, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->writeFailed($e);
        }

        return $this->ok(['share' => null]);
    }

    /**
     * What the panel draws, and the only place the address is assembled.
     *
     * @param PublishedNote $published
     * @return array<string, mixed>
     */
    public static function payload(PublishedNote $published): array
    {
        return [
            'url' => self::addressOf($published),
            'title' => $published->title,
            'showAuthors' => (bool) $published->show_authors,
            'followLinks' => (bool) $published->follow_links,
            'locked' => $published->isLocked(),
            'lastViewedAt' => $published->last_viewed_at?->toIso8601String(),
            // ⚠️ THE SENTENCE, NOT ONLY THE STAMP. The panel printed
            // `lastViewedAt` straight out and a reader saw
            // "2026-09-09T08:24:53+00:00" where a line of prose belongs — an
            // ISO string is a fact for a machine. Said here because saying it
            // needs the reader's zone and a translation, and the Tier A view
            // has neither.
            // ⚠️ `inReaderZone()`, NOT `Formatter::whenFor()` — this payload
            // feeds the AUTHOR's own share-settings panel, not the published
            // stranger page (that one is `PublicNoteController`'s, which
            // does resolve by locale, D11). "Somebody last saw this" is a
            // fact for the person who published it, told in THEIR OWN zone
            // and clock, not the anonymous viewer's or the app's ambient
            // locale.
            'lastSeenSaid' => $published->last_viewed_at === null
                ? null
                : (string) __('app.publish_last_seen', [
                    'when' => inReaderZone($published->last_viewed_at),
                ]),
        ];
    }

    /**
     * The address a publisher copies.
     *
     * ⚠️ THE APPLICATION HOST BY NAME. A shared page served from the SIGN-IN
     * host is the one thing the split exists to prevent, and the wrong answer
     * here is a WORKING link that teaches people the wrong hostname, which
     * nothing reports.
     *
     * ⚠️ AND IT IS `Hosts::application()` THAT ANSWERS, not a copy of its
     * condition. This method used to spell the rule out again — and got it
     * WRONG in the way {@see \App\Support\Hosts}'s own header predicts: it
     * required BOTH `piju.hosts.app` and `piju.hosts.auth` before naming the
     * application host, where `Hosts::application()` names it whenever APP_HOST
     * alone is set. "Requiring both would silently change where a deployment
     * with one of them sends people" — and a deployment with only APP_HOST was
     * handing every publisher an address built from the request's own origin
     * instead of the name the product is served under. That class exists
     * because the condition "was written out three times in three controllers"
     * already; this was the fourth copy, and there is a fifth in
     * `SpacePublishController::addressOf()`.
     *
     * @param PublishedNote $published
     * @return string
     */
    private static function addressOf(PublishedNote $published): string
    {
        return Hosts::application($published->publicPath());
    }

    /**
     * A write that met a schema this instance does not have yet, or a race.
     *
     * @param QueryException $e
     * @return JsonResponse
     */
    private function writeFailed(QueryException $e): JsonResponse
    {
        report($e);

        return response()->json([
            'success' => false,
            // ⚠️ `publish_write_failed`, the board's own — and NOT
            // `app.save_failed`, which lives in the `js` group and would have
            // reached the reader as the literal string "app.save_failed". A
            // missing key returns ITSELF, which is truthy, so nothing fails
            // and the slug is simply printed. `TranslationUsageTest` is what
            // catches it.
            'error' => (string) __('app.publish_write_failed'),
        ], 500);
    }
}
