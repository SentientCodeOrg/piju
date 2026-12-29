/**
 * `MineAgendaComposerGhost` — the dashed hover preview (and the open popover's
 * slot marker). The inline composer this file once pinned is `QuickCreatePopover`
 * now; see `QuickCreatePopover.test.tsx`.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { MineAgendaComposerGhost } from '../MineAgendaComposer';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

describe('the ghost', () => {
  it('carries data-mine-agenda-ghost, aria-hidden, and no other role', () => {
    render(<MineAgendaComposerGhost start={540} minutes={60} windowStart={0} hourHeightPx={96} icon={icon} testID="ghost" />);

    const node = screen.getByTestId('ghost');

    expect(node.getAttribute('data-mine-agenda-ghost')).toBe('');
    expect(node.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the add glyph and the unstated start clock, never a range', () => {
    render(<MineAgendaComposerGhost start={540} minutes={90} windowStart={0} hourHeightPx={96} icon={icon} testID="ghost" />);

    expect(screen.queryByTestId('icon:fas fa-plus')).not.toBeNull();
    expect(screen.getByTestId('ghost').textContent).toContain('09:00');
    expect(screen.getByTestId('ghost').textContent).not.toContain('–');
  });

  it('reads 12h when timeFormat is 12h — plan D9/D10', () => {
    render(<MineAgendaComposerGhost start={540} minutes={90} windowStart={0} hourHeightPx={96} icon={icon} timeFormat="12h" testID="ghost" />);

    expect(screen.getByTestId('ghost').textContent).toContain('9:00 AM');
  });
});
