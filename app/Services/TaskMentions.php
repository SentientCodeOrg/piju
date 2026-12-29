<?php

namespace App\Services;

use App\Models\Task;

/**
 * Who is named in a piece of prose, and which of them may be told.
 *
 * ⚠️ ONE PARSER, THREE CALLERS. The regex and the "resolves to nobody unless
 * they can already read it" rule were written twice — once in
 * {@see TaskCommentService} and once in {@see TaskNoteService}, identical but
 * for the access question — and a description's mentions would have made a
 * third copy. Two of anything drifts; three is a promise to drift.
 *
 * ⚠️ THE RULE ITSELF: a mention of somebody without access resolves to NOBODY
 * and is left as plain text. Notifying them would tell them a private board
 * holds something worth naming them in, which is the existence of the thing
 * they are not allowed to see. It is also why nothing here GRANTS anything —
 * naming a person is not a way to let them in.
 *
 * ⚠️ A MENTION NAMES AN ID, NOT A HANDLE. `users.username` is nullable and
 * editable, so a handle in stored prose breaks on rename and cannot name
 * somebody who has none — the reasoning is in `mention-contract.md`. The
 * product is in beta, so there is no `@handle` layer to keep working: `@dev`
 * typed in a body today is prose, exactly like any other word starting with
 * `@`, and notifies nobody.
 *
 * @package App\Services
 */
