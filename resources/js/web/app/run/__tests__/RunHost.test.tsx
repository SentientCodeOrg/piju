/**
 * `RunHost` — the one piece of container state behind every `RunChip` and
 * the single `RunPresence` on the Today card.
 *
 * ⚠️ `write.ts` IS MOCKED, `seams.ts` IS ONLY PARTLY — `flash`/`confirmThen`
 * are stubbed so the swap question and every refusal can be asserted on
 * directly; `runChip` (the pure arithmetic `RunHost` reads for
 * `bankedMinutes`/`dayOf`/`elapsedSeconds`) is left REAL, exactly
 * `SpaceCreateHost.test.tsx`'s own `write.ts` mock and `seams.test.ts`'s own
 * "real modules, not stubs" reasoning combined. `web/runChip.ts` is imported
 * statically so the seam is already on `window` before any test renders —
 * `RunHost`'s own clock-deriving effect (`./runClock.ts`) then takes its
 * synchronous branch and every render is settled by the time `render()`
 * returns, with nothing to await.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const { flash, confirmThen } = vi.hoisted(() => ({ flash: vi.fn(), confirmThen: vi.fn() }));

vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, flash, confirmThen };
});

import '../../../runChip';

import { RunHost, type RunHostParts, type RunHostProps } from '../RunHost';
import type { OpenRun, RunPresenceLabels } from '@piju/ui/components/app/run/RunPresence';

function openRun(overrides: Partial<OpenRun> = {}): OpenRun {
  return {
    taskId: 1,
    startedAt: '2026-09-07T09:00:00.000Z',
    elapsedSeconds: 120,
    title: 'Task A',
    elapsedSaid: '2m',
    canStop: true,
    canDiscard: true,
    unattended: false,
    proposedMinutes: 2,
    // A run is unpaused unless a test says otherwise — `OpenRun.paused`,
    // added 2026-09-15 with the pause verb.
    paused: false,
    ...overrides,
  };
}

function labels(): RunPresenceLabels {
  return {
    runStop: 'Stop the clock',
    runDiscard: 'Throw the clock away',
    runPresence: 'The clock you have running',
    runPause: 'Pause the clock',
    runResume: 'Resume the clock',
  };
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** A thin harness exposing every `RunHostParts` member as a button/reading, the shape a real `RunChipSlot`/today-card container would drive. */
function Harness(props: Omit<RunHostProps, 'children' | 'labels' | 'icon'> & { onParts?: (parts: RunHostParts) => void }): React.ReactElement {
  return (
    <RunHost run={props.run} labels={labels()} icon={icon} testID="run">
      {(parts) => {
        props.onParts?.(parts);

        return (
          <div>
            <div data-testid="run-task">{parts.run === null ? 'none' : String(parts.run.taskId)}</div>
            <div data-testid="run-face">{parts.face}</div>
            {parts.presence}
            <button data-testid="start-a" onClick={() => parts.start(1, 'Task A')}>
              start a
            </button>
            <button data-testid="start-b" onClick={() => parts.start(2, 'Task B')}>
              start b
            </button>
            <button data-testid="stop-with-block" onClick={() => parts.stop(55)}>
              stop with block
            </button>
            <button data-testid="stop-no-block" onClick={() => parts.stop(null)}>
              stop no block
            </button>
            <button data-testid="discard" onClick={() => parts.discard()}>
              discard
            </button>
            <button data-testid="toggle-pause" onClick={() => parts.togglePause?.()}>
              toggle pause
            </button>
          </div>
        );
      }}
    </RunHost>
  );
}

function ok(body: Record<string, unknown> = {}): { kind: 'ok'; body: Record<string, unknown> } {
  return { kind: 'ok', body };
}

