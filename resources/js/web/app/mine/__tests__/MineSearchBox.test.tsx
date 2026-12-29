/**
 * `MineSearchBox` — the toolbar search, Tier B (see the component's own top
 * docblock for why). These tests prove: the field never leaves the DOM and
 * never loses its value on collapse (only width/tabIndex change), the
 * open/searching split, the submit/clear paths both go through
 * `mineFilterQuery` with the WHOLE page state rather than a native GET, the
 * `window.TasksSearchBox` seam, and the `MinePickerGroup` coordination.
 *
 * ⚠️ `t()` IS LEFT UNSTUBBED. `web/t.ts`'s own fallback — a miss returns the
 * key — is already deterministic, so every assertion below reads the RAW
 * KEY (`'search'`, `'search_clear'`, `'search_placeholder'`), matching
 * `ListHost.test.tsx`'s own stance: these tests are about DATA FLOW and
 * DOM shape, never about a sentence's exact wording.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

import { MineSearchBox, type MineSearchBoxProps } from '../MineSearchBox';
import { MineSearchField } from '../MineSearchField';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '@piju/ui/components/app/mine/MinePickerGroup';
import type { MineFilters, MineGrouping, MineProps, MineSort } from '../props';

const FILTERS: MineFilters = {
  assignee: null,
  creator: null,
  priority: null,
  kind: null,
  label: null,
  search: null,
  hideDone: false,
  pinned: false,
  held: false,
  due: null,
  created: null,
  modified: null,
  completed: null,
  space: null,
  workspace: null,
  field: null,
  fieldOp: null,
  fieldValue: null,
  fieldType: null,
  fieldIds: [],
};

/** The untouched default — no order picked, matching `TaskSort::MANUAL`'s own empty stack. */
const SORT: MineSort = { key: 'manual', direction: 'asc', sorts: [] };
const GROUPING: MineGrouping = { key: 'section' };

/**
 * Only the common keys `mineFilterKeeps()` reads, plus
 * `calendar` where a test wants it — a full `MineProps` (any one of the
 * four discriminated views) is far more than this component ever touches,
 * so the cast is a deliberate, narrow fixture rather than a real wire
 * response. `view: 'board'` by default because it is the app's own bare
 * view (never named in a `mineFilterQuery` URL) — the "completely
 * untouched state" `reset=1` tests below need every one of
 * view/sort/group/filters at its own default, not merely `search` cleared.
 */
function basePage(overrides: Record<string, unknown> = {}): MineProps {
  return {
    view: 'board',
    scope: 'all',
    sort: SORT,
    filters: FILTERS,
    grouping: GROUPING,
    ...overrides,
  } as unknown as MineProps;
}

function defaultProps(overrides: Partial<MineSearchBoxProps> = {}): MineSearchBoxProps {
  return {
    page: basePage(),
    // `AppScreenProps.url` on `/mine` — what this box built its two URLs from
    // as a literal before the base path became a prop. Every test below that
    // does not say otherwise is asserting the UNCHANGED `/mine` behaviour.
    basePath: '/mine',
    testID: 'search',
    ...overrides,
  };
}

function draw(overrides: Partial<MineSearchBoxProps> = {}) {
  return render(<MineSearchBox {...defaultProps(overrides)} />);
}

beforeEach(() => {
  visit.mockReset();
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).TasksSearchBox;
});

describe('collapsed by default, no search on', () => {
  it('carries tasks-picker tasks-search-box is-collapsible, no is-open, no is-on', () => {
    draw();

    const box = screen.getByTestId('search');

    expect(box.className).toBe('tasks-picker tasks-search-box is-collapsible');
    expect(screen.getByTestId('search-open').className).toBe('tasks-picker-btn tasks-search-open');
  });

  it('the field is IN THE DOM with tabIndex -1 and aria-expanded is false — collapsed, never absent', () => {
    draw();

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    expect(field).toBeTruthy();
    expect(field.tabIndex).toBe(-1);
    expect(screen.getByTestId('search-open').getAttribute('aria-expanded')).toBe('false');
  });

  it('draws no clear ✕ at all', () => {
    draw();

    expect(screen.queryByTestId('search-clear')).toBeNull();
  });

  it('carries data-search-box and data-search-shortcut by default', () => {
    draw();

    const box = screen.getByTestId('search');

    expect(box.getAttribute('data-search-box')).toBe('');
    expect(box.getAttribute('data-search-shortcut')).toBe('');
  });

  it('omits data-search-shortcut when searchShortcut is false', () => {
    draw({ searchShortcut: false });

    expect(screen.getByTestId('search').hasAttribute('data-search-shortcut')).toBe(false);
  });

  it('the field carries maxLength 120 — SpaceFilters::MAX_SEARCH', () => {
    draw();

    expect((screen.getByTestId('search-field') as HTMLInputElement).maxLength).toBe(120);
  });
});

