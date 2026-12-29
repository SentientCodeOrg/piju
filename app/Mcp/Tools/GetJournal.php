<?php

namespace App\Mcp\Tools;

use App\Contracts\HostClock;
use App\Mcp\Wire;
use App\Services\JournalFacts;
use App\Services\TaskNoteService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * ⚠️ NO `meetings` IN THE FACTS: no agent tool exposes a calendar, and a Google
 * event must not leave through the side door of a note (owner decision Q11 of
 * dev-docs/2026-10-29-daily-note.md).
 */
#[IsReadOnly]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class GetJournal extends PijuTool
{
    protected string $name = 'get_journal';

    protected string $title = 'Get journal';

    protected string $description = "The person's daily note for a day (default today), if there is one, and what that day held: top priority, tasks due and done, habits, time blocks. To add to the note, use append_journal.";

    public function schema(JsonSchema $schema): array
    {
        return ['day' => $schema->string()->description("YYYY-MM-DD, in the person's day. Default today.")];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $args = $request->validate(['day' => 'sometimes|date_format:Y-m-d']);
        $day = ($args['day'] ?? null) ?: app(HostClock::class)->nowFor($actor)->format('Y-m-d');
        $note = app(TaskNoteService::class)->journalOn($actor, $day);
        $facts = JournalFacts::forDay($actor, $day, meetings: false);

        return $this->ok([
            'day' => $day,
            'exists' => $note !== null,
            'note' => $note === null ? null : Wire::noteFull($note),
            'facts' => $facts,
        ]);
    }
}
