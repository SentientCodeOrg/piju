/**
 * `SectionPanel` — quick add's section panel, driven as the real component.
 * See the batch's report for the mutation table this suite stands guard
 * over.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SectionPanel, type SectionPanelProps } from '../../../../components/app/quickAdd/panels/SectionPanel';
import type { Section } from '../../../../components/app/quickAdd/quickAddSpec';

const LABELS = { noSections: 'This space has no sections to file into.', sectionDone: 'completes the task' };

function section(overrides: Partial<Section> = {}): Section {
  return { id: 1, name: 'Doing', ...overrides };
}

/**
 * `SearchOverlay.test.tsx`'s own stub: a glyph is a marked, empty span. The
 * channel is REQUIRED on every view in this family (`QuickAddIcon`'s own
 * docblock), so every suite has to hand one in — which is the point: a test
 * that could leave it out is a test that would not notice a component drawing
 * a Unicode stand-in instead.
 */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function drawProps(overrides: Partial<SectionPanelProps> = {}): SectionPanelProps {
  return {
    labels: LABELS,
    icon,
    known: true,
    sections: [],
    chosen: null,
    onPick: vi.fn(),
    testID: 'section-panel',
    ...overrides,
  };
}

function draw(overrides: Partial<SectionPanelProps> = {}) {
  return render(<SectionPanel {...drawProps(overrides)} />);
}

describe('SectionPanel', () => {
  it('draws the whole-sentence empty text for a personal board, which has no sections at all', () => {
    draw({ sections: [], known: true });

    expect(screen.getByTestId('section-panel-empty').textContent).toBe(LABELS.noSections);
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 4. `box.ts:2989-2996`'s own gate hides "No
   * sections yet" until the destination's vocabulary has actually answered —
   * an empty list mid-fetch is not the same sentence as a space that truly
   * has none, and a component gating on `sections.length === 0` alone cannot
   * tell them apart. This is the case that would have passed before `known`
   * existed: an empty list, mid-fetch, drawing nothing.
   */
  it('draws no empty sentence while the vocabulary is still in flight, even with an empty list', () => {
    draw({ sections: [], known: false });

    expect(screen.queryByTestId('section-panel-empty')).toBeNull();
  });

  it('draws the empty sentence once the vocabulary has landed empty', () => {
    draw({ sections: [], known: true });

    expect(screen.getByTestId('section-panel-empty').textContent).toBe(LABELS.noSections);
  });

  /**
   * ⚠️ THE MARKS ARE THE INJECTED ONES, NEVER CHARACTERS THIS FILE PICKED. An
   * earlier draft of this panel declared an OPTIONAL `icon` with a plain-text
   * stand-in behind it, and nothing in this suite noticed — which is how three
   * separate batches each invented one, each a little differently. The channel
   * is required now, and this is the case that says the panel threads it.
   */
  it('draws the tick from the injected icon channel, never a character of its own', () => {
    const doing = section({ id: 1, name: 'Doing' });

    draw({ sections: [doing], chosen: doing });

    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(screen.getByTestId('section-panel-row-1').textContent).not.toContain('\u2713');
  });

  it('draws a row per section once a space board is picked, ticking the chosen one', () => {
    const doing = section({ id: 1, name: 'Doing' });
    const done = section({ id: 2, name: 'Done' });

    draw({ sections: [doing, done], chosen: done });

    expect(screen.queryByTestId('section-panel-empty')).toBeNull();
    expect(screen.getByTestId('section-panel-row-1').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('section-panel-row-2').getAttribute('aria-pressed')).toBe('true');
  });

  it('says a done section completes the task, quietly, on its own row', () => {
    const doing = section({ id: 1, name: 'Doing', is_done: false });
    const done = section({ id: 2, name: 'Done', is_done: true });

    draw({ sections: [doing, done] });

    expect(screen.queryByTestId('section-panel-row-1-hint')).toBeNull();
    expect(screen.getByTestId('section-panel-row-2-hint').textContent).toBe(LABELS.sectionDone);
  });

  it('appends #id only where two sections share a name, keeping a done hint alongside it', () => {
    const a = section({ id: 1, name: 'Doing', is_done: false });
    const b = section({ id: 2, name: 'Doing', is_done: true });
    const lone = section({ id: 3, name: 'Backlog' });

    draw({ sections: [a, b, lone] });

    expect(screen.getByTestId('section-panel-row-1-hint').textContent).toBe('#1');
    // The done hint survives the collision, joined with the id rather than
    // replaced by it — `nameCollisions()` appends, it does not overwrite.
    expect(screen.getByTestId('section-panel-row-2-hint').textContent).toBe(`${LABELS.sectionDone} · #2`);
    expect(screen.queryByTestId('section-panel-row-3-hint')).toBeNull();
  });

  it('calls onPick with the pressed section unconditionally, including the one already chosen', () => {
    const onPick = vi.fn();
    const doing = section({ id: 1, name: 'Doing' });

    draw({ sections: [doing], chosen: doing, onPick });

    fireEvent.click(screen.getByTestId('section-panel-row-1'));

    expect(onPick).toHaveBeenCalledWith(doing);
  });
});
