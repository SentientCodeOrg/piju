/**
 * The photo leaf: letters when there is no photo, the picture when there is,
 * one `onPick` per chosen file, the input emptied afterwards so the same file
 * can be chosen twice, and a button that opens the same input.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React, { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AvatarPicker, AvatarUploadButton } from '../AvatarPicker';

function ref() {
  return createRef<HTMLInputElement>();
}

describe('the picture', () => {
  it('draws the letters when there is no photo', () => {
    render(
      <AvatarPicker url={null} initials="AR" accept="image/*" uploadLabel="Upload a photo" inputRef={ref()} onPick={vi.fn()} />
    );

    expect(screen.getByText('AR')).toBeTruthy();
    expect(document.querySelector('img.profile-avatar')).toBeNull();
  });

  it('draws the photo when there is one, with an empty alt', () => {
    render(
      <AvatarPicker
        url="/account/profile/avatar/7?v=9"
        initials="AR"
        accept="image/*"
        uploadLabel="Upload a photo"
        inputRef={ref()}
        onPick={vi.fn()}
      />
    );

    const img = document.querySelector('img.profile-avatar') as HTMLImageElement;

    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('/account/profile/avatar/7?v=9');
    expect(img.getAttribute('alt')).toBe('');
    expect(screen.queryByText('AR')).toBeNull();
  });

  /**
   * ⚠️ THE INPUT IS INSIDE THE LABEL — see the leaf's own docblock. Assert it,
   * because the focus ring `app.css:23076` gives depends on exactly that.
   */
  it('keeps the input inside the label that wraps the picture', () => {
    render(
      <AvatarPicker url={null} initials="AR" accept="image/png" uploadLabel="Upload a photo" inputRef={ref()} onPick={vi.fn()} />
    );

    const input = screen.getByTestId('account-profile-avatar-input');

    expect(input.closest('label.profile-avatar-pick')).not.toBeNull();
    expect(input.getAttribute('accept')).toBe('image/png');
  });
});

describe('choosing a file', () => {
  it('hands the file over once and empties the input', () => {
    const onPick = vi.fn();

    render(
      <AvatarPicker url={null} initials="AR" accept="image/*" uploadLabel="Upload a photo" inputRef={ref()} onPick={onPick} />
    );

    const input = screen.getByTestId('account-profile-avatar-input') as HTMLInputElement;
    const file = new File(['x'], 'face.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [file] } });

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0]?.[0]).toBe(file);
    expect(input.value).toBe('');
  });

  it('does nothing when the picker was cancelled', () => {
    const onPick = vi.fn();

    render(
      <AvatarPicker url={null} initials="AR" accept="image/*" uploadLabel="Upload a photo" inputRef={ref()} onPick={onPick} />
    );

    fireEvent.change(screen.getByTestId('account-profile-avatar-input'), { target: { files: [] } });

    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('the upload button', () => {
  it('opens the input it shares a ref with', () => {
    const shared = ref();

    render(
      <>
        <AvatarPicker url={null} initials="AR" accept="image/*" uploadLabel="Upload a photo" inputRef={shared} onPick={vi.fn()} />
        <AvatarUploadButton label="Upload a photo" inputRef={shared} />
      </>
    );

    const clicked = vi.fn();

    (shared.current as HTMLInputElement).click = clicked;

    fireEvent.click(screen.getByTestId('account-profile-photo-upload'));

    expect(clicked).toHaveBeenCalled();
  });
});
