<?php

namespace App\Services;

use App\Models\Attachment;
use App\Models\Note;
use App\Services\Collab\CollabDocs;
use App\Models\NoteFolder;
use App\Services\Markdown\DocxWriter;
use App\Services\Markdown\OdtWriter;
use App\Services\Markdown\RtfWriter;
use App\Support\Hosts;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * Taking your data with you: everything a person owns or wrote, from every
 * workspace they belong to; or everything a workspace holds, for its admin.
 * Article 20 of the GDPR answered with a button rather than a shell.
 *
 * ⚠️ THE PERSONAL EXPORT WALKS EVERY WORKSPACE, FOR ERASURE'S REASON. A read
 * built on `WHERE user_id = ?` under the request's context is narrowed by
 * row-level security to whatever the context happens to span — and the
 * request's context does span every membership, but the point of this file
 * is that a copy handed to somebody is COMPLETE, so it applies each
 * workspace's context in turn and labels the rows with the workspace they
 * came from, then puts the request's context back. The inventory of what a
 * person owns is {@see TaskPurgeService::USER_OWNED_TABLES} plus the
 * multi-column tables the purge names — the same list erasure uses, so the
 * two cannot disagree about what "theirs" means.
 *
 * ⚠️ SECRETS ARE NOT DATA ABOUT A PERSON. A calendar feed's token IS the
 * credential to read it, a Google account's refresh token is the account, a
 * mail token is the address. {@see scrub()} drops every column whose name says
 * so before a row is written; a portability export that leaked a bearer token
 * would be a breach dressed as compliance.
 *
 * ⚠️ THE WORKSPACE EXPORT NAMES THE TENANT IN EVERY QUERY. The admin's SELECT
 * policy spans every workspace they are in, and "this workspace's tasks" is
 * a question about ONE of them — PlanUsage's rule.
 *
 * Design: dev-docs/2026-09-03-pijuapp-public-product-page.md §8, Phase 4.
 */
final class DataExport
{
    /** Columns never written to an export, by name. */
    private const SECRET_COLUMNS = '/token|secret|password|refresh|access_key|api_key|hash|otp|code$/i';

    /**
     * Tables a workspace export walks, each carrying `tenant_id`.
     *
     * @var array<int, string>
     */
    private const WORKSPACE_TABLES = [
        'spaces', 'sections', 'tasks', 'comments', 'comment_reactions', 'labels', 'label_task',
        'field_definitions', 'field_values', 'dependencies', 'followers', 'time_entries',
        'notes', 'note_folders', 'note_versions', 'note_templates', 'label_note', 'attachments', 'teams', 'team_members',
        'space_members', 'space_teams', 'time_blocks', 'recurrences',
    ];

    /**
     * Tables a person's rows live in, beyond the single-column purge map.
     *
     * @var array<string, array<int, string>>
     */
    private const PERSON_MULTI_COLUMN = [
        'tasks' => ['assigned_to', 'created_by', 'completed_by'],
        'comments' => ['user_id'],
        'attachments' => ['uploaded_by'],
        'time_entries' => ['user_id'],
        'notes' => ['created_by'],
        'time_blocks' => ['user_id'],
        'day_closes' => ['user_id'],
        'week_intentions' => ['user_id'],
        'week_closes' => ['user_id'],
        'calendar_subscriptions' => ['user_id'],
        'google_accounts' => ['user_id'],
        'field_definitions' => ['created_by'],
        'labels' => ['created_by'],
    ];

