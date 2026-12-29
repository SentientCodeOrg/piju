<?php

namespace App\Services;

use App\Models\User;
use App\Models\Task;
use App\Models\Note;
use App\Models\Attachment;
use Illuminate\Support\Collection;

/**
 * Every file uploaded onto one board's work, as one list.
 *
 * The Asana idea: a project's files are a place, not a search. A receipt lives
 * on the task somebody attached it to, and six weeks later the person looking
 * for it remembers the board and the month and not which card it was on. The
 * drawer answers "what is on THIS task"; nothing answered "what is on this
 * board", and the only way through was to open cards until one of them had it.
 *
 * ⚠️ THE ACCESS CHECK IS `Task::visibleTo()`, COMPOSED, NEVER THE MODULE
 * PERMISSION. This page lists files across a whole board, so getting the scope
 * wrong here is leak surface #5 at board scale rather than one file at a time.
 * The query starts from the tasks the reader may read and reaches attachments
 * through them — the same rule {@see Attachment::scopeVisibleTo()} states,
 * narrowed to one board.
 *
 * ⚠️ AND IT IS NOT `Task::inSpace()`, which is the one place this diverges from
 * every other board query in the product. That scope requires `is_listed`,
 * because it answers "which CARDS does this board draw" — and a sub-task kept
 * off a board draws nowhere while remaining readable through it. A file is not
 * a card: it was uploaded onto this board's work, the drawer already shows it
 * to this reader under the parent it came with, and leaving it out would make
 * the file cabinet quietly disagree with the drawer that filled it. So
 * membership alone decides, and `visibleTo()` still decides who may look.
 *
 * ⚠️ A DELETED TASK'S FILES ARE NOT HERE, and nothing in this class says so:
 * `Task` soft-deletes, so the scope that finds the board's tasks excludes them
 * for free. That is the right answer — the file went to the bin with the task
 * and comes back with it — but it is the model's doing, so removing
 * `SoftDeletes` from `Task` would silently start listing binned work here.
 *
 * Pure list-building over the database — no HTTP, no filesystem. Whether a file
 * may be SHOWN rather than only saved stays {@see AttachmentPreview}'s call,
 * asked here so the page and the preview route cannot hold two opinions.
 *
 * @package App\Services
 */
class SpaceFileLister
{
    /**
     * One board's attachments, kept for the life of the request.
     *
     * @var array<string, Collection<int, Attachment>>
     */
    private array $cached = [];

    /** Newest upload first — what somebody arriving without a question wants. */
    public const RECENT = 'recent';

    /** Oldest first. */
    public const OLDEST = 'oldest';

    /** By the name the uploader gave it, A→Z. */
    public const NAME = 'name';

    /** Biggest first, for the reader who came to reclaim space. */
    public const LARGEST = 'largest';

    /** The orders the picker offers, in the order it offers them. */
    public const SORTS = [self::RECENT, self::OLDEST, self::NAME, self::LARGEST];

    /**
     * The most files this page will ever draw.
     *
     * ⚠️ A STATED CEILING RATHER THAN PAGING, AND IT IS A CHOICE. The list is
     * filtered and ordered in PHP — the name filter matches the name the READER
     * sees, which the database does not store — so it cannot be paged in the
     * query without the filters moving too, and moving them would mean giving
     * up matching on the displayed name. What it must not do is quietly load
     * whatever a board has accumulated: {@see truncated()} says when the
     * ceiling was reached and the view tells the reader to narrow.
     *
     * 2000 rows is a few megabytes of hydrated models on the newest first,
     * which is the order somebody arriving without a question wants anyway.
     */
    public const CEILING = 2000;

    /**
     * Past this many bytes an image is a glyph tile rather than a thumbnail.
     *
     * ⚠️ THERE IS NO RESIZING ROUTE, AND THIS IS THE BOUND STANDING IN FOR ONE.
     * A tile is 190px wide and the preview route streams the stored file
     * UNCHANGED, so a picture drawn as a thumbnail costs its full size — a
     * board that has collected two hundred photographs at the 25 MB upload cap
     * would pull every original the reader scrolls past, to draw each at a
     * fifteenth of its width. `loading="lazy"` bounds how MANY arrive at once;
     * this bounds how big each may be, so a viewport of twelve tiles is bounded
     * too.
     *
     * ⚠️ IT CHANGES THE TILE AND NOTHING ELSE. A file over the cap is still
     * previewable: the lightbox opens it at full size, which is one file
     * fetched because somebody asked for it rather than twelve fetched because
     * they scrolled past.
     */
    public const THUMBNAIL_MAX_BYTES = 1048576;

