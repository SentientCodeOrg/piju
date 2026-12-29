/**
 * `RunChip` — the ▶/clock/⏹/✕ cluster on one Today-card block row. Exercised
 * with props and callbacks only, the way the Tier B host (`RunHost` /
 * `RunChipSlot`, batch 8h) actually drives it.
 *
 * ⚠️ `runChipGate` IS THE `blockTaskTime` GATE, PINNED. The cluster itself
 * takes no `blockTaskTime`/`blockTaskDo` prop — the caller decides whether
 * to mount `<RunChip>` at all (`home-card-today_plan.blade.php:389`'s own
 * three-part gate) — so the one place left to pin "driven by
 * `blockTaskTime`, never `blockTaskDo`" is the exported gate function this
 * file ships beside the component, for `today_plan.tsx` (batch 8c) to read
 * rather than re-derive. See `RunChip.tsx`'s own docblock and
 * `home-props-contract-rev2.md` §3.1/§16.52.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RunChip, runChipGate, type RunChipLabels, type RunChipProps } from '../../../components/app/run/RunChip';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(): RunChipLabels {
  return {
    runStart: 'Start the clock',
    runStop: 'Stop the clock',
    runDiscard: 'Throw away',
    runPause: 'Pause the clock',
    runResume: 'Resume the clock',
  };
}

function defaultProps(overrides: Partial<RunChipProps> = {}): RunChipProps {
  return {
    taskId: 91,
    blockId: 14,
    title: 'Draft the quarterly letter',
    face: '4:11',
    state: 'idle',
    labels: labels(),
    icon,
    onStart: vi.fn(),
    onStop: vi.fn(),
    onDiscard: vi.fn(),
    testID: 'run-chip',
    ...overrides,
  };
}

function draw(overrides: Partial<RunChipProps> = {}) {
  return render(<RunChip {...defaultProps()} {...overrides} />);
}

describe('idle — only ▶ is drawn', () => {
  it('draws the start control and nothing else', () => {
    draw({ state: 'idle' });

    expect(screen.getByTestId('run-chip-start')).toBeTruthy();
    expect(screen.queryByTestId('run-chip-clock')).toBeNull();
    expect(screen.queryByTestId('run-chip-stop')).toBeNull();
    expect(screen.queryByTestId('run-chip-discard')).toBeNull();
  });

  it('calls onStart, and only onStart, when pressed', () => {
    const onStart = vi.fn();
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ state: 'idle', onStart, onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-chip-start'));

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('labels the start control from `labels.runStart`, not a composed sentence', () => {
    draw({ state: 'idle', labels: { ...labels(), runStart: 'Begin timing this' } });

    const start = screen.getByTestId('run-chip-start');
    expect(start.getAttribute('aria-label')).toBe('Begin timing this');
  });

  it('draws the ▶ glyph through the icon render prop, never a bare Font Awesome class', () => {
    draw({ state: 'idle' });

    expect(screen.getByTestId('icon:fas fa-play')).toBeTruthy();
  });
});

describe('running — the clock, ⏹ and ✕ are drawn, and ▶ is gone', () => {
  it('draws the clock, stop and discard, and no start control', () => {
    draw({ state: 'running' });

    expect(screen.queryByTestId('run-chip-start')).toBeNull();
    expect(screen.getByTestId('run-chip-clock')).toBeTruthy();
    expect(screen.getByTestId('run-chip-stop')).toBeTruthy();
    expect(screen.getByTestId('run-chip-discard')).toBeTruthy();
  });

  it('prints `face` exactly as given — no arithmetic, no accumulation', () => {
    draw({ state: 'running', face: '1:02:33' });

    expect(screen.getByTestId('run-chip-clock').textContent).toBe('1:02:33');
  });

  it('calls onStop, and only onStop, when the stop control is pressed', () => {
    const onStart = vi.fn();
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ state: 'running', onStart, onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-chip-stop'));

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledWith();
    expect(onStart).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('calls onDiscard, and only onDiscard, when the discard control is pressed', () => {
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ state: 'running', onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-chip-discard'));

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('draws the stop and discard glyphs through the icon render prop', () => {
    draw({ state: 'running' });

    expect(screen.getByTestId('icon:fas fa-stop')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-xmark')).toBeTruthy();
  });
});

describe('the pause/resume toggle — optional, drawn only when a caller wires it', () => {
  /**
   * ⚠️ THE DEFAULT SHAPE — see `RunChip.tsx`'s own docblock: this component
   * has more than one caller, and only some (`AgendaHost.tsx`) are wired for
   * the toggle in this pass. A caller that never passes `onTogglePause`
   * (`ClockHost.tsx`'s own block clusters, today) must go on drawing exactly
   * what it always drew — no fifth control, no crash.
   */
  it('draws no toggle when running and onTogglePause is not supplied', () => {
    draw({ state: 'running' });

    expect(screen.queryByTestId('run-chip-pause')).toBeNull();
  });

  it('draws no toggle while idle, even with onTogglePause supplied', () => {
    draw({ state: 'idle', onTogglePause: vi.fn() });

    expect(screen.queryByTestId('run-chip-pause')).toBeNull();
  });

  it('draws the pause glyph and label while running and not paused', () => {
    draw({ state: 'running', paused: false, onTogglePause: vi.fn() });

    const toggle = screen.getByTestId('run-chip-pause');
    expect(toggle.getAttribute('aria-label')).toBe('Pause the clock');
    expect(screen.getByTestId('icon:fas fa-pause')).toBeTruthy();
  });

  it('draws the resume glyph and label while running and paused', () => {
    draw({ state: 'running', paused: true, onTogglePause: vi.fn() });

    const toggle = screen.getByTestId('run-chip-pause');
    expect(toggle.getAttribute('aria-label')).toBe('Resume the clock');
    expect(screen.getByTestId('icon:fas fa-play')).toBeTruthy();
  });

  it('calls onTogglePause, and only onTogglePause, when pressed', () => {
    const onTogglePause = vi.fn();
    const onStop = vi.fn();
    const onDiscard = vi.fn();
    draw({ state: 'running', onTogglePause, onStop, onDiscard });

    fireEvent.click(screen.getByTestId('run-chip-pause'));

    expect(onTogglePause).toHaveBeenCalledTimes(1);
    expect(onTogglePause).toHaveBeenCalledWith();
    expect(onStop).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });
});

