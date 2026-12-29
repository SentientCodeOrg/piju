<?php

namespace Tests\Unit\Tasks;

use PHPUnit\Framework\TestCase;

/**
 * The browser reads the key `/tasks/{space}/assignable` actually sends.
 *
 * ⚠️ THIS IS THE SEAM THAT BROKE, AND IT BROKE IN SILENCE. The move renamed
 * `admins` to `users` through the PHP — the table, the columns and the payload
 * key with them — and did not sweep `resources/js`. Four browser files went on
 * reading `parsed.admins` off a body whose only person list was `users`, so
 * every one of them got `undefined`, fell to `|| []`, and drew the answer a
 * space you cannot see would give: the assignee picker offering "Unassigned"
 * and nothing else on a board whose owner was standing in it, the drawer's
 * people popover suggesting nobody, the comment box's `@` picker empty, and
 * quick-add's `@who` resolving to nothing.
 *
 * ⚠️ NOTHING ELSE COULD HAVE CAUGHT IT. Both halves were tested and both halves
 * passed: `TaskFollowersTest` asserts the endpoint answers `users`, and the
 * `tests/js` suite exercises the pickers against hand-written vocabularies that
 * never came off the wire. The bug lived exactly in the gap between them — one
 * side's word for the same thing — which is why this test reads BOTH SOURCES
 * rather than asserting a literal: renaming the key on the server is allowed,
 * renaming it on one side alone is not.
 *
 * Boots nothing: the question is what two files say, so it is asked of the
 * text.
 */
final class AssignablePayloadKeyTest extends TestCase
{
    /**
     * Each browser file that reads the endpoint, and the name it parses the
     * body under.
     */
    private const READERS = [
        // ⚠️ `resources/js/app/task-drawer.js`, RE-POINTED, NOT DROPPED — the
        // same reasoning as `quickAddStore.ts` below, not `assignee-pick.js`'s.
        // The drawer's own `parsed.users` read (fed by `var parsed =
        // answer.body || {}`) sat past the file's own dead-code guard, but the
        // REQUEST it made — `GET /spaces/{space}/assignable` — did not die
        // with it: `resources/js/web/app/task/TaskSurface.tsx` is the task
        // panel's documented React successor, fetches the identical endpoint
        // at several call sites, and parses the people list under the same
        // key, just one variable name over (`result.body.users`, never
        // `result.body.admins` — checked). The invariant this test protects
        // is the controller's key, not any one reader's address or its local
        // variable's name.
        'resources/js/web/app/task/TaskSurface.tsx' => 'body',
        // ⚠️ `resources/js/app/assignee-pick.js` WAS HERE, AND IS GONE — not
        // renamed. Round 2 batch B deleted the fetch that read `parsed.users`
        // (the picker half's own `/assignable` request, gated on
        // `[data-assign]` markup nothing in the product renders any more; see
        // `resources/js/web/assignPick.ts`'s own docblock) rather than
        // porting it. `resources/js/web/assignable.ts` is the live successor
        // of that same request, reads the key under its own name
        // (`payload.users`, exactly once — verified against `payload.admins`,
        // zero times), and is added below on its own merits.
        'resources/js/web/assignable.ts' => 'payload',
        // ⚠️ `web/richEditor.ts`, WHERE `notes.js`'s READER NOW LIVES. The notes
        // screen became React at page 7's flip and `resources/js/app/notes.js`
        // was deleted with the Blade view; the `@` picker's people call moved
        // into the loader that mounts the vanilla editor into the React pane,
        // and it moved with the same word — `payload.users`. The invariant is
        // unchanged; only the file that has to honour it is.
        'resources/js/web/richEditor.ts' => 'payload',
        // ⚠️ `/quick-add`, NOT `/assignable`, and it is in this list because
        // SpaceController::quickAdd() answers the people under the SAME key by
        // design — one board, three vocabularies, one request. A rename that
        // moved one and not the other would be the same failure again.
        // ⚠️ AND IT IS `packages/ui/components/app/quickAdd/quickAddState.ts`
        // NOW. It was `web/chrome/quickAddStore.ts` from round 4b-ii until the
        // Tier A split moved the vocabulary fetch's own reading of the answer
        // (not the fetch itself — that stayed behind `QuickAddPort` in
        // `quickAddStore.ts`) into the portable state machine; before that it
        // was `web/quickAdd/box.ts` from phase 8, and
        // `resources/js/app/quick-add.js` before that. Through all four the
        // read is the same line under the same variable name — `admins:
        // answer.users || []` — and only the file has moved. That is why this
        // entry keeps re-pointing rather than being dropped: the invariant is
        // the controller's key, not any one reader's address.
        'packages/ui/components/app/quickAdd/quickAddState.ts' => 'answer',
    ];

