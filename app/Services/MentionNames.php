<?php

namespace App\Services;

use App\Contracts\HostDirectory;

/**
 * Which of the ids a body names this reader may be told the name of.
 *
 * ⚠️ ONE FILTER, TWO RENDERERS — AND THEY DRIFTED APART ONCE ALREADY. A stored
 * mention is `<@id>` and something has to turn that id into a name: for
 * markup that is {@see Markdown\MentionExtension}, and for the surfaces that
 * show words and no markup at all — a note's snippet, the Home digest card, a
 * CSV column, an ICS description — it is {@see TaskMentions::plain()}. The
 * access filter was written into the first and not the second, so under the
 * identical context `TaskMarkdown::render('Who is <@1>?')` answered
 * "@someone" while `TaskMentions::plain()` on the same body answered
 * "@Dev Admin". This class exists so there is one answer to ask rather than
 * two to keep in step.
 *
 * ⚠️ WHY THE FILTER IS NEEDED AT ALL. {@see HostDirectory::users()} answers
 * for ANY id on the host — `users` is the framework's table and carries no
 * `tenant_id`, so it cannot do otherwise — while the token is plain text
 * anybody may type or POST. Without this, `<@1>`, `<@2>`, `<@3>` … walked
 * through any body and read back reveals the real name behind every account
 * in the installation. Measured before the first half of this fix: a comment
 * reading `<@3>` rendered "@Rival Stranger", an account in another company
 * sharing no workspace with the reader, while the NOTIFIER had correctly
 * refused the same mention.
 *
 * ⚠️ `appViewerIds()` IS THE BAR, AND IT IS DELIBERATELY WIDER THAN THE
 * NOTIFIER'S. It answers for the workspace the connection is ACTING IN
 * ({@see TaskAccessService::adminIdsWithGrant()} keys its cache on
 * `TenantContext::active()`), so it can only name somebody this reader
 * already shares a workspace with, while staying a superset of the people
 * {@see TaskMentions::inTask()} would notify — a legitimate mention is never
 * drawn as a stranger. With no workspace in context — a queue worker, a
 * console render — it answers nobody, and every mention falls back to the
 * unknown label rather than a name nobody asked for.
 *
 * ⚠️ `scoped`, AND THE CACHE IS THE POINT. `Directory::users()` memoises
 * nothing, and the plain-text callers run inside LIST loops —
 * `NotesScreen`/`SearchScreen` call `Note::snippet()` once per row, the CSV
 * export once per task, the calendar feed once per event. Resolving per body
 * made that one `select … from users` per row; holding the answers for the
 * request makes it one per DISTINCT PERSON instead, which in a workspace is a
 * small fixed number however many rows are drawn. Scoped rather than
 * singleton for {@see TaskAccessService}'s own reason: a queue worker must
 * not carry one reader's roster into the next job.
 *
 * @package App\Services
 */
class MentionNames
{
    /**
     * Ids already answered this request — name, or null for "may not be
     * named", which is cached just as hard as a hit so a body full of
     * strangers costs one lookup rather than one per stranger.
     *
     * @var array<int, string|null>
     */
    private array $known = [];

    /**
     * The names this reader may be told, for the ids they asked about.
     *
     * @param array<int, int> $ids
     * @return array<int, string> Id => name. Ids this reader may not be told
     *         about, and ids nobody answers to, are simply absent.
     */
    public function forIds(array $ids): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));

        if ($ids === []) {
            return [];
        }

        $fresh = array_values(array_filter(
            $ids,
            fn (int $id): bool => !array_key_exists($id, $this->known)
        ));

        if ($fresh !== []) {
            $this->learn($fresh);
        }

        $names = [];

        foreach ($ids as $id) {
            $name = $this->known[$id] ?? null;

            if ($name !== null) {
                $names[$id] = $name;
            }
        }

        return $names;
    }

    /**
     * Resolve ids not seen yet, filtered to the ones this reader may be told
     * about, in one round trip.
     *
     * @param array<int, int> $ids
     * @return void
     */
    private function learn(array $ids): void
    {
        // Everything asked for is now answered, even if the answer is "no" —
        // see the property's own note.
        foreach ($ids as $id) {
            $this->known[$id] = null;
        }

        $visible = array_flip(app(TaskAccessService::class)->appViewerIds());

        $mayName = array_values(array_filter(
            $ids,
            static fn (int $id): bool => isset($visible[$id])
        ));

        if ($mayName === []) {
            return;
        }

        // ⚠️ THE FILTER RUNS BEFORE THE LOOKUP, so a stranger's id is never
        // even sent to the directory — drawing the unknown label after
        // fetching the name would still have put it in this process's memory
        // and in the query log.
        foreach (app(HostDirectory::class)->users($mayName) as $id => $person) {
            $this->known[(int) $id] = (string) $person['name'];
        }
    }
}
