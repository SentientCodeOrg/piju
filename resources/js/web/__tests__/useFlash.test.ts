/**
 * `useFlash`: says a `/system` controller's flash once, through the product's
 * own flash seam, with `error` read as `danger` the way every other screen's
 * flash already is.
 *
 * ⚠️ `.test.ts`, NOT `.test.tsx` — the hook itself has no markup, so the tiny
 * host component below is built with `React.createElement` rather than JSX,
 * which this file's extension cannot parse.
 *
 * ⚠️ PHASE 8 SEAM #2 MOVED THIS OFF `window.TasksFlash`. `useFlash` calls
 * `say` — `../seams.ts`'s own `flash()` — which calls `chrome/flashStore.ts`'s
 * `showFlash()` DIRECTLY now, never `window.TasksFlash.say`. The stub this
 * file used to assign sat there uncalled: `useFlash` never read it, `say`
 * (the `vi.fn()`) never fired, and every assertion below would have failed
 * loud rather than quietly agreeing with itself — the only reason it did not
 * is nobody had re-run this file since the port. `captureFlashes()`
 * (`chrome/__tests__/flashes.ts`) reads the real store instead, the same one
 * `<FlashHost />` renders from.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { captureFlashes, type SaidFlash } from '../chrome/__tests__/flashes';
import { useFlash, type Flash } from '../system/useFlash';

function Screen({ flash }: { flash: Flash | null }): React.ReactElement {
  useFlash(flash);

  return React.createElement('div');
}

function draw(flash: Flash | null): ReturnType<typeof render> {
  return render(React.createElement(Screen, { flash }));
}

let said: SaidFlash[];

beforeEach(() => {
  said = captureFlashes();
});

describe('useFlash', () => {
  it('does nothing when flash is null', () => {
    draw(null);

    expect(said).toHaveLength(0);
  });

  it('says the message through the product s own flash seam', () => {
    draw({ message: 'Account suspended.', type: 'success' });

    expect(said).toEqual([{ message: 'Account suspended.', status: 'success' }]);
  });

  it('maps error to danger, the status the product s flash actually paints red', () => {
    draw({ message: 'Could not suspend this account.', type: 'error' });

    expect(said).toEqual([{ message: 'Could not suspend this account.', status: 'danger' }]);
  });

  it('passes any other type through unchanged', () => {
    draw({ message: 'Heads up.', type: 'warning' });

    expect(said).toEqual([{ message: 'Heads up.', status: 'warning' }]);
  });

  /**
   * ⚠️ THE PROPERTY THE OBJECT-IDENTITY DEPENDENCY EXISTS FOR. A re-render
   * with the same `flash` reference must not say the sentence a second time.
   */
  it('does not repeat itself on a re-render with the same flash object', () => {
    const flash: Flash = { message: 'Account suspended.', type: 'success' };

    const { rerender } = draw(flash);
    rerender(React.createElement(Screen, { flash }));

    expect(said).toHaveLength(1);
  });

  it('says it again when a new flash object arrives', () => {
    const { rerender } = draw({ message: 'First.', type: 'success' });
    rerender(React.createElement(Screen, { flash: { message: 'Second.', type: 'success' } }));

    expect(said).toEqual([
      { message: 'First.', status: 'success' },
      { message: 'Second.', status: 'success' },
    ]);
  });
});
