<?php

namespace App\Services\Mine;

use App\Models\Task;

/**
 * The board's columns, as ids — not as rows.
 *
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §2 measured
 * `'byArea' => $this->bySection($own)` (MyTasksController:825) re-shipping
 * the exact rows `'tasks' => $listOwn` (MyTasksController:814) already
 * carries — 560,898 vs 560,896 bytes at 500 cards, "two bytes apart". §2.1
 * point 2's fix: `byArea` becomes section id → an ORDERED LIST OF TASK IDS,
 * resolved against the `tasks` wire rows on the client, never rows of its
 * own.
 *
 * ⚠️ THE `:668` CASE — read this before changing how `MineWire` calls
 * {@see self::fromSections()}, not just this class. `bySection()` is always
 * built from `$own` (MyTasksController:825 passes `$own`, never `$listOwn`),
 * while `'tasks' => $listOwn` (MyTasksController:814) is a STRICT SUBSET of
 * `$own` exactly when nesting is on — `$listOwn = $own->reject($nested)`
 * (MyTasksController:668) — which happens if, and only if, `$view ===
 * 'list'`. So in the ORIGINAL Blade payload, `byArea`'s ids can legitimately
 * name rows `tasks` does not carry.
 *
 * THE DECISION THIS STAGE MAKES ABOUT THAT CASE: it cannot arise in the new
 * payload, by construction, because `byArea` is BOARD-ONLY (confirmed by
 * reading resources/views/app/partials/board.blade.php — the only partial
 * that reads `$byArea`, at all; resources/views/app/partials/list.blade.php
 * groups its own headings by calling `TaskGrouping::bySection()` itself, on
 * its OWN `$listSource`, and never touches the controller's `byArea` key at
 * all) and the `:668` reduction is LIST-ONLY (gated on `$view === 'list'` in
 * MyTasksController, never reached while building the board's own response).
 * `MineWire::boardProps()` therefore builds `byArea`'s ids and `tasks`' rows
 * from the SAME unreduced collection in the SAME call — the one the
 * controller already resolves for a `board` request — so every id this
 * produces HAS EITHER a matching row in that view's own `tasks`, or is
 * accounted for by `total` below. The two are never assembled from two
 * different requests.
 *
 * That guarantee holds for a single response. It is NOT a guarantee about
 * what a client does with two responses over time — a container that kept
 * `tasks` from a stale `list` fetch (reduced) and merged in a fresh `byArea`
 * from a `board` fetch (unreduced) would reproduce exactly the dangling-id
 * case this class exists to name. That is a caching rule for whichever stage
 * builds the container (§2.1 point 3's own warning about `router.reload`
 * applies to the same class of bug), not something this class can enforce.
 *
 * ⚠️ REVISED AGAIN, dev-docs/2026-09-09-pijuapp-my-tasks.md §2.4 — SECTION
 * WAS NEVER THE ONLY GROUPING. `board.blade.php:148` reads `byArea` when
 * `$grouping->isSection()`; its `:202` branch derives the lanes itself, from
 * the flat `tasks` merged with `assignedGroup['tasks']` and re-sorted, for
 * label, assignee, creator, priority, deadline, workspace, the three stamp
 * groupings and `field.<id>`. Those lanes reached the wire with no `total`
 * beside them at all — so a React board grouped by assignee would print each
 * lane's count off ONE PAGE, which is precisely the "a section's own count
 * lies" failure the paragraph below records this class being written to
 * refuse. {@see self::fromBuckets()} answers for those six the way
 * {@see self::fromSections()} answers for sections, in one shape a board can
 * draw without knowing which it got.
 *
 * ⚠️ WHAT `total` COUNTS, STATED ONCE AND CORRECTED: the lane's TRUE SIZE, or
 * `null` where this response cannot know it. Never "that page's share", which
 * is what an earlier revision of this paragraph said and what the code did —
 * and it was wrong in the one way `total` exists to prevent. `byArea` is one
 * of {@see \App\Services\MineWire::APPENDED_KEYS}, merged lane by lane by
 * appending `ids` and REPLACING `total`, so page 1's `{ids: 10, total: 10}`
 * and page 2's `{ids: 5, total: 5}` became `{ids: 15, total: 5}`: a heading
 * printing 5 over 15 visible rows. That is exactly the "a section's own count
 * lies" failure the paragraphs below record this class being written to
 * refuse, arrived at from the other direction.
 *
 * So: null on a paged response, an integer where the whole matching set was in
 * hand — `calendar`/`timeline`, a caller handing `MineWire::forView()` no
 * window, and a candidate set for one of the two PHP-sorted orders that came
 * back under the display cap. The test is
 * {@see \App\Services\MineWire::wholeSetInHand()}, and it is the SAME test
 * the page-level `total` and each arm's summary `total` are decided by, so the
 * three cannot mean different things. A heading that wants "12 of 45" on a
 * page needs a `GROUP BY` over the whole matching set, and nothing here issues
 * one: on a page the honest sentence is "12, and there is more" — `ids`, plus
 * `MineWire`'s own `hasMore`/`cursor`.
 *
 * ⚠️ REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up round —
 * THIS CLASS AND {@see \App\Services\MineWire}'s OWN `sectionsLimitedTo()`
 * USED TO DISAGREE. This docblock said `fromSections()` "does not drop an id
 * it cannot vouch for... silently filtering one out would make a section's
 * own count lie" — true of what THIS class did, and false of what the
 * RESPONSE shipped, because `MineWire::sectionsLimitedTo()` filtered every
 * section's tasks down to {@see \App\Services\MineWire::PAGE_SIZE}'s own kept
 * set ONE CALL EARLIER, so the ids this class ever saw were already the
 * truncated set — the exact silent narrowing the docblock claimed not to do,
 * moved one method up rather than avoided. A section header reading
 * `count($byArea[$key])` after a ceiling truncation would report only the
 * SURVIVING tasks as if that were the section's whole size — precisely the
 * "section's own count lies" failure this class was written to refuse.
 *
 * THE RULE NOW: the count tells the truth, not the docblock. `fromSections()`
 * takes the section map as the response was built from it, plus the kept id
 * set the response carries, and states BOTH facts a section header needs —
 * `ids`, the kept subset actually resolvable against `tasks` (unchanged order,
 * never more than the ceiling allows), and `total`, the section's real size
 * where this response knows it and `null` where it does not — the same
 * `count`/`total` pair {@see \App\Services\MineWire::commonProps()}'s own
 * `ownSummary`/`assignedSummary` use for the identical reason at the page
 * level, decided by the identical test. `MineWire::sectionsLimitedTo()` is
 * gone: narrowing and counting are now one pass, here, so the two classes
 * cannot drift apart again.
 *
 * ⚠️ AND THE MAP IT IS HANDED IS THE RESPONSE'S OWN, NOT A LARGER ONE.
 * `MyTasksController` builds `byArea` as `TaskGrouping::bySection($own)` from
 * the rows the request FETCHED, so on a paged request every section here holds
 * that page's rows and nothing else — which is precisely why `total` cannot be
 * `count($tasks)` on a page: it would be counting the page a second time under
 * a name that promises the section. A test that hands this method an UNCAPPED
 * map a real container cannot produce will not see that, and one did.
 *
 * @package App\Services\Mine
 */
