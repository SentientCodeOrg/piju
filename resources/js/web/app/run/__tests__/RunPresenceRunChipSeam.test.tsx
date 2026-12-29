/**
 * `RunPresence` against the REAL `web/runChip.ts` — the one test in this
 * product that runs that module's DOM guard against React's own output,
 * rather than mocking `web/seams.ts` and only ever proving a call was
 * made.
 *
 * ⚠️ WHY THIS EXISTS. `RunPresence.tsx` used to draw the exact attribute
 * `web/runChip.ts`'s own guard (`document.querySelector('[data-run-presence]')`,
 * `web/runChip.ts:391`) looks for. `useRunClock` (`../runClock.ts`) dynamically
 * imports that module — for its PURE half only (`runFrom`/`elapsedSeconds`/
 * `faceOf`/`bankedMinutes`/`dayOf`) — the moment ANY page has a run: Home's
 * Today card, `/plan`, `/mine`'s agenda. Module evaluation runs top to
 * bottom, so the guard found React's line too, bound the module's LIVE half
 * to it, and `presence.hidden = run === null` — the MODULE's own `run`,
 * which starts and stays `null` on a React page because every write here
 * goes through `write.ts`'s `post()`, never `window.TasksRunChip` — hid the
 * line for as long as anything was running. Reported as "it used to appear
 * on top of the page, now it doesn't"; fixed 2026-09-15 by giving
 * `RunPresence.tsx` its own marker (`data-run-presence-react`, never the
 * bare vanilla name — see that file's own docblock).
 *
 * ⚠️ NO UNIT TEST OF `RunPresence`/`RunHost` COULD HAVE CAUGHT THIS. Every
 * one of them renders the component and asserts its OWN output; none of
 * them ever runs `web/runChip.ts`'s module-scope code against that output, so
 * none could see the module reach in and flip `hidden` back on behind
 * React's back. `RunHost.test.tsx` even imports `web/runChip.ts` statically —
 * but at the TOP of that file, before any `render()`, when the document
 * carries no presence line yet; the guard bails there for an entirely
 * different, legitimate reason and never runs again (ES module caching).
 * This file instead evaluates the module AFTER React has rendered, against
 * the SAME real `document`, by clearing the module registry first — the
 * `vi.resetModules()` + dynamic-import harness `web/__tests__/taskUndo.test.ts`
 * and `web/__tests__/noteMenu.test.ts` already use for exactly this reason (a
 * fresh, unmocked evaluation of a module's top level, once per test, against
 * a document under the test's control). It was `new Function('window',
 * 'document', source)` while the module was a classic script.
 *
 * ⚠️ `window.fetch` IS STUBBED, DELIBERATELY, BEFORE THE MODULE LOADS. Its
 * own guard reads `if (!presence || !host.fetch) return;` (`host` is this
 * very window, under the module's own local name) — jsdom carries
 * no `fetch` of its own, so without a stub the module would bail on the
 * SECOND half of that condition even against the UNFIXED component, and
 * this test would pass for the wrong reason, proving nothing about the DOM
 * guard the regression was actually about. Never called in this file: every
 * path this test exercises returns before either half's `window.fetch` read
 * is reached, whichever way the DOM guard goes.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunPresence, type OpenRun, type RunPresenceLabels } from '@piju/ui/components/app/run/RunPresence';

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
    taskId: 1,
    startedAt: '2026-09-15T09:00:00.000Z',
    elapsedSeconds: 22,
    title: 'Draft the launch checklist',
    elapsedSaid: '0:22',
    canStop: true,
    canDiscard: true,
    unattended: false,
    proposedMinutes: 0,
    paused: false,
    ...overrides,
  };
}

/**
 * `web/runChip.ts`, evaluated FRESH against the REAL `window`/`document`,
 * AFTER React has rendered.
 *
 * ⚠️ `resetModules()` IS WHAT `new Function('window', 'document', source)` WAS.
 * The module is TypeScript now, so there is no classic script left to hand a
 * window to — but the property this test needs is unchanged and is the reason
 * the harness existed at all: a module's top level runs ONCE per registry, and
 * this file's own static-import neighbours (`RunHost.test.tsx`) already spent
 * that one evaluation at a moment when the document carried no presence line.
 * Clearing the registry and importing again re-runs the DOM guard against the
 * document as it stands NOW, which is exactly what is under test. The real
 * globals, not a sandboxed `host` object: the module writes
 * `window.TasksRunChip` onto the real window, and `web/seams.ts`'s `runChip()`
 * (which `RunHost`'s own writes read) only ever reads that one.
 */
async function loadRunChip(): Promise<void> {
  vi.resetModules();

  await import('../../../runChip');
}

describe('web/runChip.ts, loaded for real, against a rendered RunPresence', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as unknown as Record<string, unknown>).TasksRunChip;
  });

  it('never finds the React line, so it never hides it', async () => {
    render(
      <RunPresence
        run={run()}
        face="0:22"
        labels={labels()}
        icon={icon}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onTogglePause={vi.fn()}
        testID="run-presence"
      />,
    );

    // ⚠️ FOUND BY `testID`, NOT BY EITHER DATA ATTRIBUTE — this has to locate
    // the line the same way regardless of which marker it carries, so a
    // regression back to the bare vanilla name fails at the `hidden`
    // assertion below (the actual mechanism this test is about) rather than
    // crashing on a selector that suddenly matches nothing.
    const line = screen.getByTestId('run-presence');

    // Sanity, matching what the bug report measured on the running page:
    // correct content, mounted, and not hidden — before the module ever runs.
    expect(line.textContent).toContain('Draft the launch checklist');
    expect(line.textContent).toContain('0:22');
    expect(line.hidden).toBe(false);

    await loadRunChip();

    // ⚠️ THE ASSERTION THE REGRESSION BROKE, CHECKED FIRST — the whole point
    // of this test. If `web/runChip.ts`'s DOM guard finds this node, it binds,
    // and `presence.hidden = run === null` (the module's OWN run, always
    // null on a React page) sets this straight back to `true` — invisible,
    // `[hidden]{display:none!important}`, despite every prop still being
    // correct. On the unfixed component this line is exactly where the
    // regression showed up: everything above passed, and this flipped true.
    expect(line.hidden).toBe(false);

    // The marker itself, as the explanation for why: React's own, never the
    // bare vanilla name `web/runChip.ts`'s guard looks for.
    expect(line.hasAttribute('data-run-presence-react')).toBe(true);
    expect(line.hasAttribute('data-run-presence')).toBe(false);

    // The live half is assigned only PAST the guard — its absence is the
    // direct proof the guard never bound here.
    const chip = (window as unknown as Record<string, unknown>).TasksRunChip as Record<string, unknown> | undefined;

    expect(chip?.stop).toBeUndefined();
    expect(chip?.discard).toBeUndefined();

    // And the PURE half — the whole reason `useRunClock` loads this module
    // on a React page at all — is exported unconditionally, before the
    // guard, so it must still be there regardless of how the guard goes.
    expect(typeof chip?.faceOf).toBe('function');
    expect(typeof chip?.runFrom).toBe('function');
  });
});
