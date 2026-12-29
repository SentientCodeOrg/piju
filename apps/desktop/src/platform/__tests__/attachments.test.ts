import { describe, expect, it, vi } from 'vitest';

import {
  attachmentImageUrl, fetchAttachmentBlob, fetchProfilePhoto, fetchWorkspaceImage, guessMimeType, nativeAttachmentFetcher, nativeUploader, openAttachment, pickAttachmentFile, saveNote,
  type DesktopPickable,
} from '../attachments';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => `asset://localhost${path}` }));

function base64(text: string): string {
  return btoa(text);
}

describe('guessMimeType', () => {
  it('answers a family for a known extension and falls back for an unknown one', () => {
    expect(guessMimeType('photo.JPG')).toBe('image/jpeg');
    expect(guessMimeType('archive.zip')).toBe('application/zip');
    expect(guessMimeType('no-extension')).toBe('application/octet-stream');
  });
});

describe('pickAttachmentFile', () => {
  it('calls the Rust command with no path argument and decodes what it hands back', async () => {
    const call = vi.fn().mockResolvedValue({ name: 'Floor plan.pdf', contentsBase64: base64('%PDF-1.4') });

    const picked = await pickAttachmentFile(call);

    // ⚠️ NO SECOND ARGUMENT — this is the whole point of the fix: the dialog
    // and the read both happen in Rust (`pick_attachment`), so there is no
    // path for this call to carry and nothing for a compromised renderer to
    // forge.
    expect(call).toHaveBeenCalledWith('pick_attachment');
    expect(picked?.name).toBe('Floor plan.pdf');
    expect(picked?.type).toBe('application/pdf');
    expect(picked?.size).toBe(8);
    expect(new TextDecoder().decode(picked?.bytes)).toBe('%PDF-1.4');
  });

  it('answers null for a cancelled dialog, never a refusal', async () => {
    const call = vi.fn().mockResolvedValue(null);

    expect(await pickAttachmentFile(call)).toBeNull();
  });
});

describe('nativeUploader', () => {
  function pickable(): DesktopPickable {
    return { uri: '/x', name: 'plan.pdf', type: 'application/pdf', size: 5, bytes: new TextEncoder().encode('bytes') };
  }

  it('sends the bytes as a named multipart part and reads the JSON body back', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 201,
      text: () => Promise.resolve(JSON.stringify({ attachment: { id: 42 } })),
    });
    const upload = nativeUploader(fetchImpl as unknown as typeof fetch);

    const response = await upload({ url: 'https://web.piju.app/api/v1/tasks/3/attachments', headers: { Authorization: 'Bearer t' }, file: pickable() });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://web.piju.app/api/v1/tasks/3/attachments');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer t' });
    const body = init.body as FormData;
    expect(body.get('file')).toBeInstanceOf(Blob);
    expect(response).toEqual({ status: 201, body: { attachment: { id: 42 } } });
  });

  it('names the part as asked and sends plain fields beside it (the workspace picture\'s `image`)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 200, text: () => Promise.resolve('{}') });
    await nativeUploader(fetchImpl as unknown as typeof fetch)({ url: 'u', headers: {}, file: pickable(), fieldName: 'image', fields: { note: 'hi' } });
    const body = (fetchImpl.mock.calls[0] as [string, RequestInit])[1].body as FormData;
    expect(body.get('image')).toBeInstanceOf(Blob);
    expect(body.get('file')).toBeNull();
    expect(body.get('note')).toBe('hi');
  });

  it('answers a null body for an empty or unparsable response rather than throwing', async () => {
    const empty = nativeUploader(vi.fn().mockResolvedValue({ status: 200, text: () => Promise.resolve('') }) as unknown as typeof fetch);
    expect((await empty({ url: 'u', headers: {}, file: pickable() })).body).toBeNull();

    const bad = nativeUploader(vi.fn().mockResolvedValue({ status: 500, text: () => Promise.resolve('<html>') }) as unknown as typeof fetch);
    expect((await bad({ url: 'u', headers: {}, file: pickable() })).body).toBeNull();
  });

  it('leaves a network failure to throw, the single catch `uploadAttachment` already has', async () => {
    const upload = nativeUploader(vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch);
    await expect(upload({ url: 'u', headers: {}, file: pickable() })).rejects.toThrow('offline');
  });
});

