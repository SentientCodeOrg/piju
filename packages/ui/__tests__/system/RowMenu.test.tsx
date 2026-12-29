/**
 * The ⋯ a `/system` row hangs its verbs off: what it draws closed, what it
 * draws open, and the two ways it closes again.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RowMenu, type RowMenuProps } from '../../components/system/RowMenu';

function props(over: Partial<RowMenuProps> = {}): RowMenuProps {
  return {
    label: 'More actions',
    items: [
      { key: 'suspend', label: 'Suspend', onPress: vi.fn(), testID: 'suspend' },
      { key: 'delete', label: 'Delete account', danger: true, onPress: vi.fn(), testID: 'delete' },
    ],
    open: false,
    onOpen: vi.fn(),
    onClose: vi.fn(),
    testID: 'row-menu',
    ...over,
  };
}

describe('closed', () => {
  it('draws the trigger and none of the items', () => {
    render(<RowMenu {...props()} />);

    expect(screen.getByLabelText('More actions')).toBeTruthy();
    expect(screen.queryByText('Suspend')).toBeNull();
    expect(screen.queryByText('Delete account')).toBeNull();
  });

  it('asks the caller to open it — the state is never its own', () => {
    const onOpen = vi.fn();

    render(<RowMenu {...props({ onOpen })} />);
    fireEvent.click(screen.getByTestId('row-menu-trigger'));

    expect(onOpen).toHaveBeenCalledTimes(1);
    // Still closed: only the caller flipping `open` draws the panel.
    expect(screen.queryByText('Suspend')).toBeNull();
  });
});

describe('open', () => {
  it('draws one menuitem per item, in order', () => {
    render(<RowMenu {...props({ open: true })} />);

    const items = screen.getAllByRole('menuitem');

    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Suspend');
    expect(items[1]?.textContent).toContain('Delete account');
  });

  it('says so on the trigger, for anything reading the tree', () => {
    render(<RowMenu {...props({ open: true })} />);

    expect(screen.getByTestId('row-menu-trigger').getAttribute('aria-expanded')).toBe('true');
  });

  it('closes before it runs the verb', () => {
    const order: string[] = [];
    const onClose = vi.fn(() => order.push('closed'));
    const onPress = vi.fn(() => order.push('pressed'));

    render(
      <RowMenu
        {...props({
          open: true,
          onClose,
          items: [{ key: 'suspend', label: 'Suspend', onPress, testID: 'suspend' }],
        })}
      />
    );

    fireEvent.click(screen.getByTestId('suspend'));

    expect(order).toEqual(['closed', 'pressed']);
  });

  it('closes on the trigger s second press, and on Escape', () => {
    const onClose = vi.fn();

    render(<RowMenu {...props({ open: true, onClose })} />);

    fireEvent.click(screen.getByTestId('row-menu-trigger'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId('row-menu-trigger'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('draws a disabled item, with its reason, and does not run it', () => {
    const onPress = vi.fn();

    render(
      <RowMenu
        {...props({
          open: true,
          items: [
            {
              key: 'delete',
              label: 'Cannot be deleted',
              disabled: true,
              title: 'They have logged time on tasks.',
              onPress,
              testID: 'delete',
            },
          ],
        })}
      />
    );

    expect(screen.getByTitle('They have logged time on tasks.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('delete'));

    expect(onPress).not.toHaveBeenCalled();
  });
});
