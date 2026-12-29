/**
 * `LabelPanel` — quick add's label panel, driven as the real component. See
 * the batch's report for the mutation table this suite stands guard over.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LabelPanel, type LabelPanelProps } from '../../../../components/app/quickAdd/panels/LabelPanel';
import type { Label } from '../../../../components/app/quickAdd/quickAddSpec';

const LABELS = { noLabels: 'This space offers no labels.' };

function label(overrides: Partial<Label> = {}): Label {
  return { id: 1, name: 'Bug', color: '#dc4a4f', ...overrides };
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

function drawProps(overrides: Partial<LabelPanelProps> = {}): LabelPanelProps {
  return {
    labels: LABELS,
    icon,
    known: true,
    available: [],
    chosen: [],
    onToggle: vi.fn(),
    testID: 'label-panel',
    ...overrides,
  };
}

function draw(overrides: Partial<LabelPanelProps> = {}) {
  return render(<LabelPanel {...drawProps(overrides)} />);
}

describe('LabelPanel', () => {
  it('draws the empty sentence for a personal board, which offers no labels at all', () => {
    draw({ available: [], known: true });

    expect(screen.getByTestId('label-panel-empty').textContent).toBe(LABELS.noLabels);
    expect(screen.queryByTestId('label-panel-rows')?.children.length ?? 0).toBe(0);
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 4. `box.ts:2896-2906`'s own `drawLabelRows()`
   * hides "No labels yet" until the space's vocabulary has actually landed —
   * an empty list and an unanswered fetch are different sentences, and a
   * component that gates on `available.length === 0` alone cannot tell them
   * apart. This is the case that would have passed before `known` existed:
   * an empty list, mid-fetch, drawing nothing.
   */
  it('draws no empty sentence while the vocabulary is still in flight, even with an empty list', () => {
    draw({ available: [], known: false });

    expect(screen.queryByTestId('label-panel-empty')).toBeNull();
  });

  it('draws the empty sentence once the vocabulary has landed empty', () => {
    draw({ available: [], known: true });

    expect(screen.getByTestId('label-panel-empty').textContent).toBe(LABELS.noLabels);
  });

  /**
   * ⚠️ THE MARKS ARE THE INJECTED ONES, NEVER CHARACTERS THIS FILE PICKED. An
   * earlier draft of this panel declared an OPTIONAL `icon` with a plain-text
   * stand-in behind it, and nothing in this suite noticed — which is how three
   * separate batches each invented one, each a little differently. The channel
   * is required now, and this is the case that says the panel threads it.
   */
  it('draws the tick from the injected icon channel, never a character of its own', () => {
    const bug = label({ id: 1, name: 'Bug' });

    draw({ available: [bug], chosen: [bug] });

    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(screen.getByTestId('label-panel-row-1').textContent).not.toContain('\u2713');
  });

  it('draws a row per available label once a space board is picked, and no empty sentence', () => {
    const bug = label({ id: 1, name: 'Bug' });
    const idea = label({ id: 2, name: 'Idea', color: null });

    draw({ available: [bug, idea] });

    expect(screen.queryByTestId('label-panel-empty')).toBeNull();
    expect(screen.getByTestId('label-panel-row-1').textContent).toContain('Bug');
    expect(screen.getByTestId('label-panel-row-2').textContent).toContain('Idea');
    // Only a label carrying a colour draws the dot.
    expect(screen.queryByTestId('label-panel-row-1-dot')).not.toBeNull();
    expect(screen.queryByTestId('label-panel-row-2-dot')).toBeNull();
  });

  it('ticks every label the sentence already carries, by id', () => {
    const bug = label({ id: 1, name: 'Bug' });
    const idea = label({ id: 2, name: 'Idea' });

    draw({ available: [bug, idea], chosen: [idea] });

    expect(screen.getByTestId('label-panel-row-1').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('label-panel-row-2').getAttribute('aria-pressed')).toBe('true');
  });

  it('calls onToggle on every press, whether the label is already chosen or not — this panel never closes itself', () => {
    const onToggle = vi.fn();
    const bug = label({ id: 1, name: 'Bug' });
    const idea = label({ id: 2, name: 'Idea' });

    draw({ available: [bug, idea], chosen: [bug], onToggle });

    fireEvent.click(screen.getByTestId('label-panel-row-1'));
    expect(onToggle).toHaveBeenCalledWith(bug);

    fireEvent.click(screen.getByTestId('label-panel-row-2'));
    expect(onToggle).toHaveBeenCalledWith(idea);

    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 3. `box.ts:2912`/`:2935`'s own `toggleLabel()`
   * re-focuses the pressed row after every toggle, because this is the one
   * panel that stays open for several presses in a row. In React,
   * `QuickAddHost.tsx` (another agent's file) carries a `useLayoutEffect`,
   * keyed on the sentence's own value, that puts focus back on the SENTENCE
   * field on every keystroke — and toggling a label rewrites that value (a
   * `#name` token), so that ancestor effect fires on every press too. This
   * harness stands in for exactly that ancestor: a `useLayoutEffect` that
   * steals focus to a decoy field whenever a `value` changes, wired to fire
   * from the SAME `onToggle` call `LabelPanel` makes. Because React runs
   * `useLayoutEffect`s child-before-parent and `useEffect`s strictly after
   * every layout effect in the tree, `LabelPanel`'s own fix (a plain
   * `useEffect`) has to win this even though the ancestor's effect runs
   * later in the layout phase — which is the whole point of using `useEffect`
   * rather than racing it in the same phase.
   */
  it('keeps the focus on the pressed row even against an ancestor effect that steals it back to a sentence field', () => {
    const bug = label({ id: 1, name: 'Bug' });

    function Harness(): React.ReactElement {
      const [value, setValue] = React.useState('Buy milk');
      const decoyRef = React.useRef<HTMLInputElement | null>(null);

      // Stands in for `QuickAddHost.tsx`'s own caret `useLayoutEffect`,
      // which the finding names as "part of the cause… another agent owns".
      React.useLayoutEffect(() => {
        decoyRef.current?.focus();
      }, [value]);

      return (
        <div>
          <input ref={decoyRef} data-testid="decoy-sentence-field" defaultValue={value} />
          <LabelPanel
            {...drawProps({
              available: [bug],
              chosen: [],
              onToggle: () => setValue((current) => current + ' #Bug'),
            })}
          />
        </div>
      );
    }

    render(<Harness />);

    const row = screen.getByTestId('label-panel-row-1');

    // A real mousedown moves focus to the clicked focusable element before
    // the press handler ever runs — the fact `box.ts`'s own comment on
    // `Pressable`'s `onPressDown` names directly. jsdom's `fireEvent.click`
    // does not itself reproduce that browser step, so it is set explicitly.
    row.focus();
    expect(document.activeElement).toBe(row);

    fireEvent.click(row);

    // Without this panel's own `useEffect`, the ancestor's `useLayoutEffect`
    // above would be the last word and `document.activeElement` would be the
    // decoy field — exactly the measured defect ("activeElement is the
    // sentence input after the press").
    expect(document.activeElement).toBe(row);
    expect(document.activeElement).not.toBe(screen.getByTestId('decoy-sentence-field'));
  });
});
