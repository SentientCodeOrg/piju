import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { storedAppearance } from '@piju/core/store/store';
import { DesktopWork } from '../DesktopWork';
import { DEFAULT_LOOK, parseLook, saveLook, type DesktopLook } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';

function Host({ db }: { db: Awaited<ReturnType<typeof localDb>> }) {
  const [look, setLook] = useState<DesktopLook>(DEFAULT_LOOK);
  return <DesktopWork db={db} today={TODAY} online={false} look={look} onLook={async wanted => {
    setLook(await saveLook(db, null, look, wanted));
  }} />;
}

describe('desktop appearance', () => {
  it('paints a chosen theme from SQLite without a network round trip', async () => {
    const db = await localDb();
    render(<Host db={db} />);
    // The account menu's Appearance row, as on the web.
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Appearance' }));
    // Settings is a modal over the page (S0).
    const page = () => within(screen.getByRole('dialog', { name: 'Appearance' }));
    fireEvent.click(await page().findByRole('button', { name: 'Dark' }));
    await waitFor(async () => expect(parseLook(await storedAppearance(db))).toEqual({ ...DEFAULT_LOOK, theme: 'dark' }));
    expect(page().getByRole('button', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true');
  });

  it("offers the web's whole row — each answer saved the moment it is picked", async () => {
    const db = await localDb();
    render(<Host db={db} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Appearance' }));
    fireEvent.click(await screen.findByTestId('appearance-density-choice-compact'));
    fireEvent.click(screen.getByTestId('appearance-pure-black-label'));
    fireEvent.click(screen.getByTestId('appearance-high-contrast-label'));
    fireEvent.click(screen.getByTestId('appearance-mute-colours-label'));
    fireEvent.click(screen.getByTestId('appearance-text-size-choice-larger'));
    fireEvent.click(screen.getByTestId('appearance-postit-choice-lilac'));
    fireEvent.click(screen.getByTestId('appearance-reduce-motion-label'));
    await waitFor(async () => expect(parseLook(await storedAppearance(db))).toEqual({
      ...DEFAULT_LOOK, density: 'compact', pureBlack: true, highContrast: true, muteColours: true, textSize: 'larger', postitColour: 'lilac', reduceMotion: true,
    }));
    // No Dock outside a Mac's app window.
    expect(screen.queryByTestId('appearance-app-icon')).toBeNull();
  });
});
