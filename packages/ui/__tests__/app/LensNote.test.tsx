/**
 * `LensNote` — "You are looking at one workspace", and the one press that
 * clears it. `app.partials.workspace-lens` as a component.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LensNote } from '../../components/app/LensNote';

describe('LensNote', () => {
  it('draws the sentence and both glyphs', () => {
    render(
      <LensNote
        text="You are looking at Acme's workspace."
        clearLabel="Show every workspace"
        icon={<span data-testid="lens-icon" />}
        clearIcon={<span data-testid="lens-clear-icon" />}
        onClear={vi.fn()}
      />
    );

    expect(screen.getByText("You are looking at Acme's workspace.")).toBeTruthy();
    expect(screen.getByTestId('lens-icon')).toBeTruthy();
    expect(screen.getByTestId('lens-clear-icon')).toBeTruthy();
  });

  it('fires onClear when the clear link is pressed', () => {
    const onClear = vi.fn();

    render(
      <LensNote
        text="You are looking at Acme's workspace."
        clearLabel="Show every workspace"
        icon={<span />}
        clearIcon={<span />}
        onClear={onClear}
      />
    );

    fireEvent.click(screen.getByTestId('lens-note-clear'));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('carries a link role on the clear control', () => {
    render(
      <LensNote
        text="You are looking at Acme's workspace."
        clearLabel="Show every workspace"
        icon={<span />}
        clearIcon={<span />}
        onClear={vi.fn()}
      />
    );

    expect(screen.getByTestId('lens-note-clear').getAttribute('role')).toBe('link');
  });

  it('defaults the root testID to lens-note, and takes an explicit one', () => {
    const { rerender } = render(
      <LensNote text="Narrowed." clearLabel="Clear" icon={<span />} clearIcon={<span />} onClear={vi.fn()} />
    );

    expect(screen.getByTestId('lens-note')).toBeTruthy();

    rerender(
      <LensNote
        text="Narrowed."
        clearLabel="Clear"
        icon={<span />}
        clearIcon={<span />}
        onClear={vi.fn()}
        testID="lens-note-activity"
      />
    );

    expect(screen.getByTestId('lens-note-activity')).toBeTruthy();
  });
});
