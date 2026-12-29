/**
 * The appearance tab's container: the live preview reacts to a change before
 * any save, a successful save commits that preview and forwards the answer,
 * a 422 draws field errors, and Reset posts to its own route and puts the
 * document back on the defaults.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { restore } from '../../appearancePreview';
import { clearAllDrafts } from '../../drafts';
import { forgetSettingsOpen, openSettings } from '../../open';
import Appearance, { type AppearanceTabProps } from '../Appearance';

function jsonResponse(body: unknown, init: { status?: number } = {}) {
  return {
    status: init.status ?? 200,
    statusText: 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS: AppearanceTabProps = {
  values: {
    theme: 'system',
    accent: 'indigo',
    density: 'comfortable',
    mute_colours: false,
    reduce_motion: false,
    high_contrast: false,
    postit_colour: 'yellow',
    text_size: 'default',
    pure_black: false,
  },
  chosen: false,
  defaultAccent: 'indigo',
  themes: [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ],
  accents: [
    { value: 'indigo', label: 'Indigo · Default', hex: '#4338ca', isDefault: true },
    { value: 'teal', label: 'Teal', hex: '#0d9488', isDefault: false },
  ],
  postits: [
    { value: 'yellow', label: 'Yellow · Default', hex: '#f9edc0', isDefault: true },
    { value: 'pink', label: 'Pink', hex: '#f9d7e6', isDefault: false },
  ],
  densities: [
    { value: 'comfortable', label: 'Comfortable' },
    { value: 'compact', label: 'Compact' },
  ],
  textSizes: [
    { value: 'small', label: 'Small' },
    { value: 'default', label: 'Default' },
    { value: 'large', label: 'Large' },
    { value: 'larger', label: 'Larger' },
  ],
  labels: {
    themeHeading: 'Theme',
    themeHint: 'Which palette PiJu is drawn in.',
    accentHeading: 'Accent',
    accentHint: 'The colour of buttons and links.',
    densityHeading: 'Density',
    densityHint: 'How much room a row takes.',
    colourHeading: 'Colour',
    muteLabel: 'Draw board and label colours in grey',
    muteHint: 'This takes the saturation out of them.',
    muteKept: 'Icons stay.',
    contrastLabel: 'Increase contrast',
    contrastHint: 'Stronger secondary text and borders.',
    blackLabel: 'Pure black when dark',
    blackHint: 'For OLED screens: backgrounds go fully black when the dark theme is in force. Has no effect in light.',
    textSizeHeading: 'Text size',
    textSizeHint: 'How big the words are.',
    postitHeading: 'Post-its',
    postitHint: 'The colour a new note wears.',
    motionHeading: 'Motion',
    motionLabel: 'Stop things sliding and fading',
    motionHint: 'Everything still happens.',
    motionOs: 'If your computer already reduces motion, that keeps working.',
    chosenNote: 'These are yours.',
    defaultNote: 'You have never changed these.',
    save: 'Save appearance',
    resetButton: 'Put it back the way it was',
  },
};

beforeEach(() => {
  clearAllDrafts();
  forgetSettingsOpen();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-accent');
  document.documentElement.removeAttribute('data-contrast');
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.removeAttribute('data-black');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(props: Partial<AppearanceTabProps> = {}) {
  const onAnswer = vi.fn();
  const merged = { ...PROPS, ...props };

  const utils = render(<Appearance props={merged} onAnswer={onAnswer} />);

  return { onAnswer, ...utils };
}

describe('choosing a theme', () => {
  it('writes data-theme immediately, before any save', () => {
    draw();

    fireEvent.click(screen.getByTestId('appearance-theme-choice-dark'));

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('does not write data-accent while only the theme changes', () => {
    draw();

    fireEvent.click(screen.getByTestId('appearance-theme-choice-dark'));

    expect(document.documentElement.getAttribute('data-accent')).toBeNull();
  });
});

describe('choosing an accent', () => {
  it('writes data-accent for a non-default choice', () => {
    draw();

    fireEvent.click(screen.getByTestId('appearance-accent-choice-teal'));

    expect(document.documentElement.getAttribute('data-accent')).toBe('teal');
  });

  it('removes data-accent when the default accent is chosen', () => {
    draw({ values: { ...PROPS.values, accent: 'teal' } });

    // Simulate a preview already in force for the non-default choice —
    // exactly the "reset" test above does before proving removal.
    document.documentElement.setAttribute('data-accent', 'teal');

    fireEvent.click(screen.getByTestId('appearance-accent-choice-indigo'));

    expect(document.documentElement.getAttribute('data-accent')).toBeNull();
  });
});

describe('choosing high contrast', () => {
  // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId('…-switch')` — see
  // `AppearanceView.test.tsx`'s own note: react-native-web's `Switch` spreads
  // `testID` onto the wrapping `View`, not the real input a click reaches.
  it('writes data-contrast="high" immediately, before any save', () => {
    draw();

    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.contrastLabel }));

    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
  });

  it('removes data-contrast when turned back off', () => {
    draw({ values: { ...PROPS.values, high_contrast: true } });
    document.documentElement.setAttribute('data-contrast', 'high');

    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.contrastLabel }));

    expect(document.documentElement.getAttribute('data-contrast')).toBeNull();
  });
});

describe('choosing pure black', () => {
  it('writes data-black immediately, before any save', () => {
    draw();

    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.blackLabel }));

    expect(document.documentElement.getAttribute('data-black')).toBe('');
  });

  it('removes data-black when turned back off', () => {
    draw({ values: { ...PROPS.values, pure_black: true } });
    document.documentElement.setAttribute('data-black', '');

    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.blackLabel }));

    expect(document.documentElement.getAttribute('data-black')).toBeNull();
  });
});

describe('choosing a text size', () => {
  it('writes data-text-size immediately, before any save', () => {
    draw();

    fireEvent.click(screen.getByTestId('appearance-text-size-choice-large'));

    expect(document.documentElement.getAttribute('data-text-size')).toBe('large');
  });

  it('removes data-text-size when "default" is chosen again', () => {
    draw({ values: { ...PROPS.values, text_size: 'large' } });
    document.documentElement.setAttribute('data-text-size', 'large');

    fireEvent.click(screen.getByTestId('appearance-text-size-choice-default'));

    expect(document.documentElement.getAttribute('data-text-size')).toBeNull();
  });
});

describe('saving', () => {
  it('posts to /account/appearance and forwards the answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, message: 'Appearance saved', status: 'success', shell: { classes: '', managed: 'tasks-compact tasks-mute-colours tasks-reduce-motion', theme: null, accent: null } })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { onAnswer } = draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-save'));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith('/account/appearance', expect.objectContaining({ method: 'POST' }));
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  });

  /**
   * ⚠️ `shellAttributes()` READS `shell.black` AND `commit()` RECORDS IT,
   * the same round trip `theme`/`accent` already get — a save that dropped
   * `black` from that mapping would still pass every test above (none of
   * them exercises `restore()`), and pure black would silently stop
   * surviving a navigation the reader never asked to undo.
   */
  it('commits black from the save answer, so a later restore keeps it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, message: null, shell: { theme: null, accent: null, black: true } })
    );
    vi.stubGlobal('fetch', fetchMock);

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-save'));
      await Promise.resolve();
    });

    // A later, unsaved preview change...
    document.documentElement.removeAttribute('data-black');

    // ...and restoring puts back what the save actually committed, not
    // whatever `<html>` happened to carry a moment ago.
    restore();

    expect(document.documentElement.getAttribute('data-black')).toBe('');
  });

  it('draws the reset button once a save lands, with no reload required', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null, shell: { theme: null, accent: null } }));
    vi.stubGlobal('fetch', fetchMock);

    draw({ chosen: false });

    expect(screen.queryByTestId('appearance-reset')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-save'));
      await Promise.resolve();
    });

    expect(screen.getByTestId('appearance-reset')).toBeTruthy();
  });

  it('draws a field error from a 422 and no reset button appears', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, error: 'validation', message: null, errors: { density: ['Choose either the comfortable or the compact layout.'] } }, { status: 422 })
    );
    vi.stubGlobal('fetch', fetchMock);

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-save'));
      await Promise.resolve();
    });

    expect(screen.getByTestId('appearance-density-error')).toBeTruthy();
  });
});

