/**
 * `RunPresence` — the running line at the Today card's foot. Exercised with
 * props and callbacks only, the way the Tier B host actually drives it.
 *
 * ⚠️ `run === null` MUST DRAW `null`, NOT MERELY "NOTHING VISIBLE". Several
 * tests below assert the component's own return value directly
 * (`render(...).container.firstChild`) rather than only checking there is no
 * text on screen, because `run-presence.blade.php:11-18`'s whole point is
 * that the element stays in place for a run STARTED from a `RunChip` above
 * it to have somewhere to appear — an empty wrapper element would satisfy a
 * looser "nothing visible" check just as well and hide the difference.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RunPresence, type OpenRun, type RunPresenceLabels, type RunPresenceProps } from '../../../components/app/run/RunPresence';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(): RunPresenceLabels {
  return {
    runStop: 'Stop the clock',
    runDiscard: 'Throw away',
    runPresence: 'The clock you have running',
    runPause: 'Pause the clock',
    runResume: 'Resume the clock',
  };
}

function run(overrides: Partial<OpenRun> = {}): OpenRun {
  return {
    taskId: 91,
    // A run is unpaused unless a test says otherwise — `OpenRun.paused`,
    // added 2026-09-15 with the pause verb. Stated rather than defaulted so a
    // fixture cannot drift from the wire contract.
    paused: false,
    startedAt: '2026-09-07T09:00:00Z',
    elapsedSeconds: 251,
    title: 'Draft the quarterly letter',
    elapsedSaid: '4m',
    canStop: true,
    canDiscard: true,
    unattended: false,
    proposedMinutes: 4,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<RunPresenceProps> = {}): RunPresenceProps {
  return {
    run: run(),
    face: '4:11',
    labels: labels(),
    icon,
    onStop: vi.fn(),
    onDiscard: vi.fn(),
    onTogglePause: vi.fn(),
    testID: 'run-presence',
    ...overrides,
  };
}

function draw(overrides: Partial<RunPresenceProps> = {}) {
  return render(<RunPresence {...defaultProps()} {...overrides} />);
}

describe('run === null — rendered always, draws nothing', () => {
  it('returns null for its own content rather than an empty wrapper', () => {
    const { container } = draw({ run: null });

    expect(container.firstChild).toBeNull();
  });

  it('draws no title, clock or verb', () => {
    draw({ run: null });

    expect(screen.queryByTestId('run-presence-title')).toBeNull();
    expect(screen.queryByTestId('run-presence-clock')).toBeNull();
    expect(screen.queryByTestId('run-presence-stop')).toBeNull();
    expect(screen.queryByTestId('run-presence-discard')).toBeNull();
  });
});

describe('run present — the glyph, the title and the face', () => {
  it('draws the stopwatch glyph through the icon render prop', () => {
    draw();

    expect(screen.getByTestId('icon:fas fa-stopwatch')).toBeTruthy();
  });

  it('draws the title exactly as given — never composed from a task id', () => {
    draw({ run: run({ title: 'Draft the quarterly letter' }) });

    expect(screen.getByTestId('run-presence-title').textContent).toBe('Draft the quarterly letter');
  });

  it('draws a redaction line exactly as given, the same as any other title', () => {
    draw({ run: run({ title: '[a task you can no longer see]' }) });

    expect(screen.getByTestId('run-presence-title').textContent).toBe('[a task you can no longer see]');
  });

  it('prints `face` exactly as given — never `run.elapsedSaid`, never derived', () => {
    draw({ run: run({ elapsedSaid: '4m' }), face: '1:02:33' });

    expect(screen.getByTestId('run-presence-clock').textContent).toBe('1:02:33');
  });

  it('clamps the title to one line via numberOfLines, not white-space: nowrap (a refused style)', () => {
    draw();

    const title = screen.getByTestId('run-presence-title');
    expect(title.style.whiteSpace).not.toBe('nowrap');
  });

  it('carries the group role and the page-fact accessible name', () => {
    const { container } = draw({ labels: { ...labels(), runPresence: 'The clock you have running' } });

    const group = container.querySelector('[role="group"]') as HTMLElement;
    expect(group).toBeTruthy();
    expect(group.getAttribute('aria-label')).toBe('The clock you have running');
  });
});

describe('the two verbs — gated separately', () => {
  it('draws both stop and discard when both are allowed', () => {
    draw({ run: run({ canStop: true, canDiscard: true }) });

    expect(screen.getByTestId('run-presence-stop')).toBeTruthy();
    expect(screen.getByTestId('run-presence-discard')).toBeTruthy();
  });

  it('§16.53a — a reader who may not edit still sees the line and can still discard, offered no ⏹', () => {
    draw({ run: run({ canStop: false, canDiscard: true }) });

    expect(screen.queryByTestId('run-presence-stop')).toBeNull();
    expect(screen.getByTestId('run-presence-discard')).toBeTruthy();
    // The line itself still drew — the title and the clock are present.
    expect(screen.getByTestId('run-presence-title')).toBeTruthy();
  });

  it('draws stop with no discard when only stopping is allowed', () => {
    draw({ run: run({ canStop: true, canDiscard: false }) });

    expect(screen.getByTestId('run-presence-stop')).toBeTruthy();
    expect(screen.queryByTestId('run-presence-discard')).toBeNull();
  });

  it('draws neither verb when neither is allowed, and still draws the line', () => {
    draw({ run: run({ canStop: false, canDiscard: false }) });

    expect(screen.queryByTestId('run-presence-stop')).toBeNull();
    expect(screen.queryByTestId('run-presence-discard')).toBeNull();
    expect(screen.getByTestId('run-presence-title')).toBeTruthy();
  });

  it('§16.53 — stop from the presence takes no block id: onStop is called with no arguments', () => {
    const onStop = vi.fn();
    draw({ run: run({ canStop: true }), onStop });

    fireEvent.click(screen.getByTestId('run-presence-stop'));

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledWith();
  });

  it('calls onDiscard, and only onDiscard, when the discard control is pressed', () => {
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ run: run({ canStop: true, canDiscard: true }), onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-presence-discard'));

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe('the pause/resume toggle — one control, gated with canStop', () => {
  it('draws the pause glyph and label while the run is going', () => {
    draw({ run: run({ canStop: true, paused: false }) });

    const toggle = screen.getByTestId('run-presence-pause');
    expect(toggle.getAttribute('aria-label')).toBe('Pause the clock');
    expect(screen.getByTestId('icon:fas fa-pause')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-play')).toBeNull();
  });

  it('draws the resume glyph and label while the run is held', () => {
    draw({ run: run({ canStop: true, paused: true }) });

    const toggle = screen.getByTestId('run-presence-pause');
    expect(toggle.getAttribute('aria-label')).toBe('Resume the clock');
    expect(screen.getByTestId('icon:fas fa-play')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-pause')).toBeNull();
  });

  it('calls onTogglePause, with no arguments, and touches no other verb', () => {
    const onTogglePause = vi.fn();
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ run: run({ canStop: true, canDiscard: true }), onTogglePause, onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-presence-pause'));

    expect(onTogglePause).toHaveBeenCalledTimes(1);
    expect(onTogglePause).toHaveBeenCalledWith();
    expect(onStop).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ RIDES `canStop`, NOT A GATE OF ITS OWN — see this file's own
   * docblock. `pauseRun()`/`resumeRun()` ask the exact same permission
   * `stopRun()` does, so a reader offered no ⏹ is offered no toggle either.
   */
  it('draws no toggle when canStop is false, even though discard still shows', () => {
    draw({ run: run({ canStop: false, canDiscard: true }) });

    expect(screen.queryByTestId('run-presence-pause')).toBeNull();
    expect(screen.getByTestId('run-presence-discard')).toBeTruthy();
  });
});

