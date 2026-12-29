/**
 * `ImagePicker`: the workspace picture's real `<input type="file">`, the
 * label that opens it without a script-driven `.click()` Safari would refuse,
 * and the two `write.ts::saved()` writes — upload and remove.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImagePicker, type ImagePickerProps } from '../ImagePicker';

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function props(overrides: Partial<ImagePickerProps> = {}): ImagePickerProps {
  return {
    workspaceId: 7,
    imageUrl: null,
    canEdit: true,
    uploadUrl: '/workspace/image',
    removeUrl: '/workspace/image/remove',
    accept: 'image/png,image/jpeg,image/webp',
    text: {
      image: 'Picture',
      imageHint: 'Shown wherever this workspace is named.',
      imageFormats: 'PNG, JPEG or WEBP, up to 5 MB.',
      imageChoose: 'Choose a picture',
      imageRemove: 'Remove',
      adminOnly: 'Only an admin can change this.',
    },
    onSaved: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the read-only branch', () => {
  it('draws no input and no choose control when canEdit is false', () => {
    render(<ImagePicker {...props({ canEdit: false })} />);

    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByText('Choose a picture')).toBeNull();
    expect(screen.getByText('Only an admin can change this.')).toBeTruthy();
  });

  it('still draws the glyph when there is no picture yet', () => {
    render(<ImagePicker {...props({ canEdit: false })} />);

    expect(document.querySelector('.workspace-image--glyph')).not.toBeNull();
  });
});

describe('the picture', () => {
  it('draws the current image, sized, when one is set', () => {
    render(<ImagePicker {...props({ imageUrl: '/img/w7.jpg' })} />);

    const img = document.querySelector('img.workspace-image') as HTMLImageElement;

    expect(img.src).toContain('/img/w7.jpg');
    expect(img.width).toBe(72);
    expect(img.height).toBe(72);
  });

  it('draws the building glyph, not a broken image, when there is none', () => {
    render(<ImagePicker {...props({ imageUrl: null })} />);

    expect(document.querySelector('img.workspace-image')).toBeNull();
    expect(document.querySelector('.workspace-image--glyph')).not.toBeNull();
  });

  it('offers Remove only when a picture exists', () => {
    const { rerender } = render(<ImagePicker {...props({ imageUrl: null })} />);

    expect(screen.queryByText('Remove')).toBeNull();

    rerender(<ImagePicker {...props({ imageUrl: '/img/w7.jpg' })} />);

    expect(screen.getByText('Remove')).toBeTruthy();
  });

  it('points the choose label and the input at the same id, twice over', () => {
    render(<ImagePicker {...props()} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const labels = document.querySelectorAll(`label[for="${input.id}"]`);

    // The thumbnail's own <label> AND the "Choose a picture" <label> both point here.
    expect(labels).toHaveLength(2);
  });
});

describe('choosing a file', () => {
  it('uploads it immediately, tenant_id and the file both in the form', async () => {
    const fetching = answering(200, { ok: true, message: 'Saved.', status: 'success' });
    const onSaved = vi.fn();

    render(<ImagePicker {...props({ workspaceId: 42, onSaved })} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'mark.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [file] } });

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith('Saved.'));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/workspace/image');

    const body = init.body as FormData;

    expect(body.get('tenant_id')).toBe('42');
    expect((body.get('image') as File).name).toBe('mark.png');
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it('reports the server refusal on a decode failure', async () => {
    answering(200, { ok: false, message: 'That does not look like a picture.', status: 'danger' });

    const onError = vi.fn();

    render(<ImagePicker {...props({ onError })} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(['x'], 'mark.png', { type: 'image/png' })] } });

    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('That does not look like a picture.'));
  });

  it('resets the input value so choosing the same file again still fires change', () => {
    answering(200, { ok: true, message: null });

    render(<ImagePicker {...props()} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(['x'], 'mark.png', { type: 'image/png' })] } });

    expect(input.value).toBe('');
  });
});

describe('removing the picture', () => {
  it('sends tenant_id as a JSON body, not FormData', async () => {
    const fetching = answering(200, { ok: true, message: 'Removed.' });
    const onSaved = vi.fn();

    render(<ImagePicker {...props({ workspaceId: 9, imageUrl: '/img/w9.jpg', onSaved })} />);

    fireEvent.click(screen.getByText('Remove'));

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith('Removed.'));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/workspace/image/remove');
    expect(JSON.parse(init.body as string)).toEqual({ tenant_id: 9 });
  });
});