const LABELS = { unpaired: 'unpaired', refused: 'refused', gone: 'gone', failed: 'failed' };

describe('openAttachment', () => {
  const options = { baseUrl: 'https://web.piju.app', token: 't', tenantId: 1, attachment: { id: 9, name: 'plan.pdf' }, labels: LABELS };

  it('builds the download request with the bearer, tenant and accept headers', async () => {
    const fetcher = vi.fn().mockResolvedValue({ status: 200, path: '/tmp/9-plan.pdf' });

    await openAttachment(fetcher, options);

    expect(fetcher).toHaveBeenCalledWith({
      url: 'https://web.piju.app/api/v1/attachments/9',
      headers: { Accept: '*/*', Authorization: 'Bearer t', 'X-Tenant-Id': '1' },
      attachmentId: 9, name: 'plan.pdf',
    });
  });

  it.each([
    [401, 'unpaired', false], [403, 'refused', false], [404, 'gone', false],
    [500, 'failed', true], [422, 'failed', false],
  ])('answers status %i as %s, retryable=%s', async (status, label, retryable) => {
    const fetcher = vi.fn().mockResolvedValue({ status, path: null });

    await expect(openAttachment(fetcher, options)).rejects.toMatchObject({
      message: LABELS[label as keyof typeof LABELS], retryable,
    });
  });

  it('treats a 2xx with no cached path as a failure, not a silent success', async () => {
    const fetcher = vi.fn().mockResolvedValue({ status: 200, path: null });
    await expect(openAttachment(fetcher, options)).rejects.toMatchObject({ message: 'failed', retryable: true });
  });

  it('treats a network failure as retryable', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(openAttachment(fetcher, options)).rejects.toMatchObject({ message: 'failed', retryable: true });
  });

  it('resolves for a 200 that cached a path', async () => {
    const fetcher = vi.fn().mockResolvedValue({ status: 200, path: '/tmp/9-plan.pdf' });
    await expect(openAttachment(fetcher, options)).resolves.toBeUndefined();
  });
});

describe('nativeAttachmentFetcher', () => {
  it('opens the native cached copy without a network request', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('offline'));
    const call = vi.fn().mockResolvedValue('/cache/9-plan.pdf');
    const openPathFn = vi.fn().mockResolvedValue(undefined);
    const fetcher = nativeAttachmentFetcher(fetchImpl as unknown as typeof fetch, call, openPathFn);
    expect(await fetcher({ url: 'u', headers: {}, attachmentId: 9, name: 'plan.pdf' }))
      .toEqual({ status: 200, path: '/cache/9-plan.pdf' });
    expect(call).toHaveBeenCalledWith('cached_attachment_path', { attachmentId: 9, name: 'plan.pdf' });
    expect(openPathFn).toHaveBeenCalledWith('/cache/9-plan.pdf');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('caches the downloaded bytes under the attachment id and hands the path to the opener', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 200, arrayBuffer: () => Promise.resolve(new TextEncoder().encode('bytes').buffer) });
    const call = vi.fn().mockRejectedValueOnce('uncached').mockResolvedValue('/tmp/9-plan.pdf');
    const openPathFn = vi.fn().mockResolvedValue(undefined);
    const fetcher = nativeAttachmentFetcher(fetchImpl as unknown as typeof fetch, call, openPathFn);

    const result = await fetcher({ url: 'https://web.piju.app/api/v1/attachments/9', headers: {}, attachmentId: 9, name: 'plan.pdf' });

    expect(call).toHaveBeenCalledWith('write_attachment_cache', { attachmentId: 9, name: 'plan.pdf', contentsBase64: base64('bytes') });
    expect(openPathFn).toHaveBeenCalledWith('/tmp/9-plan.pdf');
    expect(result).toEqual({ status: 200, path: '/tmp/9-plan.pdf' });
  });

  it('shows a program or script in Finder instead of opening it', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) });
    const call = vi.fn().mockRejectedValue('not-openable:/tmp/9-notes.terminal');
    const openPathFn = vi.fn();
    const revealFn = vi.fn().mockResolvedValue(undefined);
    const fetcher = nativeAttachmentFetcher(fetchImpl as unknown as typeof fetch, call, openPathFn, revealFn);

    expect(await fetcher({ url: 'u', headers: {}, attachmentId: 9, name: 'notes.terminal' })).toEqual({ status: 200, path: '/tmp/9-notes.terminal' });
    expect(revealFn).toHaveBeenCalledWith('/tmp/9-notes.terminal');
    expect(openPathFn).not.toHaveBeenCalled();
  });

  it('never caches or opens anything for a non-2xx answer', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    const call = vi.fn().mockRejectedValue('uncached');
    const openPathFn = vi.fn();
    const fetcher = nativeAttachmentFetcher(fetchImpl as unknown as typeof fetch, call, openPathFn);

    expect(await fetcher({ url: 'u', headers: {}, attachmentId: 9, name: 'plan.pdf' })).toEqual({ status: 404, path: null });
    expect(call).not.toHaveBeenCalledWith('write_attachment_cache', expect.anything());
    expect(openPathFn).not.toHaveBeenCalled();
  });
});

