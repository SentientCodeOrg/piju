/**
 * `FlashHost` — the fixed wrappers and the geometry. `flashStore.test.ts`
 * covers the store; `Flash.test.tsx` covers the box. This file is everything
 * the host computes for the box: the layer, which wrappers it draws at all,
 * the per-corner phone/desktop geometry, and that it mounts nothing while the
 * stack is empty.
 *
 * ⚠️ EVERY ASSERTION HERE READS THE DRAWN DOM, THROUGH THE REAL STORE. There
 * is no mock of `flashStore` in this file and there must not be one: this
 * port has already shipped a silently broken control behind tests that pinned
 * a contract the code had left — see `chrome/__tests__/flashes.ts`'s own
 * docblock for that story. `showFlash()` is called for real and the wrapper
 * that appears is measured.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FlashHost } from '../FlashHost';
import { dismissFlash, forgetFlashes, readFlashes, showFlash } from '../flashStore';

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
  window.dispatchEvent(new Event('resize'));
}

beforeEach(() => {
  forgetFlashes();
  setWidth(1024);
});

afterEach(() => {
  // ⚠️ ANY STILL-PENDING TOAST IS DISMISSED, NOT JUST FORGOTTEN — a leftover
  // `window.setTimeout` from `showFlash`'s own auto-dismiss firing after this
  // test's render has unmounted would call `dismissFlash` against a store no
  // component is subscribed to any more, which is harmless, but forgetting the
  // array directly (as `flashStore.test.ts` does) would leave that timer
  // armed against an id a LATER test could coincidentally reissue.
  readFlashes().forEach((flash) => dismissFlash(flash.id));
  forgetFlashes();
});

describe('with nothing pending', () => {
  it('renders no DOM at all', () => {
    const { container } = render(<FlashHost />);

    expect(container.firstChild).toBeNull();
  });
});

/** The wrapper for one corner, or `null` when that corner has none drawn. */
function wrapperFor(position: string): HTMLElement | null {
  return screen.queryByTestId(`piju-flash-wrapper-${position}`);
}

/** Every corner currently drawn, in the order the host put them in the tree. */
function drawnCorners(): string[] {
  return Array.from(document.querySelectorAll('[data-testid^="piju-flash-wrapper-"]')).map((node) =>
    (node.getAttribute('data-testid') as string).replace('piju-flash-wrapper-', '')
  );
}

describe('the wrapper', () => {
  it('mounts once a flash is shown, and clears this product’s own ceiling', () => {
    render(<FlashHost />);
    act(() => showFlash('Task restored.', 'success'));

    const wrapper = screen.getByTestId('piju-flash-wrapper-bottom-center');

    expect(Number(wrapper.style.zIndex)).toBeGreaterThan(1200);
    expect(wrapper.style.position).toBe('fixed');
  });

  it('centres at 350px wide on desktop', () => {
    setWidth(1024);
    render(<FlashHost />);
    act(() => showFlash('Task restored.'));

    const wrapper = screen.getByTestId('piju-flash-wrapper-bottom-center');

    expect(wrapper.style.width).toBe('350px');
    expect(wrapper.style.left).toBe('50%');
    expect(wrapper.style.marginLeft).toBe('-175px');
  });

  it('spans the width less a 10px gutter on a phone', () => {
    setWidth(390);
    render(<FlashHost />);
    act(() => showFlash('Task restored.'));

    const wrapper = screen.getByTestId('piju-flash-wrapper-bottom-center');

    expect(wrapper.style.left).toBe('10px');
    expect(wrapper.style.right).toBe('10px');
    expect(wrapper.style.width).toBe('');
  });
});

/**
 * ⚠️ THE GEOMETRY IS UIKIT'S OWN CASCADE, RESOLVED — see `FlashHost.tsx`'s own
 * docblock for the four rules from `public/assets/css/uikit.min.css` these
 * numbers are read off. Each corner is asserted on the DRAWN wrapper's inline
 * style, not on a table this file keeps beside the component's.
 */