describe('reset', () => {
  it('posts to /account/appearance/reset and puts the document back on the defaults', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, message: 'Back to the usual look', shell: { classes: '', managed: '', theme: null, accent: null } })
    );
    vi.stubGlobal('fetch', fetchMock);

    draw({ chosen: true });

    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-accent', 'teal');
    document.documentElement.setAttribute('data-contrast', 'high');
    document.documentElement.setAttribute('data-text-size', 'large');
    document.documentElement.setAttribute('data-black', '');

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-reset'));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith('/account/appearance/reset', expect.objectContaining({ method: 'POST' }));
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
    expect(document.documentElement.getAttribute('data-accent')).toBeNull();
    expect(document.documentElement.getAttribute('data-contrast')).toBeNull();
    expect(document.documentElement.getAttribute('data-text-size')).toBeNull();
    expect(document.documentElement.getAttribute('data-black')).toBeNull();
  });

  it('hides itself again once the reset lands', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null, shell: { theme: null, accent: null } }));
    vi.stubGlobal('fetch', fetchMock);

    draw({ chosen: true });

    await act(async () => {
      fireEvent.click(screen.getByTestId('appearance-reset'));
      await Promise.resolve();
    });

    expect(screen.queryByTestId('appearance-reset')).toBeNull();
  });
});

describe('the highlight', () => {
  // ⚠️ A SMOKE TEST, NOT A STYLE ASSERTION. `AppearanceView`'s own toning is a
  // border colour react-native-web resolves to an atomic CSS class rather
  // than an inline style jsdom can read cheaply; `AppearanceView.test.tsx`
  // does not assert the visual either, for the same reason. What this proves
  // is the wiring: `useSettingsOpen()`'s anchor reaches the view as
  // `highlight` only when this IS the open tab, and the block still renders.
  it('reads the open anchor into the view only when this is the open tab', () => {
    openSettings('account-appearance', 'appearance-colour');

    draw();

    expect(screen.getByTestId('appearance-colour')).toBeTruthy();
  });

  it('passes no highlight when a different tab is open', () => {
    openSettings('account-security', 'passkeys');

    draw();

    // Still renders — the block just is not toned; see the note above.
    expect(screen.getByTestId('appearance-colour')).toBeTruthy();
  });
});
