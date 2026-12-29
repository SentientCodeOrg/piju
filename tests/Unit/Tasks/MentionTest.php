<?php

namespace Tests\Unit\Tasks;

use App\Contracts\HostDirectory;
use App\Services\TaskMarkdown;
use Tests\UnitTestCase;

/**
 * `<@18>` — the chip {@see \App\Services\Markdown\MentionExtension} draws.
 * See `mention-contract.md` §3 for the exact markup this pins.
 *
 * ⚠️ THE PRIORITY TEST IS THE REASON THIS FILE EXISTS, the way the same test
 * exists in {@see WikiLinkTest} for `[[Title]]`. `<` is where CommonMark's
 * core looks for an autolink and for raw HTML, and `html_input: strip` is in
 * play on every body this renders — losing that race would not draw a mention
 * wrong, it would draw NOTHING. Both neighbours are asserted below so a change
 * to `MentionExtension`'s registered priority fails the build rather than
 * shipping a silently empty mention.
 *
 * ⚠️ THE BATCHING TEST IS THE SECOND REASON. The name is resolved by a
 * `DocumentParsedEvent` listener that walks the WHOLE finished tree once,
 * never by the parser or the renderer per mention — a fake `HostDirectory`
 * that counts its own calls is what proves a five-mention body costs one
 * lookup rather than five.
 */