    /**
     * Everything one person owns or wrote, across every workspace.
     *
     * @return array<string, mixed>
     */
    public function personal(int $userId): array
    {
        $user = DB::table('users')->where('id', $userId)->first();

        $out = [
            'format' => 'piju-personal-export',
            'version' => 1,
            'exported_at' => now()->toIso8601String(),
            'person' => $user === null ? null : $this->scrub((array) $user, ['id', 'full_name', 'name', 'email', 'username', 'timezone', 'language_preference', 'created_at']),
            'workspaces' => [],
        ];

        $tables = array_map(static fn (string $column): array => [$column], TaskPurgeService::USER_OWNED_TABLES);
        foreach (self::PERSON_MULTI_COLUMN as $table => $columns) {
            $tables[$table] = array_values(array_unique(array_merge($tables[$table] ?? [], $columns)));
        }
        ksort($tables);

        // ⚠️ TWO KINDS OF TABLE. Most carry `tenant_id` and are read inside
        // each workspace's context, labelled with it. A few — calendar feeds,
        // preferences that span workspaces — are the person's alone, carry no
        // tenant column and no policy, and are read once, under `account`;
        // reading them per workspace would list the same row N times.
        $personal = [];
        foreach ($tables as $table => $columns) {
            if (Schema::hasTable($table) && !Schema::hasColumn($table, 'tenant_id')) {
                $personal[$table] = $columns;
                unset($tables[$table]);
            }
        }

        $out['account'] = [];
        foreach ($personal as $table => $columns) {
            $found = $this->rowsOf($table, $columns, $userId);
            if ($found !== []) {
                $out['account'][$table] = $found;
            }
        }

        $restore = TenantContext::current();

        try {
            foreach (TenantContext::membershipsFor($userId) as $tenantId) {
                TenantContext::apply([$tenantId], $tenantId);

                $workspace = DB::table('tenants')->where('id', $tenantId)->first(['id', 'name', 'plan']);

                $rows = [];
                foreach ($tables as $table => $columns) {
                    $found = $this->rowsOf($table, $columns, $userId);
                    if ($found !== []) {
                        $rows[$table] = $found;
                    }
                }

                $out['workspaces'][] = [
                    'id' => $tenantId,
                    'name' => $workspace?->name,
                    'plan' => $workspace?->plan,
                    'rows' => $rows,
                ];
            }
        } finally {
            $restore['ids'] === []
                ? TenantContext::clear()
                : TenantContext::apply($restore['ids'], $restore['active']);
        }

        return $out;
    }

    /**
     * The rows of one table naming the person in any of the given columns,
     * scrubbed, under whatever context is current.
     *
     * @param array<int, string> $columns
     * @return array<int, array<string, mixed>>
     */
    private function rowsOf(string $table, array $columns, int $userId): array
    {
        if (!Schema::hasTable($table)) {
            return [];
        }

        $present = array_values(array_filter($columns, static fn (string $c): bool => Schema::hasColumn($table, $c)));
        if ($present === []) {
            return [];
        }

        $query = DB::table($table)->where(function ($q) use ($present, $userId): void {
            foreach ($present as $column) {
                $q->orWhere($column, $userId);
            }
        });

        if (Schema::hasColumn($table, 'id')) {
            $query->orderBy('id');
        }

        return $query->get()->map(fn (object $row): array => $this->scrub((array) $row))->all();
    }

