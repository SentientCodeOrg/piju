import { expect, it, vi } from 'vitest';
import { formatFocused, listenForFormatMenu } from '../formatMenu';

const { menu } = vi.hoisted(() => ({ menu: { send: null as null | ((payload: string) => void) } }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (_name: string, handler: (event: { payload: string }) => void) => {
    menu.send = payload => handler({ payload });
    return Promise.resolve(() => undefined);
  },
}));

it('formats only the focused rich editor through its own toolbar button', () => {
  document.body.innerHTML = '<div data-rich><div data-rich-input contenteditable="true"></div><button data-rich-do="bold"></button></div>'
    + '<div data-rich><div data-rich-input contenteditable="true"></div><button data-rich-do="bold"></button></div>'
    + '<input>';
  const boxes = document.querySelectorAll<HTMLElement>('[data-rich]');
  const format = vi.fn();
  const original = window.TasksRichEditor;
  window.TasksRichEditor = { format } as unknown as NonNullable<typeof window.TasksRichEditor>;

  try {
    const active = boxes[1].querySelector<HTMLElement>('[data-rich-input]')!;
    active.focus();
    formatFocused('bold');
    formatFocused('h2');
    expect(format).toHaveBeenNthCalledWith(1, active, 'bold');
    expect(format).toHaveBeenNthCalledWith(2, active, 'h2');

    formatFocused('missing');
    expect(format).toHaveBeenCalledTimes(2);

    document.querySelector('input')!.focus();
    formatFocused('bold');
    expect(format).toHaveBeenCalledTimes(2);
  } finally {
    window.TasksRichEditor = original;
  }
});

it('⌘K is Link in a rich editor and the palette everywhere else, and only where a window asks', () => {
  document.body.innerHTML = '<div data-rich><div data-rich-input contenteditable="true"></div><button data-rich-do="link"></button></div><input>';
  const format = vi.fn();
  const original = window.TasksRichEditor;
  window.TasksRichEditor = { format } as unknown as NonNullable<typeof window.TasksRichEditor>;

  try {
    const onNoEditor = vi.fn();
    listenForFormatMenu(onNoEditor);

    document.querySelector<HTMLElement>('[data-rich-input]')!.focus();
    menu.send!('link');
    expect(format).toHaveBeenCalledOnce();
    expect(onNoEditor).not.toHaveBeenCalled();

    document.querySelector('input')!.focus();
    menu.send!('link');
    expect(onNoEditor).toHaveBeenCalledOnce();

    // Another Format item with no editor is not the palette's.
    menu.send!('bold');
    expect(onNoEditor).toHaveBeenCalledOnce();

    // A window that passes nothing (task, note, post-it, quick) opens nothing.
    listenForFormatMenu();
    expect(() => menu.send!('link')).not.toThrow();
    expect(onNoEditor).toHaveBeenCalledOnce();
  } finally {
    window.TasksRichEditor = original;
  }
});
