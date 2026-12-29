/**
 * `IdentityEditor` — the popover's body: name, description, colour, the
 * three face tabs and Save. The single most important case here is the
 * rename-only save: `faceChoice` must stay `''` and neither `icon` nor
 * `emoji` may be reported, or a save meant only to fix a typo in the name
 * takes the board's picture or emoji with it — see `IdentityEditor.tsx`'s
 * own docblock and `<SCRATCH>/files-props-contract.md`'s "⚠️ The update
 * payload: omitting a key is not sending null".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  IdentityEditor,
  type IdentityCatalogue,
  type IdentityEditorProps,
} from '../../components/app/IdentityEditor';
import type { SpaceFace } from '../../components/app/Mast';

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
        { key: 'rocket', class: 'fas fa-rocket', label: 'Rocket' },
      ],
    },
  ],
  emoji: [{ group: 'nature', label: 'Nature', choices: ['🌱', '🌊'] }],
  picture: { accept: 'image/png,image/jpeg', maxMb: 5, px: 256, hint: 'PNG or JPEG, up to 5 MB.' },
};

const LABELS: IdentityEditorProps['labels'] = {
  spaceName: 'Name',
  spaceDescription: 'Description',
  descriptionPlaceholder: 'What is this board for?',
  colour: 'Colour',
  colourCustom: 'Custom',
  icon: 'Icon',
  faceIcon: 'Icon',
  faceEmoji: 'Emoji',
  facePicture: 'Picture',
  emojiOwn: 'Your own emoji',
  emojiNone: 'No emoji',
  pictureChoose: 'Choose a picture',
  pictureRemove: 'Remove picture',
  save: 'Save',
};

function face(overrides: Partial<SpaceFace> = {}): SpaceFace {
  return { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null, ...overrides };
}

function defaultProps(overrides: Partial<IdentityEditorProps> = {}): IdentityEditorProps {
  return {
    name: 'Marketing site',
    description: '',
    color: '#667eea',
    face: face(),
    catalogue: CATALOGUE,
    picturePicker: <span data-testid="picture-picker-slot" />,
    onRemovePicture: vi.fn(),
    onSave: vi.fn(),
    busy: false,
    error: null,
    labels: LABELS,
    icon,
    ...overrides,
  };
}

function draw(overrides: Partial<IdentityEditorProps> = {}) {
  return render(<IdentityEditor {...defaultProps(overrides)} />);
}

function typeName(next: string): void {
  const input = screen.getByTestId('identity-name') as HTMLInputElement;

  fireEvent.change(input, { target: { value: next } });
}

describe('a rename-only save', () => {
  it('reports faceChoice as \'\' and neither icon nor emoji, even though the board already wears a glyph', () => {
    const onSave = vi.fn();

    draw({ onSave, name: 'Marketing site', face: face({ class: 'fas fa-rocket' }) });

    typeName('Marketing site v2');
    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      name: 'Marketing site v2',
      description: null,
      color: '#667eea',
      faceChoice: '',
      icon: null,
      emoji: null,
    });
  });

  it('trims the description to null rather than sending an empty string', () => {
    const onSave = vi.fn();

    draw({ onSave, description: '' });

    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave.mock.calls[0][0].description).toBeNull();
  });

  it('sends a filled-in description as the trimmed string', () => {
    const onSave = vi.fn();

    draw({ onSave });

    const textarea = screen.getByTestId('identity-description') as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: '  Everything for the launch.  ' } });
    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave.mock.calls[0][0].description).toBe('Everything for the launch.');
  });

  it('disables Save when the name is blank', () => {
    draw();

    typeName('   ');

    expect(screen.getByTestId('identity-save').hasAttribute('disabled')).toBe(true);
  });
});

describe('choosing a glyph', () => {
  it('reports faceChoice \'icon\' and the chosen class, and no emoji', () => {
    const onSave = vi.fn();

    draw({ onSave });

    fireEvent.click(screen.getByTestId('identity-icon-rocket'));
    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ faceChoice: 'icon', icon: 'fas fa-rocket', emoji: null })
    );
  });
});

describe('choosing an emoji', () => {
  it('reports faceChoice \'emoji\' and the chosen grapheme, and no icon', () => {
    const onSave = vi.fn();

    draw({ onSave });

    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('identity-emoji-🌱'));
    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ faceChoice: 'emoji', emoji: '🌱', icon: null })
    );
  });

  it('opens on the emoji tab already, for a board already wearing one', () => {
    draw({ face: face({ kind: 'emoji', emoji: '🌊' }) });

    expect(screen.getByTestId('identity-emojis')).toBeTruthy();
  });
});

describe('clearing the emoji', () => {
  it('reports faceChoice \'emoji\' with emoji null — the way "no emoji" is said', () => {
    const onSave = vi.fn();

    draw({ onSave, face: face({ kind: 'emoji', emoji: '🌊' }) });

    fireEvent.click(screen.getByTestId('identity-emoji-off'));
    fireEvent.click(screen.getByTestId('identity-save'));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ faceChoice: 'emoji', emoji: null, icon: null })
    );
  });
});

describe('the picture pane', () => {
  it('draws the container\'s picturePicker slot and the catalogue hint, and Remove only when a picture is set', () => {
    draw({ face: face({ kind: 'class' }) });

    fireEvent.click(screen.getByTestId('identity-face-tab-image'));

    expect(screen.getByTestId('picture-picker-slot')).toBeTruthy();
    expect(screen.getByText('PNG or JPEG, up to 5 MB.')).toBeTruthy();
    expect(screen.queryByTestId('identity-image-off')).toBeNull();
  });

  it('draws Remove when the board already has a picture, and calls onRemovePicture', () => {
    const onRemovePicture = vi.fn();

    draw({ onRemovePicture, face: face({ kind: 'image', url: '/spaces/13/icon.png' }) });

    fireEvent.click(screen.getByTestId('identity-face-tab-image'));
    fireEvent.click(screen.getByTestId('identity-image-off'));

    expect(onRemovePicture).toHaveBeenCalledTimes(1);
  });
});

describe('the search field over the grids', () => {
  it('is absent while `MastLabels` carries no word for it — the reported wire gap', () => {
    draw();

    expect(screen.queryByTestId('identity-face-search')).toBeNull();
    expect(screen.getByTestId('identity-icon-rocket')).toBeTruthy();
  });

  it('appears and filters the moment the two strings reach the labels', () => {
    draw({ labels: { ...LABELS, search: 'Search', searchNone: 'Nothing matches that.' } });

    fireEvent.change(screen.getByTestId('identity-face-search'), { target: { value: 'rocket' } });

    expect(screen.getByTestId('identity-icon-rocket')).toBeTruthy();
    expect(screen.queryByTestId('identity-icon-columns')).toBeNull();
  });
});

describe('a refusal', () => {
  it('draws the container\'s error line', () => {
    draw({ error: 'That would leave the space with no owner.' });

    expect(screen.getByTestId('identity-state').textContent).toBe('That would leave the space with no owner.');
  });
});
