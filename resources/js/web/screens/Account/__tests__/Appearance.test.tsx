/**
 * Account › Appearance, the full page: the masthead draws the title and the
 * dateline chip through the app-bar portal, a flash prints once, and the
 * container underneath is the same one the dialog draws.
 *
 * ⚠️ `@inertiajs/react`'s `router` IS MOCKED THE WAY `answers.test.ts` MOCKS
 * IT — `applyAnswer` (called by this screen's own `onAnswer`) imports it at
 * module load, whether or not either tab's answer ever reaches
 * `router.reload`.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));
const { restoreAppearance } = vi.hoisted(() => ({ restoreAppearance: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { reload } }));

// ⚠️ ONLY `restoreAppearance` IS STUBBED, THE REST OF THE MODULE IS REAL —
// `applyAnswer` is exercised indirectly nowhere in this file today, but a
// full mock here would silently stop testing it the moment it is.
vi.mock('../../../settings/answers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../settings/answers')>();

  return { ...actual, restoreAppearance };
});

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import { clearAllDrafts } from '../../../settings/drafts';
import { forgetSettingsOpen } from '../../../settings/open';
import Appearance from '../Appearance';

const PROPS = {
  title: 'Appearance',
  url: '/account/appearance',
  flash: null,
  values: {
    theme: 'system',
    accent: 'indigo',
    density: 'comfortable',
    mute_colours: false,
    reduce_motion: false,
    high_contrast: false,
    postit_colour: 'yellow',
    text_size: 'default',
  },
  chosen: false,
  defaultAccent: 'indigo',
  themes: [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ],
  accents: [{ value: 'indigo', label: 'Indigo · Default', hex: '#4338ca', isDefault: true }],
  postits: [{ value: 'yellow', label: 'Yellow · Default', hex: '#f9edc0', isDefault: true }],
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
    dateline: 'How your screens look — yours alone',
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

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  clearAllDrafts();
  forgetSettingsOpen();
  restoreAppearance.mockClear();
  said = captureFlashes();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    render(<Appearance {...PROPS} />);

    expect(screen.getByText('Appearance')).toBeTruthy();
    expect(screen.getByText(PROPS.labels.dateline)).toBeTruthy();
  });
});

describe('the container', () => {
  it('is the same Tier B container the dialog draws', () => {
    render(<Appearance {...PROPS} />);

    expect(screen.getByTestId('account-appearance-view')).toBeTruthy();
  });
});

describe('unmounting', () => {
  it('restores the last saved appearance, so an unsaved preview does not outlive the page', () => {
    const { unmount } = render(<Appearance {...PROPS} />);

    expect(restoreAppearance).not.toHaveBeenCalled();

    unmount();

    expect(restoreAppearance).toHaveBeenCalledTimes(1);
  });
});

describe('the flash', () => {
  it('is printed once through TasksFlash.say when the controller redirected with one', () => {
    render(<Appearance {...PROPS} flash={{ message: 'Appearance saved', type: 'success' }} />);

    expect(said).toEqual([{ message: 'Appearance saved', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    render(<Appearance {...PROPS} flash={null} />);

    expect(said).toHaveLength(0);
  });
});
