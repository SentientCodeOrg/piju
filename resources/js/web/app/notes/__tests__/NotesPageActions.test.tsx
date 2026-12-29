// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { expect, it, vi } from 'vitest';

import { NotesPageActions, type NotesPageActionsProps } from '../NotesPageActions';

const labels = { newNote: 'New note', blankNote: 'Blank note', importFile: 'Import a file…', more: 'More', deleted: 'Deleted notes', select: 'Select', manageTemplates: 'Manage templates…' };

function draw(over: Partial<NotesPageActionsProps> = {}) {
  return render(<NotesPageActions newNoteHref="/notes?new=1" labels={labels} deletedHref="/trash?kind=note" {...over} />);
}

it('opens the New note menu, and Escape or a press outside closes it', () => {
  draw({ onImportFiles: vi.fn(), templates: () => <p>templates-here</p> });

  expect(screen.queryByTestId('notes-new-menu')).toBeNull();
  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  expect(screen.getByTestId('notes-new-menu')).toBeTruthy();
  expect(screen.getByTestId('notes-new-blank').getAttribute('href')).toBe('/notes?new=1');
  expect(screen.getByText('templates-here')).toBeTruthy();

  fireEvent.pointerDown(screen.getByTestId('notes-new-menu'));
  expect(screen.getByTestId('notes-new-menu')).toBeTruthy();

  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId('notes-new-menu')).toBeNull();
  expect(document.activeElement).toBe(screen.getByTestId('notes-new-toggle'));

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.pointerDown(document.body);
  expect(screen.queryByTestId('notes-new-menu')).toBeNull();
});

it('import is a label wrapping the real file input, and choosing files closes the menu', () => {
  const onImportFiles = vi.fn();
  draw({ onImportFiles, importAccept: '.md' });

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  const input = screen.getByTestId('notes-import-input') as HTMLInputElement;
  expect(input.type).toBe('file');
  expect(input.multiple).toBe(true);
  expect(input.accept).toBe('.md');
  expect(input.closest('label')).toBe(screen.getByTestId('notes-import'));

  fireEvent.change(input);
  expect(onImportFiles).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('notes-new-menu')).toBeNull();
});

it('hides New note entirely when there is nowhere to write one', () => {
  draw({ newNoteHref: null, onImportFiles: vi.fn() });

  expect(screen.queryByTestId('notes-new')).toBeNull();
  expect(screen.queryByTestId('notes-new-toggle')).toBeNull();
  expect(screen.getByTestId('notes-more-toggle')).toBeTruthy();
});

it('the ⋯ menu offers Deleted notes, and Select only when the host gives onSelect', () => {
  const { unmount } = draw();

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  expect(screen.getByTestId('notes-deleted').getAttribute('href')).toBe('/trash?kind=note');
  expect(screen.queryByTestId('notes-select')).toBeNull();
  unmount();

  const onSelect = vi.fn();
  draw({ onSelect, deletedHref: null, onOpenDeleted: vi.fn() });
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  expect(screen.getByTestId('notes-deleted').tagName).toBe('BUTTON');
  fireEvent.click(screen.getByTestId('notes-select'));
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('notes-more-menu')).toBeNull();
});

it('the ⋯ menu offers Manage templates… only when the host gives onManageTemplates', () => {
  const { unmount } = draw();
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  expect(screen.queryByTestId('notes-manage-templates')).toBeNull();
  unmount();

  const onManageTemplates = vi.fn();
  draw({ onManageTemplates });
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(screen.getByTestId('notes-manage-templates'));
  expect(onManageTemplates).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('notes-more-menu')).toBeNull();
});

it('a plain click on New note soft-visits through onVisit; a ⌘-click is the browser\'s', () => {
  const onVisit = vi.fn();
  draw({ onVisit });

  fireEvent.click(screen.getByTestId('notes-new'));
  expect(onVisit).toHaveBeenCalledWith('/notes?new=1');

  fireEvent.click(screen.getByTestId('notes-new'), { metaKey: true });
  expect(onVisit).toHaveBeenCalledTimes(1);
});

it('a `#` New note (desktop) is the host\'s even on a ⌘-click — no tab can open it', () => {
  const onVisit = vi.fn();
  draw({ onVisit, newNoteHref: '#compose' });

  fireEvent.click(screen.getByTestId('notes-new'), { metaKey: true });
  expect(onVisit).toHaveBeenCalledWith('#compose');
});
