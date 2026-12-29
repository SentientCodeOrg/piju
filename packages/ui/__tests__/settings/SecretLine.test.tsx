/**
 * The revealed-once value line: draws the value, swaps the copy button's
 * label once copied, and calls onCopy — never touches a clipboard itself.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SecretLine } from '../../components/settings/SecretLine';

describe('SecretLine', () => {
  it('draws the label and the value', () => {
    render(
      <SecretLine
        label="Mail address"
        value="tasks-abc123@mail.piju.app"
        copyLabel="Copy"
        copiedLabel="Copied"
        onCopy={vi.fn()}
        copied={false}
      />
    );

    expect(screen.getByText('Mail address')).toBeTruthy();
    expect(screen.getByText('tasks-abc123@mail.piju.app')).toBeTruthy();
  });

  it('calls onCopy from the copy button', () => {
    const onCopy = vi.fn();

    render(
      <SecretLine
        label="Mail address"
        value="tasks-abc123@mail.piju.app"
        copyLabel="Copy"
        copiedLabel="Copied"
        onCopy={onCopy}
        copied={false}
      />
    );

    fireEvent.click(screen.getByText('Copy'));

    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('shows copiedLabel instead of copyLabel once copied', () => {
    render(
      <SecretLine
        label="Mail address"
        value="tasks-abc123@mail.piju.app"
        copyLabel="Copy"
        copiedLabel="Copied"
        onCopy={vi.fn()}
        copied
      />
    );

    expect(screen.queryByText('Copy')).toBeNull();
    expect(screen.getByText('Copied')).toBeTruthy();
  });

  it('draws the hint when given', () => {
    render(
      <SecretLine
        label="Mail address"
        value="tasks-abc123@mail.piju.app"
        copyLabel="Copy"
        copiedLabel="Copied"
        onCopy={vi.fn()}
        copied={false}
        hint="Forward a task here."
      />
    );

    expect(screen.getByText('Forward a task here.')).toBeTruthy();
  });
});
