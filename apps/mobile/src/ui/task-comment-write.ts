/** A local SQLite append may fail even while an offline write is permitted. */
export async function submitCommentDraft(input: {
  draft: string;
  inFlight: { current: boolean };
  enqueue: (body: string) => Promise<unknown>;
  clear: (savedDraft: string) => void;
  fail: () => void;
  pending: (value: boolean) => void;
}): Promise<boolean> {
  const body = input.draft.trim();
  if (body === '' || input.inFlight.current) return false;
  input.inFlight.current = true;
  input.pending(true);
  try {
    await input.enqueue(body);
    input.clear(input.draft);
    return true;
  } catch {
    input.fail();
    return false;
  } finally {
    input.inFlight.current = false;
    input.pending(false);
  }
}

export function clearSavedCommentDraft(current: string, saved: string): string {
  return current === saved ? '' : current;
}