describe('fetchWorkspaceImage', () => {
  it('fetches with the bearer token and answers a data: URL', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([104, 105]), { headers: { 'content-type': 'image/jpeg' } }));
    const url = 'https://piju.test/api/v1/workspaces/2/image?v=abc';
    expect(await fetchWorkspaceImage(fetchImpl as unknown as typeof fetch, 'https://piju.test', 'tok', url)).toBe('data:image/jpeg;base64,aGk=');
    expect(fetchImpl).toHaveBeenCalledWith(url, { headers: { Accept: 'image/*', Authorization: 'Bearer tok' } });
  });

  it('names the workspace a colleague\'s photo is asked about — PeopleController::photo() checks X-Tenant-Id (M1)', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([104, 105]), { headers: { 'content-type': 'image/jpeg' } }));
    const url = 'https://piju.test/api/v1/people/9/photo?v=abc';
    expect(await fetchWorkspaceImage(fetchImpl as unknown as typeof fetch, 'https://piju.test', 'tok', url, 13)).toBe('data:image/jpeg;base64,aGk=');
    expect(fetchImpl).toHaveBeenCalledWith(url, { headers: { Accept: 'image/*', Authorization: 'Bearer tok', 'X-Tenant-Id': '13' } });
  });

  it('never sends the token off this app\'s own origin, and answers null for a failure', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchWorkspaceImage(fetchImpl as unknown as typeof fetch, 'https://piju.test', 'tok', 'https://piju.test.evil.example/x')).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await fetchWorkspaceImage(fetchImpl as unknown as typeof fetch, 'https://piju.test', 'tok', 'https://piju.test/api/v1/workspaces/2/image')).toBeNull();
  });

  it('throws on a network failure, which the rail does not remember as refused', async () => {
    const down = vi.fn(async () => { throw new TypeError('Load failed'); });
    await expect(fetchWorkspaceImage(down as unknown as typeof fetch, 'https://piju.test', 'tok', 'https://piju.test/api/v1/workspaces/2/image')).rejects.toThrow('Load failed');
  });
});

describe('fetchProfilePhoto', () => {
  it('fetches the reader\'s own photo with the bearer token and answers a Blob', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([104, 105]), { headers: { 'content-type': 'image/jpeg' } }));
    const blob = await fetchProfilePhoto(fetchImpl as unknown as typeof fetch, 'https://piju.test', 'tok');
    expect(fetchImpl).toHaveBeenCalledWith('https://piju.test/api/v1/profile/photo', { headers: { Accept: 'image/*', Authorization: 'Bearer tok' } });
    expect(blob?.type).toBe('image/jpeg');
  });

  it('answers null for no photo (404) or any other refusal', async () => {
    const notFound = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchProfilePhoto(notFound as unknown as typeof fetch, 'https://piju.test', 'tok')).toBeNull();

    const wrongType = vi.fn(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    expect(await fetchProfilePhoto(wrongType as unknown as typeof fetch, 'https://piju.test', 'tok')).toBeNull();
  });

  it('throws on a network failure', async () => {
    const down = vi.fn(async () => { throw new TypeError('Load failed'); });
    await expect(fetchProfilePhoto(down as unknown as typeof fetch, 'https://piju.test', 'tok')).rejects.toThrow('Load failed');
  });
});

