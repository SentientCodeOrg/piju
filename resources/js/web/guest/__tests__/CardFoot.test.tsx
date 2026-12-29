/**
 * The card foot: the copyright line always draws, the line above it only
 * when a caller passes one, and the gap between them follows from whether
 * that line was actually rendered.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { CardFoot } from '../CardFoot';

const FOOT = { notice: '© 2026', holder: 'PiJu, Inc.', href: 'https://piju.app' };

describe('CardFoot', () => {
  it('draws the copyright notice and a real link to the holder', () => {
    render(<CardFoot foot={FOOT} />);

    const link = screen.getByText('PiJu, Inc.');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('https://piju.app');
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(screen.getByText(/© 2026/).textContent).toContain('PiJu, Inc.');
  });

  it('draws no line above the copyright, and no top margin, when above is omitted', () => {
    const { container } = render(<CardFoot foot={FOOT} />);

    const paragraphs = container.querySelectorAll('p');

    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].style.marginTop).toBe('0px');
  });

  it('draws the given node above the copyright, with a 6px gap', () => {
    const { container } = render(<CardFoot above={<span>Back to sign in</span>} foot={FOOT} />);

    const paragraphs = container.querySelectorAll('p');

    expect(paragraphs).toHaveLength(2);
    expect(screen.getByText('Back to sign in')).toBeTruthy();
    expect(paragraphs[1].style.marginTop).toBe('6px');
  });
});
