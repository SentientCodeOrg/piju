/**
 * `.tasks-settings-hint`: draws the sentence, and takes a node when a
 * caller needs a link inside it.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { SettingsHint } from '../../../components/app/workspace/SettingsHint';

describe('SettingsHint', () => {
  it('draws a string child', () => {
    render(<SettingsHint>Renaming is safe.</SettingsHint>);

    expect(screen.getByText('Renaming is safe.')).toBeTruthy();
  });

  it('draws a node child', () => {
    render(
      <SettingsHint>
        <span data-testid="inline-link">Go apply</span>
      </SettingsHint>
    );

    expect(screen.getByTestId('inline-link')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(<SettingsHint testID="name-hint">A name.</SettingsHint>);

    expect(screen.getByTestId('name-hint')).toBeTruthy();
  });
});
