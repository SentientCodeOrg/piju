/**
 * `Avatar` — the first disc in Tier A, ported from `person-disc.blade.php`
 * and `team-disc.blade.php`. General on purpose: no Files vocabulary, so the
 * masthead batch (4c) can draw the audience pile and the roster rows with
 * the same file.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { Avatar } from '../Avatar';

describe('a person with no photo', () => {
  it('draws the initials', () => {
    render(<Avatar initials="MR" testID="avatar" />);

    expect(screen.getByTestId('avatar').textContent).toBe('MR');
  });

  it('draws no <img>', () => {
    const { container } = render(<Avatar initials="MR" testID="avatar" />);

    expect(container.querySelector('img')).toBeNull();
  });

  it('is round — the disc\'s own default shape', () => {
    render(<Avatar initials="MR" testID="avatar" />);

    expect(screen.getByTestId('avatar').style.borderTopLeftRadius).toBe('10px');
  });
});

describe('a person with a photo', () => {
  it('draws the image instead of the letters', () => {
    const { container } = render(<Avatar initials="MR" avatar="https://example.test/marta.jpg" testID="avatar" />);

    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('https://example.test/marta.jpg');
  });
});

describe('a team', () => {
  it('is a square, never a circle', () => {
    render(<Avatar initials="MK" team testID="avatar" />);

    expect(screen.getByTestId('avatar').style.borderTopLeftRadius).toBe('6px');
  });

  it('carries no photo, ever, even when one is given', () => {
    const { container } = render(<Avatar initials="MK" team avatar="https://example.test/marketing.jpg" testID="avatar" />);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('avatar').textContent).toBe('MK');
  });
});

describe('size', () => {
  it('defaults to 20px — .tasks-person--sm\'s own diameter', () => {
    render(<Avatar initials="MR" testID="avatar" />);

    const el = screen.getByTestId('avatar');
    expect(el.style.width).toBe('20px');
    expect(el.style.height).toBe('20px');
  });

  it('takes a caller-given size instead', () => {
    render(<Avatar initials="MR" size={32} testID="avatar" />);

    const el = screen.getByTestId('avatar');
    expect(el.style.width).toBe('32px');
    expect(el.style.height).toBe('32px');
    expect(el.style.borderTopLeftRadius).toBe('16px');
  });
});
