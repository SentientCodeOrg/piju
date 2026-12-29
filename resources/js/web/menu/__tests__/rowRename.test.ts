/**
 * "Rename" in the row menu — touch has no double-click and no F2, so the menu
 * starts the inline rename the same way F2 does: the title field hears F2.
 */

import { afterEach, expect, it } from 'vitest';

import '../row';

type Win = Window & { TasksMenu: { openMenu: (el: Element, at: { x: number; y: number }) => void } };

const win = window as unknown as Win;
const item = (action: string): HTMLElement | null => document.querySelector(`[data-menu-action="${action}"]`);

function taskRow(canEdit: string, withTitle = true): { row: HTMLElement; title: HTMLInputElement } {
  const row = document.createElement('div');
  row.setAttribute('data-task-row', '');
  row.setAttribute('data-task-id', '9');
  row.setAttribute('data-can-edit', canEdit);
  const cell = document.createElement('div');
  cell.setAttribute('data-mine-task-name-cell', '');
  const title = document.createElement('input');
  title.setAttribute('data-mine-title', '');
  title.readOnly = true;
  if (withTitle) cell.appendChild(title);
  row.appendChild(cell);
  document.body.appendChild(row);
  return { row, title };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

it('offers Rename on an editable row with a read-only title, and hands the title an F2', () => {
  const { row, title } = taskRow('1');
  const heard: string[] = [];
  title.addEventListener('keydown', (event) => heard.push(event.key));

  win.TasksMenu.openMenu(row, { x: 0, y: 0 });
  expect(item('rename')!.textContent).toContain('rename');
  item('rename')!.click();

  expect(heard).toEqual(['F2']);
  expect(document.activeElement).toBe(title);
  expect(document.querySelector('.tasks-menu')).toBeNull();
});

it('offers no Rename to a reader who cannot edit, nor on a row with no renameable title', () => {
  win.TasksMenu.openMenu(taskRow('0').row, { x: 0, y: 0 });
  expect(item('rename')).toBeNull();
  document.body.innerHTML = '';
  win.TasksMenu.openMenu(taskRow('1', false).row, { x: 0, y: 0 });
  expect(item('rename')).toBeNull();
});
