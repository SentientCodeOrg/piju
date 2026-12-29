/**
 * The bits of the Search screen the server cannot decide, and every one of
 * them lives in what happens AFTER a press — which is exactly where page 5's
 * three page-breaking defects survived 250 green tests and a full screenshot
 * set.
 *
 * That a task row press opens the drawer through the SEAM, once, and never
 * navigates; that the panel is shut when this screen goes away, because
 * nothing that owns the panel — `TaskPanelHost.tsx` included — has any idea
 * one particular screen among several has gone (`task-drawer.js` had no idea
 * either, before round 5 deleted it; this screen calls `closeDrawer()` itself,
 * in a `useLayoutEffect` cleanup); that a drawer
 * write announcing a task ON this page schedules exactly one debounced
 * `router.visit`, that two writes inside the window still make one, and that a
 * write announcing a task that is NOT on the page schedules none; that a note
 * or file row is handed down as a bare `href` and the container intercepts
 * neither, while a kind pill, the ✕ and a filter change are Inertia visits;
 * that the pill row is a SIBLING of the toolbar; that a filter change is one
 * visit carrying the panel's own hidden bag plus what changed; and that the
 * app bar's chips are joined with the bar's `·` while the truncation warning
 * is drawn `<strong>`, as Blade drew it.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Files.test.tsx`
 * and `Activity.test.tsx` do — `AppBarPage` portals into them.
 *
 * ⚠️ `SearchView`, `SearchToolbar` AND `SearchFilters` ARE STUBS HERE, and
 * deliberately, unlike `Files.test.tsx`'s real `FilesView`. Each has its own
 * test file (pages 6b and 6c) where its own markup contract is asserted —
 * `TaskRow.test.tsx` is where `data-task-id`/`data-can-edit`/no-class is
 * proved, because that contract is about the DOM those components emit. What
 * is proved HERE is the wiring: which callback reaches which transport, and
 * what this container does with an event no component raises.
 *
 * ⚠️ `openDrawer` IS ASYNC AND THE ASSERTION IS THAT IT WAS CALLED, not that
 * the panel opened. The awaiting is the seam's — see its docblock on why a
 * fire-and-forget there is a first-click no-op nobody would notice.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const { openDrawer, closeDrawer, openRowMenu, openNoteMenu } = vi.hoisted(() => ({
  openDrawer: vi.fn(() => Promise.resolve()),
  closeDrawer: vi.fn(),
  openRowMenu: vi.fn(),
  openNoteMenu: vi.fn(),
}));

vi.mock('../../../seams', () => ({ openDrawer, closeDrawer, openRowMenu, openNoteMenu, flash: vi.fn() }));

/**
 * ⚠️ THE NOTE ROW AND THE BIN HINT ARE ANCHORS IN THIS STUB, NOT BUTTONS, and
 * that is the fixer round's own point. Both are real `<a href>`s in the view
 * (`Pressable href`), react-native-web never `preventDefault()`s that anchor,
 * and the container used to pair each with a callback that ALSO navigated —
 * so a file downloaded twice and a ⌘-click took the tab the reader was on
 * along with the new one. `onOpenRow` is gone from the container; what this
 * stub proves is that the href travels down untouched and that no press on
 * either one reaches Inertia.
 */
