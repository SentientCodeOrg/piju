/**
 * `dropGuard.ts` — the backstop for `dragDropEnabled: false`: a drop
 * anywhere this app draws no zone for must not navigate the window away.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { carriesFiles, installDropGuard } from '../dropGuard';

let teardown: (() => void) | null = null;
afterEach(() => { teardown?.(); teardown = null; });

function fireDragOver(types: string[]): boolean {
  const event = new Event('dragover', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', { value: { types } });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

function fireDrop(types: string[]): boolean {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', { value: { types } });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('carriesFiles', () => {
  it('is true only when the drag\'s own types include Files', () => {
    expect(carriesFiles({ dataTransfer: { types: ['Files'] } } as unknown as DragEvent)).toBe(true);
    expect(carriesFiles({ dataTransfer: { types: ['text/plain'] } } as unknown as DragEvent)).toBe(false);
    expect(carriesFiles({ dataTransfer: null } as unknown as DragEvent)).toBe(false);
  });
});

describe('installDropGuard (HIGH-1)', () => {
  it('prevents the default on a drop outside any panel — the webview must not navigate to the file', () => {
    teardown = installDropGuard();
    expect(fireDrop(['Files'])).toBe(true);
  });

  it('prevents the default on dragover too, or the drop never reaches the page at all', () => {
    teardown = installDropGuard();
    expect(fireDragOver(['Files'])).toBe(true);
  });

  it('leaves a drag with no Files alone — text selected across the page must still drag normally', () => {
    teardown = installDropGuard();
    expect(fireDrop(['text/plain'])).toBe(false);
    expect(fireDragOver(['text/plain'])).toBe(false);
  });

  it('stops guarding once torn down', () => {
    teardown = installDropGuard();
    teardown();
    expect(fireDrop(['Files'])).toBe(false);
    teardown = null;
  });
});
