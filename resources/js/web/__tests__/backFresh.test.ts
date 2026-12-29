import { afterEach, describe, expect, it, vi } from 'vitest';

import { installBackFresh } from '../backFresh';

afterEach(() => {
  document.documentElement.className = '';
  document.documentElement.removeAttribute('style');
});

describe('installBackFresh', () => {
  it('unlocks the restored page before reloading a persisted pageshow', () => {
    const reload = vi.fn();
    document.documentElement.classList.add('uk-offcanvas-page');
    document.documentElement.style.setProperty('overflow-y', 'clip');
    document.documentElement.style.setProperty('touch-action', 'none');
    const host = new EventTarget() as Window;
    const stop = installBackFresh({ host, document, reload });

    host.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));

    expect(document.documentElement.classList.contains('uk-offcanvas-page')).toBe(false);
    expect(document.documentElement.style.getPropertyValue('overflow-y')).toBe('');
    expect(document.documentElement.style.getPropertyValue('touch-action')).toBe('');
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });
});
