/**
 * `SearchView` — the three `state` branches and the results body (grouped
 * task tables, the note list, the file list). It does NOT draw the kind pills
 * or the app-bar chips — `web/app/SearchToolbar.tsx` and the container's own
 * `Chips` (`web/screens/App/Search.tsx`, both already built in this checkout)
 * own those; see this file's own top docblock for the contradiction in the
 * contract that this batch found and resolved against the actual container.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SearchView, type SearchProps, type SearchViewProps } from '../../components/app/SearchView';
import type { ResultRow } from '../../components/app/NoteRow';
import type { TaskRowTask } from '../../components/app/TaskRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(): SearchProps['labels'] {
  return {
    search: 'Search',
    prompt: 'Search across every board you can see.',
    searchPlaceholder: 'Search…',
    searchClear: 'Clear the search',
    clear: 'Clear',
    kindsGroup: 'Filter by kind',
    unassigned: 'Unassigned',
    notesHeading: 'Notes',
    filesHeading: 'Files',
    space: 'Board',
    rowMenu: 'Actions',
  };
}

function task(overrides: Partial<TaskRowTask> = {}): TaskRowTask {
  return {
    id: 1,
    title: 'Ship the report',
    kind: 'task',
    kindLabel: null,
    done: false,
    doneLabel: null,
    labels: [],
    assignee: null,
    due: null,
    canEdit: true,
    ...overrides,
  };
}

function note(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    id: 5,
    kind: 'note',
    kindLabel: 'Note',
    kindGlyph: 'fas fa-note-sticky',
    title: 'Kickoff notes',
    pinned: false,
    second: { text: 'Ship by Friday', glyph: null },
    where: { name: 'Marketing', workspace: null },
    href: '/notes/5/open',
    download: false,
    offers: 'pin postit',
    ...overrides,
  };
}

function file(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    id: 9,
    kind: 'file',
    kindLabel: 'File',
    kindGlyph: 'fas fa-paperclip',
    title: 'invoice.pdf',
    pinned: false,
    second: { text: 'Pay the printer', glyph: 'fas fa-list-check' },
    where: { name: 'Marketing', workspace: null },
    href: '/attachments/9',
    download: true,
    offers: null,
    ...overrides,
  };
}

function baseProps(overrides: Partial<SearchProps> = {}): SearchProps {
  return {
    state: 'prompt',
    chips: { prompt: 'Search across every board you can see.', task: null, note: null, file: null, capped: null },
    kindPills: [
      { kind: 'task', label: 'Tasks', on: true, count: null, href: null },
      { kind: 'note', label: 'Notes', on: true, count: null, href: null },
      { kind: 'file', label: 'Files', on: true, count: null, href: null },
    ],
    kinds: ['task', 'note', 'file'],
    search: { action: '/search', value: '', hidden: [], maxLength: 120, clearHref: null },
    filters: {
      label: 'Filter',
      on: false,
      clearHref: null,
      quick: [],
      controls: [],
      offer: [],
      apply: { action: '/search', hidden: [] },
      labels: { clear: 'Clear', title: 'Filter', quick: 'Quick filters', add: 'Add filter', empty: 'No more filters', remove: 'Remove', closePanel: 'Close' },
    },
    tasks: [],
    taskGroups: [],
    notes: [],
    files: [],
    truncated: { tasks: false, notes: false, files: false },
    empty: null,
    labels: labels(),
    ...overrides,
  };
}

function defaultProps(overrides: Partial<SearchViewProps> = {}): SearchViewProps {
  return {
    props: baseProps(),
    icon,
    onOpenTask: vi.fn(),
    onTaskMenu: vi.fn(),
    onNoteMenu: vi.fn(),
    onVisit: vi.fn(),
    onLeave: vi.fn(),
    ...overrides,
  };
}

function draw(overrides: Partial<SearchViewProps> = {}) {
  return render(<SearchView {...defaultProps()} {...overrides} />);
}

describe('the three state branches', () => {
  it('prompt: draws search-prompt and nothing else', () => {
    const { container } = draw({ props: baseProps({ state: 'prompt' }) });

    expect(screen.getByTestId('search-prompt')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-empty"]')).toBeNull();
    expect(container.querySelector('[data-task-id]')).toBeNull();
  });

  it('empty: draws search-empty with the servers chosen title', () => {
    draw({
      props: baseProps({
        state: 'empty',
        empty: { title: 'Nothing matches “xyz”.', binHref: null, binLabel: null },
      }),
    });

    expect(screen.getByTestId('search-empty')).toBeTruthy();
    expect(screen.getByTestId('search-empty-title').textContent).toBe('Nothing matches “xyz”.');
  });

  it('results: draws neither prompt nor empty, and draws the lists', () => {
    const { container } = draw({
      props: baseProps({
        state: 'results',
        tasks: [task()],
        taskGroups: [{ key: '3', name: 'Marketing', workspace: null, count: 1, taskIds: [1] }],
      }),
    });

    expect(container.querySelector('[data-testid="search-prompt"]')).toBeNull();
    expect(container.querySelector('[data-testid="search-empty"]')).toBeNull();
    expect(screen.getByTestId('search-group-3')).toBeTruthy();
  });

  it('draws no kind pills and no app-bar chip row of its own — SearchToolbar and the container own those', () => {
    const { container } = draw({ props: baseProps({ state: 'results' }) });

    expect(container.querySelector('[data-testid="search-pills"]')).toBeNull();
    expect(container.querySelector('[data-testid^="search-pill-"]')).toBeNull();
    expect(container.querySelector('[data-testid^="search-chip-"]')).toBeNull();
  });
});

describe('the empty states bin hint', () => {
  /**
   * ⚠️ AN `href` AND NOTHING ELSE, WHICH IS A FULL DOCUMENT LOAD — and that is
   * exactly what Blade drew, so it is parity rather than a regression. It also
   * used to carry an `onPress` calling `onLeave` with the same url, and
   * react-native-web never `preventDefault()`s the anchor: both ran.
   */
  it('is a plain link to the bin, carrying the term through, and calls nothing', () => {
    const onLeave = vi.fn();

    const { container } = draw({
      onLeave,
      props: baseProps({
        state: 'empty',
        empty: { title: 'Nothing matches “xyz”.', binHref: '/trash?q=xyz', binLabel: 'search the bin' },
      }),
    });

    const bin = screen.getByTestId('search-empty-bin');

    expect(bin.textContent).toContain('search the bin');
    expect(bin.tagName).toBe('A');
    expect(bin.getAttribute('href')).toBe('/trash?q=xyz');
    expect(container.querySelector('a[href="/trash?q=xyz"]')).toBeTruthy();

    fireEvent.click(bin);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('is absent when binHref is null — a notes/files-only search offers no bin', () => {
    const { container } = draw({
      props: baseProps({
        state: 'empty',
        empty: { title: 'Nothing matches “xyz”.', binHref: null, binLabel: null },
      }),
    });

    expect(container.querySelector('[data-testid="search-empty-bin"]')).toBeNull();
  });
});