final class MentionTest extends UnitTestCase
{
    /**
     * @param array<int, string> $names id => name
     * @return object A HostDirectory fake exposing `calls()`.
     */
    private function directory(array $names): object
    {
        $fake = new class($names) implements HostDirectory {
            public int $callCount = 0;

            /** @var array<int, array<int, int>> */
            public array $calls = [];

            public function __construct(private array $names)
            {
            }

            public function viewerIds(): array
            {
                return array_keys($this->names);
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

            public function users(array $userIds): array
            {
                $this->callCount++;
                $this->calls[] = array_values($userIds);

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
        };

        $this->app->instance(HostDirectory::class, $fake);

        return $fake;
    }

    /**
     * The same fake, but with "whose names exist" and "whom this reader may
     * see" as SEPARATE lists — which {@see self::directory()} deliberately
     * cannot express, since it answers `viewerIds()` with whatever it knows.
     *
     * @param array<int, string> $names id => name, the whole host's directory
     * @param array<int, int> $visible ids this reader shares a workspace with
     * @return object
     */
    private function directoryHiding(array $names, array $visible): object
    {
        $fake = new class($names, $visible) implements HostDirectory {
            /** @var array<int, array<int, int>> */
            public array $calls = [];

            /**
             * @param array<int, string> $names
             * @param array<int, int> $visible
             */
            public function __construct(private array $names, private array $visible)
            {
            }

            public function viewerIds(): array
            {
                return $this->visible;
            }

            public function editorIds(): array
            {
                return $this->visible;
            }

            public function isSuperuser(int $userId): bool
            {
                return false;
            }

            public function user(int $userId): ?array
            {
                return $this->users([$userId])[$userId] ?? null;
            }

            public function users(array $userIds): array
            {
                $this->calls[] = array_values($userIds);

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
        };

        $this->app->instance(HostDirectory::class, $fake);

        return $fake;
    }

    /**
     * ⚠️ THE DISCLOSURE THIS SHIPPED WITH FOR ONE ROUND, AND THE REASON THE
     * FILTER IN {@see \App\Services\Markdown\MentionExtension} EXISTS.
     * `HostDirectory::users()` answers for ANY id on the host — `users` carries
     * no `tenant_id` and cannot — while the token is plain text anybody may
     * type or POST. Measured against the running app before the fix: as user 1,
     * a comment reading `<@3>` came back rendered `@Rival Stranger`, an account
     * in another company sharing no workspace, while the NOTIFIER had correctly
     * refused it. Walking `<@1>`, `<@2>`, `<@3>` … would have read back the real
     * name behind every account on the host.
     */
    public function testAnIdThisReaderSharesNoWorkspaceWithIsNeverNamed(): void
    {
        $fake = $this->directoryHiding([2 => 'Nika Anglani', 3 => 'Rival Stranger'], [2]);

        $html = TaskMarkdown::render('Stranger <@3> and colleague <@2>.');

        $this->assertStringContainsString('data-mention-id="2" contenteditable="false">@Nika Anglani', $html);
        $this->assertStringNotContainsString('Rival Stranger', $html);
        $this->assertStringContainsString(
            'data-mention-id="3" contenteditable="false">@' . __('app.mention_unknown'),
            $html
        );
    }

    /**
     * ⚠️ AND THE STRANGER'S ID IS NEVER EVEN ASKED ABOUT. Drawing the unknown
     * label after fetching the name would still have put it in this process's
     * memory and in the query log; the filter runs BEFORE the lookup, so the
     * directory is only ever asked about people this reader may already see.
     */
    public function testTheHiddenIdIsNotEvenSentToTheDirectory(): void
    {
        $fake = $this->directoryHiding([2 => 'Nika Anglani', 3 => 'Rival Stranger'], [2]);

        TaskMarkdown::render('Stranger <@3> and colleague <@2>.');

        $this->assertSame([[2]], $fake->calls);
    }

    /**
     * With nobody in context at all — a queue worker, a console render — every
     * mention draws the label rather than a name nobody asked for, and the
     * directory is not asked at all.
     */
    public function testWithNoWorkspaceInContextNothingIsNamed(): void
    {
        $fake = $this->directoryHiding([2 => 'Nika Anglani'], []);

        $html = TaskMarkdown::render('Ping <@2>.');

        $this->assertStringNotContainsString('Nika Anglani', $html);
        $this->assertStringContainsString('@' . __('app.mention_unknown'), $html);
        $this->assertSame([], $fake->calls);
    }

    public function testAKnownIdBecomesTheChipTheContractFixes(): void
    {
        $this->directory([18 => 'Nika Anglani']);

        $html = TaskMarkdown::render('Ping <@18> please.');

        $this->assertStringContainsString(
            '<span class="tasks-mention" data-mention-id="18" contenteditable="false">@Nika Anglani</span>',
            $html
        );
    }

    /**
     * ⚠️ NOT AN ERROR STATE, the same way an unresolved `[[Title]]` is not
     * one — see {@see WikiLinkTest}. Somebody removed or never had the id;
     * the chip still draws, naming nobody.
     */
    public function testAnUnknownIdRendersTheUnknownLabel(): void
    {
        $this->directory([]);

        $html = TaskMarkdown::render('Ping <@404> please.');

        $this->assertStringContainsString(
            '<span class="tasks-mention" data-mention-id="404" contenteditable="false">@' . __('app.mention_unknown') . '</span>',
            $html
        );
    }

    /**
     * ⚠️ THE PRODUCT IS IN BETA: `@dev` IS PROSE, NOT A MENTION. There is no
     * `@handle` layer left to render as a chip, resolved or not — it is
     * simply the words as typed.
     */
    public function testAPlainAtWordRendersAsProseNotAChip(): void
    {
        $this->directory([]);

        $html = TaskMarkdown::render('cc @dev, can you look?');

        $this->assertStringNotContainsString('tasks-mention', $html);
        $this->assertStringContainsString('@dev', $html);
    }

    /**
     * ⚠️ BACKTICKS STAY ABOVE THIS PARSER (priority 150 to 100), so a mention
     * token shown as an EXAMPLE — how somebody documents the syntax for a
     * colleague — is still code rather than a chip.
     */
    public function testInsideACodeSpanItIsLiteral(): void
    {
        $this->directory([18 => 'Nika Anglani']);

        $html = TaskMarkdown::render('Type `<@18>` to mention somebody.');

        $this->assertStringContainsString('<code>&lt;@18&gt;</code>', $html);
        $this->assertStringNotContainsString('tasks-mention', $html);
    }

    /**
     * A fenced block never reaches inline parsing at all — block parsing
     * claims it first, the same as any other code fence.
     */
    public function testInsideAFencedCodeBlockItIsLiteral(): void
    {
        $this->directory([18 => 'Nika Anglani']);

        $html = TaskMarkdown::render("```\n<@18>\n```");

        $this->assertStringContainsString('&lt;@18&gt;', $html);
        $this->assertStringNotContainsString('tasks-mention', $html);
    }

    /**
     * ⚠️ NEITHER `AutolinkParser` NOR `HtmlInlineParser` CAN CLAIM `<@18>` —
     * checked in `MentionExtension`'s own docblock — but this proves the
     * inverse holds too: registering `MentionParser` at priority 100 must not
     * steal what an ordinary autolink or a raw tag was always owed.
     */
    public function testOrdinaryAutolinksAndRawTagsAreUntouched(): void
    {
        $this->directory([]);

        $html = TaskMarkdown::render('See <https://example.test> and <em>hi</em>.');

        $this->assertStringContainsString('<a href="https://example.test">https://example.test</a>', $html);
        // `html_input: strip` removes the raw tag; the point here is only that
        // it was never mistaken for a mention.
        $this->assertStringNotContainsString('tasks-mention', $html);
    }

    /**
     * ⚠️ THE WHOLE POINT OF RESOLVING IN ONE BATCH. Five mentions — three of
     * them repeats — cost one call to `HostDirectory::users()`, carrying each
     * distinct id once, not one call per mention.
     */
    public function testFiveMentionsAreResolvedInOneBatchedCall(): void
    {
        $fake = $this->directory([1 => 'Ada', 2 => 'Bo']);

        TaskMarkdown::render('<@1> <@2> <@1> <@2> <@1>');

        $this->assertSame(1, $fake->callCount);
        $this->assertSame([1, 2], $fake->calls[0]);
    }

    /**
     * ⚠️ THE NAME IS ESCAPED BY HAND, the same measured fact
     * {@see WikiLinkTest} pins for a title: `HtmlElement` takes its contents
     * pre-escaped, it does not escape them.
     */
    public function testAResolvedNameCannotCarryMarkup(): void
    {
        $this->directory([18 => '<img src=x onerror=alert(1)>']);

        $html = TaskMarkdown::render('Ping <@18>.');

        $this->assertStringNotContainsString('<img', $html);
        $this->assertStringContainsString('&lt;img src=x onerror=alert(1)&gt;', $html);
    }

    /**
     * The other extensions keep working beside this one.
     */
    public function testTheOtherExtensionsStillRun(): void
    {
        $this->directory([18 => 'Nika Anglani']);

        $html = TaskMarkdown::render('==mark== and ++under++ beside <@18>.');

        $this->assertStringContainsString('<mark>mark</mark>', $html);
        $this->assertStringContainsString('<u>under</u>', $html);
        $this->assertStringContainsString('tasks-mention', $html);
    }
}