    public function test_the_browser_names_the_key_the_controller_sends(): void
    {
        $key = $this->keyTheControllerSends();

        foreach (self::READERS as $path => $variable) {
            $source = $this->read($path);

            $this->assertStringContainsString(
                $variable . '.' . $key,
                $source,
                $path . ' does not read `' . $variable . '.' . $key . '`, which is'
                    . ' the key SpaceController answers the people under. A reader'
                    . ' naming anything else gets undefined and draws an empty'
                    . ' picker — no error, no failed request.'
            );
        }
    }

    /**
     * ⚠️ AND THE OLD NAME IS GONE FROM THE WIRE-READING SIDE. Keeping the
     * positive assertion alone would pass a file that read both keys, which is
     * how a half-finished rename survives the test written to catch it. The
     * vocabulary object the quick-add box builds keeps `admins` as ITS own key —
     * that is not a read of a response, so only `<variable>.admins` is checked.
     */
    public function test_no_reader_still_takes_the_old_key_off_the_body(): void
    {
        foreach (self::READERS as $path => $variable) {
            $this->assertStringNotContainsString(
                $variable . '.admins',
                $this->read($path),
                $path . ' still reads `' . $variable . '.admins`, the key the'
                    . ' endpoint stopped sending when the module moved.'
            );
        }
    }

    /**
     * What SpaceController hands the people list over as.
     *
     * Read out of the source rather than named here, so a deliberate rename on
     * the server moves this test to the new word and fails the browser files
     * that did not follow.
     */
    private function keyTheControllerSends(): string
    {
        $source = $this->read('app/Http/Controllers/SpaceController.php');

        // ⚠️ THE TWO METHOD BODIES, NOT THE WHOLE FILE. `show()` hands the
        // BLADE the same list under `assignable` — a view variable, read by
        // PHP, and no business of this test. Scanning the file for the shape
        // instead of the methods picks it up and reports a disagreement
        // between two things that were never talking to each other.
        $keys = array_unique(array_merge(
            $this->keysIn($this->bodyOf($source, 'assignable'), '\$admins'),
            $this->keysIn($this->bodyOf($source, 'quickAdd'), '\$this->assignableAdmins\(')
        ));

        $this->assertNotEmpty(
            $keys,
            'SpaceController no longer answers the assignable people under a'
                . ' literal key in assignable() and quickAdd(); this test cannot'
                . ' tell the browser what to read.'
        );

        $this->assertCount(
            1,
            $keys,
            'assignable() and quickAdd() send the people under different keys ('
                . implode(', ', $keys) . '). They are one answer to one question'
                . ' and the browser reads them with one word.'
        );

        return reset($keys);
    }

    /**
     * The source of one method, from its signature to the line that closes it.
     *
     * @return string
     */
    private function bodyOf(string $source, string $method): string
    {
        $at = strpos($source, 'public function ' . $method . '(');

        $this->assertNotFalse(
            $at,
            'SpaceController::' . $method . '() is gone; this test is about it.'
        );

        $end = strpos($source, "\n    }\n", $at);

        return substr($source, $at, $end === false ? null : $end - $at);
    }

    /**
     * Every literal key a body hands the given expression over as.
     *
     * @return array<int, string>
     */
    private function keysIn(string $body, string $expression): array
    {
        preg_match_all("/'([a-z_]+)'\s*=>\s*" . $expression . '/', $body, $matches);

        return $matches[1];
    }

    private function read(string $path): string
    {
        $full = dirname(__DIR__, 3) . '/' . $path;

        $this->assertFileExists($full);

        return (string) file_get_contents($full);
    }
}
