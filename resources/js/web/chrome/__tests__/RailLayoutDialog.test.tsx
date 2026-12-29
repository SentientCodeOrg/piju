/**
 * "Customise sidebar": the frame around the editor — the draft, the arrows that
 * cross the divider, the switch, a drag with real pointer events, Reset, and
 * what Save hands the host.
 *
 * ⚠️ THE DRAG IS THE REAL PATH. `elementFromPoint` is stubbed because jsdom has
 * none and the handler leans on it (with the pointer captured every move
 * reports the row picked up); everything else — the 5px threshold, the pointer
 * stream on `window`, the drop becoming the draft — is the code that ships.
 */

import { act, fireEvent, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RAIL_CUSTOMISE } from '../../contextMenu';
import { RailLayoutDialog, type RailLayoutDialogProps, useRailCustomise } from '../RailLayoutDialog';

const ROWS = [
  { key: 'notes', label: 'Notes', icon: 'fas fa-note' },
  { key: 'spaces', label: 'Spaces', icon: 'fas fa-table' },
  { key: 'plan', label: 'Plan my day', icon: 'fas fa-hourglass' },
  { key: 'focus', label: 'Focus', icon: 'fas fa-dot' },
  { key: 'habits', label: 'Habits', icon: 'fas fa-fire' },
];
const DEFAULT = { order: ['notes', 'spaces', 'plan', 'focus', 'habits'], more: ['focus', 'habits'] };

function draw(over: Partial<RailLayoutDialogProps> = {}): { onSave: ReturnType<typeof vi.fn>; onClose: ReturnType<typeof vi.fn> } {
  const onSave = vi.fn(async () => undefined);
  const onClose = vi.fn();

  render(<RailLayoutDialog rows={ROWS} layout={DEFAULT} defaults={DEFAULT} onSave={onSave} onClose={onClose} {...over} />);

  return { onSave, onClose };
}

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-rail-layout-row]')];

/** The list as drawn: keys, with `|` for the divider. */
const drawn = (): string[] =>
  rows().map((row) => (row.hasAttribute('data-rail-layout-divider') ? '|' : (row.dataset.railLayoutKey as string)));

