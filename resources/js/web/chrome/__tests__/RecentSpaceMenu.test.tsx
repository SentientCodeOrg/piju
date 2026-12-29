import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RecentSpaceMenu } from '../RecentSpaceMenu';

it('opens from right click or the keyboard, portals out of the scroller, and hides only on selection', () => {
  const hide = vi.fn();
  const { container } = render(<RecentSpaceMenu label="Hide from recent" onHide={hide}><button>Marketing</button></RecentSpaceMenu>);
  fireEvent.contextMenu(screen.getByText('Marketing'));
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(screen.getByRole('menuitem', { name: 'Hide from recent' })).toBeTruthy();
  expect(hide).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.keyDown(screen.getByText('Marketing'), { key: 'F10', shiftKey: true });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Hide from recent' }));
  expect(hide).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).toBeNull();
});