describe('each corner’s own geometry, on desktop', () => {
  beforeEach(() => {
    setWidth(1024);
    render(<FlashHost />);
  });

  // `.uk-notification` + `-bottom-center`: left 50%, margin-left -175px,
  // width 350px, bottom 10px.
  it('bottom-centre is centred, 350px wide, 10px off the bottom', () => {
    act(() => showFlash('m', 'primary', undefined, { position: 'bottom-center' }));

    const wrapper = screen.getByTestId('piju-flash-wrapper-bottom-center');

    expect(wrapper.style.left).toBe('50%');
    expect(wrapper.style.marginLeft).toBe('-175px');
    expect(wrapper.style.width).toBe('350px');
    expect(wrapper.style.bottom).toBe('10px');
    expect(wrapper.style.top).toBe('');
  });

  // `-bottom-right`: `left: auto; right: 10px`, and the bottom rule's
  // `top: auto; bottom: 10px`. No centring margin, so a wrapper that carried
  // one would sit 175px left of where UIkit drew it.
  it('bottom-right hugs the right edge, 350px wide, with no centring margin', () => {
    act(() => showFlash('m', 'danger', undefined, { position: 'bottom-right' }));

    const wrapper = screen.getByTestId('piju-flash-wrapper-bottom-right');

    expect(wrapper.style.right).toBe('10px');
    expect(wrapper.style.width).toBe('350px');
    expect(wrapper.style.bottom).toBe('10px');
    expect(wrapper.style.left).toBe('');
    expect(wrapper.style.marginLeft).toBe('');
    expect(wrapper.style.top).toBe('');
  });

  // `-top-center`: the centring rule, and `.uk-notification`'s own `top: 10px`
  // left standing because no `bottom-*` rule flips it. This is where the three
  // `pos`-less callers' toasts actually appear today.
  it('top-centre is centred, 350px wide, 10px off the TOP', () => {
    act(() => showFlash('m', 'warning', undefined, { position: 'top-center' }));

    const wrapper = screen.getByTestId('piju-flash-wrapper-top-center');

    expect(wrapper.style.left).toBe('50%');
    expect(wrapper.style.marginLeft).toBe('-175px');
    expect(wrapper.style.width).toBe('350px');
    expect(wrapper.style.top).toBe('10px');
    expect(wrapper.style.bottom).toBe('');
  });
});

/**
 * ⚠️ THE PHONE RULE IS HORIZONTAL ONLY. `@media (max-width:639px)` sets
 * `left`/`right`/`width`/`margin` on `.uk-notification` itself and names
 * neither `top` nor `bottom`, so every corner collapses to the full-width
 * gutter while keeping the edge it was anchored to.
 */
describe('each corner’s own geometry, on a phone', () => {
  beforeEach(() => {
    setWidth(390);
    render(<FlashHost />);
  });

  it.each(['bottom-center', 'bottom-right'] as const)('%s spans the gutter and stays at the bottom', (position) => {
    act(() => showFlash('m', 'primary', undefined, { position }));

    const wrapper = screen.getByTestId(`piju-flash-wrapper-${position}`);

    expect(wrapper.style.left).toBe('10px');
    expect(wrapper.style.right).toBe('10px');
    expect(wrapper.style.width).toBe('');
    expect(wrapper.style.marginLeft).toBe('');
    expect(wrapper.style.bottom).toBe('10px');
    expect(wrapper.style.top).toBe('');
  });

  it('top-centre spans the gutter and stays at the TOP', () => {
    act(() => showFlash('m', 'primary', undefined, { position: 'top-center' }));

    const wrapper = screen.getByTestId('piju-flash-wrapper-top-center');

    expect(wrapper.style.left).toBe('10px');
    expect(wrapper.style.right).toBe('10px');
    expect(wrapper.style.width).toBe('');
    expect(wrapper.style.marginLeft).toBe('');
    expect(wrapper.style.top).toBe('10px');
    expect(wrapper.style.bottom).toBe('');
  });
});