class TaskMentions
{
    /**
     * ⚠️ DIGITS ONLY, CAPPED AT 18. `users.id` is a `bigint` identity column —
     * AGENTS.md's schema conventions — and nothing that long is ever a real
     * id, so a longer run of digits is left as prose rather than parsed and
     * then silently failing to resolve. The brackets are the whole boundary:
     * unlike a handle, a digit run has no characters of its own that could
     * make one id a prefix of another, so there is no equivalent of "@bobby
     * is not a mention of @bob" to guard against here.
     */
    public const PATTERN = '~<@(\d{1,18})>~';

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private TaskAccessService $access)
    {
    }

    /**
     * The ids written in a body, whoever they turn out to be.
     *
     * @param string $body
     * @return int[] Unique, in the order they first appear.
     */
    public static function ids(string $body): array
    {
        if (preg_match_all(self::PATTERN, self::outsideCode($body), $matches) === 0) {
            return [];
        }

        return array_values(array_unique(array_map('intval', $matches[1])));
    }

    /**
     * The body with everything CommonMark would draw as code blanked out.
     *
     * ⚠️ THE NOTIFIER AND THE RENDERER HAVE TO AGREE ON WHAT A MENTION IS, AND
     * THEY DID NOT. `MentionTest::testInsideACodeSpanItIsLiteral` pins that
     * `` `<@18>` `` renders as literal code and draws no chip — correctly,
     * because {@see Markdown\MentionParser} sits below CommonMark's backtick
     * parser on purpose — while this scan was a plain regex over the raw body
     * and answered `[18]` for the same text. So somebody documenting the token,
     * pasting `<@18>` into a code span to explain the syntax, sent a real
     * notification to whoever holds that id, who then opened a comment with
     * nothing highlighted in it.
     *
     * ⚠️ BLANKED, NOT REMOVED — the runs are replaced with spaces of the same
     * length rather than cut out, so nothing either side of a fence can be
     * joined into a token that was never written.
     *
     * ⚠️ FENCES AND INDENTED BLOCKS BEFORE SPANS, which is CommonMark's own
     * precedence: a backtick inside a fenced block opens nothing, so spans
     * have to be looked for in what is left rather than in the original.
     *
     * ⚠️ WHAT THIS STILL DOES NOT COVER, said plainly rather than implied: a
     * token inside a link destination or an HTML comment is not code, is not
     * blanked here, and still notifies while rendering as something other than
     * a chip. Those need the real parser, which this cannot call — rendering
     * resolves names, and resolving names asks the directory, so a parse here
     * would be a round trip on the notification path. Code is the case the
     * renderer asserts and the case somebody actually hits.
     *
     * @param string $body
     * @return string
     */
    private static function outsideCode(string $body): string
    {
        $blank = static fn (array $m): string => str_repeat(' ', strlen($m[0]));

        // Fenced blocks: ``` or ~~~, to a matching closer or the end.
        // ⚠️ `#` DELIMITERS, NOT `~`. A tilde fence is `~~~`, and with `~` as
        // the delimiter the pattern ends at the first one of them — PHP warns
        // "Unknown modifier '{'", `preg_replace_callback()` answers null, and
        // this method then returns the empty string for EVERY body, so no
        // mention anywhere parses or notifies. Caught by running it; it fails
        // silent-and-total rather than loud.
        $body = (string) preg_replace_callback(
            '#^[ \t]*(`{3,}|~{3,})[^\n]*\n.*?(?:^[ \t]*\1[^\n]*$|\z)#ms',
            $blank,
            $body
        );

        // Indented code blocks: four spaces or a tab at the start of a line.
        $body = (string) preg_replace_callback('~^(?: {4}|\t)[^\n]*$~m', $blank, $body);

        // Code spans: a run of backticks, to the next run of the same length.
        return (string) preg_replace_callback('~(`+)(?:[^`]|(?!\1)`)*\1~', $blank, $body);
    }

    /**
     * Named in this body AND able to read this task.
     *
     * ⚠️ ACROSS EVERY BOARD THE TASK IS ON, since it can be on several. A
     * colleague who reaches the task through the board you are both working on
     * is mentionable there whether or not they can see the board it calls home.
     *
     * @param string $body
     * @param Task $task
     * @return int[] User ids, ascending, no duplicates.
     */
    public function inTask(string $body, Task $task): array
    {
        return $this->allowed(
            $body,
            fn (int $adminId): bool => $this->access->canViewTask($task, $adminId)
        );
    }

    /**
     * Named in this body AND able to read this board.
     *
     * @param string $body
     * @param int $spaceId
     * @return int[] User ids, ascending, no duplicates.
     */
    public function inSpace(string $body, int $spaceId): array
    {
        return $this->allowed(
            $body,
            fn (int $adminId): bool => $this->access->canView($spaceId, $adminId)
        );
    }

    /**
     * Who is named now and was not named before.
     *
     * ⚠️ WHAT MAKES A DESCRIPTION'S MENTIONS BEARABLE. The drawer saves prose
     * on every pause, so telling everybody named on each save would notify the
     * same three people once a sentence — and a feature that notifies that hard
     * is a reason to mute the product. Only the difference is news.
     *
     * @param int[] $before
     * @param int[] $after
     * @return int[] Ascending, no duplicates.
     */
    public static function added(array $before, array $after): array
    {
        $fresh = array_values(array_diff($after, $before));

        sort($fresh);

        return $fresh;
    }

    /**
     * A body, with every `<@id>` swapped for the name it names right now.
     *
     * ⚠️ FOR A SURFACE THAT SHOWS WORDS AND NOTHING ELSE. `HomeScreen`'s digest
     * card and `Note::snippet()` both cut a body down to a plain sentence
     * without ever running it through {@see TaskMarkdown} — there is no chip to
     * draw there, only text — so a stored `<@18>` would otherwise reach the
     * reader exactly as typed. This is the same swap {@see Markdown\Mention}
     * draws as a chip, minus the markup.
     *
     * ⚠️ ACCESS-FILTERED AND CACHED, BOTH THROUGH {@see MentionNames}. An
     * earlier version argued no check was needed because the whole body is
     * already something the reader may see — true of the body, and false of
     * the directory lookup it triggers. See that class, and the note at the
     * call below.
     *
     * @param string $body
     * @return string
     */
    public static function plain(string $body): string
    {
        $ids = self::ids($body);

        if ($ids === []) {
            return $body;
        }

        // ⚠️ THROUGH `MentionNames`, WHICH IS THE ACCESS FILTER — AND LEAVING
        // IT OUT HERE WAS A DISCLOSURE. This used to ask `HostDirectory` for
        // the names directly, which answers for ANY id on the host: under the
        // identical context `TaskMarkdown::render('Who is <@1>?')` answered
        // "@someone" while this answered "@Dev Admin". Every surface below is
        // reachable by typing a token nobody offered you — a note body, a task
        // description — so `<@1>`, `<@2>`, `<@3>` … walked through one of them
        // read back the real name behind every account in the installation.
        $names = app(MentionNames::class)->forIds($ids);
        $unknown = '@' . __('app.mention_unknown');

        return (string) preg_replace_callback(
            self::PATTERN,
            static fn (array $m): string => isset($names[(int) $m[1]])
                ? '@' . $names[(int) $m[1]]
                : $unknown,
            $body
        );
    }

    /**
     * The named admins one predicate says may be told.
     *
     * @param string $body
     * @param callable(int): bool $mayRead
     * @return int[]
     */
    private function allowed(string $body, callable $mayRead): array
    {
        $ids = self::ids($body);

        if ($ids === []) {
            return [];
        }

        // access-checked: the ids are filtered by $mayRead before they leave
        // this method.
        //
        // ⚠️ AND NARROWED TO REAL, ACTIVE ACCOUNTS FIRST. The handle version
        // got this for nothing — `idsForUsernames()` could only ever answer
        // with ids it had found in `users` — but an id is typed, so `<@999999>`
        // reaches the predicate with nothing having checked that any such
        // account exists. It is filtered out today only because the role lookup
        // finds no membership row for it; a predicate that ever answers true
        // without one (a superadmin short-circuit, an "everyone in this
        // workspace may view" branch) would write a notification row pointing
        // at nobody. `appViewerIds()` is the same base set the RENDERER draws
        // from ({@see MentionNames}), so the two agree on who exists before
        // they diverge on who may be told.
        $visible = array_flip($this->access->appViewerIds());

        $allowed = array_values(array_filter(
            $ids,
            static fn (int $id): bool => isset($visible[$id])
        ));

        $allowed = array_values(array_filter($allowed, $mayRead));

        sort($allowed);

        return $allowed;
    }
}
