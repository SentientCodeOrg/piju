import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
// A host that exposes the props jsdom cannot raise itself: a hold (contextmenu) and a screen-reader action (dblclick).
vi.mock('../index', async (original) => ({
  ...await original<typeof import('../index')>(),
  Pressable: (p: any) => <button aria-pressed={p['aria-pressed']} data-actions={JSON.stringify(p.accessibilityActions ?? null)}
    onClick={() => p.onPress?.()} onContextMenu={() => p.onLongPress?.()} onDoubleClick={() => p.onAccessibilityAction?.('rename')}>{p.children}</button>,
}));
import { SectionChoices } from '../components/app/boards/SectionChoices';

afterEach(cleanup);
it('keeps null and numbered selection, counts and the done marker in a horizontal host', () => {
  const onSelect = vi.fn();
  render(<SectionChoices<number | null> wrap={false} selected={0} onSelect={onSelect}
    choices={[{ key: null, label: 'Unfiled', count: 2 }, { key: 0, label: 'Done', count: 3, leading: <span data-testid="done">✓</span> }]} />);
  expect(screen.getByTestId('done')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Done.*3/ }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /Unfiled.*2/ }));
  expect(onSelect).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByRole('button', { name: /Done.*3/ }));
  expect(onSelect).toHaveBeenCalledWith(0);
});

it('holds, names its screen-reader actions, runs the chosen one and draws a trailing control', () => {
  const onLongPress = vi.fn(), run = vi.fn();
  render(<SectionChoices<number | null> selected={1} onSelect={() => {}} onLongPress={onLongPress}
    actions={(key) => key === null ? [] : [{ name: 'rename', label: 'Rename', run: () => run(key) }]}
    trailing={<span data-testid="plus">+</span>}
    choices={[{ key: null, label: 'Unfiled' }, { key: 1, label: 'Doing' }]} />);
  fireEvent.contextMenu(screen.getByText('Doing'));
  expect(onLongPress).toHaveBeenCalledWith(1);
  expect(screen.getByText('Unfiled').closest('button')!.dataset.actions).toBe('null');
  expect(screen.getByText('Doing').closest('button')!.dataset.actions).toBe('[{"name":"rename","label":"Rename"}]');
  fireEvent.doubleClick(screen.getByText('Doing'));
  expect(run).toHaveBeenCalledWith(1);
  expect(screen.getByTestId('plus')).toBeTruthy();
});