describe('which wrappers are drawn at all', () => {
  it('draws only the corner that has records — not three standing empty', () => {
    render(<FlashHost />);
    act(() => showFlash('Only here.', 'primary', undefined, { position: 'bottom-right' }));

    expect(drawnCorners()).toEqual(['bottom-right']);
    expect(wrapperFor('bottom-center')).toBeNull();
    expect(wrapperFor('top-center')).toBeNull();
  });

  it('a position-less call still goes to bottom-centre, and draws nothing else', () => {
    render(<FlashHost />);
    act(() => showFlash('Task restored.', 'success'));

    expect(drawnCorners()).toEqual(['bottom-center']);
    expect(screen.getByText('Task restored.')).toBeTruthy();
  });

  it('two corners at once draw two wrappers, each holding its own toast', () => {
    render(<FlashHost />);
    act(() => showFlash('Down here.', 'primary', undefined, { position: 'bottom-center' }));
    act(() => showFlash('Over there.', 'danger', undefined, { position: 'bottom-right' }));

    expect(drawnCorners()).toEqual(['bottom-center', 'bottom-right']);
    expect(wrapperFor('bottom-center')?.textContent).toBe('Down here.✕');
    expect(wrapperFor('bottom-right')?.textContent).toBe('Over there.✕');
  });

  it('all three at once draw three, in the host’s own fixed order rather than call order', () => {
    render(<FlashHost />);
    act(() => showFlash('Third asked.', 'primary', undefined, { position: 'top-center' }));
    act(() => showFlash('Second asked.', 'primary', undefined, { position: 'bottom-right' }));
    act(() => showFlash('First asked.', 'primary', undefined, { position: 'bottom-center' }));

    expect(drawnCorners()).toEqual(['bottom-center', 'bottom-right', 'top-center']);
  });

  /**
   * ⚠️ ORDER WITHIN ONE CORNER IS STILL CALL ORDER, OLDEST FIRST — measured
   * behaviour `ui/app/Flash.tsx` documents, and splitting the stack by corner
   * must not have re-sorted it. A toast in another corner in between is
   * exactly the case a `sort`-based grouping would have got wrong.
   */
  it('keeps a corner’s own toasts oldest-first even with another corner interleaved', () => {
    render(<FlashHost />);
    act(() => showFlash('First.', 'primary', undefined, { position: 'bottom-center' }));
    act(() => showFlash('Elsewhere.', 'primary', undefined, { position: 'top-center' }));
    act(() => showFlash('Second.', 'primary', undefined, { position: 'bottom-center' }));

    expect(wrapperFor('bottom-center')?.textContent).toBe('First.✕Second.✕');
    expect(wrapperFor('top-center')?.textContent).toBe('Elsewhere.✕');
  });

  // The stack `View` carries `Flash`'s own `testID`, so three corners sharing
  // one prefix would put the same `data-testid` on three elements. Each box
  // names its corner instead.
  it('names each box by the corner it landed in', () => {
    render(<FlashHost />);
    const bottom = showFlashInAct('Down here.', 'bottom-center');
    const right = showFlashInAct('Over there.', 'bottom-right');

    expect(screen.getByTestId(`piju-flash-bottom-center-${bottom}`).textContent).toBe('Down here.✕');
    expect(screen.getByTestId(`piju-flash-bottom-right-${right}`).textContent).toBe('Over there.✕');
  });
});

function showFlashInAct(message: string, position: 'bottom-center' | 'bottom-right' | 'top-center'): number {
  let id = 0;

  act(() => {
    id = showFlash(message, 'primary', undefined, { position });
  });

  return id;
}

/**
 * ⚠️ THE LINK, END TO END, THROUGH THE REAL STORE — which is the only way this
 * one could have been caught. `web/menu/row.ts`'s `madeSaid()` built an `<a href>`
 * into the flash MESSAGE, `ui/app/Flash.tsx` draws a message as one `Text`,
 * and every test that touched it asserted the string that went in. The reader
 * saw the tag spelled out, in production, for as long as the seam had shipped.
 * So nothing below asserts a prop: `showFlash` is called for real, the drawn
 * word is pressed, and the navigation that press causes is what is measured.
 *
 * ⚠️ AND THE `href` THE STORE REFUSES NEVER REACHES A CONTROL AT ALL. The
 * rule itself is pinned exhaustively in `flashStore.test.ts`; what this file
 * adds is that the refusal is visible in the DOM — no word, nothing to press,
 * message intact — rather than a link that merely fails later.
 */
