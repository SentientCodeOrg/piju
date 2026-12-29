/**
 * `FacePicker` — the one component both the identity editor and the create
 * dialog pick a board's face with. What is worth proving here is what the two
 * callers do NOT share and this file therefore must not decide for them:
 *
 *  - every `testID` carries the CALLER's prefix, because page 4's suite and
 *    its browser QA script address these controls by name and a renamed hook
 *    is a broken script;
 *  - a press is only ever REPORTED — the component lights nothing off its own
 *    bat, because the editor keeps icon and emoji side by side (it reports
 *    which tab was touched) while the create dialog clears them against each
 *    other;
 *  - the picture tab exists only when a container gave it a real file input,
 *    which is what let the create dialog have none before this batch;
 *  - the search field filters and is cleared by a tab change, and matches an
 *    icon's CLASS as well as its label ("rocket" finds `fa-rocket`).
 *
 * ⚠️ NO `@testing-library/jest-dom` — plain DOM assertions, the convention
 * `SpaceCreate.test.tsx` and `AccessRoster.test.tsx` already keep and the one
 * `vitest.setup.ts` actually wires up.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FacePicker, type FacePickerProps } from '../../components/app/FacePicker';
import type { IdentityCatalogue } from '../../components/app/IdentityEditor';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const CATALOGUE: IdentityCatalogue = {
  colours: [
    { key: 'indigo', hex: '#667eea', label: 'Indigo' },
    { key: 'forest', hex: '#0ea472', label: 'Forest' },
  ],
  icons: [
    {
      group: 'general',
      label: 'General',
      choices: [
        { key: 'columns', class: 'fas fa-table-columns', label: 'Columns' },
        { key: 'rocket', class: 'fas fa-rocket', label: 'Launch' },
      ],
    },
    {
      group: 'work',
      label: 'Work',
      choices: [{ key: 'briefcase', class: 'fas fa-briefcase', label: 'Briefcase' }],
    },
  ],
  emoji: [
    { group: 'nature', label: 'Nature', choices: ['🌱', '🌊'] },
    { group: 'work', label: 'Work', choices: ['🚀'] },
  ],
  picture: { accept: 'image/png,image/jpeg', maxMb: 5, px: 256, hint: 'PNG or JPEG, up to 5 MB.' },
};

const LABELS: FacePickerProps['labels'] = {
  colour: 'Colour',
  colourCustom: 'Another colour…',
  icon: 'Icon',
  faceIcon: 'Icon',
  faceEmoji: 'Emoji',
  facePicture: 'Picture',
  emojiOwn: 'Your own emoji',
  emojiNone: 'No emoji',
  pictureChoose: 'Choose a picture',
  pictureRemove: 'Remove the picture',
  search: 'Search',
  searchNone: 'Nothing matches that.',
};

function defaultProps(overrides: Partial<FacePickerProps> = {}): FacePickerProps {
  return {
    catalogue: CATALOGUE,
    idPrefix: 'identity',
    colour: null,
    onColour: vi.fn(),
    iconClass: null,
    onIcon: vi.fn(),
    emoji: null,
    onEmoji: vi.fn(),
    onEmojiText: vi.fn(),
    onNoEmoji: vi.fn(),
    labels: LABELS,
    icon,
    ...overrides,
  };
}

function draw(overrides: Partial<FacePickerProps> = {}) {
  return render(<FacePicker {...defaultProps(overrides)} />);
}

describe('the testID prefix', () => {
  it('names every control after the caller, not after this component', () => {
    draw({ idPrefix: 'space-create', picturePicker: <span data-testid="slot" /> });

    for (const id of [
      'space-create-swatches',
      'space-create-swatch-indigo',
      'space-create-color-custom',
      'space-create-face-tabs',
      'space-create-face-tab-icon',
      'space-create-face-tab-emoji',
      'space-create-face-tab-image',
      'space-create-icons',
      'space-create-icon-rocket',
      'space-create-face-search',
    ]) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }

    // And nothing under the other caller's prefix leaked in.
    expect(screen.queryByTestId('identity-swatches')).toBeNull();
  });
});

/**
 * ⚠️ FIX ROUND — a regression a prior round introduced: dropping a fixed
 * `width` for `minWidth` alone (to stop "larger" clipping the hex code / the
 * emoji) left these two fields with no `width` at all, which falls back to
 * the browser's own ~20-character default (`TextInputProps.widthFollowsText`'s
 * own docblock) — a bounded field drawn as wide as a sentence. Both are back
 * to their own compact `width`, scaled by `widthFollowsText` instead of
 * dropped.
 */