    /**
     * The type filter's buckets.
     *
     * ⚠️ THESE ARE {@see AttachmentPreview} KINDS PLUS ONE. `other` is
     * everything the preview allowlist does not name — a .zip's sibling
     * formats, an .ics, whatever somebody attached — and it exists because a
     * filter that can only describe previewable files hides the rest of the
     * board's cabinet behind no option at all.
     *
     * @var array<int, string>
     */
    public const TYPES = [
        AttachmentPreview::IMAGE,
        AttachmentPreview::PDF,
        AttachmentPreview::DOC,
        AttachmentPreview::SHEET,
        AttachmentPreview::TEXT,
        AttachmentPreview::AUDIO,
        AttachmentPreview::VIDEO,
        AttachmentPreview::ARCHIVE,
        'other',
    ];

    /**
     * One board's files, filtered and ordered.
     *
     * @param int $spaceId
     * @param int $adminId The reader. Every row is scoped to what they may see.
     * @param array<string, mixed> $query The request's own query string —
     *        `fq`, `ftype`, `fby` and `fsort` are read, anything else ignored.
     *
     *        ⚠️ THE `f` PREFIX IS LOAD-BEARING. This page is reached from the
     *        board's own switcher, and the board's filters ride through it so
     *        that stepping onto Files and back does not empty a control the
     *        reader set — which means both sets of parameters are in one query
     *        string at once. `q` and `sort` are the board's; a cabinet reading
     *        those would arrive pre-filtered by a task search the reader made
     *        about something else, and its Clear would then throw away the
     *        board's filters on the way out.
     * @param bool $canConvert Whether this instance has the LibreOffice a
     *        document preview needs. Asked once by the caller, because the
     *        answer is about the machine and not about any one file.
     * @return array<int, array<string, mixed>> Rows the view renders directly.
     */
    public function forSpace(int $spaceId, int $adminId, array $query = [], bool $canConvert = true): array
    {
        $rows = $this->rows($spaceId, $adminId);

        $wanted = $this->wantedType($query['ftype'] ?? null);
        $search = $this->wantedSearch($query['fq'] ?? null);
        $uploader = $this->wantedUploader($query['fby'] ?? null);

        $files = $rows
            // ⚠️ THE SENTINEL ROW IS NOT DRAWN. rows() asks for CEILING + 1 so
            // truncated() can answer without a second query; that extra row is
            // a probe, not a file the page shows.
            ->take(self::CEILING)
            // ⚠️ BEFORE present(), WHICH IS THE EXPENSIVE HALF. Who uploaded a
            // file is on the model, so this one filter is answerable without
            // deciding the file's kind, whether this machine could convert it
            // and how to word its size — work that was being done for every
            // row the reader had just filtered away. The other two need the
            // presented shape and stay below.
            ->filter(fn (Attachment $attachment): bool => $uploader === null
                || (int) $attachment->uploaded_by === $uploader)
            ->map(fn (Attachment $attachment): array => $this->present($attachment, $canConvert))
            ->filter(function (array $file) use ($wanted, $search): bool {
                if ($wanted !== null && $file['type'] !== $wanted) {
                    return false;
                }

                // Matched against the name the READER sees, not the stored one:
                // storage reduces a name to [A-Za-z0-9._-], so "Fattura n° 12"
                // is on disk as something nobody would think to type.
                return $search === null
                    || mb_stripos($file['name'], $search) !== false
                    || mb_stripos($file['task_title'], $search) !== false;
            })
            ->values();

        return $this->sorted($files, $this->wantedSort($query['fsort'] ?? null));
    }