describe('a search that is on — is-open, is-on, the clear ✕, and STAYS OPEN', () => {
  function searchingPage(): MineSearchBoxProps {
    return defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) });
  }

  it('renders open and lit, the field carries the server value, tabIndex 0', () => {
    render(<MineSearchBox {...searchingPage()} />);

    const box = screen.getByTestId('search');
    const field = screen.getByTestId('search-field') as HTMLInputElement;

    expect(box.className).toContain('is-open');
    expect(screen.getByTestId('search-open').className).toContain('is-on');
    expect(field.value).toBe('urgent');
    expect(field.tabIndex).toBe(0);
    expect(screen.getByTestId('search-open').getAttribute('aria-expanded')).toBe('true');
  });

  it('draws the clear ✕, aria-label/title "search_clear" (the js-group key, not root\'s "clear_search")', () => {
    render(<MineSearchBox {...searchingPage()} />);

    const clear = screen.getByTestId('search-clear');

    expect(clear.getAttribute('href')).toContain('/mine');
    expect(clear.getAttribute('aria-label')).toBe('search_clear');
    expect(clear.getAttribute('data-tip')).toBe('search_clear');
  });
});

describe('the icon button — a TOGGLE that a searching box refuses to close', () => {
  it('opens a collapsed, empty box and focuses the field', () => {
    draw();

    fireEvent.click(screen.getByTestId('search-open'));

    const box = screen.getByTestId('search');
    const field = screen.getByTestId('search-field');

    expect(box.className).toContain('is-open');
    expect(document.activeElement).toBe(field);
  });

  it('a SECOND press, still not searching, CLOSES it again', () => {
    draw();

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.click(screen.getByTestId('search-open'));

    expect(screen.getByTestId('search').className).not.toContain('is-open');
  });

  it('never closes while a search is on — re-focuses instead', () => {
    render(<MineSearchBox {...defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) })} />);

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    field.blur();
    expect(document.activeElement).not.toBe(field);

    fireEvent.click(screen.getByTestId('search-open'));

    expect(screen.getByTestId('search').className).toContain('is-open');
    expect(document.activeElement).toBe(field);
  });
});

describe('Escape — reverts to defaultValue, closes only what may close', () => {
  it('reverts typed text and, not searching, closes and refocuses the button', () => {
    draw();

    fireEvent.click(screen.getByTestId('search-open'));

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'xyz' } });
    expect(field.value).toBe('xyz');

    fireEvent.keyDown(field, { key: 'Escape' });

    expect(field.value).toBe(field.defaultValue);
    expect(screen.getByTestId('search').className).not.toContain('is-open');
    expect(document.activeElement).toBe(screen.getByTestId('search-open'));
  });

  it('reverts typed text but does NOT close while a search is on', () => {
    render(<MineSearchBox {...defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) })} />);

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'urgent extra words' } });
    fireEvent.keyDown(field, { key: 'Escape' });

    expect(field.value).toBe('urgent');
    expect(screen.getByTestId('search').className).toContain('is-open');
  });

  it('a key other than Escape does nothing', () => {
    draw();
    fireEvent.click(screen.getByTestId('search-open'));

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'xyz' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(field.value).toBe('xyz');
    expect(screen.getByTestId('search').className).toContain('is-open');
  });
});

describe('blur — only closes an EMPTY, not-searching field, never while focus stays inside', () => {
  it('closes on blur to outside the box when the field is empty and not searching', () => {
    draw();
    fireEvent.click(screen.getByTestId('search-open'));

    const field = screen.getByTestId('search-field');

    fireEvent.blur(field, { relatedTarget: document.body });

    expect(screen.getByTestId('search').className).not.toContain('is-open');
  });

  it('does NOT close when something is typed, even unsubmitted', () => {
    draw();
    fireEvent.click(screen.getByTestId('search-open'));

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'partial' } });
    fireEvent.blur(field, { relatedTarget: document.body });

    expect(screen.getByTestId('search').className).toContain('is-open');
  });

  it('does NOT close when the related target is still inside the wrapper (the submit arrow)', () => {
    draw();
    fireEvent.click(screen.getByTestId('search-open'));

    const field = screen.getByTestId('search-field');
    const submit = screen.getByTestId('search-submit');

    fireEvent.blur(field, { relatedTarget: submit });

    expect(screen.getByTestId('search').className).toContain('is-open');
  });

  it('does NOT close an active search on blur, even when empty', () => {
    render(<MineSearchBox {...defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) })} />);

    const field = screen.getByTestId('search-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field, { relatedTarget: document.body });

    expect(screen.getByTestId('search').className).toContain('is-open');
  });
});

