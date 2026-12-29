/**
 * The Usage page's stat tile and the grid that lays a row of them out.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { StatCard, StatGrid } from '../../components/system/StatCard';

describe('StatCard', () => {
  it('draws the value and the label', () => {
    render(<StatCard label="Workspaces" value="340" />);

    expect(screen.getByText('340')).toBeTruthy();
    expect(screen.getByText('Workspaces')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(<StatCard label="Workspaces" value="340" testID="stat-workspaces" />);

    expect(screen.getByTestId('stat-workspaces')).toBeTruthy();
  });
});

describe('StatGrid', () => {
  it('draws every card it is given', () => {
    render(
      <StatGrid>
        <StatCard label="Workspaces" value="340" />
        <StatCard label="Accounts" value="812" />
      </StatGrid>
    );

    expect(screen.getByText('340')).toBeTruthy();
    expect(screen.getByText('812')).toBeTruthy();
  });
});
