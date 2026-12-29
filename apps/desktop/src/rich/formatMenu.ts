/** Native Format menu → the focused rich box's existing toolbar action. */
import { listen } from '@tauri-apps/api/event';

/** Whether a rich editor had the caret — the menu's answer went to it. */
export function formatFocused(action: string): boolean {
  const input = document.activeElement;
  if (!(input instanceof HTMLElement) || !input.matches('[data-rich-input][contenteditable="true"]')) return false;
  const box = input.closest('[data-rich]');
  if (!box) return false;
  const offered = ['p', 'h1', 'h2', 'h3'].includes(action)
    || Array.from(box.querySelectorAll('[data-rich-do]')).some(button => button.getAttribute('data-rich-do') === action);
  if (offered) window.TasksRichEditor?.format(input, action);
  return true;
}

/**
 * `onNoEditor` is for the one window that has a palette (main): ⌘K is the Format
 * menu's Link, and with no rich editor focused it opens the palette instead.
 */
export function listenForFormatMenu(onNoEditor?: () => void): void {
  void listen<string>('menu://format', ({ payload }) => {
    if (!formatFocused(payload) && payload === 'link') onNoEditor?.();
  }).catch(() => undefined);
}