describe('a toast that names a place', () => {
  const LOCATION = Object.getOwnPropertyDescriptor(window, 'location');

  function watchNavigation(): ReturnType<typeof vi.fn> {
    const assign = vi.fn();

    Object.defineProperty(window, 'location', { writable: true, configurable: true, value: { ...window.location, assign } });

    return assign;
  }

  afterEach(() => {
    if (LOCATION) Object.defineProperty(window, 'location', LOCATION);
  });

  function raise(href: string): void {
    render(<FlashHost />);
    act(() => {
      showFlash('Follow-up created.', 'success', undefined, { link: { href, label: 'Open it' } });
    });
  }

  it('draws the label as a pressable word after the message, never as markup', () => {
    raise('/items/41/open');

    const box = screen.getByTestId('piju-flash-bottom-center-1');

    expect(box.textContent).toBe('Follow-up created. Open it✕');
    expect(box.querySelector('a[href]')).toBeNull();
  });

  it('goes to the path the record carries when the word is pressed', () => {
    const assign = watchNavigation();

    raise('/items/41/open');

    fireEvent.click(screen.getByText('Open it'));

    expect(assign).toHaveBeenCalledWith('/items/41/open');
  });

  /**
   * ⚠️ A WHOLE DOCUMENT, NOT AN INERTIA VISIT — `/items/{id}/open` is a server
   * redirect onto whichever screen holds that task, Blade as often as React,
   * and an Inertia visit answered by a non-Inertia 200 opens the error dialog
   * rather than falling back. The vanilla's own `<a href>` was a plain anchor,
   * and `web/menu/row.ts` navigates there itself the same way.
   */
  it('leaves the toast alone and asks for one navigation, not a visit', () => {
    const assign = watchNavigation();

    raise('/items/41/open');

    fireEvent.click(screen.getByText('Open it'));

    expect(assign).toHaveBeenCalledOnce();
    expect(wrapperFor('bottom-center')).not.toBeNull();
  });

  it('draws no word at all for an href the store refuses, and still says the sentence', () => {
    const assign = watchNavigation();

    raise('javascript:alert(1)');

    expect(screen.getByTestId('piju-flash-bottom-center-1').textContent).toBe('Follow-up created.✕');
    expect(screen.queryByText('Open it')).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it('draws no word for an off-site href either', () => {
    raise('https://evil.example/items/41/open');

    expect(screen.queryByText('Open it')).toBeNull();
  });

  it('draws no word for a protocol-relative one', () => {
    raise('//evil.example');

    expect(screen.queryByText('Open it')).toBeNull();
  });

  // Each toast's word goes to ITS OWN path — the closure the host builds is
  // per record, and two offers alive at once must not share one.
  it('gives each toast in a stack its own destination', () => {
    const assign = watchNavigation();

    render(<FlashHost />);
    act(() => {
      showFlash('First.', 'success', undefined, { link: { href: '/items/41/open', label: 'Open first' } });
    });
    act(() => {
      showFlash('Second.', 'success', undefined, { link: { href: '/items/42/open', label: 'Open second' } });
    });

    fireEvent.click(screen.getByText('Open second'));
    expect(assign).toHaveBeenLastCalledWith('/items/42/open');

    fireEvent.click(screen.getByText('Open first'));
    expect(assign).toHaveBeenLastCalledWith('/items/41/open');
  });
});

describe('dismissing', () => {
  it('a click on the box removes it, and unmounts the wrapper once the stack is empty', () => {
    render(<FlashHost />);
    act(() => showFlash('Task restored.', 'success'));

    fireEvent.click(screen.getByText('Task restored.'));

    expect(wrapperFor('bottom-center')).toBeNull();
  });

  it('empties one corner’s wrapper without touching the other’s', () => {
    render(<FlashHost />);
    act(() => showFlash('Down here.', 'primary', undefined, { position: 'bottom-center' }));
    act(() => showFlash('Over there.', 'danger', undefined, { position: 'bottom-right' }));

    fireEvent.click(screen.getByText('Down here.'));

    expect(drawnCorners()).toEqual(['bottom-right']);
    expect(wrapperFor('bottom-right')?.textContent).toBe('Over there.✕');
  });
});