describe('the clock face — fixed advance width, same treatment as RunChip', () => {
  it('carries the string form of fontVariant: tabular-nums', () => {
    draw();

    const clock = screen.getByTestId('run-presence-clock') as HTMLElement;
    expect((clock.style as unknown as Record<string, string>).fontVariant).toBe('tabular-nums');
  });

  it('draws in the monospace token', () => {
    draw();

    const clock = screen.getByTestId('run-presence-clock') as HTMLElement;
    expect(clock.style.fontFamily).toContain('monospace');
  });
});

describe('dataSet — no data-task-id anywhere in here', () => {
  it('carries data-run-task, never data-task-id', () => {
    const { container } = draw({ run: run({ taskId: 91 }) });

    const root = container.querySelector('[data-run-presence-react]') as HTMLElement;

    expect(root).toBeTruthy();
    expect(root.getAttribute('data-run-task')).toBe('91');
    expect(root.hasAttribute('data-task-id')).toBe(false);
  });

  /**
   * ⚠️ NEVER THE BARE VANILLA NAME — a regression, fixed 2026-09-15. This
   * component and `run-presence.blade.php` used to carry the identical
   * `data-run-presence` marker, which is exactly what `runChip.ts`'s own
   * DOM guard (`document.querySelector('[data-run-presence]')`,
   * `runChip.ts:391`) looks for. `useRunClock` (`web/app/run/runClock.ts`)
   * dynamically imports that module for its pure arithmetic the instant any
   * page has a run, so the module really does land on a React page — found
   * this node, bound its live half to it, and held it `hidden` for as long
   * as a run was open, because the module's OWN notion of `run` never
   * hears about a write this file makes through `write.ts`. See
   * `RunHost.tsx`'s own docblock for the full story. This test is the
   * negative half of the one above: the marker must never collide.
   */
  it('never carries the bare data-run-presence runChip.ts binds to', () => {
    const { container } = draw({ run: run({ taskId: 91 }) });

    expect(container.querySelector('[data-run-presence]')).toBeNull();
  });
});