final class MineArea
{
    /**
     * @param array<int, array<int, Task>> $bySection {@see
     *        \App\Services\TaskGrouping::bySection()}'s own return shape —
     *        section id, 0 for unsectioned, => the tasks the RESPONSE was
     *        built from, in that section, unreduced by any ceiling this class
     *        or {@see \App\Services\MineWire} applies. Narrowing to what
     *        survived the ceiling happens IN HERE, not before this method is
     *        called. ⚠️ It is NOT the whole matching set on a paged request:
     *        the controller builds it from the rows that request FETCHED, so
     *        `$whole` is what says whether counting it means anything.
     * @param array<int, true> $keptIds The ids `tasks` carries on this
     *        response, so an id in a section's `ids` below always has a
     *        matching row there.
     * @param bool $whole Whether the response was built from the WHOLE
     *        matching set — {@see \App\Services\MineWire::wholeSetInHand()}.
     *        False makes every `total` null, because on a page `$bySection`
     *        holds that page's rows and counting them would be the page's own
     *        size wearing the section's name.
     * @return array<string, array{ids: array<int, int>, total: int|null}>
     *         Section key => the ordered ids that survived the ceiling (`ids`,
     *         resolved against `tasks` on the client) paired with the
     *         section's TRUE size (`total`) where this response knows it, so a
     *         header can say "12 of 45" under truncation instead of silently
     *         printing 12 as though it were the whole answer — and `null`
     *         where it does not, rather than a number that is not that. The
     *         key is a STRING, '' for unsectioned and the section id otherwise
     *         — the same two spellings
     *         resources/views/app/partials/board.blade.php's own `hideKey`
     *         already uses, so a client that already keys hidden-lane state
     *         this way (`App\Services\HiddenLanes`) needs no second
     *         convention.
     */
    public static function fromSections(array $bySection, array $keptIds, bool $whole): array
    {
        $out = [];

        foreach ($bySection as $sectionId => $tasks) {
            $key = $sectionId === 0 ? '' : (string) $sectionId;
            $tasks = array_values($tasks);

            $ids = [];
            foreach ($tasks as $task) {
                $id = (int) $task->id;

                if (isset($keptIds[$id])) {
                    $ids[] = $id;
                }
            }

            $out[$key] = ['ids' => $ids, 'total' => $whole ? count($tasks) : null];
        }

        return $out;
    }