vi.mock('@piju/ui/components/app/index', () => ({
  SearchView: (props: {
    props: {
      state: string;
      tasks: Array<{ id: number }>;
      notes: Array<{ id: number; href: string }>;
      empty: { binHref: string | null } | null;
    };
    onOpenTask: (task: { id: number }) => void;
    onOpenRow?: (row: { id: number; href: string }) => void;
    onTaskMenu: (id: number) => void;
    onNoteMenu: (id: number) => void;
    onVisit: (href: string) => void;
    onLeave: (href: string) => void;
  }) => (
    <div
      data-testid="search-view-stub"
      data-state={props.props.state}
      data-has-open-row={props.onOpenRow === undefined ? 'no' : 'yes'}
    >
      {props.props.tasks.map((task) => (
        <button key={task.id} type="button" data-testid={`stub-task-${task.id}`} onClick={() => props.onOpenTask(task)}>
          task
        </button>
      ))}
      {props.props.tasks.map((task) => (
        <button
          key={`menu-${task.id}`}
          type="button"
          data-testid={`stub-task-menu-${task.id}`}
          onClick={() => props.onTaskMenu(task.id)}
        >
          task ⋯
        </button>
      ))}
      {props.props.notes.map((row) => (
        <a key={row.id} href={row.href} data-testid={`stub-note-${row.id}`}>
          note
        </a>
      ))}
      {props.props.notes.map((row) => (
        <button key={`menu-${row.id}`} type="button" data-testid={`stub-note-menu-${row.id}`} onClick={() => props.onNoteMenu(row.id)}>
          note ⋯
        </button>
      ))}
      <button type="button" data-testid="stub-pill" onClick={() => props.onVisit('/search?q=led&kinds=note')}>
        pill
      </button>
      {props.props.empty?.binHref != null && (
        <a href={props.props.empty.binHref} data-testid="stub-bin">
          bin
        </a>
      )}
      <button type="button" data-testid="stub-leave" onClick={() => props.onLeave('/trash?q=led')}>
        leave
      </button>
    </div>
  ),
}));

/**
 * ⚠️ TWO EXPORTS, BECAUSE BLADE DREW TWO SIBLINGS. `SearchKindPills` is not
 * part of the toolbar: `search.blade.php` closes `.tasks-toolbar` and draws
 * the pill row after it. Stubbing them separately is what lets the frame test
 * below assert WHERE the container puts each one.
 */
vi.mock('../../../app/SearchToolbar', () => ({
  SearchToolbar: (props: {
    search: { value: string };
    onSearch: (value: string) => void;
    onVisit: (href: string) => void;
  }) => (
    <div data-testid="search-toolbar-stub" data-value={props.search.value}>
      <button type="button" data-testid="stub-clear" onClick={() => props.onVisit('/search')}>
        clear
      </button>
      <button type="button" data-testid="stub-submit" onClick={() => props.onSearch('Quartzine')}>
        submit
      </button>
    </div>
  ),
  SearchKindPills: (props: { pills: Array<{ kind: string }> | null; label: string; onVisit: (href: string) => void }) =>
    props.pills === null ? null : (
      <div data-testid="search-pills-stub" data-pills={String(props.pills.length)} data-label={props.label}>
        <button type="button" data-testid="stub-kind-pill" onClick={() => props.onVisit('/search?q=led&kinds=note')}>
          pill
        </button>
      </div>
    ),
}));

vi.mock('../../../app/SearchFilters', () => ({
  SearchFilters: (props: {
    filters: { label: string };
    onVisit: (href: string) => void;
    onApply: (changed: Record<string, string>) => void;
  }) => (
    <div data-testid="search-filters-stub" data-label={props.filters.label}>
      <button type="button" data-testid="stub-apply" onClick={() => props.onApply({ priority: 'high' })}>
        apply
      </button>
      <button type="button" data-testid="stub-quick" onClick={() => props.onVisit('/search?q=led&done=hide')}>
        quick
      </button>
    </div>
  ),
}));

import Search from '../Search';

/** One task, shaped as `TaskRowTask` where this file needs a field and no further. */
function task(id: number, title: string): Record<string, unknown> {
  return {
    id,
    title,
    kind: 'task',
    kindLabel: null,
    done: false,
    doneLabel: null,
    labels: [],
    assignee: null,
    due: null,
    canEdit: true,
  };
}

