import { afterEach, describe, expect, it } from 'vitest';

import { installHint } from '../hint';

afterEach(() => {
  document.body.replaceChildren();
});

describe('installHint', () => {
  it('opens its aria-controls target and changes the button label on a delegated press', () => {
    document.body.innerHTML = `
      <button data-hint-toggle aria-controls="hint-copy" aria-expanded="false" data-hint-show="Show hint" data-hint-hide="Hide hint" aria-label="Show hint"></button>
      <p id="hint-copy" hidden>Drag tasks to reorder them.</p>
    `;
    const stop = installHint(document);
    const button = document.querySelector<HTMLButtonElement>('[data-hint-toggle]')!;
    const copy = document.querySelector<HTMLElement>('#hint-copy')!;

    button.click();

    expect(copy.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Hide hint');
    expect(button.getAttribute('title')).toBe('Hide hint');
    stop();
  });
});
