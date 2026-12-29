/**
 * The tinted callout box: a tone picks its background/border/text triple, a
 * string child is wrapped and coloured, a node child sits in a column body
 * beside the optional icon, and an icon node draws beside that body.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { light } from '../../../tokens';
import { Notice } from '../Notice';

/** `getComputedStyle` normalises a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('Notice', () => {
  it('defaults to the info tone: surface-2 background, line border, ink-soft text', () => {
    render(<Notice testID="notice">A plain notice.</Notice>);

    const box = screen.getByTestId('notice');
    const text = screen.getByText('A plain notice.');

    expect(getComputedStyle(box).backgroundColor).toBe(rgb(light['surface-2']));
    expect(getComputedStyle(box).borderColor).toBe(rgb(light.line));
    expect(getComputedStyle(text).color).toBe(rgb(light['ink-soft']));
  });

  it('draws the success tone in forest-tint / forest-ink', () => {
    render(
      <Notice tone="success" testID="notice">
        Saved.
      </Notice>
    );

    const box = screen.getByTestId('notice');
    const text = screen.getByText('Saved.');

    expect(getComputedStyle(box).backgroundColor).toBe(rgb(light['forest-tint']));
    expect(getComputedStyle(box).borderColor).toBe(rgb(light['forest-tint']));
    expect(getComputedStyle(text).color).toBe(rgb(light['forest-ink']));
  });

  it('draws the warning tone in gold-tint / gold-ink', () => {
    render(
      <Notice tone="warning" testID="notice">
        The Resend key is missing.
      </Notice>
    );

    const box = screen.getByTestId('notice');
    const text = screen.getByText('The Resend key is missing.');

    expect(getComputedStyle(box).backgroundColor).toBe(rgb(light['gold-tint']));
    expect(getComputedStyle(box).borderColor).toBe(rgb(light['gold-tint']));
    expect(getComputedStyle(text).color).toBe(rgb(light['gold-ink']));
  });

  it('draws the danger tone in brick-tint / brick-ink', () => {
    render(
      <Notice tone="danger" testID="notice">
        That failed.
      </Notice>
    );

    const box = screen.getByTestId('notice');
    const text = screen.getByText('That failed.');

    expect(getComputedStyle(box).backgroundColor).toBe(rgb(light['brick-tint']));
    expect(getComputedStyle(box).borderColor).toBe(rgb(light['brick-tint']));
    expect(getComputedStyle(text).color).toBe(rgb(light['brick-ink']));
  });

  it('wraps a string child in a Text carrying the tone colour', () => {
    render(<Notice>Just a sentence.</Notice>);

    expect(getComputedStyle(screen.getByText('Just a sentence.')).color).toBe(rgb(light['ink-soft']));
  });

  it('renders a node child as given, not wrapped in a Text', () => {
    render(
      <Notice>
        <span data-testid="custom-body">custom</span>
      </Notice>
    );

    expect(screen.getByTestId('custom-body')).toBeTruthy();
  });

  it('stacks several node children in a column body, not beside each other', () => {
    render(
      <Notice testID="notice">
        <span data-testid="line-a">title</span>
        <span data-testid="line-b">body</span>
      </Notice>
    );

    const box = screen.getByTestId('notice');
    const body = screen.getByTestId('line-a').parentElement;

    expect(body).not.toBeNull();
    expect(body).not.toBe(box);
    expect(getComputedStyle(body!).flexDirection).toBe('column');
    expect(screen.getByTestId('line-b').parentElement).toBe(body);
  });

  it('draws the icon node when given', () => {
    render(<Notice icon={<i data-testid="notice-icon" />}>With an icon.</Notice>);

    expect(screen.getByTestId('notice-icon')).toBeTruthy();
  });

  it('draws no icon when none is given', () => {
    render(<Notice testID="notice">No icon.</Notice>);

    expect(screen.getByTestId('notice').querySelector('[data-testid="notice-icon"]')).toBeNull();
  });
});