function props(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'Search',
    url: '/search',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    state: 'results',
    chips: { prompt: null, task: '8 tasks', note: '2 notes', file: '3 files', capped: null },
    kindPills: [
      { kind: 'task', label: 'Tasks', on: true, count: 8, href: null },
      { kind: 'note', label: 'Notes', on: true, count: 2, href: '/search?q=Ledger&kinds=note' },
      { kind: 'file', label: 'Files', on: true, count: 3, href: '/search?q=Ledger&kinds=file' },
    ],
    kinds: ['task', 'note', 'file'],
    search: {
      action: '/search',
      value: 'Ledger',
      hidden: [{ name: 'kinds', value: 'task' }],
      maxLength: 120,
      clearHref: '/search?kinds=task',
    },
    filters: {
      label: 'Filter',
      on: false,
      clearHref: null,
      quick: [],
      controls: [],
      offer: [],
      apply: { action: '/search', hidden: [{ name: 'q', value: 'Ledger' }, { name: 'kinds', value: 'task' }] },
      labels: {},
    },
    tasks: [task(11, 'Ledger reconciliation'), task(12, 'Ledger export')],
    taskGroups: [],
    notes: [{ id: 21, kind: 'note', href: '/notes/21/open' }],
    files: [],
    truncated: { tasks: false, notes: false, files: false },
    empty: null,
    labels: { search: 'Search', kindsGroup: 'Filter by kind' },
    ...over,
  };
}

/**
 * The screen, with those props.
 *
 * ⚠️ ONE CAST, IN ONE PLACE. `props()` above is a hand-built fixture typed
 * `Record<string, unknown>` rather than as `SearchProps`, because half of what
 * this file needs from a row (`kind`, `labels`, `due`) is irrelevant to
 * anything asserted here and a fully-typed fixture would be twenty fields of
 * noise per test. The cast is the seam between the two, and it is deliberately
 * not repeated at every call site.
 */
function view(over: Record<string, unknown> = {}): React.ReactElement {
  return <Search {...(props(over) as unknown as React.ComponentProps<typeof Search>)} />;
}

