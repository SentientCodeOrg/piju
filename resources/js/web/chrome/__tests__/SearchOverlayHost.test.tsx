/**
 * `SearchOverlayHost` — the overlay around the box: the portal, the layer, the
 * truthful `open()`, the Escape STACK (two registrations, not one), the
 * caret's journey between the term and a picker's field, the two composed
 * hrefs, and the two vanilla row menus a result's ⋯ opens.
 * `BlockRepeatDialogHost.test.tsx` is the template for the overlay mechanics;
 * `SearchOverlay.test.tsx` covers what the box draws with the props this file
 * computes, and `searchOverlayStore.test.ts` the state and the two fetches —
 * `PromptDialogHost.test.tsx`'s own three-way split, restated for this dialog.
 *
 * ⚠️ THE QUESTIONS ARE THE DELETED DRIVER'S. Round 4b-i deleted
 * `resources/js/web/__tests__/searchModal.test.ts` (57 cases) along with the
 * vanilla it tested. The ones that landed HERE are the ones about the window
 * rather than about the box: Escape inside a picker puts the RESULTS back
 * rather than throwing the search away (#29), the caret follows the picker
 * that opened and comes back to the term when it closes (#30, #31), Return
 * carries the whole narrowing to the page that filters further (#44), the
 * foot's link is kept in step from before anybody has typed (#45), opening
 * hands the caret to the term with its text SELECTED (#57), and `open()`
 * answers truthfully to a caller that suppressed a real navigation to get
 * here (#50 — `chrome/__tests__/searchModal.test.tsx` asks the same question
 * from the caller's side against a STUBBED global, which is why a real
 * mounted host had to answer it once).
 *
 * ⚠️ AND ONE THE OLD SUITE NEVER ASKED, BECAUSE THE VANILLA HAD NO WAY TO GET
 * IT WRONG. `searchModal.ts` built each row's ⋯ in a closure that already
 * held the row, so there was nothing to resolve; a React row's press hands
 * back the ROW OBJECT and this file finds the drawn node again. Every screen
 * in the product draws `[data-task-id]`/`[data-row-menu-for]` and
 * `[data-note-row]` with the SAME ids — `TaskRow.tsx`, `MineListRow.tsx`,
 * `NoteRow.tsx` and six others — and this box opens over all of them, so
 * "find the row" has to mean "find MY row". See
 * `scopes the row-menu lookup to the overlay's own rows` below.
 *
 * ⚠️ `usePage` IS MOCKED, NOT INERTIA, and `../seams` IS MOCKED BECAUSE IT IS
 * THE SEAM — the host's whole contract with `web/menu/row.ts` and
 * `web/noteMenu.ts` is the element and the point it hands them, and those two
 * modules' own panels are not this file's subject.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { pageUrl, pageProps, visit } = vi.hoisted(() => ({
  pageUrl: { value: '/spaces' },
  pageProps: { value: {} as Record<string, unknown> },
  visit: vi.fn(),
}));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value, props: pageProps.value }),
  router: { visit },
}));

vi.mock('../../seams', () => ({
  openNoteMenu: vi.fn(),
  openRowMenu: vi.fn(),
  quickAdd: vi.fn(),
}));

import { SearchOverlayHost } from '../SearchOverlayHost';
import { closeOverlayAround } from '../overlayInert';
import { openNoteMenu, openRowMenu, quickAdd } from '../../seams';
import {
  closeSearchOverlay,
  forgetSearchOverlay,
  readSearchOverlay,
  setSearchTerm,
  toggleSearchKind,
  TYPING_PAUSE,
} from '../searchOverlayStore';
import type { SearchChromeBundle } from '@piju/ui/components/app/search/searchSpec';

const BUNDLE: SearchChromeBundle = {
  labels: {
    search: 'Search',
    searchPlaceholder: 'Search tasks, notes and files…',
    searchFilters: 'Narrow the search',
    searchKindTasks: 'Tasks',
    searchKindNotes: 'Notes',
    searchKindFiles: 'Files',
    searchKindOffPerson: 'A note and a file have no assignee',
    assignee: 'Assignee',
    anyAssignee: 'Anyone',
    searchPickMe: 'Me',
    searchPickUnassigned: 'Nobody',
    searchPickNoPeople: 'No colleagues to choose from.',
    space: 'Space',
    anySpace: 'Any space',
    searchPickNoSpaces: 'No spaces to choose from.',
    searchPickFilter: 'Type to narrow this list…',
    searchPrompt: 'Type something to search.',
    noResults: 'Nothing matches “:term”.',
    noResultsNarrowed: 'Nothing matches “:term” with these filters.',
    noResultsTrash: 'It may have been deleted — look in the bin',
    resultsCapped: 'showing the first :limit',
    searchAdvanced: 'Advanced search',
    searchAdvancedHint: 'Filter by space, assignee and more',
    close: 'Close',
    paletteGoTo: 'Go to',
    paletteDo: 'Do',
    paletteNewTask: 'New task',
    paletteNewNote: 'New note',
    paletteHome: 'Home',
    paletteMine: 'My tasks',
    palettePlan: 'Plan',
    paletteHeld: 'Snoozed & someday',
    paletteSettings: 'Settings',
    paletteTheme: 'Switch theme',
  },
  maxLength: 120,
  urls: {
    trash: '/trash',
    search: '/search',
    go: {
      home: { href: '/', inertia: true },
      mine: { href: '/mine', inertia: true },
      plan: { href: '/plan', inertia: true },
      held: { href: '/mine?held=only', inertia: true },
      settings: { href: '/account/profile', inertia: true },
      newNote: { href: '/notes?new=1', inertia: false },
    },
  },
};

interface Windowish {
  TasksSearchModal?: { open(): boolean };
  TasksMenu?: object;
  TasksNoteMenu?: object;
}

function host(): Windowish {
  return window as unknown as Windowish;
}

/** Where the box tried to send the reader — see `navigated` below. */
let navigated: string[] = [];
let asked: string[] = [];
let answers: unknown[] = [];

