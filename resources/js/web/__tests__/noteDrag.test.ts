/**
 * `web/noteDrag.ts` — the two drag engines the notes list registers, and the
 * selectors they are registered with.
 *
 * ⚠️ THESE ARE SELECTOR TESTS, AND THAT IS DELIBERATE. There is no pointer
 * gesture here: jsdom has no layout, so `elementFromPoint` answers nothing and
 * `web/drag/engine.ts`'s hit-testing cannot run at all. What CAN be pinned is
 * everything the engine decides before a pixel moves — which selector resolves
 * to which element, and what `web/drag/engine.ts`'s own guard makes of the pair
 * — and that is exactly where this file's bug lived: the handle was narrowed to
 * the row's anchor, and a press anywhere else resolved no handle, which silently
 * killed TOUCH dragging while the mouse went on working. Invisible on a laptop.
 *
 * ⚠️ THE REAL `web/drag/engine.ts` IS LOADED, NOT MOCKED, for the two pure
 * functions the guard is made of: `mayStart()` and `INTERACTIVE`. A test that
 * restated either in its own words would pass on the day the engine changed its
 * mind. It is imported FIRST so the module cache already holds it when
 * `armNoteDrag`'s own dynamic import asks for it — the module runs once, and
 * `window.TasksDrag` is therefore not reassigned over the stub installed below.
 */

// ⚠️ A BARE SIDE-EFFECT IMPORT of the engine module, first: nothing here reads
// a binding out of it, so Vite just resolves and runs it — before
// `armNoteDrag`'s own dynamic import asks for it, so the module cache already
// holds the engine and its module body has already put `mayStart` and
// `INTERACTIVE` on `window.TasksDrag`.
import '../drag/engine';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { armNoteDrag, type NoteDragHandlers } from '../noteDrag';

interface DragOptions {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  requireHandle?: boolean;
  preview?(item: Element): string;
  onDrop(dropped: Element, zone: Element, index: number, neighbours: unknown): void;
}

interface DragGlobals {
  enable(options: DragOptions): void;
  mayStart(pointerType: string, onHandle: boolean, requireHandle?: boolean): boolean;
  INTERACTIVE: string;
}

function engine(): DragGlobals {
  return (window as unknown as { TasksDrag: DragGlobals }).TasksDrag;
}

let registered: DragOptions[] = [];

/**
 * Arm one fresh list and hand back the two option bags, in registration order:
 * the notes engine first, the shelves' second.
 *
 * ⚠️ A NEW CONTAINER EVERY TIME. `noteDrag.ts` keeps a module-level `WeakSet`
 * of containers it has already armed — that is what stops StrictMode and Fast
 * Refresh posting every drop twice — so re-arming the SAME element would
 * register nothing and the assertions would read a stale bag.
 */
async function arm(handlers: Partial<NoteDragHandlers> = {}): Promise<{
  container: HTMLElement;
  notes: DragOptions;
  folders: DragOptions;
  handlers: NoteDragHandlers;
}> {
  const container = document.createElement('div');

  container.setAttribute('data-notes-list', '');
  document.body.appendChild(container);

  const full: NoteDragHandlers = {
    onNoteDropped: vi.fn(),
    onFolderDropped: vi.fn(),
    onNotePinned: vi.fn(),
    ...handlers,
  };

  registered = [];
  await armNoteDrag(container, full);

  return { container, notes: registered[0], folders: registered[1], handlers: full };
}

/**
 * One row shaped the way `NoteListRow` renders it: a `View` wrapper carrying
 * the identity attributes, a `Pressable href` (a real `<a>`) inside it holding
 * the title, and the ⋯ as a SIBLING of that anchor — a `<div role="button">`,
 * because `@piju/ui`'s `Pressable` has exactly one host element and it is never
 * a `<button>` unless `href` is set.
 */
function row(into: Element, id: number, pinned = false): { root: HTMLElement; title: HTMLElement; padding: HTMLElement; menu: HTMLElement } {
  const root = document.createElement('div');

  root.setAttribute('data-note-row', String(id));
  root.setAttribute('data-note-id', String(id));
  root.setAttribute('data-note-drag', '');
  root.setAttribute('data-pinned', pinned ? '1' : '0');

  const anchor = document.createElement('a');

  anchor.setAttribute('href', '/spaces/2?view=notes&note=' + id);

  const title = document.createElement('div');

  title.setAttribute('data-note-title', '');
  title.textContent = 'A note';
  anchor.appendChild(title);

  const menu = document.createElement('div');

  menu.setAttribute('role', 'button');
  menu.setAttribute('data-note-menu-open', '');

  root.appendChild(anchor);
  root.appendChild(menu);
  into.appendChild(root);

  return { root, title, padding: root, menu };
}

