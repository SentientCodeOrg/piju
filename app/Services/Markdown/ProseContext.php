<?php

namespace App\Services\Markdown;

use App\Services\MentionNames;
use App\Services\NoteLinkIndex;
use App\Services\NoteWikiLinks;
use App\Services\TaskMentions;

/**
 * What the browser needs, beside a Markdown body, to draw it the way
 * `TaskMarkdown::render()` would: the facts the render used to apply itself.
 * Shape: `ProseWire` in `packages/core/prose/html.ts`.
 *
 * ⚠️ SECURITY RULE: `people` IS NEVER A DIRECTORY. Names come only through
 * {@see MentionNames::forIds()} — which filters to the people this reader
 * shares a workspace with BEFORE the lookup — and only for ids the bodies
 * name. A tenant-wide id => name map would re-open the hole that class's
 * docblock measured (`<@3>` rendered "@Rival Stranger"). Likewise `wiki` comes
 * only from the reader's own {@see NoteWikiLinks} (built with their id), never
 * `forIndex()`.
 *
 * ⚠️ BOTH MAPS ARE CAST `(object)`: PHP writes an empty map as `[]` and keys
 * "0","1",… as a list, and the client reads them as records.
 */
final class ProseContext
{
    /**
     * @param string[] $bodies Every body this reply carries; `people` covers all of them.
     * @param NoteWikiLinks|null $wiki The reader's resolver, or null for "none" (`wiki` is then null).
     * @param string[]|null $wikiBodies The bodies that resolve `[[…]]` — a task's description
     *        only, since its comments never do. Absent: all of `$bodies`.
     * @return array{people: object, wiki: object|null, unknown: string}
     */
    public static function for(array $bodies, ?NoteWikiLinks $wiki, ?array $wikiBodies = null): array
    {
        $ids = [];

        foreach ($bodies as $body) {
            if (preg_match_all(TaskMentions::PATTERN, (string) $body, $found)) {
                array_push($ids, ...array_map('intval', $found[1]));
            }
        }

        $notes = null;

        if ($wiki !== null) {
            $notes = [];

            foreach ($wikiBodies ?? $bodies as $body) {
                foreach (NoteLinkIndex::titlesIn((string) $body) as $title) {
                    $id = $wiki->idFor($title);

                    if ($id !== null) {
                        $notes[NoteWikiLinks::fold($title)] = $id;
                    }
                }
            }
        }

        return [
            'people' => (object) app(MentionNames::class)->forIds($ids),
            'wiki' => $notes === null ? null : (object) $notes,
            'unknown' => __('app.mention_unknown'),
        ];
    }
}
