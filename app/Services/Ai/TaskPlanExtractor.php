<?php

namespace App\Services\Ai;

use App\Contracts\HostAi;

/**
 * One "Plan with AI": cap check → prompt → Claude → sanitise → usage log.
 * The third of this module's AI surfaces, and it follows the other two exactly.
 *
 * ⚠️ NOTHING HERE WRITES A TASK. It returns a list of proposals and stops. The
 * reader ticks, edits and drops them, and only what survives reaches the
 * database — through `POST /tasks/spaces/{space}/items`, the ordinary create
 * every other composer uses, with no AI-specific write path anywhere. A button
 * that filed twelve tasks onto somebody's board unasked would have to be undone
 * twelve times, and half of them would be found weeks later.
 *
 * ⚠️ AND THE PROPOSALS ARE FLAT. No parents, no sub-tasks, no dependencies —
 * one level, {@see TaskStepSuggester}'s rule for the same reason: structure a
 * machine guessed at is structure somebody has to unpick, and this surface is
 * already asking a reader to review twenty rows.
 *
 * ⚠️ EVERY ID THE MODEL RETURNS IS RE-CHECKED AGAINST WHAT IT WAS OFFERED.
 * `section_id` and `label_ids` are prompted as closed lists, which is a request
 * and not a guarantee; {@see clean()} drops anything not in the offered set. A
 * model that hallucinated section 91 would otherwise hand the composer an id
 * that belongs to another board — `TaskService` would refuse it, but the reader
 * would meet that refusal one task at a time, after approving them all.
 *
 * Client and config are injected so a stub host tests this without a network.
 *
 * @package App\Services\Ai
 */
final class TaskPlanExtractor
{
    /** The usage log's name for this surface. */
    private const SURFACE = 'plan_with_ai';

    /** What a proposal may say about urgency. `Task::PRIORITIES`, said here. */
    private const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

    /**
     * ⚠️ NO CLIENT, NO METER, NO MONTH BOUNDARY — {@see TaskDayPlanner} and
     * {@see TaskStepSuggester} lost the same three for the same reason: the
     * monthly cap is not this module's to keep.
     *
     * @param HostAi $ai The host's assist, metered on its side.
     * @param string $instructions The workspace's module instructions, appended
     *        to the system prompt.
     * @param string $locale The reader's UI locale.
     */
    public function __construct(
        private readonly HostAi $ai,
        private readonly string $instructions = '',
        private readonly string $locale = 'en',
    ) {
    }

    /**
     * The tasks to offer for one drop of material.
     *
     * @param string $text What the reader typed or pasted. May be empty when
     *        files carry the whole ask.
     * @param array<int, array{contents: string, media_type: string, name?: string}> $files
     *        PDFs and images, handed to the model whole.
     * @param array<int, array{name: string, text: string}> $documents Files read
     *        into text before they got here — see {@see \App\Support\DroppedDocument}.
     * @param array<string, mixed> $board `name`, `sections` and `labels`: the
     *        closed lists the proposals may choose ids from.
     * @param string $today `Y-m-d`, in the reader's own zone.
     * @param string $weekday That day's name.
     * @param int $userId Who is asking, for usage logging.
     * @return array<int, array<string, mixed>> Up to MAX_TASKS proposals; empty
     *         when the material asks for no work, which is the caller's own 422.
     * @throws AiAssistException 'cap_reached' at the monthly cap; whatever the
     *         host reports otherwise.
     */
    public function extract(
        string $text,
        array $files,
        array $documents,
        array $board,
        string $today,
        string $weekday,
        int $userId,
    ): array {
        $this->assertWithinCap();

        $system = TaskPlanPrompts::system($this->instructions, $this->locale);
        $user = TaskPlanPrompts::user($text, $documents, $board, $today, $weekday);

        // ⚠️ ONE CALL WHATEVER WAS DROPPED, and the files ride in it rather than
        // in one call each. Material dropped together is one ask told in pieces
        // — a brief and the spreadsheet it refers to — and read separately each
        // piece proposes its own half-right list for the reader to reconcile by
        // hand. `ClaudeClient::completeWithAttachments()` makes the same
        // argument where the blocks are built.
        $raw = $files === []
            ? $this->ai->complete($system, $user, TaskPlanPrompts::MAX_TOKENS, self::SURFACE, $userId)
            : $this->ai->completeWithFiles($system, $user, $files, TaskPlanPrompts::MAX_TOKENS, self::SURFACE, $userId);

        if ($raw['error'] !== null) {
            // The host's slug, thrown as this module's exception again — see
            // TaskStepSuggester::run(). Recording what a billed failure cost
            // happened on the host's side, where the meter is.
            throw new AiAssistException($raw['error']);
        }

        return self::clean(AiOutputParser::jsonObject($raw['text']), $board);
    }