describe('submitting — mineFilterQuery, never a native GET, preserveState/preserveScroll', () => {
  it('visits a URL carrying the typed q AND the page\'s other state (sort/group/scope)', () => {
    draw({
      page: basePage({
        view: 'board',
        scope: 'assigned',
        sort: { key: 'priority', direction: 'desc', sorts: [{ key: 'priority', direction: 'desc' }] },
        grouping: { key: 'assignee' },
      }),
    });

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.change(screen.getByTestId('search-field'), { target: { value: 'launch' } });
    fireEvent.submit(screen.getByTestId('search-form'));

    expect(visit).toHaveBeenCalledTimes(1);
    const [href, options] = visit.mock.calls[0] as [string, Record<string, unknown>];

    // `URLSearchParams` percent-encodes the `:` inside the sort value.
    expect(href).toBe('/mine?scope=assigned&sort=priority%3Adesc&group=assignee&q=launch');
    expect(options).toEqual({ preserveState: true, preserveScroll: true });
  });

  // ─────────────────────────────────────────────────────────────────────
  // ⚠️ THE BASE PATH IS THE PAGE'S, NOT THE `/mine` LITERAL BOTH URLS IN THIS
  // FILE USED TO CARRY. `AppScreenProps.url` is `$request->getPathInfo()` —
  // the PATH the reader arrived by. On `/spaces/{space}` a submit built onto
  // `/mine` would navigate the reader off the board they were searching, and
  // the ✕ would offer to "clear" by leaving.
  // ─────────────────────────────────────────────────────────────────────

  it('submits onto the PAGE\'s own path, keeping the address the reader arrived by', () => {
    draw({ page: basePage({ view: 'list' }), basePath: '/spaces/13-marketing-site' });

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.change(screen.getByTestId('search-field'), { target: { value: 'launch' } });
    fireEvent.submit(screen.getByTestId('search-form'));

    const [href] = visit.mock.calls[0] as [string];

    expect(new URL(href, 'https://example.test').pathname).toBe('/spaces/13-marketing-site');
    expect(href).toContain('q=launch');
  });

  it('the clear ✕ points at that same path', () => {
    draw({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }), basePath: '/spaces/13-marketing-site' });

    const href = screen.getByTestId('search-clear').getAttribute('href') ?? '';

    expect(new URL(href, 'https://example.test').pathname).toBe('/spaces/13-marketing-site');
    expect(href).not.toContain('q=');
  });

  it('board is the bare view — never named in the URL', () => {
    draw({ page: basePage({ view: 'board' }) });

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.change(screen.getByTestId('search-field'), { target: { value: 'x' } });
    fireEvent.submit(screen.getByTestId('search-form'));

    const [href] = visit.mock.calls[0] as [string];

    expect(href).not.toContain('view=');
  });

  it('an every-other-filter-empty submit of an empty query says reset=1 out loud — defect 1', () => {
    draw();

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.submit(screen.getByTestId('search-form'));

    expect(visit).toHaveBeenCalledWith('/mine?reset=1', { preserveState: true, preserveScroll: true });
  });

  it('the calendar\'s own window rides along on a submit from the calendar view', () => {
    draw({
      page: basePage({
        view: 'calendar',
        calendar: { mode: 'week', anchor: '2026-09-14T00:00:00.000000Z', gridStart: '2026-09-07T00:00:00.000000Z', gridEnd: '2026-09-13T00:00:00.000000Z', span: 7, now: null },
      }),
    });

    fireEvent.click(screen.getByTestId('search-open'));
    fireEvent.change(screen.getByTestId('search-field'), { target: { value: 'q1' } });
    fireEvent.submit(screen.getByTestId('search-form'));

    const [href] = visit.mock.calls[0] as [string];

    expect(href).toContain('view=calendar');
    expect(href).toContain('cal=week');
    expect(href).toContain('week=2026-09-07');
  });
});

describe('the clear ✕ — mineFilterQuery WITHOUT q, a plain left click visits, a modified one does not', () => {
  it('visits the href on a plain click, preventing the anchor\'s own navigation', () => {
    draw({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) });

    const clear = screen.getByTestId('search-clear');
    const event = fireEvent.click(clear);

    expect(event).toBe(false); // preventDefault() was called — RTL's fireEvent returns false when defaultPrevented
    expect(visit).toHaveBeenCalledTimes(1);

    const [href, options] = visit.mock.calls[0] as [string, Record<string, unknown>];

    expect(href).not.toContain('q=');
    expect(href).toBe('/mine?reset=1');
    expect(options).toEqual({ preserveState: true, preserveScroll: true });
  });

  it('a ctrl-click is left to the browser — no visit', () => {
    draw({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) });

    fireEvent.click(screen.getByTestId('search-clear'), { ctrlKey: true });

    expect(visit).not.toHaveBeenCalled();
  });
});

