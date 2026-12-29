/**
 * Drag a "Needs you now" row onto the Today card: the 4px threshold, the
 * controls that are never a drag, mouse only, the arranging gate, the drop
 * target, the swallowed click — and `bookNextSlot()`'s server answer and its
 * offline fallback.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { read, bookBlock } = vi.hoisted(() => ({ read: vi.fn(), bookBlock: vi.fn() }));

vi.mock('../../../write', () => ({ read }));
vi.mock('../../plan/planBook', () => ({ bookBlock }));

import { armBookDrag, bookNextSlot, type BookDragOptions } from '../bookDrag';

function pointer(type: string, target: Element, x = 0, y = 0, pointerType = 'mouse'): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });

  Object.defineProperty(event, 'pointerType', { value: pointerType });
  target.dispatchEvent(event);
}

let disarm: (() => void) | null = null;

function arm(over: Partial<BookDragOptions> = {}): BookDragOptions {
  const options: BookDragOptions = { arranging: () => false, composeMinutes: () => null, onDrop: vi.fn(), ...over };

  disarm = armBookDrag(options);

  return options;
}

const q = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = `
    <div data-home-list="late">
      <div data-task-row data-task-id="7" data-minutes="30">
        <button data-open-task="7">Call the bank</button>
        <span data-complete="7"></span><span data-row-menu></span><div data-date-cell><i id="cell"></i></div><a href="/x" id="link">l</a>
      </div>
      <div data-task-row data-task-id="8"><button data-open-task="8">No length</button></div>
    </div>
    <div data-home-list="soon"><div data-task-row data-task-id="9"><button id="soon">Soon</button></div></div>
    <div data-book-drop><span id="inner"></span></div>
    <div id="elsewhere"></div>`;
  read.mockReset();
  bookBlock.mockReset();
});

afterEach(() => {
  disarm?.();
  disarm = null;
  vi.useRealTimers();
});

describe('armBookDrag', () => {
  it('books nothing and draws no ghost below the 4px threshold', () => {
    const options = arm();

    pointer('pointerdown', q('[data-open-task="7"]'), 10, 10);
    pointer('pointermove', q('#inner'), 12, 12);
    expect(document.querySelector('[data-book-ghost]')).toBeNull();
    pointer('pointerup', q('#inner'), 12, 12);
    expect(options.onDrop).not.toHaveBeenCalled();
  });

  it('lifts a ghost past the threshold, lights the target, and drops with the row\'s own minutes', () => {
    const options = arm();

    pointer('pointerdown', q('[data-open-task="7"]'), 10, 10);
    pointer('pointermove', q('#inner'), 30, 30);
    expect(q('[data-book-ghost]').textContent).toBe('Call the bank');
    expect(q('[data-book-drop]').hasAttribute('data-book-over')).toBe(true);
    pointer('pointerup', q('#inner'), 30, 30);
    expect(options.onDrop).toHaveBeenCalledWith(7, 30);
    expect(document.querySelector('[data-book-ghost]')).toBeNull();
    expect(q('[data-book-drop]').hasAttribute('data-book-over')).toBe(false);
  });

  it('freezes text selection for the drag and clears a swept selection on drop and on cancel', () => {
    const removeAllRanges = vi.fn();

    vi.spyOn(window, 'getSelection').mockReturnValue({ removeAllRanges } as unknown as Selection);
    arm();

    pointer('pointerdown', q('[data-open-task="7"]'), 0, 0);
    expect(document.documentElement.style.userSelect).toBe('');
    pointer('pointermove', q('#inner'), 30, 30);
    expect(document.documentElement.style.userSelect).toBe('none');
    pointer('pointerup', q('#inner'), 30, 30);
    expect(document.documentElement.style.userSelect).toBe('');
    expect(removeAllRanges).toHaveBeenCalled();

    removeAllRanges.mockClear();
    pointer('pointerdown', q('[data-open-task="7"]'), 0, 0);
    pointer('pointermove', q('#inner'), 30, 30);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.documentElement.style.userSelect).toBe('');
    expect(removeAllRanges).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('falls back to the reader\'s compose length, then to an hour', () => {
    const options = arm({ composeMinutes: () => 45 });

    pointer('pointerdown', q('[data-open-task="8"]'), 0, 0);
    pointer('pointermove', q('#inner'), 20, 20);
    pointer('pointerup', q('#inner'), 20, 20);
    expect(options.onDrop).toHaveBeenLastCalledWith(8, 45);

    disarm?.();
    const bare = arm();

    pointer('pointerdown', q('[data-open-task="8"]'), 0, 0);
    pointer('pointermove', q('#inner'), 20, 20);
    pointer('pointerup', q('#inner'), 20, 20);
    expect(bare.onDrop).toHaveBeenLastCalledWith(8, 60);
  });

  it('drops nothing when released away from the Today card', () => {
    const options = arm();

    pointer('pointerdown', q('[data-open-task="7"]'), 0, 0);
    pointer('pointermove', q('#elsewhere'), 20, 20);
    pointer('pointerup', q('#elsewhere'), 20, 20);
    expect(options.onDrop).not.toHaveBeenCalled();
  });

  it.each([['the tick', '[data-complete]'], ['the ⋯', '[data-row-menu]'], ['the date cell', '#cell'], ['a link', '#link'], ['a row outside Needs you now', '#soon']])(
    'ignores a press on %s',
    (_name, selector) => {
      const options = arm();

      pointer('pointerdown', q(selector), 0, 0);
      pointer('pointermove', q('#inner'), 40, 40);
      pointer('pointerup', q('#inner'), 40, 40);
      expect(document.querySelector('[data-book-ghost]')).toBeNull();
      expect(options.onDrop).not.toHaveBeenCalled();
    }
  );

  it.each(['touch', 'pen'])('is mouse only: a %s press never arms it', (kind) => {
    const options = arm();

    pointer('pointerdown', q('[data-open-task="7"]'), 0, 0, kind);
    pointer('pointermove', q('#inner'), 40, 40, kind);
    pointer('pointerup', q('#inner'), 40, 40, kind);
    expect(options.onDrop).not.toHaveBeenCalled();
  });

  it('is disarmed while arranging', () => {
    const options = arm({ arranging: () => true });

    pointer('pointerdown', q('[data-open-task="7"]'), 0, 0);
    pointer('pointermove', q('#inner'), 40, 40);
    pointer('pointerup', q('#inner'), 40, 40);
    expect(options.onDrop).not.toHaveBeenCalled();
  });

  it('swallows the click that ends a drag, and Escape abandons one', () => {
    const options = arm();
    const title = q('[data-open-task="7"]');
    const clicked = vi.fn();

    title.addEventListener('click', clicked);
    pointer('pointerdown', title, 0, 0);
    pointer('pointermove', q('#inner'), 40, 40);
    pointer('pointerup', q('#inner'), 40, 40);
    title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(clicked).not.toHaveBeenCalled();

    pointer('pointerdown', title, 0, 0);
    pointer('pointermove', q('#inner'), 40, 40);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('[data-book-ghost]')).toBeNull();
    pointer('pointerup', q('#inner'), 40, 40);
    expect(options.onDrop).toHaveBeenCalledTimes(1);
  });
});

describe('bookNextSlot', () => {
  it('books the slot the server found', async () => {
    read.mockResolvedValue({ kind: 'ok', body: { day: '2026-10-03', start: 840, minutes: 60 } });
    bookBlock.mockResolvedValue({ kind: 'ok', blockId: 5, start: 840, minutes: 60 });

    const result = await bookNextSlot({ taskId: 7, day: '2026-10-03', wanted: 60 });

    expect(read.mock.calls[0][0]).toContain('/plan/slot?day=2026-10-03');
    expect(read.mock.calls[0][0]).toContain('minutes=60');
    expect(bookBlock).toHaveBeenCalledWith({ taskId: 7, day: '2026-10-03', start: 840, wanted: 60 });
    expect(result.kind).toBe('ok');
  });

  it('plans from the clock when the server cannot be reached', async () => {
    read.mockResolvedValue({ kind: 'refused', error: null, body: {}, unreachable: true });
    bookBlock.mockResolvedValue({ kind: 'queued' });

    await bookNextSlot({ taskId: 7, day: '2026-10-03', wanted: 30, now: new Date(2026, 9, 3, 10, 7) });

    // 10:07 rounds UP to the next step, never down onto a minute that has gone.
    expect(bookBlock).toHaveBeenCalledWith({ taskId: 7, day: '2026-10-03', start: 610, wanted: 30 });
  });

  it('refuses a refusal and an answer about another day, booking nothing', async () => {
    read.mockResolvedValueOnce({ kind: 'refused', error: 'No room', body: {} });
    expect(await bookNextSlot({ taskId: 7, day: '2026-10-03', wanted: 30 })).toEqual({ kind: 'refused', error: 'No room' });

    read.mockResolvedValueOnce({ kind: 'ok', body: { day: '2026-10-04', start: 600, minutes: 30 } });
    expect((await bookNextSlot({ taskId: 7, day: '2026-10-03', wanted: 30 })).kind).toBe('refused');
    expect(bookBlock).not.toHaveBeenCalled();
  });
});