describe('the custom colour and own-emoji fields stay compact', () => {
  it('keeps the hex field at its own width, not the browser default', () => {
    draw();

    const field = screen.getByTestId('identity-color-custom');

    expect(field.style.width).toBe('5.375rem');
    expect(field.style.minWidth).toBe('5.375rem');
  });

  it('keeps the own-emoji field at its own width, not the browser default', () => {
    draw();

    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));

    const field = screen.getByTestId('identity-emoji-own');

    expect(field.style.width).toBe('4.5rem');
    expect(field.style.minWidth).toBe('4.5rem');
  });
});

describe('reporting, never deciding', () => {
  it('reports a swatch press and lights nothing until the caller says so', () => {
    const onColour = vi.fn();
    const { rerender } = draw({ onColour });

    fireEvent.click(screen.getByTestId('identity-swatch-forest'));

    expect(onColour).toHaveBeenCalledWith('#0ea472');
    expect(screen.getByTestId('identity-swatch-forest').getAttribute('aria-checked')).toBe('false');

    rerender(<FacePicker {...defaultProps({ onColour, colour: '#0ea472' })} />);
    expect(screen.getByTestId('identity-swatch-forest').getAttribute('aria-checked')).toBe('true');
  });

  it('reports an emptied hex field as null, so the caller decides what that means', () => {
    const onColour = vi.fn();

    draw({ onColour, colour: '#667eea' });

    fireEvent.change(screen.getByTestId('identity-color-custom'), { target: { value: '' } });

    expect(onColour).toHaveBeenCalledWith(null);
  });

  it('rewrites the hex field from a swatch press, but never from a keystroke', () => {
    function Harness(): React.ReactElement {
      const [colour, setColour] = React.useState<string | null>(null);

      return <FacePicker {...defaultProps({ colour, onColour: setColour })} />;
    }

    render(<Harness />);

    const field = (): HTMLInputElement => screen.getByTestId('identity-color-custom') as HTMLInputElement;

    fireEvent.change(field(), { target: { value: '#abc' } });
    expect(field().value).toBe('#abc');

    // The swatch remounts the field with the colour it just chose — the stale
    // hex sitting beside a freshly-pressed swatch is exactly the gap this
    // closes for the identity editor.
    fireEvent.click(screen.getByTestId('identity-swatch-forest'));
    expect(field().value).toBe('#0ea472');
  });

  it('reports an icon press, an emoji press, typed text and "no emoji" separately', () => {
    const onIcon = vi.fn();
    const onEmoji = vi.fn();
    const onEmojiText = vi.fn();
    const onNoEmoji = vi.fn();

    draw({ onIcon, onEmoji, onEmojiText, onNoEmoji });

    fireEvent.click(screen.getByTestId('identity-icon-rocket'));
    expect(onIcon).toHaveBeenCalledWith('fas fa-rocket');

    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('identity-emoji-🌱'));
    expect(onEmoji).toHaveBeenCalledWith('🌱');

    fireEvent.change(screen.getByTestId('identity-emoji-own'), { target: { value: ' 🌊 ' } });
    // ⚠️ RAW, NOT TRIMMED — the two callers trim differently ('' means "no
    // emoji" in one and `null` in the other), so this file hands the text over
    // untouched.
    expect(onEmojiText).toHaveBeenCalledWith(' 🌊 ');

    fireEvent.click(screen.getByTestId('identity-emoji-off'));
    expect(onNoEmoji).toHaveBeenCalledTimes(1);
  });
});

describe('the picture tab', () => {
  it('is not offered at all without a container-supplied file input', () => {
    draw();

    expect(screen.queryByTestId('identity-face-tab-image')).toBeNull();
  });

  it('draws the slot and the catalogue hint, and offers Remove only when there is a picture', () => {
    const { rerender } = draw({ picturePicker: <span data-testid="slot" />, picture: { url: null }, onRemovePicture: vi.fn() });

    fireEvent.click(screen.getByTestId('identity-face-tab-image'));

    expect(screen.getByTestId('slot')).toBeTruthy();
    expect(screen.getByText('PNG or JPEG, up to 5 MB.')).toBeTruthy();
    expect(screen.queryByTestId('identity-image-off')).toBeNull();

    const onRemovePicture = vi.fn();

    rerender(
      <FacePicker
        {...defaultProps({
          picturePicker: <span data-testid="slot" />,
          picture: { url: '/spaces/13/icon.png' },
          onRemovePicture,
          initialTab: 'image',
        })}
      />
    );

    fireEvent.click(screen.getByTestId('identity-image-off'));
    expect(onRemovePicture).toHaveBeenCalledTimes(1);
  });

  it('opens on the tab the caller asked for', () => {
    draw({ picturePicker: <span data-testid="slot" />, picture: { url: null }, initialTab: 'image' });

    expect(screen.getByTestId('identity-picture')).toBeTruthy();
    expect(screen.queryByTestId('identity-icons')).toBeNull();
  });
});