it('reports an uncached file offline through the normal open error', async () => {
  const fetcher = nativeAttachmentFetcher(vi.fn().mockRejectedValue(new TypeError('offline')), vi.fn().mockRejectedValue('uncached'), vi.fn());
  await expect(openAttachment(fetcher, { baseUrl: 'https://web.piju.app', token: 't', tenantId: 1, attachment: { id: 9, name: 'plan.pdf' }, labels: LABELS }))
    .rejects.toMatchObject({ message: 'This file is not cached on this device. Connect to the internet to download it.', retryable: true });
});

it('caches preview downloads and reads them locally on the next open', async () => {
  const options = { baseUrl: 'https://web.piju.app', token: 't', tenantId: 1, attachment: { id: 9, name: 'plan.txt' }, labels: LABELS };
  const fetchImpl = vi.fn().mockImplementation(async () => new Response('plan'));
  const call = vi.fn().mockRejectedValueOnce('uncached').mockResolvedValue('/cache/9-plan.txt');
  expect(await (await fetchAttachmentBlob(fetchImpl, options, call)).text()).toBe('plan');
  expect(call).toHaveBeenCalledWith('write_attachment_cache', { attachmentId: 9, name: 'plan.txt', contentsBase64: base64('plan') });
  fetchImpl.mockClear();
  expect(await (await fetchAttachmentBlob(fetchImpl, options, call)).text()).toBe('plan');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl.mock.calls[0][0]).not.toContain('/api/v1/');
  expect(fetchImpl.mock.calls[0]).toHaveLength(1); // Never send the bearer to the asset URL.
});

it('reports an uncached preview offline', async () => {
  await expect(fetchAttachmentBlob(vi.fn().mockRejectedValue(new TypeError('offline')), {
    baseUrl: 'https://web.piju.app', token: 't', tenantId: 1, attachment: { id: 9, name: 'plan.pdf' }, labels: LABELS,
  }, vi.fn().mockRejectedValue('uncached'))).rejects.toMatchObject({ message: 'This file is not cached on this device. Connect to the internet to download it.' });
});

