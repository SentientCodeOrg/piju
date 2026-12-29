<?php

namespace Tests\Unit\Tasks;

use App\Contracts\HostDirectory;
use App\Services\TaskMentions;
use Tests\UnitTestCase;

/**
 * The parser and the plain-text swap, with no database in reach.
 *
 * ⚠️ `<@id>` ONLY. The product is in beta, so there is no `@handle` layer to
 * keep working — see `mention-contract.md`. `TaskMentionReachTest` (which
 * needs the database, for `TaskAccessService` and the notifier) covers the
 * access filter `inTask()`/`inSpace()` apply; this file covers the parser and
 * {@see TaskMentions::plain()} in isolation.
 *
 * Extends the application TestCase because `plain()` resolves
 * {@see HostDirectory} through the container; nothing here touches the
 * database — a fake is bound per test instead.
 */
final class TaskMentionsTest extends UnitTestCase
{
    public function testASingleIdIsParsed(): void
    {
        $this->assertSame([18], TaskMentions::ids('Ping <@18> please.'));
    }

    public function testSeveralIdsAreParsedInAppearanceOrderWithNoDuplicates(): void
    {
        $this->assertSame(
            [18, 4, 9],
            TaskMentions::ids('<@18> and <@4>, then <@18> again, then <@9>.')
        );
    }

    public function testNoIdsIsAnEmptyArray(): void
    {
        $this->assertSame([], TaskMentions::ids('Nothing here at all.'));
    }

    /**
     * ⚠️ THE PRODUCT IS IN BETA: `@dev` TYPED BY HAND IS JUST PROSE. There is
     * no legacy `@handle` path left to catch it — this is not "a handle that
     * fails to resolve", it never enters the pattern at all.
     */
    public function testAPlainAtWordIsNotAMention(): void
    {
        $this->assertSame([], TaskMentions::ids('cc @dev, can you look?'));
    }

    public function testAnIdCappedAt18DigitsIsTheLimit(): void
    {
        $eighteen = str_repeat('1', 18);
        $nineteen = str_repeat('1', 19);

        $this->assertSame([(int) $eighteen], TaskMentions::ids("<@{$eighteen}>"));
        // ⚠️ NOT PARSED AS A TRUNCATED 18-DIGIT ID. `users.id` is a `bigint`
        // identity column, so nothing this long is ever a real one — a
        // nineteen-digit run is left as prose rather than parsed and then
        // silently failing to resolve.
        $this->assertSame([], TaskMentions::ids("<@{$nineteen}>"));
    }

    public function testAnIdWithNoClosingBracketIsNotParsed(): void
    {
        $this->assertSame([], TaskMentions::ids('<@18 has no closing bracket'));
    }

    // ------------------------------------------- code is not a mention

    /**
     * ⚠️ THE NOTIFIER AND THE RENDERER HAVE TO AGREE, AND THEY DID NOT.
     * {@see MentionTest::testInsideACodeSpanItIsLiteral} pins that
     * `` `<@18>` `` draws no chip — {@see \App\Services\Markdown\MentionParser}
     * sits below CommonMark's backtick parser on purpose — while this scan was
     * a plain regex over the raw body and answered `[18]` for the same text.
     * Somebody documenting the token, pasting it into a code span to explain
     * the syntax, sent a real notification to whoever holds that id, who then
     * opened a comment with nothing highlighted in it.
     */
    public function testAnIdInACodeSpanIsNotAMention(): void
    {
        $this->assertSame([], TaskMentions::ids('look at `<@18>` please'));
    }

    public function testAnIdInABacktickFenceIsNotAMention(): void
    {
        $this->assertSame([], TaskMentions::ids("before\n```\n<@18>\n```\nafter"));
    }

    public function testAnIdInATildeFenceIsNotAMention(): void
    {
        $this->assertSame([], TaskMentions::ids("before\n~~~\n<@18>\n~~~\nafter"));
    }

    public function testAnIdInAnIndentedCodeBlockIsNotAMention(): void
    {
        $this->assertSame([], TaskMentions::ids("before\n\n    <@18>\n\nafter"));
    }

    /**
     * The half that matters: blanking code must not eat the prose around it.
     * An earlier cut of this used `~` as the delimiter on a pattern holding
     * `~{3,}`, which ended the pattern at the first tilde — PHP warned
     * "Unknown modifier", `preg_replace_callback()` answered null, and every
     * body parsed as empty, so NO mention anywhere notified anybody.
     */
    public function testARealMentionBesideCodeIsStillAMention(): void
    {
        $this->assertSame([7], TaskMentions::ids('`<@18>` but really <@7>'));
        $this->assertSame([18, 7], TaskMentions::ids('Ping <@18> and <@7>'));
    }

    // -------------------------------------------------------------- plain()

    public function testPlainSwapsAResolvedIdForItsName(): void
    {
        $this->bindDirectory([18 => 'Nika Anglani']);

        $this->assertSame(
            'Ask @Nika Anglani for the receipts.',
            TaskMentions::plain('Ask <@18> for the receipts.')
        );
    }

