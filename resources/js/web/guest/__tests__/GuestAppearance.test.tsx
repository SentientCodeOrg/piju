/**
 * `GuestAppearance` supplies `var(--…)` strings for every token `light`
 * names, and nothing else — the whole point being that the cascade, not this
 * component, decides what each one resolves to.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { light } from '../../../tokens';
import { useTokens } from '../../../ui/tokens';
import { GuestAppearance } from '../GuestAppearance';

function Probe(): React.ReactElement {
  const tokens = useTokens();

  return (
    <>
      <span data-testid="ink">{tokens.ink}</span>
      <span data-testid="accent">{tokens.accent}</span>
    </>
  );
}

describe('GuestAppearance', () => {
  it('hands every Tier A component a var(--…) string, never a resolved colour', () => {
    render(
      <GuestAppearance>
        <Probe />
      </GuestAppearance>
    );

    expect(screen.getByTestId('ink').textContent).toBe('var(--ink)');
    expect(screen.getByTestId('accent').textContent).toBe('var(--accent)');
  });

  it('names every token light.ts declares, with no gap and nothing extra', () => {
    let seen: Record<string, string> = {};

    function All(): null {
      seen = useTokens() as unknown as Record<string, string>;
      return null;
    }

    render(
      <GuestAppearance>
        <All />
      </GuestAppearance>
    );

    for (const name of Object.keys(light)) {
      expect(seen[name]).toBe(`var(--${name})`);
    }

    expect(Object.keys(seen).sort()).toEqual(Object.keys(light).sort());
  });
});