describe('saveNote', () => {
  const note = { id: 7, title: 'Floor: plan', body: 'Ask <@3>. ![a](/attachments/5/preview)' };
  const words = { name: (id: number) => (id === 3 ? 'Ada' : null), unknown: 'someone' };
  const decode = (call: ReturnType<typeof vi.fn>) => new TextDecoder().decode(Uint8Array.from(atob(call.mock.calls[0][1].contentsBase64), c => c.charCodeAt(0)));

  it('online, a note naming an attachment saves what the API twin answers', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('PK-zip', { status: 200, headers: { 'content-type': 'application/zip' } }));
    const call = vi.fn().mockResolvedValue(true);

    expect(await saveNote({ fetchImpl, baseUrl: 'https://piju.test', token: 'tok', call }, 2, note, words, true)).toBe(true);

    expect(fetchImpl).toHaveBeenCalledWith('https://piju.test/api/v1/notes/7/download', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }));
    expect(call).toHaveBeenCalledWith('save_file', expect.objectContaining({ name: 'Floor plan.zip' }));
    expect(decode(call)).toBe('PK-zip');
  });

  it('offline, the same note saves the .md built here, links absolute on the server', async () => {
    const fetchImpl = vi.fn();
    const call = vi.fn().mockResolvedValue(true);

    await saveNote({ fetchImpl, baseUrl: 'https://piju.test', token: 'tok', call }, 2, note, words, false);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(call).toHaveBeenCalledWith('save_file', expect.objectContaining({ name: 'Floor plan.md' }));
    expect(decode(call)).toBe('# Floor: plan\n\nAsk @Ada. ![a](https://piju.test/attachments/5/preview)');
  });

  it('RTF asks the API twin for ?format=rtf and saves it as .rtf; offline or refused, it throws', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{\\rtf1}', { status: 200, headers: { 'content-type': 'application/rtf' } }));
    const call = vi.fn().mockResolvedValue(true);
    const deps = { fetchImpl, baseUrl: 'https://piju.test', token: 'tok', call };

    expect(await saveNote(deps, 2, { ...note, body: 'plain' }, words, true, 'rtf')).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith('https://piju.test/api/v1/notes/7/download?format=rtf', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }));
    expect(call).toHaveBeenCalledWith('save_file', expect.objectContaining({ name: 'Floor plan.rtf' }));
    expect(decode(call)).toBe('{\\rtf1}');

    await expect(saveNote(deps, 2, note, words, false, 'rtf')).rejects.toThrow();
    fetchImpl.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(saveNote(deps, 2, note, words, true, 'rtf')).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it.each(['docx', 'odt'] as const)('%s asks the API twin for its own format and saves it with that extension; offline, it throws', async format => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('PK', { status: 200 }));
    const call = vi.fn().mockResolvedValue(true);
    const deps = { fetchImpl, baseUrl: 'https://piju.test', token: 'tok', call };

    expect(await saveNote(deps, 2, { ...note, body: 'plain' }, words, true, format)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(`https://piju.test/api/v1/notes/7/download?format=${format}`, expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }));
    expect(call).toHaveBeenCalledWith('save_file', expect.objectContaining({ name: `Floor plan.${format}` }));

    await expect(saveNote(deps, 2, note, words, false, format)).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('attachmentImageUrl', () => {
  const options = { baseUrl: 'https://piju.test', token: 'tok', tenantId: 3, name: 'p7-image' };
  const image = (status = 200, type = 'image/png') => new Response(new Uint8Array([1, 2]), { status, headers: { 'content-type': type } });

  it('draws the cached file without asking the server', async () => {
    const call = vi.fn().mockResolvedValue('/cache/attachments/5-p7-image');
    const fetchImpl = vi.fn();

    expect(await attachmentImageUrl(fetchImpl, options, 5, call)).toBe('asset://localhost/cache/attachments/5-p7-image');
    expect(call).toHaveBeenCalledWith('cached_attachment_path', { attachmentId: 5, name: 'p7-image' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fetches once with the device token and caches under the profile\'s name', async () => {
    const call = vi.fn().mockImplementation(async (command: string) => {
      if (command === 'cached_attachment_path') throw 'uncached';
      return '/cache/attachments/5-p7-image';
    });
    const fetchImpl = vi.fn().mockResolvedValue(image());

    expect(await attachmentImageUrl(fetchImpl, options, 5, call)).toBe('asset://localhost/cache/attachments/5-p7-image');
    expect(fetchImpl).toHaveBeenCalledWith('https://piju.test/api/v1/attachments/5', { headers: { Accept: 'image/*', Authorization: 'Bearer tok', 'X-Tenant-Id': '3' } });
    expect(call).toHaveBeenCalledWith('write_attachment_cache', { attachmentId: 5, name: 'p7-image', contentsBase64: 'AQI=' });
  });

  it('answers null — the stand-in — offline, refused, gone or not a picture, and caches none of them', async () => {
    const call = vi.fn().mockRejectedValue('uncached');

    expect(await attachmentImageUrl(vi.fn().mockRejectedValue(new TypeError('offline')), options, 5, call)).toBeNull();
    expect(await attachmentImageUrl(vi.fn().mockResolvedValue(image(404)), options, 5, call)).toBeNull();
    expect(await attachmentImageUrl(vi.fn().mockResolvedValue(image(403)), options, 5, call)).toBeNull();
    expect(await attachmentImageUrl(vi.fn().mockResolvedValue(image(200, 'application/pdf')), options, 5, call)).toBeNull();
    expect(call).not.toHaveBeenCalledWith('write_attachment_cache', expect.anything());
  });
});