    /**
     * Everything one workspace holds, as one array.
     *
     * @return array<string, mixed>
     */
    public function workspace(int $tenantId): array
    {
        TenantContext::actIn($tenantId);

        $tenant = DB::table('tenants')->where('id', $tenantId)->first(['id', 'name', 'plan', 'created_at']);

        $out = [
            'format' => 'piju-workspace-export',
            'version' => 1,
            'exported_at' => now()->toIso8601String(),
            'workspace' => $tenant === null ? null : (array) $tenant,
            'people' => $this->people($tenantId),
            'tables' => [],
        ];

        // ⚠️ A PERSONAL SPACE IS ITS OWNER'S, NOT THE WORKSPACE'S ("Only you can
        // see this space") — nor is anything hanging off it, save a task also
        // linked onto a shared board (`Task::scopeVisibleTo()`'s rule). A
        // personal note — a comment with `private_user_id` — is likewise the
        // author's, and so are the reactions and files that name it. The
        // person's own export (`personal()`, by `user_id`) keeps theirs.
        $hidden = ['space' => DB::table('spaces')->where('tenant_id', $tenantId)->whereNotNull('personal_user_id')->select('id')];
        $hidden['task'] = DB::table('tasks as ht')->where('ht.tenant_id', $tenantId)->whereIn('ht.space_id', $hidden['space'])
            ->whereNotExists(fn ($q) => $q->from('space_links')->whereColumn('space_links.task_id', 'ht.id')->whereNotIn('space_links.space_id', $hidden['space']))
            ->select('ht.id');
        $hidden['note'] = DB::table('notes')->where('tenant_id', $tenantId)->whereIn('space_id', $hidden['space'])->select('id');
        $hidden['comment'] = DB::table('comments')->where('tenant_id', $tenantId)
            ->where(fn ($q) => $q->whereNotNull('private_user_id')->orWhereIn('task_id', $hidden['task']))->select('id');
        $bySpace = ['space_id' => 'space'];
        $byTask = ['task_id' => 'task'];
        $hiddenBy = [
            'spaces' => ['id' => 'space'], 'sections' => $bySpace, 'labels' => $bySpace, 'field_definitions' => $bySpace,
            'notes' => $bySpace, 'note_folders' => $bySpace, 'space_members' => $bySpace, 'space_teams' => $bySpace,
            'tasks' => ['id' => 'task'], 'comments' => $byTask, 'label_task' => $byTask, 'field_values' => $byTask,
            'followers' => $byTask, 'time_entries' => $byTask, 'time_blocks' => $byTask, 'recurrences' => $byTask,
            'dependencies' => ['blocker_task_id' => 'task', 'blocked_task_id' => 'task'],
            'note_versions' => ['note_id' => 'note'], 'label_note' => ['note_id' => 'note'],
            'comment_reactions' => ['comment_id' => 'comment'],
            'attachments' => ['task_id' => 'task', 'note_id' => 'note', 'comment_id' => 'comment'],
        ];

        foreach (self::WORKSPACE_TABLES as $table) {
            if (!Schema::hasTable($table) || !Schema::hasColumn($table, 'tenant_id')) {
                continue;
            }

            $query = DB::table($table)->where('tenant_id', $tenantId);
            if (Schema::hasColumn($table, 'id')) {
                $query->orderBy('id');
            }

            if ($table === 'comments') {
                $query->whereNull('private_user_id');
            }
            // A null key names nothing hidden, and `NULL NOT IN (…)` would drop the row.
            foreach ($hiddenBy[$table] ?? [] as $column => $kind) {
                $query->where(fn ($q) => $q->whereNull($column)->orWhereNotIn($column, $hidden[$kind]));
            }

            $out['tables'][$table] = $query->get()
                ->map(fn (object $row): array => $this->scrub((array) $row))
                ->all();
        }

        return $out;
    }

    /**
     * One CSV per board, zipped. Each row is a task with its section, assignee,
     * dates, priority, labels and state — what a spreadsheet, or another
     * product's import, can read without knowing this schema.
     *
     * @return string Absolute path of a temporary zip file; the caller deletes it after sending.
     */
    public function workspaceCsvZip(int $tenantId): string
    {
        TenantContext::actIn($tenantId);

        $people = collect($this->people($tenantId))->keyBy('id');
        // ⚠️ NO PERSONAL SPACES — {@see workspace()}'s rule.
        $spaces = DB::table('spaces')->where('tenant_id', $tenantId)->whereNull('archived_at')->whereNull('personal_user_id')->orderBy('id')->get(['id', 'name']);
        $sections = DB::table('sections')->where('tenant_id', $tenantId)->get(['id', 'name'])->keyBy('id');

        $labelsByTask = [];
        foreach (DB::table('label_task as lt')->join('labels as l', 'l.id', '=', 'lt.label_id')
            ->where('lt.tenant_id', $tenantId)->get(['lt.task_id', 'l.name']) as $row) {
            $labelsByTask[(int) $row->task_id][] = (string) $row->name;
        }

        $path = tempnam(sys_get_temp_dir(), 'piju-export-');
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);

        $columns = ['id', 'title', 'board', 'section', 'assignee', 'start_date', 'due_date', 'due_time', 'priority', 'type', 'completed_at', 'labels', 'created_at', 'description'];

