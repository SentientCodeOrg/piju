/**
 * Reading My Tasks' shared list (`MineListView` → `MineListRow`) the way a
 * reader does: each group's heading, count and row titles, in drawn order.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

/** An editable row's title is its input's value; a read-only row's is its text. */
export function rowTitles(root: ParentNode = document): string[] {
  return [...root.querySelectorAll('[data-testid^="mine-row-title-"]')].map(node => (node instanceof HTMLInputElement ? node.value : node.textContent ?? ''));
}

export function listGroups(): { name: string; count: string; titles: string[] }[] {
  return [...document.querySelectorAll<HTMLElement>('[role="rowgroup"]')].map(group => {
    const key = (group.getAttribute('data-testid') ?? '').replace('mine-list-group-', '');
    const head = within(group).getByTestId(`mine-list-group-head-${key}`);
    const count = within(head).queryByTestId(`mine-list-group-head-${key}-count`)?.textContent ?? '';
    const text = head.textContent ?? '';
    // A section this reader may rename draws its name in a field (3c) — the value is the name.
    const field = within(head).queryByTestId(`mine-list-group-head-${key}-name-field`) as HTMLInputElement | null;
    return { name: field?.value ?? text.slice(0, text.length - count.length), count, titles: rowTitles(group) };
  });
}

export const groupNames = (): string[] => listGroups().map(group => group.name);

/** Waits until a group with this heading is drawn. */
export async function findGroup(name: string): Promise<void> {
  await waitFor(() => expect(groupNames()).toContain(name));
}

/** The row itself — the focusable node that carries `data-task-row`. */
export const taskRow = (id: number): HTMLElement => screen.getByTestId(`mine-row-row-${id}`);
