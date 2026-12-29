/**
 * WHERE A PLACEMENT IS WRITTEN, DECIDED ONCE FOR THE WHOLE SCREEN.
 *
 * The `App/Mine` screen serves TWO surfaces once work-surfaces page 12 flips:
 * `/mine` — the reader's own arrangement of tasks from many boards — and
 * `/spaces/{space}` — one board, arranged for everybody who can see it. A
 * top-level placement means a different thing on each, and writes a different
 * table:
 *
 *     /mine            POST /mine/items/{id}/place   {section_id, at|after_id/before_id}
 *     /spaces/{space}  POST /items/{id}/move         {section_id, at|after_id/before_id, space_id}
 *
 * ⚠️ THIS IS A FORK, NOT A REPLACEMENT — and the `/mine` half is the one that
 * is live in production. `mine_links` is keyed `(user_id, task_id)` and carries
 * no tenant, which is precisely why `/mine` can file a task from ANY board into
 * one of the reader's own sections (dev-docs/2026-09-13-pijuapp-one-my-tasks.md
 * §6.2, and `useMineRowMove.ts`/`cardDrag.ts`'s own docblocks at length).
 * Nothing here may change what `/mine` sends.
 *
 * ⚠️ AND THE BOARD'S HALF FAILS TWO DIFFERENT WAYS, ONE OF THEM SILENT.
 * `MineVocabulary::place()` resolves `$personalSpace = $this->spaces
 * ->personalFor($userId)` and validates `section_id` against
 * `where('space_id', $personalSpace->id)` — so a board card dropped into a
 * board COLUMN comes back 422 (`sectionBelongsToAnotherSpace`), loudly. A drop
 * into the unsectioned bucket sends `section_id: null`, passes that check,
 * SUCCEEDS, and writes a personal `mine_links` row nobody else on the board can
 * see: the card snaps back on the next redraw with no error anywhere.
 *
 * ⚠️ `space_id` IS MANDATORY ON `/items/{id}/move`, AND ITS ABSENCE IS ALSO
 * SILENT — `board-dnd.js:76-85`'s own words: "Without it the server would
 * default to the task's HOME space, and dragging a shared card on one space
 * would silently reorder a different one." That is why {@link minePlaceWrite}
 * answers the path AND the board keys in ONE value: the two facts cannot be
 * asked for separately, so they cannot drift apart at one of four call sites.
 *
 * ⚠️ THE SURFACE IS THE PAGE'S ANSWER, NOT A CALL SITE'S GUESS. `Mine.tsx`
 * resolves it ONCE from `AppScreenProps.url` — `$request->getPathInfo()`, the
 * path the reader arrived by — and hands it down; the four writers
 * (`cardDrag.ts`, `BoardHost.tsx`'s freshly composed card, `useMineRowMove.ts`,
 * `useMineRowEdit.ts`) take it as a value and infer nothing. That is the design
 * doc's own lean (dev-docs/2026-09-14-pijuapp-board-design.md §3d, open
 * question 3: "a screen that knows its base path is `/mine` vs `/spaces/13-…`
 * knows which surface it is", preferred over a new `surface` wire key), and it
 * is the same fact G3's hrefs already build on.
 *
 * ⚠️ EVERY DEFAULT HERE IS `/mine`'s. An absent surface, an unparseable path, a
 * caller that passes nothing: all answer `'mine'`, so this module is INERT
 * until the board actually renders this screen. The board can only be reached
 * by a path {@link mineSurfaceOf} recognises, and that recogniser is
 * `App\Support\SpacePath::isBoardPath()` mirrored — not a looser rule.
 */

/** Which surface the `App/Mine` screen is drawing. */
export type MineSurface = 'mine' | 'board';