/** The event `task-drawer.js:5662` dispatches after every write, verbatim. */
function announce(id: unknown): void {
  document.dispatchEvent(new CustomEvent('tasks:task-updated', { detail: { id, done: false, dueDate: '' } }));
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  visit.mockClear();
  openDrawer.mockClear();
  closeDrawer.mockClear();
  openRowMenu.mockClear();
  openNoteMenu.mockClear();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, href: 'http://localhost/search?q=Ledger', assign: vi.fn() },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Search — the drawer bridge', () => {
  it('opens the drawer through the seam, once, and never navigates', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-task-11'));

    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(openDrawer).toHaveBeenCalledWith(11);
    expect(visit).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('shuts the panel when the screen goes away', () => {
    const mounted = render(view());

    expect(closeDrawer).not.toHaveBeenCalled();

    mounted.unmount();

    expect(closeDrawer).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚠️ THE ROW MENUS, AND THE MEASURING IS THE CONTAINER'S HALF. A Tier A row
 * hands up an id and nothing else — it may not touch a DOM node — while both
 * vanilla menus want an element and a point. `web/menu/row.ts` and
 * `web/noteMenu.ts:1031` each open at the ⋯'s own box, `left` and `bottom + 4`;
 * this is that arithmetic, against the attributes the modules themselves
 * resolve by.
 */
describe('Search — the bridge to the vanilla row menus', () => {
  /** A row as `TaskRow` draws it: the ⋯ inside the node carrying `data-task-id`. */
  function taskRowNode(id: number, box: Partial<DOMRect>): HTMLElement {
    const row = document.createElement('div');
    row.setAttribute('data-task-id', String(id));

    const dots = document.createElement('button');
    dots.setAttribute('data-row-menu', '');
    dots.setAttribute('data-row-menu-for', String(id));
    dots.getBoundingClientRect = () => ({ left: 0, bottom: 0, ...box }) as DOMRect;

    row.appendChild(dots);
    document.body.appendChild(row);

    return row;
  }

  /** A row as `NoteRow` draws it: `[data-note-menu-open]` inside `[data-note-row]`. */
  function noteRowNode(id: number, box: Partial<DOMRect>): HTMLElement {
    const row = document.createElement('div');
    row.setAttribute('data-note-row', String(id));

    const dots = document.createElement('button');
    dots.setAttribute('data-note-menu-open', '');
    dots.getBoundingClientRect = () => ({ left: 0, bottom: 0, ...box }) as DOMRect;

    row.appendChild(dots);
    document.body.appendChild(row);

    return row;
  }

  it('opens the task menu on the row the ⋯ belongs to, at the module’s own point', () => {
    const row = taskRowNode(11, { left: 40, bottom: 96 });

    render(view());

    fireEvent.click(screen.getByTestId('stub-task-menu-11'));

    expect(openRowMenu).toHaveBeenCalledTimes(1);
    expect(openRowMenu).toHaveBeenCalledWith(row, { x: 40, y: 100 });
  });

  it('opens the note menu the same way, with the module’s own three arguments', () => {
    const row = noteRowNode(21, { left: 12, bottom: 200 });

    render(view());

    fireEvent.click(screen.getByTestId('stub-note-menu-21'));

    expect(openNoteMenu).toHaveBeenCalledTimes(1);
    expect(openNoteMenu).toHaveBeenCalledWith(row, 12, 204);
  });

  it('does nothing at all when the row is not in the document', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-task-menu-11'));
    fireEvent.click(screen.getByTestId('stub-note-menu-21'));

    expect(openRowMenu).not.toHaveBeenCalled();
    expect(openNoteMenu).not.toHaveBeenCalled();
  });
});

describe('Search — what a drawer write does to the results', () => {
  it('re-asks once, after the window, for a task that is on the page', () => {
    vi.useFakeTimers();

    render(view());

    announce(12);

    expect(visit).not.toHaveBeenCalled();

    // ⚠️ 120 ms, `home-live.js:73`'s own window — see `REASK_AFTER_MS`.
    vi.advanceTimersByTime(119);

    expect(visit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2);

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith('http://localhost/search?q=Ledger', {
      only: ['tasks', 'taskGroups', 'notes', 'files', 'chips', 'truncated', 'kindPills', 'state', 'empty'],
      preserveState: true,
      preserveScroll: true,
      preserveUrl: true,
    });
  });

  it('coalesces two writes inside the window into one visit', () => {
    vi.useFakeTimers();

    render(view());

    announce(11);
    vi.advanceTimersByTime(60);
    announce(12);
    vi.advanceTimersByTime(500);

    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('does not let a second write push the first one’s answer back', () => {
    // ⚠️ FIRST-EVENT-WINS, `home-live.js`'s own shape. A trailing debounce
    // would still be waiting here — 60ms in, restarted, 120 to go — and a
    // reader typing steadily in the drawer would never see the rows re-asked.
    vi.useFakeTimers();

    render(view());

    announce(11);
    vi.advanceTimersByTime(60);
    announce(12);
    vi.advanceTimersByTime(60);

    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('asks again for a write that lands after the window has closed', () => {
    vi.useFakeTimers();

    render(view());

    announce(11);
    vi.advanceTimersByTime(200);
    announce(12);
    vi.advanceTimersByTime(200);

    expect(visit).toHaveBeenCalledTimes(2);
  });

  it('says nothing for a task that is not on the page', () => {
    vi.useFakeTimers();

    render(view());

    // The quick-add dialog makes a task and asks for the panel over whatever
    // screen the reader is on; this search cannot contain it.
    announce(9999);
    vi.advanceTimersByTime(500);

    expect(visit).not.toHaveBeenCalled();
  });

  it('says nothing for an event carrying no id at all', () => {
    vi.useFakeTimers();

    render(view());

    announce(undefined);
    announce('not a number');
    vi.advanceTimersByTime(500);

    expect(visit).not.toHaveBeenCalled();
  });

  it('drops a pending re-ask when the screen goes away', () => {
    vi.useFakeTimers();

    const mounted = render(view());

    announce(11);
    mounted.unmount();
    vi.advanceTimersByTime(500);

    expect(visit).not.toHaveBeenCalled();
  });

  it('stops listening once the screen has gone', () => {
    vi.useFakeTimers();

    render(view()).unmount();

    announce(11);
    vi.advanceTimersByTime(500);

    expect(visit).not.toHaveBeenCalled();
  });
});

describe('Search — which transport each destination takes', () => {
  /**
   * ⚠️ REWRITTEN THIS ROUND, AND THE OLD SHAPE WAS THE BUG. This test used to
   * press a note row and assert `window.location.assign('/notes/21/open')`,
   * which is what the container's `onOpenRow` did — ON TOP OF the anchor the
   * row already is. react-native-web never `preventDefault()`s a `Pressable`'s
   * `href`, so both ran: a FILE row downloaded twice (`invoice.pdf` and
   * `invoice (1).pdf`, two audit rows), and a ⌘-click opened the new tab and
   * ALSO took the tab the reader was on to the same place — confirmed in a
   * browser. The callback half is gone; the row's own `href` is the whole
   * transport, and the container's only job is to hand it down untouched.
   */
  it('gives a note row no open callback at all — the row is its own <a href>', () => {
    render(view());

    expect(screen.getByTestId('search-view-stub').getAttribute('data-has-open-row')).toBe('no');

    const row = screen.getByTestId('stub-note-21');

    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe('/notes/21/open');

    fireEvent.click(row);

    expect(visit).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE BIN IS A PLAIN LINK AND THEREFORE A FULL DOCUMENT LOAD, and that
   * is PARITY, not a regression: `/trash` is Blade and `search.blade.php`'s
   * own hint was an `<a href>` too. What must not happen is the container
   * intercepting it — the `onPress` that used to sit beside the `href` ran a
   * second navigation of its own.
   */
  it('hands the bin hint down as a bare href and never intercepts it', () => {
    render(view({ state: 'empty', empty: { binHref: '/trash?q=led', binLabel: '…or search the bin' } }));

    const bin = screen.getByTestId('stub-bin');

    expect(bin.tagName).toBe('A');
    expect(bin.getAttribute('href')).toBe('/trash?q=led');

    fireEvent.click(bin);

    expect(visit).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  /**
   * The Blade transport itself, which is still the container's to supply: a
   * `window.location.assign`, never `router.visit`. `@inertiajs/core@3.7.0`
   * answers a plain 200 with no `X-Inertia` header by opening
   * `#inertia-error-dialog` over the page the reader was on — page 5 shipped
   * exactly that.
   */
  it('leaves rather than visits for a Blade destination', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-leave'));

    expect(window.location.assign).toHaveBeenCalledWith('/trash?q=led');
    expect(visit).not.toHaveBeenCalled();
  });

  it('visits a kind pill, keeping the state so an open panel stays open', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-kind-pill'));

    expect(visit).toHaveBeenCalledWith('/search?q=led&kinds=note', { preserveState: true, preserveScroll: true });
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('submits the field as one visit carrying every other filter', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-submit'));

    expect(visit).toHaveBeenCalledWith('/search', {
      data: { kinds: 'task', q: 'Quartzine' },
      preserveState: true,
      preserveScroll: true,
    });
  });

  it('visits the toolbar’s ✕ the same way', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-clear'));

    expect(visit).toHaveBeenCalledWith('/search', { preserveState: true, preserveScroll: true });
  });
});

describe('Search — the filter panel’s one apply', () => {
  it('sends the panel’s own hidden bag plus what changed, as data', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-apply'));

    expect(visit).toHaveBeenCalledWith('/search', {
      data: { q: 'Ledger', kinds: 'task', priority: 'high' },
      preserveState: true,
      preserveScroll: true,
    });
  });

  it('lets a quick chip keep its own href', () => {
    render(view());

    fireEvent.click(screen.getByTestId('stub-quick'));

    expect(visit).toHaveBeenCalledWith('/search?q=led&done=hide', { preserveState: true, preserveScroll: true });
  });
});

describe('Search — the app bar’s chips', () => {
  it('joins the said ones with the bar’s own separator', () => {
    render(view());

    const lead = document.getElementById('app-bar-page') as HTMLElement;

    expect(screen.getByTestId('search-chip-task').textContent).toBe('8 tasks');
    expect(screen.getByTestId('search-chip-note').textContent).toBe('2 notes');
    expect(screen.getByTestId('search-chip-file').textContent).toBe('3 files');
    // Three chips, two separators — never a leading or trailing one.
    expect(lead.querySelectorAll('.dot')).toHaveLength(2);
  });

  it('draws the prompt alone before anything has been typed', () => {
    render(
      view({
        state: 'prompt',
        chips: { prompt: 'Type something to search…', task: null, note: null, file: null, capped: null },
      })
    );

    expect(screen.getByTestId('search-chip-prompt').textContent).toBe('Type something to search…');
    expect(screen.queryByTestId('search-chip-task')).toBeNull();
    expect((document.getElementById('app-bar-page') as HTMLElement).querySelectorAll('.dot')).toHaveLength(0);
  });

  it('says the cap out loud, and in bold, as Blade did', () => {
    render(
      view({
        chips: { prompt: null, task: '100 tasks', note: null, file: null, capped: 'showing the first 100' },
      })
    );

    const capped = screen.getByTestId('search-chip-capped');

    expect(capped.tagName).toBe('STRONG');
    expect(capped.textContent).toBe('showing the first 100');
    expect((document.getElementById('app-bar-page') as HTMLElement).querySelectorAll('.dot')).toHaveLength(1);
  });
});

describe('Search — the frame', () => {
  it('draws the pane the shell hands the gutter and the scroll to', () => {
    render(view());

    const surface = screen.getByTestId('search-surface');

    expect(surface.className).toContain('tasks-shell--page');
    expect(surface.querySelector('.tasks-toolbar--search')).not.toBeNull();
    expect(surface.querySelector('.tasks-toolbar-break')).not.toBeNull();

    const pane = surface.querySelector('.tasks-pane');

    expect(pane).not.toBeNull();
    expect(pane?.querySelector('[data-testid="search-view-stub"]')).not.toBeNull();
  });

  /**
   * ⚠️ THE PILL ROW IS A SIBLING OF THE TOOLBAR, NOT A CHILD OF IT, and this
   * is the assertion that keeps it there. `search.blade.php` closes
   * `.tasks-toolbar` at `:171` and draws `.tasks-search-pills--page` at
   * `:187-227`, outside. Rendered inside, the row is an ordinary flex item of
   * a `flex-wrap: wrap; justify-content: flex-end` box with no `order` — i.e.
   * `0`, the same slot as the search form and ahead of both the filter button
   * (`order: 4`) and the rule (`order: 10`). Measured against
   * `measure6-blade.json` at 1280: Blade drew it full width (`w 966.8`) on its
   * own line under the rule (`top 130.4`); inside the toolbar it came out
   * right-aligned on the first line at ~200px, and at 375 it landed on line 2
   * beside the filter button. A second `.tasks-toolbar-break` cannot fix that
   * — the break is `order: 10` and the pills are `order: 0`.
   */
  it('puts the pill row between the toolbar and the pane, never inside the toolbar', () => {
    render(view());

    const surface = screen.getByTestId('search-surface');
    const toolbar = surface.querySelector('.tasks-toolbar--search') as HTMLElement;
    const pills = screen.getByTestId('search-pills-stub');

    expect(toolbar.contains(pills)).toBe(false);
    expect(pills.parentElement).toBe(toolbar.parentElement);

    const order = Array.from(surface.children);
    expect(order.indexOf(toolbar)).toBeLessThan(order.indexOf(pills));
    expect(order.indexOf(pills)).toBeLessThan(order.indexOf(surface.querySelector('.tasks-pane') as HTMLElement));
  });
});

describe('Search — the kind pills', () => {
  it('hands the row all three once a term has been typed, with the group label', () => {
    render(view());

    const pills = screen.getByTestId('search-pills-stub');

    expect(pills.getAttribute('data-pills')).toBe('3');
    expect(pills.getAttribute('data-label')).toBe('Filter by kind');
  });

  it('draws none at all before anything has been typed', () => {
    // ⚠️ THE SERVER STILL SENDS ALL THREE — the gate is `state`, not an empty
    // list, and never `search.value === ''` read in the browser.
    render(view({ state: 'prompt' }));

    expect(screen.queryByTestId('search-pills-stub')).toBeNull();
  });
});
