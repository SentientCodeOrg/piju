<?php

namespace Tests\Unit\Tasks;

use App\Contracts\HostDirectory;
use App\Models\Note;
use Tests\UnitTestCase;

/**
 * `Note::snippet()` — the first line of a note's prose, for the list beside it
 * and for search results. Neither ever runs the body through `TaskMarkdown`,
 * so a stored `<@18>` has no chip to become; {@see TaskMentions::plain()} is
 * what a reader sees instead. No database: a `Note` is built in memory and
 * `snippet()` never queries one.
 */
final class NoteSnippetTest extends UnitTestCase
{
    public function testAStoredMentionResolvesToAName(): void
    {
        $this->bindDirectory([18 => 'Nika Anglani']);

        $note = new Note(['body' => 'Ask <@18> about the till.']);

        $this->assertSame('Ask @Nika Anglani about the till.', $note->snippet());
    }

    public function testAnUnresolvedMentionRendersTheUnknownLabel(): void
    {
        $this->bindDirectory([]);

        $note = new Note(['body' => 'Ask <@404> about the till.']);

        $this->assertSame('Ask @' . __('app.mention_unknown') . ' about the till.', $note->snippet());
    }

    /**
     * The marks that were already here keep working beside the swap.
     */
    public function testMarkdownIsStillFlattenedAroundTheMention(): void
    {
        $this->bindDirectory([18 => 'Nika Anglani']);

        $note = new Note(['body' => 'Ask **<@18>** about [the till](/x).']);

        $this->assertSame('Ask @Nika Anglani about the till.', $note->snippet());
    }

    /**
     * @param array<int, string> $names id => name
     * @return void
     */
    private function bindDirectory(array $names): void
    {
        $this->app->instance(HostDirectory::class, new class($names) implements HostDirectory {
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