describe('task groups', () => {
  it('groups tasks by the given taskIds, keyed and headed by the group, and skips an id not in tasks', () => {
    draw({
      props: baseProps({
        state: 'results',
        tasks: [task({ id: 1, title: 'First' }), task({ id: 2, title: 'Second' })],
        taskGroups: [
          { key: '10', name: 'Design', workspace: 'Acme', count: 2, taskIds: [1, 2, 999] },
        ],
      }),
    });

    const heading = screen.getByTestId('search-group-heading-10');

    expect(heading.textContent).toContain('Design');
    expect(heading.textContent).toContain('Acme');
    expect(heading.textContent).toContain('2');
    expect(screen.getByTestId('search-task-1')).toBeTruthy();
    expect(screen.getByTestId('search-task-2')).toBeTruthy();
  });

  it('a task row press reaches onOpenTask with the whole task', () => {
    const onOpenTask = vi.fn();
    const aTask = task({ id: 4, title: 'Renew the domain' });

    draw({
      onOpenTask,
      props: baseProps({
        state: 'results',
        tasks: [aTask],
        taskGroups: [{ key: '1', name: 'Ops', workspace: null, count: 1, taskIds: [4] }],
      }),
    });

    fireEvent.click(screen.getByTestId('search-task-title-4'));
    expect(onOpenTask).toHaveBeenCalledWith(aTask);
  });
});

