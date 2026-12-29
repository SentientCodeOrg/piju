/**
 * `.tasks-field`: the label, the control it wraps, the optional hint below
 * it, and the visually-hidden caption the language select needs.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { FieldRow } from '../../../components/app/workspace/FieldRow';

describe('FieldRow', () => {
  it('draws the label and the control', () => {
    render(
      <FieldRow label="Language">
        <span data-testid="control" />
      </FieldRow>
    );

    expect(screen.getByText('Language')).toBeTruthy();
    expect(screen.getByTestId('control')).toBeTruthy();
  });

  it('draws no hint when none is given', () => {
    render(
      <FieldRow label="Language">
        <span />
      </FieldRow>
    );

    expect(screen.queryByText(/hint/i)).toBeNull();
  });

  it('draws the hint under the control when given one', () => {
    render(
      <FieldRow label="Language" hint="Applies to new members.">
        <span />
      </FieldRow>
    );

    expect(screen.getByText('Applies to new members.')).toBeTruthy();
  });

  it('keeps the label in the tree, off the canvas, when hideLabel is set', () => {
    render(
      <FieldRow label="Language" hideLabel>
        <span />
      </FieldRow>
    );

    const label = screen.getByText('Language');

    expect(label).toBeTruthy();
    expect(getComputedStyle(label).position).toBe('absolute');
  });

  it('carries testID through', () => {
    render(
      <FieldRow label="Language" testID="language-field">
        <span />
      </FieldRow>
    );

    expect(screen.getByTestId('language-field')).toBeTruthy();
  });
});
