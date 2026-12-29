/**
 * A quick window's side of the relay (Q1, Q2 — `chrome/quickRelay.ts` is
 * main's): calls go to main through Rust's `quick_emit`, which stamps this
 * window's label, and come back as `quick:reply`. It listens as itself, so it
 * never hears what main tells another window. `quick:close` is main's, at a
 * sign-out or a profile switch: the draft goes, then the window.
 */

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { publishLook, type DesktopLook } from './look';

interface Reply { nonce: number; value?: unknown; error?: string; look: DesktopLook }

export const win = getCurrentWebviewWindow();
const replies = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
let nonce = 0;

export function call<T>(method: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const n = ++nonce;
    replies.set(n, { resolve: resolve as (value: unknown) => void, reject });
    invoke('quick_emit', { payload: { method, args, nonce: n } }).catch((error: unknown) => {
      replies.delete(n);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

/** localStorage can throw (a private store, a full one): a lost draft is no worse than none. */
export function kept<T>(use: (store: Storage) => T): T | null {
  try { return use(localStorage); } catch { return null; }
}

/** Main's replies, and main's close, heard as this window. */
export async function listenToMain(draftKey: string): Promise<void> {
  await win.listen('quick:close', () => {
    kept(store => store.removeItem(draftKey));
    void win.close();
  });
  await win.listen<Reply>('quick:reply', ({ payload }) => {
    publishLook(payload.look);
    const waiting = replies.get(payload.nonce);
    if (!waiting) return;
    replies.delete(payload.nonce);
    if (payload.error !== undefined) waiting.reject(new Error(payload.error));
    else waiting.resolve(payload.value);
  });
}