    /**
     * The usable proposals in one parsed answer.
     *
     * ⚠️ PURE AND PUBLIC so every trimming rule is tested without a network.
     * Everything here is about a model that did not follow the shape: a missing
     * key, a bare list of strings where objects were asked for, a date in the
     * wrong format, an id from another board, a title that came back as a
     * paragraph, twenty-five rows, the same task twice.
     *
     * ⚠️ A BAD FIELD LOSES THE FIELD, NOT THE TASK. "Draft the report" with a
     * due date of "next Tuesday" is a good proposal with one unusable extra;
     * dropping the row would lose work the material really did ask for over a
     * detail the reader can fill in themselves in two seconds. Only a missing
     * TITLE loses the row, because there is nothing left of it.
     *
     * @param array<string, mixed>|null $parsed
     * @param array<string, mixed> $board The vocabulary the model was offered.
     * @return array<int, array<string, mixed>>
     */
    public static function clean(?array $parsed, array $board = []): array
    {
        $rows = $parsed['tasks'] ?? null;

        if (!is_array($rows)) {
            return [];
        }

        $sections = self::idsOf($board['sections'] ?? []);
        $labels = self::idsOf($board['labels'] ?? []);

        $tasks = [];
        $seen = [];

        foreach ($rows as $row) {
            // A bare list of strings is the commonest shape drift, and it is
            // still an answer: each string is a title with nothing else said.
            if (is_string($row)) {
                $row = ['title' => $row];
            }

            if (!is_array($row)) {
                continue;
            }

            $title = self::title($row['title'] ?? null);

            if ($title === null) {
                continue;
            }

            // ⚠️ DEDUPED CASE-INSENSITIVELY. A document that states the same
            // action in its summary and again in its body produces it twice,
            // and two identical rows in a review list read as a mistake by the
            // reader rather than by the model.
            $key = mb_strtolower($title);

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;

            $task = ['title' => $title];

            $description = self::description($row['description'] ?? null);

            if ($description !== null) {
                $task['description'] = $description;
            }

            $due = self::dueDate($row['due_date'] ?? null);

            if ($due !== null) {
                $task['due_date'] = $due;
            }

            $priority = self::priority($row['priority'] ?? null);

            if ($priority !== null) {
                $task['priority'] = $priority;
            }

            $sectionId = self::oneOf($row['section_id'] ?? null, $sections);

            if ($sectionId !== null) {
                $task['section_id'] = $sectionId;
            }

            $labelIds = self::someOf($row['label_ids'] ?? null, $labels);

            if ($labelIds !== []) {
                $task['label_ids'] = $labelIds;
            }

            $tasks[] = $task;

            if (count($tasks) >= TaskPlanPrompts::MAX_TASKS) {
                break;
            }
        }

        return $tasks;
    }

    /**
     * One title, or null when there is nothing left of it.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function title(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        // ⚠️ NEWLINES COLLAPSED, NOT KEPT. A title is one line; every list,
        // card and email in this product renders a newline in one as a run-on.
        $title = trim(preg_replace('/\s+/u', ' ', $value) ?? '');
        // Numbering the model added despite being asked for a JSON array, and
        // the "TODO:" the prompt asks it not to write.
        $title = preg_replace('/^\s*(?:\d+[.)]|[-*•])\s*/u', '', $title) ?? $title;
        $title = preg_replace('/^\s*(?:TODO|TASK)\s*[:\-]\s*/ui', '', $title) ?? $title;
        $title = trim($title);

