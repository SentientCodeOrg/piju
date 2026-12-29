import { describe, expect, it, vi } from 'vitest';
import { clearSavedCommentDraft, submitCommentDraft } from '../task-comment-write';

function input() {
  return { draft: ' Keep this ', inFlight: { current: false }, enqueue: vi.fn(), clear: vi.fn(), fail: vi.fn(), pending: vi.fn() };
}

describe('submitCommentDraft', () => {
  it('keeps a draft after a failed local write and clears it after a retry succeeds', async () => {
    const props = input();
    props.enqueue.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce({ id: 1 });
    expect(await submitCommentDraft(props)).toBe(false);
    expect(props.clear).not.toHaveBeenCalled();
    expect(props.fail).toHaveBeenCalledOnce();
    expect(props.inFlight.current).toBe(false);
    expect(props.pending).toHaveBeenLastCalledWith(false);
    expect(await submitCommentDraft(props)).toBe(true);
    expect(props.enqueue).toHaveBeenLastCalledWith('Keep this');
    expect(props.clear).toHaveBeenCalledExactlyOnceWith(' Keep this ');
  });

  it('does not enqueue an empty draft', async () => {
    const props = { ...input(), draft: '  ' };
    expect(await submitCommentDraft(props)).toBe(false);
    expect(props.enqueue).not.toHaveBeenCalled();
    expect(props.pending).not.toHaveBeenCalled();
  });

  it('locks synchronously against a second press until the durable write completes', async () => {
    const props = input();
    let finish!: () => void;
    props.enqueue.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const first = submitCommentDraft(props);
    expect(props.inFlight.current).toBe(true);
    expect(props.clear).not.toHaveBeenCalled();
    expect(await submitCommentDraft(props)).toBe(false);
    expect(props.enqueue).toHaveBeenCalledOnce();
    finish();
    expect(await first).toBe(true);
    expect(props.inFlight.current).toBe(false);
  });

  it('clears only the saved draft and preserves text entered while the write was pending', () => {
    expect(clearSavedCommentDraft('saved', 'saved')).toBe('');
    expect(clearSavedCommentDraft('newer text', 'saved')).toBe('newer text');
  });
});