describe('the search field', () => {
  function type(value: string): void {
    fireEvent.change(screen.getByTestId('identity-face-search'), { target: { value } });
  }

  it('matches an icon on its label', () => {
    draw();

    type('brief');

    expect(screen.getByTestId('identity-icon-briefcase')).toBeTruthy();
    expect(screen.queryByTestId('identity-icon-rocket')).toBeNull();
  });

  it('matches an icon on its CLASS too — somebody who knows the glyph is fa-rocket', () => {
    draw();

    // 'Launch' is this glyph's label; 'rocket' appears only in its class.
    type('rocket');

    expect(screen.getByTestId('identity-icon-rocket')).toBeTruthy();
    expect(screen.queryByTestId('identity-icon-columns')).toBeNull();
  });

  it('ignores case', () => {
    draw();

    type('ROCKET');

    expect(screen.getByTestId('identity-icon-rocket')).toBeTruthy();
  });

  it('draws no heading for a group with nothing left in it', () => {
    draw();

    expect(screen.getByText('Work')).toBeTruthy();

    type('rocket');

    // 'General' still has a match; 'Work' has none and loses its heading.
    expect(screen.getByText('General')).toBeTruthy();
    expect(screen.queryByText('Work')).toBeNull();
  });

  it('says so, once, when nothing matches anywhere', () => {
    draw();

    type('there is no such glyph');

    expect(screen.getByTestId('identity-face-search-none').textContent).toBe('Nothing matches that.');
    expect(screen.queryByTestId('identity-icon-rocket')).toBeNull();
  });

  /**
   * ⚠️ THE EMOJI TAB HAS NO SEARCH, AND THAT IS THE FEATURE. An emoji reaches
   * this component as a bare grapheme — `SpaceEmoji::catalogue()` is a
   * group-to-graphemes map with no words in it — so the only thing a search
   * there could match is the character the reader would already have to be
   * looking at. The first cut of this component drew the field on both tabs;
   * every honest use of it on the emoji tab (type "rocket", meaning 🚀) hid the
   * emoji and printed "Nothing matches that.", which is a control that can only
   * lie. It comes back the day the catalogue carries keywords.
   */
  it('is not drawn over the emoji grid, where it could only ever empty it', () => {
    draw();

    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));

    expect(screen.queryByTestId('identity-face-search')).toBeNull();
    expect(screen.getByTestId('identity-emoji-🚀')).toBeTruthy();
    expect(screen.getByTestId('identity-emoji-🌱')).toBeTruthy();
  });

  it('leaves the emoji grid whole even while an icon search is narrowing the other tab', () => {
    draw();

    type('rocket');
    expect(screen.queryByTestId('identity-icon-columns')).toBeNull();

    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));

    expect(screen.getByTestId('identity-emoji-🌱')).toBeTruthy();
    expect(screen.getByTestId('identity-emoji-own')).toBeTruthy();
  });

  it('clears when the tab changes — the field itself, not only the filter', () => {
    draw();

    type('rocket');
    expect(screen.queryByTestId('identity-icon-columns')).toBeNull();

    // Away to a tab that draws no field at all, and back.
    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('identity-face-tab-icon'));

    expect((screen.getByTestId('identity-face-search') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('identity-icon-columns')).toBeTruthy();
  });

  it('is not drawn at all when a caller sends no word for it, rather than drawing a field with no name', () => {
    draw({ labels: { ...LABELS, search: undefined, searchNone: undefined } });

    expect(screen.queryByTestId('identity-face-search')).toBeNull();
    expect(screen.getByTestId('identity-icon-rocket')).toBeTruthy();
  });
});

describe('a catalogue that has not arrived', () => {
  it('draws its own shell and no choices, rather than throwing', () => {
    draw({ catalogue: null });

    expect(screen.getByTestId('identity-swatches')).toBeTruthy();
    expect(screen.getByTestId('identity-face-tabs')).toBeTruthy();
    expect(screen.queryByTestId('identity-icon-rocket')).toBeNull();
  });
});