    /**
     * The same two facts for a DERIVED lane — {@see \App\Services\TaskGrouping::group()}'s
     * own buckets, as `board.blade.php:202-250` draws them.
     *
     * ⚠️ NOTHING IS NARROWED HERE, AND NOTHING NEEDS TO BE. `group()` is
     * handed the response's own rows (both arms, re-sorted after the merge —
     * see {@see \App\Services\MineWire}'s `boardLanes()`), so every id it
     * buckets is already an id `tasks` carries and `ids` is complete by
     * construction.
     *
     * ⚠️ WHICH IS ALSO WHY `total` HERE IS `count($ids)` OR NOTHING. On a page
     * the bucket holds that page's rows, so counting them would state the
     * page's own size under a name promising the lane's — the merge defect the
     * class docblock records. `null` on a page, `count($ids)` where the whole
     * matching set was in hand, and never a third answer.
     *
     * ⚠️ AND A DERIVED LANE CARRIES ITS OWN HEADING, WHERE A SECTION DOES
     * NOT. A section's key resolves against the `sections` prop; a bucket's
     * does not resolve against anything, so the three fields
     * `board.blade.php` reads off it travel with it:
     *
     *   - `key`     — the bucket's own answer, which is what the column's
     *                 COLOUR is looked up by when the grouping is a field
     *                 (`:246`, `$groupColors[$bucket['key']]`).
     *   - `name`    — a heading read off the data (a person, a label, a
     *                 workspace), or null.
     *   - `nameKey` — a `lang/` key for the view to translate (`:235`,
     *                 `__($bucket['nameKey'])`), or null. Exactly one of the
     *                 two is set on every bucket, which is also the
     *                 discriminator that keeps the unanswered bucket — whose
     *                 `key` is the literal word `none`, a word a board is
     *                 free to offer as a real CHOICE — from being painted in
     *                 that choice's colour (`:243-248`).
     *
     * The KEY of the returned map is the bucket's `hideKey` —
     * `nameKey ?? key`, `board.blade.php:230` — because that is what putting
     * a column away is remembered by ({@see \App\Services\HiddenLanes}),
     * the same role a section id plays in {@see self::fromSections()}.
     *
     * @param array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}> $buckets
     * @param bool $whole Whether the response was built from the WHOLE
     *        matching set — {@see \App\Services\MineWire::wholeSetInHand()}.
     * @return array<string, array{ids: array<int, int>, total: int|null, key: string, name: string|null, nameKey: string|null}>
     */
    public static function fromBuckets(array $buckets, bool $whole): array
    {
        $out = [];

        foreach ($buckets as $bucket) {
            $ids = [];

            foreach (($bucket['tasks'] ?? []) as $task) {
                $ids[] = (int) $task->id;
            }

            $key = (string) ($bucket['key'] ?? '');
            $nameKey = $bucket['nameKey'] ?? null;

            $out[(string) ($nameKey ?? $key)] = [
                'ids' => $ids,
                'total' => $whole ? count($ids) : null,
                'key' => $key,
                'name' => $bucket['name'] ?? null,
                'nameKey' => $nameKey,
            ];
        }

        return $out;
    }
}
