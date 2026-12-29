/**
 * `usePlanRowContextMenu` — the backlog row's right-click.
 *
 * ⚠️ WHAT THESE PIN IS A REGRESSION AGAINST BLADE, not a new control.
 * `web/menu/row.ts` routes its own `contextmenu` by `PLAN_TARGETS`
 * (`'.tasks-plan-row[data-plan-task]'`, `:258`); a React row writes the
 * attribute and never the class, so that branch has matched nothing since the
 * flip. The first test is the fix; the rest are the rules the vanilla branch
 * keeps and that a later edit could quietly drop.
 */

import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// `vi.mock` is hoisted above every `const` in this file, so the spy it closes
// over has to be hoisted with it — `vi.hoisted`, the house pattern.
const { openPlanRowMenuSpy } = vi.hoisted(() => ({ openPlanRowMenuSpy: vi.fn() }));

vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, openPlanRowMenu: openPlanRowMenuSpy };
});

import { usePlanRowContextMenu } from '../usePlanRowContextMenu';

function Screen(props: { children?: React.ReactNode }): React.ReactElement {
  usePlanRowContextMenu();

  return <div>{props.children}</div>;
}

/** A real `contextmenu`, at a stated point — what a right-click delivers. */
function rightClick(on: Element, at: { x: number; y: number } = { x: 40, y: 60 }): MouseEvent {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y });

  on.dispatchEvent(event);

  return event;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('usePlanRowContextMenu', () => {
  it('opens the backlog row menu on the row that was right-clicked, at the pointer', () => {
    const { getByTestId } = render(
      <Screen>
        <div data-plan-task="42" data-testid="row">
          <span data-testid="title">Draft the launch checklist</span>
        </div>
      </Screen>
    );

    const event = rightClick(getByTestId('title'), { x: 128, y: 256 });

    expect(openPlanRowMenuSpy).toHaveBeenCalledTimes(1);
    expect(openPlanRowMenuSpy.mock.calls[0]?.[0]).toBe(getByTestId('row'));
    expect(openPlanRowMenuSpy.mock.calls[0]?.[1]).toEqual({ x: 128, y: 256 });
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a press outside any backlog row to whoever else wants it', () => {
    const { getByTestId } = render(
      <Screen>
        <div data-testid="elsewhere">the clock</div>
      </Screen>
    );

    const event = rightClick(getByTestId('elsewhere'));

    expect(openPlanRowMenuSpy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  /**
   * `standsDownFor()`'s own rule. Nothing in today's row trips it — the title
   * is a `Pressable`, never an `<a>` — so this is the guard proving itself
   * against markup the row does not have YET, which is the only way it can be
   * proved before the day a row gains a rename field.
   */
  it('stands down inside a control that owns its own menu', () => {
    const { getByTestId } = render(
      <Screen>
        <div data-plan-task="42">
          <input data-testid="rename" defaultValue="Draft the launch checklist" />
        </div>
      </Screen>
    );

    const event = rightClick(getByTestId('rename'));

    expect(openPlanRowMenuSpy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does not stand down for a control the row marked as passing through', () => {
    const { getByTestId } = render(
      <Screen>
        <div data-plan-task="42" data-testid="row">
          <a href="/items/42/open" data-menu-through data-testid="title">
            Draft the launch checklist
          </a>
        </div>
      </Screen>
    );

    rightClick(getByTestId('title'));

    expect(openPlanRowMenuSpy).toHaveBeenCalledTimes(1);
    expect(openPlanRowMenuSpy.mock.calls[0]?.[0]).toBe(getByTestId('row'));
  });

  it('stops answering once the screen is gone', () => {
    const { getByTestId, unmount } = render(
      <Screen>
        <div data-plan-task="42" data-testid="row">
          <span data-testid="title">Draft the launch checklist</span>
        </div>
      </Screen>
    );

    const row = getByTestId('row');

    document.body.appendChild(row);
    unmount();

    rightClick(row);

    expect(openPlanRowMenuSpy).not.toHaveBeenCalled();

    row.remove();
  });
});
