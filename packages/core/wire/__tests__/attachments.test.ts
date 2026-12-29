import { describe, expect, it } from 'vitest';
import {
  AttachmentError, COMMENT_FILES_MAX, MAX_BYTES, uploadAttachment, uploadForComment, type CommentFile, type Pickable, type UploadRequest, type Uploader,
} from '../attachments';
import { IDEMPOTENCY_HEADER, TENANT_HEADER } from '../types';
import { recorded } from './fixtures';

const file: Pickable = { uri: 'file:///tmp/receipt.pdf', name: 'receipt.pdf', type: 'application/pdf', size: 12288 };

function answering(response: { status: number; body: unknown }) {
  const asked: UploadRequest[] = [];

  const upload: Uploader = async (request) => {
    asked.push(request);

    return response;
  };

  return { upload, asked };
}

const options = {
  baseUrl: 'https://web.piju.app',
  token: 'tok',
  tenantId: 7,
  taskId: 41,
  file,
  idempotencyKey: 'key-1',
};

describe('attaching a file', () => {
  it('reads what the endpoint actually answered', async () => {
    const { upload } = answering(recorded.attachment);

    const row = await uploadAttachment(upload, options);

    expect(row.original_name).toBe('receipt.pdf');
    expect(row.size_bytes).toBe(12288);
  });

  it('addresses the task and names the workspace', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await uploadAttachment(upload, options);

    expect(asked[0].url).toBe('https://web.piju.app/api/v1/tasks/41/attachments');
    expect(asked[0].headers[TENANT_HEADER]).toBe('7');
  });

  /**
   * ⚠️ `IdempotentWrite` IS ON THIS ROUTE, so a reply lost on a flaky
   * connection costs a retry rather than a second copy of a 20 MB video.
   */
  it('carries an idempotency key, like a command batch', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await uploadAttachment(upload, options);

    expect(asked[0].headers[IDEMPOTENCY_HEADER]).toBe('key-1');
  });

  /**
   * ⚠️ A LOCAL ID NAMES A ROW NOBODY ELSE HAS HEARD OF. Uploading against it is
   * a 404 about a task that does not exist yet, after the file has crossed a
   * mobile connection — so it is refused before the request is made, and the
   * refusal is retryable because syncing IS the fix.
   */
  it('refuses a task the server has never seen, before sending anything', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await expect(uploadAttachment(upload, { ...options, taskId: -7 })).rejects.toMatchObject({
      retryable: true,
    });

    expect(asked).toHaveLength(0);
  });

  /**
   * ⚠️ REFUSED BEFORE THE UPLOAD STARTS. The server refuses a larger file with
   * a 422 — after the whole thing has crossed a mobile connection — and the
   * difference is four minutes of progress bar in front of the same sentence.
   */
  it('refuses a file over the server’s ceiling without sending it', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await expect(
      uploadAttachment(upload, { ...options, file: { ...file, size: MAX_BYTES + 1 } })
    ).rejects.toBeInstanceOf(AttachmentError);

    expect(asked).toHaveLength(0);
  });

  it('reads no connection as retryable and a refusal as not', async () => {
    const throwing: Uploader = async () => {
      throw new Error('offline');
    };

    await expect(uploadAttachment(throwing, options)).rejects.toMatchObject({ retryable: true });

    const { upload } = answering({ status: 422, body: {} });

    await expect(uploadAttachment(upload, options)).rejects.toMatchObject({ retryable: false });
  });

  it('treats a 5xx as worth trying again and a 401 as not', async () => {
    const { upload: broken } = answering({ status: 503, body: {} });
    const { upload: lapsed } = answering({ status: 401, body: {} });

    await expect(uploadAttachment(broken, options)).rejects.toMatchObject({ retryable: true });
    await expect(uploadAttachment(lapsed, options)).rejects.toMatchObject({ retryable: false });
  });

  it('refuses a 200 that carries no attachment', async () => {
    const { upload } = answering({ status: 200, body: { success: true } });

    await expect(uploadAttachment(upload, options)).rejects.toThrow(/without an attachment/);
  });
});

describe('uploading the files a comment carries', () => {
  const { file: _file, idempotencyKey: _key, ...base } = options;
  let n = 0;
  const picked = (one: Pickable): CommentFile => ({ file: one, key: `k${++n}` });

  it('uploads each, one key apiece, and answers the real ids in order', async () => {
    let next = 900;
    const asked: UploadRequest[] = [];
    const upload: Uploader = async (request) => {
      asked.push(request);

      return { status: 201, body: { attachment: { id: next++, original_name: request.file.name } } };
    };

    expect(await uploadForComment(upload, base, [picked(file), picked({ ...file, name: 'b.pdf' })])).toEqual([900, 901]);
    expect(new Set(asked.map((one) => one.headers[IDEMPOTENCY_HEADER])).size).toBe(2);
  });

  /**
   * ⚠️ A RETRY UPLOADS ONLY WHAT DID NOT UPLOAD. The first file's id is kept on
   * its entry, so a second attempt skips it; the key is the entry's own, so a
   * reply lost after the server stored the file is answered from the cache.
   */
  it('keeps what uploaded before a failure, and a retry sends only the rest under the same key', async () => {
    let next = 900;
    let down = true;
    const asked: UploadRequest[] = [];
    const upload: Uploader = async (request) => {
      asked.push(request);
      if (request.file.name === 'b.pdf' && down) throw new TypeError('Network request failed');

      return { status: 201, body: { attachment: { id: next++, original_name: request.file.name } } };
    };
    const files = [picked(file), picked({ ...file, name: 'b.pdf' })];

    await expect(uploadForComment(upload, base, files)).rejects.toMatchObject({ retryable: true });
    expect(files[0].id).toBe(900);
    down = false;

    expect(await uploadForComment(upload, base, files)).toEqual([900, 901]);
    expect(asked.map((one) => one.file.name)).toEqual(['receipt.pdf', 'b.pdf', 'b.pdf']);
    expect(asked[1].headers[IDEMPOTENCY_HEADER]).toBe(asked[2].headers[IDEMPOTENCY_HEADER]);
  });

  it('refuses an unsynced task before anything is sent', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await expect(uploadForComment(upload, { ...base, taskId: -3 }, [picked(file)]))
      .rejects.toThrow('That task has not reached the server yet.');
    expect(asked).toHaveLength(0);
  });

  it('says so when there is no signal', async () => {
    const upload: Uploader = async () => { throw new TypeError('Network request failed'); };

    await expect(uploadForComment(upload, base, [picked(file)]))
      .rejects.toMatchObject({ message: 'There was no connection, so nothing was uploaded.', retryable: true });
  });

  it('refuses more files than a comment carries, and uploads nothing', async () => {
    const { upload, asked } = answering(recorded.attachment);

    await expect(uploadForComment(upload, base, Array.from({ length: COMMENT_FILES_MAX + 1 }, () => picked(file)))).rejects.toBeInstanceOf(AttachmentError);
    expect(asked).toHaveLength(0);
  });

  it('answers nothing for nothing', async () => {
    const { upload, asked } = answering(recorded.attachment);

    expect(await uploadForComment(upload, { ...base, taskId: -3 }, [])).toEqual([]);
    expect(asked).toHaveLength(0);
  });
});