const byKey = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-rail-layout-key="${key}"]`)!;
const flip = (key: string): void => {
  fireEvent.click(document.querySelector(`[data-testid="rail-layout-more-${key}"] input`)!);
};
const press = (id: string): void => {
  fireEvent.click(document.querySelector(`[data-testid="rail-layout-${id}"]`)!);
};

function move(clientY: number): void {
  act(() => {
    window.dispatchEvent(Object.assign(new MouseEvent('pointermove', { bubbles: true, clientY, buttons: 1 }), { pointerId: 1 }));
  });
}

function release(): void {
  act(() => {
    window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true }), { pointerId: 1 }));
  });
  // The click a release produces is swallowed once; firing it disarms the listener.
  fireEvent.click(document.body);
}

afterEach(() => {
  delete (document as unknown as Record<string, unknown>).elementFromPoint;
});

describe('what the dialog opens as', () => {
  it('draws the rows on top, the divider, then the rows in More', () => {
    draw();

    expect(drawn()).toEqual(['notes', 'spaces', 'plan', '|', 'focus', 'habits']);
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe('rail-layout-title');
  });

  it('opens a saved arrangement as saved, and drops a key it has no row for', () => {
    draw({ layout: { order: ['plan', 'ghost', 'notes', 'focus'], more: ['notes', 'ghost'] } });

    expect(drawn()).toEqual(['plan', 'focus', '|', 'notes']);
  });

  it('puts the page behind it out of reach, and Escape and Cancel close it', () => {
    const page = document.body.appendChild(document.createElement('div'));
    const { onClose } = draw();

    expect(page.hasAttribute('inert')).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    press('cancel');

    expect(onClose).toHaveBeenCalledTimes(2);
    page.remove();
  });
});

describe('the arrows', () => {
  it('swap a row with its neighbour, so crossing the divider changes its block', () => {
    draw();

    fireEvent.click(document.querySelector('[data-testid="rail-layout-down-plan"]')!);
    expect(drawn()).toEqual(['notes', 'spaces', '|', 'plan', 'focus', 'habits']);

    fireEvent.click(document.querySelector('[data-testid="rail-layout-up-focus"]')!);
    expect(drawn()).toEqual(['notes', 'spaces', '|', 'focus', 'plan', 'habits']);

    fireEvent.click(document.querySelector('[data-testid="rail-layout-up-focus"]')!);
    fireEvent.click(document.querySelector('[data-testid="rail-layout-up-focus"]')!);
    expect(drawn()).toEqual(['notes', 'focus', 'spaces', '|', 'plan', 'habits']);
  });
});

describe('the switch', () => {
  it('moves a row to just after the divider, or just before it', () => {
    draw();

    flip('notes');
    expect(drawn()).toEqual(['spaces', 'plan', '|', 'notes', 'focus', 'habits']);

    flip('habits');
    expect(drawn()).toEqual(['spaces', 'plan', 'habits', '|', 'notes', 'focus']);
  });
});

describe('a drag', () => {
  it('carries a row across the divider, and the drop is the new draft', async () => {
    const { onSave } = draw();

    document.elementFromPoint = () => document.querySelector<HTMLElement>('[data-rail-layout-divider]')!;

    fireEvent.pointerDown(byKey('notes'), { button: 0, pointerId: 1, clientY: 100 });
    move(130);

    // Held, the row is named by its own mark and the list has already moved.
    expect(document.querySelector('[data-rail-dragging]')?.getAttribute('data-rail-layout-key')).toBe('notes');
    expect(drawn()).toEqual(['spaces', 'plan', '|', 'notes', 'focus', 'habits']);

    release();

    expect(document.querySelector('[data-rail-dragging]')).toBeNull();
    expect(drawn()).toEqual(['spaces', 'plan', '|', 'notes', 'focus', 'habits']);
    // The slots start again from the draft that is now on screen.
    expect(rows().map((row) => row.dataset.railLayoutRow)).toEqual(['0', '1', '2', '3', '4', '5']);

    press('save');
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    expect(onSave).toHaveBeenCalledWith({ order: ['spaces', 'plan', 'notes', 'focus', 'habits'], more: ['notes', 'focus', 'habits'] });
  });

  it('carries the divider too, which moves the boundary', () => {
    draw();

    document.elementFromPoint = () => byKey('notes');

    fireEvent.pointerDown(document.querySelector('[data-rail-layout-divider]')!, { button: 0, pointerId: 1, clientY: 100 });
    move(60);
    release();

    expect(drawn()).toEqual(['|', 'notes', 'spaces', 'plan', 'focus', 'habits']);
  });

  it('leaves a press on an arrow or the switch as a press', () => {
    draw();

    document.elementFromPoint = () => byKey('spaces');

    fireEvent.pointerDown(document.querySelector('[data-testid="rail-layout-down-notes"]')!, { button: 0, pointerId: 1, clientY: 100 });
    move(140);

    expect(document.querySelector('[data-rail-dragging]')).toBeNull();
    expect(drawn()).toEqual(['notes', 'spaces', 'plan', '|', 'focus', 'habits']);
  });

  it('puts a drag that is cancelled back where it started', () => {
    draw();

    document.elementFromPoint = () => byKey('habits');

    fireEvent.pointerDown(byKey('notes'), { button: 0, pointerId: 1, clientY: 100 });
    move(150);
    expect(drawn()[drawn().length - 1]).toBe('notes');

    act(() => {
      window.dispatchEvent(new Event('pointercancel'));
    });

    expect(drawn()).toEqual(['notes', 'spaces', 'plan', '|', 'focus', 'habits']);
  });
});

describe('Reset and Save', () => {
  it('sends the arrangement it holds, in the shape the server stores', async () => {
    const { onSave, onClose } = draw();

    fireEvent.click(document.querySelector('[data-testid="rail-layout-down-plan"]')!);
    press('save');

    await waitFor(() => expect(onClose).toHaveBeenCalled());

    expect(onSave).toHaveBeenCalledWith({ order: ['notes', 'spaces', 'plan', 'focus', 'habits'], more: ['plan', 'focus', 'habits'] });
  });

  it('sends null once Reset has put the default back, so a layout nobody chose is not stored', async () => {
    const { onSave } = draw({ layout: { order: ['plan', 'notes', 'spaces', 'focus', 'habits'], more: ['habits'] } });

    expect(drawn()).toEqual(['plan', 'notes', 'spaces', 'focus', '|', 'habits']);

    press('reset');
    expect(drawn()).toEqual(['notes', 'spaces', 'plan', '|', 'focus', 'habits']);

    press('save');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it('sends null for an untouched default', async () => {
    const { onSave } = draw();

    press('save');

    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it('freezes the list while the save is in flight, so nothing changed then is dropped unseen', async () => {
    let finish: () => void = () => undefined;
    const onSave = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { onClose } = draw({ onSave });

    flip('habits');
    press('save');
    fireEvent.click(document.querySelector('[data-testid="rail-layout-down-plan"]')!);
    flip('focus');

    expect(drawn()).toEqual(['notes', 'spaces', 'plan', 'habits', '|', 'focus']);

    act(() => finish());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({ order: ['notes', 'spaces', 'plan', 'habits', 'focus'], more: ['focus'] });
  });

  it('stays open, arrangement and all, when the host refuses', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('no');
    });
    const { onClose } = draw({ onSave });

    flip('habits');
    press('save');
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    // The refusal has been caught: the buttons are back, nothing closed.
    await waitFor(() => expect(document.querySelector('[data-testid="rail-layout-save"]')?.getAttribute('aria-disabled')).not.toBe('true'));

    expect(onClose).not.toHaveBeenCalled();
    expect(drawn()).toEqual(['notes', 'spaces', 'plan', 'habits', '|', 'focus']);
  });
});

describe('useRailCustomise', () => {
  function Host({ enabled }: { enabled: boolean }): React.ReactElement {
    const { open } = useRailCustomise(enabled);

    return <span data-testid="state">{open ? 'open' : 'shut'}</span>;
  }

  const state = (): string | null | undefined => document.querySelector('[data-testid="state"]')?.textContent;

  it('shuts when it is disabled, and does not reopen by itself when writes unlock', () => {
    const { rerender } = render(<Host enabled />);

    act(() => {
      document.dispatchEvent(new CustomEvent(RAIL_CUSTOMISE));
    });
    expect(state()).toBe('open');

    rerender(<Host enabled={false} />);
    expect(state()).toBe('shut');

    rerender(<Host enabled />);
    expect(state()).toBe('shut');
  });
});
