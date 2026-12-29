// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('../parts', () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) =>
    <button onClick={onPress}>{label}</button>,
}));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { rail: 20 } }));
vi.mock('../theme', () => ({
  colour: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
}));

import { PairedScreen } from '../screens/PairedScreen';
import { strings } from '../strings';

afterEach(cleanup);

/**
 * ⚠️ THE DOOR THAT USED TO END IN SILENCE. Scanning a code closed the camera
 * and showed a list — evidence that something worked, and no answer to what.
 */
it('says the pairing took, and where to', () => {
  render(<PairedScreen server="https://web.piju.app" onStart={vi.fn()} />);

  expect(screen.getByText(strings.pairedTitle)).toBeTruthy();
  expect(screen.getByText('https://web.piju.app')).toBeTruthy();
});

/**
 * ⚠️ AND IT SAYS THIS PHONE MAY WRITE, which is the promise the read-only
 * pairing default quietly broke: that device answered 403 to every write for
 * as long as it lived, and the edits were destroyed rather than reported.
 */
it('promises the phone can change things, not only read them', () => {
  render(<PairedScreen server="https://web.piju.app" onStart={vi.fn()} />);

  expect(screen.getByText(strings.pairedBlurb).textContent).toContain('change');
});

it('waits to be dismissed rather than moving on by itself', () => {
  const onStart = vi.fn();

  render(<PairedScreen server="https://web.piju.app" onStart={onStart} />);

  expect(onStart).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText(strings.pairedStart));

  expect(onStart).toHaveBeenCalledOnce();
});