/**
 * `web/drag/engine.ts:872-923`, replayed against a real press target: which
 * element the handle selector resolves to, whether the interactive guard
 * refuses the press, and whether a FINGER may start it.
 *
 * The two lines under test are the engine's own, quoted:
 *
 *   ownsHandle = handle && (interactive === handle || (interactive && interactive.contains(handle)))
 *   if (!ownsHandle && interactive && interactive !== target && target.contains(interactive)) return;
 */
function press(target: Element, options: DragOptions): { item: Element | null; handle: Element | null; refused: boolean; touchMayStart: boolean } {
  const item = target.closest(options.itemSelector);
  const handle = options.handleSelector === undefined ? null : target.closest(options.handleSelector);
  const interactive = target.closest(engine().INTERACTIVE);
  const ownsHandle = handle !== null && (interactive === handle || (interactive !== null && interactive.contains(handle)));
  const refused =
    item === null ||
    (!ownsHandle && interactive !== null && interactive !== item && item.contains(interactive));

  return {
    item,
    handle,
    refused,
    touchMayStart: engine().mayStart('touch', handle !== null, options.requireHandle === true),
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  registered = [];

  // The real module is already loaded (see this file's docblock); only `enable`
  // is stood in for, so the options bag can be read without a gesture.
  engine().enable = (options: DragOptions): void => {
    registered.push(options);
  };
});

describe('what is registered', () => {
  it('arms two engines over one container, the notes first and the shelves second', async () => {
    const { container, notes, folders } = await arm();

    expect(notes.container).toBe(container);
    expect(notes.itemSelector).toBe('[data-note-id][data-note-drag]');
    expect(folders.container).toBe(container);
    expect(folders.itemSelector).toBe('[data-folder-id][data-folder-drag]');
    expect(folders.requireHandle).toBe(true);
  });

  it('arms one container once, however many times it is called', async () => {
    const { container, handlers } = await arm();

    registered = [];
    await armNoteDrag(container, handlers);

    expect(registered).toHaveLength(0);
  });
});

/**
 * ⚠️ THE REGRESSION THIS FILE WAS OPENED FOR. `handleSelector` named the row's
 * anchor and nothing else, so a press on the row's own padding — most of a
 * three-line row in a 300px column — resolved no handle at all, and
 * `mayStart()` turns a handle-less touch press away. The mouse never noticed.
 */
describe('the handle, in all three places a finger lands', () => {
  it('names both the row and its anchor', async () => {
    const { notes } = await arm();

    expect(notes.handleSelector).toBe('[data-note-id][data-note-drag], [data-note-id][data-note-drag] a');
  });

  it('resolves a press on the title to the anchor, and the guard allows it', async () => {
    const { container, notes } = await arm();
    const { root, title } = row(container, 1);
    const anchor = root.querySelector('a');

    const answer = press(title, notes);

    expect(answer.handle).toBe(anchor);
    expect(answer.item).toBe(root);
    expect(answer.refused).toBe(false);
    expect(answer.touchMayStart).toBe(true);
  });

  it('resolves a press on the padding to the row itself, so a finger may still drag there', async () => {
    const { container, notes } = await arm();
    const { root, padding } = row(container, 1);

    const answer = press(padding, notes);

    expect(answer.handle).toBe(root);
    expect(answer.item).toBe(root);
    expect(answer.refused).toBe(false);
    // The whole point: with the anchor as the only handle this was `false`.
    expect(answer.touchMayStart).toBe(true);
  });

  it('drags the ROW and never the anchor, whichever of the two the handle resolved to', async () => {
    const { container, notes } = await arm();
    const { root, title, padding } = row(container, 1);

    expect(press(title, notes).item).toBe(root);
    expect(press(padding, notes).item).toBe(root);
  });

  /**
   * ⚠️ NOT A REFUSAL, AND BLADE'S ⋯ WAS NOT ONE EITHER. `@piju/ui`'s `Pressable`
   * renders a `<div role="button">` without an `href`, which is not in
   * `web/drag/helpers.ts`'s `INTERACTIVE` list, so there is nothing for the
   * guard to catch.
   * Blade reached the same outcome by the other route — its ⋯ sat inside the
   * row's own `<a>`, so `interactive === target` and the guard's own escape let
   * the press through. A press that does not travel is never a drag and the
   * click still reaches the menu; this test records the behaviour rather than
   * claiming a refusal that does not happen.
   */
  it('leaves the ⋯ pressable, on the row, exactly as Blade did', async () => {
    const { container, notes } = await arm();
    const { root, menu } = row(container, 1);

    const answer = press(menu, notes);

    expect(answer.handle).toBe(root);
    expect(answer.item).toBe(root);
    expect(answer.refused).toBe(false);
  });

  it('is what the shelf engine does NOT do — its grip is the only way in', async () => {
    const { container, folders } = await arm();
    const section = document.createElement('div');

    section.setAttribute('data-folder-id', '4');
    section.setAttribute('data-folder-drag', '');
    container.appendChild(section);
    const { padding } = row(section, 1);

    // A press on a note inside a shelf resolves the shelf as the ITEM and no
    // grip as the handle, and `requireHandle` turns it away — without which one
    // press would start both engines.
    expect(press(padding, folders).handle).toBeNull();
    expect(press(padding, folders).touchMayStart).toBe(false);
    expect(engine().mayStart('mouse', false, folders.requireHandle === true)).toBe(false);
  });
});

