/**
 * The three small text pieces: a hint paragraph, a secondary detail line, and
 * a section heading with its trailing rule.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { Detail, Heading, Hint } from '../../components/system/Hint';

describe('Hint', () => {
  it('draws a string child', () => {
    render(<Hint>Superadmins are granted from a shell.</Hint>);

    expect(screen.getByText('Superadmins are granted from a shell.')).toBeTruthy();
  });

  it('draws a node child, such as a link inside a sentence', () => {
    render(
      <Hint>
        See <span data-testid="inline-link">the audit log</span> for details.
      </Hint>
    );

    expect(screen.getByTestId('inline-link')).toBeTruthy();
  });
});

describe('Detail', () => {
  it('draws its child', () => {
    render(<Detail>Never signed in</Detail>);

    expect(screen.getByText('Never signed in')).toBeTruthy();
  });
});

describe('Heading', () => {
  it('draws the label', () => {
    render(<Heading label="Workspaces" />);

    expect(screen.getByText('Workspaces')).toBeTruthy();
  });

  it('draws an icon before the label when given', () => {
    render(<Heading label="Workspaces" icon={<span data-testid="heading-icon" />} />);

    expect(screen.getByTestId('heading-icon')).toBeTruthy();
  });
});