    /**
     * Whether the board holds more files than this page will draw.
     *
     * ⚠️ ASKED OF THE SAME MEMOISED SET forSpace() USED, so it costs nothing
     * and cannot disagree with it. rows() fetches CEILING + 1 precisely so this
     * can tell "exactly at the ceiling" from "over it" without a count query.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function truncated(int $spaceId, int $adminId): bool
    {
        return $this->rows($spaceId, $adminId)->count() > self::CEILING;
    }

    /**
     * Who has put a file on this board, for the "uploaded by" filter.
     *
     * Built from the files themselves rather than from the board's membership:
     * somebody who has left the space still uploaded what they uploaded, and a
     * filter listing people with nothing to their name is a control that can
     * only return nothing.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return array<int, array{id: int, name: string}>
     */
    public function uploadersFor(int $spaceId, int $adminId): array
    {
        return $this->rows($spaceId, $adminId)
            ->filter(fn (Attachment $attachment): bool => $attachment->uploaded_by !== null)
            ->unique('uploaded_by')
            ->map(fn (Attachment $attachment): array => [
                'id' => (int) $attachment->uploaded_by,
                'name' => $this->uploaderName($attachment),
            ])
            ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)
            ->values()
            ->all();
    }

    /**
     * The board's attachments, scoped to the reader, with what a row states.
     *
     * ⚠️ ONE QUERY, AND THE TASK AND THE UPLOADER COME WITH IT. A cabinet is
     * long by nature — every file on a board since it was made — so a lazy
     * `$attachment->task->title` here is a query per file, on precisely the
     * boards big enough for somebody to need this page.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return Collection<int, Attachment>
     */
    private function rows(int $spaceId, int $adminId): Collection
    {
        // ⚠️ ASKED ONCE PER BOARD PER REQUEST. The page needs both this list
        // and the set of people in it, and forSpace() and uploadersFor() each
        // call this — so the whole cabinet, with both eager loads, was
        // hydrated twice on every load. The controller resolves this service
        // from the container once, so an instance property is the whole fix;
        // the key is in it because nothing promises one instance answers for
        // one board.
        $key = $spaceId . ':' . $adminId;

        if (isset($this->cached[$key])) {
            return $this->cached[$key];
        }

        // access-checked: the attachments are keyed by a task id list that is
        // itself Task::visibleTo(), two lines below — the scope is on the inner
        // query because THAT is where the reader's rights live. A visibleTo()
        // on the outer builder as well would be the same check twice, and
        // Attachment::visibleTo() is exactly this whereIn without the board.
        $found = Attachment::query()
            ->whereIn(
                'task_id',
                Task::visibleTo($adminId)
                    ->join('space_links', 'space_links.task_id', '=', 'tasks.id')
                    ->where('space_links.space_id', $spaceId)
                    // `tasks.id`, QUALIFIED: the join carries an `id` of its
                    // own and a bare one is ambiguous on MySQL — and silently
                    // the membership row's id on a driver that guesses, which
                    // would list somebody else's files entirely.
                    ->select('tasks.id')
            )
            // A note's own files on this board (A1) — `Note::visibleTo()`,
            // the same rule one owner over.
            ->orWhereIn(
                'note_id',
                Note::visibleTo($adminId)->where('notes.space_id', $spaceId)->select('notes.id')
            )
            ->with(['task:id,title,completed_at', 'note:id,title', 'uploader:id,full_name,username'])
            ->orderByDesc('id')
            ->limit(self::CEILING + 1)
            ->get();

        return $this->cached[$key] = $found;
    }

    /**
     * One row, as the view needs it.
     *
     * @param Attachment $attachment
     * @param bool $canConvert
     * @return array<string, mixed>
     */
    private function present(Attachment $attachment, bool $canConvert): array
    {
        $stored = (string) $attachment->filename;
        $kind = AttachmentPreview::kind($stored);

        // ⚠️ THE SAME ANSWER THE PREVIEW ROUTE WILL GIVE, computed the same
        // way the drawer's payload computes it: a document on an instance with
        // no converter is not previewable, and a tile offered there would 404
        // on every click. The TYPE below is what the file IS — the filter says
        // "spreadsheets" whether or not this machine can render one.
        $previewable = $kind !== null
            && (!AttachmentPreview::needsConversion($stored) || $canConvert);

        return [
            'id' => (int) $attachment->id,
            'name' => (string) $attachment->original_name,
            'size_bytes' => (int) $attachment->size_bytes,
            'size' => self::sizeLabel((int) $attachment->size_bytes),
            'uploaded_at' => $attachment->created_at,
            'uploaded_by' => $attachment->uploaded_by === null ? null : (int) $attachment->uploaded_by,
            'uploader' => $this->uploaderName($attachment),
            'task_id' => $attachment->task_id === null ? null : (int) $attachment->task_id,
            // A note's file names its note where a task's names its task.
            'note_id' => $attachment->note_id === null ? null : (int) $attachment->note_id,
            'task_title' => (string) ($attachment->task->title ?? $attachment->note->title ?? ''),
            'task_done' => ($attachment->task->completed_at ?? null) !== null,
            'type' => $kind ?? 'other',
            'preview_kind' => $previewable ? $kind : null,
            // Whether the TILE may draw the picture itself — see
            // {@see self::THUMBNAIL_MAX_BYTES}. Not a preview decision: a file
            // over the cap opens in the lightbox like any other, it simply
            // does not cost the grid its full size to scroll past.
            'thumbnail' => $kind === AttachmentPreview::IMAGE
                && (int) $attachment->size_bytes <= self::THUMBNAIL_MAX_BYTES,
        ];
    }

    /**
     * A file size a person can read at a glance.
     *
     * ⚠️ THE DRAWER'S RULE, IN PHP — AND NOW THE ONLY COPY. `fileSize()` in
     * `task-drawer.js` (deleted 2026-09-18, round 5) used to round to whole
     * units below a megabyte and to one decimal above; the same file reading
     * "1.4 MB" in one place and "1434 KB" in the other was the kind of
     * disagreement nobody reported and everybody noticed. There is no JS
     * mirror to disagree with any more — the browser receives `size_label`
     * as a prop (`TaskController.php`) and never recomputes it.
     *
     * @param int $bytes
     * @return string
     */
    public static function sizeLabel(int $bytes): string
    {
        if ($bytes < 0) {
            return '';
        }

        if ($bytes < 1024) {
            return $bytes . ' B';
        }

        if ($bytes < 1024 * 1024) {
            return round($bytes / 1024) . ' KB';
        }

        return round($bytes / (1024 * 1024), 1) . ' MB';
    }

    /**
     * The same size, worded for a TOTAL rather than for one file.
     *
     * ⚠️ THE ONE PLACE THE PHP AND THE (NOW GONE) JS USED TO PART, AND ON
     * PURPOSE. {@see sizeLabel()} stops at MB because it mirrored `fileSize()`
     * in `task-drawer.js` (deleted 2026-09-18, round 5); the cap outlives the
     * file it was matched to, because a single upload is still capped at
     * 25 MB, so the step above still never comes up for a file. A SUM has no
     * such cap — a board's whole cabinet, or an instance's whole attachment
     * table, is tens of gigabytes — and "51200 MB" is a number to decode
     * rather than a size.
     *
     * Below a gigabyte it IS sizeLabel, so a small board's total and the files
     * on it are worded the same way.
     *
     * @param int $bytes
     * @return string
     */
    public static function weightLabel(int $bytes): string
    {
        // ⚠️ EACH STEP IS DECIDED ON THE ROUNDED LABEL, not on the raw bytes.
        // A shade under a gigabyte rounds to one decimal as 1024.0, so a plain
        // `< 1024 ** 3` boundary drew "1024 MB" for half a megabyte's worth of
        // sizes and "1 GB" for the byte after them.
        $megabytes = $bytes / (1024 ** 2);

        if (round($megabytes, 1) < 1024) {
            return self::sizeLabel($bytes);
        }

        $gigabytes = $bytes / (1024 ** 3);

        return round($gigabytes, 1) < 1024
            ? round($gigabytes, 1) . ' GB'
            : round($gigabytes / 1024, 1) . ' TB';
    }

    /**
     * The Font Awesome glyph a file of this type is drawn with.
     *
     * ⚠️ THE SAME TABLE AS `glyphFor()` IN web/filePreview.ts, which draws the
     * lightbox's fallback tile over this page's own. Two glyphs for one file,
     * one on the tile and another the moment it is opened, reads as the wrong
     * file having opened.
     *
     * @param string $type One of self::TYPES.
     * @return string
     */
    public static function glyphFor(string $type): string
    {
        return match ($type) {
            AttachmentPreview::IMAGE => 'fa-file-image',
            AttachmentPreview::PDF => 'fa-file-pdf',
            AttachmentPreview::TEXT => 'fa-file-lines',
            AttachmentPreview::AUDIO => 'fa-file-audio',
            AttachmentPreview::VIDEO => 'fa-file-video',
            AttachmentPreview::DOC => 'fa-file-word',
            AttachmentPreview::SHEET => 'fa-file-excel',
            AttachmentPreview::ARCHIVE => 'fa-file-zipper',
            default => 'fa-file',
        };
    }

    /**
     * What to call a person, from the two columns every admin row carries.
     *
     * ⚠️ PURE, AND IT RETURNS null RATHER THAN WORDING THE ABSENCE. Three
     * places composed this by hand and quietly disagreed: this class trimmed
     * `full_name` before falling back, {@see TaskUsageReport::rows()} used
     * `?:` and so accepted a single space as a name, and the usage report's
     * heaviest-files list had a third copy. The wording for "nobody" is the
     * caller's, because it differs — a file with no uploader says "No longer
     * here", while an admin row on the usage table always has somebody.
     *
     * @param string|null $fullName
     * @param string|null $username
     * @return string|null Null when there is no name to give at all.
     */
    public static function personLabel(?string $fullName, ?string $username): ?string
    {
        $name = trim((string) $fullName);

        if ($name !== '') {
            return $name;
        }

        $handle = trim((string) $username);

        return $handle === '' ? null : $handle;
    }

    /**
     * Who uploaded it, in words.
     *
     * A deleted admin leaves `uploaded_by` pointing at nothing — the row is
     * still a file somebody put there, so it says so rather than going blank.
     *
     * @param Attachment $attachment
     * @return string
     */
    private function uploaderName(Attachment $attachment): string
    {
        /** @var User|null $uploader */
        $uploader = $attachment->uploader;

        return self::personLabel($uploader?->full_name, $uploader?->username)
            ?? (string) __('app.files_uploader_unknown');
    }

    /**
     * @param Collection<int, array<string, mixed>> $files
     * @param string $sort
     * @return array<int, array<string, mixed>>
     */
    private function sorted(Collection $files, string $sort): array
    {
        // ⚠️ IN PHP, over rows already in memory, and not an ORDER BY. The
        // list is filtered here — the name filter matches what the READER sees
        // rather than the stored name — so a database order would be over a
        // different set than the one that comes out.
        return match ($sort) {
            self::OLDEST => $files->sortBy('id')->values()->all(),
            self::NAME => $files
                ->sortBy(fn (array $file): string => mb_strtolower($file['name']), SORT_NATURAL)
                ->values()
                ->all(),
            self::LARGEST => $files->sortByDesc('size_bytes')->values()->all(),
            // ⚠️ BY ID, NOT BY `created_at`. Three uploads in one second share
            // a timestamp to the second, and a stable tie-break is what stops
            // the list reshuffling under a reader who only reloaded.
            default => $files->sortByDesc('id')->values()->all(),
        };
    }

    /**
     * @param mixed $requested
     * @return string
     */
    private function wantedSort($requested): string
    {
        return is_string($requested) && in_array($requested, self::SORTS, true)
            ? $requested
            : self::RECENT;
    }

    /**
     * @param mixed $requested
     * @return string|null Null means every type.
     */
    private function wantedType($requested): ?string
    {
        return is_string($requested) && in_array($requested, self::TYPES, true)
            ? $requested
            : null;
    }

    /**
     * @param mixed $requested
     * @return string|null Null means no search.
     */
    private function wantedSearch($requested): ?string
    {
        if (!is_string($requested)) {
            return null;
        }

        $trimmed = trim($requested);

        return $trimmed === '' ? null : mb_substr($trimmed, 0, 100);
    }

    /**
     * @param mixed $requested
     * @return int|null Null means everybody.
     */
    private function wantedUploader($requested): ?int
    {
        if (!is_numeric($requested)) {
            return null;
        }

        $id = (int) $requested;

        return $id > 0 ? $id : null;
    }
}