function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      asked.push(String(url));

      const body = answers.shift() ?? { results: [], counts: null };

      return Promise.resolve({ json: () => Promise.resolve(body) } as unknown as Response);
    })
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  document.body.style.overflow = '';
  pageUrl.value = '/spaces';
  pageProps.value = {};
  visit.mockClear();
  navigated = [];
  asked = [];
  answers = [];
  installFetch();
  forgetSearchOverlay();
  vi.mocked(openRowMenu).mockClear();
  vi.mocked(openNoteMenu).mockClear();

  // The two vanilla row-menu modules, PRESENCE ONLY — `menuLabels()` reads
  // nothing else off either, which is why `{}` cannot drift from a real shape.
  host().TasksMenu = {};
  host().TasksNoteMenu = {};

  // ⚠️ `window.location` IS REPLACED, NOT SPIED — the deleted suite's own
  // note: Enter leaves this box for the page, and jsdom answers a real
  // assignment with "Not implemented: navigation" on its virtual console,
  // which is a message rather than a failure and so the worst of both.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      set href(to: string) {
        navigated.push(to);
      },
      get href() {
        return navigated[navigated.length - 1] ?? '';
      },
    },
  });
});

afterEach(() => {
  forgetSearchOverlay();
  delete host().TasksMenu;
  delete host().TasksNoteMenu;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function draw(search: SearchChromeBundle | null = BUNDLE) {
  return render(<SearchOverlayHost search={search} />);
}

/** The real seam, through the real global — never the store's export. */
function openThroughTheGlobal(): boolean {
  let answer = false;

  act(() => {
    answer = host().TasksSearchModal?.open() ?? false;
  });

  return answer;
}

function escape(): void {
  act(() => {
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
  });
}

const term = (): HTMLInputElement => screen.getByTestId('piju-search-term') as HTMLInputElement;
const pickFilter = (): HTMLInputElement =>
  screen.getByTestId('piju-search-pick-filter') as HTMLInputElement;

/** Type into the real field and let the pause elapse, answers and all. */
async function typeTerm(text: string): Promise<void> {
  await act(async () => {
    fireEvent.change(term(), { target: { value: text } });
    await vi.advanceTimersByTimeAsync(TYPING_PAUSE + 50);
  });
}

// ─────────────────────────────────────────────────────────────────────────
// The door three callers come through.
// ─────────────────────────────────────────────────────────────────────────

describe('open() says whether the dialog actually opened', () => {
  /**
   * #50. `chrome/searchModal.ts` only calls `preventDefault()` on `true`, and
   * a rail row that swallows the press and shows nothing is worse than one
   * that simply goes to the page — so a caller that suppressed a real
   * navigation to get here has to be told the truth. The chrome's own suite
   * stubs this global; this is the one place a REAL mounted host answers it.
   */
  it('answers true and puts a dialog on the document', () => {
    draw();

    expect(openThroughTheGlobal()).toBe(true);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  /**
   * ⚠️ AND `false` WITH NO WORDS TO DRAW WITH — a page object restored from
   * `history.state` that predates this bundle, which is exactly the set of
   * documents the Blade partial used not to be included on.
   */
  it('answers false, and draws nothing, while the host has no bundle', () => {
    draw(null);

    expect(openThroughTheGlobal()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('answers false again once the host has gone', () => {
    const { unmount } = draw();

    expect(openThroughTheGlobal()).toBe(true);
    act(() => unmount());

    expect(openThroughTheGlobal()).toBe(false);
    expect(readSearchOverlay().open).toBe(false);
  });

  /** A bundle withdrawn mid-life closes a box that is up rather than orphaning it. */
  it('puts an open box away when the bundle is withdrawn', () => {
    const { rerender } = draw();

    openThroughTheGlobal();
    expect(screen.getByRole('dialog')).toBeTruthy();

    act(() => rerender(<SearchOverlayHost search={null} />));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSearchOverlay().open).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });
});

describe('the portal', () => {
  it('mounts a labelled modal dialog into document.body', () => {
    draw();
    openThroughTheGlobal();

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe(BUNDLE.labels.search);
    expect(document.querySelector('[data-piju-overlay]')).not.toBeNull();
  });

  /**
   * ⚠️ 1010, WHICH IS LOWER THAN EVERY OTHER DIALOG IN THE CHROME, AND
   * DELIBERATELY SO. A result row carries the product's own ⋯ and
   * `web/menu/row.ts`'s panel is `.tasks-menu { z-index: 1030 }` — a number
   * this unit may not change. The UIkit modal this replaces was 1010 too, so
   * the menu has always opened OVER the search box; anywhere above 1030 would
   * open it behind.
   */
  it('paints at 1010, under the row menu that opens from inside it', () => {
    draw();
    openThroughTheGlobal();

    expect(Number(screen.getByTestId('piju-search-backdrop').style.zIndex)).toBe(1010);
  });

  it('locks the page underneath while it is up, and gives it back', () => {
    draw();
    openThroughTheGlobal();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => closeSearchOverlay());

    expect(document.body.style.overflow).toBe('');
  });

  it('closes on a press on the backdrop itself, and not on one inside the box', () => {
    draw();
    openThroughTheGlobal();

    fireEvent.mouseDown(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeNull();

    act(() => {
      fireEvent.mouseDown(screen.getByTestId('piju-search-backdrop'));
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Escape, and whose it is.
// ─────────────────────────────────────────────────────────────────────────

describe('escape', () => {
  /**
   * #29, and the subtlest thing in this file. Escape inside an open picker
   * means "put the results back", not "throw away the search" — the vanilla
   * bought that with a `stopPropagation()` on the picker element, which worked
   * only because UIkit's own listener was on `document`. `overlayInert.ts`'s
   * stack is the shape that generalises: the dialog takes its place while it
   * is open and the picker takes another ON TOP while it is, so the picker
   * answers first and hands the top straight back when it closes.
   */
  it('leaves the picker rather than the search, and the search on the second press', async () => {
    draw();
    openThroughTheGlobal();
    await typeTerm('venue');

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-assignee'));
    });

    expect(screen.getByTestId('piju-search-picker')).toBeTruthy();

    escape();

    // The picker has gone and the search it came with is untouched.
    expect(screen.queryByTestId('piju-search-picker')).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(readSearchOverlay().picking).toBeNull();
    expect(readSearchOverlay().term).toBe('venue');

    // And the box answers the next one, which is the stack handing the top back.
    escape();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSearchOverlay().open).toBe(false);
    // The narrowing outlives it, as it outlives every other way out.
    expect(readSearchOverlay().term).toBe('venue');
  });

  it('closes the box outright when no picker is open', () => {
    draw();
    openThroughTheGlobal();

    escape();

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  /** And a box that is shut answers nothing, rather than holding the stack. */
  it('is not answered at all once the box is shut', () => {
    draw();
    openThroughTheGlobal();
    escape();

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    document.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  /**
   * ⚠️ AND THE ONE CONTROL THAT OUTRANKS THIS BOX ON THE KEY. Open the box,
   * press a result's ⋯, press Escape: `web/menu/row.ts` draws its panel on
   * `<body>` and binds Escape on `document` in CAPTURE precisely so one press
   * closes one layer — "this menu opens over things that close on Escape
   * themselves… the search modal now that its rows are menu targets", its own
   * docblock. `overlayInert.ts` binds on `window`, which PRECEDES `document`
   * on the capture path, so before this the whole box closed and the menu was
   * left floating over the page. Under the Blade modal UIkit registered its
   * Escape on `document` at show — always after `menu/row.ts` had loaded — so
   * the menu won, and this is that behaviour restated.
   */
  it('leaves Escape to a row menu drawn over it, and takes it back when the menu goes', () => {
    draw();
    openThroughTheGlobal();

    const menu = document.createElement('div');

    menu.className = 'tasks-menu';
    document.body.appendChild(menu);

    const first = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    act(() => {
      document.dispatchEvent(first);
    });

    // The box is still up, and the key was not consumed — it goes on to
    // `menu/row.ts`'s own `document`-capture listener, which closes the menu.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(first.defaultPrevented).toBe(false);

    menu.remove();
    escape();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Closing the box from outside React — `web/menu/row.ts`'s `leaveModal()`.
// ─────────────────────────────────────────────────────────────────────────

describe('the place it takes in the overlay stack', () => {
  /**
   * ⚠️ THE HOST'S HALF OF `leaveModal()`. Three rows of the ⋯ hand over to
   * something drawn on the PAGE — "Open task details", "Approve", "Add to
   * space" — and a box left standing over that page is a panel the reader
   * cannot reach. `menu/row.ts` used to ask UIkit to hide the `.uk-modal` the
   * press came from; there is no UIkit component to ask any more, so it asks
   * `overlayInert.ts` to run the close the host itself owns — which only
   * works if the host NAMED its root when it took its place in the stack.
   * `web/menu/__tests__/leaveOverlay.test.ts` drives the menu end of the same
   * seam; this is the end that can go wrong silently, by dropping one
   * argument.
   */
  it('names its own root, so a press inside the box can close it from outside React', () => {
    draw();
    openThroughTheGlobal();

    const inside = screen.getByTestId('piju-search-term');

    let answered = false;

    act(() => {
      answered = closeOverlayAround(inside);
    });

    expect(answered).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSearchOverlay().open).toBe(false);
    // And the page underneath got its scroll back, which is the whole reason
    // this goes through the host rather than hiding a node by hand.
    expect(document.body.style.overflow).toBe('');
  });

  /**
   * ⚠️ AND A PRESS OUTSIDE IT CLOSES NOTHING. `closeOverlayAround()` is asked
   * of every ⋯ in the product, on every screen — the overwhelming majority of
   * them are on a page with no dialog over it at all.
   */
  it('is not closed by a node that belongs to no overlay', () => {
    draw();
    openThroughTheGlobal();

    const elsewhere = document.createElement('div');

    document.body.appendChild(elsewhere);

    expect(closeOverlayAround(elsewhere)).toBe(false);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  /**
   * ⚠️ AND IT IS THE BOX THAT CLOSES, NOT THE PICKER ON TOP OF IT. Both
   * entries name this same backdrop, so the oldest-first walk is what decides
   * — and closing the box is what a row handing over to the page means.
   */
  it('closes the box rather than an open picker inside it', async () => {
    draw();
    openThroughTheGlobal();
    await typeTerm('venue');

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-assignee'));
    });

    expect(screen.getByTestId('piju-search-picker')).toBeTruthy();

    act(() => {
      closeOverlayAround(screen.getByTestId('piju-search-backdrop'));
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSearchOverlay().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The caret.
// ─────────────────────────────────────────────────────────────────────────

describe('the caret', () => {
  /**
   * #57. On the way in, the input is what the reader came for — and what is
   * already in it is SELECTED, so the next keystroke replaces the last
   * question rather than extending it. The vanilla did exactly this from
   * UIkit's own `shown` event.
   */
  it('goes to the term on open, with what is already there selected', () => {
    act(() => setSearchTerm('venue'));

    draw();

    const elsewhere = document.createElement('input');

    document.body.appendChild(elsewhere);
    elsewhere.focus();

    openThroughTheGlobal();

    expect(document.activeElement).toBe(term());
    expect(term().value).toBe('venue');
    expect(term().selectionStart).toBe(0);
    expect(term().selectionEnd).toBe('venue'.length);
  });

  /**
   * #30's focus half. The caret is on its way into this picker's own field,
   * and handing it back to the term in between is a visible jump.
   */
  it('follows a picker that opens, and the second picker that replaces it', () => {
    draw();
    openThroughTheGlobal();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-assignee'));
    });

    expect(document.activeElement).toBe(pickFilter());

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-space'));
    });

    expect(document.activeElement).toBe(pickFilter());
    expect(screen.getByTestId('piju-search-pick-title').textContent).toBe(BUNDLE.labels.space);
  });

  /** #31's focus half: pressing the open pill again is the way back out, caret and all. */
  it('comes back to the term when the picker closes', () => {
    draw();
    openThroughTheGlobal();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-space'));
    });
    expect(document.activeElement).toBe(pickFilter());

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-space'));
    });

    expect(screen.queryByTestId('piju-search-picker')).toBeNull();
    expect(document.activeElement).toBe(term());
  });

  /** And the back arrow is the same way out, caret and all. */
  it('comes back to the term from the picker’s own back arrow', () => {
    draw();
    openThroughTheGlobal();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-assignee'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-pick-back'));
    });

    expect(document.activeElement).toBe(term());
  });

  /**
   * #56's focus half. Focusing a field inside a dialog that is closing is how
   * a page ends up scrolled to a modal nobody can see any more — so the caret
   * goes back where the reader left it, OUTSIDE the box, and the picker's own
   * "back to the term" never fires on the way out.
   *
   * ⚠️ THE ASSERTION IS WHERE THE CARET LANDS, NOT WHICH EFFECT DECLINED TO
   * RUN. By the time any effect could steal it the dialog's node is already
   * unmounted and its ref is null, so "the term was not focused" is true for
   * two different reasons and only one of them is a behaviour. Where it ends
   * up is the behaviour.
   */
  it('goes back to whatever opened the box, not into the box that is going away', () => {
    draw();

    const opener = document.createElement('button');

    document.body.appendChild(opener);
    opener.focus();

    openThroughTheGlobal();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-facet-assignee'));
    });
    expect(document.activeElement).toBe(pickFilter());

    act(() => closeSearchOverlay());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The two ways to the page that filters further, and the way to the bin.
// ─────────────────────────────────────────────────────────────────────────

describe('the way to the page that filters further', () => {
  /**
   * #44. `kinds` used to be cut back out of the URL on the way to the page, on
   * the ground that the page ignored it — which stopped being true the day
   * that page grew kind pills of its own. A reader who narrowed to Files and
   * pressed Enter arrived at ninety task rows.
   */
  it('carries every parameter on Return, kinds included', async () => {
    draw();
    openThroughTheGlobal();
    await typeTerm('venue');

    act(() => toggleSearchKind('note'));

    act(() => {
      fireEvent.keyDown(term(), { key: 'Enter' });
    });

    expect(navigated).toEqual(['/search?q=venue&kinds=task%2Cfile']);
  });

  /**
   * #45. Rendered bare, the foot's link threw away the term AND every pill —
   * the control offering to "filter by space, assignee, priority" landed the
   * reader on an empty page telling them to type something.
   */
  it('keeps the foot’s own link in step, from before anybody has typed', async () => {
    draw();
    openThroughTheGlobal();

    const advanced = () => screen.getByTestId('piju-search-advanced').getAttribute('href');

    expect(advanced()).toBe('/search?q=');

    await typeTerm('venue');
    expect(advanced()).toBe('/search?q=venue');

    act(() => toggleSearchKind('note'));
    expect(advanced()).toBe('/search?q=venue&kinds=task%2Cfile');
  });

  /**
   * #5. A term with a `&`, a `#` or a space in it reaches the bin as one
   * parameter or as three; the bin reads `q` exactly as the search page does,
   * so an unencoded href is a search that silently finds nothing on the very
   * screen offered as the place left to look.
   */
  it('gives the bin the term, encoded', async () => {
    draw();
    openThroughTheGlobal();

    answers.push({ results: [], counts: null });
    await typeTerm('tea & biscuits');

    expect(screen.getByTestId('piju-search-bin').getAttribute('href')).toBe(
      '/trash?q=tea%20%26%20biscuits'
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────
// A result row's ⋯, and the two modules behind it.
// ─────────────────────────────────────────────────────────────────────────

describe('a result row’s ⋯', () => {
  const TASK = {
    kind: 'task',
    id: 7,
    title: 'Book the venue',
    space: 'Marketing',
    workspace: null,
    done: false,
    url: '/items/7/open',
    can_edit: true,
    task_type: 'task',
  };

  const NOTE = {
    kind: 'note',
    id: 9,
    title: 'Venue notes',
    space: 'Marketing',
    workspace: null,
    done: false,
    url: '/notes/9/open',
  };

  async function withResults(rows: unknown[]): Promise<void> {
    draw();
    openThroughTheGlobal();
    answers.push({ results: rows, counts: null });
    await typeTerm('venue');
  }

  it('opens the task menu against the row it drew, at the button’s own corner', async () => {
    await withResults([TASK]);

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-row-7-menu'));
    });

    expect(openRowMenu).toHaveBeenCalledTimes(1);

    const [element] = vi.mocked(openRowMenu).mock.calls[0] as [Element, { x: number; y: number }];

    expect((element as HTMLElement).getAttribute('data-task-id')).toBe('7');
    expect(screen.getByTestId('piju-search-dialog').contains(element)).toBe(true);
  });

  it('opens the note menu against the note row it drew', async () => {
    await withResults([NOTE]);

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-row-9-menu'));
    });

    expect(openNoteMenu).toHaveBeenCalledTimes(1);

    const [element] = vi.mocked(openNoteMenu).mock.calls[0] as [Element, number, number];

    expect((element as HTMLElement).getAttribute('data-note-row')).toBe('9');
    expect((element as HTMLElement).getAttribute('data-note-offers')).toBe('pin postit');
  });

  /**
   * ⚠️ THE ROW IT FINDS MUST BE ITS OWN. This box opens OVER every screen in
   * the product, and nine of them draw `[data-task-id]`/`[data-row-menu-for]`
   * and `[data-note-row]` with the same ids the search results carry —
   * `TaskRow.tsx`, `MineListRow.tsx`, `MineCard.tsx`, `NoteRow.tsx`,
   * `HomeNoteRow.tsx` and the rest. The portal is appended to `document.body`
   * LAST, so a bare `document.querySelector` answers with the page's row
   * every time: the menu would open at the coordinates of a row behind an
   * `inert` backdrop, and — worse for a note — read `data-note-offers` off
   * that row, which is how a search result grows the "Delete" this box
   * deliberately withholds.
   */
  it('scopes the row-menu lookup to the overlay’s own rows, never the page’s', async () => {
    const page = document.createElement('div');

    page.innerHTML =
      '<div data-task-row data-task-id="7" data-menu-offers="priority">'
      + '<button data-row-menu data-row-menu-for="7"></button></div>'
      + '<div data-note-row="9" data-note-offers="pin postit labels delete">'
      + '<span data-note-menu-open></span></div>';
    document.body.appendChild(page);

    await withResults([TASK, NOTE]);

    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-row-7-menu'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-search-row-9-menu'));
    });

    const dialog = screen.getByTestId('piju-search-dialog');
    const [taskRow] = vi.mocked(openRowMenu).mock.calls[0] as [Element, unknown];
    const [noteRow] = vi.mocked(openNoteMenu).mock.calls[0] as [Element, number, number];

    expect(dialog.contains(taskRow)).toBe(true);
    expect(page.contains(taskRow)).toBe(false);
    expect(dialog.contains(noteRow)).toBe(true);
    expect(page.contains(noteRow)).toBe(false);
    // The offers a search result carries are its own — never the screen's.
    expect((noteRow as HTMLElement).getAttribute('data-note-offers')).toBe('pin postit');
    expect((taskRow as HTMLElement).getAttribute('data-menu-offers')).toBe('');
  });

  /**
   * ⚠️ A ROW OR BUTTON IT CANNOT RESOLVE RETURNS, NEVER THROWS — the same
   * silence `openMenu()` itself falls into when it cannot resolve an id, and
   * the modern shape of the vanilla's own `pressed.closest ? … : null`
   * feature-detect, which no test ever exercised. A `⋯` press that threw
   * would take the whole overlay's render down with it.
   */
  it('stands down silently when the row it was pressed for is no longer drawn', async () => {
    await withResults([TASK, NOTE]);

    // The row goes while the panel is being opened — a redraw underneath, an
    // answer that landed between the press and the handler.
    const dialog = screen.getByTestId('piju-search-dialog');
    const task = dialog.querySelector('[data-task-id="7"]') as HTMLElement;
    const note = dialog.querySelector('[data-note-row="9"]') as HTMLElement;
    const taskDots = screen.getByTestId('piju-search-row-7-menu');
    const noteDots = screen.getByTestId('piju-search-row-9-menu');

    task.removeAttribute('data-task-id');
    note.removeAttribute('data-note-row');

    expect(() => {
      fireEvent.click(taskDots);
      fireEvent.click(noteDots);
    }).not.toThrow();

    expect(openRowMenu).not.toHaveBeenCalled();
    expect(openNoteMenu).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The page underneath.
// ─────────────────────────────────────────────────────────────────────────

describe('a navigation', () => {
  it('takes the box with it', () => {
    const { rerender } = draw();

    openThroughTheGlobal();
    expect(screen.getByRole('dialog')).toBeTruthy();

    pageUrl.value = '/mine';
    act(() => rerender(<SearchOverlayHost search={BUNDLE} />));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSearchOverlay().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The palette, through the real host, store and overlay.
// ─────────────────────────────────────────────────────────────────────────

describe('the palette', () => {
  const themes = [{ value: 'light', label: 'Light', current: true }, { value: 'dark', label: 'Dark', current: false }];

  beforeEach(() => {
    pageProps.value = {
      chrome: {
        user: { themes, csrf: 'tok', urls: { theme: '/theme' } },
        spaceNavigation: { accountId: 1, spaces: [
          { key: '1:2', id: 2, tenantId: 1, name: 'Marketing site', workspace: 'Acme', pinned: true, taskCount: 0, href: '/spaces/2-marketing-site' },
          { key: '1:3', id: 3, tenantId: 1, name: 'Archive', workspace: 'Acme', pinned: false, taskCount: 0, href: '/spaces/3-archive' },
        ] },
      },
    };
  });

  it('opens on the actions and the pinned spaces only', () => {
    draw();
    openThroughTheGlobal();

    expect(screen.getByTestId('piju-search-palette-plan')).toBeTruthy();
    expect(screen.getByTestId('piju-search-palette-space:1:2').textContent).toContain('Marketing site');
    expect(screen.queryByTestId('piju-search-palette-space:1:3')).toBeNull();
  });

  it('Return on "Plan" visits /plan', async () => {
    draw();
    openThroughTheGlobal();
    await typeTerm('plan');

    expect(screen.getByTestId('piju-search-palette-plan').getAttribute('aria-selected')).toBe('true');
    act(() => { fireEvent.keyDown(term(), { key: 'Enter' }); });

    expect(visit).toHaveBeenCalledWith('/plan');
    expect(readSearchOverlay().open).toBe(false);
  });

  it('a pinned space visits its own path, and a page that is not Inertia loads whole', () => {
    draw();
    openThroughTheGlobal();
    act(() => { fireEvent.click(screen.getByTestId('piju-search-palette-space:1:2')); });
    expect(visit).toHaveBeenCalledWith('/spaces/2-marketing-site');

    openThroughTheGlobal();
    act(() => { fireEvent.click(screen.getByTestId('piju-search-palette-new-note')); });
    expect(navigated).toEqual(['/notes?new=1']);
  });

  it('New task closes the box and opens quick add', () => {
    const open = vi.fn();
    vi.mocked(quickAdd).mockReturnValue({ open });
    draw();
    openThroughTheGlobal();
    act(() => { fireEvent.click(screen.getByTestId('piju-search-palette-new-task')); });
    act(() => { vi.advanceTimersByTime(1); });

    expect(readSearchOverlay().open).toBe(false);
    expect(open).toHaveBeenCalledOnce();
  });

  it('Switch theme posts the next theme the way the user menu does', () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
    draw();
    openThroughTheGlobal();
    act(() => { fireEvent.click(screen.getByTestId('piju-search-palette-theme')); });

    const form = document.querySelector('form[action="/theme"]') as HTMLFormElement;
    expect(new FormData(form).get('theme')).toBe('dark');
    expect(new FormData(form).get('_token')).toBe('tok');
    expect(submit).toHaveBeenCalledOnce();
    submit.mockRestore();
  });
});