describe('window.TasksSearchBox — the shortcuts.js seam', () => {
  it('registers { open, close } on mount', () => {
    draw();

    const seam = (window as unknown as { TasksSearchBox?: { open: () => void; close: () => void } }).TasksSearchBox;

    expect(typeof seam?.open).toBe('function');
    expect(typeof seam?.close).toBe('function');
  });

  it('.open() opens and focuses even when NOT pressed via the icon', () => {
    draw();

    act(() => {
      (window as unknown as { TasksSearchBox: { open: () => void } }).TasksSearchBox.open();
    });

    expect(screen.getByTestId('search').className).toContain('is-open');
    expect(document.activeElement).toBe(screen.getByTestId('search-field'));
  });

  it('.close() collapses an opened-but-not-searching box', () => {
    draw();
    fireEvent.click(screen.getByTestId('search-open'));

    act(() => {
      (window as unknown as { TasksSearchBox: { close: () => void } }).TasksSearchBox.close();
    });

    expect(screen.getByTestId('search').className).not.toContain('is-open');
  });

  it('.close() does nothing while a search is on', () => {
    render(<MineSearchBox {...defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) })} />);

    act(() => {
      (window as unknown as { TasksSearchBox: { close: () => void } }).TasksSearchBox.close();
    });

    expect(screen.getByTestId('search').className).toContain('is-open');
  });

  it('is withdrawn on unmount', () => {
    const drawn = draw();

    drawn.unmount();

    expect((window as unknown as { TasksSearchBox?: unknown }).TasksSearchBox).toBeUndefined();
  });
});

describe('MinePickerGroup — coordinator member tasks-search-box', () => {
  function OtherPicker({ id }: { id: MinePickerId }): React.ReactElement {
    const group = useMinePickerGroup();

    return (
      <button data-testid={`open-${id}`} onClick={() => group?.open(id)}>
        open {id}
      </button>
    );
  }

  function OpenIdProbe(): React.ReactElement {
    const group = useMinePickerGroup();

    return <div data-testid="open-id">{group?.openId ?? 'none'}</div>;
  }

  it('opening the search claims the coordinator, closing every other member "by construction"', () => {
    render(
      <MinePickerGroupProvider>
        <MineSearchBox {...defaultProps()} />
        <OpenIdProbe />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('search-open'));

    expect(screen.getByTestId('open-id').textContent).toBe('tasks-search-box');
  });

  it('another picker opening collapses this box, replacing toolbar-picker.js\'s own close() call', () => {
    render(
      <MinePickerGroupProvider>
        <MineSearchBox {...defaultProps()} />
        <OtherPicker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('search-open'));
    expect(screen.getByTestId('search').className).toContain('is-open');

    fireEvent.click(screen.getByTestId('open-tasks-filters-btn'));

    expect(screen.getByTestId('search').className).not.toContain('is-open');
  });

  it('another picker opening does NOT collapse this box while a search is on', () => {
    render(
      <MinePickerGroupProvider>
        <MineSearchBox {...defaultProps({ page: basePage({ filters: { ...FILTERS, search: 'urgent' } }) })} />
        <OtherPicker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('open-tasks-filters-btn'));

    expect(screen.getByTestId('search').className).toContain('is-open');
  });

  it('renders and behaves identically with NO provider above it — the null fallback', () => {
    // No MinePickerGroupProvider here at all.
    draw();

    fireEvent.click(screen.getByTestId('search-open'));

    expect(screen.getByTestId('search').className).toContain('is-open');
  });
});

describe('MineSearchField — the same box with no Inertia, no PijuT and no page (the desktop)', () => {
  it('hands the typed words to onSearch, the ✕ to onClear, and draws the words it is given', () => {
    const onSearch = vi.fn();
    const onClear = vi.fn();
    render(
      <MineSearchField
        search="urgent"
        clearHref="#clear"
        onSearch={onSearch}
        onClear={onClear}
        words={{ search: 'Cerca', placeholder: 'Cerca…', clear: 'Svuota' }}
        testID="box"
      />,
    );

    const field = screen.getByTestId('box-field') as HTMLInputElement;
    expect(field.value).toBe('urgent');
    expect(field.placeholder).toBe('Cerca…');
    expect(screen.getByTestId('box-open').getAttribute('aria-label')).toBe('Cerca');

    fireEvent.change(field, { target: { value: 'ledger' } });
    fireEvent.submit(screen.getByTestId('box-form'));
    expect(onSearch).toHaveBeenCalledWith('ledger');

    const clear = screen.getByTestId('box-clear');
    expect(clear.getAttribute('aria-label')).toBe('Svuota');
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledWith('#clear');
  });
});
