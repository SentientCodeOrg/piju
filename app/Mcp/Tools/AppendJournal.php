<?php

namespace App\Mcp\Tools;

use App\Contracts\HostClock;
use App\Models\Note;
use App\Services\Collab\CollabDocs;
use App\Services\NoteVersions;
use App\Services\TaskAccessService;
use App\Services\TaskAccessDenied;
use App\Services\TaskNoteService;
use App\Services\TaskSpaceService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * ⚠️ ONLY EVER ADDS A PARAGRAPH. The day's note is made through `note.create`
 * (whose `space()` sets the tenant from the board; a bare service call from a
 * token whose default workspace is not the personal one would file the row in a
 * tenant that disagrees with its board), a live room's last words are stored
 * before the body is read, and the body it replaces is kept as a version.
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class AppendJournal extends PijuTool
{
    protected string $name = 'append_journal';

    protected string $title = 'Append to journal';

    protected string $description = "Add a paragraph to the end of the person's daily note for a day (default today), creating the note if the day has none. Nothing already written is changed.";

    public function schema(JsonSchema $schema): array
    {
        return [
            'text' => $schema->string()->required()->max(20000)->description('Markdown, added after a blank line.'),
            'day' => $schema->string()->description("YYYY-MM-DD, in the person's day. Default today."),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $args = $request->validate(['text' => 'required|string|max:20000', 'day' => 'sometimes|date_format:Y-m-d']);
        $day = ($args['day'] ?? null) ?: app(HostClock::class)->nowFor($actor)->format('Y-m-d');
        $note = app(TaskNoteService::class)->journalOn($actor, $day);
        $created = $note === null;

        if ($note === null) {
            try {
                $space = app(TaskSpaceService::class)->personalFor($actor)->id;
            } catch (TaskAccessDenied) {
                return Response::error(__('api.mcp_needs_space'));
            }

            // No `body`: the server seeds the workspace's "Daily" template. No `title`: it is the day.
            $data = $this->command('note.create', ['space_id' => $space, 'journal_day' => $day, 'client_token' => 'mcp-' . Str::uuid()], $actor);

            if ($data instanceof Response) {
                return $data;
            }

            $note = Note::visibleTo($actor)->findOrFail($data['note_id']);
            // The day got its note from somebody else in the meantime: this call only added to it.
            $created = !($data['existing'] ?? false);
        }

        // The room's last unstored seconds, outside any transaction, before the body is read.
        app(CollabDocs::class)->flush($note);
        $stored = (string) $note->refresh()->body;
        $body = rtrim($stored) === '' ? $args['text'] : rtrim($stored) . "\n\n" . $args['text'];

        // ⚠️ KEPT FIRST, UNCONDITIONALLY, as update_note does: the command's own keepIfDue() adds none
        // when the same person wrote inside ten minutes, and the agent writes as that person.
        $data = DB::transaction(function () use ($note, $body, $stored, $actor) {
            // Only for a writer: keep() prunes, and a refusal from the command would not roll it back.
            if (app(TaskAccessService::class)->canEdit((int) $note->space_id, $actor)) {
                app(NoteVersions::class)->keep($note);
            }

            return $this->command('note.update', ['note_id' => (int) $note->id, 'body' => $body, 'base' => ['body' => $stored]], $actor);
        });

        // ⚠️ `forked`/`theirs` ARE THE COMMAND'S OWN: the note moved between the read above and the write, so the
        // paragraph went into a copy and the day's note is as it was. The agent must be able to say so.
        return $data instanceof Response ? $data : $this->ok(
            ['note_id' => (int) $note->id, 'day' => $day, 'created' => $created] + Arr::only($data, ['forked', 'theirs'])
        );
    }
}
