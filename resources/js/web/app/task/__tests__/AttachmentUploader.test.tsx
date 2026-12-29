/**
 * `AttachmentUploader` — fixer-round batch F2's own file (defect 3: "no way
 * to attach a file"). Proves the one thing this component owns: a chosen or
 * dropped file reaches `POST /items/{task}/attachments` as a single-field
 * FormData, sequentially, and a failure on one file does not abandon the
 * ones behind it.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock('../../../write', () => ({ upload }));

const { t } = vi.hoisted(() => ({ t: vi.fn((key: string, _params?: Record<string, string | number>) => key) }));

vi.mock('../../../t', () => ({ t }));

import { AttachmentUploader } from '../AttachmentUploader';

function file(name: string, content = 'hello'): File {
  return new File([content], name, { type: 'text/plain' });
}

beforeEach(() => {
  upload.mockClear();
  upload.mockResolvedValue({ kind: 'ok', body: {} });
});

describe('AttachmentUploader', () => {
  it('uploads a chosen file as a single-field FormData POST to /items/{task}/attachments', async () => {
    const onDone = vi.fn();

    render(<AttachmentUploader taskId={42} onDone={onDone} onError={vi.fn()} />);

    const input = screen.getByTestId('task-attachment-input') as HTMLInputElement;
    const chosen = file('notes.txt');

    fireEvent.change(input, { target: { files: [chosen] } });

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));

    const [url, form] = upload.mock.calls[0] as [string, FormData];

    expect(url).toBe('/items/42/attachments');
    expect(form.get('file')).toBe(chosen);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('resets the input value after a choice, so picking the same file again still fires change', () => {
    render(<AttachmentUploader taskId={42} onDone={vi.fn()} onError={vi.fn()} />);

    const input = screen.getByTestId('task-attachment-input') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [file('a.txt')] } });

    expect(input.value).toBe('');
  });

  it('uploads every dropped file, one request each, in order', async () => {
    render(<AttachmentUploader taskId={42} onDone={vi.fn()} onError={vi.fn()} />);

    const first = file('a.txt');
    const second = file('b.txt');
    const zone = screen.getByTestId('task-attachment-dropzone');

    fireEvent.drop(zone, { dataTransfer: { files: [first, second] } });

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));

    const bodies = upload.mock.calls.map((call) => (call[1] as FormData).get('file'));

    expect(bodies).toEqual([first, second]);
  });

  it('calls onDone once even when every file in the batch fails, and reports the one failure', async () => {
    upload.mockResolvedValue({ kind: 'refused', error: 'Too large.', body: {} });

    const onDone = vi.fn();
    const onError = vi.fn();

    render(<AttachmentUploader taskId={42} onDone={onDone} onError={onError} />);

    fireEvent.change(screen.getByTestId('task-attachment-input'), { target: { files: [file('huge.bin')] } });

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));

    expect(onError).toHaveBeenCalledWith('huge.bin: Too large.');
  });

  it('still calls onDone (files did land) and reports only the failures, on a partial batch', async () => {
    upload
      .mockResolvedValueOnce({ kind: 'ok', body: {} })
      .mockResolvedValueOnce({ kind: 'refused', error: 'Too large.', body: {} });

    const onDone = vi.fn();
    const onError = vi.fn();

    render(<AttachmentUploader taskId={42} onDone={onDone} onError={onError} />);

    fireEvent.change(screen.getByTestId('task-attachment-input'), {
      target: { files: [file('a.txt'), file('huge.bin')] },
    });

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));

    expect(onError).toHaveBeenCalledWith(expect.stringContaining('huge.bin: Too large.'));
  });

  it('disables the input while a batch is in flight', async () => {
    let resolveUpload: (value: { kind: string; body: Record<string, never> }) => void = () => undefined;

    upload.mockReturnValue(
      new Promise((resolve) => {
        resolveUpload = resolve;
      })
    );

    render(<AttachmentUploader taskId={42} onDone={vi.fn()} onError={vi.fn()} />);

    const input = screen.getByTestId('task-attachment-input') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [file('a.txt')] } });

    expect(input.disabled).toBe(true);

    resolveUpload({ kind: 'ok', body: {} });

    await waitFor(() => expect(input.disabled).toBe(false));
  });
});
