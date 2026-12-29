/**
 * `useMineCalendarKeys` — decision F's own guards and its eight letters, in
 * isolation from either host. `CalendarHost.test.tsx`/`AgendaHost.test.tsx`
 * carry the wiring tests (removing the hook's call fails that host's own
 * test); this file is the hook's own suite, one `document.dispatchEvent`
 * `KeyboardEvent` at a time, matching `shortcuts.test.ts`'s own `press()`
 * pattern.
 *
 * `window.TasksShortcuts.covered`/`.chordHeld` are stubbed directly rather
 * than importing the real `web/shortcuts.ts` module — this hook only ever
 * calls through the published seam (see its own docblock), and
 * `shortcuts.test.ts` is where `covered()`/`chordHeld()` themselves are
 * proven correct.
 */

import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMineCalendarKeys, type UseMineCalendarKeysOptions } from '../useMineCalendarKeys';

function seam(): { TasksShortcuts?: { covered?(): boolean; chordHeld?(): boolean } } {
  return window as unknown as { TasksShortcuts?: { covered?(): boolean; chordHeld?(): boolean } };
}

const NAV = {
  previous: { href: '/mine?view=calendar&cal=week&week=2026-08-31' },
  next: { href: '/mine?view=calendar&cal=week&week=2026-09-14' },
  today: { href: '/mine?view=calendar&cal=week&week=2026-09-07' },
  here: false,
};

const MODES = [
  { key: 'year', href: '/mine?view=calendar&cal=year&year=2026' },
  { key: 'month', href: '/mine?view=calendar&cal=month&month=2026-09' },
  { key: 'week', href: '/mine?view=calendar&cal=week&week=2026-09-07' },
  { key: 'days', href: '/mine?view=calendar&cal=days&day=2026-09-07&span=3' },
  { key: 'day', href: '/mine?view=calendar&cal=day&day=2026-09-07' },
  { key: 'schedule', href: '/mine?view=calendar&cal=schedule&month=2026-09' },
];

function press(key: string, over: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...over });

  document.dispatchEvent(event);

  return event;
}

function mount(over: Partial<UseMineCalendarKeysOptions> = {}) {
  const onNavigate = vi.fn();
  const onSwitchMode = vi.fn();

  renderHook(() =>
    useMineCalendarKeys({
      nav: NAV,
      modes: MODES,
      onNavigate,
      onSwitchMode,
      ...over,
    })
  );

  return { onNavigate, onSwitchMode };
}

beforeEach(() => {
  seam().TasksShortcuts = { covered: () => false, chordHeld: () => false };
});

afterEach(() => {
  document.body.innerHTML = '';
  delete seam().TasksShortcuts;
  vi.restoreAllMocks();
});

