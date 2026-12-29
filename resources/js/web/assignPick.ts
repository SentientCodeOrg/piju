/**
 * The assignee disc — `window.TasksAssignPick.discFor`.
 *
 * The TypeScript port of `resources/js/app/assignee-pick.js` (round 2, batch
 * B), and a PARTIAL one: that file was 593 lines and ~480 of them are dead.
 *
 * ⚠️ THE PICKER HALF IS DEAD. `peopleOf`, `chosenOf`, `nobody`, `paint`,
 * `fill`, `people`, `enhance`, `enhanceAll`, the `document` click listener on
 * `[data-assign-pick]`, the `tasks:view-redrawn` listener and the load-time
 * `enhanceAll(document)` were all gated on `[data-assign]` — the BARE
 * attribute, never `data-assignee`, which is a different and very much live
 * one. Nothing in the product renders `[data-assign]` any more:
 *
 *   - Blade: no `.blade.php` under `resources/views` contains it (checked
 *     both spellings — the literal attribute and the camelCase `dataSet={{
 *     assign: … }}` shape `MineListRow.tsx` and its siblings use to stamp
 *     `data-*` from React; every such prop in this tree names something else,
 *     e.g. `dataSet={{ fact: 'assignee' }}` → `data-fact="assignee"`).
 *   - `task-drawer.js` called `TasksAssignPick.enhanceAll`/`discFor` at six
 *     call sites, but the whole file returned at its own
 *     `var drawer = document.getElementById('tasks-drawer'); if (!drawer)
 *     return;` (`:866-869`) — and no page rendered `#tasks-drawer` (confirmed:
 *     the only two hits left in the tree are a Blade excerpt quoted INSIDE a
 *     comment at `TaskDetailView.tsx:4000`/`:4001`, and a hand-built fixture
 *     in `boardDeletionMenu.test.ts` that manufactures the id itself). So
 *     every one of those six call sites was unreachable in the running
 *     product, same as the rest of that file — and round 5 (2026-09-18)
 *     deleted the file outright, so they are now past nothing at all rather
 *     than past a guard.
 *   - `assignee-pick.js` itself is the third and only remaining occurrence.
 *
 *   The fetch half of the picker (`people()`, `/spaces/{id}/assignable`) is
 *   independently superseded, not merely dead: `web/assignable.ts`'s own
 *   docblock says outright "THIS IS `assignee-pick.js:290-340`, PORTED" —
 *   the live path already moved before this file was ever reached.
 *
 * So only three things are ported: the `UNKNOWN` constant, the `disc()`
 * builder, and `discFor()`, which is `disc()`'s only caller left standing.
 * `discFor`'s live reader was `web/searchModal.ts:963-964` until round 4b-i
 * deleted that file; the React overlay that replaced it draws its discs with
 * Tier A's own `Avatar` (`resources/js/ui/app/search/SearchOverlay.tsx`), so
 * what was left reading `discFor` was `task-drawer.js` — inert, per the sweep
 * above, and now deleted outright too (round 5, 2026-09-18): `discFor` has no
 * reader anywhere in the tree any more. This file is kept, published and
 * tested against that day regardless — see `web/drawer.ts`'s own note beside
 * `./assignPick` for why the module stays in `loadDrawer()`'s list.
 *
 * ⚠️ READ, NOT REWRITTEN — BUT ONLY WHAT `discFor` CAN STILL REACH. `disc()`
 * below is a straight transliteration of the vanilla's own logic MINUS three
 * things `discFor`, its only caller, can never exercise: the `icon` branch
 * (`discFor` never builds a person with `.icon` set), the `plus` badge
 * (`discFor` always passed `false`), and the `name` field (`disc()` never
 * read it, even in the vanilla). Those were defensible to keep while
 * `paint()`/`fill()` were still callers of their own — a shared function gets
 * to carry a branch one caller does not use as long as another one does — but
 * `paint()`/`fill()` are gone with the rest of the picker half, and `disc()`
 * has exactly one caller left. A branch nothing can reach through the only
 * door is not "read, not rewritten" any more; it is the same 480 dead lines
 * this file already declined to port, left behind because they happened to
 * sit inside a function this file kept the rest of.
 *
 * Hangs off window.TasksAssignPick, same as before.
 */

/** What a person with no name at all is drawn as. */
export const UNKNOWN = '?';

/** The shape `discFor` builds and `disc()` reads — never `null` fields. */
interface DiscPerson {
  value: string;
  initials: string;
  avatar: string;
}

/**
 * The disc for one person, or the outline avatar for nobody.
 */
function disc(person: DiscPerson | null): HTMLElement {
  const node = document.createElement('span');

  if (person && person.value !== '') {
    node.className = 'tasks-person tasks-person--sm is-assignee';

    if (person.avatar !== '') {
      // ⚠️ AN <img> INSIDE THE DISC, not a background-image. A
      // background cannot carry alt text, and a photograph of a
      // colleague that a screen reader cannot name is worse than the
      // two letters it replaced. `alt` is empty because the NAME is
      // already beside it in every place this is drawn — announcing
      // it twice is worse than not at all.
      node.classList.add('is-photo');

      const shot = document.createElement('img');

      shot.className = 'tasks-person-img';
      shot.src = person.avatar;
      shot.alt = '';
      shot.setAttribute('loading', 'lazy');
      // A photo that will not load leaves the letters underneath it,
      // which is exactly the fallback everything else uses.
      shot.addEventListener('error', () => {
        node.classList.remove('is-photo');
        shot.remove();
      });

      node.appendChild(shot);
    }

    const letters = document.createElement('span');

    letters.className = 'tasks-person-letters';
    letters.textContent = person.initials || UNKNOWN;
    node.appendChild(letters);

    return node;
  }

  node.className = 'tasks-assign-none';

  const glyph = document.createElement('i');

  glyph.className = 'far fa-circle-user';
  glyph.setAttribute('aria-hidden', 'true');
  node.appendChild(glyph);

  return node;
}

/** What `discFor` accepts — `value` empty (or absent) means nobody. */
export interface DiscForInput {
  value?: string | number;
  initials?: string;
  avatar?: string | null;
}

/**
 * The disc for one person, for anybody drawing a menu of their own.
 *
 * ⚠️ EXPORTED SO THERE IS ONE BUILDER. The drawer's sub-task assign menu
 * built its own — initials in a span, and no photo at all, because it was
 * written before there were photos — so the same colleague was a face in
 * the list and two letters ten lines away in a panel over it. A second
 * builder is also a second place for the fallback to be forgotten: the
 * letters live UNDER the photo here, which is what is left when an image
 * does not load.
 */
export function discFor(person: DiscForInput): Element {
  return disc({
    value: String(person && person.value !== undefined ? person.value : ''),
    initials: String((person && person.initials) || ''),
    avatar: String((person && person.avatar) || '')
  });
}

/** `window.TasksAssignPick` — the door `task-drawer.js` (inert) used to come through; round 5 (2026-09-18) deleted the file, and `discFor` has no reader left. */
interface TasksAssignPick {
  UNKNOWN: string;
  discFor: typeof discFor;
}

const published: TasksAssignPick = {
  UNKNOWN: UNKNOWN,
  discFor: discFor
};

// ⚠️ GUARDED FOR `typeof window === 'undefined'`, the same rule
// `web/dueLabel.ts` and `web/timeAmount.ts` follow.
if (typeof window !== 'undefined') {
  (window as unknown as { TasksAssignPick?: TasksAssignPick }).TasksAssignPick = published;
}
