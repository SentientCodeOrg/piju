/**
 * `.tasks-team-heading`: the label, the icon slot, and that it announces as
 * a real heading.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { SettingsHeading } from '../../../components/app/workspace/SettingsHeading';

describe('SettingsHeading', () => {
  it('draws the label', () => {
    render(<SettingsHeading label="Plan" />);

    expect(screen.getByText('Plan')).toBeTruthy();
  });

  it('announces as a heading', () => {
    render(<SettingsHeading label="Plan" />);

    const heading = screen.getByText('Plan');

    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.getAttribute('aria-level')).toBe('2');
  });

  it('draws the icon node when given one, and nothing when not', () => {
    const { rerender } = render(<SettingsHeading label="Plan" icon={<i data-testid="glyph" />} />);

    expect(screen.getByTestId('glyph')).toBeTruthy();

    rerender(<SettingsHeading label="Plan" />);

    expect(screen.queryByTestId('glyph')).toBeNull();
  });

  it('carries testID through', () => {
    render(<SettingsHeading label="Plan" testID="plan-heading" />);

    expect(screen.getByTestId('plan-heading')).toBeTruthy();
  });

  it('renders anchor as a real DOM id on the heading, and none when not given', () => {
    const { rerender } = render(<SettingsHeading label="Plan" anchor="workspace-plan" />);

    expect(document.getElementById('workspace-plan')).toBe(screen.getByText('Plan'));

    rerender(<SettingsHeading label="Plan" />);

    expect(document.getElementById('workspace-plan')).toBeNull();
  });
});
