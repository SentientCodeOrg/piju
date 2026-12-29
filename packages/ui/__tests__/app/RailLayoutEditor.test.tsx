/**
 * `RailLayoutEditor` — the "Customise sidebar" list, as props and callbacks.
 * What is asked here is the half a desktop dialog gets for free by mounting it:
 * the arrows stop at the ends, the switch reads which side of the divider a row
 * is on, every row carries the slot a drag follows it by, and the buttons call
 * their callbacks.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RAIL_LAYOUT_DIVIDER, RailLayoutEditor, type RailLayoutEditorProps, type RailLayoutItem } from '../../components/app/chrome/RailLayoutEditor';

const row = (id: string, slot: number): RailLayoutItem => ({ id, slot, label: id.toUpperCase(), icon: `fas fa-${id}` });
const divider = (slot: number): RailLayoutItem => ({ id: RAIL_LAYOUT_DIVIDER, slot, label: 'More', icon: '' });

const ITEMS = [row('notes', 0), row('plan', 1), divider(2), row('focus', 3)];

function draw(over: Partial<RailLayoutEditorProps> = {}): ReturnType<typeof render> {
  return render(
    <RailLayoutEditor
      titleId="t"
      items={ITEMS}
      icon={(glyph) => <i className={glyph} />}
      text={{
        title: 'Customise sidebar',
        fixed: 'Search, Home and My tasks stay at the top.',
        more: 'More',
        inMore: 'In More',
        moveUp: (name) => `Move ${name} up`,
        moveDown: (name) => `Move ${name} down`,
        reset: 'Reset to default',
        save: 'Save',
        cancel: 'Cancel',
      }}
      onMove={() => undefined}
      onToggle={() => undefined}
      onReset={() => undefined}
      onCancel={() => undefined}
      onSave={() => undefined}
      testID="ed"
      {...over}
    />
  );
}

describe('what the editor draws', () => {
  it('names the dialog, every row, the divider and the line about the fixed rows', () => {
    const { container } = draw();

    expect(container.querySelector('#t')?.textContent).toBe('Customise sidebar');
    expect([...container.querySelectorAll('[data-rail-layout-row]')].map((n) => n.textContent?.trim())).toEqual([
      expect.stringContaining('NOTES'),
      expect.stringContaining('PLAN'),
      'More',
      expect.stringContaining('FOCUS'),
    ]);
    expect(screen.getByText('Search, Home and My tasks stay at the top.')).toBeTruthy();
    expect(container.querySelector('[data-rail-layout-divider]')?.getAttribute('data-rail-layout-row')).toBe('2');
  });

  it('numbers each row by its slot, not by where it sits', () => {
    const { container } = draw({ items: [row('plan', 1), row('notes', 0), divider(2)] });

    expect([...container.querySelectorAll('[data-rail-layout-key]')].map((n) => n.getAttribute('data-rail-layout-row'))).toEqual(['1', '0']);
  });

  it('fades the row a drag has in the air', () => {
    const { container } = draw({ draggingSlot: 1 });

    expect(container.querySelector('[data-rail-layout-row="1"]')?.hasAttribute('data-rail-dragging')).toBe(true);
    expect(container.querySelector('[data-rail-layout-row="0"]')?.hasAttribute('data-rail-dragging')).toBe(false);
  });

  it('marks the controls as not a drag, so a press on an arrow stays a press', () => {
    const { container } = draw();

    expect(container.querySelectorAll('[data-rail-layout-key] [data-rail-nodrag]')).toHaveLength(3);
  });
});

describe('the arrows', () => {
  it('are named for the row and stop at the ends of the list', () => {
    draw();

    expect(screen.getByLabelText('Move NOTES up').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByLabelText('Move NOTES down').getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.getByLabelText('Move FOCUS down').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByLabelText('Move FOCUS up').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('call onMove with the key and the direction', () => {
    const onMove = vi.fn();

    draw({ onMove });
    fireEvent.click(screen.getByLabelText('Move PLAN down'));
    fireEvent.click(screen.getByLabelText('Move PLAN up'));
    fireEvent.click(screen.getByLabelText('Move NOTES up'));

    expect(onMove.mock.calls).toEqual([['plan', 1], ['plan', -1]]);
  });

  it('keep focus on the arrow that was pressed, or its opposite when it disables itself', () => {
    const { rerender } = draw();
    const props = (items: RailLayoutItem[]) => ({
      titleId: 't',
      items,
      icon: (glyph: string) => <i className={glyph} />,
      text: {
        title: 'T', fixed: 'F', more: 'More', inMore: 'In More',
        moveUp: (name: string) => `Move ${name} up`, moveDown: (name: string) => `Move ${name} down`,
        reset: 'R', save: 'S', cancel: 'C',
      },
      onMove: () => undefined, onToggle: () => undefined, onReset: () => undefined, onCancel: () => undefined, onSave: () => undefined,
      testID: 'ed',
    });

    // PLAN steps up to the head of the list: its up arrow disables, so focus lands on its down arrow.
    screen.getByLabelText('Move PLAN up').focus();
    fireEvent.click(screen.getByLabelText('Move PLAN up'));
    rerender(<RailLayoutEditor {...props([row('plan', 1), row('notes', 0), divider(2), row('focus', 3)])} />);

    expect(document.activeElement).toBe(screen.getByLabelText('Move PLAN down'));
  });
});

describe('the switch', () => {
  it('is on for a row under the divider, and flipping it calls onToggle with the key', () => {
    const onToggle = vi.fn();
    const { container } = draw({ onToggle });
    const input = (key: string) => container.querySelector<HTMLInputElement>(`[data-testid="ed-more-${key}"] input`)!;

    expect(input('notes').checked).toBe(false);
    expect(input('focus').checked).toBe(true);

    fireEvent.click(input('notes'));
    fireEvent.click(input('focus'));

    expect(onToggle.mock.calls).toEqual([['notes'], ['focus']]);
  });

  it('is named for the row it belongs to', () => {
    draw();

    expect(screen.getAllByRole('switch').map((n) => n.getAttribute('aria-label'))).toEqual([
      'NOTES: In More',
      'PLAN: In More',
      'FOCUS: In More',
    ]);
  });
});

describe('the buttons', () => {
  it('call Reset, Cancel and Save, and wait while a save is in flight', () => {
    const onReset = vi.fn();
    const onCancel = vi.fn();
    const onSave = vi.fn();
    const { rerender } = draw({ onReset, onCancel, onSave });

    fireEvent.click(screen.getByText('Reset to default'));
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('Save'));

    expect([onReset, onCancel, onSave].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1]);

    rerender(
      <RailLayoutEditor
        titleId="t"
        items={ITEMS}
        icon={() => null}
        text={{ title: 'T', fixed: 'F', more: 'More', inMore: 'In More', moveUp: () => 'u', moveDown: () => 'd', reset: 'Reset to default', save: 'Save', cancel: 'Cancel' }}
        busy
        onMove={() => undefined}
        onToggle={() => undefined}
        onReset={onReset}
        onCancel={onCancel}
        onSave={onSave}
        testID="ed"
      />
    );
    fireEvent.click(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('freeze the arrows and the switches too while a save is in flight', () => {
    const onMove = vi.fn();
    const onToggle = vi.fn();
    const { container } = draw({ busy: true, onMove, onToggle });

    fireEvent.click(screen.getByLabelText('Move PLAN down'));
    fireEvent.click(container.querySelector<HTMLInputElement>('[data-testid="ed-more-plan"] input')!);

    expect(screen.getByLabelText('Move PLAN down').getAttribute('aria-disabled')).toBe('true');
    expect(container.querySelector<HTMLInputElement>('[data-testid="ed-more-plan"] input')!.disabled).toBe(true);
    expect([onMove.mock.calls.length, onToggle.mock.calls.length]).toEqual([0, 0]);
  });
});