        foreach ($spaces as $space) {
            $stream = fopen('php://temp', 'r+');
            fputcsv($stream, $columns);

            // ⚠️ THROUGH `space_links`, NOT `tasks.space_id`: a task can be on
            // several boards at once, and the section it sits in is the link's.
            $tasks = DB::table('space_links as sl')
                ->join('tasks as t', 't.id', '=', 'sl.task_id')
                ->where('sl.tenant_id', $tenantId)
                ->where('sl.space_id', (int) $space->id)
                ->whereNull('t.deleted_at')
                ->orderBy('sl.rank')
                ->orderBy('t.id')
                ->get(['t.*', 'sl.section_id as link_section_id']);

            foreach ($tasks as $task) {
                $assignee = $task->assigned_to === null ? null : $people->get((int) $task->assigned_to);
                fputcsv($stream, [
                    $task->id,
                    $task->title,
                    $space->name,
                    $task->link_section_id !== null && $sections->has((int) $task->link_section_id) ? $sections->get((int) $task->link_section_id)->name : '',
                    $assignee === null ? '' : ($assignee['email'] ?? $assignee['name'] ?? ''),
                    $task->start_date,
                    $task->due_date,
                    $task->due_time,
                    $task->priority,
                    $task->type,
                    $task->completed_at,
                    implode('; ', $labelsByTask[(int) $task->id] ?? []),
                    $task->created_at,
                    // ⚠️ MENTIONS RESOLVED, AND THE CSV IS THE RENDERED HALF
                    // OF THIS EXPORT. A stored `<@18>` names nobody to a
                    // spreadsheet — this column is read exactly as typed, with
                    // no renderer between it and whoever opens it — so the
                    // CSV shows what the app shows.
                    //
                    // ⚠️ THE JSON DUMPS BESIDE IT DELIBERATELY DO NOT, and the
                    // two disagreeing on the same description is a question
                    // somebody will ask. `personal()` and `workspace()` answer
                    // a portability request: their job is the record AS STORED,
                    // token and all, so that an export re-imported somewhere
                    // still names the same person after a rename. This file is
                    // the human's copy and resolves; that one is the machine's
                    // and does not. Neither is a rendering bug.
                    TaskMentions::plain((string) $task->description),
                ]);
            }

            rewind($stream);
            $zip->addFromString('boards/' . $this->fileName((string) $space->name, (int) $space->id) . '.csv', (string) stream_get_contents($stream));
            fclose($stream);
        }

        $zip->addFromString('README.txt', "PiJu workspace export — one CSV per board under boards/. Columns: " . implode(', ', $columns) . "\n");
        $zip->close();