    public function testPlainSwapsSeveralIdsInOnePass(): void
    {
        $this->bindDirectory([18 => 'Nika Anglani', 4 => 'Sam Okafor']);

        $this->assertSame(
            '@Nika Anglani and @Sam Okafor, please.',
            TaskMentions::plain('<@18> and <@4>, please.')
        );
    }

    public function testPlainSwapsAnUnresolvedIdForTheUnknownLabel(): void
    {
        $this->bindDirectory([]);

        $this->assertSame(
            'Ask @' . __('app.mention_unknown') . ' for the receipts.',
            TaskMentions::plain('Ask <@404> for the receipts.')
        );
    }

    public function testPlainLeavesABodyWithNoMentionsUntouched(): void
    {
        $this->bindDirectory([]);

        $this->assertSame('Nothing to resolve here.', TaskMentions::plain('Nothing to resolve here.'));
    }

    // ----------------------------------------------- what plain() may name

    /**
     * ⚠️ THE DISCLOSURE `plain()` SHIPPED WITH, AND WHY IT GOES THROUGH
     * {@see \App\Services\MentionNames} NOW. `HostDirectory::users()` answers
     * for ANY id on the host — `users` carries no `tenant_id` and cannot — so
     * resolving straight through it named accounts the reader shares no
     * workspace with. Measured before the fix, under the identical context:
     * `TaskMarkdown::render('Who is <@1>?')` answered "@someone" while this
     * answered "@Dev Admin". Every caller of `plain()` is reachable by typing
     * a token nobody offered you — a note body, a task description — so
     * `<@1>`, `<@2>`, `<@3>` … walked through one of them read back the real
     * name behind every account in the installation.
     */
    public function testPlainNeverNamesSomebodyThisReaderSharesNoWorkspaceWith(): void
    {
        $this->bindDirectory([2 => 'Nika Anglani', 3 => 'Rival Stranger'], [2]);

        $this->assertSame(
            'Colleague @Nika Anglani, stranger @' . __('app.mention_unknown') . '.',
            TaskMentions::plain('Colleague <@2>, stranger <@3>.')
        );
    }

    /**
     * The two resolution paths must answer the same question the same way —
     * that they did not is what the test above exists for.
     */
    public function testPlainAgreesWithTheRendererAboutWhoMayBeNamed(): void
    {
        $this->bindDirectory([2 => 'Nika Anglani', 3 => 'Rival Stranger'], [2]);

        $body = 'Colleague <@2>, stranger <@3>.';

        $this->assertSame(
            TaskMentions::plain($body),
            trim(strip_tags(\App\Services\TaskMarkdown::render($body)))
        );
    }

    /**
     * ⚠️ ONE LOOKUP PER DISTINCT PERSON, NOT PER BODY. `Note::snippet()` is
     * called once per row by `NotesScreen`/`SearchScreen`, the CSV export once
     * per task and the calendar feed once per event — and `Directory::users()`
     * memoises nothing, so resolving per body made a list of fifty notes fifty
     * separate `select … from users`. The scoped cache is what makes the cost
     * the size of the workspace instead of the size of the page.
     */
    public function testResolvingTheSamePersonAcrossManyBodiesCostsOneLookup(): void
    {
        $this->bindDirectory([2 => 'Nika Anglani']);

        $directory = $this->app->make(HostDirectory::class);

        foreach (range(1, 20) as $ignored) {
            TaskMentions::plain('Ping <@2> about this.');
        }

        $this->assertSame(1, $directory->lookups());
    }

    /**
     * @param array<int, string> $names id => name, the whole host's directory
     * @param array<int, int>|null $visible Ids this reader shares a workspace
     *        with; null means "all of them", which is what most of these tests
     *        want. Separate from $names because the disclosure below is
     *        exactly the case where the two differ.
     * @return void
     */
    private function bindDirectory(array $names, ?array $visible = null): void
    {
        $this->app->instance(HostDirectory::class, new class($names, $visible) implements HostDirectory {
            public function __construct(private array $names, private ?array $visible)
            {
            }

            public function viewerIds(): array
            {
                return $this->visible ?? array_keys($this->names);
            }

            public function editorIds(): array
            {
                return $this->viewerIds();
            }

            public function isSuperuser(int $userId): bool
            {
                return false;
            }

            public function user(int $userId): ?array
            {
                return $this->users([$userId])[$userId] ?? null;
            }

            public int $lookups = 0;

            public function lookups(): int
            {
                return $this->lookups;
            }

            public function users(array $userIds): array
            {
                $this->lookups++;

                $out = [];
                foreach ($userIds as $id) {
                    if (isset($this->names[$id])) {
                        $out[$id] = [
                            'id' => $id,
                            'name' => $this->names[$id],
                            'username' => '',
                            'email' => '',
                            'language' => 'en',
                            'avatar_url' => null,
                        ];
                    }
                }

                return $out;
            }

            public function idsForUsernames(array $usernames): array
            {
                return [];
            }

            public function groups(): array
            {
                return [];
            }

            public function groupMembers(int $groupId): array
            {
                return [];
            }

            public function flush(): void
            {
            }

            public function joinable(): array
            {
                return ['table' => 'users', 'id' => 'id', 'name' => 'name', 'fallback' => 'name'];
            }
        });
    }
}
