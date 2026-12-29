import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import inertiaEntry from '../../pages/inertia.tsx?raw';
import { hideTip, installTooltips } from '../tooltip';

function point(type: string, target: Element, pointerType = 'mouse', relatedTarget: Element | null = null): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType, relatedTarget }));
}

function tipped(text: string, attrs: Record<string, string> = {}): HTMLButtonElement {
  const el = document.createElement('button');
  el.setAttribute('data-tip', text);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  document.body.append(el);
  return el;
}

const bubble = (): HTMLElement | null => document.querySelector('.piju-tip');

beforeAll(() => installTooltips());
afterEach(() => { hideTip(); document.body.innerHTML = ''; vi.useRealTimers(); });

describe('the tooltip driver', () => {
  it('shows on hover of an element added after install, names it through aria, and goes on leave', () => {
    vi.useFakeTimers();
    const el = tipped('Clear   the\ndate');
    const inner = el.appendChild(document.createElement('i'));

    point('pointerover', inner);
    vi.advanceTimersByTime(0);

    expect(bubble()?.textContent).toBe('Clear the date');
    expect(bubble()?.getAttribute('role')).toBe('tooltip');
    expect(el.getAttribute('aria-describedby')).toBe(bubble()?.id);

    point('pointerout', inner, 'mouse', el); // still inside
    expect(bubble()).not.toBeNull();

    point('pointerout', el, 'mouse', document.body);
    expect(bubble()).toBeNull();
    expect(el.hasAttribute('aria-describedby')).toBe(false);
  });

  it('draws text, never HTML', () => {
    point('pointerover', tipped('<b>Q3</b>'));
    return new Promise<void>((done) => setTimeout(() => {
      expect(bubble()?.querySelector('b')).toBeNull();
      expect(bubble()?.textContent).toBe('<b>Q3</b>');
      done();
    }));
  });

  it.each([
    ['Escape', (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['scroll', () => document.dispatchEvent(new Event('scroll'))],
    ['pointerdown', (el: Element) => point('pointerdown', el)],
  ])('hides on %s', (_name, act) => {
    vi.useFakeTimers();
    const el = tipped('Home');
    point('pointerover', el);
    vi.advanceTimersByTime(0);
    expect(bubble()).not.toBeNull();

    act(el);

    expect(bubble()).toBeNull();
  });

  it('waits for data-tip-delay', () => {
    vi.useFakeTimers();
    point('pointerover', tipped('Bold · ⌘B', { 'data-tip-delay': '400' }));

    vi.advanceTimersByTime(399);
    expect(bubble()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(bubble()?.textContent).toBe('Bold · ⌘B');
  });

  it('never shows on touch, nor for an empty tip', () => {
    vi.useFakeTimers();
    point('pointerover', tipped('Home'), 'touch');
    vi.advanceTimersByTime(1000);
    expect(bubble()).toBeNull();

    point('pointerover', tipped('  '));
    vi.advanceTimersByTime(1000);
    expect(bubble()).toBeNull();
  });

  it('shows on keyboard focus, not on a click\'s focus', () => {
    vi.useFakeTimers();
    const el = tipped('Home');

    point('pointerdown', el);
    el.focus();
    vi.advanceTimersByTime(0);
    expect(bubble()).toBeNull();
    el.blur();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    el.focus();
    vi.advanceTimersByTime(0);
    expect(bubble()?.textContent).toBe('Home');

    el.blur();
    expect(bubble()).toBeNull();
  });

  it('keeps data-tip-pos, and flips to the other side when there is no room', () => {
    vi.useFakeTimers();
    const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 100, right: 140, width: 40, height, x: 100, y: top, toJSON: () => ({}) });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return (this.classList.contains('piju-tip') ? rect(0, 18) : rect(Number(this.dataset.top), 30)) as DOMRect; // mid-animation, scaled
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);

    const low = tipped('Account', { 'data-tip-pos': 'bottom', 'data-top': '300' });
    point('pointerover', low);
    vi.advanceTimersByTime(0);
    expect(bubble()?.dataset.side).toBe('bottom');
    expect(bubble()?.style.top).toBe('340px'); // 300 + 30 + 10
    expect(bubble()?.style.left).toBe('80px'); // 100 + (40 - 80) / 2, the unscaled width

    const high = tipped('Home', { 'data-top': '5' });
    point('pointerover', high);
    vi.advanceTimersByTime(0);
    expect(bubble()?.dataset.side).toBe('bottom'); // top had no room
  });

  it('draws inside an open modal dialog, or the top layer hides it', () => {
    vi.useFakeTimers();
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.setAttribute('open', '');
    const el = dialog.appendChild(document.createElement('a'));
    el.setAttribute('data-tip', 'Open in page');

    point('pointerover', el);
    vi.advanceTimersByTime(0);

    expect(bubble()?.parentElement).toBe(dialog);
  });

  it('goes by the next frame when its anchor is removed while shown', () => {
    vi.useFakeTimers();
    const el = tipped('Deadline');
    point('pointerover', el);
    vi.advanceTimersByTime(0);
    expect(bubble()).not.toBeNull();

    el.remove(); // no pointerout: the pointer never moved
    vi.advanceTimersByTime(20);

    expect(bubble()).toBeNull();
  });

  it('hides when the anchor\'s text turns empty while shown', () => {
    vi.useFakeTimers();
    const el = tipped('Home');
    point('pointerover', el);
    vi.advanceTimersByTime(0);

    el.setAttribute('data-tip', '');
    vi.advanceTimersByTime(20);

    expect(bubble()).toBeNull();
  });

  it('shows again on the same anchor after the bubble was removed from outside', () => {
    vi.useFakeTimers();
    const el = tipped('Home');
    point('pointerover', el);
    vi.advanceTimersByTime(0);

    document.querySelectorAll('.piju-tip').forEach((tip) => tip.remove()); // what row.ts does on close
    point('pointerover', el);
    vi.advanceTimersByTime(0);

    expect(bubble()?.textContent).toBe('Home');
    expect(el.getAttribute('aria-describedby')).toBe(bubble()?.id);
  });

  it('is installed by the web page entry', () => {
    expect(inertiaEntry).toMatch(/^installTooltips\(\);$/m);
  });
});
