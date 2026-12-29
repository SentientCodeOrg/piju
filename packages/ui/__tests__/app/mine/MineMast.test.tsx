/**
 * `MineMastChips`/`MineMastActions` — exercised the way `Mine.tsx` actually
 * drives them: finished props and callbacks in, no transport. See
 * `MineMast.tsx`'s own docblock for why there are two components here and
 * not one, and for why the quick-add/AI-assist callbacks are asserted only
 * as PRESSED here, never as actually opening anything — that half belongs to
 * `Mine.tsx`'s own suite, which stubs `window.TasksQuickAdd`/
 * `window.TasksPlanWithAi` and asserts the seam itself is called; this file
 * stays about what `MineMastActions` decides on its own.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { MineMastActions, MineMastChips, type MineMastActionsProps, type MineMastChipsProps } from '../../../components/app/mine/MineMast';

function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultChipsProps(overrides: Partial<MineMastChipsProps> = {}): MineMastChipsProps {
  return {
    personalNote: {
      glyph: 'fas fa-user',
      markGlyph: 'fas fa-circle-info',
      word: 'Personal',
      title: 'Personal — only you',
      body: 'Only you can see this board.',
      points: [
        { glyph: 'fas fa-table-columns', text: 'Only you see this board.' },
        { glyph: 'fas fa-user-group', text: 'Nobody else can be added to it.' },
      ],
    },
    countChip: '27 tasks',
    icon,
    ...overrides,
  };
}

function drawChips(overrides: Partial<MineMastChipsProps> = {}) {
  return render(<MineMastChips {...defaultChipsProps(overrides)} />);
}

function defaultActionsProps(overrides: Partial<MineMastActionsProps> = {}): MineMastActionsProps {
  return {
    quickAdd: {
      add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task · Q' },
      aiAssist: { glyph: 'fas fa-wand-magic-sparkles', label: 'Extract with AI', tooltip: 'Turn a brief into tasks' },
    },
    settings: { href: '/mine/settings', label: 'Settings', glyph: 'fas fa-gear' },
    icon,
    onQuickAdd: vi.fn(),
    onAiAssist: vi.fn(),
    onNavigate: vi.fn(),
    ...overrides,
  };
}

function drawActions(overrides: Partial<MineMastActionsProps> = {}) {
  return render(<MineMastActions {...defaultActionsProps(overrides)} />);
}

describe('MineMastChips', () => {
  it('draws the personal-note trigger and the count chip, and opens/closes the popover on press', () => {
    drawChips();

    expect(screen.getByTestId('mine-mast-personal-note').textContent).toContain('Personal');
    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('27 tasks');
    expect(screen.queryByTestId('personal-note-title')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-mast-personal-note'));
    expect(screen.getByTestId('personal-note-title').textContent).toBe('Personal — only you');
    expect(screen.getByTestId('personal-note-body').textContent).toBe('Only you can see this board.');

    fireEvent.click(screen.getByTestId('mine-mast-personal-note'));
    expect(screen.queryByTestId('personal-note-title')).toBeNull();
  });

  it('draws the count chip exactly as handed to it, whichever of the two sentences Mine.tsx chose', () => {
    drawChips({ countChip: '774+ tasks' });

    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('774+ tasks');
  });

  it('rests the glyph and the word at muted, moving both to ink together with the mark once the popover opens — `.tasks-personal-note-btn` sets no colour of its own, so all three inherit `.app-bar-chips`’ `--muted` at rest and the button’s own `[aria-expanded="true"]` `--ink` together (app.css:17697-17717)', () => {
    drawChips();

    const glyphText = screen.getByTestId('icon:fas fa-user').parentElement as HTMLElement;
    const wordText = screen.getByText('Personal');
    const markText = screen.getByTestId('icon:fas fa-circle-info').parentElement as HTMLElement;

    expect(glyphText.style.color).toBe(rgb(light.muted));
    expect(wordText.style.color).toBe(rgb(light.muted));
    expect(markText.style.color).toBe(rgb(light.muted));

    fireEvent.click(screen.getByTestId('mine-mast-personal-note'));

    expect(glyphText.style.color).toBe(rgb(light.ink));
    expect(wordText.style.color).toBe(rgb(light.ink));
    expect(markText.style.color).toBe(rgb(light.ink));
  });

  it('moves the same three on a plain hover, not only while the popover is open', () => {
    drawChips();

    const button = screen.getByTestId('mine-mast-personal-note');
    const glyphText = screen.getByTestId('icon:fas fa-user').parentElement as HTMLElement;

    // ⚠️ `pointerEnter`, NOT `mouseEnter` — react-native-web's hover responder
    // listens on pointer events only (`SettingsTabStrip.test.tsx`'s own
    // identical, measured note).
    fireEvent.pointerEnter(button);
    expect(glyphText.style.color).toBe(rgb(light.ink));

    fireEvent.pointerLeave(button);
    expect(glyphText.style.color).toBe(rgb(light.muted));
  });
});

describe('MineMastActions', () => {
  it('draws quick add and AI assist, and fires the callback for each on press', () => {
    const onQuickAdd = vi.fn();
    const onAiAssist = vi.fn();

    drawActions({ onQuickAdd, onAiAssist });

    expect(screen.getByTestId('mine-mast-quick-add').textContent).toBe('Add task');
    expect(screen.getByTestId('mine-mast-ai-assist').textContent).toBe('Extract with AI');

    fireEvent.click(screen.getByTestId('mine-mast-quick-add'));
    expect(onQuickAdd).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('mine-mast-ai-assist'));
    expect(onAiAssist).toHaveBeenCalledTimes(1);
  });

  it('draws neither quick-add control when quickAdd is null (the reader may not write)', () => {
    drawActions({ quickAdd: null });

    expect(screen.queryByTestId('mine-mast-quick-add')).toBeNull();
    expect(screen.queryByTestId('mine-mast-ai-assist')).toBeNull();
    // The settings gear is unconditional — the reader's own board always has one.
    expect(screen.getByTestId('mine-mast-settings')).toBeTruthy();
  });

  it('draws quick add without AI assist when the workspace has not set AI up', () => {
    drawActions({ quickAdd: { add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task · Q' }, aiAssist: null } });

    expect(screen.getByTestId('mine-mast-quick-add')).toBeTruthy();
    expect(screen.queryByTestId('mine-mast-ai-assist')).toBeNull();
  });

  it('points the settings gear at the given href, through onNavigate — never a real anchor', () => {
    const onNavigate = vi.fn();

    drawActions({ onNavigate, settings: { href: '/mine/settings', label: 'Settings', glyph: 'fas fa-gear' } });

    fireEvent.click(screen.getByTestId('mine-mast-settings'));
    expect(onNavigate).toHaveBeenCalledWith('/mine/settings');
  });
});

it('opens personal help on hover and dismisses it on Escape or leaving the badge', () => {
  drawChips();
  const trigger = screen.getByTestId('mine-mast-personal-note');
  fireEvent.pointerEnter(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  expect(trigger.getAttribute('aria-describedby')).toBe(screen.getByRole('note').id);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('note')).toBeNull();
  fireEvent.pointerLeave(screen.getByTestId('mine-mast-personal'));
  fireEvent.pointerEnter(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  fireEvent.pointerLeave(screen.getByTestId('mine-mast-personal'));
  expect(screen.queryByRole('note')).toBeNull();
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyUp(trigger, { key: 'Enter' });
  // jsdom does not synthesize a native button's keyboard click.
  fireEvent.click(trigger, { detail: 0 });
  expect(screen.getByRole('note')).toBeTruthy();
  fireEvent.blur(trigger);
  expect(screen.queryByRole('note')).toBeNull();
});