describe('the clock face — fixed advance width', () => {
  it('carries the string form of fontVariant: tabular-nums, which @piju/ui\'s Style type actually admits', () => {
    draw({ state: 'running', face: '0:07' });

    const clock = screen.getByTestId('run-chip-clock') as HTMLElement;
    // A React inline style reads back through the DOM's own camelCase
    // property, exactly as any other CSS property does.
    expect((clock.style as unknown as Record<string, string>).fontVariant).toBe('tabular-nums');
  });

  it('draws in the monospace token, so equal-width digits back the tabular-nums declaration up', () => {
    draw({ state: 'running' });

    const clock = screen.getByTestId('run-chip-clock') as HTMLElement;
    expect(clock.style.fontFamily).toContain('monospace');
  });
});

describe('dataSet — Blade\'s own attribute names, mirrored for a QA script or the Tier B host', () => {
  it('carries data-run-task, data-run-block, data-run-title-said and data-run-state', () => {
    const { container } = draw({ taskId: 91, blockId: 14, title: 'Draft the quarterly letter', state: 'running' });

    const root = container.querySelector('[data-run-chip]') as HTMLElement;

    expect(root).toBeTruthy();
    expect(root.getAttribute('data-run-task')).toBe('91');
    expect(root.getAttribute('data-run-block')).toBe('14');
    expect(root.getAttribute('data-run-title-said')).toBe('Draft the quarterly letter');
    expect(root.getAttribute('data-run-state')).toBe('running');
  });

  it('never wears data-task-id or data-block-id — twenty other files in this product bind those', () => {
    const { container } = draw();

    const root = container.querySelector('[data-run-chip]') as HTMLElement;

    expect(root.hasAttribute('data-task-id')).toBe(false);
    expect(root.hasAttribute('data-block-id')).toBe(false);
  });
});

describe('runChipGate — the blockTaskTime gate, pinned', () => {
  it('is true only when blockId, blockTask and blockTaskTime are all present', () => {
    expect(runChipGate({ blockId: 14, blockTask: 91, blockTaskTime: true })).toBe(true);
  });

  it('is false when blockTaskTime is false — even though a commenter-level row can still have blockTaskDo true', () => {
    // ⚠️ blockTaskDo is deliberately absent from the gate's own input type:
    // it is a different question (web/menu/row.ts's "Mark complete"
    // offer), and reading it here is the exact defect this test exists to
    // catch. A row shaped like `{ blockTaskDo: true, blockTaskTime: false }`
    // must still fail the gate.
    expect(runChipGate({ blockId: 14, blockTask: 91, blockTaskTime: false })).toBe(false);
  });

  it('is false when blockId is null', () => {
    expect(runChipGate({ blockId: null, blockTask: 91, blockTaskTime: true })).toBe(false);
  });

  it('is false when blockTask is null', () => {
    expect(runChipGate({ blockId: 14, blockTask: null, blockTaskTime: true })).toBe(false);
  });
});
