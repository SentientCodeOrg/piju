/**
 * `SettingsTabStrip` — roving tabIndex, wrapping arrow keys that move focus
 * AND selection, a click that moves selection only (checklist item 23).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../tokens';
import { CoarsePointerProvider } from '@piju/ui/components/app/spaceSettings/pointer';
import { SettingsTabStrip } from '../SettingsTabStrip';
import type { SpaceSettingsTab, SpaceSettingsTabKey } from '@piju/ui/components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const SIX: SpaceSettingsTab[] = [
  { key: 'sections', label: 'Sections', icon: 'fa-table-columns' },
  { key: 'labels', label: 'Labels', icon: 'fa-tag' },
  { key: 'fields', label: 'Custom fields', icon: 'fa-list-check' },
  { key: 'tabs', label: 'Tabs', icon: 'fa-table-cells-large' },
  { key: 'share', label: 'Share', icon: 'fa-globe' },
  { key: 'space', label: 'Space', icon: 'fa-sliders' },
];

function renderStrip(active: SpaceSettingsTabKey, onSelect = vi.fn()) {
  render(<SettingsTabStrip tabs={SIX} active={active} label="Settings" icon={icon} onSelect={onSelect} testID="strip" />);

  return onSelect;
}

describe('the six tabs', () => {
  it('render with role="tab" and the row is a tablist, never hidden', () => {
    renderStrip('sections');

    const list = screen.getByRole('tablist', { name: 'Settings' });

    expect(list.hasAttribute('hidden')).toBe(false);
    expect(screen.getAllByRole('tab')).toHaveLength(6);
  });

  it('the selected tab is aria-selected, tabIndex 0; the rest are not, tabIndex -1', () => {
    renderStrip('labels');

    const on = screen.getByRole('tab', { name: 'Labels' });
    const off = screen.getByRole('tab', { name: 'Sections' });

    expect(on.getAttribute('aria-selected')).toBe('true');
    expect(on.getAttribute('tabIndex') ?? on.tabIndex.toString()).toBe('0');
    expect(off.getAttribute('aria-selected')).toBe('false');
    expect(off.getAttribute('tabIndex') ?? off.tabIndex.toString()).toBe('-1');
  });
});

describe('keyboard wrapping', () => {
  it('ArrowRight from the last tab selects the first, and focuses it', () => {
    const onSelect = renderStrip('space');

    const last = screen.getByRole('tab', { name: 'Space' });

    last.focus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });

    expect(onSelect).toHaveBeenCalledWith('sections', true);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Sections' }));
  });

  it('ArrowLeft from the first tab selects the last, and focuses it', () => {
    const onSelect = renderStrip('sections');

    const first = screen.getByRole('tab', { name: 'Sections' });

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });

    expect(onSelect).toHaveBeenCalledWith('space', true);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Space' }));
  });

  it('ArrowRight from the middle moves to the next tab', () => {
    const onSelect = renderStrip('labels');

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Labels' }), { key: 'ArrowRight' });

    expect(onSelect).toHaveBeenCalledWith('fields', true);
  });
});

describe('a mouse click', () => {
  it('selects without moving focus (moveFocus is false)', () => {
    const onSelect = renderStrip('sections');

    fireEvent.click(screen.getByRole('tab', { name: 'Custom fields' }));

    expect(onSelect).toHaveBeenCalledWith('fields', false);
  });
});

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

describe('the pill’s own states (N8)', () => {
  // ⚠️ FIX BATCH — `tabFocused` used to draw app-nav.css:152-157's ring from
  // `state.focused`, which is PLAIN focus and rings on every mouse click too;
  // it also beat `resources/css/piju-ui.css:72-75`'s own central ring outright,
  // since `@piju/ui` styles land inline. Deleted rather than corrected — the
  // central rule now draws the only ring a tab gets, keyed on real
  // `:focus-visible`, which this jsdom-only render cannot itself exercise (no
  // stylesheet is loaded here). What IS this file's business is proving the
  // local ring stays gone: a focused tab must carry no `outline*` of its own,
  // on a mouse click or otherwise, or it would fight the central rule again.
  it('draws no local outline on focus — the ring is the central sheet’s job now', () => {
    renderStrip('sections');

    const tab = screen.getByTestId('strip-labels');

    fireEvent.focus(tab);

    expect(tab.style.outlineStyle).not.toBe('solid');
    expect(tab.style.outlineWidth).toBe('');
    expect(tab.style.outlineColor).toBe('');
  });

  it('inks the WORD as well as the pill on hover — app-nav.css:144-150 sets both', () => {
    renderStrip('sections');

    const tab = screen.getByTestId('strip-labels');
    const word = tab.querySelector('div[dir="auto"]:last-child') as HTMLElement;

    expect(word.style.color).toBe(rgb(light.muted));

    // ⚠️ `pointerEnter`, NOT `mouseEnter` — react-native-web's hover responder
    // listens on the pointer events, and a `mouseEnter` flips nothing at all
    // (measured, not assumed).
    fireEvent.pointerEnter(tab);

    expect(tab.style.backgroundColor).toBe(rgb(light['surface-2']));
    expect(word.style.color).toBe(rgb(light.ink));

    fireEvent.pointerLeave(tab);

    expect(word.style.color).toBe(rgb(light.muted));
  });

  it('leaves the SELECTED tab’s own colours alone under the pointer', () => {
    renderStrip('sections');

    const tab = screen.getByTestId('strip-sections');

    fireEvent.pointerEnter(tab);

    expect(tab.style.backgroundColor).toBe(rgb(light.accent));
  });
});

describe('the fine-pointer density (N1)', () => {
  it('leaves the pill at its own 28px padding with a mouse', () => {
    renderStrip('sections');

    expect(screen.getByTestId('strip-sections').style.minHeight).toBe('');
  });

  it('grows it to 40 on a thumb — app-nav.css:138-142', () => {
    render(
      <CoarsePointerProvider coarse>
        <SettingsTabStrip tabs={SIX} active="sections" label="Settings" icon={icon} onSelect={vi.fn()} testID="strip" />
      </CoarsePointerProvider>
    );

    expect(screen.getByTestId('strip-sections').style.minHeight).toBe('40px');
  });
});