/**
 * `App\Support\SpacePath::PREFIX` + `::PATTERN` (`app/Support/SpacePath.php:48,51`),
 * mirrored: `/spaces/{id}` with an optional `-{slug}` tail and NOTHING under
 * it.
 *
 * ⚠️ EXACTLY AS NARROW AS THE PHP. `/spaces` (the board list, `REACT_EXACT`)
 * does not match; `/spaces/new` does not match (`PATTERN` opens with `[0-9]+`);
 * `/spaces/13-marketing/settings` does not match — a board's own settings page
 * is a different screen and must never be swept in by a careless prefix. Those
 * three cases are `SpacePath::isBoardPath()`'s own docblock, restated here
 * because this regex has to keep agreeing with it.
 */
const BOARD_PATH = /^\/spaces\/[0-9]+(?:-[^/]*)?$/;

/**
 * Which surface a page path names — `SpacePath::isBoardPath()` ported,
 * normalising the way it does (query and fragment dropped, a trailing slash
 * trimmed, an empty result becoming `/`).
 *
 * ⚠️ ANYTHING THIS DOES NOT RECOGNISE IS `'mine'`. The board is the exception
 * that has to be proved; `/mine` is what every other path, and no path at all,
 * already means today.
 */
export function mineSurfaceOf(path: string | null | undefined): MineSurface {
  if (typeof path !== 'string') {
    return 'mine';
  }

  const bare = path.split('?')[0].split('#')[0];
  const trimmed = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;

  return BOARD_PATH.test(trimmed === '' ? '/' : trimmed) ? 'board' : 'mine';
}

/**
 * The whole of what a writer needs to know to place a row: which surface it is
 * on, and which board that surface names.
 *
 * `spaceId` is `window.TASKS_SPACE_ID`'s React twin — `page.pickerSpaceId`, the
 * board this page arranges. It is the reader's personal board on `/mine` (where
 * a top-level placement never names it) and the board itself on
 * `/spaces/{space}` (where every placement must).
 */
export interface MinePlacement {
  surface: MineSurface;
  /** Normalised: a positive integer, or `null` for "no board to name". */
  spaceId: number | null;
}

/** `/mine`, naming no board — what every caller that passes nothing gets. */
export const MINE_PLACEMENT: MinePlacement = { surface: 'mine', spaceId: null };

/**
 * Build one placement. `spaceId` is normalised through the same
 * `Number(x) > 0` test `movePayload()` (`board-dnd.js:83`, `list-dnd.js:104`)
 * has always applied, so `''`, `null`, `0` and `NaN` all become "no board".
 */
export function minePlacement(surface: MineSurface, spaceId: number | string | null | undefined): MinePlacement {
  const id = Number(spaceId);

  return { surface, spaceId: Number.isFinite(id) && id > 0 ? id : null };
}

/** The keys a placement adds to a body beyond `section_id` and the pair. Empty on `/mine`. */
export interface MinePlaceBoardKeys {
  space_id?: number;
}

/** One placement's endpoint and the board keys its body must carry — see {@link minePlaceWrite}. */
export interface MinePlaceWrite {
  path: string;
  keys: MinePlaceBoardKeys;
}

/**
 * Where ONE placement of `taskId` goes, and what its body must carry to be
 * addressed at the right board — as a single answer, deliberately.
 *
 * ⚠️ THE PATH AND `space_id` ARE ONE DECISION. Asking for them separately is
 * how `/items/{id}/move` comes to be posted without a `space_id`, which the
 * server answers 200 for while reordering a board nobody is looking at
 * (`board-dnd.js:76-85`). A call site takes both from here or neither.
 *
 * @param amongSiblings A sub-task's order among its siblings — a fact about the
 *        PARENT'S BOARD, never about the reader's list, so it takes the board
 *        endpoint on EITHER surface. `useMineRowMove.ts`'s own docblock carries
 *        the argument; this is the one caller that passes `true`.
 */
export function minePlaceWrite(
  placement: MinePlacement,
  taskId: number | string,
  amongSiblings = false
): MinePlaceWrite {
  const toBoard = amongSiblings || placement.surface === 'board';

  return {
    path: toBoard ? `/items/${taskId}/move` : `/mine/items/${taskId}/place`,
    keys: toBoard && placement.spaceId !== null ? { space_id: placement.spaceId } : {},
  };
}