describe('notes and files', () => {
  it('draws the notes section only when there are notes, sized and headed', () => {
    const { unmount } = draw({ props: baseProps({ state: 'results' }) });

    expect(screen.queryByTestId('search-notes')).toBeNull();
    unmount();

    draw({ props: baseProps({ state: 'results', notes: [note(), note({ id: 6 })] }) });
    const section = screen.getByTestId('search-notes');

    expect(section.textContent).toContain('Notes');
    expect(section.textContent).toContain('2');
  });

  it('draws the files section only when there are files, sized and headed', () => {
    const { unmount } = draw({ props: baseProps({ state: 'results' }) });

    expect(screen.queryByTestId('search-files')).toBeNull();
    unmount();

    draw({ props: baseProps({ state: 'results', files: [file()] }) });
    const section = screen.getByTestId('search-files');

    expect(section.textContent).toContain('Files');
  });

  it('a note row and a file row are plain anchors — the href is the whole act', () => {
    const { container } = draw({ props: baseProps({ state: 'results', notes: [note()], files: [file()] }) });

    expect(container.querySelector('a[href="/notes/5/open"]')).toBeTruthy();

    const fileAnchor = container.querySelector('a[href="/attachments/9"]') as HTMLAnchorElement;

    expect(fileAnchor).toBeTruthy();
    expect(fileAnchor.hasAttribute('download')).toBe(true);
  });
});

/**
 * ⚠️ THE ROUND THIS FILE EXISTS FOR. No row menu opened anywhere on this page:
 * react-native-web's `PressResponder.onClick` calls `stopPropagation()`
 * unconditionally on every non-disabled `Pressable`, so neither
 * `web/menu/row.ts`'s nor `web/noteMenu.ts`'s document-level listener could hear a
 * press on a Tier A ⋯. The screen hands the id up and the container calls the
 * module's own opener.
 */
describe('the two row menus', () => {
  it('a task ⋯ reaches onTaskMenu with the task id, and does not open the drawer', () => {
    const onTaskMenu = vi.fn();
    const onOpenTask = vi.fn();

    draw({
      onTaskMenu,
      onOpenTask,
      props: baseProps({
        state: 'results',
        tasks: [task({ id: 4 })],
        taskGroups: [{ key: '1', name: 'Ops', workspace: null, count: 1, taskIds: [4] }],
      }),
    });

    fireEvent.click(screen.getByTestId('search-task-menu-4'));
    expect(onTaskMenu).toHaveBeenCalledWith(4);
    expect(onOpenTask).not.toHaveBeenCalled();
  });

  it('a note ⋯ reaches onNoteMenu with the note id', () => {
    const onNoteMenu = vi.fn();

    draw({ onNoteMenu, props: baseProps({ state: 'results', notes: [note({ id: 5 })] }) });

    fireEvent.click(screen.getByTestId('search-row-menu-5'));
    expect(onNoteMenu).toHaveBeenCalledWith(5);
  });

  it('a file row draws no ⋯ at all, so nothing can be pressed there', () => {
    const { container } = draw({ props: baseProps({ state: 'results', files: [file({ id: 9 })] }) });

    expect(container.querySelector('[data-testid="search-row-menu-9"]')).toBeNull();
    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
  });
});

it('leaves the capped-results notice to the web toolbar chips', () => {
  draw({ props: baseProps({
    state: 'results', notes: [note()],
    chips: { prompt: null, task: null, note: '1 note', file: null, capped: 'First 100 results' },
  }) });
  expect(screen.getByText('Kickoff notes')).toBeTruthy();
  expect(screen.queryByText('First 100 results')).toBeNull();
  expect(screen.queryByTestId('search-capped')).toBeNull();
});
