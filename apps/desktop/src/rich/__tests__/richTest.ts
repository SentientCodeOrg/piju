import { fireEvent, screen, waitFor } from '@testing-library/react';

/**
 * A rich box by its accessible name, once the lazily loaded editor has wired
 * it — typing before then reaches no `input` listener and mirrors nothing.
 */
export async function richBox(name: string): Promise<HTMLElement> {
  const find = () => waitFor(() => {
    const box = screen.getByRole('textbox', { name });
    if (box.getAttribute('data-rich-wired') !== '1') throw new Error(`${name} is not wired yet`);
    return box;
  }, { timeout: 10_000 });
  const box = await find();
  // ⚠️ THE OLD ENGINE'S LOAD-TIME SWEEP wires the chrome `mountEditorBox` drew at once; a microtask later
  // its `mountRichBox` draws the box afresh (the sweep bound this one). A box found in between is gone.
  await new Promise(resolve => setTimeout(resolve, 0));
  return box.isConnected ? box : find();
}

/** What the box's hidden field says — what a save reads. */
export function richValue(box: HTMLElement): string {
  const id = box.closest('[data-rich]')!.getAttribute('data-rich-value')!;
  return (document.getElementById(id) as HTMLTextAreaElement).value;
}

/** Replace what the box says, as one native edit. */
export function typeRich(box: HTMLElement, text: string): void {
  box.innerHTML = text === '' ? '' : `<p>${text}</p>`;
  fireEvent.input(box);
}

/** Read-only prose, never the text still sitting in an editor. */
export const PROSE = '.tasks-markdown:not([data-rich-input]) *';
