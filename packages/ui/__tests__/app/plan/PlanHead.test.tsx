/**
 * `PlanHead` — `.tasks-plan-head`'s own three-slot row. Layout only; the
 * three children are opaque nodes this file never inspects.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { PlanHead } from '../../../components/app/plan/PlanHead';

describe('PlanHead', () => {
  it('draws all three slots, in order: stepper, capacity, tools', () => {
    render(
      <PlanHead
        testID="plan-head"
        stepper={<div data-testid="slot-stepper">stepper</div>}
        capacity={<div data-testid="slot-capacity">capacity</div>}
        tools={<div data-testid="slot-tools">tools</div>}
      />
    );

    const head = screen.getByTestId('plan-head');
    const children = Array.from(head.querySelectorAll('[data-testid^="slot-"]')).map((node) => node.getAttribute('data-testid'));

    expect(children).toEqual(['slot-stepper', 'slot-capacity', 'slot-tools']);
  });

  // Defect B — reproduced with a screenshot: the ⋯ panel's lower half
  // painted invisible, cut by a clean edge exactly where this row ends.
  // `@piju/ui`'s `View` is `position: relative; z-index: 0` on every node,
  // so a popover's own `zIndex: 30` is trapped inside its own ancestor's
  // stacking context — only raising THIS row above the backlog/clock row
  // that follows it escapes that. `MineBoardColumn.tsx`'s own
  // `raised`/`headRaised` pair is the precedent: scoped to the open state,
  // never left on. See `PlanHead.tsx`'s own top docblock's `raised`
  // paragraph.
  it('does not raise its stacking when raised is absent or false', () => {
    const { rerender } = render(<PlanHead testID="plan-head" stepper={null} capacity={null} tools={null} />);

    expect(getComputedStyle(screen.getByTestId('plan-head')).zIndex).not.toBe('1');

    rerender(<PlanHead testID="plan-head" stepper={null} capacity={null} tools={null} raised={false} />);

    expect(getComputedStyle(screen.getByTestId('plan-head')).zIndex).not.toBe('1');
  });

  it('raises its own stacking above z-index: 0 siblings while raised is true', () => {
    render(<PlanHead testID="plan-head" stepper={null} capacity={null} tools={null} raised />);

    expect(getComputedStyle(screen.getByTestId('plan-head')).zIndex).toBe('1');
  });
});
