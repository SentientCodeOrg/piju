/**
 * Swipe a "Needs you now" row on a phone: the 35% commit either way, the
 * snap-back below it, the 24px edge dead zone, touch only, vertical intent
 * abandons, the controls that are never a swipe, and the two gates (phone
 * width, Customise open).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../write', () => ({ read: vi.fn() }));
vi.mock('../../plan/planBook', () => ({ bookBlock: vi.fn() }));

import { armRowSwipe, type RowSwipeOptions } from '../rowSwipe';

function pointer(type: string, target: Element, x = 0, y = 0, pointerType = 'touch'): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });

  Object.defineProperty(event, 'pointerType', { value: pointerType });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}

let disarm: (() => void) | null = null;
let phone = true;

function arm(over: Partial<RowSwipeOptions> = {}): RowSwipeOptions {
  const options: RowSwipeOptions = { arranging: () => false, onComplete: vi.fn(), onMenu: vi.fn(), ...over };

  disarm = armRowSwipe(options);

  return options;
}

const q = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;

/** Press at `from`, move to `to`, lift. The row is 300px wide, so 35% is 105px. */
function swipe(target: Element, from: [number, number], to: [number, number]): void {
  pointer('pointerdown', target, from[0], from[1]);
  pointer('pointermove', document.body, to[0], to[1]);
  pointer('pointerup', document.body, to[0], to[1]);
}

beforeEach(() => {
  phone = true;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width') ? phone : false, media: query }));
  Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });
  document.body.innerHTML = `
    <div data-home-list="late">
      <div data-task-row data-task-id="7">
        <button id="title" data-open-task="7">Call the bank</button>
        <span id="tick" data-complete="7"></span><span id="dots" data-row-menu></span><div data-date-cell><i id="cell"></i></div><a href="/x" id="link">l</a>
      </div>
    </div>
    <div data-home-list="soon"><div data-task-row data-task-id="9"><button id="soon">Soon</button></div></div>`;
  q('[data-task-id="7"]').getBoundingClientRect = () => ({ width: 300 }) as DOMRect;
});

afterEach(() => {
  disarm?.();
  disarm = null;
  vi.unstubAllGlobals();
});

describe('committing', () => {
  it('right past 35% completes the task and puts the row back', () => {
    const options = arm();

    swipe(q('#title'), [100, 50], [220, 52]);

    expect(options.onComplete).toHaveBeenCalledWith(7);
    expect(options.onMenu).not.toHaveBeenCalled();
    expect(q('[data-task-id="7"]').style.transform).toBe('');
  });

  it('left past 35% opens that row\'s menu', () => {
    const options = arm();

    swipe(q('#title'), [250, 50], [120, 50]);

    expect(options.onMenu).toHaveBeenCalledWith(7);
    expect(options.onComplete).not.toHaveBeenCalled();
  });

  it('follows the finger while dragging', () => {
    arm();
    pointer('pointerdown', q('#title'), 100, 50);
    pointer('pointermove', document.body, 140, 50);

    expect(q('[data-task-id="7"]').style.transform).toBe('translateX(40px)');
    pointer('pointercancel', document.body);
    expect(q('[data-task-id="7"]').style.transform).toBe('');
  });

  it('below 35% only snaps back', () => {
    const options = arm();

    swipe(q('#title'), [100, 50], [180, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
    expect(options.onMenu).not.toHaveBeenCalled();
    expect(q('[data-task-id="7"]').style.transform).toBe('');
  });
});

describe('what never swipes', () => {
  it('ignores a press within 24px of either screen edge', () => {
    const options = arm();

    swipe(q('#title'), [10, 50], [200, 50]);
    swipe(q('#title'), [390, 50], [200, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
    expect(options.onMenu).not.toHaveBeenCalled();
  });

  it('ignores a mouse', () => {
    const options = arm();

    pointer('pointerdown', q('#title'), 100, 50, 'mouse');
    pointer('pointermove', document.body, 250, 50, 'mouse');
    pointer('pointerup', document.body, 250, 50, 'mouse');

    expect(options.onComplete).not.toHaveBeenCalled();
  });

  it('abandons when the finger goes vertical first, even if it later goes sideways', () => {
    const options = arm();

    pointer('pointerdown', q('#title'), 100, 50);
    pointer('pointermove', document.body, 104, 90);
    pointer('pointermove', document.body, 260, 90);
    pointer('pointerup', document.body, 260, 90);

    expect(options.onComplete).not.toHaveBeenCalled();
    expect(q('[data-task-id="7"]').style.transform).toBe('');
  });

  it.each(['#tick', '#dots', '#cell', '#link'])('does not start on %s', (selector) => {
    const options = arm();

    swipe(q(selector), [100, 50], [260, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
  });

  it('does not start on a row outside Needs you now', () => {
    const options = arm();

    swipe(q('#soon'), [100, 50], [260, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
  });
});

describe('the gates', () => {
  it('is off above phone width', () => {
    phone = false;
    const options = arm();

    swipe(q('#title'), [100, 50], [260, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
  });

  it('is off while Customise is open', () => {
    const options = arm({ arranging: () => true });

    swipe(q('#title'), [100, 50], [260, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
  });

  it('is gone once disarmed', () => {
    const options = arm();

    disarm?.();
    swipe(q('#title'), [100, 50], [260, 50]);

    expect(options.onComplete).not.toHaveBeenCalled();
  });
});