describe('the eight letters, each calling what its own button calls', () => {
  it('t visits nav.today.href', () => {
    const { onNavigate } = mount();

    press('t');

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith(NAV.today.href);
  });

  it('t does nothing when nav.here — the inert Today pill has no href to visit', () => {
    const { onNavigate } = mount({ nav: { ...NAV, here: true } });

    press('t');

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('j visits nav.next.href', () => {
    const { onNavigate } = mount();

    press('j');

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith(NAV.next.href);
  });

  it('k visits nav.previous.href', () => {
    const { onNavigate } = mount();

    press('k');

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith(NAV.previous.href);
  });

  it.each([
    ['a', 'schedule'],
    ['d', 'day'],
    ['w', 'week'],
    ['m', 'month'],
    ['y', 'year'],
  ])('%s switches to the %s window, the same call renderLink\'s mode links make', (key, mode) => {
    const { onSwitchMode } = mount();

    press(key);

    const target = MODES.find((entry) => entry.key === mode);

    expect(onSwitchMode).toHaveBeenCalledTimes(1);
    expect(onSwitchMode).toHaveBeenCalledWith(mode, target?.href);
  });

  // ⚠️ §7 K — "None: `d` is Day." There is no key for the multi-day `days`
  // window at all; `x`/`f` and every other unused letter are asserted below
  // alongside it doing nothing, so a stray future mapping is caught here.
  it('no bare letter reaches the days window — only d (Day)', () => {
    const { onSwitchMode } = mount();

    for (const key of ['x', 'f', 'z']) {
      press(key);
    }

    expect(onSwitchMode).not.toHaveBeenCalled();
  });

  it('calls preventDefault for every one of the eight', () => {
    for (const key of ['t', 'j', 'k', 'a', 'd', 'w', 'm', 'y']) {
      mount();
      expect(press(key).defaultPrevented).toBe(true);
    }
  });

  // ⚠️ NOT `q`/`s` — `web/shortcuts.ts` is a real side-effecting import of
  // this hook's own (`isPlain`/`isTyping`), so its production `keydown`
  // listener is live in this suite too and claims those two letters for
  // itself, `preventDefault()` and all. `p` belongs to nothing.
  it('an unmapped letter is left alone, defaultPrevented stays false', () => {
    mount();

    expect(press('p').defaultPrevented).toBe(false);
  });
});

describe('guards — nothing fires unless every one of them clears', () => {
  it('skips a repeated (held) key', () => {
    const { onNavigate } = mount();

    press('t', { repeat: true });

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it.each([
    ['ctrlKey', { ctrlKey: true }],
    ['metaKey', { metaKey: true }],
    ['altKey', { altKey: true }],
  ])('skips with a modifier held (%s)', (_name, mods) => {
    const { onNavigate } = mount();

    press('t', mods);

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips while typing — an input focused as the event target', () => {
    const input = document.createElement('input');

    document.body.appendChild(input);

    const { onNavigate } = mount();
    const event = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true });

    Object.defineProperty(event, 'target', { value: input });
    document.dispatchEvent(event);

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips a contenteditable target too', () => {
    const div = document.createElement('div');

    Object.defineProperty(div, 'isContentEditable', { value: true });
    document.body.appendChild(div);

    const { onNavigate } = mount();
    const event = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true });

    Object.defineProperty(event, 'target', { value: div });
    document.dispatchEvent(event);

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips when window.TasksShortcuts.covered() answers true — a dialog or the row menu is up', () => {
    seam().TasksShortcuts = { covered: () => true, chordHeld: () => false };

    const { onNavigate } = mount();

    press('t');

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips when window.TasksShortcuts.chordHeld() answers true — Tab is down for a drawer chord', () => {
    seam().TasksShortcuts = { covered: () => false, chordHeld: () => true };

    const { onSwitchMode } = mount();

    press('d');

    expect(onSwitchMode).not.toHaveBeenCalled();
  });

  it('still fires when window.TasksShortcuts was never published — covered()/chordHeld() are optional reads', () => {
    delete seam().TasksShortcuts;

    let onNavigate: ReturnType<typeof vi.fn> = vi.fn();

    expect(() => {
      onNavigate = mount().onNavigate;
      press('t');
    }).not.toThrow();

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('skips under body.tasks-dragging', () => {
    document.body.classList.add('tasks-dragging');

    const { onNavigate } = mount();

    press('t');

    document.body.classList.remove('tasks-dragging');

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips with a picker panel open ([data-picker-panel])', () => {
    const panel = document.createElement('div');

    panel.setAttribute('data-picker-panel', 'tasks-calendar-details');
    document.body.appendChild(panel);

    const { onSwitchMode } = mount();

    press('m');

    expect(onSwitchMode).not.toHaveBeenCalled();
  });

  it('skips with a task-panel popover open ([data-popover-open])', () => {
    const popover = document.createElement('div');

    popover.setAttribute('data-popover-open', '');
    document.body.appendChild(popover);

    const { onNavigate } = mount();

    press('j');

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips a keydown something upstream already answered (defaultPrevented)', () => {
    const { onNavigate } = mount();
    const event = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true });

    event.preventDefault();
    document.dispatchEvent(event);

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('skips when the event target is inside a task panel, including the docked split one', () => {
    const panel = document.createElement('div');

    panel.setAttribute('data-task-panel', 'split');

    const button = document.createElement('button');

    panel.appendChild(button);
    document.body.appendChild(panel);
    button.focus();

    const { onNavigate } = mount();
    const event = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true });

    Object.defineProperty(event, 'target', { value: button });
    document.dispatchEvent(event);

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('still fires with focus on body while a task panel exists elsewhere', () => {
    const panel = document.createElement('div');

    panel.setAttribute('data-task-panel', 'split');
    panel.innerHTML = '<button></button>';
    document.body.appendChild(panel);

    const { onNavigate } = mount();

    press('t');

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('a hidden picker panel does not block keys', () => {
    const panel = document.createElement('div');

    panel.setAttribute('data-picker-panel', 'tasks-calendar-modes');
    panel.hidden = true;
    document.body.appendChild(panel);

    const { onNavigate } = mount();

    press('t');

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('removing hidden from that same picker panel blocks keys', () => {
    const panel = document.createElement('div');

    panel.setAttribute('data-picker-panel', 'tasks-calendar-modes');
    panel.hidden = true;
    document.body.appendChild(panel);
    panel.hidden = false;

    const { onNavigate } = mount();

    press('t');

    expect(onNavigate).not.toHaveBeenCalled();
  });
});