        return $path;
    }

    /**
     * One note as a file a person keeps (plan 2026-09-30 D7): a plain `.md`,
     * or a zip of `note.md` and every attachment its body names that the
     * reader can see — decided here and nowhere else.
     *
     * @return array{path: string, name: string, type: string} A temporary file; the caller deletes it after sending.
     */
    public function noteDownload(Note $note, int $actorId): array
    {
        $bundled = $this->visibleAttachments([(string) $note->body], $actorId);
        $markdown = $this->noteMarkdown($note, $bundled);
        $base = self::fileNameOf((string) $note->title, 'note-' . (int) $note->id);
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-note-');

        if ($bundled === []) {
            file_put_contents($path, $markdown);

            return ['path' => $path, 'name' => $base . '.md', 'type' => 'text/markdown; charset=UTF-8'];
        }

        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('note.md', $markdown);
        $this->addAttachments($zip, $bundled);
        $zip->close();

        return ['path' => $path, 'name' => $base . '.zip', 'type' => 'application/zip'];
    }

    /** The formats {@see noteAs()} writes, as their MIME types. */
    public const NOTE_FORMATS = [
        'rtf' => 'application/rtf',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'odt' => 'application/vnd.oasis.opendocument.text',
    ];

    /**
     * One note as RTF (owner request 2026-10-02, beside D7's `.md`), Word or
     * OpenDocument: the Markdown {@see noteMarkdown()} reads, walked by
     * {@see RtfWriter}, {@see DocxWriter} or {@see OdtWriter}. A PNG or JPEG
     * the body names and the reader can see is embedded within their shared
     * caps ({@see \App\Services\Markdown\PictureBudget}); anything else
     * stays a link.
     *
     * @param key-of<self::NOTE_FORMATS> $format
     * @return array{path: string, name: string, type: string} A temporary file; the caller deletes it after sending.
     */
    public function noteAs(Note $note, int $actorId, string $format): array
    {
        $visible = $this->visibleAttachments([(string) $note->body], $actorId);
        $origin = rtrim(Hosts::application('/'), '/');
        $picture = static fn (int $id): ?string => $visible[$id]['file'] ?? null;
        $title = (string) $note->title;
        $body = TaskMentions::plain((string) $note->body);
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-note-');
        try {
            match ($format) {
                'docx' => (new DocxWriter($origin, $picture))->write($path, $title, $body),
                'odt' => (new OdtWriter($origin, $picture))->write($path, $title, $body),
                default => file_put_contents($path, (new RtfWriter($origin, $picture))->document($title, $body)) === false
                    ? throw new RuntimeException('Cannot write ' . basename($path)) : null,
            };
        } catch (Throwable $e) {
            @unlink($path); // a failed write must not go out as an empty 200 file

            throw $e;
        }

        return ['path' => $path, 'name' => self::fileNameOf($title, 'note-' . (int) $note->id) . '.' . $format, 'type' => self::NOTE_FORMATS[$format]];
    }

    /**
     * Every note on one shelf the reader can see, one `.md` apiece, with the
     * attachments they name that the reader can see under `attachments/`.
     *
     * ⚠️ SUBFOLDERS ARE DIRECTORIES (D4), and a note one level down links its
     * pictures as `../attachments/…` — the bundle stays at the zip's root.
     *
     * @return array{path: string, name: string, type: string} A temporary zip; the caller deletes it after sending.
     */
    public function folderZip(NoteFolder $folder, int $actorId): array
    {
        // Each shelf's directory inside the zip, '' for the folder itself.
        $dirs = [(int) $folder->id => ''];
        $shelves = NoteFolder::query()->whereIn('id', NoteFolder::subtreeIds([(int) $folder->id]))
            ->where('space_id', (int) $folder->space_id)->orderBy('rank')->orderBy('id')->get(['id', 'parent_id', 'name']);
        // ⚠️ `attachments` IS THE BUNDLE'S DIRECTORY: a subfolder of that name becomes "attachments (2)".
        $taken = [(int) $folder->id => ['attachments' => true]];

        // Parents before children, so a child's prefix is always known.
        for ($pass = 0; $pass < NoteFolder::MAX_DEPTH; $pass++) {
            foreach ($shelves as $one) {
                $parent = $one->parent_id === null ? null : (int) $one->parent_id;

                if (!isset($dirs[(int) $one->id]) && $parent !== null && isset($dirs[$parent])) {
                    $taken[$parent] ??= [];
                    $dirs[(int) $one->id] = $dirs[$parent] . self::uniqueName(self::fileNameOf((string) $one->name, 'folder-' . (int) $one->id), '', $taken[$parent]) . '/';
                }
            }
        }

        // The zip is the column, which trails a live room by up to 10 s.
        app(CollabDocs::class)->flush(Note::visibleTo($actorId)->whereIn('folder_id', array_keys($dirs)));
        $notes = Note::visibleTo($actorId)->whereIn('folder_id', array_keys($dirs))->orderBy('id')->get(['id', 'title', 'body', 'folder_id']);
        $bundled = $this->visibleAttachments($notes->pluck('body')->map(static fn ($b): string => (string) $b)->all(), $actorId);

        $path = (string) tempnam(sys_get_temp_dir(), 'piju-folder-');
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);

        foreach ($dirs as $dir) {
            if ($dir !== '') {
                $zip->addEmptyDir(rtrim($dir, '/'));
            }
        }

        $used = [];
        foreach ($notes as $note) {
            $dir = $dirs[(int) $note->folder_id] ?? '';
            $used[$dir] ??= [];
            $name = $dir . self::uniqueName(self::fileNameOf((string) $note->title, 'note-' . (int) $note->id), '.md', $used[$dir]);
            $up = str_repeat('../', substr_count($dir, '/'));
            $zip->addFromString($name, $this->noteMarkdown($note, array_map(static fn (array $one): array => ['path' => $up . $one['path']] + $one, $bundled)));
        }
        $this->addAttachments($zip, $bundled);
        $zip->close();

        return ['path' => $path, 'name' => self::fileNameOf((string) $folder->name, 'folder-' . (int) $folder->id) . '.zip', 'type' => 'application/zip'];
    }

    /**
     * The Markdown a person gets for one note: mentions named through
     * {@see TaskMentions::plain()} (the CSV's rule), rooted links absolute on
     * the app host, bundled attachments relative, `[[wiki]]` kept.
     *
     * @param array<int, array{path: string, file: string}> $bundled
     */
    public function noteMarkdown(Note $note, array $bundled = []): string
    {
        return self::markdownOf(
            (string) $note->title,
            TaskMentions::plain((string) $note->body),
            rtrim(Hosts::application('/'), '/'),
            array_map(static fn (array $one): string => $one['path'], $bundled),
        );
    }

    /**
     * The pure half of {@see noteMarkdown()}, mentions already named.
     * ⚠️ `packages/core/prose/exportMarkdown.ts` is its twin; both read
     * `packages/core/prose/fixtures/export.json`.
     *
     * @param array<int, string> $relative Attachment id => its path inside the zip.
     */
    public static function markdownOf(string $title, string $body, string $origin, array $relative = []): string
    {
        $body = (string) preg_replace_callback(
            '~\]\((/(?!/)[^)\s]*)~',
            static function (array $m) use ($origin, $relative): string {
                if (preg_match('~^/attachments/(\d+)/preview$~', $m[1], $id) === 1 && isset($relative[(int) $id[1]])) {
                    return '](' . $relative[(int) $id[1]];
                }

                return '](' . $origin . $m[1];
            },
            $body
        );

        return '# ' . $title . "\n\n" . $body;
    }

    /**
     * The attachments these bodies name that the reader may see and whose
     * file is still there — `Attachment::visibleTo()`, under the context the
     * request already holds.
     *
     * @param array<int, string> $bodies
     * @return array<int, array{path: string, file: string}> Id => path inside the zip, and the file on disk.
     */
    private function visibleAttachments(array $bodies, int $actorId): array
    {
        preg_match_all('~/attachments/(\d+)/preview~', implode("\n", $bodies), $m);
        $ids = array_values(array_unique(array_map('intval', $m[1])));
        if ($ids === []) {
            return [];
        }

        $out = [];
        foreach (Attachment::visibleTo($actorId)->whereIn('id', $ids)->orderBy('id')->get() as $attachment) {
            if ($attachment->exists()) {
                $out[(int) $attachment->id] = [
                    'path' => 'attachments/' . (int) $attachment->id . '-' . self::fileNameOf((string) $attachment->original_name, 'file'),
                    'file' => $attachment->absolutePath(),
                ];
            }
        }

        return $out;
    }

    /**
     * @param array<int, array{path: string, file: string}> $bundled
     */
    private function addAttachments(ZipArchive $zip, array $bundled): void
    {
        foreach ($bundled as $one) {
            $zip->addFile($one['file'], $one['path']);
        }
    }

    /**
     * A title as a file name: no `/\:*?"<>|`, no control characters.
     */
    public static function fileNameOf(string $title, string $fallback): string
    {
        $clean = trim((string) preg_replace('~[/\\\\:*?"<>|\x00-\x1F\x7F]+~u', '', $title), " .");

        return $clean === '' ? $fallback : mb_substr($clean, 0, 120);
    }

    /**
     * `name.md`, or `name (2).md` when a sibling already took it.
     *
     * @param array<string, true> $used
     */
    private static function uniqueName(string $base, string $extension, array &$used): string
    {
        $name = $base . $extension;
        for ($n = 2; isset($used[mb_strtolower($name)]); $n++) {
            $name = $base . ' (' . $n . ')' . $extension;
        }
        $used[mb_strtolower($name)] = true;

        return $name;
    }

    /**
     * The workspace's members: id, name, email, role — the directory a
     * spreadsheet needs to make sense of an assignee column.
     *
     * @return array<int, array<string, mixed>>
     */
    private function people(int $tenantId): array
    {
        return DB::table('tenant_users as tu')
            ->join('users as u', 'u.id', '=', 'tu.user_id')
            ->where('tu.tenant_id', $tenantId)
            ->orderBy('u.id')
            ->get(['u.id', 'u.full_name', 'u.name', 'u.email', 'tu.role'])
            ->map(static fn (object $r): array => [
                'id' => (int) $r->id,
                'name' => (string) ($r->full_name ?: $r->name),
                'email' => (string) $r->email,
                'role' => (string) $r->role,
            ])
            ->all();
    }

    /**
     * A row with no secrets in it — and, when an allowlist is given, only those columns.
     *
     * @param array<string, mixed> $row
     * @param array<int, string>|null $only
     * @return array<string, mixed>
     */
    private function scrub(array $row, ?array $only = null): array
    {
        $out = [];

        foreach ($row as $column => $value) {
            if ($only !== null && !in_array($column, $only, true)) {
                continue;
            }
            if (preg_match(self::SECRET_COLUMNS, (string) $column) === 1) {
                continue;
            }
            $out[$column] = $value;
        }

        return $out;
    }

    private function fileName(string $name, int $id): string
    {
        $slug = trim((string) preg_replace('/[^A-Za-z0-9._-]+/', '-', $name), '-');

        return ($slug === '' ? 'board' : mb_substr($slug, 0, 60)) . '-' . $id;
    }
}
