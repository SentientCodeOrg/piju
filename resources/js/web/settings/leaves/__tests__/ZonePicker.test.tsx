/**
 * The time zone leaf: one combobox, showing the chosen zone's own label when
 * idle, filtering-and-opening a grouped listbox when the reader types, and
 * never handing `onChange` anything that isn't one of `props.options`' own
 * values — the trap the file's own docblock names, now that there is no
 * `<select>` left to fail loudly-ish on the browser's behalf.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ZonePicker, type ZoneOption } from '../ZonePicker';

const ZONES: ZoneOption[] = [
  { value: '', label: 'Use the workspace’s own', region: '' },
  { value: 'Europe/Rome', label: 'Europe/Rome (UTC+02:00)', region: 'Europe' },
  { value: 'Europe/London', label: 'Europe/London (UTC+01:00)', region: 'Europe' },
  { value: 'America/New York', label: 'America/New York (UTC-04:00)', region: 'America' },
  { value: 'UTC', label: 'UTC (UTC+00:00)', region: 'UTC' },
];

function draw(over: Partial<React.ComponentProps<typeof ZonePicker>> = {}) {
  const onChange = vi.fn();

  render(
    <ZonePicker
      label="Time zone"
      hint="Dates and times are shown in this zone."
      searchPlaceholder="Search for a city or region…"
      narrowLabel="Type more to narrow the list"
      options={ZONES}
      value="Europe/Rome"
      onChange={onChange}
      {...over}
    />
  );

  return { onChange, input: screen.getByTestId('account-profile-timezone') as HTMLInputElement };
}

describe('idle', () => {
  it('shows the chosen zone’s own label, and no listbox', () => {
    const { input } = draw();

    expect(input.value).toBe('Europe/Rome (UTC+02:00)');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('draws the label and the hint the Blade drew', () => {
    draw();

    expect(screen.getByText('Time zone')).toBeTruthy();
    expect(screen.getByText('Dates and times are shown in this zone.')).toBeTruthy();
  });

  it('carries the combobox roles a single control needs', () => {
    const { input } = draw();

    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-controls')).toBeTruthy();
  });
});

describe('typing', () => {
  it('filters to what was typed, all words anywhere, and opens the list', () => {
    const { input } = draw();

    fireEvent.change(input, { target: { value: 'lon' } });

    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Europe/London (UTC+01:00)')).toBeTruthy();
    expect(screen.queryByText('America/New York (UTC-04:00)')).toBeNull();
  });

  it('matches on the region as well as the label', () => {
    const { input } = draw({ value: '' });

    fireEvent.change(input, { target: { value: 'america' } });

    expect(screen.getByText('America/New York (UTC-04:00)')).toBeTruthy();
    expect(screen.queryByText('Europe/Rome (UTC+02:00)')).toBeNull();
  });

  it('groups the matches by region under labelled, non-selectable groups', () => {
    const { input } = draw();

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.focus(input);

    const list = screen.getByRole('listbox');
    const groups = list.querySelectorAll('[role="group"]');

    expect(groups).toHaveLength(3);

    // Every group names the heading that carries its own text, and the
    // heading is not itself a selectable row.
    Array.from(groups).forEach((group) => {
      const headingId = group.getAttribute('aria-labelledby');

      expect(headingId).toBeTruthy();
      expect(document.getElementById(headingId as string)?.getAttribute('role')).toBeNull();
    });

    expect(screen.getByText('Europe')).toBeTruthy();
    expect(screen.getByText('America')).toBeTruthy();
    expect(screen.getByText('UTC')).toBeTruthy();
  });

  it('lets a listbox contain only options and groups, per ARIA — no loose presentational text', () => {
    const { input } = draw();

    // Past the ~40 cap too, so the truncation note is on screen alongside a group.
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.focus(input);

    const list = screen.getByRole('listbox');

    Array.from(list.children).forEach((child) => {
      const role = child.getAttribute('role');

      expect(['option', 'group', 'presentation']).toContain(role);

      // The one child allowed to be `presentation` (the truncation note, when
      // it appears) must be taken out of the accessibility tree entirely —
      // a listbox has no legal role for a bare line of prose.
      if (role === 'presentation') expect(child.getAttribute('aria-hidden')).toBe('true');
    });
  });

  it('never calls onChange for text that names no option', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'nowhere in particular' } });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not jump to the default zone the instant the box is cleared', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.change(input, { target: { value: '' } });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Europe/Rome (UTC+02:00)')).toBeTruthy();
  });

  it('commits immediately when what is typed is the exact identifier of an option', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'UTC' } });

    expect(onChange).toHaveBeenCalledWith('UTC');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('the default row', () => {
  it('is always first, and is never filtered out by what was typed', () => {
    const { input } = draw();

    fireEvent.change(input, { target: { value: 'america' } });

    const options = screen.getAllByRole('option');

    expect(options[0]?.getAttribute('data-value')).toBe('');
    expect(options[0]?.textContent).toBe('Use the workspace’s own');
  });

  it('is first to SEE but not first to ARROW to, once a term narrows the list', () => {
    const { input } = draw({ value: '' });

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    const active = document.querySelector('.piju-zone-option.is-active');

    expect(active?.getAttribute('data-value')).toBe('America/New York');
  });

  it('is the first arrow stop when it is the only row on offer at all', () => {
    const { input } = draw();

    fireEvent.change(input, { target: { value: 'nowhere in particular' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    const active = document.querySelector('.piju-zone-option.is-active');

    expect(active?.getAttribute('data-value')).toBe('');
  });

  it('is the first arrow stop again once the term is cleared back to idle', () => {
    const { input } = draw({ value: '' });

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    const active = document.querySelector('.piju-zone-option.is-active');

    expect(active?.getAttribute('data-value')).toBe('');
  });
});

describe('Enter with no arrow-key selection', () => {
  it('picks the one option that matches the typed term', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'lon' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('Europe/London');
  });

  it('picks the first non-default match — the same row ArrowDown would land on — when several match', () => {
    const { input, onChange } = draw({ value: '' });

    // Matches both Europe zones; Europe/Rome leads them in the server's own order.
    fireEvent.change(input, { target: { value: 'europe' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('Europe/Rome');
  });

  it('does nothing with an empty term', () => {
    const { input, onChange } = draw();

    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('does nothing when the typed term matches no option', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'nowhere in particular' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('reopening after a close', () => {
  it('reopens on a click on the still-focused input after Escape closed it', () => {
    const { input } = draw();

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.mouseDown(input);

    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('reopens on a click on the still-focused input after a pick closed it', () => {
    const { input, onChange } = draw();

    fireEvent.focus(input);
    fireEvent.click(screen.getByText('Europe/London (UTC+01:00)'));
    expect(onChange).toHaveBeenCalledWith('Europe/London');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.mouseDown(input);

    expect(screen.getByRole('listbox')).toBeTruthy();
  });
});

describe('the listbox’s own layout', () => {
  it('sits in flow right after the input, not absolutely positioned over it', () => {
    const { input } = draw();

    fireEvent.focus(input);

    const list = screen.getByRole('listbox');

    // A following sibling in normal flow — not a portal, not an overlay —
    // so nothing above it in the DOM can clip it with `overflow: hidden`.
    expect(input.nextElementSibling).toBe(list);

    const styleText = document.querySelector('style')?.textContent ?? '';
    const listboxRule = styleText.match(/\.piju-zone-listbox\s*\{[^}]*\}/)?.[0] ?? '';

    expect(listboxRule).not.toMatch(/position:\s*absolute/);
  });
});

describe('choosing a row', () => {
  it('ArrowDown to a row and Enter picks it', () => {
    const { input, onChange } = draw();

    // Every label carries its own offset ("UTC+02:00" and so on), so "utc"
    // alone would match every zone — "+00:00" only names the UTC row itself.
    // One ArrowDown reaches it: a typed term puts the matches ahead of the
    // always-present default row in the arrow order (see "the default row").
    fireEvent.change(input, { target: { value: '+00:00' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('UTC');
  });

  it('a click on a row picks it', () => {
    const { input, onChange } = draw();

    fireEvent.focus(input);
    fireEvent.click(screen.getByText('Europe/London (UTC+01:00)'));

    expect(onChange).toHaveBeenCalledWith('Europe/London');
  });

  it('Escape closes the list and restores the chosen label without picking anything', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('Europe/Rome (UTC+02:00)');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a blur with no pick restores the chosen label, never leaving text and value disagreeing', () => {
    const { input, onChange } = draw();

    fireEvent.change(input, { target: { value: 'america' } });
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('Europe/Rome (UTC+02:00)');
  });
});

describe('truncation', () => {
  const MANY: ZoneOption[] = [
    { value: '', label: 'Use the workspace’s own', region: '' },
    ...Array.from({ length: 45 }, (_, index) => ({
      value: `Zone/${index}`,
      label: `Zone ${index}`,
      region: 'Everywhere',
    })),
  ];

  it('shows a "type more" row past ~40 matches, and loses it once narrowed', () => {
    const onChange = vi.fn();

    render(
      <ZonePicker
        label="Time zone"
        hint="Dates and times are shown in this zone."
        searchPlaceholder="Search…"
        narrowLabel="Type more to narrow the list"
        options={MANY}
        value=""
        onChange={onChange}
      />
    );

    const input = screen.getByTestId('account-profile-timezone');

    fireEvent.focus(input);
    expect(screen.getByText('Type more to narrow the list')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'Zone 4' } });
    expect(screen.queryByText('Type more to narrow the list')).toBeNull();
  });
});

describe('Escape and the dialog behind the picker', () => {
  it('stops at the picker while the list is open, and passes through once it is closed', () => {
    const reached: string[] = [];
    const onDocumentKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') reached.push('document');
    };
    document.addEventListener('keydown', onDocumentKey);

    try {
      draw();
      const input = screen.getByRole('combobox');
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'rome' } });
      expect(input.getAttribute('aria-expanded')).toBe('true');

      fireEvent.keyDown(input, { key: 'Escape' });
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(reached).toEqual([]);

      fireEvent.keyDown(input, { key: 'Escape' });
      expect(reached).toEqual(['document']);
    } finally {
      document.removeEventListener('keydown', onDocumentKey);
    }
  });
});
