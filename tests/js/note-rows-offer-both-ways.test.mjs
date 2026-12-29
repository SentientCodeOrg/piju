/**
 * Every note row's menu names both ways in, whatever its press does.
 *
 * ⚠️ THIS WAS THE 46TH CASE IN `tests/js/tasks-note-postit.test.mjs`, AND IT
 * NEVER TESTED THAT MODULE. It reads five note ROWS as source text — the
 * search page, the quick-search overlay, Home's card, the notes tab and the
 * server that hands the notes tab its rows — and checks one attribute contract
 * across them. It lived beside the post-it because the post-it is what one of
 * those attributes opens; it kept none of that file's harness and used none
 * of its loaders. So when the post-it's own suite moved to vitest
 * (`resources/js/web/__tests__/notePostIt.test.ts`) this came here instead of
 * going with it: it is `readFileSync` over five files, which is what `npm
 * test` is for, and folding it into a jsdom suite about one module would have
 * put a cross-file contract somewhere nobody looking for it would think to
 * look.
 *
 * Carried over unchanged, assertion for assertion.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// ⚠️ THE PRESS DIFFERS BY SCREEN AND THE MENU DOES NOT. A search result is
// something you went looking for, so pressing it takes you there; a card on the
// front page is a digest, so pressing it lays the note over the digest. Both
// menus name both ways in — drawing only the one the press does NOT do made the
// panel's contents depend on a rule nobody can see, and the same row then
// offered different things on two screens.
test("every note row's menu names both ways in, whatever its press does", () => {
  // ⚠️ THE SEARCH PAGE IS REACT SINCE PAGE 6, AND THE INVARIANT IS NOT.
  // `resources/views/app/search.blade.php` was deleted at the flip; its note
  // row is now a Tier A component drawing the same attributes through
  // `@piju/ui`'s `dataSet`, which spells them in camelCase because that is what
  // react-native-web hands to `data-*`. The row it produces in a browser is
  // byte-for-byte the contract this test has always enforced — `data-note-row`,
  // `data-note-open`, `data-note-offers` — so the invariant holds and only the
  // SPELLING to grep for changed. This file is the guard that noticed: it broke
  // with ENOENT the moment the view went, which is exactly its job.
  //
  // ⚠️ AND HOME'S CARD WENT THE SAME WAY. `home-note-row.blade.php` was
  // deleted with the rest of the vanilla front page; its row is now
  // `packages/ui/components/app/home/HomeNoteRow.tsx`, drawing `noteOpen` and
  // `noteOffers` through the same `dataSet` convention.
  const rows = {
    "the search page": readFileSync("packages/ui/components/app/NoteRow.tsx", "utf8"),
    // ⚠️ AND THE QUICK-SEARCH BOX WENT THE SAME WAY IN ROUND 4b-i.
    // `app.partials.search-modal` and its driver `web/searchModal.ts` were
    // deleted together; the overlay is Tier A now and its result row draws
    // `noteRow`, `noteOpen` and `noteOffers` through the same `dataSet`
    // convention as the four above. This file broke with ENOENT the moment
    // that driver went, which is exactly its job.
    "the search overlay": readFileSync("packages/ui/components/app/search/SearchOverlay.tsx", "utf8"),
    "Home's card": readFileSync("packages/ui/components/app/home/HomeNoteRow.tsx", "utf8"),
    // ⚠️ AND THE NOTES TAB IS REACT SINCE PAGE 7, FOR THE SAME REASON. Its own
    // `note-row.blade.php` went at that flip; the row is `NoteListRow.tsx`,
    // drawing the same three attributes through the same `dataSet`, in the same
    // camelCase spelling the search row above already answers to.
    "the notes tab": readFileSync("packages/ui/components/app/NoteListRow.tsx", "utf8"),
  };

  // ⚠️ THE ATTRIBUTE AS IT IS WRITTEN, not the word: these files DISCUSS the
  // attributes in the comments that explain them, and a bare word match reads
  // that prose as markup. The React row writes `noteOpen:` where a Blade one
  // writes `data-note-open="`, and both mean the same attribute on the node.
  for (const [what, source] of Object.entries(rows)) {
    assert.match(
      source,
      /data-note-open="|'data-note-open'|noteOpen:/,
      what + " names the page",
    );
  }

  // The notes tab declares no `data-note-offers` at all, which is how a row
  // says "all of them" — see offers() in web/noteMenu.ts.
  for (const what of ["the search overlay", "Home's card"]) {
    assert.match(rows[what], /'?pin postit'?/, what + " offers the post-it");
  }

  // ⚠️ AND THE REACT ROW OFFERS IT FROM THE SERVER, not from its own markup.
  // A Blade row writes the words `pin postit` into the template; the React row
  // is handed `row.offers` as a prop that `SearchScreen` built, and passes it
  // through. What this test can still hold it to is that the row DECLARES the
  // attribute at all, conditionally, exactly as the spanning notes tab does.
  assert.match(
    rows["the search page"],
    /noteOffers: row\.offers/,
    "the search page offers what the server said, post-it included",
  );

  // ⚠️ EXCEPT WHERE THE LIST SPANS BOARDS, which My tasks' notes tab now does:
  // a reader in four workspaces has four personal boards and the tab reads all
  // of them. `TASKS_NOTE_LABELS` and `TASKS_NOTE_FOLDERS` are still ONE board's
  // vocabulary — the board a write lands on — so a row from any OTHER board
  // stands those two sections down, exactly as Home's card does and for exactly
  // the same reason. The declaration is CONDITIONAL, which is the part that
  // matters: on the ordinary one-board notes tab it is absent and the row still
  // says "all of them".
  assert.match(
    rows["the notes tab"],
    /row\.offers !== null \? \{ noteOffers: row\.offers \}/,
    "the notes tab declares data-note-offers only where the server named one",
  );

  // ⚠️ AND THE RULE ITSELF MOVED TO THE SERVER, WHICH IS WHERE THE SECOND HALF
  // OF THIS ASSERTION NOW READS IT. The Blade row worked the span out in the
  // template (`$note->space_id !== $writeSpaceId`); the React row is handed the
  // finished `offers` string as a prop, so the only place the CONDITION still
  // exists to be read is `NotesScreen`. Both halves are still checked — the row
  // declares the attribute only when told to, and the server tells it only for
  // a row from another board — which is the whole of what this test held.
  assert.match(
    readFileSync("app/Services/NotesScreen.php", "utf8"),
    /\$onWriteBoard = \(int\) \$note->space_id === \$writeSpaceId;[\s\S]{0,1000}?\$onWriteBoard\s*\n?\s*\? null/,
    "and a row on the board a write lands on declares nothing at all",
  );

  // And the press is the one thing that does differ. `postitNote:` is the
  // React row's `dataSet` spelling of Blade's `data-postit-note="`.
  assert.match(rows["Home's card"], /postitNote:/, "Home opens a post-it");

  // ⚠️ SWEPT FOR BOTH SPELLINGS. `data-postit-note=|'data-postit-note'` alone
  // is blind on a TSX row: `NoteRow.tsx` is `@piju/ui`'s `dataSet` convention,
  // the same one `postitNote:` on Home's card three lines up already answers
  // to, and a kebab-only grep never sees that key — it would pass vacuously
  // the day one of these rows picked the post-it up in React's own spelling
  // instead of Blade's. Both files in this loop are TSX now, so the kebab half
  // of the pattern guards nothing either of them could write — kept anyway,
  // because what the loop asserts is an ABSENCE and an absence should be
  // looked for in every spelling there is.
  for (const what of ["the search page", "the search overlay"]) {
    assert.doesNotMatch(
      rows[what],
      /data-postit-note=|'data-postit-note'|postitNote:/,
      what + " follows its link",
    );
  }
});