function refused(error: string | null): { kind: 'refused'; error: string | null; body: Record<string, unknown> } {
  return { kind: 'refused', error, body: {} };
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  confirmThen.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-09-07T09:02:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('idle', () => {
  it('draws no run and an empty face', () => {
    render(<Harness run={null} />);

    expect(screen.getByTestId('run-task').textContent).toBe('none');
    expect(screen.getByTestId('run-face').textContent).toBe('');
  });

  it('starting posts the bare endpoint and adopts the answer, with the pressed title carried forward', async () => {
    post.mockResolvedValueOnce(
      ok({ timer: { task_id: 1, started_at: '2026-09-07T09:02:00.000Z', elapsed_seconds: 0, unattended: false, proposed_minutes: 0 } }),
    );

    render(<Harness run={null} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('start-a'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/items/1/timer/start', {});
    expect(screen.getByTestId('run-task').textContent).toBe('1');
  });

  it('a refused start leaves the run at null and flashes the server-s own words', async () => {
    post.mockResolvedValueOnce(refused('That task has been deleted.'));

    render(<Harness run={null} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('start-a'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('run-task').textContent).toBe('none');
    expect(flash).toHaveBeenCalledWith('That task has been deleted.');
  });
});

describe('running', () => {
  it('a press on the SAME task does nothing at all — no post, no confirm', () => {
    render(<Harness run={openRun({ taskId: 1 })} />);

    fireEvent.click(screen.getByTestId('start-a'));

    expect(post).not.toHaveBeenCalled();
    expect(confirmThen).not.toHaveBeenCalled();
  });

  it('a press on ANOTHER task asks the swap question, naming the running task and what it is worth, and writes nothing yet', () => {
    render(<Harness run={openRun({ taskId: 1, title: 'Task A', startedAt: '2026-09-07T09:00:00.000Z', elapsedSeconds: 120 })} />);

    fireEvent.click(screen.getByTestId('start-b'));

    expect(post).not.toHaveBeenCalled();
    expect(confirmThen).toHaveBeenCalledTimes(1);

    const request = confirmThen.mock.calls[0][0] as { title: string; body: string; confirm: string; icon: string; onConfirm: () => void };

    // No `PijuT` global in this test, so `t()` answers every key with the
    // key itself — proving the RIGHT keys are used, which is this file's
    // own business; the translated sentence is `lang/*/app.php`'s.
    expect(request.title).toBe('run_swap_title');
    expect(request.body).toBe('run_swap_body');
    expect(request.confirm).toBe('run_swap_confirm');
    expect(request.icon).toBe('fa-stopwatch');
  });

  it('confirming the swap stops the old run (no block) THEN, sequenced, starts the new one', async () => {
    post.mockResolvedValueOnce(ok({ entry_id: 9, task_id: 1, total_minutes: 4 }));
    post.mockResolvedValueOnce(
      ok({ timer: { task_id: 2, started_at: '2026-09-07T09:02:00.000Z', elapsed_seconds: 0, unattended: false, proposed_minutes: 0 } }),
    );

    render(<Harness run={openRun({ taskId: 1, startedAt: '2026-09-07T09:00:00.000Z', elapsedSeconds: 120 })} />);

    fireEvent.click(screen.getByTestId('start-b'));

    const request = confirmThen.mock.calls[0][0] as { onConfirm: () => void };

    await act(async () => {
      request.onConfirm();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenNthCalledWith(
      1,
      '/timer/stop',
      expect.objectContaining({ started_at: '2026-09-07T09:00:00.000Z' }),
    );
    // ⚠️ NO `block_id` ON A SWAP'S OWN STOP — the reader is pressing ▶ on a
    // DIFFERENT row; that row's block says nothing true about the run being
    // stopped (`web/runChip.ts:1090-1101`).
    expect(post.mock.calls[0][1]).not.toHaveProperty('block_id');
    expect(post).toHaveBeenNthCalledWith(2, '/items/2/timer/start', {});
    expect(screen.getByTestId('run-task').textContent).toBe('2');
  });

  it('a stop pressed from a cluster carries its own block_id; a stop from the presence line sends none', async () => {
    post.mockResolvedValue(ok({ entry_id: 1, task_id: 1, total_minutes: 2 }));

    const { unmount } = render(<Harness run={openRun()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-with-block'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/stop', expect.objectContaining({ block_id: 55 }));

    unmount();
    post.mockClear();
    post.mockResolvedValue(ok({ entry_id: 2, task_id: 1, total_minutes: 2 }));

    render(<Harness run={openRun()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-no-block'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).not.toHaveProperty('block_id');
  });

  it('the stop names the exact clock it means, and the day it started on, in whole minutes', async () => {
    post.mockResolvedValueOnce(ok({ entry_id: 1, task_id: 1, total_minutes: 2 }));

    render(<Harness run={openRun({ startedAt: '2026-09-07T09:00:00.000Z', elapsedSeconds: 120 })} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-no-block'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/stop', {
      minutes: 2,
      entry_date: '2026-09-07',
      note: null,
      started_at: '2026-09-07T09:00:00.000Z',
    });
  });

  /**
   * ⚠️ THE FREEZE MATTERS FOR MONEY, NOT ONLY FOR THE FACE. `web/runChip.ts`'s
   * own `elapsedSeconds()` is a plain instant-plus-skew with no notion of
   * `paused`, so reading it straight would let a stop pressed after a long
   * pause bank the whole gap as worked time — `RunHost.tsx`'s own
   * `frozenElapsedSeconds()` exists to stop exactly that. `elapsedSeconds:
   * 120` would bank 7 minutes if the five real minutes advanced below leaked
   * in; frozen, it still banks the 2 the server actually measured.
   */
  it('a stop pressed while paused banks the frozen figure, never wall-clock time that passed since the pause', async () => {
    post.mockResolvedValueOnce(ok({ entry_id: 1, task_id: 1, total_minutes: 2 }));

    render(<Harness run={openRun({ startedAt: '2026-09-07T08:00:00.000Z', elapsedSeconds: 120, paused: true })} />);

    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000);
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-no-block'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/stop', {
      minutes: 2,
      entry_date: '2026-09-07',
      note: null,
      started_at: '2026-09-07T08:00:00.000Z',
    });
  });

  it('past RUNAWAY_SECONDS a stop proposes no figure and posts nothing', () => {
    render(<Harness run={openRun({ startedAt: '2026-09-07T00:00:00.000Z', elapsedSeconds: 7 * 3600 })} />);

    fireEvent.click(screen.getByTestId('stop-no-block'));

    expect(post).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('run_stop_unattended', 'warning');
  });

  it('past RUNAWAY_SECONDS the swap question is refused the same way, before anything is asked', () => {
    render(<Harness run={openRun({ taskId: 1, startedAt: '2026-09-07T00:00:00.000Z', elapsedSeconds: 7 * 3600 })} />);

    fireEvent.click(screen.getByTestId('start-b'));

    expect(confirmThen).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('run_stop_unattended', 'warning');
  });

  it('a refused stop leaves the clock running and flashes the server-s own words', async () => {
    post.mockResolvedValueOnce(refused('That block is not yours.'));

    render(<Harness run={openRun()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-with-block'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('run-task').textContent).toBe('1');
    expect(flash).toHaveBeenCalledWith('That block is not yours.');
  });

  it('discard writes nothing but clears the clock', async () => {
    post.mockResolvedValueOnce(ok({ discarded: true }));

    render(<Harness run={openRun()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('discard'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/discard', {});
    expect(screen.getByTestId('run-task').textContent).toBe('none');
  });

  it('one press at a time — a second start while the first is still on the wire changes nothing', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );

    render(<Harness run={null} />);

    fireEvent.click(screen.getByTestId('start-a'));
    fireEvent.click(screen.getByTestId('start-a'));
    fireEvent.click(screen.getByTestId('start-b'));

    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst?.(ok({ timer: { task_id: 1, started_at: '2026-09-07T09:02:00.000Z', elapsed_seconds: 0 } }));
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('the presence line, rendered through the real component, stops the SAME run with no block', async () => {
    post.mockResolvedValueOnce(ok({ entry_id: 1, task_id: 1, total_minutes: 2 }));

    render(<Harness run={openRun()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('run-presence-stop'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/stop', expect.not.objectContaining({ block_id: expect.anything() }));
    expect(screen.getByTestId('run-task').textContent).toBe('none');
  });
});

describe('pause/resume', () => {
  it('pausing a going run posts the bare endpoint and the presence line flips to the resume label', async () => {
    post.mockResolvedValueOnce(
      ok({
        timer: { task_id: 1, started_at: '2026-09-07T09:00:00.000Z', elapsed_seconds: 120, unattended: false, proposed_minutes: 2, paused: true },
      }),
    );

    render(<Harness run={openRun({ taskId: 1, startedAt: '2026-09-07T09:00:00.000Z', elapsedSeconds: 120, paused: false })} />);

    expect(screen.getByTestId('run-presence-pause').getAttribute('aria-label')).toBe('Pause the clock');

    await act(async () => {
      fireEvent.click(screen.getByTestId('toggle-pause'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/pause', {});
    expect(screen.getByTestId('run-presence-pause').getAttribute('aria-label')).toBe('Resume the clock');
  });

  it('toggling an already-paused run posts the resume endpoint and adopts the fresh startedAt', async () => {
    post.mockResolvedValueOnce(
      ok({
        timer: { task_id: 1, started_at: '2026-09-07T09:05:00.000Z', elapsed_seconds: 120, unattended: false, proposed_minutes: 2, paused: false },
      }),
    );

    render(<Harness run={openRun({ taskId: 1, startedAt: '2026-09-07T08:00:00.000Z', elapsedSeconds: 120, paused: true })} />);

    expect(screen.getByTestId('run-presence-pause').getAttribute('aria-label')).toBe('Resume the clock');

    await act(async () => {
      fireEvent.click(screen.getByTestId('toggle-pause'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/timer/resume', {});
    expect(screen.getByTestId('run-presence-pause').getAttribute('aria-label')).toBe('Pause the clock');
  });

  it('a refused pause leaves the run exactly as it was and flashes the server-s own words', async () => {
    post.mockResolvedValueOnce(refused('Somebody else already paused it.'));

    render(<Harness run={openRun({ taskId: 1, paused: false })} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('toggle-pause'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(flash).toHaveBeenCalledWith('Somebody else already paused it.');
    expect(screen.getByTestId('run-presence-pause').getAttribute('aria-label')).toBe('Pause the clock');
  });

  it('one press at a time — a second toggle while the first is still on the wire posts nothing more', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );

    render(<Harness run={openRun({ taskId: 1, paused: false })} />);

    fireEvent.click(screen.getByTestId('toggle-pause'));
    fireEvent.click(screen.getByTestId('toggle-pause'));

    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst?.(ok({ timer: { task_id: 1, started_at: '2026-09-07T09:00:00.000Z', elapsed_seconds: 120, paused: true } }));
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('does nothing at all when nothing is running', () => {
    render(<Harness run={null} />);

    fireEvent.click(screen.getByTestId('toggle-pause'));

    expect(post).not.toHaveBeenCalled();
  });
});

describe('resync', () => {
  it('adopts a fresh `run` prop once nothing is on the wire', () => {
    const { rerender } = render(<Harness run={openRun({ taskId: 1 })} />);

    expect(screen.getByTestId('run-task').textContent).toBe('1');

    rerender(<Harness run={openRun({ taskId: 1, title: 'Task A', canStop: false, canDiscard: false })} />);

    // Same run, a fresh reading (another tab, another prop) — the presence
    // line's own gates should already reflect it: no ⏹ offered.
    expect(screen.queryByTestId('run-presence-stop')).toBeNull();
  });

  it('a resync that lands mid-press is skipped, never taking the clock the reader is mid-stop on', async () => {
    let resolveStop: ((value: unknown) => void) | undefined;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStop = resolve;
        }),
    );

    const { rerender } = render(<Harness run={openRun({ taskId: 1 })} />);

    fireEvent.click(screen.getByTestId('stop-no-block'));

    // A reload lands while the stop is still in flight — the OLD run comes
    // back as a fresh prop object naming the same run.
    rerender(<Harness run={openRun({ taskId: 1 })} />);

    expect(screen.getByTestId('run-task').textContent).toBe('1');

    await act(async () => {
      resolveStop?.(ok({ entry_id: 1, task_id: 1, total_minutes: 2 }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('run-task').textContent).toBe('none');
  });
});