        if ($title === '') {
            return null;
        }

        return mb_substr($title, 0, TaskPlanPrompts::MAX_TITLE_LENGTH);
    }

    /**
     * One description, or null when it says nothing.
     *
     * ⚠️ LINE BREAKS SURVIVE HERE, unlike in a title: `tasks.description` is
     * prose, the drawer draws it as prose, and a two-paragraph brief flattened
     * into one is harder to read than the thing it came from.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function description(mixed $value): ?string
    {
        if (is_array($value)) {
            // An object or a list where a string was asked for: join what is
            // stringy in it rather than throw the prose away.
            $value = implode("\n", array_filter($value, 'is_string'));
        }

        if (!is_string($value)) {
            return null;
        }

        $text = trim(preg_replace('/[ \t]+/u', ' ', $value) ?? $value);

        if ($text === '') {
            return null;
        }

        return mb_substr($text, 0, TaskPlanPrompts::MAX_DESCRIPTION_LENGTH);
    }

    /**
     * One `Y-m-d`, or null.
     *
     * ⚠️ THE FORMAT IS CHECKED AND SO IS THE DATE. `checkdate()` is what tells
     * "2026-02-30" — a shape-correct answer naming a day that does not exist —
     * from a real one; without it the composer posts it, `TaskRequest`'s `date`
     * rule refuses it, and the reader meets that refusal one row at a time
     * after approving the lot.
     *
     * ⚠️ AND A DATETIME IS ACCEPTED BY ITS DATE. "2026-09-30T00:00:00Z" is the
     * model being helpful in the wrong shape, and the day in it is right.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function dueDate(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $value = trim($value);

        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $value, $found) !== 1) {
            return null;
        }

        [, $year, $month, $day] = $found;

        if (!checkdate((int) $month, (int) $day, (int) $year)) {
            return null;
        }

        return $year . '-' . $month . '-' . $day;
    }

    /**
     * One of the four words, or null.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function priority(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $word = strtolower(trim($value));

        return in_array($word, self::PRIORITIES, true) ? $word : null;
    }

    /**
     * One id, but only if it was offered.
     *
     * @param mixed $value
     * @param array<int, int> $offered
     * @return int|null
     */
    private static function oneOf(mixed $value, array $offered): ?int
    {
        if (!is_numeric($value)) {
            return null;
        }

        $id = (int) $value;

        return in_array($id, $offered, true) ? $id : null;
    }

    /**
     * The offered ids among those returned, deduped and capped.
     *
     * @param mixed $value
     * @param array<int, int> $offered
     * @return array<int, int>
     */
    private static function someOf(mixed $value, array $offered): array
    {
        if (!is_array($value)) {
            return [];
        }

        $ids = [];

        foreach ($value as $one) {
            $id = self::oneOf($one, $offered);

            if ($id === null || in_array($id, $ids, true)) {
                continue;
            }

            $ids[] = $id;

            if (count($ids) >= TaskPlanPrompts::MAX_LABELS) {
                break;
            }
        }

        return $ids;
    }

    /**
     * The ids in one offered vocabulary list.
     *
     * @param mixed $rows
     * @return array<int, int>
     */
    private static function idsOf(mixed $rows): array
    {
        if (!is_array($rows)) {
            return [];
        }

        $ids = [];

        foreach ($rows as $row) {
            if (is_array($row) && isset($row['id']) && is_numeric($row['id'])) {
                $ids[] = (int) $row['id'];
            }
        }

        return $ids;
    }

    /**
     * @return void
     * @throws AiAssistException
     */
    private function assertWithinCap(): void
    {
        // Asked before the prompt is built; the host asks again inside the
        // call, which is the one that actually protects the budget.
        if (!$this->ai->available()) {
            throw new AiAssistException('cap_reached');
        }
    }
}