describe('the zones', () => {
  it('takes a shelf and the pin area alike, and nothing else', async () => {
    const { notes, folders } = await arm();

    expect(notes.zoneSelector).toBe('[data-notes-zone], [data-notes-pin-zone]');
    expect(folders.zoneSelector).toBe('[data-notes-list]');
  });
});

/**
 * The drop. `web/drag/engine.ts` has already moved the row's node into the zone
 * by the time `onDrop` runs, so every one of these builds the DOM the way the
 * engine would have left it and then asserts what came back — and, as much to
 * the point, where the node ended up.
 */
describe('a note dropped on a shelf', () => {
  it('reports the destination shelf and its whole order, and puts the node back', async () => {
    const { container, notes, handlers } = await arm();

    const from = document.createElement('div');
    from.setAttribute('data-notes-zone', '');
    from.setAttribute('data-zone-folder', '');
    container.appendChild(from);

    const to = document.createElement('div');
    to.setAttribute('data-notes-zone', '');
    to.setAttribute('data-zone-folder', '7');
    container.appendChild(to);

    const moving = row(from, 1);
    row(to, 2);

    // The origin is recorded on the way down, before the engine touches it.
    moving.root.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    // …and then the engine physically moves it, which is the whole problem.
    to.insertBefore(moving.root, to.firstChild);

    notes.onDrop(moving.root, to, 0, null);

    expect(handlers.onNoteDropped).toHaveBeenCalledWith({ noteId: 1, folderId: 7, noteIds: [1, 2] });
    // Back under the shelf it came from, so React's DOM matches React's model.
    expect(moving.root.parentElement).toBe(from);
  });

  it('reads the unfiled bucket as null, the spelling the endpoint takes', async () => {
    const { container, notes, handlers } = await arm();

    const zone = document.createElement('div');
    zone.setAttribute('data-notes-zone', '');
    zone.setAttribute('data-zone-folder', '');
    container.appendChild(zone);
    const moving = row(zone, 3);

    moving.root.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    notes.onDrop(moving.root, zone, 0, null);

    expect(handlers.onNoteDropped).toHaveBeenCalledWith({ noteId: 3, folderId: null, noteIds: [3] });
  });
});

describe('a note dropped on the pin area', () => {
  /** A list holding one shelf, one row on it, and the pin strip above. */
  async function board(pinned = false) {
    const armed = await arm();
    const pin = document.createElement('div');

    pin.setAttribute('data-notes-pin-zone', '');
    armed.container.appendChild(pin);

    const shelf = document.createElement('div');
    shelf.setAttribute('data-notes-zone', '');
    shelf.setAttribute('data-zone-folder', '7');
    armed.container.appendChild(shelf);

    const moving = row(shelf, 5, pinned);

    moving.root.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    // What the engine does before `onDrop`: the row is now inside the strip.
    pin.appendChild(moving.root);

    return { ...armed, pin, shelf, moving };
  }

  it('pins the note, reorders nothing, and returns the row to its shelf', async () => {
    const { notes, handlers, pin, shelf, moving } = await board();

    notes.onDrop(moving.root, pin, 0, null);

    expect(handlers.onNotePinned).toHaveBeenCalledWith(5);
    expect(handlers.onNoteDropped).not.toHaveBeenCalled();
    // ⚠️ THE RESTORE MATTERS MORE HERE, NOT LESS — the strip is not a list this
    // row belongs in at all, and React draws nothing into it.
    expect(moving.root.parentElement).toBe(shelf);
  });

  it('does nothing at all for a note already at the top', async () => {
    const { notes, handlers, pin, shelf, moving } = await board(true);

    notes.onDrop(moving.root, pin, 0, null);

    expect(handlers.onNotePinned).not.toHaveBeenCalled();
    expect(handlers.onNoteDropped).not.toHaveBeenCalled();
    // Still restored: the engine moved it either way.
    expect(moving.root.parentElement).toBe(shelf);
  });
});
